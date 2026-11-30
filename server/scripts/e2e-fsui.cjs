// 验收：全屏 UI（返回键跟随隐藏 / 选集选源可用 / 点击唤出）
const { chromium } = require('playwright-core');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = process.env.BASE || 'http://localhost:3000';

(async () => {
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 640, height: 360 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(45000);
  page.setDefaultNavigationTimeout(45000);

  await page.goto(`${BASE}/watch/ffzy__28356/p0/1?source=cms`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => { const v = document.querySelector('video'); return v && v.currentTime > 1; }, { timeout: 45000 }).catch(() => {});

  // 进全屏
  await page.locator('button[aria-label="全屏播放"]').first().click();
  await page.waitForTimeout(800);

  const state = async () =>
    page.evaluate(() => {
      const backBtn = document.querySelector('button[aria-label="退出全屏"]');
      const bar = [...document.querySelectorAll('div')].find(
        (d) => d.className && typeof d.className === 'string' && d.className.includes('bg-gradient-to-t') && d.className.includes('bottom-0')
      );
      return {
        backOpacity: backBtn ? getComputedStyle(backBtn).opacity : 'none',
        barOpacity: bar ? getComputedStyle(bar).opacity : 'none',
      };
    });

  console.log('=== 1. 刚进全屏 ===');
  console.log('  ', JSON.stringify(await state()));

  console.log('\n=== 2. 等 4 秒（无操作）===');
  await page.waitForTimeout(4000);
  const s2 = await state();
  console.log('  ', JSON.stringify(s2));
  console.log(`  ${parseFloat(s2.barOpacity) < 0.5 ? '✅' : '❌'} 控制条自动隐藏`);
  console.log(`  ${parseFloat(s2.backOpacity) < 0.5 ? '✅' : '❌'} 返回键一起隐藏`);

  console.log('\n=== 3. 点画面唤出 ===');
  await page.locator('video').click({ position: { x: 320, y: 180 } });
  await page.waitForTimeout(700);
  const s3 = await state();
  console.log('  ', JSON.stringify(s3));
  console.log(`  ${parseFloat(s3.barOpacity) > 0.5 ? '✅' : '❌'} 控制条唤出`);
  console.log(`  ${parseFloat(s3.backOpacity) > 0.5 ? '✅' : '❌'} 返回键一起出现`);

  console.log('\n=== 4. 点「选集」应弹出面板 ===');
  await page.locator('button', { hasText: /^选集$/ }).first().click({ force: true });
  await page.waitForTimeout(900);
  const panel = await page.evaluate(() => {
    const p = [...document.querySelectorAll('div')].find(
      (d) => d.className && typeof d.className === 'string' && d.className.includes('right-0') && d.className.includes('max-w-[340px]')
    );
    return p ? { found: true, text: (p.innerText || '').slice(0, 60).replace(/\n/g, ' | ') } : { found: false };
  });
  console.log('  ', JSON.stringify(panel));
  console.log(`  ${panel.found ? '✅ 选集面板弹出' : '❌ 没弹出'}`);

  if (panel.found) {
    // 切到线路 tab
    await page.locator('button', { hasText: /线路 \d/ }).first().click({ force: true });
    await page.waitForTimeout(700);
    const lineText = await page.evaluate(() => {
      const p = [...document.querySelectorAll('div')].find(
        (d) => d.className && typeof d.className === 'string' && d.className.includes('max-w-[340px]')
      );
      return (p?.innerText || '').slice(0, 100).replace(/\n/g, ' | ');
    });
    console.log('  线路tab内容:', lineText);
    console.log(`  ${/ffm3u8|feifan/.test(lineText) ? '✅ 线路可选' : '❌ 线路没显示'}`);
  }

  await page.screenshot({ path: require('node:path').join(process.env.TEMP, 'fs-panel.png') });
  await browser.close();
})();
