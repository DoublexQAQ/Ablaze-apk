// 量化页面切换卡顿：详情→观看→全屏→返回，各步耗时
const { chromium } = require('playwright-core');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = 'http://localhost:3000';

(async () => {
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
  const page = await ctx.newPage();

  // 记录所有导航耗时
  const navs = [];
  page.on('framenavigated', (f) => {
    if (f === page.mainFrame()) navs.push({ t: Date.now(), url: f.url() });
  });

  const T = () => Date.now();
  const st = () => page.evaluate(() => {
    const v = document.querySelector('video');
    return { url: location.pathname + location.search, t: v ? Math.round(v.currentTime) : 0, w: v?.videoWidth || 0 };
  });

  console.log('=== 冷启动详情页 ===');
  let t = T();
  await page.goto(`${BASE}/detail/ffzy__28356?source=cms`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.body.innerText.includes('立即播放') || document.body.innerText.includes('继续看'), { timeout: 40000 }).catch(() => {});
  console.log(`  详情可见 ${T() - t}ms`);

  console.log('\n=== 详情 → 观看页（点播放）===');
  t = T();
  await page.locator('button', { hasText: /立即播放|继续看/ }).first().click();
  await page.waitForFunction(() => { const v = document.querySelector('video'); return v && v.currentTime > 1; }, { timeout: 40000 }).catch(() => {});
  console.log(`  首帧可见 ${T() - t}ms`, JSON.stringify(await st()));

  console.log('\n=== 观看 → 全屏 ===');
  t = T();
  await page.locator('button', { hasText: '全屏' }).first().click();
  await page.waitForFunction(() => { const v = document.querySelector('video'); return v && v.currentTime > 1; }, { timeout: 40000 }).catch(() => {});
  console.log(`  全屏出画 ${T() - t}ms`, JSON.stringify(await st()));

  console.log('\n=== 全屏 → 退出回观看页 ===');
  t = T();
  await page.locator('button[aria-label="退出全屏"]').first().click({ force: true });
  await page.waitForFunction(() => { const v = document.querySelector('video'); return v && v.currentTime > 1; }, { timeout: 40000 }).catch(() => {});
  console.log(`  回观看页出画 ${T() - t}ms`, JSON.stringify(await st()));

  console.log('\n=== 观看 → 返回详情 ===');
  t = T();
  await page.locator('button[aria-label="返回详情"]').click();
  await page.waitForFunction(() => document.body.innerText.includes('播放线路') || document.body.innerText.includes('立即播放'), { timeout: 20000 }).catch(() => {});
  console.log(`  详情可见 ${T() - t}ms`, page.url());

  console.log('\n=== 页面导航次数（越少越流畅）===');
  console.log(`  共 ${navs.length} 次`);
  navs.forEach((n, i) => console.log(`    ${i + 1}. ${n.url.replace(BASE, '')}`));

  await browser.close();
})();
