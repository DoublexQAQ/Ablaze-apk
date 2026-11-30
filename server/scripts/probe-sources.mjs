// 采集源稳定性检测：逐个源 × 逐个剧名，测 搜索→详情→播放 三段，统计成功率与耗时
const BASE = process.env.BASE || 'http://localhost:4000';

const TITLES = [
  '庆余年', '狂飙', '三体', '漫长的季节', '隐秘的角落', '人世间',
  '甄嬛传', '琅琊榜', '白夜追凶', '开端', '我的阿勒泰', '繁花',
  '流浪地球', '满江红', '周处除三害', '孤注一掷', '毒液', '沙丘',
];

const SOURCES = ['ffzy', 'wujin', 'bdzy', 'ffzy5'];

async function j(url, ms = 20000) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  const t0 = Date.now();
  try {
    const r = await fetch(url, { signal: c.signal });
    const txt = await r.text();
    let data;
    try { data = JSON.parse(txt); } catch { return { ok: false, ms: Date.now() - t0, err: `非JSON ${txt.slice(0, 40)}` }; }
    if (data.code !== 0) return { ok: false, ms: Date.now() - t0, err: data.message || 'code!=0' };
    return { ok: true, ms: Date.now() - t0, data: data.data };
  } catch (e) {
    return { ok: false, ms: Date.now() - t0, err: e.name === 'AbortError' ? '超时' : String(e.message || e) };
  } finally {
    clearTimeout(t);
  }
}

const stat = {
  bySource: {},
  byStage: { search: { ok: 0, fail: 0 }, detail: { ok: 0, fail: 0 }, play: { ok: 0, fail: 0 }, stream: { ok: 0, fail: 0 } },
  errors: {},
};

function bump(m) {
  const k = Object.keys(m).map((x) => `${x}=${m[x]}`).join(' ');
  stat.errors[k] = (stat.errors[k] || 0) + 1;
}

async function probeSource(src) {
  const s = { src, search: { ok: 0, fail: 0, ms: [] }, detail: { ok: 0, fail: 0, ms: [] }, play: { ok: 0, fail: 0, ms: [] }, stream: { ok: 0, fail: 0, ms: [] }, titles: 0, missing: [] };

  for (const title of TITLES) {
    const r = await j(`${BASE}/api/cms/search?wd=${encodeURIComponent(title)}&sources=${src}`, 25000);
    s.titles++;
    if (!r.ok) {
      s.search.fail++;
      stat.byStage.search.fail++;
      bump({ stage: 'search', src, err: r.err });
      continue;
    }
    s.search.ok++;
    stat.byStage.search.ok++;
    s.search.ms.push(r.ms);

    const hit = (r.data.list || [])[0];
    if (!hit) {
      s.missing.push(title);
      continue;
    }

    const d = await j(`${BASE}/api/cms/detail/${hit.id}`, 25000);
    if (!d.ok) {
      s.detail.fail++;
      stat.byStage.detail.fail++;
      bump({ stage: 'detail', src, err: d.err });
      continue;
    }
    s.detail.ok++;
    stat.byStage.detail.ok++;
    s.detail.ms.push(d.ms);

    const pl = d.data.playlists?.[0];
    if (!pl || !pl.episodes?.length) {
      s.play.fail++;
      stat.byStage.play.fail++;
      bump({ stage: 'play', src, err: '无剧集' });
      continue;
    }

    const p = await j(`${BASE}/api/cms/play/${hit.id}/${pl.id}/1`, 25000);
    if (!p.ok) {
      s.play.fail++;
      stat.byStage.play.fail++;
      bump({ stage: 'play', src, err: p.err });
      continue;
    }
    s.play.ok++;
    stat.byStage.play.ok++;
    s.play.ms.push(p.ms);

    // 拉一次 m3u8 确认流真能出
    const t0 = Date.now();
    try {
      const c = new AbortController();
      const tt = setTimeout(() => c.abort(), 20000);
      const r2 = await fetch(`${BASE}${p.data.playUrl}`, { signal: c.signal });
      const body = await r2.text();
      clearTimeout(tt);
      if (r2.ok && body.includes('#EXTM3U')) {
        s.stream.ok++;
        stat.byStage.stream.ok++;
        s.stream.ms.push(Date.now() - t0);
      } else {
        s.stream.fail++;
        stat.byStage.stream.fail++;
        bump({ stage: 'stream', src, err: `HTTP ${r2.status}` });
      }
    } catch (e) {
      s.stream.fail++;
      stat.byStage.stream.fail++;
      bump({ stage: 'stream', src, err: e.name === 'AbortError' ? '超时' : String(e.message || e) });
    }
  }
  return s;
}

const pct = (a, b) => (b === 0 ? '—' : `${Math.round((a / b) * 100)}%`);
const avg = (arr) => (arr.length === 0 ? 0 : Math.round(arr.reduce((x, y) => x + y, 0) / arr.length));
const p90 = (arr) => {
  if (arr.length === 0) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * 0.9))];
};

(async () => {
  console.log(`探测 ${SOURCES.length} 个源 × ${TITLES.length} 部剧\n`);
  const results = [];
  for (const src of SOURCES) {
    const s = await probeSource(src);
    results.push(s);
    const n = s.titles;
    console.log(
      `[${src}]  搜索 ${pct(s.search.ok, n)} (avg ${avg(s.search.ms)}ms p90 ${p90(s.search.ms)}ms)  ` +
      `详情 ${pct(s.detail.ok, s.search.ok)} (avg ${avg(s.detail.ms)}ms)  ` +
      `取址 ${pct(s.play.ok, s.detail.ok)}  ` +
      `流 ${pct(s.stream.ok, s.play.ok)}`
    );
    if (s.missing.length) console.log(`        搜不到：${s.missing.join(' / ')}`);
  }

  console.log('\n===== 分段总计 =====');
  for (const [k, v] of Object.entries(stat.byStage)) {
    console.log(`${k.padEnd(7)} ${v.ok} 成功 / ${v.fail} 失败  → ${pct(v.ok, v.ok + v.fail)}`);
  }

  console.log('\n===== 失败原因分布 =====');
  const sorted = Object.entries(stat.errors).sort((a, b) => b[1] - a[1]);
  if (sorted.length === 0) console.log('（无失败）');
  for (const [k, v] of sorted) console.log(`${String(v).padStart(3)}×  ${k}`);

  const fs = await import('node:fs');
  fs.writeFileSync('probe-result.json', JSON.stringify(results, null, 2));
  console.log('\n明细已写入 probe-result.json');
})();
