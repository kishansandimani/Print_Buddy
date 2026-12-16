/* PrintReady sample STL library.
   Twelve small models are generated in the browser (no files are downloaded from the internet), written as binary STL, and can be
   downloaded one by one, as one .zip "sample pack", or opened straight in the Studio. The Studio's "Download STL" button uses the same writer.
   Every model is a closed, watertight shape with outward-facing triangles that rests flat on z = 0, so it prints without supports unless noted.
   window.PRsamples = { list, make, stl, downloadOne, downloadPack, stlFromFlat, saveBlob } */
(()=>{
'use strict';
const TAU=Math.PI*2;

/* ---------- triangle helpers: a triangle is [ax,ay,az,bx,by,bz,cx,cy,cz] ---------- */
const volume=T=>{let v=0;for(const t of T)v+=(t[0]*(t[4]*t[8]-t[5]*t[7])-t[1]*(t[3]*t[8]-t[5]*t[6])+t[2]*(t[3]*t[7]-t[4]*t[6]))/6;return v};
const flip=t=>{const x=t[3],y=t[4],z=t[5];t[3]=t[6];t[4]=t[7];t[5]=t[8];t[6]=x;t[7]=y;t[8]=z};
const outward=T=>{if(volume(T)<0)T.forEach(flip);return T};                  // if the whole shape came out inside-out, turn every triangle round
const tri=(T,a,b,c)=>{if((a[0]===b[0]&&a[1]===b[1]&&a[2]===b[2])||(b[0]===c[0]&&b[1]===c[1]&&b[2]===c[2])||(a[0]===c[0]&&a[1]===c[1]&&a[2]===c[2]))return;T.push([a[0],a[1],a[2],b[0],b[1],b[2],c[0],c[1],c[2]])};
const quad=(T,a,b,c,d)=>{tri(T,a,b,c);tri(T,a,c,d)};
/* put the model in the middle of the plate, resting on z = 0 */
const place=T=>{let mn=[1e9,1e9,1e9],mx=[-1e9,-1e9,-1e9];for(const t of T)for(let i=0;i<9;i+=3)for(let k=0;k<3;k++){mn[k]=Math.min(mn[k],t[i+k]);mx[k]=Math.max(mx[k],t[i+k])}
  const dx=-(mn[0]+mx[0])/2,dy=-(mn[1]+mx[1])/2,dz=-mn[2];for(const t of T)for(let i=0;i<9;i+=3){t[i]+=dx;t[i+1]+=dy;t[i+2]+=dz}return T};

/* a convex solid from its corner points and faces (faces are turned to face outwards) */
const convex=(V,faces)=>{const T=[],c=[0,1,2].map(k=>V.reduce((s,v)=>s+v[k],0)/V.length);
  for(const f of faces){const a=V[f[0]],b=V[f[1]],d=V[f[2]],n=[(b[1]-a[1])*(d[2]-a[2])-(b[2]-a[2])*(d[1]-a[1]),(b[2]-a[2])*(d[0]-a[0])-(b[0]-a[0])*(d[2]-a[2]),(b[0]-a[0])*(d[1]-a[1])-(b[1]-a[1])*(d[0]-a[0])];
    const m=[0,1,2].map(k=>f.reduce((s,i)=>s+V[i][k],0)/f.length-c[k]),dot=n[0]*m[0]+n[1]*m[1]+n[2]*m[2],ord=dot<0?f.slice().reverse():f;
    for(let i=1;i<ord.length-1;i++)tri(T,V[ord[0]],V[ord[i]],V[ord[i+1]])}
  return T};
const box=(w,d,h)=>{const x=w/2,y=d/2,V=[[-x,-y,0],[x,-y,0],[x,y,0],[-x,y,0],[-x,-y,h],[x,-y,h],[x,y,h],[-x,y,h]];
  return convex(V,[[0,1,2,3],[4,5,6,7],[0,1,5,4],[1,2,6,5],[2,3,7,6],[3,0,4,7]])};
const frustum=(w1,d1,w2,d2,h)=>{const a=w1/2,b=d1/2,c=w2/2,e=d2/2,V=[[-a,-b,0],[a,-b,0],[a,b,0],[-a,b,0],[-c,-e,h],[c,-e,h],[c,e,h],[-c,e,h]];
  return convex(V,[[0,1,2,3],[4,5,6,7],[0,1,5,4],[1,2,6,5],[2,3,7,6],[3,0,4,7]])};
const pyramid=(w,h)=>{const x=w/2,V=[[-x,-x,0],[x,-x,0],[x,x,0],[-x,x,0],[0,0,h]];return convex(V,[[0,1,2,3],[0,1,4],[1,2,4],[2,3,4],[3,0,4]])};

/* turn a closed outline [r,z] round the z axis */
const revolve=(prof,N)=>{const T=[],n=prof.length,P=prof.map(([r,z])=>{const row=[];for(let k=0;k<N;k++){const a=k/N*TAU;row.push([r*Math.cos(a),r*Math.sin(a),z])}return row});
  for(let i=0;i<n;i++){const j=(i+1)%n;if(prof[i][0]===0&&prof[j][0]===0)continue;
    for(let k=0;k<N;k++){const k2=(k+1)%N;quad(T,P[i][k],P[j][k],P[j][k2],P[i][k2])}}
  return outward(T)};

/* corner-cutting triangulation for any simple outline [x,y] (no holes) */
const earClip=poly=>{const idx=poly.map((_,i)=>i),out=[],cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);let guard=0;
  while(idx.length>3&&guard++<20000){let cut=false;
    for(let i=0;i<idx.length;i++){const a=idx[(i+idx.length-1)%idx.length],b=idx[i],c=idx[(i+1)%idx.length],A=poly[a],B=poly[b],C=poly[c];
      if(cross(A,B,C)<=1e-9)continue;
      let ear=true;for(const p of idx){if(p===a||p===b||p===c)continue;const P=poly[p];if(cross(A,B,P)>=-1e-9&&cross(B,C,P)>=-1e-9&&cross(C,A,P)>=-1e-9){ear=false;break}}
      if(ear){out.push([a,b,c]);idx.splice(i,1);cut=true;break}}
    if(!cut)throw new Error('outline could not be triangulated')}
  out.push([idx[0],idx[1],idx[2]]);return out};
/* push an outline up to height h */
const extrude=(poly,h)=>{let a=0;for(let i=0;i<poly.length;i++){const p=poly[i],q=poly[(i+1)%poly.length];a+=p[0]*q[1]-q[0]*p[1]}
  const P=a<0?poly.slice().reverse():poly,T=[],n=P.length,lo=p=>[p[0],p[1],0],hi=p=>[p[0],p[1],h];
  for(const [i,j,k] of earClip(P)){tri(T,hi(P[i]),hi(P[j]),hi(P[k]));tri(T,lo(P[i]),lo(P[k]),lo(P[j]))}
  for(let i=0;i<n;i++){const p=P[i],q=P[(i+1)%n];quad(T,lo(p),lo(q),hi(q),hi(p))}
  return outward(T)};
/* a round part whose outline is given by radius(angle), with an optional round hole */
const starExtrude=(rOut,rHole,M,h)=>{const T=[],o=[],ih=[];
  for(let i=0;i<M;i++){const a=i/M*TAU,c=Math.cos(a),s=Math.sin(a),r=rOut(i),q=rHole;o.push([r*c,r*s]);ih.push([q*c,q*s])}
  const lo=p=>[p[0],p[1],0],hi=p=>[p[0],p[1],h];
  for(let i=0;i<M;i++){const j=(i+1)%M;
    quad(T,hi(o[i]),hi(o[j]),hi(ih[j]),hi(ih[i]));quad(T,lo(o[i]),lo(ih[i]),lo(ih[j]),lo(o[j]));       // top and bottom rings
    quad(T,lo(o[i]),lo(o[j]),hi(o[j]),hi(o[i]));quad(T,lo(ih[j]),lo(ih[i]),hi(ih[i]),hi(ih[j]))}       // outside wall, hole wall
  return outward(T)};

/* ---------- the models ---------- */
const circle=(cr,cz,rr,rz,N)=>Array.from({length:N},(_,i)=>{const a=i/N*TAU;return[cr+rr*Math.cos(a),cz+rz*Math.sin(a)]});
const MODELS=[
 {id:'cube',name:'Calibration cube',file:'calibration-cube-20mm.stl',desc:'A 20 mm cube: the classic first print to check size and corners.',make:()=>box(20,20,20)},
 {id:'pyramid',name:'Pyramid',file:'pyramid-40mm.stl',desc:'A square pyramid. Easy, no supports.',make:()=>pyramid(40,36)},
 {id:'cup',name:'Pencil cup',file:'pencil-cup.stl',desc:'A round cup with a 3 mm wall and a 4 mm floor. Good for testing walls.',make:()=>revolve([[0,0],[30,0],[30,80],[27,80],[27,4],[0,4]],64)},
 {id:'vase',name:'Wavy vase',file:'wavy-vase.stl',desc:'A thin-walled vase with a wavy outline. Try it in vase mode.',make:()=>{const N=40,o=[],i2=[];for(let k=0;k<=N;k++){const z=k/N*90,r=22+7*Math.sin(z/90*Math.PI*3)+z*.04;o.push([r,z])}
   for(let k=N;k>=2;k--){const z=k/N*90,r=22+7*Math.sin(z/90*Math.PI*3)+z*.04;i2.push([r-2.4,z])}return revolve([[0,0],...o,...i2,[0,4.5]],64)}},
 {id:'donut',name:'Donut',file:'donut.stl',desc:'A ring with a round cross-section. It touches the plate along a thin line, so use a brim.',make:()=>revolve(circle(18,7,7,7,28),56)},
 {id:'gear',name:'Spur gear',file:'spur-gear-16t.stl',desc:'A 16-tooth gear, 40 mm wide, with a 10 mm hole.',make:()=>{const prof=[17,17.8,19.4,20,20,19.4,17.8,17],teeth=16;return starExtrude(i=>prof[i%8],5,teeth*8,8)}},
 {id:'stand',name:'Phone stand',file:'phone-stand.stl',desc:'A leaning stand for a phone or small tablet, 60 mm wide.',make:()=>{const T=extrude([[0,0],[80,0],[80,14],[72,14],[72,6],[38,6],[16.2,66],[4.2,66]],60);
   for(const t of T)for(let i=0;i<9;i+=3){const u=t[i],v=t[i+1],w=t[i+2];t[i]=w;t[i+1]=u;t[i+2]=v}return T}},     // (u,v,w) -> (w,u,v) keeps the triangles facing outwards
 {id:'heart',name:'Heart',file:'heart.stl',desc:'A 6 mm thick heart for a gift or a keychain (drill the hole yourself).',make:()=>extrude(Array.from({length:90},(_,i)=>{const t=i/90*TAU,s=1.4;return[s*16*Math.sin(t)**3,s*(13*Math.cos(t)-5*Math.cos(2*t)-2*Math.cos(3*t)-Math.cos(4*t))]}),6)},
 {id:'pawn',name:'Chess pawn',file:'chess-pawn.stl',desc:'A chess pawn, 41 mm tall. A cute small figurine.',make:()=>revolve([[0,0],[14,0],[14,3],[12,5],[6,9],[4.6,13],[4,22],[8,24],[8,26.5],[4,28],[6,31],[6.5,34],[5,38],[2.5,40.5],[0,41]],56)},
 {id:'bracket',name:'Gusset bracket',file:'gusset-bracket.stl',desc:'A simple L-shaped bracket with a corner gusset, 20 mm deep.',make:()=>{const T=extrude([[0,0],[60,0],[60,8],[20,8],[8,20],[8,48],[0,48]],20);for(const t of T)for(let i=0;i<9;i+=3){const u=t[i],v=t[i+1],w=t[i+2];t[i]=w;t[i+1]=u;t[i+2]=v}return T}},
 {id:'keycap',name:'Keycap blank',file:'keycap-blank.stl',desc:'A solid keycap shape, 18 mm at the base.',make:()=>frustum(18,18,12,13,9)},
 {id:'finger',name:'Finger segment',file:'finger-segment.stl',desc:'A rounded cylinder with a knuckle, 31 mm tall.',make:()=>revolve([[0,0],[8,0],[8,18],[10,22],[10,26],[7,30],[0,31]],48)}];
const byId=Object.fromEntries(MODELS.map(m=>[m.id,m]));
const cache={};
const make=id=>{const m=byId[id];if(!m)throw new Error('unknown sample '+id);return cache[id]||(cache[id]=place(m.make()))};

/* ---------- binary STL ---------- */
const header=(dv,name)=>{const h=('PrintReady - '+name).replace(/[^\x20-\x7e]/g,'?').slice(0,79);for(let i=0;i<h.length;i++)dv.setUint8(i,h.charCodeAt(i))};
const stl=id=>{const T=make(id),n=T.length,b=new ArrayBuffer(84+n*50),dv=new DataView(b);header(dv,byId[id].name);dv.setUint32(80,n,true);let o=84;
  for(const t of T){const ux=t[3]-t[0],uy=t[4]-t[1],uz=t[5]-t[2],vx=t[6]-t[0],vy=t[7]-t[1],vz=t[8]-t[2];let nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;const l=Math.hypot(nx,ny,nz)||1;
    dv.setFloat32(o,nx/l,true);dv.setFloat32(o+4,ny/l,true);dv.setFloat32(o+8,nz/l,true);for(let k=0;k<9;k++)dv.setFloat32(o+12+k*4,t[k],true);o+=50}
  return new Uint8Array(b)};
/* from the Studio's flat Float32Array (9 numbers per triangle). k = scale, inside = true when the mesh is inside-out */
const stlFromFlat=(p,n,k,inside,name)=>{const b=new ArrayBuffer(84+n*50),dv=new DataView(b);header(dv,name||'model');dv.setUint32(80,n,true);let o=84;const s=k||1,v=new Array(9);
  for(let t=0;t<n;t++){const q=t*9;for(let i=0;i<9;i++)v[i]=p[q+i]*s;
    if(inside){const x=v[3],y=v[4],z=v[5];v[3]=v[6];v[4]=v[7];v[5]=v[8];v[6]=x;v[7]=y;v[8]=z}
    const ux=v[3]-v[0],uy=v[4]-v[1],uz=v[5]-v[2],vx=v[6]-v[0],vy=v[7]-v[1],vz=v[8]-v[2];let nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;const l=Math.hypot(nx,ny,nz)||1;
    dv.setFloat32(o,nx/l,true);dv.setFloat32(o+4,ny/l,true);dv.setFloat32(o+8,nz/l,true);for(let i=0;i<9;i++)dv.setFloat32(o+12+i*4,v[i],true);o+=50}
  return new Uint8Array(b)};

/* ---------- zip (stored, no compression) ---------- */
const CRC=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0}return t})();
const crc32=u=>{let c=0xFFFFFFFF;for(let i=0;i<u.length;i++)c=CRC[(c^u[i])&255]^(c>>>8);return(c^0xFFFFFFFF)>>>0};
const zip=files=>{const enc=new TextEncoder(),parts=[],cd=[],d=new Date();let off=0;
  const dt=((Math.max(d.getFullYear(),1980)-1980)<<9)|((d.getMonth()+1)<<5)|d.getDate(),tm=(d.getHours()<<11)|(d.getMinutes()<<5)|(d.getSeconds()>>1);
  for(const f of files){const nm=enc.encode(f.name),crc=crc32(f.data),L=new DataView(new ArrayBuffer(30)),C=new DataView(new ArrayBuffer(46));
    L.setUint32(0,0x04034b50,true);L.setUint16(4,20,true);L.setUint16(6,0x0800,true);L.setUint16(10,tm,true);L.setUint16(12,dt,true);L.setUint32(14,crc,true);L.setUint32(18,f.data.length,true);L.setUint32(22,f.data.length,true);L.setUint16(26,nm.length,true);
    parts.push(new Uint8Array(L.buffer),nm,f.data);
    C.setUint32(0,0x02014b50,true);C.setUint16(4,20,true);C.setUint16(6,20,true);C.setUint16(8,0x0800,true);C.setUint16(12,tm,true);C.setUint16(14,dt,true);C.setUint32(16,crc,true);C.setUint32(20,f.data.length,true);C.setUint32(24,f.data.length,true);C.setUint16(28,nm.length,true);C.setUint32(42,off,true);
    cd.push(new Uint8Array(C.buffer),nm);off+=30+nm.length+f.data.length}
  let cl=0;for(const x of cd)cl+=x.length;const E=new DataView(new ArrayBuffer(22));E.setUint32(0,0x06054b50,true);E.setUint16(8,files.length,true);E.setUint16(10,files.length,true);E.setUint32(12,cl,true);E.setUint32(16,off,true);
  return new Blob([...parts,...cd,new Uint8Array(E.buffer)],{type:'application/zip'})};

