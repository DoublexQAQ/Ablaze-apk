// 统计：ffzy 每部片实际有多少条「真能播」的线路
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/122.0.0.0';
const API = 'https://api.ffzyapi.com/api.php/provide/vod';
const REF = 'https://www.ffzyapi.com/';

const TITLES = ['庆余年', '狂飙', '三体', '繁花', '开端', '沙丘', '毒液', '满江红', '甄嬛传', '漫长的季节'];

async function get(url, ms = 10000) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(url, { signal: c.signal, headers: { 'User-Agent': UA, Referer: REF } });
    const buf = Buffer.from(await r.arrayBuffer());
    return { ok: r.ok, buf };
  } catch {
    return { ok: false };
  } finally {
    clearTimeout(t);
  }
}

function segOk(buf) {
  if (!buf || buf.length < 500) return false;
  if (buf[0] === 0xff && buf[1] === 0xd8) return false;
  if (buf[0] === 0x47) return true;
  const box = buf.subarray(4, 8).toString('ascii');
  return ['ftyp', 'styp', 'moof', 'sidx'].includes(box);
}

async function checkLine(epUrl) {
  const m = await get(epUrl);
  if (!m.ok) return { ok: false, why: 'master失败' };
  const mt = m.buf.toString('utf8');
  if (!mt.includes('#EXTM3U')) return { ok: false, why: '非m3u8' };

  const base = epUrl.slice(0, epUrl.lastIndexOf('/') + 1);
  const nc = mt.split('\n').map((s) => s.trim()).filter((s) => s && !s.startsWith('#'));
  let mediaUrl = epUrl;
  let body = mt;
  if (nc[0]?.includes('.m3u8')) {
    mediaUrl = nc[0].startsWith('http') ? nc[0] : base + nc[0];
    const r = await get(mediaUrl);
    if (!r.ok) return { ok: false, why: '子清单失败' };
    body = r.buf.toString('utf8');
  }
  const mb = mediaUrl.slice(0, mediaUrl.lastIndexOf('/') + 1);
  const seg = body.split('\n').map((s) => s.trim()).filter((s) => s && !s.startsWith('#'))[0];
  if (!seg) return { ok: false, why: '无分片' };
  const su = seg.startsWith('http') ? seg : mb + seg;
  const sg = await get(su, 15000);
  if (!sg.ok) return { ok: false, why: '分片失败' };
  if (!segOk(sg.buf)) return { ok: false, why: `分片${sg.buf[0].toString(16)}` };
  return { ok: true, kb: Math.round(sg.buf.length / 1024) };
}

(async () => {
  let totalLines = 0, playableLines = 0;

  for (const t of TITLES) {
    const r = await get(`${API}?ac=videolist&wd=${encodeURIComponent(t)}`);
    if (!r.ok) { console.log(`${t}: 搜索失败`); continue; }
    let j;
    try { j = JSON.parse(r.buf.toString('utf8')); } catch { continue; }
    const vod = j.list?.[0];
    if (!vod) { console.log(`${t}: 无结果`); continue; }

    const froms = String(vod.vod_play_from || '').split('$$$');
    const groups = String(vod.vod_play_url || '').split('$$$');
    const results = [];

    for (let i = 0; i < groups.length; i++) {
      const eps = groups[i].split('#').map((s) => {
        const p = s.indexOf('$');
        return p >= 0 ? s.slice(p + 1).trim() : '';
      }).filter((u) => /^https?:\/\//.test(u));
      if (!eps.length) continue;
      totalLines++;
      const hit = eps.find((u) => u.includes('.m3u8')) || eps[0];
      const chk = await checkLine(hit);
      if (chk.ok) playableLines++;
      results.push(`${froms[i] || `line${i}`}=${chk.ok ? `OK(${chk.kb}KB)` : `✗${chk.why}`}`);
    }
    console.log(`${t.padEnd(12)} ${results.join('  ')}`);
  }

  console.log(`\n线路总计: ${playableLines}/${totalLines} 可播`);
})();
