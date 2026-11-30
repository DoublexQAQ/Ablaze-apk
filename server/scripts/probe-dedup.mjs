// 验证 ffzy 与 ffzy5 是否真是同一后台（数据/ID 是否一致）
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/122.0.0.0';
const A = 'https://api.ffzyapi.com/api.php/provide/vod';
const B = 'https://ffzy5.tv/api.php/provide/vod';

async function j(api, q) {
  const r = await fetch(`${api}?${q}`, { headers: { 'User-Agent': UA } });
  const t = await r.text();
  try { return JSON.parse(t); } catch { return null; }
}

(async () => {
  const titles = ['庆余年', '狂飙', '三体', '繁花', '开端', '沙丘', '毒液', '满江红', '甄嬛传', '漫长的季节', '古乐风华录', '凡人修仙传'];
  console.log('剧名             ffzy_id   ffzy5_id   一致?');
  let same = 0, diff = 0;
  for (const t of titles) {
    const a = await j(A, `ac=videolist&wd=${encodeURIComponent(t)}`);
    const b = await j(B, `ac=videolist&wd=${encodeURIComponent(t)}`);
    const ia = a?.list?.[0]?.vod_id ?? '-';
    const ib = b?.list?.[0]?.vod_id ?? '-';
    const eq = ia === ib && ia !== '-';
    if (eq) same++; else diff++;
    console.log(`${t.padEnd(14)} ${String(ia).padEnd(9)} ${String(ib).padEnd(10)} ${eq ? '✅同' : '❌不同'}`);
  }
  console.log(`\n相同 ${same} / 不同 ${diff}`);

  // 分类总数对比
  const ca = await j(A, 'ac=list');
  const cb = await j(B, 'ac=list');
  console.log(`\n分类数: ffzy=${ca?.class?.length ?? 0}  ffzy5=${cb?.class?.length ?? 0}`);
  const namesA = (ca?.class || []).map((c) => c.type_name).join(',');
  const namesB = (cb?.class || []).map((c) => c.type_name).join(',');
  console.log(`分类表一致: ${namesA === namesB ? '✅' : '❌'}`);
  if (namesA !== namesB) {
    console.log('  ffzy :', namesA.slice(0, 200));
    console.log('  ffzy5:', namesB.slice(0, 200));
  }
})();
