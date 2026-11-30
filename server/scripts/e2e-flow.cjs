// 全链路验收：详情→观看页→切集→切源→全屏→退出回观看页
const { chromium } = require('playwright-core');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = 'http://localhost:3000';

(async () => {
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
  const page = await ctx.newPage();
  const shots = [];
  const shot = async (n) => {
    const p = require('node:path').join(process.env.TEMP, `f-${n}.png`);
    await page.screenshot({ path: p });
    shots.push(p);
  };
  const st = async () =>
    page.evaluate(() => {
      const v = document.querySelector('video');
      return { w: v?.videoWidth || 0, h: v?.videoHeight || 0, t: v ? Math.round(v.currentTime * 10) / 10 : 0, paused: v?.paused };
    });

  const s = await page.request.get(`${BASE}/api/cms/search?wd=${encodeURIComponent('庆余年')}&sources=ffzy`);
  const hit = (await s.json()).data.list[0];
  console.log(`片源: ${hit.title}\n`);

  console.log('=== 1. 详情 → 观看页 ===');
  await page.goto(`${BASE}/detail/${hit.id}?source=cms`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(7000);
  await page.locator('button', { hasText: /立即播放|续看/ }).first().click();
  await page.waitForTimeout(16000);
  console.log('URL:', page.url());
  let a = await st();
  console.log(`播放: ${a.w}x${a.h} t=${a.t}s`);
  await shot('watch');

  console.log('\n=== 2. 小窗不应有线路浮层挡画面 ===');
  const overlay = await page.evaluate(() => {
    const body = document.body.innerText;
    return {
      hasLineChip: /1x|1.25x|1.5x/.test(body.slice(0, 300)),
      resBadge: /^\d{3,4}P$/m.test(body) || /\b1080P\b|\b720P\b|\b608P\b/.test(body),
    };
  });
  console.log('画面区有倍速条(应为false):', overlay.hasLineChip, '| 分辨率徽章:', overlay.resBadge);

  console.log('\n=== 3. 切到第 3 集 ===');
  await page.locator('.grid.grid-cols-6 button').nth(2).click();
  await page.waitForTimeout(14000);
  console.log('URL:', page.url());
  a = await st();
  console.log(`播放: ${a.w}x${a.h} t=${a.t}s`);
  const nowEp = page.url().match(/\/watch\/[^/]+\/[^/]+\/(\d+)/)?.[1];
  console.log('当前集号:', nowEp, nowEp === '3' ? '✅' : '❌');

  console.log('\n=== 4. 切到线路 tab，应看到线路列表 ===');
  await page.locator('button', { hasText: /线路/ }).first().click();
  await page.waitForTimeout(1500);
  const lines = await page.evaluate(() =>
    [...document.querySelectorAll('button')]
      .map((b) => b.innerText.replace(/\n/g, ' ').trim())
      .filter((t) => /ffm3u8|feifan/.test(t))
  );
  console.log('线路项:', lines.join(' || '));
  await shot('sources');

  console.log('\n=== 5. 全屏 → 退出应回观看页 ===');
  await page.locator('button', { hasText: '全屏' }).first().click();
  await page.waitForTimeout(12000);
  console.log('全屏 URL:', page.url());
  const full = await st();
  console.log(`全屏播放: ${full.w}x${full.h} t=${full.t}s`);
  await shot('fullscreen');

  // 退出
  await page.locator('button[title="退出全屏"]').click({ force: true });
  await page.waitForTimeout(2500);
  console.log('退出后 URL:', page.url());
  console.log(page.url().includes('/watch/') ? '✅ 回到观看页' : '❌ 没回观看页');

  await browser.close();
  console.log('\n截图:\n  ' + shots.join('\n  '));
})();
