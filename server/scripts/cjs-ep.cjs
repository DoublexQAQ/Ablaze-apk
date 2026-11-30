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
  console.log(await ev(`
    (() => {
      const t = document.body.innerText;
      const v = document.querySelector('video');
      return JSON.stringify({
        url: location.pathname,
        t: v ? Math.round(v.currentTime) : 0,
        epBtns: [...document.querySelectorAll('button')].filter(b=>/^\\d+$/.test(b.innerText.trim())).slice(0,10).map(b=>{
          const r=b.getBoundingClientRect();
          return { n: b.innerText.trim(), x: Math.round(r.x+r.width/2), y: Math.round(r.y+r.height/2) };
        })
      });
    })()
  `));
  ws.close();
})();
