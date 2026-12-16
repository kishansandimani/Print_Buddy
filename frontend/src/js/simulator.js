(function(){'use strict';
const $=s=>document.querySelector(s),p2=n=>String(n).padStart(2,'0'),clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
const tfmt=s=>{s=Math.max(0,Math.round(s));const h=Math.floor(s/3600),m=Math.floor(s%3600/60);return(h?h+'h ':'')+p2(m)+'m '+p2(s%60)+'s'};
const PROFILES=[
 {id:'ender220',name:'Ender-3 style 220',model:'ender',kin:'slinger',W:220,D:220,H:250,body:0x23262f,accent:0x7c3aed,desc:'Bed-slinger: aluminium V-slot frame, Bowden extruder, belt-driven bed, spool on the right upright.'},
 {id:'cr300',name:'Large 300 (CR-10 style)',model:'ender',kin:'slinger',W:300,D:300,H:400,body:0x1f2a37,accent:0xf59e0b,desc:'The same V-slot bed-slinger built big: 300 x 300 x 400 mm.'},
 {id:'prusa250',name:'i3 style 250x210',model:'i3',kin:'slinger',W:250,D:210,H:210,body:0xdadde6,accent:0xf97316,desc:'Bed-slinger with aluminium side plates, two lead screws, smooth rods and a direct-drive hotend.'},
 {id:'corexy256',name:'CoreXY 256 (enclosed)',model:'corexy',kin:'corexy',W:256,D:256,H:256,body:0x2b2f3d,accent:0xec4899,desc:'Enclosed CoreXY: glass panels, a gantry that moves front-to-back, and a bed that is lowered by three lead screws.'},
 {id:'mini180',name:'Compact 180 (tower style)',model:'tower',kin:'slinger',W:180,D:180,H:180,body:0x30343f,accent:0x10b981,desc:'Compact printer: one rear tower with a lead screw and a cantilever X arm, bed on the Y rails.'}];

/* ================= G-code parser (no Three.js needed) ================= */
const Buf=T=>{let a=new T(1<<14),n=0;return{push(v){if(n===a.length){const b=new T(n*2);b.set(a);a=b}a[n++]=v},get n(){return n},done(){return a.slice(0,n)}}};
async function parseGcode(text,onp){
 const L=text.split('\n'),nL=L.length;
 const X0=Buf(Float32Array),Y0=Buf(Float32Array),Z0=Buf(Float32Array),X1=Buf(Float32Array),Y1=Buf(Float32Array),Z1=Buf(Float32Array),
  TY=Buf(Uint8Array),DU=Buf(Float32Array),HT=Buf(Uint16Array),BT=Buf(Uint16Array),FN=Buf(Uint8Array),LY=Buf(Uint16Array),EU=Buf(Float32Array),FS=Buf(Float32Array),OF=Buf(Float64Array);
 let x=0,y=0,z=0,e=0,f=1800,abs=true,eAbs=true,hot=0,bed=0,fan=0,layer=0,zl=-1,used=0,off=0,curOff=0;
 const ascii=!/[^\x00-\x7f]/.test(text),u8=t=>new TextEncoder().encode(t).length;   // byte offsets must match the printer's file
 const bb=[1e9,1e9,1e9,-1e9,-1e9,-1e9];
 const add=(nx,ny,nz,type,dur,spd)=>{X0.push(x);Y0.push(y);Z0.push(z);X1.push(nx);Y1.push(ny);Z1.push(nz);TY.push(type);DU.push(dur);HT.push(hot);BT.push(bed);FN.push(fan);LY.push(layer);EU.push(used);FS.push(spd);OF.push(curOff)};
 const num=(w,ch)=>{for(let k=1;k<w.length;k++)if(w[k][0].toUpperCase()===ch){const v=parseFloat(w[k].slice(1));if(!isNaN(v))return v}return null};
 for(let i=0;i<nL;i++){
  if(i%40000===0&&i){if(onp)onp(i/nL);await new Promise(r=>setTimeout(r))}
  curOff=off;off+=(ascii?L[i].length:u8(L[i]))+1;
  let s=L[i];const c=s.indexOf(';');if(c>=0)s=s.slice(0,c);s=s.trim();if(!s)continue;
  const w=s.split(/\s+/),cmd=w[0].toUpperCase();
  if(cmd==='G1'||cmd==='G0'||cmd==='G2'||cmd==='G3'){
   let nx=x,ny=y,nz=z,ne=e,ci=null,cj=null,cr=null;
   for(let k=1;k<w.length;k++){const ch=w[k][0].toUpperCase(),v=parseFloat(w[k].slice(1));if(isNaN(v))continue;
    if(ch==='X')nx=abs?v:x+v;else if(ch==='Y')ny=abs?v:y+v;else if(ch==='Z')nz=abs?v:z+v;else if(ch==='E')ne=eAbs?v:e+v;else if(ch==='F')f=v;else if(ch==='I')ci=v;else if(ch==='J')cj=v;else if(ch==='R')cr=v}
   const seg=(nx,ny,nz,ne)=>{const dx=nx-x,dy=ny-y,dz=nz-z,len=Math.hypot(dx,dy,dz),de=ne-e;
    if(len<1e-6&&Math.abs(de)<1e-6)return;
    const ext=de>1e-6&&(Math.abs(dx)>1e-6||Math.abs(dy)>1e-6),spd=Math.max(1,f/60);
    const dur=Math.max(1e-3,len>1e-6?len/spd:Math.abs(de)/spd);
    if(ext){if(nz>zl+.005){layer++;zl=nz}used+=de;
     if(x<bb[0])bb[0]=x;if(nx<bb[0])bb[0]=nx;if(y<bb[1])bb[1]=y;if(ny<bb[1])bb[1]=ny;if(nz<bb[2])bb[2]=nz;
     if(x>bb[3])bb[3]=x;if(nx>bb[3])bb[3]=nx;if(y>bb[4])bb[4]=y;if(ny>bb[4])bb[4]=ny;if(nz>bb[5])bb[5]=nz}
    add(nx,ny,nz,ext?1:0,dur,spd);x=nx;y=ny;z=nz;e=ne};
   if(cmd==='G2'||cmd==='G3'){   // arcs: drawn as many short straight pieces so they look round
    const cw=cmd==='G2';let cx=null,cy=null;
    if(ci!==null||cj!==null){cx=x+(ci||0);cy=y+(cj||0)}
    else if(cr!==null&&cr!==0){const d=Math.hypot(nx-x,ny-y);if(d>1e-9&&Math.abs(cr)>=d/2-1e-6){const h=Math.sqrt(Math.max(0,cr*cr-d*d/4)),mx=(x+nx)/2,my=(y+ny)/2,ux=-(ny-y)/d,uy=(nx-x)/d;
      for(const sg of[1,-1]){const tx=mx+sg*h*ux,ty=my+sg*h*uy;let dd=Math.atan2(ny-ty,nx-tx)-Math.atan2(y-ty,x-tx);if(cw&&dd>=0)dd-=2*Math.PI;if(!cw&&dd<=0)dd+=2*Math.PI;if((Math.abs(dd)<=Math.PI+1e-9)===(cr>0)){cx=tx;cy=ty;break}}}}
    const rad=cx===null?0:Math.hypot(x-cx,y-cy);
    if(rad>1e-6){const a0=Math.atan2(y-cy,x-cx);let da=Math.atan2(ny-cy,nx-cx)-a0;if(cw){if(da>=-1e-9)da-=2*Math.PI}else if(da<=1e-9)da+=2*Math.PI;
     const n=Math.max(2,Math.min(720,Math.ceil(Math.abs(da)*rad/.5))),x0=x,y0=y,z0=z,e0=e;
     for(let k=1;k<=n;k++){const fr=k/n,a=a0+da*fr;seg(k===n?nx:cx+rad*Math.cos(a),k===n?ny:cy+rad*Math.sin(a),z0+(nz-z0)*fr,e0+(ne-e0)*fr)}
    }else seg(nx,ny,nz,ne)
   }else seg(nx,ny,nz,ne)
  }else if(cmd==='G28'){const d=Math.hypot(x,y,z);if(d>1e-6)add(0,0,0,0,Math.max(2,d/80),80);x=y=z=0}
  else if(cmd==='G90')abs=true;else if(cmd==='G91')abs=false;else if(cmd==='M82')eAbs=true;else if(cmd==='M83')eAbs=false;
  else if(cmd==='G92'){const ev=num(w,'E'),xv=num(w,'X'),yv=num(w,'Y'),zv=num(w,'Z');if(ev!==null)e=ev;if(xv!==null)x=xv;if(yv!==null)y=yv;if(zv!==null)z=zv}
  else if(cmd==='M104'||cmd==='M109'){const sv=num(w,'S');if(sv!==null){const old=hot;hot=Math.round(sv);if(cmd==='M109'&&Math.abs(hot-old)>2)add(x,y,z,2,Math.max(2,Math.abs(hot-Math.max(old,25))/5),0)}}
  else if(cmd==='M140'||cmd==='M190'){const sv=num(w,'S');if(sv!==null){const old=bed;bed=Math.round(sv);if(cmd==='M190'&&Math.abs(bed-old)>2)add(x,y,z,2,Math.max(2,Math.abs(bed-Math.max(old,25))/.8),0)}}
  else if(cmd==='M106'){const sv=num(w,'S');fan=Math.round((sv===null?255:sv)/255*100)}else if(cmd==='M107')fan=0;
 }
 const n=X0.n,S={n,x0:X0.done(),y0:Y0.done(),z0:Z0.done(),x1:X1.done(),y1:Y1.done(),z1:Z1.done(),type:TY.done(),dur:DU.done(),hot:HT.done(),bed:BT.done(),fan:FN.done(),layer:LY.done(),used:EU.done(),spd:FS.done(),off:OF.done(),layers:layer,bb};
 S.cum=new Float64Array(n);let t=0,ne=0,nt=0;
 for(let i=0;i<n;i++){t+=S.dur[i];S.cum[i]=t;if(S.type[i]===1)ne++;else if(S.type[i]===0&&nt<4e5&&Math.hypot(S.x1[i]-S.x0[i],S.y1[i]-S.y0[i],S.z1[i]-S.z0[i])>.5)nt++}
 S.total=t;S.nExt=ne;S.nTr=nt;S.ex=new Float32Array(ne*6);S.tr=new Float32Array(nt*6);S.ep=new Uint32Array(n+1);S.tp=new Uint32Array(n+1);
 let ce=0,ct=0;
 for(let i=0;i<n;i++){S.ep[i]=ce;S.tp[i]=ct;const a=S.x0[i],b=S.y0[i],c=S.z0[i],d=S.x1[i],g=S.y1[i],h=S.z1[i];
  if(S.type[i]===1){S.ex.set([a,b,c,d,g,h],ce*6);ce++}else if(S.type[i]===0&&ct<nt&&Math.hypot(d-a,g-b,h-c)>.5){S.tr.set([a,b,c,d,g,h],ct*6);ct++}}
 S.ep[n]=ce;S.tp[n]=ct;if(ne===0)S.bb=[0,0,0,0,0,0];
 return S}
function findOff(S,pos){let lo=0,hi=S.n-1;while(lo<hi){const m=(lo+hi+1)>>1;if(S.off[m]<=pos)lo=m;else hi=m-1}return lo}
function findSeg(S,t){let lo=0,hi=S.n-1;while(lo<hi){const m=(lo+hi)>>1;if(S.cum[m]>=t)hi=m;else lo=m+1}return lo}
function demoGcode(){const o=['M140 S60','M104 S210','M190 S60','M109 S210','G28','G90','M82','G92 E0','M106 S255'];let e=0;const R=22,K=.0485;
 const ring=(r,z,n)=>{for(let k=0;k<=n;k++){const a=k/n*Math.PI*2,x=128+Math.cos(a)*r,y=128+Math.sin(a)*r;if(k===0)o.push('G0 X'+x.toFixed(2)+' Y'+y.toFixed(2)+' F6000');else{e+=2*r*Math.PI/n*K;o.push('G1 X'+x.toFixed(2)+' Y'+y.toFixed(2)+' E'+e.toFixed(4)+' F2700')}}};
 for(let L=1;L<=120;L++){const z=L*.25,w=1+.35*Math.sin(L/9);o.push('G1 Z'+z.toFixed(2)+' F1200');
  if(L<=4){for(let r=2;r<=R;r+=1){ring(r,z,Math.max(24,Math.round(r*5)))}}else{ring(R*w,z,110);ring(R*w-.5,z,110);if(L%6<2){for(let k=0;k<5;k++){const a=k*Math.PI/5;o.push('G0 X'+(128-Math.cos(a)*R*w*.9).toFixed(2)+' Y'+(128-Math.sin(a)*R*w*.9).toFixed(2)+' F6000');e+=R*w*1.8*K;o.push('G1 X'+(128+Math.cos(a)*R*w*.9).toFixed(2)+' Y'+(128+Math.sin(a)*R*w*.9).toFixed(2)+' E'+e.toFixed(4)+' F3000')}}}}
 o.push('G1 Z40 F1200','M107','M104 S0','M140 S0','M84');return o.join('\n')}

/* ================= 3D view (Three.js) ================= */
function makePrinter(T,p,renderer){
 const mk=window.PRModel&&PRModel.models&&PRModel.models[p.model];
 if(mk){try{return mk(T,p,PRModel.getKit(T,renderer||null))}catch(e){console.warn('The detailed '+p.model+' printer model failed, using the simple model instead:',e)}}
 const root=new T.Group(),mat=(c,m,r)=>new T.MeshStandardMaterial({color:c,metalness:m,roughness:r});
 const mB=mat(p.body,.25,.55),mD=mat(0x161922,.3,.6),mM=mat(0xc3c8d4,.85,.28),mA=mat(p.accent,.2,.5),mP=mat(0x242938,.4,.45),mBr=mat(0xd4a84b,.8,.3),mF=mat(0xec4899,.1,.7);
 const box=(w,h,d,m,x,y,z,par)=>{const o=new T.Mesh(new T.BoxGeometry(w,h,d),m);o.position.set(x,y,z);(par||root).add(o);return o};
 const cyl=(rt,rb,h,m,x,y,z,par,rz)=>{const o=new T.Mesh(new T.CylinderGeometry(rt,rb,h,24),m);o.position.set(x,y,z);if(rz)o.rotation.z=rz;(par||root).add(o);return o};
 const {W,D,H}=p,head=new T.Group();
 cyl(4,.4,7,mM,0,3.5,0,head);box(16,9,14,mBr,0,11.5,0,head);box(34,26,30,mB,0,29,0,head);box(24,16,4,mA,0,25,17,head);
 const glow=new T.Mesh(new T.SphereGeometry(2.6,12,12),new T.MeshBasicMaterial({color:0xff7ab8}));glow.position.y=.6;glow.visible=false;head.add(glow);
 const bed=new T.Group();box(W+12,6,D+12,mP,0,-3,0,bed);
 const s=Math.max(W,D),grid=new T.GridHelper(s,Math.round(s/32),0x7c3aed,0x3b4157);grid.scale.set(W/s,1,D/s);grid.position.y=.15;bed.add(grid);
 const out={root,head,bed,glow,kin:p.kin};
 if(p.kin==='corexy'){
  const Hn=H+30,top=Hn+55,gantry=new T.Group();
  box(W+90,30,D+90,mB,0,-15,0);box(W+92,4,3,mA,0,-8,D/2+46);
  for(const sx of[-1,1])for(const sz of[-1,1])box(14,top,14,mB,sx*(W/2+30),top/2,sz*(D/2+30));
  for(const sz of[-1,1])box(W+74,12,14,mB,0,top,sz*(D/2+30));
  for(const sx of[-1,1]){box(14,12,D+74,mB,sx*(W/2+30),top,0);box(10,10,D+60,mM,sx*(W/2+30),Hn+34,0);cyl(2.5,2.5,top-20,mM,sx*(W/2+14),top/2,-(D/2+14))}
  box(W+60,12,14,mM,0,Hn+34,0,gantry);root.add(gantry);box(W*.55,10,D*.55,mD,0,-18,0,bed);
  const sp=cyl(52,52,34,mF,0,top+62,-(D/2+30),null,Math.PI/2);cyl(58,58,3,mD,-19,top+62,-(D/2+30),null,Math.PI/2);cyl(58,58,3,mD,19,top+62,-(D/2+30),null,Math.PI/2);
  root.add(head);root.add(bed);Object.assign(out,{gantry,Hn,floorY:-30,topY:top+110});
 }else{
  const BY=14,gantry=new T.Group(),up=H+70;
  box(W+80,BY,D+150,mB,0,BY/2,0);box(W+82,3,4,mA,0,BY-1,D/2+70);
  for(const sx of[-1,1]){box(18,up,34,mB,sx*(W/2+30),up/2,0);cyl(2.5,2.5,up-BY-12,mM,sx*(W/2+14),BY+10+(up-BY-12)/2,0);box(24,26,30,mA,sx*(W/2+30),38,0,gantry)}
  box(W+78,12,16,mB,0,up,0);box(W+78,12,14,mM,0,38,0,gantry);gantry.add(head);root.add(gantry);
  box(W*.6,6,D*.5,mD,0,-9,0,bed);
  cyl(48,48,32,mF,0,up+58,-10,null,Math.PI/2);cyl(54,54,3,mD,-17,up+58,-10,null,Math.PI/2);cyl(54,54,3,mD,17,up+58,-10,null,Math.PI/2);
  root.add(bed);bed.position.y=BY;Object.assign(out,{gantry,BY,floorY:0,topY:up+110});
 }
 return out}

class View3D{
 constructor(canvas,T){this.T=T;this.c=canvas;this.r=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'});this.q='high';try{if(localStorage.getItem('pr_sim_q')==='fast')this.q='fast'}catch(e){}
  this.r.setPixelRatio(Math.min(window.devicePixelRatio||1,this.q==='fast'?1:1.75));this.r.shadowMap.enabled=this.q==='high';this.r.shadowMap.type=T.PCFSoftShadowMap;
  this.scene=new T.Scene();this.scene.background=new T.Color(0x14111f);this.cam=new T.PerspectiveCamera(40,1,1,8000);
  this.hemi=new T.HemisphereLight(0xffffff,0x3a3358,.55);this.scene.add(this.hemi);
  const dl=new T.DirectionalLight(0xffffff,.9);dl.position.set(260,640,380);dl.castShadow=this.q==='high';dl.shadow.mapSize.set(2048,2048);dl.shadow.bias=-.0004;dl.shadow.normalBias=.6;
  const sc=dl.shadow.camera;sc.left=-540;sc.right=540;sc.top=540;sc.bottom=-540;sc.near=100;sc.far=2400;sc.updateProjectionMatrix();dl.target.position.set(0,200,0);this.scene.add(dl.target);this.scene.add(dl);this.sun=dl;
  const dl2=new T.DirectionalLight(0xb9a6ff,.3);dl2.position.set(-300,200,-260);this.scene.add(dl2);
  try{this.env=window.PRModel?PRModel.env(T,this.r):null}catch(e){this.env=null}if(this.env&&this.q==='high')this.scene.environment=this.env;
  this.o={th:.8,ph:1.05,r:640,tx:0,ty:110,tz:0};this.follow=false;this.rot=false;this.dirty=true;this.pr=null;this.cur=null;this.ext=null;this.trv=null;this.world=null;this.prof=null;this.off={x:0,y:0};
  this.input();this.resize()}
 input(){const c=this.c,P=new Map();let pd=0;
  c.addEventListener('contextmenu',e=>e.preventDefault());
  c.addEventListener('pointerdown',e=>{this.goal=null;try{c.setPointerCapture(e.pointerId)}catch(x){}P.set(e.pointerId,{x:e.clientX,y:e.clientY});if(P.size===2){const a=[...P.values()];pd=Math.hypot(a[0].x-a[1].x,a[0].y-a[1].y)}});
  const up=e=>{P.delete(e.pointerId)};c.addEventListener('pointerup',up);c.addEventListener('pointercancel',up);
  c.addEventListener('pointermove',e=>{const p=P.get(e.pointerId);if(!p)return;const dx=e.clientX-p.x,dy=e.clientY-p.y;p.x=e.clientX;p.y=e.clientY;const o=this.o;
   if(P.size===2){const a=[...P.values()],d=Math.hypot(a[0].x-a[1].x,a[0].y-a[1].y);if(pd)o.r=clamp(o.r*pd/d,120,2400);pd=d}
   else if((e.buttons&2)||e.shiftKey){const k=o.r*.0012;o.tx-=Math.cos(o.th)*dx*k;o.tz+=Math.sin(o.th)*dx*k;o.ty=clamp(o.ty+dy*k,-40,500)}
   else{o.th-=dx*.006;o.ph=clamp(o.ph-dy*.006,.05,1.62)}this.dirty=true});
  c.addEventListener('wheel',e=>{e.preventDefault();this.goal=null;this.o.r=clamp(this.o.r*Math.exp(e.deltaY*.001),120,2400);this.dirty=true},{passive:false});c.addEventListener('dblclick',()=>this.preset('iso',true))}
 resize(){const w=this.c.clientWidth||300,h=this.c.clientHeight||200;this.r.setSize(w,h,false);this.cam.aspect=w/h;this.cam.updateProjectionMatrix();this.dirty=true}
 dispose(o){if(!o)return;this.scene.remove(o);o.traverse(n=>{if(n.geometry&&!(n.geometry.userData&&n.geometry.userData.keep))n.geometry.dispose();if(n.material&&!(n.material.userData&&n.material.userData.keep))n.material.dispose()})}
 setProfile(p){const T=this.T;this.dispose(this.world);this.prof=p;this.pr=makePrinter(T,p,this.r);
  const w=new T.Group(),det=!!this.pr.detailed,fy=this.pr.floorY-(det?28:0),fl=new T.Mesh(new T.PlaneGeometry(2600,2600),new T.MeshStandardMaterial({color:0x1a1630,metalness:.1,roughness:.9}));
  fl.rotation.x=-Math.PI/2;fl.position.y=fy-.5;fl.receiveShadow=true;const g=new T.GridHelper(1800,45,0x2d2752,0x221d3d);g.position.y=fy;
  w.add(fl);w.add(g);
  try{if(det)this.room(T,w,fl,g,p,this.pr.floorY)}catch(e){console.warn('Room skipped:',e)}
  if(det&&window.PRModel){try{w.add(PRModel.table(T,PRModel.getKit(T,this.r),p,this.pr.floorY))}catch(e){console.warn('Workbench skipped:',e)}}
  else this.pr.root.traverse(o=>{if(o.geometry){o.castShadow=true;o.receiveShadow=true}});
  w.add(this.pr.root);this.world=w;this.scene.add(w);this.preset('iso');if(this.sim)this.setSim(this.sim)}
 room(T,w,fl,g,p,topY){   // a plain room: tiled floor, painted walls, skirting, windows, pictures, door, rug and table legs (flat-coloured meshes only, no textures)
  const TH=720,fy=topY-28-(TH-28),HALF=1300,WH=1500,M=(c,r,o)=>new T.MeshStandardMaterial(Object.assign({color:c,roughness:r==null?.9:r,metalness:0},o||{})),B=(w_,h,d,mat,x,y,z,parent)=>{const m=new T.Mesh(new T.BoxGeometry(w_,h,d),mat);m.position.set(x,y,z);m.receiveShadow=true;(parent||R).add(m);return m};
  const R=new T.Group();
  fl.position.y=fy-.5;fl.material=M(0x8d84a6,.9);g.visible=false;
  // floor tiles: one mesh, two alternating colours, small gaps show the grout colour of the floor plane
  const TS=120,N=Math.round(HALF*2/TS),pos=[],nor=[],col=[],idx=[],c1=[.90,.87,.80],c2=[.76,.72,.68];let v=0;
  for(let i=0;i<N;i++)for(let j=0;j<N;j++){const x0=-HALF+i*TS+2,x1=x0+TS-4,z0=-HALF+j*TS+2,z1=z0+TS-4,c=(i+j)%2?c1:c2;
   pos.push(x0,fy,z0,x1,fy,z0,x1,fy,z1,x0,fy,z1);for(let k=0;k<4;k++){nor.push(0,1,0);col.push(c[0],c[1],c[2])}idx.push(v,v+2,v+1,v,v+3,v+2);v+=4}
  const tg=new T.BufferGeometry();tg.setAttribute('position',new T.BufferAttribute(new Float32Array(pos),3));tg.setAttribute('normal',new T.BufferAttribute(new Float32Array(nor),3));tg.setAttribute('color',new T.BufferAttribute(new Float32Array(col),3));tg.setIndex(idx);
  const tiles=new T.Mesh(tg,new T.MeshStandardMaterial({vertexColors:true,roughness:.35,metalness:0}));tiles.receiveShadow=true;R.add(tiles);
  // walls (each faces into the room, so they disappear when you orbit behind them)
  const wallM=M(0xe9e0f6,.95,{emissive:0x4a4060}),wainM=M(0xc9b8e6,.9,{emissive:0x352c4c}),trimM=M(0xffffff,.6),defs=[[0,-HALF,0],[HALF,0,-Math.PI/2],[0,HALF,Math.PI],[-HALF,0,Math.PI/2]];
  defs.forEach(([x,z,ry])=>{const wl=new T.Mesh(new T.PlaneGeometry(HALF*2,WH),wallM);wl.position.set(x,fy+WH/2,z);wl.rotation.y=ry;wl.receiveShadow=true;R.add(wl);
   const wn=new T.Mesh(new T.PlaneGeometry(HALF*2,520),wainM);const nx=Math.sin(ry),nz=Math.cos(ry);wn.position.set(x+nx*2,fy+260,z+nz*2);wn.rotation.y=ry;R.add(wn);
   const rail=new T.Mesh(new T.BoxGeometry(HALF*2,22,10),trimM);rail.position.set(x+nx*5,fy+530,z+nz*5);rail.rotation.y=ry;R.add(rail);
   const base=new T.Mesh(new T.BoxGeometry(HALF*2,70,12),trimM);base.position.set(x+nx*6,fy+35,z+nz*6);base.rotation.y=ry;R.add(base)});
  // window on the back wall and on the left wall
  const sky=new T.MeshBasicMaterial({color:0xbfe6ff}),frm=M(0xffffff,.5);
  const win=(x,y,z,ry)=>{const gp=new T.Group();gp.position.set(x,y,z);gp.rotation.y=ry;const gl=new T.Mesh(new T.PlaneGeometry(560,620),sky);gl.position.z=3;gp.add(gl);
   [[620,30,0,325],[620,30,0,-325],[30,680,295,0],[30,680,-295,0],[560,18,0,0],[18,620,0,0]].forEach(q=>{const b=new T.Mesh(new T.BoxGeometry(q[0],q[1],24),frm);b.position.set(q[2],q[3],8);gp.add(b)});
   const sill=new T.Mesh(new T.BoxGeometry(700,24,70),frm);sill.position.set(0,-350,30);gp.add(sill);R.add(gp)};
  win(-420,fy+900,-HALF+2,0);win(420,fy+900,-HALF+2,0);win(-HALF+2,fy+900,0,Math.PI/2);
  // pictures on the back wall
  const pic=(x,c)=>{const f=B(150,190,14,M(0x6b4a2c,.7),x,fy+1000,-HALF+9,R);B(122,162,6,M(c,.8),x,fy+1000,-HALF+17,R)};pic(-40,0xffa6cc);pic(140,0x9ddcff);pic(-200,0xc8f0a8);
  // door on the right wall
  const dr=new T.Group();dr.position.set(HALF-8,fy,420);dr.rotation.y=-Math.PI/2;R.add(dr);
  const dp=new T.Mesh(new T.BoxGeometry(260,860,14),M(0xa9764b,.7));dp.position.set(0,430,0);dr.add(dp);const df=new T.Mesh(new T.BoxGeometry(300,900,8),trimM);df.position.set(0,450,-5);dr.add(df);
  const kn=new T.Mesh(new T.SphereGeometry(14,12,10),M(0xd8b24a,.3,{metalness:.6}));kn.position.set(100,430,14);dr.add(kn);
  // rug under the table
  const rw=p.W+900,rd=p.D+760;B(rw,3,rd,M(0xf4b7d8,.95),0,fy+2,0,R);B(rw-80,4,rd-80,M(0xfbe0ee,.95),0,fy+3,0,R);B(rw-200,5,rd-200,M(0xd9c2f5,.95),0,fy+4,0,R);
  // table legs (the tabletop itself is drawn by the printer model)
  const lw=M(0x5b3f28,.75),lx=(p.W+560)/2-45,lz=(p.D+460)/2-45,lh=TH-28;
  [[lx,lz],[-lx,lz],[lx,-lz],[-lx,-lz]].forEach(([x,z])=>B(56,lh,56,lw,x,fy+lh/2,z,R));
  B(lx*2,40,40,lw,0,fy+260,lz,R);B(lx*2,40,40,lw,0,fy+260,-lz,R);
  w.add(R)}
 preset(n,anim){const p=this.prof,o=this.o,pr=this.pr||{},base=pr.fitR||Math.max(p.W,p.D,p.H)*2.3,g={tx:0,tz:0,ty:pr.fitY!=null?pr.fitY:p.H*.38,th:.8,ph:1.05,r:base};
  if(n==='front'){g.th=0;g.ph=1.38}else if(n==='side'){g.th=Math.PI/2;g.ph=1.3}else if(n==='rear'){g.th=Math.PI;g.ph=1.3}else if(n==='top'){g.th=0;g.ph=.08;g.r=base*.95}
  else if(n==='bed'){g.th=.55;g.ph=1.22;g.r=Math.max(p.W,p.D)*1.35;g.ty=(pr.viewBedY!=null?pr.viewBedY:(pr.BY||p.H*.2))+25}
  else if(n==='nozzle'){g.th=.6;g.ph=1.3;g.r=190;if(this.noz){g.tx=this.noz[0];g.ty=this.noz[1]+25;g.tz=this.noz[2]}else g.ty=(pr.BY||100)+60}
  if(anim){this.goal=g}else{this.goal=null;Object.assign(o,g)}this.dirty=true}
 setQuality(q){q=q==='fast'?'fast':'high';if(q===this.q)return;this.q=q;try{localStorage.setItem('pr_sim_q',q)}catch(e){}const hi=q==='high';
  this.r.shadowMap.enabled=hi;this.sun.castShadow=hi;this.scene.environment=hi&&this.env?this.env:null;this.r.setPixelRatio(Math.min(window.devicePixelRatio||1,hi?1.75:1));
  this.scene.traverse(o=>{if(o.material)o.material.needsUpdate=true});this.resize();if(this.sim)this.setSim(this.sim);this.dirty=true}
 map(x,y,z){const p=this.prof;return[x+this.off.x-p.W/2,z,-(y+this.off.y-p.D/2)]}
 setSim(S){const T=this.T,p=this.prof;this.sim=S;const bed=this.pr.bed;
  for(const k of['ext','trv','cur','fil']){if(this[k]){bed.remove(this[k]);this[k].geometry.dispose();this[k].material.dispose();this[k]=null}}
  const bb=S.bb,fits=bb[0]-1>=0&&bb[3]+1<=p.W&&bb[1]-1>=0&&bb[4]+1<=p.D;
  this.off=fits||!S.nExt?{x:0,y:0}:{x:p.W/2-(bb[0]+bb[3])/2,y:p.D/2-(bb[1]+bb[4])/2};this.fits=fits||!S.nExt;
  const mk=(src,n,col)=>{const pos=new Float32Array(n*6),cl=col?new Float32Array(n*6):null,z0=bb[2],zr=Math.max(.01,bb[5]-bb[2]);
   for(let i=0;i<n*2;i++){const m=this.map(src[i*3],src[i*3+1],src[i*3+2]);pos[i*3]=m[0];pos[i*3+1]=m[1];pos[i*3+2]=m[2];
    if(cl){const f=clamp((src[i*3+2]-z0)/zr,0,1);cl[i*3]=.55+.37*f;cl[i*3+1]=.3-.02*f;cl[i*3+2]=.95-.35*f}}
   const g=new T.BufferGeometry();g.setAttribute('position',new T.BufferAttribute(pos,3));if(cl)g.setAttribute('color',new T.BufferAttribute(cl,3));g.setDrawRange(0,0);return g};
  this.ext=new T.LineSegments(mk(S.ex,S.nExt,true),new T.LineBasicMaterial({vertexColors:true}));this.ext.frustumCulled=false;bed.add(this.ext);
  if(this.q==='high'&&S.nExt<=120000){try{this.fil=this.ribbons(S,bb)}catch(e){this.fil=null}}
  this.trv=new T.LineSegments(mk(S.tr,S.nTr,false),new T.LineBasicMaterial({color:0x7dd3fc,transparent:true,opacity:.28}));this.trv.frustumCulled=false;this.trv.visible=!!this.showTravel;bed.add(this.trv);
  const cg=new T.BufferGeometry();cg.setAttribute('position',new T.BufferAttribute(new Float32Array(6),3));
  this.cur=new T.LineSegments(cg,new T.LineBasicMaterial({color:0xffc2e2}));this.cur.frustumCulled=false;this.cur.visible=false;bed.add(this.cur);this.dirty=true}
 ribbons(S,bb){const T=this.T,n=S.nExt,pos=new Float32Array(n*12),nor=new Float32Array(n*12),col=new Float32Array(n*12),idx=new Uint32Array(n*6),z0=bb[2],zr=Math.max(.01,bb[5]-bb[2]),hw=.23;
  for(let k=0;k<n;k++){const a=this.map(S.ex[k*6],S.ex[k*6+1],S.ex[k*6+2]),b=this.map(S.ex[k*6+3],S.ex[k*6+4],S.ex[k*6+5]),dx=b[0]-a[0],dz=b[2]-a[2],l=Math.hypot(dx,dz);let nx=0,nz=0;if(l>1e-6){nx=-dz/l*hw;nz=dx/l*hw}
   const y=a[1]-.04,y2=b[1]-.04,v=k*12,f=clamp((S.ex[k*6+2]-z0)/zr,0,1),r=.62+.33*f,g=.34-.02*f,bl=.98-.38*f;
   pos.set([a[0]+nx,y,a[2]+nz,a[0]-nx,y,a[2]-nz,b[0]+nx,y2,b[2]+nz,b[0]-nx,y2,b[2]-nz],v);
   for(let j=0;j<4;j++){nor[v+j*3+1]=1;col[v+j*3]=r;col[v+j*3+1]=g;col[v+j*3+2]=bl}
   const i0=k*4,o=k*6;idx[o]=i0;idx[o+1]=i0+1;idx[o+2]=i0+2;idx[o+3]=i0+2;idx[o+4]=i0+1;idx[o+5]=i0+3}
  const geo=new T.BufferGeometry();geo.setAttribute('position',new T.BufferAttribute(pos,3));geo.setAttribute('normal',new T.BufferAttribute(nor,3));geo.setAttribute('color',new T.BufferAttribute(col,3));geo.setIndex(new T.BufferAttribute(idx,1));geo.setDrawRange(0,0);
  const m=new T.Mesh(geo,new T.MeshStandardMaterial({vertexColors:true,roughness:.5,metalness:.05,side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:1,envMapIntensity:.5}));m.frustumCulled=false;this.pr.bed.add(m);return m}
 setTravel(v){this.showTravel=v;if(this.trv)this.trv.visible=v;this.dirty=true}
 nozzle(x,y,z){const m=this.map(x,y,z),p=this.pr;if(p.nozzleAt)return p.nozzleAt(m,z);return p.kin==='corexy'?[m[0],p.Hn,m[2]]:[m[0],p.BY+z,0]}
 setPose(S,i,f,x,y,z){const p=this.pr,m=this.map(x,y,z),ty=S.type[i];
  if(p.pose)p.pose(m,z,{used:S.used[i],fan:S.fan[i],hot:S.hot[i],ext:ty===1});
  else if(p.kin==='corexy'){p.head.position.set(m[0],p.Hn,m[2]);p.gantry.position.z=m[2];p.bed.position.y=p.Hn-z}
  else{p.head.position.x=m[0];p.gantry.position.y=p.BY+z;p.bed.position.z=-m[2]}
  p.glow.visible=ty===1;
  if(this.ext)this.ext.geometry.setDrawRange(0,S.ep[i]*2);
  if(this.trv)this.trv.geometry.setDrawRange(0,S.tp[i]*2);
  if(this.fil)this.fil.geometry.setDrawRange(0,S.ep[i]*6);
  if(this.cur){this.cur.visible=ty===1;if(ty===1){const a=this.map(S.x0[i],S.y0[i],S.z0[i]),pa=this.cur.geometry.attributes.position.array;pa[0]=a[0];pa[1]=a[1];pa[2]=a[2];pa[3]=m[0];pa[4]=m[1];pa[5]=m[2];this.cur.geometry.attributes.position.needsUpdate=true}}
  this.noz=this.nozzle(x,y,z);this.dirty=true}
 camSet(){const o=this.o,sp=Math.sin(o.ph);this.cam.position.set(o.tx+o.r*sp*Math.sin(o.th),o.ty+o.r*Math.cos(o.ph),o.tz+o.r*sp*Math.cos(o.th));this.cam.lookAt(o.tx,o.ty,o.tz)}
 render(dt){const o=this.o;
  if(this.goal){const g=this.goal,k=1-Math.exp(-dt*6.5);let dth=g.th-o.th;dth=Math.atan2(Math.sin(dth),Math.cos(dth));o.th+=dth*k;const ks=this.follow?['ph','r']:['ph','r','tx','ty','tz'];ks.forEach(q=>{o[q]+=(g[q]-o[q])*k});if(Math.abs(dth)<.002&&ks.every(q=>Math.abs(g[q]-o[q])<.2))this.goal=null;this.dirty=true}
  if(this.pr&&this.pr.tick&&this.pr.tick(dt))this.dirty=true;
  if(this.follow&&this.noz){const k=1-Math.exp(-dt*5);o.tx+=(this.noz[0]-o.tx)*k;o.ty+=(this.noz[1]-o.ty)*k;o.tz+=(this.noz[2]-o.tz)*k;this.dirty=true}
  if(this.rot){o.th+=dt*.25;this.dirty=true}
  if(!this.dirty)return false;this.dirty=false;this.camSet();this.r.render(this.scene,this.cam);return true}
}

/* ================= 2D fallback view (used if Three.js cannot load) ================= */
class View2D{
 constructor(canvas){this.c=canvas;this.g=canvas.getContext('2d');this.off=document.createElement('canvas');this.dirty=true;this.drawn=0;this.o={};this.follow=false;this.resize()}
 resize(){const w=this.c.clientWidth||300,h=this.c.clientHeight||200;this.c.width=w;this.c.height=h;this.off.width=w;this.off.height=h;this.drawn=0;this.dirty=true}
 setProfile(p){this.prof=p;this.drawn=0;this.dirty=true;if(this.sim)this.setSim(this.sim)}
 preset(){}setTravel(){}setQuality(){}
 setSim(S){this.sim=S;const p=this.prof,bb=S.bb,fits=bb[0]>=0&&bb[3]<=p.W&&bb[1]>=0&&bb[4]<=p.D;this.o2=fits||!S.nExt?{x:0,y:0}:{x:p.W/2-(bb[0]+bb[3])/2,y:p.D/2-(bb[1]+bb[4])/2};this.fits=fits||!S.nExt;this.drawn=0;this.off.getContext('2d').clearRect(0,0,this.off.width,this.off.height);this.dirty=true}
 sc(){const p=this.prof,w=this.c.width,h=this.c.height,s=Math.min(w/(p.W+40),h/(p.D+40))*.82;return{s,ox:(w-p.W*s)/2,oy:(h-p.D*s)/2+h*.02}}
 setPose(S,i,f,x,y){const {s,ox,oy}=this.sc(),end=S.ep[i],og=this.off.getContext('2d'),q=this.o2;
  if(end<this.drawn){og.clearRect(0,0,this.off.width,this.off.height);this.drawn=0}
  og.lineWidth=1.4;og.lineCap='round';og.strokeStyle='#c15bf0';og.beginPath();
  for(let k=this.drawn;k<end;k++){const a=k*6;og.moveTo(ox+(S.ex[a]+q.x)*s,oy+(this.prof.D-(S.ex[a+1]+q.y))*s);og.lineTo(ox+(S.ex[a+3]+q.x)*s,oy+(this.prof.D-(S.ex[a+4]+q.y))*s)}og.stroke();this.drawn=end;
  this.nz=[ox+(x+q.x)*s,oy+(this.prof.D-(y+q.y))*s];this.dirty=true}
 render(){if(!this.dirty)return;this.dirty=false;const g=this.g,{s,ox,oy}=this.sc(),p=this.prof;g.clearRect(0,0,this.c.width,this.c.height);
  g.fillStyle='#1d1836';g.fillRect(ox,oy,p.W*s,p.D*s);g.strokeStyle='#7c3aed';g.lineWidth=2;g.strokeRect(ox,oy,p.W*s,p.D*s);g.drawImage(this.off,0,0);
  if(this.nz){g.fillStyle='#ff7ab8';g.beginPath();g.arc(this.nz[0],this.nz[1],5,0,7);g.fill()}
  g.fillStyle='#b3a9d6';g.font='12px system-ui';g.fillText('2D top view (3D needs Three.js)',ox,oy-8)}
}

/* ================= app ================= */
const A={prof:PROFILES[0],sim:null,t:0,playing:false,speed:20,view:null,live:null,hs:25,bs:25,lastT:0,hudT:0,fps:0,fc:0,fT:0,name:'',cur:null,done:false};
const els={};const set=(id,v)=>{const e=els[id]||(els[id]=document.getElementById(id));if(e&&e.textContent!==v)e.textContent=v};
const msg=(t,ms)=>{const m=$('#msg');if(!t){m.classList.remove('on');return}m.textContent=t;m.classList.add('on');clearTimeout(msg.t);if(ms)msg.t=setTimeout(()=>m.classList.remove('on'),ms)};
function loadScript(u){return new Promise((ok,no)=>{const s=document.createElement('script');s.src=u;s.onload=ok;s.onerror=()=>{s.remove();no(new Error('load '+u))};document.head.appendChild(s)})}
async function loadThree(){for(const u of['vendor/three.min.js','https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js','https://cdn.jsdelivr.net/npm/three@0.128.0/build/three.min.js']){
  try{await loadScript(u);if(window.THREE&&window.THREE.WebGLRenderer)return window.THREE}catch(e){}}return null}

function pose(){const S=A.sim;if(!S||!S.n)return;const i=findSeg(S,A.t),d=S.dur[i],f=d>0?clamp((A.t-(S.cum[i]-d))/d,0,1):1;
 const x=S.x0[i]+(S.x1[i]-S.x0[i])*f,y=S.y0[i]+(S.y1[i]-S.y0[i])*f,z=S.z0[i]+(S.z1[i]-S.z0[i])*f;A.cur={i,f,x,y,z};A.view.setPose(S,i,f,x,y,z)}
function hud(real){const S=A.sim,c=A.cur,lv=A.live&&A.live.d;
 const pr=S&&S.total?A.t/S.total:0;document.getElementById('h-prog').style.width=(pr*100).toFixed(1)+'%';
 const st=lv&&lv.state==='printing'?'live':lv&&lv.state==='paused'?'paused':A.done?'done':A.playing?'printing':'idle';const chip=$('#h-state');chip.className='chip '+st;set('h-state',st==='live'?'live '+Math.round(lv.progress)+'%':st);
 if(S&&c){set('h-layer',(S.layer[c.i]||0)+' / '+S.layers);set('h-time',tfmt(A.t));set('h-eta',tfmt(S.total-A.t));set('h-fan',S.fan[c.i]+'%');set('h-spd',S.type[c.i]===2?'heating':Math.round(S.spd[c.i])+' mm/s');
  const lp=lv&&A.live.hasPos&&lv.pos;set('h-pos',lp?'X'+lp[0].toFixed(1)+' Y'+lp[1].toFixed(1)+' Z'+lp[2].toFixed(2):'X'+c.x.toFixed(1)+' Y'+c.y.toFixed(1)+' Z'+c.z.toFixed(2));
  set('h-sync',lv&&A.live.hasPos?(A.live.sync<.6?'✓ in step':'⚠ differs '+A.live.sync.toFixed(1)+' mm'):A.live?'waiting…':'-');const mm=S.used[c.i];set('h-fil',(mm/1000).toFixed(2)+' m · '+(mm*.002983).toFixed(1)+' g');
  document.getElementById('seek').value=Math.round(pr*1000)}
 if(lv&&lv.state!=='offline'){set('h-hot',lv.nozzle+'° / '+lv.nozzleTarget+'°');set('h-bed',lv.bed+'° / '+lv.bedTarget+'°')}
 else if(S&&c){set('h-hot',Math.round(A.hs)+'° / '+S.hot[c.i]+'°');set('h-bed',Math.round(A.bs)+'° / '+S.bed[c.i]+'°')}
 set('h-fps',A.fps?A.fps+' fps':'')}
function heat(){const S=A.sim;if(!S||!A.cur)return;const dt=A.t-A.lastT;A.lastT=A.t;const i=A.cur.i,th=S.hot[i],tb=S.bed[i];
 if(dt<0||dt>5){A.hs=th||25;A.bs=tb||25;return}
 A.hs+=clamp(th-A.hs,-5*dt,5*dt)||0;A.bs+=clamp(tb-A.bs,-.8*dt,.8*dt)||0;if(!th&&A.hs<26)A.hs=Math.max(25,A.hs)}
let last=performance.now();
function frame(now){requestAnimationFrame(frame);const dt=Math.min(.1,(now-last)/1000);last=now;const S=A.sim;
 const lv=A.live&&A.live.d;
 if(S&&lv&&(A.live.file===lv.file||A.live.failed)&&(lv.state==='printing'||lv.state==='paused'||lv.state==='done')){
  let tN;if(lv.state==='done')tN=S.total;else if(A.live.hasPos)tN=A.live.tT+(now-A.live.stamp)/1000*(lv.state==='printing'?(lv.speedFactor||1):0);else tN=S.total*clamp((lv.progress||0)/100,0,1);
  tN=Math.min(tN,S.total);const rate=lv.state==='printing'&&A.live.hasPos?(lv.speedFactor||1):0;
  if(Math.abs(tN-A.t)>Math.max(5,(lv.speedFactor||1)*1.5))A.t=tN;else{A.t+=dt*rate;A.t+=(tN-A.t)*Math.min(1,dt*4)}
  A.playing=false;A.done=lv.state==='done';set('b-play','▶');pose();heat()}
 else if(S&&A.playing){A.t=Math.min(S.total,A.t+dt*A.speed);if(A.t>=S.total){A.playing=false;A.done=true;set('b-play','▶');msg('Print complete ✓ '+A.name+' · '+S.layers+' layers · '+tfmt(S.total),7000)}pose();heat()}
 A.fc++;if(now-A.fT>600){A.fps=Math.round(A.fc*1000/(now-A.fT));A.fc=0;A.fT=now}
 if(now-A.hudT>100){A.hudT=now;hud()}
 if(A.view.render(dt))A.rn=(A.rn||0)+1;
 if(now-(A.gT||0)>1000){const fps=A.rn||0;A.rn=0;A.gT=now;const active=A.playing||(A.live&&A.live.d&&A.live.d.state==='printing');
  A.slow=active&&fps>0&&fps<20&&A.view.q==='high'?(A.slow||0)+1:0;if(A.slow>=4){A.slow=0;A.view.setQuality('fast');$('#qual').value='fast';msg('Switched to Fast graphics so playback stays smooth. You can change this under Graphics.',6000);if(A.sim)pose()}}}

async function useGcode(text,name){msg('Reading G-code…');const S=await parseGcode(text,p=>msg('Reading G-code… '+Math.round(p*100)+'%'));
 if(!S.n||!S.nExt){msg('That file has no printing moves, so there is nothing to simulate.',6000);return false}
 A.sim=S;A.gtext=text;A.gname=name;A.t=0;A.lastT=0;A.done=false;A.name=name;A.playing=false;A.hs=A.bs=25;set('b-play','▶');A.view.setSim(S);pose();
 $('#src-note').textContent=name+' · '+S.layers+' layers · '+tfmt(S.total)+(A.view.fits?'':' · bigger than this bed, so it was centred');
 if(A.view.fits)msg(A.fb||'');else msg('This print is larger than the selected bed. Try a bigger virtual printer.',6000);
 set('h-name',A.prof.name);return true}
async function loadSource(kind){
 try{if(kind==='demo'){await useGcode(demoGcode(),'Demo vase');return}
  if(kind==='file'){$('#file').click();return}
  const r=await fetch('/api/files/1');if(!r.ok){msg('No G-code from the Studio yet. Open a model there and press Export G-code. Showing the demo print.',7000);$('#source').value='demo';await useGcode(demoGcode(),'Demo vase');return}
  const nm=decodeURIComponent(r.headers.get('X-Name')||'studio.gcode');await useGcode(await r.text(),nm)}
 catch(e){msg('Could not load that G-code: '+(e&&e.message||e),7000)}}


/* ---------- send the G-code that is loaded here to a printer ---------- */
async function sendToPrinter(){
 if(!A.gtext)return msg('Load a G-code first (left panel), then send it.',4500);
 let list=null,why='';try{const r=await fetch('/api/printers');if(r.status===401)why='Sign in first (open the Dashboard).';else if(r.ok)list=await r.json();else why='The server said '+r.status+'.'}catch(e){why='Sending needs the local server: run python backend/server.py.'}
 if(!list)return msg(why,6000);
 const esc=x=>String(x).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
 let last='';try{last=localStorage.getItem('pr_send_to')||''}catch(e){}
 const vps=list.filter(p=>p.virtual),real=list.filter(p=>!p.virtual),sel=(list.find(p=>p.id===last))||vps[0]||null;
 const row=(id,l,sub,c)=>'<label class="r"><input type="radio" name="sx" value="'+esc(id)+'"'+(c?' checked':'')+'><span><b>'+esc(l)+'</b><br><small>'+esc(sub)+'</small></span></label>';
 const o=document.createElement('div');o.className='sx-modal';o.setAttribute('role','dialog');o.setAttribute('aria-modal','true');
 o.innerHTML='<div class="sx-box"><h3>Send to printer 🖨️</h3><small>'+esc(A.gname)+' · '+A.sim.layers+' layers</small>'
  +vps.map(p=>row(p.id,'Virtual · '+p.name,'bed '+(p.bed?p.bed.join(' × ')+' mm':'?'),sel&&p.id===sel.id)).join('')
  +real.map(p=>row(p.id,p.name,p.type==='moonraker'?'Klipper / Moonraker printer':'OctoPrint printer',sel&&p.id===sel.id)).join('')
  +row('new','＋ New virtual printer','Ender-3 style 220',!sel)
  +'<label style="display:flex;gap:8px;margin:10px 0 2px"><input type="checkbox" class="sx-start"> Start printing now</label><div class="sx-err"></div><div class="sx-btns"><button type="button" class="no">Cancel</button><button type="button" class="go">Send</button></div></div>';
 document.body.appendChild(o);
 const close=()=>{o.remove();document.removeEventListener('keydown',k)},k=e=>{if(e.key==='Escape')close()};document.addEventListener('keydown',k);
 o.addEventListener('mousedown',e=>{if(e.target===o)close()});o.querySelector('.no').onclick=close;
 const err=o.querySelector('.sx-err'),go=o.querySelector('.go');
 go.onclick=async()=>{go.disabled=true;err.textContent='';
  try{const id=o.querySelector('input[name=sx]:checked').value,start=o.querySelector('.sx-start').checked;let p;
   if(id==='new'){const r=await fetch('/api/virtual-printers',{method:'POST',body:JSON.stringify({profile:'ender220',speed:10})}),j=await r.json();if(!r.ok)throw new Error(j.error||'Could not create a virtual printer');p=j}else p=list.find(x=>x.id===id);
   if(!p)throw new Error('That printer is no longer available');
   const dx=p.bed?p.bed[0]/2-128:0,dy=p.bed?p.bed[1]/2-128:0;   // the slicer centres the print on a 256 mm bed; move it to this printer's bed centre
   const lines=(!dx&&!dy)?A.gtext:A.gtext.split('\n').map(l=>/^G[01] /.test(l)?l.replace(/X(-?[\d.]+)/,(m,v)=>'X'+(+v+dx).toFixed(2)).replace(/Y(-?[\d.]+)/,(m,v)=>'Y'+(+v+dy).toFixed(2)):l).join('\n');
   const name=(String(A.gname).replace(/\.[^.]+$/,'').replace(/[^\w .-]+/g,'_').trim()||'simulator')+'.gcode';
   const r=await fetch('/api/printers/'+p.id+'/print?name='+encodeURIComponent(name)+'&start=0',{method:'POST',body:new Blob([lines])}),j=await r.json();
   if(!r.ok)throw new Error(j.error||('Upload failed ('+r.status+')'));
   try{localStorage.setItem('pr_send_to',p.id)}catch(e){}
   let started=false;
   if(start){if(!p.virtual&&!confirm('Uploaded '+name+' to '+p.name+'.\n\nStart printing NOW?\n\nOnly press OK if the bed is clear, filament is loaded and you have checked the toolpath.'))started=false;
    else{const r2=await fetch('/api/printers/'+p.id+'/start?name='+encodeURIComponent(name),{method:'POST'}),j2=await r2.json();if(!r2.ok)throw new Error('Uploaded, but not started: '+(j2.error||r2.status));started=true}}
   close();msg((started?'Print started on ':'Uploaded to ')+p.name+(started?' 🚀':' ✨'),4500)}
  catch(e){err.textContent=e.message||'Could not send';go.disabled=false}}}
function togglePlay(){const S=A.sim;if(!S)return;if(A.t>=S.total-1e-6){A.t=0;A.done=false;A.lastT=0}A.playing=!A.playing;set('b-play',A.playing?'⏸':'▶')}
async function pollLive(){const l=A.live;if(!l)return;try{const r=await fetch('/api/printers/'+l.id+'/status');if(r.ok)l.d=await r.json()}catch(e){l.d={state:'offline'}}
 if(A.live!==l)return;const d=l.d||{};l.stamp=performance.now();
 if(d.state==='offline'||(d.state==='error'&&!d.virtual)){if(!l.warned){msg('Printer '+l.name+' is '+d.state+'. Showing the simulation instead.',3500);l.warned=true}}else l.warned=false;
 if(d.virtual&&d.profile&&A.prof.id!==d.profile){const k=PROFILES.findIndex(q=>q.id===d.profile);if(k>=0)A.choose(k,false)}
 if((d.state==='printing'||d.state==='paused'||d.state==='done')&&d.file&&l.file!==d.file&&!l.loading&&!l.failed){l.loading=true;
  try{const r=await fetch('/api/printers/'+l.id+'/file');if(r.ok){const nm=decodeURIComponent(r.headers.get('X-Name')||d.file);if(await useGcode(await r.text(),nm))l.file=d.file}else l.failed=true}catch(e){l.failed=true}l.loading=false}
 l.hasPos=false;
 if(A.live===l&&A.sim&&l.file===d.file&&d.filePos!=null&&(d.state==='printing'||d.state==='paused')){const S=A.sim,i=findOff(S,d.filePos),sx=S.x0[i],sy=S.y0[i],sz=S.z0[i],dx=S.x1[i]-sx,dy=S.y1[i]-sy,dz=S.z1[i]-sz,L2=dx*dx+dy*dy+dz*dz;let f=0;
  if(d.pos){if(L2>1e-9)f=clamp(((d.pos[0]-sx)*dx+(d.pos[1]-sy)*dy+(d.pos[2]-sz)*dz)/L2,0,1);const px=sx+dx*f,py=sy+dy*f,pz=sz+dz*f;l.sync=Math.hypot(d.pos[0]-px,d.pos[1]-py,d.pos[2]-pz)}else l.sync=0;
  l.tT=S.cum[i]-S.dur[i]+f*S.dur[i];l.hasPos=true}
 {const fr=$('#fx-row');if(fr&&!fr.hidden){$('#v-fix').hidden=!d.fault;$('#v-recover').hidden=!(d.recovery&&d.recovery.ready);const f=d.fault;$('#fx-note').textContent=f==='power'?'⚡ Power loss: no power.'+(d.recovery?' Layer '+d.recovery.layer+' of '+d.recovery.layers+' is saved. Press Fix problem, then Recover print.':' Press Fix problem.'):f?'Problem: '+f+'. Press Fix problem.':d.recovery&&d.recovery.ready?'Power is back. Press Recover print to continue from layer '+d.recovery.layer+'.':''}}
 $('#src-note').textContent='LIVE: '+l.name+(d.virtual?' (virtual, '+d.speedFactor+'× speed)':'')+' · '+(d.state||'?')+(d.file?' · '+d.file:'')+(d.state==='printing'?' · '+d.progress+'%':'')+((d.state==='error'||d.state==='paused')&&d.message?' · '+d.message:'')+(d.fault==='power'?' · POWER LOSS':'');
 const pn=l.pname||l.name,am=d.fault==='power'?'Power loss on '+pn:(d.state==='error'||d.state==='paused')&&d.message?pn+': '+d.message:'';
 if(am&&am!==l.said){l.said=am;try{if(window.speechSynthesis&&window.SpeechSynthesisUtterance){speechSynthesis.cancel();speechSynthesis.speak(new SpeechSynthesisUtterance('Warning. '+am))}}catch(e){}}else if(!am)l.said='';
 l.timer=setTimeout(pollLive,d.virtual?700:2000)}
function stopLive(){if(A.live){clearTimeout(A.live.timer);A.live=null}}

async function refreshPrinters(){try{const r=await fetch('/api/printers');if(!r.ok)return;const L=await r.json(),sel=$('#mirror'),have=new Set([...sel.options].map(o=>o.value));A.plist=L;
 L.forEach(p=>{if(!have.has(p.id))sel.add(new Option((p.virtual?'Virtual · ':'')+p.name+' ('+p.type+')',p.id))});
 [...sel.options].forEach(o=>{if(o.value&&!L.some(p=>p.id===o.value)&&o.value!==sel.value)o.remove()})}catch(e){}}
async function init(){
 msg('Starting the simulator…');const cv=$('#view');let T=await loadThree(),view=null;
 if(T){try{view=new View3D(cv,T)}catch(e){msg('3D graphics are not available here ('+(e&&e.message||e)+'). Showing a 2D view.',8000);view=null}}
 else msg('Could not load Three.js (offline?). Showing a 2D view. For 3D offline, put three.min.js (r128) in the vendor folder.',9000);
 A.fb=view?'':'3D view unavailable here (Three.js did not load). Showing a 2D top view. For 3D offline, put three.min.js (r128) in the vendor folder.';if(!view)view=new View2D(cv);A.view=view;
 const ps=$('#profile');PROFILES.forEach((p,i)=>ps.add(new Option(p.name,i)));
 try{const sv=PROFILES.findIndex(q=>q.id===localStorage.getItem('pr_sim_prof'));if(sv>0)A.prof=PROFILES[sv]}catch(e){}
 ps.value=String(PROFILES.indexOf(A.prof));
 A.choose=(i,save)=>{A.prof=PROFILES[i];ps.value=String(i);view.setProfile(A.prof);set('h-name',A.prof.name);set('model-note',A.prof.desc||'');
  if(save){try{localStorage.setItem('pr_sim_prof',A.prof.id)}catch(e){}}
  if(A.sim){pose();const f=view.fits;$('#src-note').textContent=A.name+' · '+A.sim.layers+' layers · '+tfmt(A.sim.total)+(f?'':' · bigger than this bed, so it was centred')}};
 ps.onchange=()=>{const k=+ps.value,d=A.live&&A.live.d;
  if(d&&d.virtual&&PROFILES[k].id!==A.prof.id){ps.value=String(PROFILES.indexOf(A.prof));msg('A connected virtual printer is always shown as its own model. Choose "Simulation only" under Connect to a real printer to look at other models.',6000);return}
  A.choose(k,true)};
 view.setProfile(A.prof);set('h-name',A.prof.name);set('model-note',A.prof.desc||'');
 await refreshPrinters();$('#mirror').addEventListener('focus',refreshPrinters);$('#mirror').addEventListener('mousedown',refreshPrinters);
 $('#mirror').onchange=e=>{stopLive();const id=e.target.value,pr=(A.plist||[]).find(q=>q.id===id);$('#vs-row').hidden=!(pr&&pr.virtual);$('#fx-row').hidden=!(pr&&pr.virtual);if(!(pr&&pr.virtual)){$('#fx-note').textContent='';$('#v-fix').hidden=$('#v-recover').hidden=true;}
  if(!id){$('#src-note').textContent=A.name;return}const o=e.target.selectedOptions[0],vs=$('#vspeed');
  if(pr&&pr.virtual){if(![...vs.options].some(q=>+q.value===+pr.speed))vs.add(new Option(pr.speed+'×',pr.speed));vs.value=String(pr.speed)}
  A.live={id,name:o.textContent,pname:pr?pr.name:o.textContent,d:null};pollLive()};
 {const call=async(path,body,fail)=>{if(!A.live){return}try{const r=await fetch('/api/printers/'+A.live.id+path,{method:'POST',body:JSON.stringify(body||{})}),j=await r.json().catch(()=>({}));if(!r.ok)msg(j.error||fail,5000)}catch(x){msg(fail,5000)}};
  $('#vfault').onchange=async e=>{const k=e.target.value;e.target.value='';if(!k)return;await call('/fault',{type:k},'Could not inject the fault.')};
  $('#v-fix').onclick=()=>call('/fault',{type:'clear'},'Could not fix the fault.');
  $('#v-recover').onclick=()=>call('/recover',{},'Could not recover the print.')}
 $('#vspeed').onchange=async e=>{if(!A.live)return;const r=await fetch('/api/printers/'+A.live.id+'/speed',{method:'POST',body:JSON.stringify({speed:+e.target.value})});if(!r.ok)msg('Could not change the virtual printer speed.',3500)};
 $('#source').onchange=e=>loadSource(e.target.value);
 $('#file').onchange=async e=>{const f=e.target.files[0];if(!f)return;if(f.size>600e6){msg('That file is too large (limit 600 MB).',5000);return}await useGcode(await f.text(),f.name);e.target.value=''};
 $('#b-setup').onclick=()=>$('.side').classList.toggle('open');
 $('#b-play').onclick=togglePlay;$('#b-send').onclick=sendToPrinter;
 $('#b-restart').onclick=()=>{if(!A.sim)return;A.t=0;A.lastT=0;A.done=false;A.playing=true;set('b-play','⏸')};
 $('#speed').onchange=e=>A.speed=+e.target.value;
 $('#seek').oninput=e=>{if(!A.sim)return;A.t=A.sim.total*e.target.value/1000;A.done=false;A.lastT=A.t;pose();heat();hud()};
 $('#cam').onchange=e=>{const v=e.target.value;if(v==='nozzle'){$('#t-follow').checked=true;view.follow=true}view.preset(v,true)};
 const qs=$('#qual');try{qs.value=localStorage.getItem('pr_sim_q')==='fast'?'fast':'high'}catch(e){}qs.onchange=()=>{view.setQuality(qs.value);if(A.sim)pose()};
 $('#t-follow').onchange=e=>{view.follow=e.target.checked;view.dirty=true};
 $('#t-travel').onchange=e=>view.setTravel(e.target.checked);
 $('#t-rot').onchange=e=>{view.rot=e.target.checked;view.dirty=true};
 addEventListener('keydown',e=>{if(/^(INPUT|SELECT|TEXTAREA)$/.test((e.target.tagName||'')))return;if(e.code==='Space'){e.preventDefault();togglePlay()}else if(e.key==='r'||e.key==='R')$('#b-restart').click();else if(e.key==='m'||e.key==='M'){if(!e.ctrlKey&&!e.metaKey&&!e.altKey){ps.selectedIndex=(PROFILES.indexOf(A.prof)+1)%PROFILES.length;ps.onchange()}}else if(/^[1-7]$/.test(e.key)){const sel=$('#cam'),k=+e.key-1;if(sel.options[k]){sel.selectedIndex=k;sel.onchange({target:sel})}}});
 if('ResizeObserver' in window)new ResizeObserver(()=>view.resize()).observe(cv.parentElement);else addEventListener('resize',()=>view.resize());
 const hm=/model=([\w-]+)/.exec(location.hash),hk=hm?PROFILES.findIndex(q=>q.id===hm[1]):-1;if(hk>=0)A.choose(hk,false);   // arrived from the Dashboard's "Preview model"
 const hp=/printer=(\d+)/.exec(location.hash),sel=$('#mirror');
 if(hp&&[...sel.options].some(o=>o.value===hp[1])){msg('Connecting to your virtual printer…');sel.value=hp[1];sel.onchange({target:sel})}   // arrived from the Studio's "Send to printer"
 else{await loadSource('studio');if(A.sim){A.playing=true;set('b-play','⏸')}}
 requestAnimationFrame(t=>{last=t;A.fT=t;frame(t)})}
window.PRSim={parseGcode,findSeg,demoGcode,state:A,PROFILES};
init().catch(e=>msg('The simulator could not start: '+(e&&e.message||e)));
})();
