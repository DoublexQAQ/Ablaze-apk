// 通过 CDP 验证 APK 里长按加速/音量/亮度
const http = require('node:http');
const WebSocket = require('ws');

function getJson(url) {
  return new Promise((res, rej) => {
    http.get(url, (r) => {
      let d = '';
      r.on('data', (c) => (d += c));
      r.on('end', () => {
        try { res(JSON.parse(d)); } catch (e) { rej(e); }
      });
    }).on('error', rej);
  });
}

(async () => {
  const list = await getJson('http://127.0.0.1:9333/json');
  const target = list.find((t) => t.type === 'page');
  if (!target) { console.log('no page'); return; }

  const ws = new WebSocket(target.webSocketDebuggerUrl, { maxPayload: 256 * 1024 * 1024 });
  let id = 0;
  const pending = new Map();
  const send = (method, params) =>
    new Promise((resolve) => {
      const mid = ++id;
      pending.set(mid, resolve);
      ws.send(JSON.stringify({ id: mid, method, params }));
    });
  ws.on('message', (raw) => {
    const m = JSON.parse(raw.toString());
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); }
  });
  await new Promise((r) => ws.on('open', r));

  const ev = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    return r?.result?.value;
  };

  console.log('=== 播放器状态 ===');
  console.log(await ev(`(() => {
    const v = document.querySelector('video');
    const c = document.querySelector('.absolute.inset-0.bg-black');
    return JSON.stringify({
      rate: v?.playbackRate,
      volume: v?.volume,
      brightnessFilter: c?.style?.filter || '(none)',
      t: v ? Math.round(v.currentTime) : 0,
      dur: v ? Math.round(v.duration) : 0,
    });
  })()`));

  console.log('\n=== 模拟长按（触发 2x）===');
  await ev(`(async () => {
    const el = document.querySelector('.absolute.inset-0.bg-black') || document.querySelector('video').parentElement;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width/2, cy = r.top + r.height/2;
    const down = new PointerEvent('pointerdown', {clientX:cx, clientY:cy, bubbles:true, pointerId:1});
    el.dispatchEvent(down);
    await new Promise(r=>setTimeout(r,600));
    const v = document.querySelector('video');
    return v?.playbackRate;
  })()`).then((r) => console.log('  长按后 rate =', r));

  await new Promise((r) => setTimeout(r, 300));
  console.log('  松开后 rate =', await ev(`(() => {
    const el = document.querySelector('.absolute.inset-0.bg-black');
    el.dispatchEvent(new PointerEvent('pointerup', {bubbles:true, pointerId:1}));
    return document.querySelector('video')?.playbackRate;
  })()`));

  ws.close();
})();
