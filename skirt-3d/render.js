'use strict';
// Packed as XYZα (UNORM16), 6 independent covariance entries (scaled FP16), RGB10.
// Columns of a 3-D covariance are projected with the perspective Jacobian.
const vertex=`#version 300 es
precision highp float;
precision highp int;
uniform highp usampler2D data;
uniform vec3 base,span,scale,eye,right,up,forward;
uniform vec2 size;
uniform float focal;
layout(location=0) in vec2 corner;
layout(location=1) in uint id;
out vec2 uv;
out vec4 col;
void main(){
  ivec2 p=ivec2(int(id%480u)*2,int(id/480u));
  uvec3 a=texelFetch(data,p,0).xyz,b=texelFetch(data,p+ivec2(1,0),0).xyz;
  vec2 za=unpackUnorm2x16(a.y);
  vec3 x=base+span*vec3(unpackUnorm2x16(a.x),za.x)-eye;
  float z=dot(x,forward);
  gl_Position=vec4(2.,2.,0.,1.);
  if(z<=.025 || za.y<.00392157)return;
  vec2 ab=unpackHalf2x16(a.z)*scale.x,cd=unpackHalf2x16(b.x)*scale.x,ef=unpackHalf2x16(b.y)*scale.x;
  mat3 cov=mat3(ab.x,ab.y,cd.x,ab.y,cd.y,ef.x,cd.x,ef.x,ef.y);
  vec2 screen=vec2(dot(x,right),dot(x,up))/z;
  vec3 jx=(right-screen.x*forward)*(focal/z),jy=(up-screen.y*forward)*(focal/z);
  float l=sqrt(max(.3,dot(jx,cov*jx)+.3)),m=dot(jx,cov*jy)/l;
  float n=sqrt(max(.001,dot(jy,cov*jy)+.3-m*m));

  uv=corner*sqrt(max(0.,2.*log(255.*za.y)));
  vec2 offset=vec2(l*uv.x,m*uv.x+n*uv.y);
  gl_Position=vec4(2.*(screen*focal+offset)/size,0.,1.);
  col=vec4(scale.y+vec3(uvec3(b.z,b.z>>10u,b.z>>20u)&1023u)*(scale.z/1023.),za.y);
}`;
const fragment=`#version 300 es
precision highp float;
in vec2 uv;
in vec4 col;
out vec4 pixel;
void main(){
  float a=min(.999,col.a*exp(-.5*dot(uv,uv)));
  if(a<1./255.)discard;
  pixel=vec4(col.rgb*a,a);
}`;
// Full-screen rays intersect one stationary plane. Keep the grid in world space.
const gridVertex=`#version 300 es
layout(location=0) in vec2 corner;
void main(){gl_Position=vec4(corner,0.,1.);}`;
const gridFragment=`#version 300 es
precision highp float;
uniform vec3 eye,right,up,forward,origin;
uniform vec2 size;
uniform float focal,night;
out vec4 pixel;
void main(){
  vec2 xy=(gl_FragCoord.xy-size*.5)/focal;
  vec3 ray=forward+xy.x*right+xy.y*up;
  float t=(origin.y-eye.y)/min(ray.y,-.00001);
  vec2 pt=(eye.xz-origin.xz)+ray.xz*t;
  vec2 cell=pt/.25;
  vec2 w=max(fwidth(cell),vec2(.00001));
  vec2 dist=abs(fract(cell-.5)-.5)/w;
  vec2 line=(1.-smoothstep(vec2(.12),vec2(1.04),dist))*(1.-smoothstep(vec2(.18),vec2(.65),w));
  vec2 tile=smoothstep(-w*.5,w*.5,abs(fract(cell*.5)-.5)*2.-.5)*2.-1.;
  float fade=1.-smoothstep(1.2,4.9,length(pt));
  float ink=.062+.032*tile.x*tile.y+.19*max(line.x,line.y);
  float a=ink*fade*smoothstep(.005,.055,-ray.y)*step(.001,t);
  vec3 tint=mix(vec3(.26,.31,.30),vec3(.74,.79,.78),night);
  pixel=vec4(tint*a,a);
}`;
function createViewer(canvas){
 const g=canvas.getContext('webgl2',{alpha:true,premultipliedAlpha:true,depth:false,antialias:false,powerPreference:'high-performance'});
 if(!g)throw Error('需要 WebGL 2，请在 Chrome 中打开并启用图形加速');
 function program(vs,fs){
 const prog=g.createProgram();
 for(const [kind,source] of [[g.VERTEX_SHADER,vs],[g.FRAGMENT_SHADER,fs]]){
   const sh=g.createShader(kind);
   g.shaderSource(sh,source);g.compileShader(sh);
   if(!g.getShaderParameter(sh,g.COMPILE_STATUS))throw Error(g.getShaderInfoLog(sh));
   g.attachShader(prog,sh);
 }
 g.linkProgram(prog);if(!g.getProgramParameter(prog,g.LINK_STATUS))throw Error(g.getProgramInfoLog(prog));
 return prog;
 }
 const prog=program(vertex,fragment),floorProgram=program(gridVertex,gridFragment);
 const grid={};for(const name of 'eye right up forward origin size focal night'.split(' '))grid[name]=g.getUniformLocation(floorProgram,name);
 g.useProgram(prog);
 const u={};for(const name of 'data base span scale eye right up forward size focal'.split(' '))u[name]=g.getUniformLocation(prog,name);
 const tex=g.createTexture();g.bindTexture(g.TEXTURE_2D,tex);
 g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,g.NEAREST);
 g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAG_FILTER,g.NEAREST);
 g.texStorage2D(g.TEXTURE_2D,1,g.RGB32UI,960,500);
 const corners=g.createBuffer();g.bindBuffer(g.ARRAY_BUFFER,corners);
 g.bufferData(g.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),g.STATIC_DRAW);
 g.enableVertexAttribArray(0);g.vertexAttribPointer(0,2,g.FLOAT,false,0,0);
 const order=g.createBuffer();g.bindBuffer(g.ARRAY_BUFFER,order);
 g.enableVertexAttribArray(1);g.vertexAttribIPointer(1,1,g.UNSIGNED_INT,4,0);g.vertexAttribDivisor(1,1);
 g.enable(g.BLEND);g.blendFunc(g.ONE,g.ONE_MINUS_SRC_ALPHA);
 g.clearColor(0,0,0,0);
 const bins=new Uint32Array(65536),indices=new Uint32Array(240000),key=new Uint16Array(240000);
 let prev,prevDir='';
 function draw(buffer,f,cam,count){
   const {eye,right,up,forward,focal}=cam;
   if(prev!==buffer){
     g.texSubImage2D(g.TEXTURE_2D,0,0,0,960,Math.ceil(count/480),g.RGB_INTEGER,g.UNSIGNED_INT,new Uint32Array(buffer));
     g.uniform3fv(u.base,f.slice(0,3));g.uniform3fv(u.span,f.slice(3,6));g.uniform3fv(u.scale,f.slice(6));
   }
   // Back-to-front counting sort in world depth. Translation does not affect the order.
   if(prev!==buffer||prevDir!==forward.join()){
     const arr=new Uint16Array(buffer),X=forward[0]*f[3],Y=forward[1]*f[4],Z=forward[2]*f[5];
     const r=1/(Math.abs(X)+Math.abs(Y)+Math.abs(Z)),dx=X*r,dy=Y*r,dz=Z*r;
     const top=65535*(Math.max(0,dx)+Math.max(0,dy)+Math.max(0,dz));
     bins.fill(0);
     for(let i=0,j=0;i<count;i++,j+=12){
        const k=(top-dx*arr[j]-dy*arr[j+1]-dz*arr[j+2])|0;
        key[i]=k;bins[k]++;
     }
     for(let i=0,sum=0;i<65536;i++){const n=bins[i];bins[i]=sum;sum+=n}
     for(let i=0;i<count;i++)indices[bins[key[i]]++]=i;
     g.bufferData(g.ARRAY_BUFFER,indices.subarray(0,count),g.STREAM_DRAW);
     prevDir=forward.join();prev=buffer;
   }
   g.uniform3fv(u.eye,eye);g.uniform3fv(u.right,right);g.uniform3fv(u.up,up);g.uniform3fv(u.forward,forward);
   g.uniform2f(u.size,canvas.width,canvas.height);g.uniform1f(u.focal,focal);
   g.viewport(0,0,canvas.width,canvas.height);g.clear(g.COLOR_BUFFER_BIT);
   if(cam.grid && eye[1]>cam.origin[1]){
     g.useProgram(floorProgram);
     for(const name of ['eye','right','up','forward','origin'])g.uniform3fv(grid[name],cam[name]);
     g.uniform2f(grid.size,canvas.width,canvas.height);g.uniform1f(grid.focal,focal);
     g.uniform1f(grid.night,document.body.dataset.color==='dark'?1:0);
     g.drawArrays(g.TRIANGLE_STRIP,0,4);g.useProgram(prog);
   }
   g.drawArraysInstanced(g.TRIANGLE_STRIP,0,4,count);
   const err=g.getError();if(err)throw Error('WebGL '+err);
 }
 return draw;
}
