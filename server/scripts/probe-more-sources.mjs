// 大规模源扫描：只看「搜索能通 + 分片是真 TS/fMP4」的源
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/122.0.0.0';

// 候选：网上公开的苹果CMS采集站（2026-11 在用的）
const CANDIDATES = [
  // 一线大源
  ['ffzy', 'https://api.ffzyapi.com/api.php/provide/vod'],
  ['ffzy5', 'https://ffzy5.tv/api.php/provide/vod'],
  ['lziapi', 'https://cj.lziapi.com/api.php/provide/vod'],
  ['lzi', 'https://cj.lzcaiji.com/api.php/provide/vod'],
  ['dyttzy', 'https://caiji.dyttzyapi.com/api.php/provide/vod'],
  ['1080zyku', 'https://json.1080zyku.com/api.php/provide/vod'],
  ['ukuapi', 'https://api.ukuapi.com/api.php/provide/vod'],
  ['tiankong', 'https://api.tiankongapi.com/api.php/provide/vod'],
  ['heimuer', 'https://json.heimuer.xyz/api.php/provide/vod'],
  ['hongniu', 'https://www.hongniuzy2.com/api.php/provide/vod'],
  ['baiwan', 'https://api.baiwanzy.com/api.php/provide/vod'],
  ['maotai', 'https://caiji.maotaizy.cc/api.php/provide/vod'],
  ['wolong', 'https://collect.wolongzyw.com/api.php/provide/vod'],
  ['ikun', 'https://api.ikunzy.com/api.php/provide/vod'],
  ['subo', 'https://subocaiji.com/api.php/provide/vod'],
  ['mozhua', 'https://mozhuazy.com/api.php/provide/vod'],
  ['bfzy', 'https://bfzyapi.com/api.php/provide/vod'],
  ['wujin', 'https://api.wujinapi.com/api.php/provide/vod'],
  ['bdzy', 'https://api.apibdzy.com/api.php/provide/vod'],
  // 二线备选
  ['kuaikan', 'https://kuaikan-api.com/api.php/provide/vod'],
  ['sdmovie', 'https://api.sdmovie.top/api.php/provide/vod'],
  ['360zy', 'https://360zy.com/api.php/provide/vod'],
  ['aiyifan', 'https://api.aiyifan.com/api.php/provide/vod'],
  ['zuidazy', 'https://api.zuidazy.com/api.php/provide/vod'],
  ['yongjiu', 'https://api.yongjiuzy.cc/api.php/provide/vod'],
  ['huya', 'https://api.huyaapi.com/api.php/provide/vod'],
  ['xiaohe', 'https://api.xiaoheizy.com/api.php/provide/vod'],
  ['liangzi', 'https://cj.liangziyy.com/api.php/provide/vod'],
  ['jinying', 'https://api.jinyingzy.com/api.php/provide/vod'],
  ['xingchen', 'https://api.xingchengzy.com/api.php/provide/vod'],
  ['dadayy', 'https://api.dadayy.com/api.php/provide/vod'],
  ['feifan2', 'https://api.ffzyapi.com/api.php/provide/vod?ac=list'],
  ['kuaile', 'https://api.kuailezy.com/api.php/provide/vod'],
  ['shenma', 'https://api.shenmazy.com/api.php/provide/vod'],
  ['yingshi', 'https://api.yingshi.tv/api.php/provide/vod'],
  ['piaohua', 'https://api.piaohuazy.com/api.php/provide/vod'],
  ['tianyi', 'https://api.tianyiapi.com/api.php/provide/vod'],
  ['youku', 'https://api.youkuapi.com/api.php/provide/vod'],
  ['bilibili', 'https://api.bilibili-api.com/api.php/provide/vod'],
];

const TITLES = ['庆余年', '狂飙', '三体'];

async function timed(url, ms = 8000, ref) {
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
  if (buf[0] === 0xff && buf[1] === 0xd8) return false;
  if (buf[0] === 0x89 && buf[1] === 0x50) return false;
  if (buf[0] === 0x47) return true;
  const box = buf.subarray(4, 8).toString('ascii');
  return ['ftyp', 'styp', 'moof', 'sidx'].includes(box);
}

(async () => {
  const alive = [];

  for (const [name, api] of CANDIDATES) {
    const apiOrigin = new URL(api).origin;
    let good = 0, tried = 0, maxH = 0, segMs = 0, firstTitle = '';

    for (const title of TITLES) {
      tried++;
      const sr = await timed(`${api}?ac=videolist&wd=${encodeURIComponent(title)}`, 8000);
      if (!sr.ok) continue;
      let j;
      try { j = JSON.parse(sr.buf.toString('utf8')); } catch { continue; }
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

      const m = await timed(master, 8000, apiOrigin + '/');
      if (!m.ok) continue;
      const mt = m.buf.toString('utf8');
      if (!mt.includes('#EXTM3U')) continue;

      // 最高分辨率
      let h = 0;
      for (const line of mt.split('\n')) {
        const r2 = line.match(/RESOLUTION=\d+x(\d+)/);
        if (r2) h = Math.max(h, Number(r2[1]));
      }

      // 找子清单首分片
      const base = master.slice(0, master.lastIndexOf('/') + 1);
      const nonComment = mt.split('\n').map((s) => s.trim()).filter((s) => s && !s.startsWith('#'));
      let mediaUrl = master;
      let mediaBody = mt;
      if (nonComment[0]?.includes('.m3u8')) {
        mediaUrl = nonComment[0].startsWith('http') ? nonComment[0] : base + nonComment[0];
        const mb = await timed(mediaUrl, 8000, apiOrigin + '/');
        if (!mb.ok) continue;
        mediaBody = mb.buf.toString('utf8');
      }

      const mbase = mediaUrl.slice(0, mediaUrl.lastIndexOf('/') + 1);
      const seg = mediaBody.split('\n').map((s) => s.trim()).filter((s) => s && !s.startsWith('#'))[0];
      if (!seg) continue;
      const segUrl = seg.startsWith('http') ? seg : mbase + seg;

      const sg = await timed(segUrl, 12000, apiOrigin + '/');
      if (sg.ok && segOk(sg.buf)) {
        good++;
        if (h > maxH) maxH = h;
        if (!firstTitle) firstTitle = `${title}(${Math.round(sg.buf.length / 1024)}KB)`;
        segMs = sg.ms;
      }
    }

    if (good > 0) {
      const name2 = String(name).padEnd(10);
      console.log(`✅ ${name2} 可播 ${good}/${tried}  最高${String(maxH).padStart(4)}p  分片${segMs}ms  ${firstTitle}`);
      alive.push({ key: name, api, maxH, segMs, good, tried });
    } else {
      console.log(`❌ ${String(name).padEnd(10)} 不可用`);
    }
  }

  console.log(`\n${'='.repeat(60)}`);
  console.log(`可用源: ${alive.length}/${CANDIDATES.length}`);
  console.log('='.repeat(60));
  alive.sort((a, b) => b.maxH - a.maxH || b.good - a.good);
  for (const s of alive) {
    console.log(`  ${String(s.maxH).padStart(4)}p  ${String(s.key).padEnd(10)} ${s.api}`);
  }
  require('node:fs').writeFileSync('probe-sources-alive.json', JSON.stringify(alive, null, 2));
  console.log('\n→ probe-sources-alive.json');
})();
