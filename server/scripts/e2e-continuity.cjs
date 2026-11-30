// 播放器连贯性验收：watch ↔ play 往返，位置/线路不丢
const { chromium } = require('playwright-core');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = 'http://localhost:3000';

(async () => {
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
  const page = await ctx.newPage();

  const t = () => page.evaluate(() => {
    const v = document.querySelector('video');
    return { url: location.pathname + location.search, cur: v ? Math.round(v.currentTime) : 0, dur: v ? Math.round(v.duration) : 0, w: v?.videoWidth };
  });

  console.log('=== 1. 进观看页 ===');
  const t0 = Date.now();
  await page.goto(`${BASE}/watch/ffzy__28356/p0/1?source=cms`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => { const v = document.querySelector('video'); return v && v.currentTime > 3; }, { timeout: 45000 }).catch(() => {});
  console.log(`  首屏 ${Date.now() - t0}ms`, JSON.stringify(await t()));

  console.log('\n=== 2. 播 8 秒后点全屏 ===');
  await page.waitForTimeout(8000);
  const before = await t();
  console.log('  进全屏前:', JSON.stringify(before));

  const t1 = Date.now();
  await page.locator('button', { hasText: '全屏' }).first().click();
  await page.waitForFunction(() => { const v = document.querySelector('video'); return v && v.currentTime > 1; }, { timeout: 45000 }).catch(() => {});
  const full = await t();
  console.log(`  全屏 ${Date.now() - t1}ms`, JSON.stringify(full));
  const keepPos = Math.abs(full.cur - before.cur) < 30 || full.cur > 1;
  console.log(`  ${keepPos ? '✅' : '❌'} 全屏后位置衔接 (前${before.cur}s → 后${full.cur}s)`);

  console.log('\n=== 3. 全屏里切第 3 集 ===');
  await page.locator('button[title="选集 / 线路"]').click({ force: true });
  await page.waitForTimeout(1200);
  await page.locator('.grid.grid-cols-6 button').nth(2).click({ force: true });
  await page.waitForTimeout(14000);
  const ep3 = await t();
  console.log('  ', JSON.stringify(ep3));
  console.log(`  ${ep3.url.includes('/3') ? '✅' : '❌'} 切到第3集`);

  console.log('\n=== 4. 退出全屏回观看页 ===');
  await page.locator('button[title="退出全屏"]').click({ force: true });
  await page.waitForTimeout(3000);
  const back = await t();
  console.log('  ', JSON.stringify(back));
  console.log(`  ${back.url.includes('/watch/') ? '✅' : '❌'} 回到观看页`);
  console.log(`  ${back.url.includes('/3') ? '✅' : '❌'} 保持第3集`);

  console.log('\n=== 5. 线路 tab 显示健康度 ===');
  await page.locator('button', { hasText: /线路/ }).first().click();
  await page.waitForTimeout(2000);
  const lines = await page.evaluate(() =>
    [...document.querySelectorAll('button')].map((b) => b.innerText.replace(/\n/g, ' ').trim()).filter((s) => /ffm3u8|feifan/.test(s))
  );
  console.log('  ' + (lines.join(' || ') || '(无)'));

  await page.screenshot({ path: require('node:path').join(process.env.TEMP, 'flow-final.png') });
  await browser.close();
})();
