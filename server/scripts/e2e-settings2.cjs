const { chromium } = require('playwright-core');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = 'http://localhost:3000';

(async () => {
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const page = await (await browser.newContext({ viewport: { width: 420, height: 900 } })).newPage();
  page.setDefaultNavigationTimeout(45000);

  await page.goto(`${BASE}/profile`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4000);

  // 展开设置
  await page.locator('button', { hasText: /^设置$/ }).first().click().catch(() => {});
  await page.waitForTimeout(1200);

  const body = await page.evaluate(() => document.body.innerText);
  console.log('=== 播放引擎已删 ===');
  for (const kw of ['播放引擎', '原生播放器', '网页播放器']) {
    console.log(`  ${body.includes(kw) ? '❌ 仍有' : '✅ 已移除'}  「${kw}」`);
  }

  console.log('\n=== 设置项应保留 ===');
  for (const kw of ['界面主题色', '检查更新', '清理缓存', '关于 Ablaze']) {
    console.log(`  ${body.includes(kw) ? '✅' : '❌ 缺失'}  「${kw}」`);
  }

  await page.screenshot({ path: require('node:path').join(process.env.TEMP, 'settings-noplayer.png') });
  await browser.close();
})();
