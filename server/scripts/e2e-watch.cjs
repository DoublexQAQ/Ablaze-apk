// 新流程验收：详情 → 观看页(上播放器/下选集) → 全屏 → 返回
const { chromium } = require('playwright-core');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = 'http://localhost:3000';

(async () => {
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
  const page = await ctx.newPage();
  const shots = [];
  const shot = async (n) => {
    const p = require('node:path').join(process.env.TEMP, `w-${n}.png`);
    await page.screenshot({ path: p });
    shots.push(p);
  };

  // 找一个片
  const s = await page.request.get(`${BASE}/api/cms/search?wd=${encodeURIComponent('庆余年')}&sources=ffzy`);
  const j = await s.json();
  const hit = j.data.list[0];
  console.log(`测试片: ${hit.title}  id=${hit.id}\n`);

  console.log('=== 1. 详情页 → 点播放 → 应进 /watch ===');
  await page.goto(`${BASE}/detail/${hit.id}?source=cms`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(8000);
  await shot('detail');

  const btnText = await page.locator('button', { hasText: /立即播放|续看/ }).first().textContent();
  console.log('播放按钮文案:', btnText?.trim());

  await page.locator('button', { hasText: /立即播放|续看/ }).first().click();
  await page.waitForTimeout(2000);
  console.log('跳转后 URL:', page.url());
  const isWatch = page.url().includes('/watch/');
  console.log(isWatch ? '✅ 进了观看页' : '❌ 没进观看页');

  console.log('\n=== 2. 观看页结构：上播放器 / 下选集 ===');
  await page.waitForTimeout(14000);
  const layout = await page.evaluate(() => {
    const v = document.querySelector('video');
    const body = document.body.innerText;
    return {
      hasVideo: !!v,
      vw: v?.videoWidth || 0,
      vh: v?.videoHeight || 0,
      vt: v ? Math.round((v.currentTime || 0) * 10) / 10 : 0,
      paused: v?.paused,
      hasEpisodesTab: body.includes('选集'),
      hasSourcesTab: body.includes('线路'),
      epCount: document.querySelectorAll('.grid.grid-cols-6 button').length,
      hasFullscreenBtn: body.includes('全屏'),
    };
  });
  console.log(JSON.stringify(layout, null, 2));
  await shot('watch');

  console.log('\n=== 3. 切到「线路」tab ===');
  await page.locator('button', { hasText: /线路/ }).first().click();
  await page.waitForTimeout(1500);
  const srcInfo = await page.evaluate(() => {
    const txt = document.body.innerText;
    return {
      hasWifi: !!document.querySelector('svg'),
      text: txt.split('\n').filter((l) => /ffm3u8|feifan|集|失效|当前|P$/.test(l)).slice(0, 10),
    };
  });
  console.log('线路区文案:', srcInfo.text.join(' | '));
  await shot('watch-sources');

  console.log('\n=== 4. 点全屏 → 应进 /play ===');
  await page.locator('button', { hasText: '全屏' }).first().click();
  await page.waitForTimeout(3000);
  console.log('URL:', page.url());
  console.log(page.url().includes('/play/') ? '✅ 进了全屏播放页' : '❌ 没进');

  await page.waitForTimeout(10000);
  const full = await page.evaluate(() => {
    const v = document.querySelector('video');
    return { vw: v?.videoWidth || 0, vh: v?.videoHeight || 0, vt: v ? Math.round(v.currentTime * 10) / 10 : 0 };
  });
  console.log('全屏播放:', JSON.stringify(full));
  await shot('fullscreen');

  await browser.close();
  console.log('\n截图:\n  ' + shots.join('\n  '));
})();
