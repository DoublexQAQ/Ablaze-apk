const http=require('http'),WS=require('ws');
function gj(u){return new Promise((r,j)=>http.get(u,x=>{let d='';x.on('data',c=>d+=c);x.on('end',()=>{try{r(JSON.parse(d))}catch(e){j(e)}})}).on('error',j))}
(async()=>{
  const l=await gj('http://127.0.0.1:9333/json');
  const t=l.find(x=>x.type==='page');
  const ws=new WS(t.webSocketDebuggerUrl,{maxPayload:256*1024*1024});
  let id=0;const p=new Map();
  const send=(m,q)=>new Promise(r=>{const i=++id;p.set(i,r);ws.send(JSON.stringify({id:i,method:m,params:q}))});
  ws.on('message',raw=>{const m=JSON.parse(raw);if(m.id&&p.has(m.id)){p.get(m.id)(m.result);p.delete(m.id)}});
  await new Promise(r=>ws.on('open',r));
  const ev=async e=>(await send('Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true}))?.result?.value;
  // 找加载 UI 是否存在于 DOM（隐藏状态）
  console.log(await ev(`
    (() => {
      const txt = document.body.innerText;
      return JSON.stringify({
        hasLoadingText: txt.includes('正在加载视频'),
        hasBufferText: txt.includes('缓冲中'),
        hasHint: /已缓冲|正在连接源站/.test(txt),
        body: txt.slice(0, 120).replace(/\\n/g,' | ')
      });
    })()
  `));
  ws.close();
})();
