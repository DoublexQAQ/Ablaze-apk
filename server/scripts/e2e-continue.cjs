// 继续观看逻辑验收（对齐腾讯视频）
const { chromium } = require('playwright-core');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = 'http://localhost:3000';

(async () => {
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
  const page = await ctx.newPage();

  console.log('=== 1. 注入三种历史，验证分类逻辑 ===');
  await page.goto(`${BASE}/cms`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);

  await page.evaluate(() => {
    const now = Date.now();
    const mk = (id, title, ep, cur, dur, total) => ({
      hist: {
        animeId: id, title, cover: '', lastPlaylistId: 'p0', lastEpisode: ep,
        lastEpisodeTitle: `第${ep}集`, watchedAt: now - ep * 1000, progress: 10,
        source: 'cms', currentTime: cur, duration: dur, totalEpisodes: total,
      },
      prog: {
        animeId: id, playlistId: 'p0', episode: ep, currentTime: cur, duration: dur,
        updatedAt: now, title, episodeTitle: `第${ep}集`, cover: '', source: 'cms', totalEpisodes: total,
      },
    });

    // A: 看到一半 → 应显示「看至 第1集 剩余xx」
    const a = mk('ffzy__A', '测试-看到一半', 1, 600, 2400, 10);
    // B: 已看完第3集 → 应自动跳到第4集「新一集」
    const b = mk('ffzy__B', '测试-看完跳下一集', 3, 2390, 2400, 10);
    // C: 最后一集也看完 → 应从列表移出
    const c = mk('ffzy__C', '测试-全部看完', 10, 2399, 2400, 10);
    // D: 刚点开2秒就退 → 应移出
    const d = mk('ffzy__D', '测试-刚点开', 1, 2, 2400, 10);

    localStorage.setItem('ablaze:history', JSON.stringify([a.hist, b.hist, c.hist, d.hist]));
    for (const x of [a, b, c, d]) {
      localStorage.setItem(`ablaze:progress:${x.prog.animeId}:p0:${x.prog.episode}`, JSON.stringify(x.prog));
    }
  });

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(9000);

  const result = await page.evaluate(() => {
    const body = document.body.innerText;
    const cards = [...document.querySelectorAll('button')]
      .map((b) => b.innerText.replace(/\n/g, ' | ').trim())
      .filter((t) => t.includes('测试-'));
    return { body: body.slice(0, 600), cards };
  });

  console.log('卡片内容:');
  result.cards.forEach((c) => console.log('  ' + c));

  console.log('\n判定:');
  const has = (s) => result.body.includes(s);
  console.log(`  ${has('测试-看到一半') ? '✅' : '❌'} 看到一半的保留`);
  console.log(`  ${has('测试-看完跳下一集') ? '✅' : '❌'} 看完的保留（跳到下一集）`);
  console.log(`  ${!has('测试-全部看完') ? '✅' : '❌'} 全部看完的已移出`);
  console.log(`  ${!has('测试-刚点开') ? '✅' : '❌'} 刚点开2秒的已移出`);

  const adv = result.cards.find((c) => c.includes('看完跳下一集')) || '';
  console.log(`  ${adv.includes('第4集') ? '✅' : '❌'} 看完第3集 → 指向第4集 (${adv})`);

  const half = result.cards.find((c) => c.includes('看到一半')) || '';
  console.log(`  ${/看至|剩余/.test(half) ? '✅' : '❌'} 显示剩余时长 (${half})`);

  await page.screenshot({ path: require('node:path').join(process.env.TEMP, 'cw.png') });
  console.log('\n截图: ' + require('node:path').join(process.env.TEMP, 'cw.png'));

  await browser.close();
})();
