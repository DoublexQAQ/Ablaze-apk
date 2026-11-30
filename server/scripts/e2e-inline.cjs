// 验收：内嵌播放器零加载换集 + 新源可用 + 返回流畅
const { chromium } = require('playwright-core');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = 'http://localhost:3000';

(async () => {
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
  const page = await ctx.newPage();

  const st = () => page.evaluate(() => {
    const v = document.querySelector('video');
    return {
      url: location.pathname + location.search,
      cur: v ? Math.round(v.currentTime) : 0,
      dur: v ? Math.round(v.duration) : 0,
      w: v?.videoWidth || 0,
      paused: v?.paused,
    };
  });

  console.log('=== 1. 首次进观看页 ===');
  const t0 = Date.now();
  await page.goto(`${BASE}/watch/ffzy__28356/p0/1?source=cms`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => { const v = document.querySelector('video'); return v && v.currentTime > 2; }, { timeout: 45000 }).catch(() => {});
  console.log(`  加载 ${Date.now() - t0}ms`, JSON.stringify(await st()));

  console.log('\n=== 2. 换成第 5 集（应零加载、不黑屏）===');
  const t1 = Date.now();
  await page.locator('.grid.grid-cols-6 button').nth(4).click();
  // 等到新集开始播
  await page.waitForFunction(() => {
    const v = document.querySelector('video');
    const m = location.pathname.match(/\/watch\/[^/]+\/[^/]+\/(\d+)/);
    return v && m && m[1] === '5' && v.currentTime > 1;
  }, { timeout: 30000 }).catch(() => {});
  const sw = Date.now() - t1;
  const s2 = await st();
  console.log(`  换集耗时 ${sw}ms`, JSON.stringify(s2));
  console.log(`  ${s2.url.includes('/5') ? '✅' : '❌'} 已切到第5集`);
  console.log(`  ${sw < 12000 ? '✅' : '⚠️'} 换集速度 ${sw}ms`);

  console.log('\n=== 3. 连续换 3 集，测平均耗时 ===');
  const times = [];
  for (const n of [6, 7, 8]) {
    const t = Date.now();
    await page.locator('.grid.grid-cols-6 button').nth(n - 1).click();
    await page.waitForFunction((ep) => {
      const v = document.querySelector('video');
      const m = location.pathname.match(/\/watch\/[^/]+\/[^/]+\/(\d+)/);
      return v && m && m[1] === String(ep) && v.currentTime > 1;
    }, n, { timeout: 25000 }).catch(() => {});
    times.push(Date.now() - t);
    console.log(`  第 ${n} 集: ${times[times.length - 1]}ms`);
  }
  console.log(`  平均 ${Math.round(times.reduce((a, b) => a + b) / times.length)}ms`);

  console.log('\n=== 4. 返回详情页（应缓存秒开）===');
  const t2 = Date.now();
  await page.locator('button[aria-label="返回详情"]').click();
  await page.waitForFunction(() => document.body.innerText.includes('播放线路') || document.body.innerText.includes('立即播放') || document.body.innerText.includes('继续看'), { timeout: 20000 }).catch(() => {});
  console.log(`  详情加载 ${Date.now() - t2}ms  URL: ${page.url()}`);

  console.log('\n=== 5. 新源「量子」是否在源列表 ===');
  const srcs = await page.evaluate(async () => {
    const r = await fetch('/api/cms/sources');
    const j = await r.json();
    return (j.data || []).map((s) => `${s.key}:${s.name}`);
  });
  console.log('  ' + srcs.join(' | '));
  console.log(`  ${srcs.some((s) => s.includes('量子') || s.includes('lzizy')) ? '✅' : '❌'} 量子源已加入`);

  await page.screenshot({ path: require('node:path').join(process.env.TEMP, 'inline-player.png') });
  await browser.close();
})();
