// 验证「播完自动连播下一集」
const { chromium } = require('playwright-core');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = 'http://localhost:3000';

(async () => {
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
  const page = await ctx.newPage();

  const logs = [];
  page.on('console', (m) => {
    const t = m.text();
    if (/连播|播完/.test(t)) logs.push(t);
  });

  console.log('=== 1. 进观看页（凡人修仙传 第1集）===');
  await page.goto(`${BASE}/watch/ffzy__28356/p0/1?source=cms`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(16000);

  let st = await page.evaluate(() => {
    const v = document.querySelector('video');
    return { w: v?.videoWidth, t: v ? Math.round(v.currentTime) : 0, dur: v ? Math.round(v.duration) : 0 };
  });
  console.log('播放中:', JSON.stringify(st), 'URL:', page.url());

  console.log('\n=== 2. 把播放位置跳到片尾前 3 秒 ===');
  await page.evaluate(() => {
    const v = document.querySelector('video');
    if (v && isFinite(v.duration)) v.currentTime = v.duration - 3;
  });
  await page.waitForTimeout(9000);

  const after = await page.evaluate(() => {
    const v = document.querySelector('video');
    return {
      url: location.href,
      t: v ? Math.round(v.currentTime) : 0,
      dur: v ? Math.round(v.duration) : 0,
      body: document.body.innerText.slice(0, 200),
    };
  });
  console.log('跳转后 URL:', after.url);
  console.log('播放位置:', after.t, '/', after.dur);

  const m = after.url.match(/\/watch\/[^/]+\/[^/]+\/(\d+)/);
  const epNow = m ? Number(m[1]) : 0;
  console.log(`\n${epNow === 2 ? '✅' : '❌'} 自动连播到第 ${epNow} 集（应为 2）`);
  console.log('\n控制台连播日志:', logs.join(' | ') || '(无)');

  await page.screenshot({ path: require('node:path').join(process.env.TEMP, 'autonext.png') });
  await browser.close();
})();
