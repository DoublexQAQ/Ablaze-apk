// 验证换集从 0 开始（不被上一集进度污染）
const { chromium } = require('playwright-core');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = process.env.BASE || 'http://localhost:3000';

(async () => {
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const page = await (await browser.newContext({ viewport: { width: 420, height: 900 } })).newPage();
  page.setDefaultNavigationTimeout(45000);

  await page.goto(`${BASE}/watch/ffzy__28356/p0/1?source=cms`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => { const v = document.querySelector('video'); return v && v.currentTime > 3; }, { timeout: 60000 }).catch(() => {});

  // 把第1集播到 40 秒（制造进度记录）
  await page.evaluate(() => { const v = document.querySelector('video'); if (v && v.duration > 60) v.currentTime = 40; });
  await page.waitForTimeout(3500);
  const st1 = await page.evaluate(() => {
    const v = document.querySelector('video');
    return { t: Math.round(v.currentTime), ep: location.pathname.split('/').pop() };
  });
  console.log(`第1集播到: ${st1.t}s（ep=${st1.ep}）`);

  // 记录进度确实写进去了
  const prog = await page.evaluate(() => {
    const k = Object.keys(localStorage).filter((x) => x.startsWith('ablaze:progress:'));
    return k.map((key) => ({ key: key.replace('ablaze:progress:', ''), ...JSON.parse(localStorage[key] || '{}') }));
  });
  console.log('进度记录:');
  prog.forEach((p) => console.log(`  ${p.animeId} ep${p.episode} = ${Math.round(p.currentTime)}s`));

  // 切到第 5 集
  console.log('\n=== 切到第 5 集 ===');
  await page.locator('button', { hasText: /^选集/ }).first().click().catch(() => {});
  await page.waitForTimeout(500);
  await page.locator('button', { hasText: /^5$/ }).first().click().catch(() => {});

  // 抓新集起播时的位置
  let samples = [];
  for (let i = 0; i < 15; i++) {
    await page.waitForTimeout(500);
    const s = await page.evaluate(() => {
      const v = document.querySelector('video');
      return v ? { t: Math.round(v.currentTime * 10) / 10, ep: location.pathname.split('/').pop() } : null;
    });
    if (s) samples.push(s);
    if (s && s.ep === '5' && s.t > 0.5) break;
  }
  const last = samples[samples.length - 1];
  console.log(`  第5集起播位置: ${last?.t}s (ep=${last?.ep})`);
  console.log(`  ${last && last.t < 8 ? '✅ 从 0 开始' : '❌ 继承了旧进度 ' + last?.t + 's'}`);

  await browser.close();
})();
