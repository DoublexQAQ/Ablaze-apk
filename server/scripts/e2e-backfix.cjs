// 验收：观看记录进新播放器 / 返回不套壳 / 主页内容顺序
const { chromium } = require('playwright-core');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = 'http://localhost:3000';

(async () => {
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
  const page = await ctx.newPage();

  console.log('=== 1. 主页分类顺序 ===');
  await page.goto(`${BASE}/cms`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.body.innerText.includes('国产剧'), { timeout: 40000 }).catch(() => {});
  await page.waitForTimeout(2000);
  const h2s = await page.evaluate(() =>
    [...document.querySelectorAll('h2')].map((h) => h.textContent?.trim()).filter(Boolean)
  );
  console.log('  顺序:', h2s.join(' → '));
  console.log(`  ${/国产剧|大陆剧/.test(h2s[0] || '') ? '✅' : '❌'} 首行国产剧`);
  const idxAnime = h2s.findIndex((n) => /动漫/.test(n));
  console.log(`  动漫在: 第 ${idxAnime + 1} 行 ${idxAnime > 0 ? '✅' : '❌'}`);

  console.log('\n=== 2. 注入观看记录 → 从我的进去 ===');
  await page.evaluate(() => {
    localStorage.setItem(
      'ablaze:history',
      JSON.stringify([
        {
          animeId: 'ffzy__28356',
          title: '凡人修仙传',
          cover: '',
          lastPlaylistId: 'p0',
          lastEpisode: 3,
          lastEpisodeTitle: '第3集',
          watchedAt: Date.now(),
          progress: 30,
          source: 'cms',
          currentTime: 600,
          duration: 2400,
          totalEpisodes: 202,
        },
      ])
    );
    localStorage.setItem(
      'ablaze:progress:ffzy__28356:p0:3',
      JSON.stringify({
        animeId: 'ffzy__28356',
        playlistId: 'p0',
        episode: 3,
        currentTime: 600,
        duration: 2400,
        updatedAt: Date.now(),
        title: '凡人修仙传',
        episodeTitle: '第3集',
        cover: '',
        source: 'cms',
        totalEpisodes: 202,
      })
    );
  });

  await page.goto(`${BASE}/profile`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4000);
  const histCard = await page.locator('button', { hasText: /凡人修仙传|看至/ }).first();
  const cnt = await histCard.count();
  console.log(`  找到观看记录: ${cnt > 0 ? '✅' : '❌'}`);

  if (cnt > 0) {
    await histCard.click();
    await page.waitForTimeout(3000);
    const url = page.url();
    console.log('  跳转后 URL:', url.replace(BASE, ''));
    console.log(`  ${url.includes('/watch/') ? '✅' : '❌'} 进了新观看页（不是旧 /play）`);
    console.log(`  ${url.includes('/3') ? '✅' : '❌'} 保持了第3集`);

    // 等播放
    await page.waitForFunction(() => { const v = document.querySelector('video'); return v && v.currentTime > 1; }, { timeout: 45000 }).catch(() => {});
    const st = await page.evaluate(() => {
      const v = document.querySelector('video');
      return { t: v ? Math.round(v.currentTime) : 0, w: v?.videoWidth };
    });
    console.log('  播放:', JSON.stringify(st));

    console.log('\n=== 3. 连续按返回，验证不套壳 ===');
    for (let i = 1; i <= 4; i++) {
      const before = page.url().replace(BASE, '');
      await page.goBack().catch(() => {});
      await page.waitForTimeout(1200);
      const after = page.url().replace(BASE, '');
      console.log(`  第${i}次返回: ${before} → ${after}`);
      if (after === '/cms' || after === '/') {
        console.log(`  ✅ 到达主页（第 ${i} 次）`);
        break;
      }
    }
  }

  console.log('\n=== 4. 详情页返回按钮 ===');
  await page.goto(`${BASE}/detail/ffzy__28356?source=cms`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(5000);
  const backBtn = page.locator('button[aria-label="返回详情"], button').filter({ hasText: '' }).first();
  // 用坐标点左上角返回
  await page.mouse.click(25, 25);
  await page.waitForTimeout(2000);
  const afterBack = page.url().replace(BASE, '');
  console.log('  详情页点返回 →', afterBack);
  console.log(`  ${afterBack === '/cms' ? '✅ 直接回主页' : '❌ 没回主页'}`);

  await browser.close();
})();
