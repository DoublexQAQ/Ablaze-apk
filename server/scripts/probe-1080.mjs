// 大规模源筛选：只看「真实 1080p 且分片能拉」的源
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/122.0.0.0';

const CANDIDATES = [
  ['ffzy', 'https://api.ffzyapi.com/api.php/provide/vod'],
  ['ffzy5', 'https://ffzy5.tv/api.php/provide/vod'],
  ['lziapi', 'https://cj.lziapi.com/api.php/provide/vod'],
  ['dyttzy', 'https://caiji.dyttzyapi.com/api.php/provide/vod'],
  ['1080zyku', 'https://json.1080zyku.com/api.php/provide/vod'],
  ['ukuapi', 'https://api.ukuapi.com/api.php/provide/vod'],
  ['tiankong', 'https://api.tiankongapi.com/api.php/provide/vod'],
  ['heimuer', 'https://json.heimuer.xyz/api.php/provide/vod'],
  ['hongniuzy', 'https://www.hongniuzy2.com/api.php/provide/vod'],
  ['baiwanzy', 'https://api.baiwanzy.com/api.php/provide/vod'],
  ['jisu', 'https://api.jisuapi.com/vod/api.php/provide/vod'],
  ['maotaizy', 'https://caiji.maotaizy.cc/api.php/provide/vod'],
  ['wolong', 'https://collect.wolongzyw.com/api.php/provide/vod'],
  ['ikun', 'https://api.ikunzy.com/api.php/provide/vod'],
  ['yingshi', 'https://api.1080zyku.com/api.php/provide/vod'],
  ['subo', 'https://subocaiji.com/api.php/provide/vod'],
  ['kuaikan', 'https://kuaikan-api.com/api.php/provide/vod'],
  ['mozhua', 'https://mozhuazy.com/api.php/provide/vod'],
  ['sdmovie', 'https://api.sdmovie.top/api.php/provide/vod'],
  ['bfzy', 'https://bfzyapi.com/api.php/provide/vod'],
];

const TITLES = ['庆余年', '狂飙', '三体', '漫长的季节'];

async function timed(url, ms = 12000, ref) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  const t0 = Date.now();
  try {
    const r = await fetch(url, {
      signal: c.signal,
      headers: { 'User-Agent': UA, ...(ref ? { Referer: ref } : {}) },
      redirect: 'follow',
    });
    const buf = Buffer.from(await r.arrayBuffer());
    return { ok: r.ok, status: r.status, buf, ms: Date.now() - t0 };
  } catch (e) {
    return { ok: false, ms: Date.now() - t0, err: e.name === 'AbortError' ? '超时' : '连不上' };
  } finally {
    clearTimeout(t);
  }
}

function segOk(buf) {
  if (!buf || buf.length < 500) return false;
  if (buf[0] === 0x47) return true;
  if (buf[0] === 0xff && buf[1] === 0xd8) return false;
  const box = buf.subarray(4, 8).toString('ascii');
  return ['ftyp', 'styp', 'moof', 'sidx'].includes(box);
}

(async () => {
  const results = [];

  for (const [name, api] of CANDIDATES) {
    const apiOrigin = new URL(api).origin;
    let best = null;
    let errs = 0;
    let tried = 0;

    for (const title of TITLES) {
      tried++;
      const sr = await timed(`${api}?ac=videolist&wd=${encodeURIComponent(title)}&ac=videolist`, 10000);
      if (!sr.ok) { errs++; continue; }
      let j;
      try { j = JSON.parse(sr.buf.toString('utf8')); } catch { errs++; continue; }
      const vod = j.list?.[0];
      if (!vod) continue;

      const groups = String(vod.vod_play_url || '').split('$$$');
      let master = '';
      for (const g of groups) {
        const eps = g.split('#').map((s) => { const i = s.indexOf('$'); return i >= 0 ? s.slice(i + 1).trim() : ''; });
        const hit = eps.find((u) => u.includes('.m3u8'));
        if (hit) { master = hit; break; }
      }
      if (!master) continue;

      const m = await timed(master, 10000, apiOrigin + '/');
      if (!m.ok) continue;
      const mt = m.buf.toString('utf8');
      if (!mt.includes('#EXTM3U')) continue;

      // 解析变体，取最高
      const lines = mt.split('\n').map((s) => s.trim());
      let maxH = 0;
      let bestUri = '';
      for (let i = 0; i < lines.length; i++) {
        if (!lines[i].startsWith('#EXT-X-STREAM-INF')) continue;
        const r = lines[i].match(/RESOLUTION=(\d+)x(\d+)/);
        const h = r ? Number(r[2]) : 0;
        if (h > maxH) { maxH = h; bestUri = lines[i + 1] || ''; }
      }

      // 无变体=单码率，直接看分片
      const base = master.slice(0, master.lastIndexOf('/') + 1);
      let mediaUrl = master;
      let mediaBody = mt;
      if (bestUri && bestUri.includes('.m3u8')) {
        mediaUrl = bestUri.startsWith('http') ? bestUri : base + bestUri;
        const mb = await timed(mediaUrl, 10000, apiOrigin + '/');
        if (!mb.ok) continue;
        mediaBody = mb.buf.toString('utf8');
      }

      const mb2 = mediaUrl.slice(0, mediaUrl.lastIndexOf('/') + 1);
      const segs = mediaBody.split('\n').map((s) => s.trim()).filter((s) => s && !s.startsWith('#'))
        .map((s) => (s.startsWith('http') ? s : mb2 + s));
      if (!segs.length) continue;

      const sg = await timed(segs[0], 15000, apiOrigin + '/');
      const alive = sg.ok && segOk(sg.buf);

      if (alive) {
        results.push({ name, title, maxH, segMs: sg.ms, segKB: Math.round(sg.buf.length / 1024), alive: true });
        if (!best || maxH > best.maxH) best = { title, maxH, segMs: sg.ms, segKB: Math.round(sg.buf.length / 1024) };
      }
    }

    if (best) {
      console.log(`✅ ${name.padEnd(10)} 最高 ${String(best.maxH).padStart(4)}p  分片 ${best.segKB}KB/${best.segMs}ms  (${best.title})`);
    } else {
      console.log(`❌ ${name.padEnd(10)} 不可用（${errs}/${tried} 失败）`);
    }
  }

  console.log('\n=== 按最高分辨率排序 ===');
  const bySrc = {};
  for (const r of results) {
    if (!bySrc[r.name] || r.maxH > bySrc[r.name].maxH) bySrc[r.name] = r;
  }
  Object.values(bySrc)
    .sort((a, b) => b.maxH - a.maxH)
    .forEach((r) => console.log(`  ${String(r.maxH).padStart(4)}p  ${r.name.padEnd(10)} 分片${r.segKB}KB/${r.segMs}ms`));

  require('node:fs').writeFileSync('probe-1080.json', JSON.stringify(results, null, 2));
})();
