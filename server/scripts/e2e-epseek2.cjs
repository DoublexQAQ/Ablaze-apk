// 验证：本集有进度时应续播；换到没进度的集应从 0 开始
const { chromium } = require('playwright-core');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = process.env.BASE || 'http://localhost:3000';

(async () => {
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const page = await (await browser.newContext({ viewport: { width: 420, height: 900 } })).newPage();
  page.setDefaultNavigationTimeout(45000);

  const getT = () =>
    page.evaluate(() => {
      const v = document.querySelector('video');
      return v ? { t: Math.round(v.currentTime), ep: location.pathname.split('/').pop() } : null;
    });

  // ── 场景 A：第 5 集已有 500 秒进度 → 应续播 ──
  console.log('=== A. 第5集已有进度，应续播 ===');
  await page.goto(`${BASE}/cms`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);
  await page.evaluate(() => {
    localStorage.setItem(
      'ablaze:progress:ffzy__28356:p0:5',
      JSON.stringify({
        animeId: 'ffzy__28356', playlistId: 'p0', episode: 5,
        currentTime: 500, duration: 1200, updatedAt: Date.now(),
        title: '凡人修仙传', episodeTitle: '第5集', cover: '', source: 'cms', totalEpisodes: 202,
      })
    );
  });
  await page.goto(`${BASE}/watch/ffzy__28356/p0/5?source=cms`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => { const v = document.querySelector('video'); return v && v.currentTime > 1; }, { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(2000);
  const a = await getT();
  console.log(`  第5集起播: ${a?.t}s  ${a && a.t > 400 ? '✅ 续播生效' : '❌ 没续播'}`);

  // ── 场景 B：切到第 7 集（无进度）→ 应从 0 ──
  console.log('\n=== B. 切到第7集（无进度），应从0开始 ===');
  await page.locator('button', { hasText: /^选集/ }).first().click().catch(() => {});
  await page.waitForTimeout(500);
  await page.locator('button', { hasText: /^7$/ }).first().click().catch(() => {});
  await page.waitForFunction(() => {
    const v = document.querySelector('video');
    return v && location.pathname.endsWith('/7') && v.currentTime > 0.5;
  }, { timeout: 40000 }).catch(() => {});
  const b = await getT();
  console.log(`  第7集起播: ${b?.t}s (ep=${b?.ep})  ${b && b.t < 10 ? '✅ 从0开始' : '❌ 继承了旧进度 ' + b?.t + 's'}`);

  await browser.close();
})();
