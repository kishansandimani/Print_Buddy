/* Animated room around the 3D printer (Printer Simulator). Pure Three.js r128 shapes and canvas textures, no files.
   Moving parts: sky + sun/moon over a 90 s day, drifting clouds, light shaft, real-time wall clock, swaying lamp,
   turning ceiling fan, swaying plant, floating dust. Every part is optional: if anything fails the plain scene stays. */
(function(){
const TAU=Math.PI*2,clamp=(v,a,b)=>Math.min(b,Math.max(a,v)),sm=(a,b,v)=>{v=clamp((v-a)/(b-a),0,1);return v*v*(3-2*v)};
function canvasTex(T,w,h,draw){const c=document.createElement('canvas');c.width=w;c.height=h;draw(c.getContext('2d'),w,h);return new T.CanvasTexture(c)}
function rng(seed){let s=seed>>>0;return()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296}}

function build(T,world,floor,fy,opt){
 opt=opt||{};const S=1700,H=1500,CEIL=fy+H,tex=[],G=new T.Group();let animated=opt.animated!==false;
 const reg=t=>{tex.push(t);return t};
 const mk=(geo,mat,x,y,z)=>{const m=new T.Mesh(geo,mat);m.position.set(x||0,y||0,z||0);return m};
 const basic=(c,extra)=>new T.MeshBasicMaterial(Object.assign({color:c},extra||{}));
 const std=(c,extra)=>new T.MeshStandardMaterial(Object.assign({color:c,roughness:.85,metalness:.05},extra||{}));

 /* ---- walls, ceiling, floor ---- */
 const wallTex=reg(canvasTex(T,256,256,(g,w,h)=>{
  for(let x=0;x<w;x+=32){g.fillStyle=(x/32)%2?'#cbbcf0':'#e4daf9';g.fillRect(x,0,32,h)}
  g.fillStyle='rgba(124,58,237,.14)';for(let y=24;y<h-20;y+=48)for(let x=16;x<w;x+=64){g.beginPath();g.arc(x+((y/48)%2?32:0),y,4,0,TAU);g.fill()}
  g.fillStyle='#a58fe0';g.fillRect(0,h-12,w,12)}));
 wallTex.wrapS=wallTex.wrapT=T.RepeatWrapping;wallTex.repeat.set(7,1);
 const wallMat=std(0xffffff,{map:wallTex,side:T.BackSide,emissive:0xffffff,emissiveMap:wallTex,emissiveIntensity:.3});
 const ceilMat=std(0xf4efe6,{side:T.BackSide,emissive:0xf4efe6,emissiveIntensity:.25}),underMat=std(0x2a1f3d,{side:T.BackSide});
 G.add(mk(new T.BoxGeometry(2*S,H,2*S),[wallMat,wallMat,ceilMat,underMat,wallMat,wallMat],0,fy-.5+H/2,0));
 if(floor&&floor.material){
  const wood=reg(canvasTex(T,256,256,(g,w,h)=>{const r=rng(7);for(let y=0;y<h;y+=32){const row=y/32;let x=(row%2)*70-70;while(x<w){const L=110+r()*90,sh=Math.floor(150+r()*40);g.fillStyle='rgb('+sh+','+Math.floor(sh*.72)+','+Math.floor(sh*.48)+')';g.fillRect(x,y,L,31);g.fillStyle='rgba(60,30,10,.35)';g.fillRect(x,y+31,L,1);g.fillRect(x+L-1,y,1,32);x+=L}}}));
  wood.wrapS=wood.wrapT=T.RepeatWrapping;wood.repeat.set(10,10);
  floor.material.map=wood;floor.material.color.set(0xffffff);floor.material.roughness=.65;floor.material.metalness=0;floor.material.needsUpdate=true;floor.scale.set(1.3,1.3,1)}
 /* rug under the workbench */
 const rugTex=reg(canvasTex(T,256,256,(g,w,h)=>{const cx=w/2;[['#5b3fa8',128],['#8b6ad8',108],['#f3c4e4',90],['#8b6ad8',72],['#5b3fa8',50],['#f3c4e4',30],['#7c3aed',14]].forEach(([c,r])=>{g.fillStyle=c;g.beginPath();g.arc(cx,cx,r,0,TAU);g.fill()})}));
 const rug=mk(new T.CircleGeometry(720,64),std(0xffffff,{map:rugTex,roughness:1}),0,fy-.2,0);rug.rotation.x=-Math.PI/2;G.add(rug);

 /* ---- windows with a shared sky ---- */
 const sky=basic(0x7ec8ff),sunMat=basic(0xfff1a8,{transparent:true}),cloudTex=reg(canvasTex(T,128,64,(g,w,h)=>{
  const gr=g.createRadialGradient(64,32,2,64,32,60);gr.addColorStop(0,'rgba(255,255,255,.95)');gr.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=gr;g.fillRect(0,0,w,h);
  g.fillStyle=gr;g.save();g.translate(-24,8);g.fillRect(0,0,w,h);g.restore();g.save();g.translate(26,10);g.fillRect(0,0,w,h);g.restore()}));
 const frameMat=std(0xf7f2ea,{roughness:.6}),clouds=[];let sun=null;
 function windowAt(w,h,withSky){
  const g=new T.Group();
  g.add(mk(new T.PlaneGeometry(w,h),sky,0,0,0));
  if(withSky){
   sun=mk(new T.CircleGeometry(40,32),sunMat,0,0,1);g.add(sun);
   for(let i=0;i<3;i++){const c=mk(new T.PlaneGeometry(240,120),basic(0xffffff,{map:cloudTex,transparent:true,depthWrite:false}),0,(i-1)*85,2);c.userData.off=i/3;c.userData.spd=.018+.006*i;clouds.push(c);g.add(c)}}
  const t=16;
  g.add(mk(new T.BoxGeometry(w+2*t,t,t),frameMat,0,h/2+t/2,4));g.add(mk(new T.BoxGeometry(w+2*t,t,t),frameMat,0,-h/2-t/2,4));
  g.add(mk(new T.BoxGeometry(t,h,t),frameMat,-w/2-t/2,0,4));g.add(mk(new T.BoxGeometry(t,h,t),frameMat,w/2+t/2,0,4));
  g.add(mk(new T.BoxGeometry(8,h,8),frameMat,0,0,4));g.add(mk(new T.BoxGeometry(w,8,8),frameMat,0,0,4));
  g.add(mk(new T.BoxGeometry(w+80,14,50),frameMat,0,-h/2-t-7,22));
  return g}
 const wy=fy+860,w1=windowAt(780,500,true);w1.position.set(0,wy,-S+2);G.add(w1);
 const w2=windowAt(560,420,false);w2.position.set(S-2,wy,-250);w2.rotation.y=-Math.PI/2;G.add(w2);
 const shaftMat=basic(0xfff1c0,{transparent:true,opacity:.07,depthWrite:false,side:T.DoubleSide,blending:T.AdditiveBlending});
 const shaft=mk(new T.PlaneGeometry(700,1000),shaftMat,0,fy+480,-S+520);shaft.rotation.x=-.55;G.add(shaft);

 /* ---- wall clock (-x wall), shows the real time ---- */
 const faceTex=reg(canvasTex(T,256,256,(g,w,h)=>{g.fillStyle='#fffaf0';g.beginPath();g.arc(128,128,124,0,TAU);g.fill();g.strokeStyle='#7c3aed';g.lineWidth=8;g.stroke();
  g.fillStyle='#2a1659';g.font='bold 26px sans-serif';g.textAlign='center';g.textBaseline='middle';for(let i=1;i<=12;i++){const a=i/12*TAU;g.fillText(String(i),128+Math.sin(a)*98,128-Math.cos(a)*98)}}));
 const clock=new T.Group();clock.add(mk(new T.CircleGeometry(110,48),basic(0xffffff,{map:faceTex}),0,0,2));
 const hand=(len,wd,col,z)=>{const gg=new T.BoxGeometry(wd,len,2);gg.translate(0,len/2-len*.12,0);const m=mk(gg,basic(col),0,0,z);clock.add(m);return m};
 const hH=hand(62,7,0x2a1659,4),hM=hand(88,5,0x2a1659,6),hS=hand(96,2,0xec4899,8);clock.add(mk(new T.CircleGeometry(6,16),basic(0xec4899),0,0,10));
 clock.position.set(-S+3,fy+1050,300);clock.rotation.y=Math.PI/2;G.add(clock);

 /* ---- poster (+z wall) ---- */
 const posterTex=reg(canvasTex(T,256,340,(g,w,h)=>{const gr=g.createLinearGradient(0,0,w,h);gr.addColorStop(0,'#7c3aed');gr.addColorStop(1,'#ec4899');g.fillStyle=gr;g.fillRect(0,0,w,h);
  g.fillStyle='#fff';g.fillRect(70,70,116,10);g.fillRect(84,80,88,70);g.fillRect(70,150,116,12);g.fillStyle='#2a1659';g.fillRect(100,100,56,36);
  g.fillStyle='#fff';g.font='bold 30px sans-serif';g.textAlign='center';g.fillText('PRINT',w/2,220);g.fillText('READY',w/2,256);g.font='16px sans-serif';g.fillText('3D printing workspace',w/2,296)}));
 const poster=new T.Group();poster.add(mk(new T.PlaneGeometry(300,400),basic(0xffffff,{map:posterTex}),0,0,2));poster.add(mk(new T.BoxGeometry(316,416,10),frameMat,0,0,-3));
 poster.position.set(-300,fy+850,S-3);poster.rotation.y=Math.PI;G.add(poster);

 /* ---- ceiling lamp (sways) and ceiling fan (turns) ---- */
 const lamp=new T.Group();lamp.add(mk(new T.CylinderGeometry(3,3,260,8),std(0x222222),0,-130,0));
 lamp.add(mk(new T.CylinderGeometry(30,90,80,28,1,true),std(0xec4899,{side:T.DoubleSide}),0,-300,0));lamp.add(mk(new T.SphereGeometry(28,16,12),basic(0xfff0c0),0,-300,0));
 lamp.position.set(-600,CEIL,500);G.add(lamp);
 const fan=new T.Group();fan.add(mk(new T.CylinderGeometry(4,4,90,8),std(0x555555),0,-45,0));fan.add(mk(new T.CylinderGeometry(40,40,30,20),std(0x333333),0,-100,0));
 const blades=new T.Group();blades.position.y=-100;for(let i=0;i<4;i++){const b=mk(new T.BoxGeometry(300,4,60),std(i%2?0xd9cdf5:0xc7b5f0),150,0,0);const p=new T.Group();p.rotation.y=i*Math.PI/2;p.add(b);blades.add(p)}
 fan.add(blades);fan.position.set(650,CEIL,-500);G.add(fan);

 /* ---- plant in a pot ---- */
 const plant=new T.Group();plant.add(mk(new T.CylinderGeometry(55,40,100,20),std(0xc2603c),0,50,0));plant.add(mk(new T.CylinderGeometry(50,50,6,20),std(0x4b2e1a),0,96,0));
 const leaves=[];const lr=rng(11);for(let i=0;i<9;i++){const L=new T.Group();L.rotation.y=i/9*TAU;const leaf=mk(new T.SphereGeometry(1,10,8),std(0x3fae6a+Math.floor(lr()*0x101010)),0,0,0);leaf.scale.set(26,110,9);leaf.position.set(0,190,38);L.add(leaf);L.userData.lean=.28+lr()*.25;L.rotation.x=L.userData.lean;leaves.push(L);plant.add(L)}
 plant.position.set(S-220,fy,-1000);G.add(plant);

 /* ---- dust in the light ---- */
 const N=110,pos=new Float32Array(N*3),vy=new Float32Array(N),dr=rng(5);
 for(let i=0;i<N;i++){pos[i*3]=(dr()-.5)*1700;pos[i*3+1]=fy+60+dr()*850;pos[i*3+2]=(dr()-.5)*1700;vy[i]=3+dr()*7}
 const dg=new T.BufferGeometry(),pa=new T.BufferAttribute(pos,3);dg.setAttribute('position',pa);
 const dust=new T.Points(dg,new T.PointsMaterial({color:0xfff2cc,size:5,transparent:true,opacity:.55,depthWrite:false}));dust.frustumCulled=false;G.add(dust);

 world.add(G);
 G.traverse(o=>{o.castShadow=false;o.receiveShadow=false});

 /* ---- animation ---- */
 const night=new T.Color(0x171a44),day=new T.Color(0x7ec8ff),warm=new T.Color(0xff9a6a),tmp=new T.Color();
 let t=0,acc=0;
 function step(dt){
  t+=dt;const k=(t/90)%1,d=Math.sin(k*TAU),df=sm(-.25,.25,d);
  tmp.copy(night).lerp(day,df);const hor=1-sm(.0,.45,Math.abs(d));tmp.lerp(warm,hor*.55);sky.color.copy(tmp);
  const u=(k*2)%1;if(sun){sun.position.set(-300+600*u,-150+320*Math.sin(u*Math.PI),1);sunMat.color.set(k<.5?0xfff1a8:0xdfe8ff);sunMat.opacity=.35+.65*Math.sin(u*Math.PI)}
  wallMat.emissiveIntensity=.14+.22*clamp(d*.5+.5,0,1);shaftMat.opacity=.08*clamp(d,0,1);
  clouds.forEach(c=>{const x=((t*c.userData.spd+c.userData.off)%1);c.position.x=-260+520*x;c.material.opacity=.92*Math.sin(Math.PI*x)*(.35+.65*df)});
  const n=new Date(),s=n.getSeconds(),m=n.getMinutes()+s/60,h=(n.getHours()%12)+m/60;hS.rotation.z=-s/60*TAU;hM.rotation.z=-m/60*TAU;hH.rotation.z=-h/12*TAU;
  blades.rotation.y+=dt*3.2;lamp.rotation.z=Math.sin(t*.8)*.035;lamp.rotation.x=Math.cos(t*.6)*.02;
  leaves.forEach((L,i)=>{L.rotation.x=L.userData.lean+Math.sin(t*1.2+i)*.04});
  for(let i=0;i<N;i++){const j=i*3;pos[j+1]+=vy[i]*dt;pos[j]+=Math.sin(t*.35+i)*9*dt;pos[j+2]+=Math.cos(t*.3+i*1.7)*9*dt;if(pos[j+1]>fy+950)pos[j+1]=fy+60}
  pa.needsUpdate=true}
 step(0);
 return{group:G,
  /* returns true when something moved (the caller then redraws); about 30 frames a second */
  tick(dt){if(!animated)return false;acc+=dt;if(acc<1/30)return false;const q=acc;acc=0;step(q);return true},
  setAnimated(b){animated=!!b},
  dispose(){tex.forEach(x=>{try{x.dispose()}catch(e){}})}}}
window.PRRoom={build};
})();
