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
  const body = await ev('document.body.innerText');
  console.log('=== 播放引擎检查 ===');
  for (const kw of ['播放引擎','原生播放器','网页播放器']) {
    console.log(`  ${body.includes(kw)?'❌ 仍有':'✅ 已移除'}  「${kw}」`);
  }
  console.log('=== 保留项 ===');
  for (const kw of ['界面主题色','检查更新','清理缓存','关于 Ablaze']) {
    console.log(`  ${body.includes(kw)?'✅':'❌'}  「${kw}」`);
  }
  ws.close();
})();
