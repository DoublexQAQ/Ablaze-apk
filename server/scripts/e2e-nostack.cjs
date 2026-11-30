// 防套壳验证：模拟真实用户路径，检查历史栈深度
const { chromium } = require('playwright-core');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = 'http://localhost:4000';

(async () => {
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
  const page = await ctx.newPage();

  const len = () => page.evaluate(() => window.history.length);
  const url = () => page.url().replace(BASE, '') || '/';

  console.log('=== 模拟用户路径 ===');
  await page.goto(`${BASE}/cms`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(6000);
  console.log(`起始: ${await url()}  history.length=${await len()}`);

  // 主页 → 分类
  await page.locator('a[href="/category"]').first().click().catch(() => page.goto(`${BASE}/category?source=cms`));
  await page.waitForTimeout(3000);
  console.log(`点分类: ${await url()}  len=${await len()}`);

  // 分类 → 子分类
  await page.locator('button', { hasText: /^国产剧$/ }).first().click().catch(() => {});
  await page.waitForTimeout(3000);
  console.log(`进子类: ${await url()}  len=${await len()}`);

  // 子分类 → 详情
  await page.locator('a[href*="/detail/"]').first().click().catch(() => {});
  await page.waitForTimeout(4000);
  console.log(`进详情: ${await url()}  len=${await len()}`);

  // 详情 → 观看
  await page.locator('button', { hasText: /立即播放|继续看/ }).first().click().catch(() => {});
  await page.waitForTimeout(5000);
  console.log(`看播放: ${await url()}  len=${await len()}`);

  // 我的
  await page.goto(`${BASE}/profile`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2000);
  console.log(`去我的: ${await url()}  len=${await len()}`);

  // 反复点底部导航（应不增栈）
  for (let i = 0; i < 3; i++) {
    await page.locator('a[href="/cms"]').first().click().catch(() => {});
    await page.waitForTimeout(700);
    await page.locator('a[href="/profile"]').first().click().catch(() => {});
    await page.waitForTimeout(700);
  }
  console.log(`反复切tab后: ${await url()}  len=${await len()}  ${(await len()) <= 4 ? '✅ 没堆栈' : '❌ 堆栈了'}`);

  console.log('\n=== 连续返回直到主页 ===');
  for (let i = 1; i <= 5; i++) {
    const before = await url();
    await page.goBack().catch(() => {});
    await page.waitForTimeout(1000);
    const after = await url();
    console.log(`  返回${i}: ${before} → ${after}`);
    if (!after || after === '/cms') {
      console.log(`  ✅ 第 ${i} 次回到主页`);
      break;
    }
  }

  await browser.close();
})();
