// 用生产构建测分类页缓存（排除 Vite dev 编译干扰）
const { chromium } = require('playwright-core');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = process.env.BASE || 'http://localhost:4000';

(async () => {
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
  const page = await ctx.newPage();

  console.log('=== 生产构建下的分类页缓存 ===');
  // 首次
  let t = Date.now();
  await page.goto(`${BASE}/category?source=cms`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.body.innerText.includes('国产剧'), { timeout: 30000 }).catch(() => {});
  const first = Date.now() - t;
  const cnt1 = await page.evaluate(() => document.querySelectorAll('button').length);
  console.log(`  首次: ${first}ms, ${cnt1} 个按钮`);

  // 进子分类
  t = Date.now();
  await page.locator('button', { hasText: /^国产剧$/ }).first().click().catch(() => {});
  await page.waitForFunction(() => document.querySelectorAll('a[href*="/detail/"]').length > 0, { timeout: 25000 }).catch(() => {});
  const sub = Date.now() - t;
  console.log(`  进子分类: ${sub}ms`);

  // 返回目录
  t = Date.now();
  await page.locator('button[aria-label="返回分类"]').first().click();
  await page.waitForFunction(() => document.body.innerText.includes('国产剧'), { timeout: 20000 }).catch(() => {});
  const back = Date.now() - t;
  console.log(`  返回目录: ${back}ms`);

  // 再次进子分类（应命中缓存）
  t = Date.now();
  await page.locator('button', { hasText: /^国产剧$/ }).first().click().catch(() => {});
  await page.waitForFunction(() => document.querySelectorAll('a[href*="/detail/"]').length > 0, { timeout: 25000 }).catch(() => {});
  const sub2 = Date.now() - t;
  console.log(`  再进子分类: ${sub2}ms`);
  console.log(`  ${sub2 < sub ? '✅' : '⚠️'} 缓存生效 (${sub}ms → ${sub2}ms)`);

  await browser.close();
})();
