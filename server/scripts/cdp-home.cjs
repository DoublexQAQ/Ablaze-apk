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

  const expr = `
    (() => {
      const h2s = [...document.querySelectorAll('h2')].map(h => h.textContent.trim()).filter(Boolean);
      const cards = [...document.querySelectorAll('a[href*="/detail/"]')]
        .slice(0, 8)
        .map(a => (a.innerText || '').replace(/\\n/g, ' ').trim().slice(0, 50));
      return JSON.stringify({ url: location.pathname, h2s, cards, bodyLen: document.body.innerText.length });
    })()
  `;
  console.log(await ev(expr));
  ws.close();
})();
