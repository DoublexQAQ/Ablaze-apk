// 精简版：只验证历史栈不堆叠 + 返回链
const { chromium } = require('playwright-core');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = process.env.BASE || 'http://localhost:4000';

(async () => {
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000);

  const len = () => page.evaluate(() => window.history.length);
  const url = () => page.url().replace(BASE, '') || '/';

  await page.goto(`${BASE}/cms`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(5000);
  console.log(`起始 ${await url()} len=${await len()}`);

  // 反复点三个 tab 共 6 次
  for (let i = 0; i < 2; i++) {
    for (const p of ['/category', '/profile', '/cms']) {
      await page.evaluate((path) => {
        const btns = [...document.querySelectorAll('nav button')];
        const hit = btns.find((b) => (b.textContent || '').includes(
          path === '/cms' ? '主页' : path === '/category' ? '分类' : '我的'
        ));
        hit?.click();
      }, p);
      await page.waitForTimeout(900);
    }
  }
  const finalLen = await len();
  console.log(`切tab 6 次后 ${await url()} len=${finalLen}  ${finalLen <= 3 ? '✅ 没堆栈' : '❌ 堆栈了'}`);

  // 详情 → 观看 → 返回
  await page.goto(`${BASE}/detail/ffzy__28356?source=cms`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4000);
  const lenDetail = await len();
  await page.locator('button', { hasText: /立即播放|继续看/ }).first().click().catch(() => {});
  await page.waitForTimeout(4000);
  const lenWatch = await len();
  console.log(`详情 len=${lenDetail} → 观看 len=${lenWatch}  ${lenWatch === lenDetail + 1 ? '✅ 只加1' : '⚠️ 加了' + (lenWatch - lenDetail)}`);

  // 点观看页返回
  await page.locator('button[aria-label="返回详情"]').first().click().catch(() => {});
  await page.waitForTimeout(2500);
  console.log(`观看页返回 → ${await url()} len=${await len()}`);

  // 详情页返回
  await page.mouse.click(25, 25);
  await page.waitForTimeout(2500);
  const finalUrl = await url();
  console.log(`详情页返回 → ${finalUrl}  ${finalUrl === '/cms' ? '✅ 到主页' : '❌ 没到主页'}`);

  await browser.close();
})();
