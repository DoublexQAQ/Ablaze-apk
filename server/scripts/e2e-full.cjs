// 全量回归：删死代码后验核心链路
const { chromium } = require('playwright-core');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = process.env.BASE || 'http://localhost:3000';

const R = [];
const ok = (n, c, extra = '') => { R.push({ n, c, extra }); console.log(`  ${c ? '✅' : '❌'} ${n}${extra ? '  ' + extra : ''}`); };

(async () => {
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const page = await (await browser.newContext({ viewport: { width: 420, height: 900 } })).newPage();
  page.setDefaultNavigationTimeout(60000);
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e).slice(0, 120)));

  console.log('=== 1. 主页 ===');
  await page.goto(`${BASE}/cms`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.body.innerText.length > 400, { timeout: 50000 }).catch(() => {});
  await page.waitForTimeout(2500);
  const h2s = await page.evaluate(() => [...document.querySelectorAll('h2')].map((h) => h.textContent.trim()).filter(Boolean));
  ok('主页加载', h2s.length > 0, h2s.join(' → '));
  ok('首行国产剧', /国产剧|大陆剧/.test(h2s[0] || ''), h2s[0] || '');
  ok('无最近更新', !(await page.evaluate(() => document.body.innerText.includes('最近更新'))));

  console.log('\n=== 2. 分类页 + 缓存 ===');
  let t = Date.now();
  await page.goto(`${BASE}/category?source=cms`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.body.innerText.includes('国产剧'), { timeout: 40000 }).catch(() => {});
  const catT = Date.now() - t;
  ok('分类页加载', catT < 40000, `${catT}ms`);

  console.log('\n=== 3. 详情页 ===');
  await page.goto(`${BASE}/detail/ffzy__28356?source=cms`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(6000);
  const detailOk = await page.evaluate(() => /凡人修仙传/.test(document.body.innerText));
  ok('详情页渲染', detailOk);

  console.log('\n=== 4. 观看页播放 ===');
  await page.goto(`${BASE}/watch/ffzy__28356/p0/1?source=cms`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => { const v = document.querySelector('video'); return v && v.currentTime > 1; }, { timeout: 60000 }).catch(() => {});
  const st = await page.evaluate(() => {
    const v = document.querySelector('video');
    return { t: v ? Math.round(v.currentTime) : 0, w: v?.videoWidth || 0 };
  });
  ok('起播', st.t >= 1 && st.w > 0, `${st.t}s ${st.w}px`);

  console.log('\n=== 5. 全屏 + 控制条自动隐藏 ===');
  await page.locator('button[aria-label="全屏播放"]').first().click();
  await page.waitForTimeout(900);
  const ctrlSel = () => page.evaluate(() => {
    const bar = [...document.querySelectorAll('div')].find((d) => typeof d.className === 'string' && d.className.includes('bg-gradient-to-t') && d.className.includes('bottom-0'));
    return bar ? parseFloat(getComputedStyle(bar).opacity) : -1;
  });
  const o1 = await ctrlSel();
  await page.waitForTimeout(4000);
  const o2 = await ctrlSel();
  ok('全屏控制条初始可见', o1 > 0.5, `opacity=${o1}`);
  ok('4秒后自动隐藏', o2 < 0.5, `opacity=${o2}`);

  await page.locator('video').click({ position: { x: 210, y: 180 } });
  await page.waitForTimeout(700);
  const o3 = await ctrlSel();
  ok('点画面唤出', o3 > 0.5, `opacity=${o3}`);

  console.log('\n=== 6. 全屏选集面板 ===');
  await page.locator('button', { hasText: /^选集$/ }).first().click({ force: true });
  await page.waitForTimeout(900);
  const panel = await page.evaluate(() => {
    const p = [...document.querySelectorAll('div')].find((d) => typeof d.className === 'string' && d.className.includes('max-w-[340px]'));
    return p ? (p.innerText || '').slice(0, 60).replace(/\n/g, ' | ') : '';
  });
  ok('选集面板弹出', panel.length > 0, panel);

  console.log('\n=== 7. 换集从0开始 ===');
  await page.evaluate(() => { const v = document.querySelector('video'); if (v) v.currentTime = 60; });
  await page.waitForTimeout(2500);
  await page.locator('button', { hasText: /^5$/ }).first().click({ force: true }).catch(() => {});
  await page.waitForFunction(() => { const v = document.querySelector('video'); return v && location.pathname.endsWith('/5') && v.currentTime > 0.5; }, { timeout: 40000 }).catch(() => {});
  const ep5 = await page.evaluate(() => {
    const v = document.querySelector('video');
    return { t: v ? Math.round(v.currentTime) : -1, ep: location.pathname.split('/').pop() };
  });
  ok('换集从0开始', ep5.t >= 0 && ep5.t < 10, `第${ep5.ep}集 ${ep5.t}s`);

  console.log('\n=== 8. 我的页 + 设置 ===');
  await page.goto(`${BASE}/profile`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);
  const body = await page.evaluate(() => document.body.innerText);
  ok('我的页渲染', /观看记录|继续观看/.test(body));
  await page.locator('button', { hasText: /^设置$/ }).first().click().catch(() => {});
  await page.waitForTimeout(1000);
  const b2 = await page.evaluate(() => document.body.innerText);
  ok('播放引擎已删', !/播放引擎|原生播放器|网页播放器/.test(b2));
  ok('设置项保留', /界面主题色/.test(b2) && /清理缓存/.test(b2));

  console.log('\n=== 9. 无 JS 运行时错误 ===');
  const realErrs = errs.filter((e) => !/ResizeObserver|Non-Error promise/.test(e));
  ok('无未捕获异常', realErrs.length === 0, realErrs.slice(0, 2).join(' | '));

  console.log(`\n${'='.repeat(50)}`);
  const pass = R.filter((r) => r.c).length;
  console.log(`结果: ${pass}/${R.length} 通过`);
  const fails = R.filter((r) => !r.c);
  if (fails.length) { console.log('失败项:'); fails.forEach((f) => console.log(`  ❌ ${f.n} ${f.extra}`)); }

  await browser.close();
  process.exit(fails.length ? 1 : 0);
})();
