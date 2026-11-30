// 分类页兄弟标签条验证
const { chromium } = require('playwright-core');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = 'http://localhost:3000';

(async () => {
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
  const page = await ctx.newPage();

  for (const [id, expect] of [['29', '国产动漫'], ['13', '国产剧'], ['6', '动作片']]) {
    await page.goto(`${BASE}/category/${id}?source=cms`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(6500);
    const title = await page.$eval('h1', (e) => e.textContent?.trim());
    const tabs = await page.$$eval('button', (els) =>
      els.map((e) => e.textContent?.trim()).filter((t) => t && t.length < 8 && !/搜索|加载|全部|返回/.test(t))
    );
    const cards = await page.$$eval('a[href*="/detail/"]', (e) => e.length);
    console.log(`\n/category/${id}  →  标题「${title}」  卡片 ${cards} 张`);
    console.log(`  兄弟标签: ${tabs.slice(0, 12).join(' | ') || '(无)'}`);
    await page.screenshot({ path: require('node:path').join(process.env.TEMP, `cat-${id}.png`) });
  }

  await browser.close();
})();
