// 端到端验收：详情页线路徽章 + 播放器自动换线 + 影视剧连播
const { chromium } = require('playwright-core');
const path = require('node:path');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = 'http://localhost:3000';

const shots = [];
async function shot(page, name) {
  const p = path.join(process.env.TEMP || '.', `e2e-${name}.png`);
  await page.screenshot({ path: p });
  shots.push(p);
  return p;
}

(async () => {
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
  const page = await ctx.newPage();

  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 200));
  });
  page.on('pageerror', (e) => errors.push(`PAGEERROR ${e.message.slice(0, 200)}`));

  console.log('=== 1. 详情页线路健康度徽章 ===');
  await page.goto(`${BASE}/detail/ffzy__28356?source=cms`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(14000);

  const lineTexts = await page.$$eval('button', (els) =>
    els.map((e) => e.textContent?.trim() || '').filter((t) => /可播|失效|feifan|ffm3u8/.test(t))
  );
  console.log('线路按钮：', lineTexts.join(' | ') || '(未找到)');
  await shot(page, 'detail-lines');

  console.log('\n=== 2. 播放器：点立即播放，看是否出画面 ===');
  await page.getByRole('button', { name: /立即播放/ }).click();
  await page.waitForTimeout(18000);

  const state = await page.evaluate(() => {
    const v = document.querySelector('video');
    return {
      hasVideo: !!v,
      src: v ? (v.currentSrc || v.src || '').slice(0, 100) : null,
      currentTime: v ? Math.round(v.currentTime * 10) / 10 : null,
      duration: v ? Math.round(v.duration * 10) / 10 : null,
      paused: v ? v.paused : null,
      readyState: v ? v.readyState : null,
      videoWidth: v ? v.videoWidth : 0,
      videoHeight: v ? v.videoHeight : 0,
      bodyText: (document.body.innerText || '').slice(0, 300),
    };
  });
  console.log(JSON.stringify(state, null, 2));
  await shot(page, 'player');

  const playedOk = state.hasVideo && state.currentTime > 0.5 && state.videoWidth > 0;
  console.log(playedOk ? '✅ 有画面在播放' : '❌ 没播起来');

  console.log('\n=== 3. 播放器线路图标（Wifi/WifiOff）===');
  const chips = await page.$$eval('button', (els) =>
    els.map((e) => e.textContent?.trim() || '').filter((t) => /feifan|ffm3u8/.test(t))
  );
  console.log('播放器线路按钮：', chips.join(' | ') || '(控制层已隐藏)');

  console.log('\n=== 4. 控制台错误 ===');
  console.log(errors.length ? errors.slice(0, 6).join('\n') : '(无)');

  await browser.close();
  const fs = require('node:fs');
  fs.writeFileSync('e2e-result.json', JSON.stringify({ lineTexts, state, playedOk, errors, shots }, null, 2));
  console.log('\n截图：', shots.join('\n       '));
})();
