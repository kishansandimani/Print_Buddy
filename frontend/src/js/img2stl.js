/* Photo -> STL. Plain JavaScript, no libraries. A picture has no depth, so this makes a RELIEF:
   brightness becomes height (like a lithophane / embossed plate), or a RAISED SHAPE (dark or bright
   parts stand up from a flat base). The result is a closed (watertight) solid that rests on z = 0. */
(function(){
const clamp=(v,a,b)=>v<a?a:v>b?b:v;
/* gray: Float32Array of w*h values 0..1 (row 0 = top of the picture). Returns {grid,nx,ny} with heights 0..1. */
function toGrid(gray,w,h,o){
  const long=clamp(Math.round(o.res||72),24,160),sc=long/Math.max(w,h),nx=Math.max(2,Math.round(w*sc)),ny=Math.max(2,Math.round(h*sc));
  const g=new Float32Array(nx*ny);
  for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){            // average the block of pixels that falls in this cell
    const x0=Math.floor(i*w/nx),x1=Math.max(x0+1,Math.floor((i+1)*w/nx)),y0=Math.floor(j*h/ny),y1=Math.max(y0+1,Math.floor((j+1)*h/ny));let s=0,c=0;
    for(let y=y0;y<y1&&y<h;y++)for(let x=x0;x<x1&&x<w;x++){s+=gray[y*w+x];c++}
    g[j*nx+i]=c?s/c:0}
  let lo=1,hi=0;g.forEach(v=>{if(v<lo)lo=v;if(v>hi)hi=v});
  if(o.contrast!==false&&hi-lo>1e-6)for(let k=0;k<g.length;k++)g[k]=(g[k]-lo)/(hi-lo);   // stretch to full range
  for(let p=0;p<(o.smooth|0);p++){const t=g.slice();for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){let s=0,c=0;for(let dj=-1;dj<=1;dj++)for(let di=-1;di<=1;di++){const a=i+di,b=j+dj;if(a>=0&&b>=0&&a<nx&&b<ny){s+=t[b*nx+a];c++}}g[j*nx+i]=s/c}}
  if(o.invert)for(let k=0;k<g.length;k++)g[k]=1-g[k];
  if(o.mode==='shape'){const th=o.threshold==null?.5:o.threshold;for(let k=0;k<g.length;k++)g[k]=g[k]>=th?1:0}
  return{g,nx,ny}}
/* Returns {tris:Float32Array(9 per triangle), dim:[x,y,z] mm}. */
function build(gray,w,h,o){
  o=o||{};const{g,nx,ny}=toGrid(gray,w,h,o),W=clamp(+o.width||60,10,250),cell=W/(nx-1),Hh=cell*(ny-1);
  const base=clamp(+o.base||1.2,.4,10),mh=clamp(+o.height||3,.2,30);
  const top=(i,j)=>base+g[j*nx+i]*mh;                      // j=0 is the picture's top row -> far (+y) edge
  const X=i=>i*cell,Y=j=>(ny-1-j)*cell;
  const T=[];const tri=(a,b,c)=>T.push(a[0],a[1],a[2],b[0],b[1],b[2],c[0],c[1],c[2]);
  const P=(i,j)=>[X(i),Y(j),top(i,j)],B=(i,j)=>[X(i),Y(j),0];
  for(let j=0;j<ny-1;j++)for(let i=0;i<nx-1;i++){
    const a=P(i,j+1),b=P(i+1,j+1),c=P(i+1,j),d=P(i,j);   // a=bottom-left b=bottom-right c=top-right d=top-left (in the picture's sense)
    tri(a,b,c);tri(a,c,d);                                // top surface, normals up
    const A=B(i,j+1),Bb=B(i+1,j+1),C=B(i+1,j),D=B(i,j);
    tri(A,C,Bb);tri(A,D,C)}                               // bottom, normals down
  for(let i=0;i<nx-1;i++){                                // front (y=0) and back (y=max) walls
    let a=B(i,ny-1),b=B(i+1,ny-1),c=P(i+1,ny-1),d=P(i,ny-1);tri(a,b,c);tri(a,c,d);
    a=B(i+1,0);b=B(i,0);c=P(i,0);d=P(i+1,0);tri(a,b,c);tri(a,c,d)}
  for(let j=0;j<ny-1;j++){                                // left (x=0) and right (x=max) walls
    let a=B(0,j),b=B(0,j+1),c=P(0,j+1),d=P(0,j);tri(a,b,c);tri(a,c,d);
    a=B(nx-1,j+1);b=B(nx-1,j);c=P(nx-1,j);d=P(nx-1,j+1);tri(a,b,c);tri(a,c,d)}
  return{tris:new Float32Array(T),dim:[W,Hh,base+mh]}}
function toStl(tris,name){const n=tris.length/9,b=new ArrayBuffer(84+n*50),dv=new DataView(b);
  const hd=(name||'PrintReady photo relief').slice(0,79);for(let i=0;i<hd.length;i++)dv.setUint8(i,hd.charCodeAt(i)&127);dv.setUint32(80,n,true);let o=84;
  for(let t=0;t<n;t++){const q=t*9,ax=tris[q],ay=tris[q+1],az=tris[q+2],ux=tris[q+3]-ax,uy=tris[q+4]-ay,uz=tris[q+5]-az,vx=tris[q+6]-ax,vy=tris[q+7]-ay,vz=tris[q+8]-az;
    let nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;const L=Math.hypot(nx,ny,nz)||1;
    dv.setFloat32(o,nx/L,true);dv.setFloat32(o+4,ny/L,true);dv.setFloat32(o+8,nz/L,true);for(let k=0;k<9;k++)dv.setFloat32(o+12+k*4,tris[q+k],true);o+=50}
  return b}
/* RGBA pixels (canvas getImageData) -> gray 0..1. Transparent pixels count as white (background). */
function grayFromRGBA(d,w,h){const g=new Float32Array(w*h);for(let i=0,p=0;i<w*h;i++,p+=4){const a=d[p+3]/255,l=(.299*d[p]+.587*d[p+1]+.114*d[p+2])/255;g[i]=l*a+(1-a)}return g}
window.PRimg={toGrid,build,toStl,grayFromRGBA};
})();
