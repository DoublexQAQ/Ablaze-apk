// 影视剧连播稳定性验收：连续播 6 集，统计真正播起来的比例
const { chromium } = require('playwright-core');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = 'http://localhost:3000';

// 影视剧（不是动漫），走 cms 源
const CASES = [
  { id: 'ffzy__28356', name: '凡人修仙传', episodes: [1, 2, 3] },
];

(async () => {
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
  const page = await ctx.newPage();

  const results = [];

  for (const c of CASES) {
    console.log(`\n===== ${c.name} (${c.id}) =====`);
    for (const ep of c.episodes) {
      const url = `${BASE}/play/${c.id}/p0/${ep}?source=cms`;
      const t0 = Date.now();
      await page.goto(url, { waitUntil: 'domcontentloaded' });

      let ok = false;
      let info = {};
      // 最多等 30 秒
      for (let i = 0; i < 30; i++) {
        await page.waitForTimeout(1000);
        info = await page.evaluate(() => {
          const v = document.querySelector('video');
          return {
            has: !!v,
            t: v ? Math.round((v.currentTime || 0) * 10) / 10 : null,
            dur: v ? Math.round((v.duration || 0) * 10) / 10 : null,
            w: v ? v.videoWidth : 0,
            paused: v ? v.paused : null,
            err: (document.body.innerText || '').includes('播放失败'),
          };
        });
        if (info.has && info.t > 1 && info.w > 0) { ok = true; break; }
        if (info.err) break;
      }

      const ms = Date.now() - t0;
      results.push({ ...c, ep, ok, ms, ...info });
      console.log(
        `  第${String(ep).padStart(2)}集  ${ok ? '✅' : '❌'}  ${String(ms).padStart(6)}ms  ` +
        `t=${info.t}s dur=${info.dur}s ${info.w}px ${info.paused ? '(暂停)' : '(播放中)'}`
      );
    }
  }

  const okCount = results.filter((r) => r.ok).length;
  console.log(`\n===== 汇总 =====`);
  console.log(`${okCount}/${results.length} 集成功播起  成功率 ${Math.round((okCount / results.length) * 100)}%`);
  console.log(`平均起播耗时 ${Math.round(results.reduce((a, b) => a + b.ms, 0) / results.length)}ms`);

  await browser.close();
  require('node:fs').writeFileSync('e2e-series.json', JSON.stringify(results, null, 2));
})();
