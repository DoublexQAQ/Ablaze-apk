// 诊断播放卡顿：采样 buffered 范围与卡顿次数
const { chromium } = require('playwright-core');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = process.env.BASE || 'http://localhost:3000';

(async () => {
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const page = await (await browser.newContext({ viewport: { width: 420, height: 900 } })).newPage();
  page.setDefaultNavigationTimeout(45000);

  await page.goto(`${BASE}/watch/ffzy__28356/p0/1?source=cms`, { waitUntil: 'domcontentloaded' });

  // 等起播
  const t0 = Date.now();
  await page.waitForFunction(() => {
    const v = document.querySelector('video');
    return v && v.currentTime > 1;
  }, { timeout: 60000 }).catch(() => {});
  console.log(`起播耗时: ${Date.now() - t0}ms`);

  // 采样 20 秒
  console.log('\n=== 采样 20 秒 ===');
  console.log('时间  当前  缓冲区间            缓冲余量  就绪  卡顿');
  let stalls = 0;
  let lastT = 0;

  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(1000);
    const s = await page.evaluate(() => {
      const v = document.querySelector('video');
      if (!v) return null;
      const buf = [];
      for (let k = 0; k < v.buffered.length; k++) {
        buf.push([Math.round(v.buffered.start(k)), Math.round(v.buffered.end(k))]);
      }
      return {
        t: Math.round(v.currentTime * 10) / 10,
        buf,
        ready: v.readyState,
        paused: v.paused,
        dur: Math.round(v.duration),
      };
    });
    if (!s) { console.log('  video 丢失'); break; }

    // 卡顿判定：时间没前进且未暂停
    const stalled = s.t <= lastT + 0.05 && !s.paused && i > 0;
    if (stalled) stalls++;
    lastT = s.t;

    // 当前播放位置之后的缓冲余量
    const cur = s.buf.find(([a, b]) => s.t >= a - 1 && s.t <= b) || null;
    const ahead = cur ? Math.round(cur[1] - s.t) : 0;

    console.log(
      `${String(i + 1).padStart(4)}s ${String(s.t).padStart(6)}  ${JSON.stringify(s.buf).padEnd(20)} ${String(ahead).padStart(7)}s ${String(s.ready).padStart(4)}  ${stalled ? '⚠️ 卡' : ''}`
    );
  }

  console.log(`\n卡顿次数: ${stalls}/20  ${stalls === 0 ? '✅ 流畅' : stalls > 3 ? '❌ 明显卡顿' : '⚠️ 偶发'}`);
  await browser.close();
})();
