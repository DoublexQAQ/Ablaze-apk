// 通过 CDP 连模拟器 WebView，直接检查 video 状态
const http = require('node:http');
const WebSocket = (() => {
  try { return require('ws'); } catch { return null; }
})();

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
  const target = list.find((t) => t.type === 'page') || list[0];
  console.log('target:', target.title, target.url);

  if (!WebSocket) {
    console.log('需要 ws 模块，改用 eval 注入');
    return;
  }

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
    const msg = JSON.parse(raw.toString());
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg.result);
      pending.delete(msg.id);
    }
  });

  await new Promise((r) => ws.on('open', r));

  const ev = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    return r?.result?.value;
  };

  console.log('\n=== video 元素状态 ===');
  const v = await ev(`(() => {
    const v = document.querySelector('video');
    if (!v) return { none: true };
    const r = v.getBoundingClientRect();
    return {
      rect: { w: Math.round(r.width), h: Math.round(r.height) },
      videoWidth: v.videoWidth,
      videoHeight: v.videoHeight,
      readyState: v.readyState,
      networkState: v.networkState,
      paused: v.paused,
      currentTime: Math.round(v.currentTime * 10) / 10,
      duration: Math.round(v.duration),
      error: v.error ? { code: v.error.code, msg: v.error.message } : null,
      src: (v.currentSrc || v.src || '').slice(0, 80),
      display: getComputedStyle(v).display,
      visibility: getComputedStyle(v).visibility,
      opacity: getComputedStyle(v).opacity,
    };
  })()`);
  console.log(JSON.stringify(v, null, 2));

  console.log('\n=== 父容器尺寸 ===');
  const parents = await ev(`(() => {
    const v = document.querySelector('video');
    if (!v) return [];
    const out = [];
    let el = v.parentElement;
    for (let i = 0; i < 5 && el; i++) {
      const r = el.getBoundingClientRect();
      out.push({ tag: el.tagName, cls: (el.className||'').toString().slice(0,60), w: Math.round(r.width), h: Math.round(r.height) });
      el = el.parentElement;
    }
    return out;
  })()`);
  console.log(JSON.stringify(parents, null, 2));

  console.log('\n=== hls 实例 ===');
  const hlsInfo = await ev(`(() => {
    const v = document.querySelector('video');
    return {
      hasSrc: !!(v && (v.src || v.currentSrc)),
      buffered: v && v.buffered.length ? Array.from({length: v.buffered.length}, (_,i)=>[Math.round(v.buffered.start(i)), Math.round(v.buffered.end(i))]) : [],
    };
  })()`);
  console.log(JSON.stringify(hlsInfo, null, 2));

  ws.close();
})();
