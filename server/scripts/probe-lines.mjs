// 逐线路体检：每个源 × 每部剧 × 每条线路，验证分片真伪
// 输出可播线路排行，用于前端优先排序
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

const SOURCES = {
  ffzy: 'https://api.ffzyapi.com/api.php/provide/vod',
  wujin: 'https://api.wujinapi.com/api.php/provide/vod',
  bdzy: 'https://api.apibdzy.com/api.php/provide/vod',
  ffzy5: 'https://ffzy5.tv/api.php/provide/vod',
};

const TITLES = ['庆余年', '狂飙', '三体', '繁花', '满江红', '开端'];

async function get(url, ms = 15000, headers = {}) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  const t0 = Date.now();
  try {
    const r = await fetch(url, { signal: c.signal, headers: { 'User-Agent': UA, ...headers }, redirect: 'follow' });
    const buf = Buffer.from(await r.arrayBuffer());
    return { ok: r.ok, status: r.status, buf, ms: Date.now() - t0, url: r.url };
  } catch (e) {
    return { ok: false, err: e.name === 'AbortError' ? '超时' : String(e.message || e).slice(0, 40), ms: Date.now() - t0 };
  } finally {
    clearTimeout(t);
  }
}

/** 判定分片真假：TS 以 0x47 开头，fMP4 以 ftyp/styp 开头，JPEG/PNG 是假货 */
function segKind(buf) {
  if (!buf || buf.length < 200) return { kind: 'too-small', real: false, len: buf?.length || 0 };
  const b0 = buf[0], b1 = buf[1];
  if (b0 === 0xff && b1 === 0xd8) return { kind: 'JPEG(假)', real: false, len: buf.length };
  if (b0 === 0x89 && buf[1] === 0x50) return { kind: 'PNG(假)', real: false, len: buf.length };
  if (b0 === 0x47) return { kind: 'TS', real: true, len: buf.length };
  // fMP4: 第4-8字节是 box type
  const box = buf.subarray(4, 8).toString('ascii');
  if (['ftyp', 'styp', 'moof', 'sidx'].includes(box)) return { kind: `fMP4/${box}`, real: true, len: buf.length };
  // m3u8 文本
  if (buf.subarray(0, 20).toString('utf8').includes('#EXT')) return { kind: 'm3u8', real: false, len: buf.length };
  return { kind: `未知(${b0.toString(16).padStart(2, '0')})`, real: false, len: buf.length };
}

