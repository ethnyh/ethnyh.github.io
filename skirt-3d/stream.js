'use strict';
// Both endpoints serve the same immutable public commit. No third-party proxy or token.
const revision='e649821a11c0cb9785242a9f52b3a13e0651009c', repo='ethnyh/ethnyh.github.io';
let fallback=false;
async function checkedChunk(c,signal,first,progress){
 const cacheKey=new URL('cache/'+c.sha,location.href).href;
 let cache;try{cache=await caches.open('orbit-40k-v1')}catch{}
 const valid=async buf=>buf.byteLength===c.bytes && Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buf)),v=>v.toString(16).padStart(2,'0')).join('')===c.sha;
 if(cache){
   const cached=await cache.match(cacheKey).catch(()=>null);
   if(cached){
     const buf=await cached.arrayBuffer();
     if(await valid(buf))return buf;
     await cache.delete(cacheKey).catch(()=>{});
   }
 }
 const raw='https://raw.githubusercontent.com/'+repo+'/'+revision+'/'+c.file;
 const api='https://api.github.com/repos/'+repo+'/contents/'+c.file+'?ref='+revision;
 for(const url of first?['./'+c.file,raw,api]:fallback?[api,raw]:[raw,api]){
   if(signal.aborted)throw signal.reason;
   const controller=new AbortController(),cancel=()=>controller.abort();
   signal.addEventListener('abort',cancel,{once:true});
   let timeout=setTimeout(cancel,url===raw?11000:30000);
   try{
     const r=await fetch(url,{signal:controller.signal,credentials:'omit',headers:url===api?{Accept:'application/vnd.github.raw+json'}:{}});
     clearTimeout(timeout);timeout=setTimeout(cancel,180000);
     if(!r.ok)throw Error('HTTP '+r.status);
     let buf;
     if(r.body){
       const input=r.body.getReader(),bytes=new Uint8Array(c.bytes);
       let pos=0;
       while(true){
         const {done,value}=await input.read();if(done)break;
         if(pos+value.length>bytes.length)throw Error('Invalid response size');
         bytes.set(value,pos);pos+=value.length;progress(pos);
       }
       if(pos!==bytes.length)throw Error('Incomplete response');
       buf=bytes.buffer;
     }else buf=await r.arrayBuffer();
     if(!await valid(buf))throw Error('Invalid chunk '+c.file);
     if(cache){try{await cache.put(cacheKey,new Response(buf))}catch{}}
     return buf;
   }catch(e){
     if(signal.aborted)throw e;
     progress(0);if(url===raw)fallback=true;
   }finally{clearTimeout(timeout);signal.removeEventListener('abort',cancel)}
 }
 throw Error('Unable to load '+c.file);
}
async function stream(s,info,signal){
 const btn=$('network'),total=info.chunks.reduce((n,c)=>n+c.bytes,0);
 const n=info.frames.length;
 const mb=b=>Math.round(b/1000000);
 let loaded=0,through=0;
 btn.hidden=false;btn.disabled=true;btn.textContent='载入首帧…';
 const pending=new Map();
 let painted=-1;
 function progress(j,bytes){
   if(signal.aborted)return;
   pending.set(j,bytes);
   const now=mb(loaded+Array.from(pending.values()).reduce((a,b)=>a+b,0));
   if(now!==painted){
      painted=now;
      btn.textContent=(s.buffers[idx]?'加载动作':'正在缓冲')+' · '+now+' / '+mb(total)+' MB';
   }
 }
 async function receive(j){
   const c=info.chunks[j],buf=await checkedChunk(c,signal,j===0,bytes=>progress(j,bytes));
   if(signal.aborted)return;
   let pos=0;
   for(let i=j?info.chunks[j-1].end:0;i<c.end;i++){
      const count=s.counts[i],len=count*24;
      if(!(count>0&&count<=240000))throw Error('Unexpected primitive count');
      const arr=new Uint8Array(Math.ceil(count/480)*480*24);
      arr.set(new Uint8Array(buf,pos,len));s.buffers[i]=arr.buffer;pos+=len;
      if(i===idx)dirty=true;
   }
   if(pos!==buf.byteLength)throw Error('Unexpected frame size');
   loaded+=c.bytes;
   while(through<n&&s.buffers[through])through++;
   if(through===n)s.started=true;
   progress(j,0);
   btn.hidden=loaded===total;
 }
 await receive(0);
 // Prioritize requests near a manual seek while keeping playback contiguous.
 const todo=info.chunks.map((_,i)=>i).slice(1);
 async function worker(){
   while(todo.length&&!signal.aborted){
     const p=todo.findIndex(i=>idx>=info.chunks[i-1].end&&idx<info.chunks[i].end);
     const [j]=todo.splice(Math.max(0,p),1);
     await receive(j);
   }
 }
 if(navigator.connection?.saveData){
   await new Promise(resolve=>{
      btn.textContent='加载完整动作 · '+mb(total)+' MB';btn.disabled=false;
      btn.onclick=()=>{btn.disabled=true;resolve()};signal.addEventListener('abort',()=>resolve(),{once:true});
   })
 }
 await Promise.all([worker(),worker()]);
}
