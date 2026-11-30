// 设置页验收：确认播放源已移除，其它项正常
const { chromium } = require('playwright-core');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = 'http://localhost:3000';

(async () => {
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
  const page = await ctx.newPage();

  await page.goto(`${BASE}/profile`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4000);

  // 展开设置
  const opened = await page.getByRole('button', { name: /设置/ }).first().click().then(() => true).catch(() => false);
  console.log('展开设置:', opened);
  await page.waitForTimeout(1500);

  const body = await page.$eval('body', (e) => e.innerText);

  console.log('\n=== 播放源残留检查 ===');
  for (const kw of ['动漫数据源', '影视数据源', '数据源', '选择数据源', '采集站', '非凡资源', '无尽资源', '百度资源']) {
    console.log(`  ${body.includes(kw) ? '❌ 仍有' : '✅ 已移除'}  「${kw}」`);
  }

  console.log('\n=== 设置项应保留 ===');
  for (const kw of ['界面主题色', '播放引擎', '原生播放器', '网页播放器', '检查更新', '清理缓存', '关于 Ablaze']) {
    console.log(`  ${body.includes(kw) ? '✅' : '❌ 缺失'}  「${kw}」`);
  }

  await page.screenshot({ path: require('node:path').join(process.env.TEMP, 'settings-clean.png') });
  console.log('\n截图: ' + require('node:path').join(process.env.TEMP, 'settings-clean.png'));

  await browser.close();
})();
