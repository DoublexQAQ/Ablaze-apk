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

  console.log('== root 内容 ==');
  console.log(await ev(`document.getElementById('root')?.innerHTML?.slice(0, 600) || '(empty root)'`));

  console.log('\n== body 文本 ==');
  console.log(await ev(`document.body.innerText.slice(0, 400)`));

  console.log('\n== 尺寸 ==');
  console.log(await ev(`JSON.stringify({
    rootH: document.getElementById('root')?.getBoundingClientRect().height,
    bodyH: document.body.getBoundingClientRect().height,
    winH: window.innerHeight
  })`));

  ws.close();
})();