const saveBlob=(blob,name)=>{const a=document.createElement('a'),u=URL.createObjectURL(blob);a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),4000)};
const downloadOne=id=>{const m=byId[id];if(!m)return false;saveBlob(new Blob([stl(id)],{type:'model/stl'}),m.file);return m};
const readme=()=>['PrintReady AI - sample STL pack','==============================','','These '+MODELS.length+' small models were generated by PrintReady AI on your computer. They are free to print, change and share.','Drop them into the Studio (studio.html) to check, slice and send them to a printer.','All of them are closed shapes lying flat on the plate. Sizes are in millimetres.',''].concat(MODELS.map(m=>m.file+' - '+m.name+': '+m.desc)).join('\r\n')+'\r\n';
const pack=()=>zip(MODELS.map(m=>({name:m.file,data:stl(m.id)})).concat([{name:'README.txt',data:new TextEncoder().encode(readme())}]));
const downloadPack=()=>{saveBlob(pack(),'PrintReady-sample-STLs.zip');return MODELS.length};

const flat=id=>{const T=make(id),f=new Float32Array(T.length*9);T.forEach((t,i)=>f.set(t,i*9));return f};
/* facts measured from the real mesh: triangles, size, volume and whether it is watertight */
const infoCache={};
const info=id=>{if(infoCache[id])return infoCache[id];const T=make(id);let v=0,mn=[1e9,1e9,1e9],mx=[-1e9,-1e9,-1e9];const E=new Map(),q=x=>Math.round(x*1e3);
  const key=(a,b,c)=>q(a)+','+q(b)+','+q(c);
  for(const t of T){v+=(t[0]*(t[4]*t[8]-t[5]*t[7])-t[1]*(t[3]*t[8]-t[5]*t[6])+t[2]*(t[3]*t[7]-t[4]*t[6]))/6;
    for(let k=0;k<9;k+=3){for(let a=0;a<3;a++){mn[a]=Math.min(mn[a],t[k+a]);mx[a]=Math.max(mx[a],t[k+a])}}
    const P=[key(t[0],t[1],t[2]),key(t[3],t[4],t[5]),key(t[6],t[7],t[8])];for(let i=0;i<3;i++){const a=P[i],b=P[(i+1)%3],f=a+'>'+b,r=b+'>'+a;E.set(f,(E.get(f)||0)+1);E.set(r,(E.get(r)||0)-1)}}
  let ok=true;for(const x of E.values())if(x!==0){ok=false;break}
  return infoCache[id]={tris:T.length,dim:[mx[0]-mn[0],mx[1]-mn[1],mx[2]-mn[2]],volume:Math.abs(v)/1000,watertight:ok&&v>0}};
