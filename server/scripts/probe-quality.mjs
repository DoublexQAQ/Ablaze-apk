// 画质普查：扫各源多部剧，看 m3u8 里的 RESOLUTION 分布，判断是否有 1080p
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/122.0.0.0';

const SOURCES = {
  ffzy: 'https://api.ffzyapi.com/api.php/provide/vod',
  ffzy5: 'https://ffzy5.tv/api.php/provide/vod',
  wujin: 'https://api.wujinapi.com/api.php/provide/vod',
  bdzy: 'https://api.apibdzy.com/api.php/provide/vod',
};

const TITLES = ['庆余年', '狂飙', '三体', '繁花', '满江红', '开端', '甄嬛传', '漫长的季节', '沙丘', '毒液'];

async function get(url, ms = 15000, ref) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(url, {
      signal: c.signal,
      headers: { 'User-Agent': UA, ...(ref ? { Referer: ref } : {}) },
      redirect: 'follow',
    });
    const txt = await r.text();
    return { ok: r.ok, status: r.status, txt, url: r.url };
  } catch (e) {
    return { ok: false, err: e.name === 'AbortError' ? '超时' : String(e.message).slice(0, 40) };
  } finally {
    clearTimeout(t);
  }
}

/** 从 master playlist 抽所有变体 */
function parseVariants(txt) {
  const lines = txt.split('\n').map((s) => s.trim());
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith('#EXT-X-STREAM-INF')) continue;
    const m = lines[i].match(/RESOLUTION=(\d+)x(\d+)/);
    const bw = lines[i].match(/BANDWIDTH=(\d+)/);
    const uri = lines[i + 1] && !lines[i + 1].startsWith('#') ? lines[i + 1] : '';
    out.push({
      w: m ? Number(m[1]) : 0,
      h: m ? Number(m[2]) : 0,
      bw: bw ? Number(bw[1]) : 0,
      uri,
    });
  }
  return out;
}

(async () => {
  const stat = {};

  for (const [key, api] of Object.entries(SOURCES)) {
    stat[key] = { checked: 0, withVariants: 0, maxHeights: [], details: [] };
    const apiOrigin = new URL(api).origin;

    for (const title of TITLES) {
      const sr = await get(`${api}?ac=videolist&wd=${encodeURIComponent(title)}`);
      if (!sr.ok) continue;
      let j;
      try { j = JSON.parse(sr.txt); } catch { continue; }
      const vod = j.list?.[0];
      if (!vod) continue;

      // 取第一条含 m3u8 的线路
      const groups = String(vod.vod_play_url || '').split('$$$');
      let master = '';
      for (const g of groups) {
        const eps = g.split('#').map((s) => { const i = s.indexOf('$'); return i >= 0 ? s.slice(i + 1).trim() : ''; });
        const hit = eps.find((u) => u.includes('.m3u8'));
        if (hit) { master = hit; break; }
      }
      if (!master) continue;

      const m = await get(master, 15000, apiOrigin + '/');
      if (!m.ok) { stat[key].details.push({ title, err: m.err }); continue; }

      stat[key].checked++;
      const variants = parseVariants(m.txt);

      if (variants.length > 0) {
        stat[key].withVariants++;
        const maxH = Math.max(...variants.map((v) => v.h));
        stat[key].maxHeights.push(maxH);
        stat[key].details.push({
          title,
          variants: variants.map((v) => (v.h ? `${v.h}p` : `${Math.round(v.bw / 1000)}k`)).join(','),
          maxH,
          segs: m.txt.split('\n').filter((l) => l.trim() && !l.startsWith('#')).length,
        });
      } else {
        // 没有变体标签 = 单码率，去看 media playlist 里有没有分辨率线索
        stat[key].maxHeights.push(0);
        stat[key].details.push({
          title,
          variants: '(单码率无RESOLUTION)',
          maxH: 0,
          segs: m.txt.split('\n').filter((l) => l.trim() && !l.startsWith('#')).length,
        });
      }
    }
  }

  for (const [key, s] of Object.entries(stat)) {
    const hs = s.maxHeights.filter((h) => h > 0);
    console.log(`\n${'='.repeat(60)}\n${key}  抽查 ${s.checked} 部，带变体 ${s.withVariants} 部`);
    if (hs.length) {
      const dist = {};
      for (const h of hs) dist[h] = (dist[h] || 0) + 1;
      console.log('  最高档分布:', Object.entries(dist).map(([h, n]) => `${h}p×${n}`).join('  '));
    }
    for (const d of s.details) {
      console.log(`  ${String(d.title).padEnd(8)} → ${d.variants || d.err}  ${d.segs ? `分片${d.segs}` : ''}`);
    }
  }

  require('node:fs').writeFileSync('probe-quality.json', JSON.stringify(stat, null, 2));
  console.log('\n明细 → probe-quality.json');
})();
