const http = require('node:http');
const WS = require('ws');
function gj(u) {
  return new Promise((res, rej) =>
    http.get(u, (x) => {
      let d = '';
      x.on('data', (c) => (d += c));
      x.on('end', () => { try { res(JSON.parse(d)); } catch (e) { rej(e); } });
    }).on('error', rej)
  );
}
(async () => {
  const l = await gj('http://127.0.0.1:9333/json');
  const t = l.find((x) => x.type === 'page');
  const ws = new WS(t.webSocketDebuggerUrl, { maxPayload: 256 * 1024 * 1024 });
  let id = 0;
  const p = new Map();
  const send = (m, q) =>
    new Promise((r) => { const i = ++id; p.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: q })); });
  ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    if (m.id && p.has(m.id)) { p.get(m.id)(m.result); p.delete(m.id); }
  });
  await new Promise((r) => ws.on('open', r));
  const ev = async (e) => (await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }))?.result?.value;

  console.log('=== 视口顶部 100px 内的元素 ===');
  console.log(await ev(`
    (() => {
      const out = [];
      document.querySelectorAll('*').forEach(el => {
        const r = el.getBoundingClientRect();
        if (r.top < 100 && r.height > 0 && r.width > 0) {
          const cs = getComputedStyle(el);
          if (cs.position === 'fixed' || cs.position === 'absolute' || cs.position === 'sticky') {
            out.push({
              tag: el.tagName,
              cls: (el.className || '').toString().slice(0, 70),
              top: Math.round(r.top),
              h: Math.round(r.height),
              z: cs.zIndex,
              text: (el.innerText || '').slice(0, 30).replace(/\\n/g, ' '),
            });
          }
        }
      });
      return JSON.stringify(out.slice(0, 15), null, 1);
    })()
  `));

  console.log('\n=== 视口尺寸 & body 顶部内容 ===');
  console.log(await ev(`JSON.stringify({
    winH: innerHeight, winW: innerWidth,
    bodyTop: document.body.innerText.slice(0, 120).replace(/\\n/g,' | '),
    scrollY: window.scrollY
  })`));

  ws.close();
})();
