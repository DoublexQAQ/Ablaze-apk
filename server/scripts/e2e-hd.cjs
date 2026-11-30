// 验收：画质是否 1080p + 起播速度（含详情页预热路径）
const { chromium } = require('playwright-core');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = 'http://localhost:3000';

const TITLES = ['庆余年', '狂飙', '三体', '繁花', '开端', '甄嬛传', '漫长的季节', '沙丘'];

async function find(title) {
  const r = await fetch(`${BASE}/api/cms/search?wd=${encodeURIComponent(title)}&sources=ffzy,ffzy5`);
  const j = await r.json();
  return (j.data?.list || [])[0] || null;
}

(async () => {
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
  const page = await ctx.newPage();

  const rows = [];

  for (const t of TITLES) {
    const hit = await find(t);
    if (!hit) { console.log(`  ✗ 搜不到 ${t}`); continue; }

    // 模拟真实路径：先进详情页（触发探活 + 预热），再点播放
    const tDetail = Date.now();
    await page.goto(`${BASE}/detail/${hit.id}?source=cms`, { waitUntil: 'domcontentloaded' });
    // 等健康度徽章出现 = 探活完成 + 预热已发
    await page.waitForFunction(() => document.body.innerText.includes('可播'), { timeout: 40000 }).catch(() => {});
    const detailMs = Date.now() - tDetail;

    const lineInfo = await page.evaluate(() => {
      const btns = [...document.querySelectorAll('button')].map((b) => b.textContent?.trim() || '');
      const line = btns.find((x) => /P$|可播/.test(x) && /ffm3u8|feifan|wjm3u8|dbm3u8/.test(x));
      return line || '';
    });

    // 点播放
    const tPlay = Date.now();
    await page.getByRole('button', { name: /立即播放/ }).click();

    let ok = false;
    let info = {};
    for (let i = 0; i < 25; i++) {
      await page.waitForTimeout(700);
      info = await page.evaluate(() => {
        const v = document.querySelector('video');
        return {
          t: v ? Math.round((v.currentTime || 0) * 10) / 10 : null,
          w: v ? v.videoWidth : 0,
          h: v ? v.videoHeight : 0,
          paused: v ? v.paused : null,
          err: (document.body.innerText || '').includes('播放失败'),
        };
      });
      if (info.t > 0.8 && info.w > 0) { ok = true; break; }
      if (info.err) break;
    }
    const playMs = Date.now() - tPlay;

    const short = info.w && info.h ? Math.min(info.w, info.h) : 0;
    rows.push({ title: hit.title, ok, detailMs, playMs, w: info.w, h: info.h, short });

    console.log(
      `  ${ok ? '✅' : '❌'} ${hit.title.padEnd(16)} 详情${String(detailMs).padStart(6)}ms + 起播${String(playMs).padStart(5)}ms  ` +
      `${info.w}x${info.h} (${short}P)  ${lineInfo}`
    );
  }

  const okRows = rows.filter((r) => r.ok);
  const hd = okRows.filter((r) => r.short >= 1080);
  console.log('\n===== 汇总 =====');
  console.log(`播放成功 ${okRows.length}/${rows.length}`);
  console.log(`真正 1080p: ${hd.length}/${okRows.length}`);
  if (okRows.length) {
    const ps = okRows.map((r) => r.playMs).sort((a, b) => a - b);
    console.log(`起播耗时: 中位 ${ps[Math.floor(ps.length / 2)]}ms  min ${ps[0]}ms  max ${ps[ps.length - 1]}ms`);
    const ds = rows.map((r) => r.detailMs).sort((a, b) => a - b);
    console.log(`详情耗时: 中位 ${ds[Math.floor(ds.length / 2)]}ms`);
  }

  await browser.close();
  require('node:fs').writeFileSync('e2e-hd.json', JSON.stringify(rows, null, 2));
})();
