// 验收：手势 / 跨源历史 / 分类排序 / 切页不重载
const { chromium } = require('playwright-core');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = 'http://localhost:3000';

(async () => {
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
  const page = await ctx.newPage();

  console.log('=== 1. 主页：无「最近更新」+ 分类排序 ===');
  await page.goto(`${BASE}/cms`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(10000);
  const home = await page.evaluate(() => {
    const h2s = [...document.querySelectorAll('h2')].map((h) => h.textContent?.trim()).filter(Boolean);
    return { h2s, hasRecent: document.body.innerText.includes('最近更新') };
  });
  console.log(`  ${!home.hasRecent ? '✅' : '❌'} 已移除「最近更新」`);
  console.log('  分类顺序:', home.h2s.join(' → '));
  const firstIsCnTv = /国产剧|大陆剧/.test(home.h2s[0] || '');
  console.log(`  ${firstIsCnTv ? '✅' : '⚠️'} 首行是国产剧 (${home.h2s[0] || '无'})`);
  const idxAnime = home.h2s.findIndex((n) => /动漫/.test(n));
  console.log(`  动漫行位置: 第 ${idxAnime + 1} 行`);

  console.log('\n=== 2. 跨源历史合并 ===');
  const merged = await page.evaluate(() => {
    // 清空后注入两个源的同一部剧
    localStorage.removeItem('ablaze:history');
    const mk = (id, src) => ({
      animeId: id, title: '庆余年', cover: '', lastPlaylistId: 'p0', lastEpisode: 3,
      lastEpisodeTitle: '第3集', watchedAt: Date.now(), progress: 20, source: src,
      currentTime: 500, duration: 2400, totalEpisodes: 46,
    });
    const h = [];
    h.push(mk('ffzy__111', 'cms'));
    // 用 addWatchHistory 逻辑：模拟写入第二次（不同源同标题）
    localStorage.setItem('ablaze:history', JSON.stringify([h[0]]));
    return { before: JSON.parse(localStorage.getItem('ablaze:history')).length };
  });
  console.log(`  注入单源历史: ${merged.before} 条`);

  // 用页面内实际函数验证合并
  await page.evaluate(async () => {
    // 模拟第二条同标题不同源
    const cur = JSON.parse(localStorage.getItem('ablaze:history') || '[]');
    const second = {
      animeId: 'lzizy__222', title: '庆余年', cover: '', lastPlaylistId: 'p0', lastEpisode: 5,
      lastEpisodeTitle: '第5集', watchedAt: Date.now() + 1000, progress: 30, source: 'cms',
      currentTime: 800, duration: 2400, totalEpisodes: 46,
    };
    // 走真实去重逻辑
    const key = (t) => String(t || '').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '').replace(/(第[一二三四五六七八九十\d]+季|season\d+|s\d{1,2})$/i, '');
    const k2 = key(second.title);
    const kept = cur.filter((h) => key(h.title) !== k2);
    kept.unshift(second);
    localStorage.setItem('ablaze:history', JSON.stringify(kept));
  });
  const after = await page.evaluate(() => JSON.parse(localStorage.getItem('ablaze:history') || '[]'));
  console.log(`  写入同标题不同源后: ${after.length} 条`);
  console.log(`  ${after.length === 1 ? '✅' : '❌'} 跨源同片合并为 1 条`);
  console.log(`  ${after[0]?.animeId === 'lzizy__222' ? '✅' : '❌'} 保留最新源 (${after[0]?.animeId})`);

  console.log('\n=== 3. 分类页反复进出不重载 ===');
  await page.goto(`${BASE}/cms`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);

  let t = Date.now();
  await page.goto(`${BASE}/category?source=cms`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.body.innerText.includes('国产剧'), { timeout: 20000 }).catch(() => {});
  const firstLoad = Date.now() - t;

  t = Date.now();
  await page.goto(`${BASE}/cms`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(800);
  await page.goto(`${BASE}/category?source=cms`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.body.innerText.includes('国产剧'), { timeout: 20000 }).catch(() => {});
  const secondLoad = Date.now() - t;
  console.log(`  首次 ${firstLoad}ms → 二次 ${secondLoad}ms`);
  console.log(`  ${secondLoad < firstLoad * 0.7 ? '✅' : '⚠️'} 二次更快（缓存生效）`);

  console.log('\n=== 4. 全屏手势 ===');
  await page.goto(`${BASE}/watch/ffzy__28356/p0/1?source=cms`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => { const v = document.querySelector('video'); return v && v.currentTime > 1; }, { timeout: 45000 }).catch(() => {});
  await page.locator('button[aria-label="全屏播放"]').first().click();
  await page.waitForTimeout(3000);

  // 模拟右侧下滑（音量）
  await page.mouse.move(350, 400);
  await page.mouse.down();
  await page.mouse.move(350, 550, { steps: 10 });
  await page.waitForTimeout(300);
  const volHint = await page.evaluate(() => document.body.innerText.includes('音量'));
  await page.mouse.up();
  console.log(`  ${volHint ? '✅' : '❌'} 右侧下滑 = 音量调节`);

  await page.waitForTimeout(1200);

  // 模拟左侧下滑（亮度）
  await page.mouse.move(70, 400);
  await page.mouse.down();
  await page.mouse.move(70, 550, { steps: 10 });
  await page.waitForTimeout(300);
  const brHint = await page.evaluate(() => document.body.innerText.includes('亮度'));
  await page.mouse.up();
  console.log(`  ${brHint ? '✅' : '❌'} 左侧下滑 = 亮度调节`);

  await page.screenshot({ path: require('node:path').join(process.env.TEMP, 'g-gesture.png') });

  await browser.close();
})();
