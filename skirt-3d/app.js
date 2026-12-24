'use strict';
const $=id=>document.getElementById(id),canvas=$('view'),msg=$('loading');
const names={dance:'Dance V',sport:'Basketball I',tai:'Tai Chi'};
const clamp=(x,l,h)=>Math.max(l,Math.min(h,x)),rad=Math.PI/180;
const active=(id,fn)=>{for(const el of $(id).querySelectorAll('button')){let yes=fn(el.dataset);el.classList.toggle('active',yes);el.setAttribute('aria-pressed',yes)}};
let floorOn=true,clip,draw,playing=true,spin=false,rate=1,idx=0,clock=0,last=0,dirty=true,yaw=0,pitch=0,zoom=1,panX=0,panY=0;
function error(e){msg.hidden=false;msg.textContent=e.message||String(e);console.error(e);playing=false}
function camera(){
 const y=yaw*rad,p=pitch*rad,s=Math.sin(y),c=Math.cos(y),a=Math.sin(p),b=Math.cos(p);
 const right=[c,0,s],up=[s*a,b,-c*a],forward=[s*b,-a,-c*b];
 const distance=6.8;
 const focal=Math.min(canvas.height/clip.height,canvas.width/clip.width)*distance*zoom;
 const eye=clip.center.map((x,i)=>x-forward[i]*distance-right[i]*panX+up[i]*panY);
 return {right,up,forward,eye,focal,grid:floorOn,origin:clip.origin};
}
function orient(y,p=0){
 yaw=(y%360+360)%360;pitch=clamp(p,-88,88);dirty=true;
 const degrees=Math.round(yaw)%360;
 $('angle').textContent=degrees+'°';
 active('views',d=>+d.v===degrees && Math.abs(pitch)<.5);
}
function spinTo(v){spin=v;$('spin').classList.toggle('active',spin);$('spin').setAttribute('aria-pressed',spin)}
function reset(){panX=panY=0;zoom=1;spinTo(false);orient(0)}
function setPlay(v){
 playing=v;clock=0;last=performance.now();
 $('play').querySelector('use').setAttribute('href',playing?'#iPause':'#iPlay');
 $('play').setAttribute('aria-label',v?'暂停':'播放');
}
function timeline(){
 const n=clip.frames.length;
 $('seek').value=idx;$('seek').style.setProperty('--progress',(100*idx/(n-1))+'%');
 $('frame').textContent=String(idx+1).padStart(3,'0')+' / '+n;
}
function seek(i){
 if(!clip?.frames)return;
 setPlay(false);idx=(i+clip.frames.length)%clip.frames.length;timeline();dirty=true;
}
async function load(k){
 if(!Object.hasOwn(names,k)||(k===clip?.k&&!clip?.failed))return;
 $('network').hidden=true;history.replaceState(null,'','#'+k);
 clip?.request.abort();
 const s=clip={k,request:new AbortController(),buffers:[]},signal=s.request.signal;
 active('clips',d=>d.k===k);$('name').textContent=names[k];
 msg.hidden=false;msg.textContent='正在读取三维帧…';canvas.style.visibility='hidden';
 reset();idx=0;clock=0;
 try{
   const url='./'+k+'.json?v=40k-44cadbac';
   const res=await fetch(url,{signal});
   if(!res.ok)throw Error('动作清单暂不可用，请刷新重试');
   const info=await res.json();if(s!==clip)return;
   if(info.count!==240000||info.clip!==k||info.fps!==24||info.updates!==40000||info.model!=='44cadbac56d28fae8414556f0bf729242805532df6fe98f3bc9bbfd1d30c43de')throw Error('模型数据校验失败');
   const n=info.frames.length;
   s.frames=info.frames;s.center=[];
   const span=[];
   for(let j=0;j<3;j++){
     const lo=Math.min(...s.frames.map(f=>f[j])),hi=Math.max(...s.frames.map(f=>f[j]+f[j+3]));
     s.center.push((lo+hi)/2);span.push(hi-lo);
   }
   const levels=info.frames.map(f=>f[1]).sort((a,b)=>a-b);
   s.origin=[s.center[0],levels[Math.floor(n*.02)]-.005,s.center[2]];
   s.height=span[1]*1.105;s.width=Math.hypot(span[0],span[2])*1.04;
   $('seek').max=n-1;timeline();setPlay(playing);
   s.counts=info.counts;
   await stream(s,info,signal);
 }catch(e){if(s===clip){
   s.failed=true;s.request.abort();console.error(e);
   msg.hidden=true;
   const btn=$('network');btn.textContent='加载中断 · 点击重试';btn.hidden=false;btn.disabled=false;btn.onclick=()=>load(k)
 }}
}
function loop(now){
 const dt=clamp(now-last,0,200);last=now;
 if(clip?.frames){
   const n=clip.frames.length;
   if(spin)orient(yaw+dt*.022,pitch);
   if(playing && clip.buffers[idx] && clip.started){
     clock+=dt*rate*.024;
     const to=(idx+Math.floor(clock))%n;
     if(to!==idx && clip.buffers[to]){
       idx=to;clock%=1;dirty=true;timeline();
     }else if(clock>=1)clock=1;
   }
   if(dirty && clip.buffers[idx]){
     draw(clip.buffers[idx],clip.frames[idx],camera(),clip.counts[idx]);
     canvas.style.visibility='visible';msg.hidden=true;dirty=false;
   }
 }
 requestAnimationFrame(loop);
}
function resize(){
 const d=Math.min(devicePixelRatio,2,Math.sqrt(3400000/Math.max(1,canvas.clientWidth*canvas.clientHeight)));
 canvas.width=Math.max(1,Math.round(canvas.clientWidth*d));canvas.height=Math.max(1,Math.round(canvas.clientHeight*d));dirty=true;
}
$('clips').onclick=e=>load(e.target.closest('button')?.dataset.k);
$('views').onclick=e=>{const v=e.target.closest('button')?.dataset.v;if(v!=null){spinTo(false);orient(+v)}};
$('colors').onclick=e=>{const v=e.target.closest('button')?.dataset.color;if(v){document.body.dataset.color=v;dirty=true;active('colors',d=>d.color===v)}};
$('play').onclick=()=>setPlay(!playing);$('prev').onclick=()=>seek(idx-1);$('next').onclick=()=>seek(idx+1);
$('seek').oninput=e=>seek(+e.target.value);$('speed').onchange=e=>rate=+e.target.value;
$('home').onclick=canvas.ondblclick=reset;
$('grid').onclick=()=>{floorOn=!floorOn;$('grid').classList.toggle('active',floorOn);$('grid').setAttribute('aria-pressed',floorOn);dirty=true};
$('spin').onclick=()=>spinTo(!spin);
$('full').onclick=()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen();
document.onkeydown=e=>{
 if(e.altKey||e.ctrlKey||e.metaKey||e.target.tagName==='SELECT')return;
 if(e.key.toLowerCase()==='g')$('grid').click();
 else if(e.code==='Space')setPlay(!playing);
 else if(e.key==='ArrowRight')seek(idx+1);
 else if(e.key==='ArrowLeft')seek(idx-1);
 else if(e.key.toLowerCase()==='r')reset();
 else if(['1','2','3'].includes(e.key))load(Object.keys(names)[+e.key-1]);
 else return;
 e.preventDefault()
};
const contacts=new Map();
canvas.oncontextmenu=e=>e.preventDefault();
canvas.onpointerdown=e=>{
 canvas.setPointerCapture(e.pointerId);contacts.set(e.pointerId,[e.clientX,e.clientY]);spinTo(false);
 document.activeElement?.blur()
};
canvas.onlostpointercapture=canvas.onpointercancel=canvas.onpointerup=e=>contacts.delete(e.pointerId);
function mag(f){zoom=clamp(zoom*f,.4,12);dirty=true}
canvas.onwheel=e=>{e.preventDefault();mag(Math.exp(-clamp(e.deltaY,-160,160)*(e.ctrlKey?.012:.002)))};
canvas.onpointermove=e=>{
 if(!contacts.has(e.pointerId)||!clip?.frames)return;
 const [x,y]=contacts.get(e.pointerId),dx=e.clientX-x,dy=e.clientY-y;
 contacts.set(e.pointerId,[e.clientX,e.clientY]);
 if(contacts.size>1){
    const [u,v]=Array.from(contacts).find(([id])=>id!==e.pointerId)[1];
    mag(Math.hypot(e.clientX-u,e.clientY-v)/Math.max(1,Math.hypot(x-u,y-v)));
 }else if(e.shiftKey||(e.buttons&6)){
    const d=6.8/camera().focal*canvas.width/canvas.clientWidth;
    panX+=d*dx;panY+=d*dy;dirty=true;
 }else orient(yaw+dx*.32,pitch+dy*.32);
};
canvas.onwebglcontextlost=e=>{e.preventDefault();error(Error('图形上下文中断，请刷新页面'))};
try{
 if(location.protocol==='file:')throw Error('请双击同目录的「打开播放器.command」启动');
 draw=createViewer(canvas);resize();new ResizeObserver(resize).observe(canvas);
 const k=location.hash.slice(1);load(Object.hasOwn(names,k)?k:'dance');requestAnimationFrame(loop);
}catch(e){error(e)}
