/* Photos from several sides -> 3D solid. Plain JavaScript, no libraries, runs in the browser.
   Method: "shape from silhouette" (visual hull). The object is cut out of each photo, and a block of tiny cubes (voxels) is carved:
   a cube stays only if it falls inside the outline in EVERY photo. The surface of what is left becomes a watertight STL.
   Honest limits: it assumes the photos are straight-on (orthographic-like), so hollows, deep dents and anything not visible in an outline cannot be
   recovered, and strong perspective makes the shape slightly wrong. It is not a photogrammetry scan.
   Axes: X = left to right (as seen from the front), Y = depth (front to back), Z = up. */
(function(root){
'use strict';
var clamp=function(v,a,b){return v<a?a:v>b?b:v};
var KINDS=['front','back','left','right','top','bottom'];

/* ---------- 1. cut the object out of one photo ---------- */
function otsu(hist,total){var sum=0,i;for(i=0;i<hist.length;i++)sum+=i*hist[i];var sB=0,wB=0,best=0,thr=0;
  for(i=0;i<hist.length;i++){wB+=hist[i];if(!wB)continue;var wF=total-wB;if(!wF)break;sB+=i*hist[i];var mB=sB/wB,mF=(sum-sB)/wF,v=wB*wF*(mB-mF)*(mB-mF);if(v>best){best=v;thr=i}}
  return thr}
/* rgba: Uint8ClampedArray/Uint8Array (w*h*4). strict: 0.1..0.9 (0.5 = automatic). Returns {mask,w,h,bbox,frac,warn[]} */
function silhouette(rgba,w,h,strict){
  strict=strict==null?.5:clamp(strict,.05,.95);var n=w*h,fg=new Uint8Array(n),warn=[],i,x,y,thr=0,transparent=0;
  for(i=0;i<n;i++)if(rgba[i*4+3]<250)transparent++;
  if(transparent>n*.02){for(i=0;i<n;i++)fg[i]=rgba[i*4+3]>128?1:0}   // a cut-out PNG already says where the object is
  else{
    var bw=Math.max(1,Math.min(4,Math.floor(Math.min(w,h)/40))),R=[],G=[],B=[];
    for(y=0;y<h;y++)for(x=0;x<w;x++)if(x<bw||y<bw||x>=w-bw||y>=h-bw){var p=(y*w+x)*4;R.push(rgba[p]);G.push(rgba[p+1]);B.push(rgba[p+2])}
    var med=function(a){a.sort(function(p,q){return p-q});return a[a.length>>1]},br=med(R),bg=med(G),bb=med(B);
    var d=new Float32Array(n),hist=new Array(256).fill(0);
    for(i=0;i<n;i++){var dr=rgba[i*4]-br,dg=rgba[i*4+1]-bg,db=rgba[i*4+2]-bb,v=Math.sqrt(dr*dr+dg*dg+db*db)/441.7;d[i]=v;hist[Math.min(255,Math.round(v*255))]++}
    thr=otsu(hist,n)/255;thr=clamp(thr*(.4+1.2*strict),.03,.9);
    for(i=0;i<n;i++)fg[i]=d[i]>thr?1:0;
    var edge=0,cnt=0;for(y=0;y<h;y++)for(x=0;x<w;x++)if(x<bw||y<bw||x>=w-bw||y>=h-bw){cnt++;edge+=fg[y*w+x]}
    if(edge>cnt*.35)warn.push('the object touches the edge of the photo or the background is not plain')}
  // keep the biggest blob (drops dust and shadows that are not joined to the object)
  var lab=new Int32Array(n),best=0,bestN=0,cur=0,q=new Int32Array(n);
  for(i=0;i<n;i++){if(!fg[i]||lab[i])continue;cur++;var qh=0,qt=0,sz=0;q[qt++]=i;lab[i]=cur;
    while(qh<qt){var c=q[qh++];sz++;var cx=c%w,cy=(c/w)|0;
      for(var dy=-1;dy<=1;dy++)for(var dx=-1;dx<=1;dx++){if(!dx&&!dy)continue;var nx=cx+dx,ny=cy+dy;if(nx<0||ny<0||nx>=w||ny>=h)continue;var j=ny*w+nx;if(fg[j]&&!lab[j]){lab[j]=cur;q[qt++]=j}}}
    if(sz>bestN){bestN=sz;best=cur}}
  var mask=new Uint8Array(n);for(i=0;i<n;i++)mask[i]=lab[i]===best&&best?1:0;
  // fill holes: whatever background cannot be reached from the border is inside the object
  var out=new Uint8Array(n),qh2=0,qt2=0;
  var push=function(j){if(!mask[j]&&!out[j]){out[j]=1;q[qt2++]=j}};
  for(x=0;x<w;x++){push(x);push((h-1)*w+x)}for(y=0;y<h;y++){push(y*w);push(y*w+w-1)}
  while(qh2<qt2){var c2=q[qh2++],x2=c2%w,y2=(c2/w)|0;if(x2>0)push(c2-1);if(x2<w-1)push(c2+1);if(y2>0)push(c2-w);if(y2<h-1)push(c2+w)}
  var cnt2=0,x0=w,y0=h,x1=-1,y1=-1;
  for(y=0;y<h;y++)for(x=0;x<w;x++){var k=y*w+x;mask[k]=out[k]?0:1;if(mask[k]){cnt2++;if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y}}
  var frac=cnt2/n;
  if(!cnt2)warn.push('no object found: try a plainer background or move the Cut-out slider');
  else{if(frac<.01)warn.push('the object is very small in the photo');if(frac>.9)warn.push('the cut-out covers almost the whole photo: use a plain background')}
  return{mask:mask,w:w,h:h,bbox:cnt2?[x0,y0,x1,y1]:null,frac:frac,thr:thr,warn:warn}}
/* crop to the object so that the outline spans the whole mask: {m,w,h} */
function crop(sil){var b=sil.bbox;if(!b)return null;var cw=b[2]-b[0]+1,ch=b[3]-b[1]+1,m=new Uint8Array(cw*ch);
  for(var y=0;y<ch;y++)for(var x=0;x<cw;x++)m[y*cw+x]=sil.mask[(y+b[1])*sil.w+x+b[0]];return{m:m,w:cw,h:ch}}

/* ---------- 2. which side was each photo taken from? ---------- */
function guessKind(name){var s=String(name||'').toLowerCase();
  if(/front|fore|face/.test(s))return'front';if(/back|rear|behind/.test(s))return'back';if(/left/.test(s))return'left';if(/right/.test(s))return'right';
  if(/bottom|under|below|down/.test(s))return'bottom';if(/top|\bup\b|above|upper/.test(s))return'top';if(/side/.test(s))return'right';return null}
/* pick sensible defaults for a list of file names (each side only once where possible) */
function assignKinds(names){var used={},out=names.map(function(n){var k=guessKind(n);if(k&&!used[k]){used[k]=1;return k}return null}),order=['front','right','top','left','back','bottom'];
  return out.map(function(k){if(k)return k;for(var i=0;i<order.length;i++)if(!used[order[i]]){used[order[i]]=1;return order[i]}return'front'})}

/* ---------- 3. size ratios from the outlines ---------- */
/* every outline spans the whole object in its two directions, so its width:height ratio gives one equation (H = 1):
   front/back: W/H   left/right: D/H   top/bottom: W/D.  Solved in log space by least squares. */
function ratios(views){
  var eq=[];views.forEach(function(v){var r=Math.log(v.mask.w/v.mask.h);
    if(v.kind==='front'||v.kind==='back')eq.push([1,0,r]);else if(v.kind==='left'||v.kind==='right')eq.push([0,1,r]);else eq.push([1,-1,r])});
  var a=1e-6,b=0,c=1e-6,e=0,f=0;   // normal equations with a tiny pull toward W=D=H
  eq.forEach(function(q){a+=q[0]*q[0];b+=q[0]*q[1];c+=q[1]*q[1];e+=q[0]*q[2];f+=q[1]*q[2]});
  var det=a*c-b*b,lw=(e*c-b*f)/det,ld=(a*f-b*e)/det;return{W:Math.exp(lw),D:Math.exp(ld),H:1}}
function enough(views){var k={};views.forEach(function(v){k[v.kind]=1});
  var fb=k.front||k.back,lr=k.left||k.right,tb=k.top||k.bottom;return((fb?1:0)+(lr?1:0)+(tb?1:0))>=2}

/* ---------- 4. carve ---------- */
function uv(kind,x,y,z,fu,fv){var u,v;
  switch(kind){case'front':u=x;v=1-z;break;case'back':u=1-x;v=1-z;break;case'right':u=y;v=1-z;break;case'left':u=1-y;v=1-z;break;case'top':u=x;v=1-y;break;default:u=1-x;v=1-y}
  if(fu)u=1-u;if(fv)v=1-v;return[u,v]}
function carve(views,rel,N){
  var L=Math.max(rel.W,rel.D,rel.H),vs=L/N,nx=Math.max(4,Math.round(rel.W/vs)),ny=Math.max(4,Math.round(rel.D/vs)),nz=Math.max(4,Math.round(rel.H/vs)),vox=new Uint8Array(nx*ny*nz).fill(1),count=nx*ny*nz;
  views.forEach(function(v){var m=v.mask,fu=v.fu?1:0,fv=v.fv?1:0;
    for(var k=0;k<nz;k++){var z=(k+.5)/nz;for(var j=0;j<ny;j++){var y=(j+.5)/ny;for(var i=0;i<nx;i++){var id=(k*ny+j)*nx+i;if(!vox[id])continue;
      var p=uv(v.kind,(i+.5)/nx,y,z,fu,fv),px=Math.min(m.w-1,Math.floor(p[0]*m.w)),py=Math.min(m.h-1,Math.floor(p[1]*m.h));
      if(!m.m[py*m.w+px]){vox[id]=0;count--}}}}});
  return{vox:vox,nx:nx,ny:ny,nz:nz,count:count,rel:rel}}
/* try the mirror options of each extra photo and keep the one that agrees best with the others (largest shared volume) */
function orient(views,rel){
  var chosen=[views[0]].map(function(v){return Object.assign({},v,{fu:0,fv:0})});
  for(var i=1;i<views.length;i++){var v=views[i],sideKind=v.kind==='front'||v.kind==='back'||v.kind==='left'||v.kind==='right',
    vars=sideKind?[[0,0],[1,0]]:[[0,0],[1,0],[0,1],[1,1]],best=null,bv=-1;
    vars.forEach(function(f){var t=chosen.concat([Object.assign({},v,{fu:f[0],fv:f[1]})]),c=carve(t,rel,28).count;if(c>bv){bv=c;best=f}});
    chosen.push(Object.assign({},v,{fu:best[0],fv:best[1]}))}
  return chosen}

/* keep the largest connected lump and close "diagonal only" contacts, so the surface is a clean closed shell */
function tidy(g){var nx=g.nx,ny=g.ny,nz=g.nz,v=g.vox,S=function(i,j,k){return i>=0&&j>=0&&k>=0&&i<nx&&j<ny&&k<nz&&v[(k*ny+j)*nx+i]===1},changed=1,pass=0;
  while(changed&&pass++<12){changed=0;
    for(var k=0;k<nz;k++)for(var j=0;j<ny;j++)for(var i=0;i<nx;i++){
      // 2x2 squares in each plane where only one diagonal pair is filled: fill one of the empty cells
      var sq=[[[i,j,k],[i+1,j,k],[i,j+1,k],[i+1,j+1,k]],[[i,j,k],[i+1,j,k],[i,j,k+1],[i+1,j,k+1]],[[i,j,k],[i,j+1,k],[i,j,k+1],[i,j+1,k+1]]];
      for(var s=0;s<3;s++){var q=sq[s],a=S.apply(0,q[0]),b=S.apply(0,q[1]),c=S.apply(0,q[2]),d=S.apply(0,q[3]);
        if(a&&d&&!b&&!c){var t=q[1];if(t[0]<nx&&t[1]<ny&&t[2]<nz){v[(t[2]*ny+t[1])*nx+t[0]]=1;changed=1}}
        else if(b&&c&&!a&&!d){var u=q[0];v[(u[2]*ny+u[1])*nx+u[0]]=1;changed=1}}}}
  // largest 6-connected lump
  var lab=new Int32Array(v.length),best=0,bestN=0,cur=0,q2=new Int32Array(v.length);
  for(var id=0;id<v.length;id++){if(!v[id]||lab[id])continue;cur++;var qh=0,qt=0,sz=0;q2[qt++]=id;lab[id]=cur;
    while(qh<qt){var c0=q2[qh++];sz++;var ci=c0%nx,cj=((c0/nx)|0)%ny,ck=(c0/(nx*ny))|0;
      var nb=[[ci-1,cj,ck],[ci+1,cj,ck],[ci,cj-1,ck],[ci,cj+1,ck],[ci,cj,ck-1],[ci,cj,ck+1]];
      for(var z=0;z<6;z++){var p=nb[z];if(S(p[0],p[1],p[2])){var jd=(p[2]*ny+p[1])*nx+p[0];if(!lab[jd]){lab[jd]=cur;q2[qt++]=jd}}}}
    if(sz>bestN){bestN=sz;best=cur}}
  var cnt=0;for(var m=0;m<v.length;m++){if(v[m]&&lab[m]!==best)v[m]=0;if(v[m])cnt++}g.count=cnt;return g}

/* ---------- 5. surface mesh ---------- */
/* returns {tris: Float32Array (9 per triangle, millimetres), verts, faces, dim:[x,y,z]} */
function mesh(g,dimsMm,smooth){
  var nx=g.nx,ny=g.ny,nz=g.nz,v=g.vox,S=function(i,j,k){return i>=0&&j>=0&&k>=0&&i<nx&&j<ny&&k<nz&&v[(k*ny+j)*nx+i]===1},
    sx=(nx+1),sy=(ny+1),sz=(nz+1),vid=new Int32Array(sx*sy*sz).fill(-1),P=[],T=[];
  var V=function(x,y,z){var key=(z*sy+y)*sx+x,id=vid[key];if(id<0){id=P.length/3;vid[key]=id;P.push(x,y,z)}return id};
  var quad=function(a,b,c,d){T.push(a,b,c,a,c,d)};
  for(var k=0;k<nz;k++)for(var j=0;j<ny;j++)for(var i=0;i<nx;i++){if(!S(i,j,k))continue;
    if(!S(i+1,j,k))quad(V(i+1,j,k),V(i+1,j+1,k),V(i+1,j+1,k+1),V(i+1,j,k+1));
    if(!S(i-1,j,k))quad(V(i,j,k),V(i,j,k+1),V(i,j+1,k+1),V(i,j+1,k));
    if(!S(i,j+1,k))quad(V(i,j+1,k),V(i,j+1,k+1),V(i+1,j+1,k+1),V(i+1,j+1,k));
    if(!S(i,j-1,k))quad(V(i,j,k),V(i+1,j,k),V(i+1,j,k+1),V(i,j,k+1));
    if(!S(i,j,k+1))quad(V(i,j,k+1),V(i+1,j,k+1),V(i+1,j+1,k+1),V(i,j+1,k+1));
    if(!S(i,j,k-1))quad(V(i,j,k),V(i,j+1,k),V(i+1,j+1,k),V(i+1,j,k))}
  var nv=P.length/3,pos=Float32Array.from(P),tri=Int32Array.from(T);
  if(smooth>0&&nv){   // Taubin smoothing: rounds the steps without shrinking the model
    var deg=new Int32Array(nv+1),e,nt=tri.length;for(e=0;e<nt;e++)deg[tri[e]+1]+=0;
    var adjN=[];for(var a0=0;a0<nv;a0++)adjN.push(new Set());
    for(var f=0;f<nt;f+=3){var a=tri[f],b=tri[f+1],c=tri[f+2];adjN[a].add(b);adjN[a].add(c);adjN[b].add(a);adjN[b].add(c);adjN[c].add(a);adjN[c].add(b)}
    var off=new Int32Array(nv+1),m=0;for(var a1=0;a1<nv;a1++){off[a1]=m;m+=adjN[a1].size}off[nv]=m;var adj=new Int32Array(m);m=0;for(var a2=0;a2<nv;a2++)adjN[a2].forEach(function(t){adj[m++]=t});
    var tmp=new Float32Array(pos.length),step=function(lam){for(var q=0;q<nv;q++){var s0=off[q],s1=off[q+1],cnt=s1-s0;
        if(!cnt){tmp[q*3]=pos[q*3];tmp[q*3+1]=pos[q*3+1];tmp[q*3+2]=pos[q*3+2];continue}
        var mx=0,my=0,mz=0;for(var r=s0;r<s1;r++){var t=adj[r]*3;mx+=pos[t];my+=pos[t+1];mz+=pos[t+2]}mx/=cnt;my/=cnt;mz/=cnt;
        tmp[q*3]=pos[q*3]+lam*(mx-pos[q*3]);tmp[q*3+1]=pos[q*3+1]+lam*(my-pos[q*3+1]);tmp[q*3+2]=pos[q*3+2]+lam*(mz-pos[q*3+2])}
      pos.set(tmp)};
    var it=smooth===1?4:10;for(var s=0;s<it;s++){step(.5);step(-.53)}}
  var kx=dimsMm[0]/nx,ky=dimsMm[1]/ny,kz=dimsMm[2]/nz,tris=new Float32Array(tri.length*3);
  for(var f2=0;f2<tri.length;f2++){var vi=tri[f2]*3;tris[f2*3]=pos[vi]*kx;tris[f2*3+1]=pos[vi+1]*ky;tris[f2*3+2]=pos[vi+2]*kz}
  return{tris:tris,verts:nv,faces:tri.length/3,dim:dimsMm.slice()}}

/* ---------- all in one ---------- */
/* views: [{kind, mask:{m,w,h}}]; o: {height (mm), res (voxels along the longest side), smooth 0|1|2} */
function build(views,o){
  o=o||{};if(!views||views.length<2)throw new Error('Add at least two photos from different sides (for example front and side).');
  if(!enough(views))throw new Error('These photos are all from the same direction. Add a photo from another side (front + side, or front + top).');
  var order={front:0,back:1,right:2,left:3,top:4,bottom:5},vs=views.slice().sort(function(a,b){return order[a.kind]-order[b.kind]});
  var rel=ratios(vs),ch=vs.filter(function(v){return v.kind==='front'||v.kind==='back'||v.kind==='left'||v.kind==='right'}).length?vs:vs;
  var oriented=orient(vs,rel),N=clamp(Math.round(o.res||72),24,140),g=carve(oriented,rel,N);
  if(g.count<20)throw new Error('The photos do not agree with each other, so nothing is left after combining them. Check that each photo has the right side label and that the object is the same one.');
  tidy(g);
  var H=clamp(o.height||50,5,250),dims=[rel.W*H,rel.D*H,rel.H*H],mm=mesh(g,dims,o.smooth==null?1:o.smooth);
  var full=g.nx*g.ny*g.nz;
  return{tris:mm.tris,faces:mm.faces,dim:mm.dim,filled:g.count/full,rel:rel,flips:oriented.map(function(v){return{kind:v.kind,fu:v.fu,fv:v.fv}}),voxels:[g.nx,g.ny,g.nz]}}

var API={silhouette:silhouette,crop:crop,guessKind:guessKind,assignKinds:assignKinds,ratios:ratios,enough:enough,carve:carve,orient:orient,tidy:tidy,mesh:mesh,build:build,KINDS:KINDS};
if(typeof module!=='undefined'&&module.exports)module.exports=API;else root.PRmv=API;
})(typeof window!=='undefined'?window:globalThis);
