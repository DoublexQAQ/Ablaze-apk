// 导航改版验收：底栏三项、分类页目录、分类列表、返回
const { chromium } = require('playwright-core');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = 'http://localhost:3000';

(async () => {
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
  const page = await ctx.newPage();
  const shots = [];
  const shot = async (n) => {
    const p = require('node:path').join(process.env.TEMP, `nav-${n}.png`);
    await page.screenshot({ path: p });
    shots.push(p);
  };

  console.log('=== 1. 主页：底栏标签 ===');
  await page.goto(`${BASE}/cms`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(9000);
  const navLabels = await page.$$eval('nav a span', (els) => els.map((e) => e.textContent?.trim()).filter(Boolean));
  console.log('底栏:', navLabels.join(' | '));
  const headerText = await page.$eval('header', (e) => e.innerText.split('\n').slice(0, 3).join(' / '));
  console.log('头部:', headerText);
  await shot('home');

  console.log('\n=== 2. 点底栏「分类」 ===');
  await page.getByRole('link', { name: '分类' }).click();
  await page.waitForTimeout(5000);
  console.log('URL:', page.url());
  const catText = await page.$eval('body', (e) => e.innerText.slice(0, 400));
  console.log('页面内容:\n' + catText);
  await shot('category-list');

  console.log('\n=== 3. 点「国产动漫」进列表 ===');
  const clicked = await page.getByRole('button', { name: /国产动漫/ }).first().click().then(() => true).catch(() => false);
  console.log('点击成功:', clicked);
  await page.waitForTimeout(7000);
  console.log('URL:', page.url());
  const gridCount = await page.$$eval('a[href*="/detail/"]', (els) => els.length);
  console.log('卡片数:', gridCount);
  await shot('category-detail');

  console.log('\n=== 4. 底栏此时高亮哪个 ===');
  const activeLabels = await page.$$eval('nav a', (els) =>
    els.filter((e) => e.querySelector('span')?.className.includes('font-bold')).map((e) => e.innerText.trim())
  );
  console.log('激活项:', activeLabels.join(',') || '(无)');

  console.log('\n=== 5. 旧路径 /anime 是否重定向 ===');
  await page.goto(`${BASE}/anime`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);
  console.log('/anime →', page.url());

  await page.goto(`${BASE}/movies`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);
  console.log('/movies →', page.url());

  await browser.close();
  console.log('\n截图:', shots.join('\n      '));
})();
