// 深挖 wujin/bdzy 的分片结构：看 m3u8 原文、分片 URL、Referer 影响
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/122.0.0.0';

const CASES = [
  { src: 'wujin', api: 'https://api.wujinapi.com/api.php/provide/vod', title: '狂飙' },
  { src: 'bdzy', api: 'https://api.apibdzy.com/api.php/provide/vod', title: '三体' },
  { src: 'ffzy', api: 'https://api.ffzyapi.com/api.php/provide/vod', title: '庆余年' },
];

async function get(url, ms = 15000, headers = {}) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(url, { signal: c.signal, headers: { 'User-Agent': UA, ...headers }, redirect: 'follow' });
    const buf = Buffer.from(await r.arrayBuffer());
    return { ok: r.ok, status: r.status, url: r.url, ct: r.headers.get('content-type'), buf };
  } catch (e) {
    return { ok: false, err: e.name === 'AbortError' ? '超时' : String(e.message || e) };
  } finally {
    clearTimeout(t);
  }
}

const isText = (buf) => {
  const head = buf.subarray(0, 200).toString('utf8');
  return head.includes('#EXTM3U') || head.includes('#EXT') || /^[\x09\x0a\x0d\x20-\x7e]*$/.test(head);
};

(async () => {
  for (const { src, api, title } of CASES) {
    console.log(`\n${'='.repeat(70)}\n【${src}】${title}\n${'='.repeat(70)}`);

    const sr = await get(`${api}?ac=videolist&wd=${encodeURIComponent(title)}`);
    if (!sr.ok) { console.log('搜索失败'); continue; }
    const j = JSON.parse(sr.buf.toString('utf8'));
    const vod = j.list?.[0];
    if (!vod) { console.log('无结果'); continue; }

    console.log(`线路(from): ${vod.vod_play_from}`);
    const groups = String(vod.vod_play_url || '').split('$$$');
    let master = '';
    for (const g of groups) {
      const eps = g.split('#').map((s) => { const i = s.indexOf('$'); return i >= 0 ? s.slice(i + 1).trim() : ''; });
      const hit = eps.find((u) => u.includes('.m3u8'));
      if (hit) { master = hit; break; }
    }
    console.log(`master: ${master}`);

    // 试 3 种 Referer
    for (const ref of ['', new URL(master).origin + '/', new URL(api).origin + '/']) {
      const r = await get(master, 15000, ref ? { Referer: ref } : {});
      console.log(`  master ref="${ref || '(无)'}" → ${r.ok ? r.status : r.err} ${isText(r.buf) ? '文本' : '二进制'}`);
    }

    const mr = await get(master, 15000, { Referer: new URL(master).origin + '/' });
    if (!mr.ok || !isText(mr.buf)) { console.log('  master 拉不到文本，跳过'); continue; }
    const mbody = mr.buf.toString('utf8');
    console.log(`\n--- master 原文 ---\n${mbody.trim().slice(0, 600)}\n---`);

    // 找子清单或直接分片
    const lines = mbody.split('\n').map((s) => s.trim()).filter((s) => s && !s.startsWith('#'));
    console.log(`非注释行 ${lines.length} 条，首条：${lines[0]}`);

    const mbase = master.slice(0, master.lastIndexOf('/') + 1);
    let mediaUrl = master;
    let mediaBody = mbody;
    if (lines[0] && lines[0].includes('.m3u8')) {
      mediaUrl = lines[0].startsWith('http') ? lines[0] : mbase + lines[0];
      const r = await get(mediaUrl, 15000, { Referer: new URL(master).origin + '/' });
      if (!r.ok) { console.log(`  子清单失败 ${r.err || r.status}`); continue; }
      mediaBody = r.buf.toString('utf8');
      console.log(`\n--- media 原文(前400) ---\n${mediaBody.trim().slice(0, 400)}\n---`);
    }

    const base2 = mediaUrl.slice(0, mediaUrl.lastIndexOf('/') + 1);
    const segs = mediaBody.split('\n').map((s) => s.trim()).filter((s) => s && !s.startsWith('#'));
    console.log(`\n分片行 ${segs.length} 条`);
    const first = segs[0];
    const segUrl = first.startsWith('http') ? first : base2 + first;
    console.log(`第一个分片: ${segUrl}`);

    // 分片试多种 Referer
    for (const ref of ['', new URL(segUrl).origin + '/', new URL(master).origin + '/', new URL(api).origin + '/']) {
      const r = await get(segUrl, 20000, ref ? { Referer: ref } : {});
      console.log(`  seg ref="${ref || '(无)'}" → ${r.ok ? `${r.status} ${r.buf.length}B ct=${r.ct}` : r.err}`);
    }
  }
})();
