// 验收：主页无源切换 / 观看页有播放源 / 播放器控制条
const { chromium } = require('playwright-core');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = 'http://localhost:3000';

(async () => {
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
  const page = await ctx.newPage();

  console.log('=== 1. 主页不应有播放源切换 ===');
  await page.goto(`${BASE}/cms`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(9000);
  const homeTxt = await page.evaluate(() => document.body.innerText);
  console.log(`  ${!homeTxt.includes('非凡资源') && !homeTxt.includes('量子资源') ? '✅' : '❌'} 主页无源名`);
  console.log(`  ${!homeTxt.includes('采集站') ? '✅' : '❌'} 主页无「采集站」字样`);
  await page.screenshot({ path: require('node:path').join(process.env.TEMP, 'v-home.png') });

  console.log('\n=== 2. 进观看页 ===');
  await page.goto(`${BASE}/watch/ffzy__28356/p0/1?source=cms`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => { const v = document.querySelector('video'); return v && v.currentTime > 1; }, { timeout: 45000 }).catch(() => {});
  await page.waitForTimeout(2000);
  const st = await page.evaluate(() => {
    const v = document.querySelector('video');
    return { t: v ? Math.round(v.currentTime) : 0, w: v?.videoWidth, h: v?.videoHeight };
  });
  console.log('  播放中:', JSON.stringify(st));
  await page.screenshot({ path: require('node:path').join(process.env.TEMP, 'v-watch.png') });

  console.log('\n=== 3. 选集界面应有「播放源」 ===');
  await page.locator('button', { hasText: /线路/ }).first().click();
  await page.waitForTimeout(2500);
  const srcTxt = await page.evaluate(() => document.body.innerText);
  console.log(`  ${srcTxt.includes('播放源') ? '✅' : '❌'} 有「播放源」分区`);
  console.log(`  ${srcTxt.includes('非凡资源') ? '✅' : '❌'} 列出采集站名`);
  console.log(`  ${srcTxt.includes('该片线路') ? '✅' : '❌'} 有「该片线路」分区`);
  const srcBtns = await page.evaluate(() =>
    [...document.querySelectorAll('button')].map((b) => b.innerText.replace(/\n/g, ' ').trim()).filter((t) => /非凡|量子|ffm3u8|feifan|lzm3u8/.test(t))
  );
  console.log('  源/线路按钮:', srcBtns.join(' || ') || '(无)');
  await page.screenshot({ path: require('node:path').join(process.env.TEMP, 'v-sources.png') });

  console.log('\n=== 4. 全屏后应有底部控制条 ===');
  await page.locator('button[aria-label="全屏播放"]').first().click();
  await page.waitForTimeout(2500);
  const ctrl = await page.evaluate(() => {
    const txt = document.body.innerText;
    return {
      hasTime: /\d{2}:\d{2}\s*\/\s*\d{2}:\d{2}/.test(txt),
      hasSpeed: /\d(\.\d+)?x/.test(txt),
      hasQual: /\d{3,4}P|原画/.test(txt),
      hasLine: txt.includes('线路'),
      hasEp: txt.includes('选集'),
      sample: txt.slice(0, 150).replace(/\n/g, ' | '),
    };
  });
  console.log(JSON.stringify(ctrl, null, 2));
  console.log(`  ${ctrl.hasTime ? '✅' : '❌'} 时间显示`);
  console.log(`  ${ctrl.hasSpeed ? '✅' : '❌'} 倍速`);
  console.log(`  ${ctrl.hasQual ? '✅' : '❌'} 清晰度`);
  await page.screenshot({ path: require('node:path').join(process.env.TEMP, 'v-fullscreen.png') });

  await browser.close();
})();
