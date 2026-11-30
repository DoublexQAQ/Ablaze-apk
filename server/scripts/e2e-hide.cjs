const { chromium } = require('playwright-core');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = process.env.BASE || 'http://localhost:3000';

(async () => {
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);

  console.log('=== 1. 主页分类 ===');
  await page.goto(`${BASE}/cms`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.body.innerText.length > 400, { timeout: 40000 }).catch(() => {});
  await page.waitForTimeout(3000);
  const h2s = await page.evaluate(() =>
    [...document.querySelectorAll('h2')].map((h) => h.textContent.trim()).filter(Boolean)
  );
  console.log('  分类行:', h2s.join(' → ') || '(空)');
  console.log(`  ${/国产剧|大陆剧/.test(h2s[0] || '') ? '✅' : '❌'} 首行国产剧`);
  console.log(`  ${h2s.some((n) => /动漫/.test(n)) ? '✅' : '❌'} 有动漫行`);
  const empty = await page.evaluate(() => document.body.innerText.includes('这个源没返回内容'));
  console.log(`  ${!empty ? '✅' : '❌'} 没有空状态`);

  console.log('\n=== 2. 全屏控制条自动隐藏 ===');
  await page.goto(`${BASE}/watch/ffzy__28356/p0/1?source=cms`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => { const v = document.querySelector('video'); return v && v.currentTime > 1; }, { timeout: 45000 }).catch(() => {});
  await page.locator('button[aria-label="全屏播放"]').first().click();
  await page.waitForTimeout(1000);

  // 刚进全屏应该有控制条
  const ctrlSel = 'div[class*="cursor-pointer"]';
  let visible = await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    return getComputedStyle(el).opacity;
  }, ctrlSel);
  console.log(`  刚进全屏 opacity=${visible}  ${parseFloat(visible) > 0.5 ? '✅ 显示' : '❌ 隐藏'}`);

  // 等 4 秒（超 3 秒阈值）
  await page.waitForTimeout(4200);
  const after = await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    return el ? getComputedStyle(el).opacity : null;
  }, ctrlSel);
  console.log(`  4秒后 opacity=${after}  ${parseFloat(after) < 0.5 ? '✅ 已自动隐藏' : '❌ 没隐藏'}`);

  // 点画面唤出
  await page.mouse.click(210, 450);
  await page.waitForTimeout(500);
  const back = await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    return el ? getComputedStyle(el).opacity : null;
  }, ctrlSel);
  console.log(`  点画面后 opacity=${back}  ${parseFloat(back) > 0.5 ? '✅ 唤出' : '❌ 没唤出'}`);

  await page.screenshot({ path: require('node:path').join(process.env.TEMP, 'hide-ctrl.png') });
  await browser.close();
})();
