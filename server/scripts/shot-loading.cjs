const { chromium } = require('playwright-core');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = 'http://localhost:3000';

(async () => {
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const page = await (await browser.newContext({ viewport: { width: 900, height: 520 } })).newPage();
  page.setDefaultNavigationTimeout(45000);

  // 拦截 m3u8 让它慢 2 秒返回，逼出加载 UI
  await page.route('**/api/cms/play/**', async (route) => {
    await new Promise((r) => setTimeout(r, 1800));
    route.continue();
  });

  await page.goto(`${BASE}/watch/ffzy__28356/p0/8?source=cms`, { waitUntil: 'domcontentloaded' });

  // 抓加载界面
  for (let i = 0; i < 6; i++) {
    await page.waitForTimeout(400);
    const info = await page.evaluate(() => {
      const t = document.body.innerText;
      return {
        loading: t.includes('正在加载视频'),
        hint: (t.match(/已缓冲\s*[\d.]+s|正在连接源站/) || [''])[0],
      };
    });
    if (info.loading) {
      console.log(`第 ${i + 1} 次采样: ✅ 加载 UI 显示 | ${info.hint}`);
      await page.screenshot({ path: require('node:path').join(process.env.TEMP, 'loading-ui.png') });
      break;
    } else {
      console.log(`第 ${i + 1} 次采样: 已加载完成`);
    }
  }

  await browser.close();
})();
