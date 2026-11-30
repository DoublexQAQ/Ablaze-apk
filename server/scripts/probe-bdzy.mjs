// bdzy 假分片排查：试各种 header 组合，看能否拿到真 ts
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';
const SEG = 'https://tsb2.bdzybf22.com/videos/202504/03/67d315257d3b5136eef7d5c1/7cb879/index0.jpeg';
const MASTER = 'https://b2.bdzybf22.com/videos/202504/03/67d315257d3b5136eef7d5c1/7cb879/index.m3u8';

const CASES = [
  ['裸请求', {}],
  ['+Referer 分片域', { Referer: new URL(SEG).origin + '/' }],
  ['+Referer master域', { Referer: new URL(MASTER).origin + '/' }],
  ['+Referer api域', { Referer: 'https://api.apibdzy.com/' }],
  ['+Origin', { Origin: new URL(MASTER).origin }],
  ['+Range', { Range: 'bytes=0-' }],
  ['+Accept ts', { Accept: 'video/mp2t,*/*' }],
  ['全量伪装', {
    Referer: new URL(MASTER).origin + '/',
    Origin: new URL(MASTER).origin,
    Accept: '*/*',
    'Accept-Language': 'zh-CN,zh;q=0.9',
    'Sec-Fetch-Dest': 'empty',
    'Sec-Fetch-Mode': 'cors',
    'Sec-Fetch-Site': 'cross-site',
  }],
];

function sig(buf) {
  const h = [...buf.subarray(0, 4)].map((b) => b.toString(16).padStart(2, '0').toUpperCase()).join(' ');
  if (buf[0] === 0xff && buf[1] === 0xd8) return `JPEG (${h})`;
  if (buf[0] === 0x47) return `TS/MPEG (${h})`;
  if (h.startsWith('00 00 00')) return `MP4/fMP4 (${h})`;
  return `未知 (${h})`;
}

(async () => {
  console.log('目标分片:', SEG);
  console.log();
  for (const [name, extra] of CASES) {
    const c = new AbortController();
    const t = setTimeout(() => c.abort(), 20000);
    const t0 = Date.now();
    try {
      const r = await fetch(SEG, {
        signal: c.signal,
        headers: { 'User-Agent': UA, ...extra },
        redirect: 'follow',
      });
      const buf = Buffer.from(await r.arrayBuffer());
      console.log(`${name.padEnd(20)} ${r.status} ${String(buf.length).padStart(8)}B  ${Date.now() - t0}ms  ${sig(buf)}  ct=${r.headers.get('content-type')}`);
    } catch (e) {
      console.log(`${name.padEnd(20)} ERR ${e.name === 'AbortError' ? '超时' : e.message}`);
    } finally {
      clearTimeout(t);
    }
  }

  // 看 media playlist 里有没有 EXT-X-* 特殊标记
  console.log('\n--- master 全文 ---');
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), 15000);
  const r = await fetch(MASTER, { signal: c.signal, headers: { 'User-Agent': UA } });
  const body = await r.text();
  clearTimeout(t);
  console.log(body.trim().slice(0, 500));
})();
