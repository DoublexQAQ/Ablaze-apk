// 新发现的源：探活分片真伪 + 分辨率
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/122.0.0.0';

const NEW = [
  ['量子', 'https://lzizy1.com/api.php/provide/vod', 'https://lzizy1.com'],
  ['火狐', 'https://hhzyapi.com/api.php/provide/vod', 'https://hhzyapi.com'],
];

const TITLES = ['庆余年', '狂飙', '三体', '繁花', '开端'];

async function get(url, ms = 12000, ref) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(url, {
      signal: c.signal,
      headers: { 'User-Agent': UA, ...(ref ? { Referer: ref } : {}) },
      redirect: 'follow',
    });
    const buf = Buffer.from(await r.arrayBuffer());
    return { ok: r.ok, status: r.status, buf };
  } catch (e) {
    return { ok: false, err: e.name === 'AbortError' ? '超时' : '连接失败' };
  } finally {
    clearTimeout(t);
  }
}

function segOk(buf) {
  if (!buf || buf.length < 500) return false;
  if (buf[0] === 0xff && buf[1] === 0xd8) return false;
  if (buf[0] === 0x89 && buf[1] === 0x50) return false;
  if (buf[0] === 0x47) return true;
  const box = buf.subarray(4, 8).toString('ascii');
  return ['ftyp', 'styp', 'moof', 'sidx'].includes(box);
}

(async () => {
  for (const [name, api, site] of NEW) {
    console.log(`\n${'='.repeat(60)}\n${name}  ${api}\n${'='.repeat(60)}`);
    let okCount = 0;

    for (const title of TITLES) {
      const r = await get(`${api}?ac=videolist&wd=${encodeURIComponent(title)}`, 12000, site + '/');
      if (!r.ok) { console.log(`  ${title}: 搜索失败 ${r.err}`); continue; }
      let j;
      try { j = JSON.parse(r.buf.toString('utf8')); } catch { console.log(`  ${title}: 非JSON`); continue; }
      const vod = j.list?.[0];
      if (!vod) { console.log(`  ${title}: 无结果`); continue; }

      const froms = String(vod.vod_play_from || '').split('$$$');
      const groups = String(vod.vod_play_url || '').split('$$$');
      const lineRes = [];

      for (let i = 0; i < groups.length; i++) {
        const eps = groups[i].split('#').map((s) => {
          const p = s.indexOf('$');
          return p >= 0 ? s.slice(p + 1).trim() : '';
        }).filter((u) => /^https?:\/\//.test(u));
        if (!eps.length) continue;
        const master = eps.find((u) => u.includes('.m3u8')) || eps[0];

        const mb = await get(master, 12000, site + '/');
        if (!mb.ok) { lineRes.push(`${froms[i]}=✗master`); continue; }
        const mt = mb.buf.toString('utf8');
        if (!mt.includes('#EXTM3U')) { lineRes.push(`${froms[i]}=✗非m3u8`); continue; }

        let maxH = 0;
        for (const line of mt.split('\n')) {
          const m = line.match(/RESOLUTION=\d+x(\d+)/);
          if (m) maxH = Math.max(maxH, Number(m[1]));
        }

        const base = master.slice(0, master.lastIndexOf('/') + 1);
        const nc = mt.split('\n').map((s) => s.trim()).filter((s) => s && !s.startsWith('#'));
        let mediaUrl = master;
        let body = mt;
        if (nc[0]?.includes('.m3u8')) {
          mediaUrl = nc[0].startsWith('http') ? nc[0] : base + nc[0];
          const r3 = await get(mediaUrl, 12000, site + '/');
          if (!r3.ok) { lineRes.push(`${froms[i]}=✗子清单`); continue; }
          body = r3.buf.toString('utf8');
        }
        const mbase = mediaUrl.slice(0, mediaUrl.lastIndexOf('/') + 1);
        const seg = body.split('\n').map((s) => s.trim()).filter((s) => s && !s.startsWith('#'))[0];
        if (!seg) { lineRes.push(`${froms[i]}=✗无分片`); continue; }
        const su = seg.startsWith('http') ? seg : mbase + seg;

        const sg = await get(su, 15000, site + '/');
        if (!sg.ok) { lineRes.push(`${froms[i]}=✗分片失败`); continue; }
        if (!segOk(sg.buf)) { lineRes.push(`${froms[i]}=✗假分片`); continue; }

        okCount++;
        lineRes.push(`${froms[i]}=✅${maxH || '?'}p/${Math.round(sg.buf.length / 1024)}KB`);
      }
      console.log(`  ${title.padEnd(8)} ${lineRes.join('  ')}`);
    }
    console.log(`\n  → ${name} 可播线路: ${okCount}`);
  }
})();
