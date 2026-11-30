// 直连上游测真实延迟 + 连续拉分片测失败率（绕开本地缓存）
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/122.0.0.0';

const SOURCES = {
  ffzy: 'https://api.ffzyapi.com/api.php/provide/vod',
  wujin: 'https://api.wujinapi.com/api.php/provide/vod',
  bdzy: 'https://api.apibdzy.com/api.php/provide/vod',
  ffzy5: 'https://ffzy5.tv/api.php/provide/vod',
};

async function timed(url, ms = 15000, headers = {}) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  const t0 = Date.now();
  try {
    const r = await fetch(url, { signal: c.signal, headers: { 'User-Agent': UA, ...headers } });
    const txt = await r.text();
    return { ms: Date.now() - t0, status: r.status, body: txt, ok: r.ok };
  } catch (e) {
    return { ms: Date.now() - t0, ok: false, err: e.name === 'AbortError' ? '超时' : String(e.message || e) };
  } finally {
    clearTimeout(t);
  }
}

const pct = (arr, p) => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * p))];
};

(async () => {
  console.log('=== 1. 上游直连延迟（无缓存，每源 8 次不同关键词）===\n');
  const words = ['庆余年', '狂飙', '三体', '繁花', '满江红', '沙丘', '毒液', '开端'];
  for (const [key, api] of Object.entries(SOURCES)) {
    const ms = [];
    let fail = 0;
    for (const w of words) {
      const r = await timed(`${api}?ac=videolist&wd=${encodeURIComponent(w)}`);
      if (!r.ok) { fail++; continue; }
      ms.push(r.ms);
    }
    console.log(`${key.padEnd(7)} n=${ms.length} 失败=${fail}  中位=${pct(ms, 0.5)}ms  p90=${pct(ms, 0.9)}ms  max=${Math.max(...ms, 0)}ms`);
  }

  console.log('\n=== 2. m3u8 分片连续拉取失败率（每部剧拉 12 个分片）===\n');
  const tests = [
    { src: 'ffzy', title: '庆余年' },
    { src: 'wujin', title: '狂飙' },
    { src: 'bdzy', title: '三体' },
    { src: 'ffzy5', title: '繁花' },
  ];

  for (const { src, title } of tests) {
    const api = SOURCES[src];
    const sr = await timed(`${api}?ac=videolist&wd=${encodeURIComponent(title)}`);
    if (!sr.ok) { console.log(`${src}/${title}: 搜索失败`); continue; }
    let j;
    try { j = JSON.parse(sr.body); } catch { console.log(`${src}/${title}: 非JSON`); continue; }
    const vod = j.list?.[0];
    if (!vod) { console.log(`${src}/${title}: 无结果`); continue; }

    const groups = String(vod.vod_play_url || '').split('$$$');
    let masterUrl = '';
    for (const g of groups) {
      const eps = g.split('#').map((s) => { const i = s.indexOf('$'); return i >= 0 ? s.slice(i + 1).trim() : ''; });
      const hit = eps.find((u) => u.includes('.m3u8'));
      if (hit) { masterUrl = hit; break; }
    }
    if (!masterUrl) { console.log(`${src}/${title}: 无 m3u8 线路`); continue; }

    const m = await timed(masterUrl, 15000, { Referer: new URL(api).origin + '/' });
    if (!m.ok || !m.body.includes('#EXTM3U')) { console.log(`${src}/${title}: master 失败 ${m.err || m.status}`); continue; }

    // 找 media playlist
    const base = masterUrl.slice(0, masterUrl.lastIndexOf('/') + 1);
    let mediaUrl = masterUrl;
    let mediaBody = m.body;
    const sub = m.body.split('\n').map((s) => s.trim()).find((s) => s && !s.startsWith('#'));
    if (sub) {
      mediaUrl = sub.startsWith('http') ? sub : base + sub;
      const mr = await timed(mediaUrl, 15000, { Referer: new URL(api).origin + '/' });
      if (!mr.ok) { console.log(`${src}/${title}: media 失败`); continue; }
      mediaBody = mr.body;
    }

    const mbase = mediaUrl.slice(0, mediaUrl.lastIndexOf('/') + 1);
    const segs = mediaBody.split('\n').map((s) => s.trim()).filter((s) => s && !s.startsWith('#'))
      .slice(0, 12)
      .map((s) => (s.startsWith('http') ? s : mbase + s));

    let ok = 0, failN = 0;
    const segMs = [];
    for (const seg of segs) {
      const r = await timed(seg, 20000, { Referer: new URL(api).origin + '/' });
      if (r.ok && r.body.length > 1000) { ok++; segMs.push(r.ms); }
      else { failN++; console.log(`    ✗ 分片失败 ${r.err || r.status} ${seg.slice(-40)}`); }
    }
    console.log(`${src}/${title}: m3u8中位=${m.ms}ms  分片 ${ok}/${segs.length} 成功  中位=${pct(segMs, 0.5)}ms  p90=${pct(segMs, 0.9)}ms  max=${Math.max(...segMs, 0)}ms`);
  }
})();
