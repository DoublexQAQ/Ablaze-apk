// 多轮波动测试：同一批剧重复打，看耗时分位与失败是否波动
const BASE = process.env.BASE || 'http://localhost:4000';
const ROUNDS = Number(process.env.ROUNDS || 3);

const TITLES = ['庆余年', '狂飙', '三体', '漫长的季节', '繁花', '满江红', '周处除三害', '沙丘'];
const SOURCES = ['ffzy', 'wujin', 'bdzy', 'ffzy5'];

async function timed(url, ms = 30000) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  const t0 = Date.now();
  try {
    const r = await fetch(url, { signal: c.signal });
    const txt = await r.text();
    let json = null;
    try { json = JSON.parse(txt); } catch {}
    return { ms: Date.now() - t0, status: r.status, ok: r.ok && json && json.code === 0, json, err: json ? null : `非JSON:${txt.slice(0, 30)}` };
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
  const perSource = {};
  for (const src of SOURCES) perSource[src] = { ms: [], fail: 0, n: 0, slow: 0 };

  for (let r = 1; r <= ROUNDS; r++) {
    for (const src of SOURCES) {
      for (const title of TITLES) {
        const res = await timed(`${BASE}/api/cms/search?wd=${encodeURIComponent(title)}&sources=${src}`);
        perSource[src].n++;
        perSource[src].ms.push(res.ms);
        if (!res.ok) {
          perSource[src].fail++;
          console.log(`  ✗ R${r} ${src} "${title}" ${res.err || res.status} (${res.ms}ms)`);
        }
        if (res.ms > 3000) {
          perSource[src].slow++;
          console.log(`  ⏱ R${r} ${src} "${title}" ${res.ms}ms [慢]`);
        }
      }
    }
    console.log(`-- 第 ${r} 轮完成 --`);
  }

  console.log('\n===== 耗时分布（毫秒）=====');
  console.log('源      样本  中位  p90   p99   最大   失败   超3s');
  for (const [src, d] of Object.entries(perSource)) {
    console.log(
      `${src.padEnd(7)} ${String(d.n).padStart(4)}  ${String(pct(d.ms, 0.5)).padStart(4)}  ${String(pct(d.ms, 0.9)).padStart(4)}  ${String(pct(d.ms, 0.99)).padStart(4)}  ${String(Math.max(...d.ms)).padStart(6)}  ${String(d.fail).padStart(4)}  ${String(d.slow).padStart(5)}`
    );
  }

  const allMs = Object.values(perSource).flatMap((d) => d.ms);
  console.log(`\n全局：p50 ${pct(allMs, 0.5)}ms  p90 ${pct(allMs, 0.9)}ms  p99 ${pct(allMs, 0.99)}ms  max ${Math.max(...allMs)}ms`);
  console.log(`超过 3 秒的请求占比：${((allMs.filter((x) => x > 3000).length / allMs.length) * 100).toFixed(0)}%`);
})();