/** 解析 vod_play_url 的多线路 */
function parseLines(vod) {
  const froms = String(vod.vod_play_from || '').split('$$$');
  const groups = String(vod.vod_play_url || '').split('$$$');
  return groups.map((g, i) => {
    const eps = g.split('#').map((s) => {
      const p = s.indexOf('$');
      return p >= 0 ? { title: s.slice(0, p).trim(), url: s.slice(p + 1).trim() } : { title: '', url: s.trim() };
    }).filter((e) => /^https?:\/\//.test(e.url));
    return { from: (froms[i] || `line${i}`).trim(), name: froms[i] || `line${i}`, count: eps.length, eps };
  }).filter((l) => l.count > 0);
}

async function testLine(line, apiOrigin) {
  const ep = line.eps[0];
  const ref = { Referer: apiOrigin + '/' };

  const m = await get(ep.url, 15000, ref);
  if (!m.ok) return { status: 'master-fail', err: m.err, ms: m.ms };
  if (!m.buf.subarray(0, 200).toString('utf8').includes('#EXTM3U')) {
    return { status: 'master-not-m3u8', kind: segKind(m.buf).kind, ms: m.ms };
  }

  const body = m.buf.toString('utf8');
  const base = (m.url || ep.url).slice(0, (m.url || ep.url).lastIndexOf('/') + 1);
  const lines = body.split('\n').map((s) => s.trim()).filter((s) => s && !s.startsWith('#'));

  let mediaBody = body;
  let mediaUrl = m.url || ep.url;
  if (lines[0] && lines[0].includes('.m3u8')) {
    mediaUrl = lines[0].startsWith('http') ? lines[0] : base + lines[0];
    const mr = await get(mediaUrl, 15000, ref);
    if (!mr.ok) return { status: 'media-fail', err: mr.err, ms: mr.ms };
    mediaBody = mr.buf.toString('utf8');
  }

  const mbase = mediaUrl.slice(0, mediaUrl.lastIndexOf('/') + 1);
  const segs = mediaBody.split('\n').map((s) => s.trim()).filter((s) => s && !s.startsWith('#'))
    .map((s) => (s.startsWith('http') ? s : mbase + s));

  if (segs.length === 0) return { status: 'no-segments' };

  // 测前 3 个分片
  const results = [];
  for (const seg of segs.slice(0, 3)) {
    const r = await get(seg, 20000, ref);
    if (!r.ok) { results.push({ ok: false, err: r.err }); continue; }
    const k = segKind(r.buf);
    results.push({ ok: k.real, kind: k.kind, len: k.len, ms: r.ms });
  }

  const good = results.filter((r) => r.ok).length;
  const kinds = [...new Set(results.map((r) => r.kind || r.err || '?'))];
  return {
    status: good >= 2 ? 'playable' : good === 0 ? 'dead' : 'flaky',
    good,
    total: results.length,
    kinds,
    segs: segs.length,
    ms: Math.round(results.reduce((a, b) => a + (b.ms || 0), 0) / Math.max(1, results.filter((r) => r.ms).length)),
  };
}

(async () => {
  const rows = [];
  for (const [key, api] of Object.entries(SOURCES)) {
    const apiOrigin = new URL(api).origin;
    for (const title of TITLES) {
      const sr = await get(`${api}?ac=videolist&wd=${encodeURIComponent(title)}`);
      if (!sr.ok) { console.log(`${key}/${title}: 搜索失败`); continue; }
      let j;
      try { j = JSON.parse(sr.buf.toString('utf8')); } catch { console.log(`${key}/${title}: 非JSON`); continue; }
      const vod = j.list?.[0];
      if (!vod) { console.log(`${key}/${title}: 无结果`); continue; }

      const lines = parseLines(vod);
      console.log(`\n【${key}】${title}  线路数=${lines.length}  (${lines.map((l) => l.from).join(' / ')})`);

      for (const line of lines) {
        const r = await testLine(line, apiOrigin);
        const tag = r.status === 'playable' ? '✅' : r.status === 'flaky' ? '⚠️' : '❌';
        console.log(`  ${tag} ${line.from.padEnd(10)} ${String(line.count).padStart(4)}集  ${r.status.padEnd(12)} ${r.kinds ? r.kinds.join(',') : r.err || ''} ${r.good !== undefined ? `${r.good}/${r.total}` : ''} ${r.ms ? r.ms + 'ms' : ''}`);
        rows.push({ src: key, title, line: line.from, count: line.count, ...r });
      }
    }
  }

  console.log('\n\n' + '='.repeat(78));
  console.log('线路体检汇总');
  console.log('='.repeat(78));

  const bySrcLine = {};
  for (const r of rows) {
    const k = `${r.src}/${r.line}`;
    if (!bySrcLine[k]) bySrcLine[k] = { playable: 0, flaky: 0, dead: 0, other: 0 };
    if (r.status === 'playable') bySrcLine[k].playable++;
    else if (r.status === 'flaky') bySrcLine[k].flaky++;
    else if (r.status === 'dead') bySrcLine[k].dead++;
    else bySrcLine[k].other++;
  }
  console.log('源/线路            可播  时好时坏  坏  其它');
  for (const [k, v] of Object.entries(bySrcLine).sort((a, b) => b[1].playable - a[1].playable)) {
    console.log(`${k.padEnd(18)} ${String(v.playable).padStart(4)} ${String(v.flaky).padStart(8)} ${String(v.dead).padStart(4)} ${String(v.other).padStart(5)}`);
  }

  const fs = await import('node:fs');
  fs.writeFileSync('probe-lines.json', JSON.stringify(rows, null, 2));
  console.log('\n明细 → probe-lines.json');
})();