/* a small picture of the real mesh (flat-shaded, from the front-right, drawn back to front) */
const thumb=(id,w,h)=>{const T=make(id),c=document.createElement('canvas');c.width=w||320;c.height=h||176;const g=c.getContext('2d');
  const ca=Math.cos(.7),sa=Math.sin(.7),ce=Math.cos(.55),se=Math.sin(.55),proj=(x,y,z)=>{const X=x*ca-y*sa,Y=x*sa+y*ca;return[X,Y*se+z*ce,Y*ce-z*se]};
  let mnx=1e9,mny=1e9,mxx=-1e9,mxy=-1e9;const P=T.map(t=>{const a=proj(t[0],t[1],t[2]),b=proj(t[3],t[4],t[5]),d=proj(t[6],t[7],t[8]);for(const q of[a,b,d]){mnx=Math.min(mnx,q[0]);mxx=Math.max(mxx,q[0]);mny=Math.min(mny,q[1]);mxy=Math.max(mxy,q[1])}
    const ux=t[3]-t[0],uy=t[4]-t[1],uz=t[5]-t[2],vx=t[6]-t[0],vy=t[7]-t[1],vz=t[8]-t[2];let nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;const l=Math.hypot(nx,ny,nz)||1;
    return{a,b,d,depth:(a[2]+b[2]+d[2])/3,sh:.45+.55*Math.max(0,(-nx*.35+ny*.45+nz*.82)/l)}});
  const k=Math.min((c.width-24)/((mxx-mnx)||1),(c.height-24)/((mxy-mny)||1)),ox=(c.width-(mxx-mnx)*k)/2-mnx*k,oy=(c.height+(mxy-mny)*k)/2+mny*k;
  const gr=g.createLinearGradient(0,0,0,c.height);gr.addColorStop(0,'#f6f0ff');gr.addColorStop(1,'#e7dcff');g.fillStyle=gr;g.fillRect(0,0,c.width,c.height);
  P.sort((p,q)=>q.depth-p.depth).forEach(t=>{g.beginPath();g.moveTo(ox+t.a[0]*k,oy-t.a[1]*k);g.lineTo(ox+t.b[0]*k,oy-t.b[1]*k);g.lineTo(ox+t.d[0]*k,oy-t.d[1]*k);g.closePath();const s=t.sh;g.fillStyle='rgb('+Math.round(150*s+40)+','+Math.round(100*s+30)+','+Math.round(235*s+10)+')';g.fill();g.strokeStyle=g.fillStyle;g.lineWidth=.6;g.stroke()});
  return c.toDataURL('image/png')};
window.PRsamples={info,thumb,flat,list:MODELS.map(m=>({id:m.id,name:m.name,file:m.file,desc:m.desc})),make,stl,stlFromFlat,pack,zip,crc32,downloadOne,downloadPack,saveBlob,readme};
})();
