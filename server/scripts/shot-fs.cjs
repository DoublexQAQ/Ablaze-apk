const { chromium } = require('playwright-core');
(async () => {
  const b = await chromium.launch({
    executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    headless: true,
  });
  const ctx = await b.newContext({ viewport: { width: 420, height: 900 } });
  const p = await ctx.newPage();
  await p.goto('http://localhost:3000/watch/ffzy__28356/p0/1?source=cms', { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => {
    const v = document.querySelector('video');
    return v && v.currentTime > 1;
  }, { timeout: 45000 }).catch(() => {});
  await p.waitForTimeout(2000);
  await p.screenshot({ path: process.env.TEMP + '\\fs-half.png' });

  // 点全屏
  await p.locator('button[aria-label="全屏播放"]').first().click();
  await p.waitForTimeout(3500);
  // 点画面唤出控制条
  await p.mouse.click(210, 450);
  await p.waitForTimeout(1200);
  await p.screenshot({ path: process.env.TEMP + '\\fs-full.png' });

  const info = await p.evaluate(() => {
    const v = document.querySelector('video');
    const r = v?.getBoundingClientRect();
    return {
      vw: window.innerWidth,
      vh: window.innerHeight,
      videoRect: r ? { w: Math.round(r.width), h: Math.round(r.height) } : null,
      btns: [...document.querySelectorAll('button')].map((b) => b.innerText.trim()).filter(Boolean),
    };
  });
  console.log(JSON.stringify(info, null, 2));
  await b.close();
})();
