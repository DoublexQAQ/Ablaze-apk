const { chromium } = require('playwright-core');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = process.env.BASE || 'http://localhost:3000';

(async () => {
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);

  console.log('=== 控制条自动隐藏（严格不交互）===');
  await page.goto(`${BASE}/watch/ffzy__28356/p0/1?source=cms`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => { const v = document.querySelector('video'); return v && v.currentTime > 1; }, { timeout: 45000 }).catch(() => {});

  // 点全屏（这是最后一次交互）
  await page.locator('button[aria-label="全屏播放"]').first().click();
  await page.waitForTimeout(600);

  const opacity = async () =>
    page.evaluate(() => {
      // 找含「倍速」或「线路」的控制条容器
      const all = [...document.querySelectorAll('div')];
      const bar = all.find((d) => d.className && typeof d.className === 'string' && d.className.includes('bg-gradient-to-t') && d.className.includes('bottom-0'));
      return bar ? getComputedStyle(bar).opacity : 'not-found';
    });

  console.log(`  T+0.6s: opacity=${await opacity()}`);

  // 完全静止 2 秒
  await page.waitForTimeout(2000);
  console.log(`  T+2.6s: opacity=${await opacity()}`);

  // 再静止 1.5 秒（总共超 3 秒）
  await page.waitForTimeout(1500);
  const o1 = await opacity();
  console.log(`  T+4.1s: opacity=${o1}  ${parseFloat(o1) < 0.5 ? '✅ 已自动隐藏' : '❌ 仍显示'}`);

  // 点画面唤出
  await page.mouse.click(210, 300);
  await page.waitForTimeout(500);
  const o2 = await opacity();
  console.log(`  点画面后: opacity=${o2}  ${parseFloat(o2) > 0.5 ? '✅ 唤出' : '❌ 没唤出'}`);

  // 再静止 3.5 秒应再次隐藏
  await page.waitForTimeout(3500);
  const o3 = await opacity();
  console.log(`  再等3.5s: opacity=${o3}  ${parseFloat(o3) < 0.5 ? '✅ 再次隐藏' : '❌ 没隐藏'}`);

  await browser.close();
})();
