// 广度验收：8 部影视剧 × 各 1 集，看整体成功率
const { chromium } = require('playwright-core');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = 'http://localhost:3000';

async function search(title) {
  const r = await fetch(`${BASE}/api/cms/search?wd=${encodeURIComponent(title)}&sources=ffzy,ffzy5`);
  const j = await r.json();
  const hit = (j.data?.list || [])[0];
  return hit || null;
}

(async () => {
  const titles = ['庆余年', '狂飙', '三体', '繁花', '满江红', '开端', '甄嬛传', '漫长的季节'];
  const found = [];
  for (const t of titles) {
    const h = await search(t);
    if (h) found.push({ title: t, id: h.id, name: h.title });
    else console.log(`  ✗ 搜不到「${t}」`);
  }
  console.log(`\n搜到 ${found.length}/${titles.length} 部\n`);

  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
  const page = await ctx.newPage();
  const results = [];

  for (const f of found) {
    const url = `${BASE}/play/${f.id}/p0/1?source=cms`;
    const t0 = Date.now();
    await page.goto(url, { waitUntil: 'domcontentloaded' });

    let ok = false;
    let info = {};
    for (let i = 0; i < 30; i++) {
      await page.waitForTimeout(1000);
      info = await page.evaluate(() => {
        const v = document.querySelector('video');
        return {
          t: v ? Math.round((v.currentTime || 0) * 10) / 10 : null,
          dur: v ? Math.round((v.duration || 0)) : null,
          w: v ? v.videoWidth : 0,
          h: v ? v.videoHeight : 0,
          paused: v ? v.paused : null,
          err: (document.body.innerText || '').includes('播放失败'),
        };
      });
      if (info.t > 1 && info.w > 0) { ok = true; break; }
      if (info.err) break;
    }
    const ms = Date.now() - t0;
    results.push({ ...f, ok, ms, ...info });
    console.log(`  ${ok ? '✅' : '❌'} ${f.name.padEnd(16)} ${String(ms).padStart(6)}ms  ${info.w}x${info.h}  ${info.dur}s  ${info.paused ? '暂停' : '播放'}`);
  }

  const okN = results.filter((r) => r.ok).length;
  console.log(`\n===== 汇总 =====`);
  console.log(`${okN}/${results.length} 部成功  ${Math.round((okN / results.length) * 100)}%`);
  const okMs = results.filter((r) => r.ok).map((r) => r.ms).sort((a, b) => a - b);
  if (okMs.length) console.log(`起播耗时 中位 ${okMs[Math.floor(okMs.length / 2)]}ms  min ${okMs[0]}ms  max ${okMs[okMs.length - 1]}ms`);

  await browser.close();
  require('node:fs').writeFileSync('e2e-catalog.json', JSON.stringify(results, null, 2));
})();
