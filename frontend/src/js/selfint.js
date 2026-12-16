/* Self-intersection check: finds pairs of triangles that cut through each other.
   Broad phase = uniform grid over triangle boxes; narrow phase = Moller's triangle-triangle test (coplanar pairs use a 2D overlap test).
   Triangles that share a corner point with each other are skipped (neighbours on a normal surface always touch).
   Plain JS, no libraries. Not run above MAXTRI triangles. */
(function(){
const MAXTRI=60000,E=1e-9;
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]],cr=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],dt=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
function interval(p,d,V,dv){          // project triangle V onto the intersection line, return [t1,t2] (p = projected coords)
  // find the vertex alone on its side
  let a,b,c;if(dv[0]*dv[1]>0){a=2;b=0;c=1}else if(dv[0]*dv[2]>0){a=1;b=0;c=2}else if(dv[1]*dv[2]>0||dv[0]!==0){a=0;b=1;c=2}else{a=1;b=0;c=2}
  const t1=p[b]+(p[a]-p[b])*dv[b]/(dv[b]-dv[a]),t2=p[c]+(p[a]-p[c])*dv[c]/(dv[c]-dv[a]);return t1<t2?[t1,t2]:[t2,t1]}
function coplanar(n,A,B){            // project to the plane's dominant axes, test edge crossings and containment
  const ax=Math.abs(n[0]),ay=Math.abs(n[1]),az=Math.abs(n[2]);let i=0,j=1;if(ax>=ay&&ax>=az){i=1;j=2}else if(ay>=az){i=0;j=2}
  const P=A.map(v=>[v[i],v[j]]),Q=B.map(v=>[v[i],v[j]]);
  const o=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
  const inside=(t,p)=>{const d1=o(t[0],t[1],p),d2=o(t[1],t[2],p),d3=o(t[2],t[0],p);return !((d1<-E||d2<-E||d3<-E)&&(d1>E||d2>E||d3>E))};
  const seg=(a,b,c,d)=>{const d1=o(c,d,a),d2=o(c,d,b),d3=o(a,b,c),d4=o(a,b,d);return ((d1>E&&d2<-E)||(d1<-E&&d2>E))&&((d3>E&&d4<-E)||(d3<-E&&d4>E))};
  for(let a=0;a<3;a++)for(let b=0;b<3;b++)if(seg(P[a],P[(a+1)%3],Q[b],Q[(b+1)%3]))return true;
  return inside(P,Q[0])||inside(Q,P[0]);}
function triTri(A,B){
  const n2=cr(sub(B[1],B[0]),sub(B[2],B[0])),d2=-dt(n2,B[0]);
  let du=A.map(v=>dt(n2,v)+d2);const sc=Math.sqrt(dt(n2,n2))||1,eps=1e-6*sc;du=du.map(x=>Math.abs(x)<eps?0:x);
  if(du[0]*du[1]>0&&du[0]*du[2]>0)return false;
  const n1=cr(sub(A[1],A[0]),sub(A[2],A[0])),d1=-dt(n1,A[0]);let dv=B.map(v=>dt(n1,v)+d1);const sc1=Math.sqrt(dt(n1,n1))||1;dv=dv.map(x=>Math.abs(x)<1e-6*sc1?0:x);
  if(dv[0]*dv[1]>0&&dv[0]*dv[2]>0)return false;
  if(du[0]===0&&du[1]===0&&du[2]===0)return coplanar(n1,A,B);
  const D=cr(n1,n2);let m=0;const ab=D.map(Math.abs);if(ab[1]>ab[m])m=1;if(ab[2]>ab[m])m=2;
  const pa=A.map(v=>v[m]),pb=B.map(v=>v[m]);
  const ia=interval(pa,D,A,du),ib=interval(pb,D,B,dv);
  // touching only at a point/edge is not a crossing: require a real overlap of the two intervals
  return Math.min(ia[1],ib[1])-Math.max(ia[0],ib[0])>1e-7*Math.max(1,sc)}
function count(p,n,opt){
  opt=opt||{};const max=opt.max||MAXTRI;if(n>max)return{checked:false,reason:'big',pairs:0,tris:[]};
  const t0=Date.now(),q=v=>Math.round(v*1e3),ids=new Map(),V=new Int32Array(n*3);let np=0;
  for(let t=0;t<n;t++)for(let k=0;k<3;k++){const b=t*9+k*3,key=q(p[b])+','+q(p[b+1])+','+q(p[b+2]);let i=ids.get(key);if(i===undefined){i=np++;ids.set(key,i)}V[t*3+k]=i}
  let mn=[1e9,1e9,1e9],mx=[-1e9,-1e9,-1e9];for(let i=0;i<n*3;i++){const c=i%3;if(p[i*3+0]!==undefined){}}
  for(let i=0;i<n*3;i++)for(let c=0;c<3;c++){const v=p[i*3+c];if(v<mn[c])mn[c]=v;if(v>mx[c])mx[c]=v}
  const dim=[mx[0]-mn[0],mx[1]-mn[1],mx[2]-mn[2]],cs=Math.max(Math.cbrt(dim[0]*dim[1]*dim[2]/Math.max(1,n))*2.2,Math.max(...dim)/60,1e-3),G=new Map();
  const bx=new Float32Array(n*6),area=new Uint8Array(n);
  for(let t=0;t<n;t++){const b=t*9;let l=[1e9,1e9,1e9],h=[-1e9,-1e9,-1e9];for(let k=0;k<3;k++)for(let c=0;c<3;c++){const v=p[b+k*3+c];if(v<l[c])l[c]=v;if(v>h[c])h[c]=v}
    const u=[p[b+3]-p[b],p[b+4]-p[b+1],p[b+5]-p[b+2]],w=[p[b+6]-p[b],p[b+7]-p[b+1],p[b+8]-p[b+2]],c=cr(u,w);if(dt(c,c)<1e-12){area[t]=1;continue}
    for(let c2=0;c2<3;c2++){bx[t*6+c2]=l[c2];bx[t*6+3+c2]=h[c2]}
    const i0=[0,1,2].map(c2=>Math.floor((l[c2]-mn[c2])/cs)),i1=[0,1,2].map(c2=>Math.floor((h[c2]-mn[c2])/cs));
    for(let x=i0[0];x<=i1[0];x++)for(let y=i0[1];y<=i1[1];y++)for(let z=i0[2];z<=i1[2];z++){const k=x+','+y+','+z;let a=G.get(k);if(!a){a=[];G.set(k,a)}a.push(t)}}
  const tri=t=>[0,1,2].map(k=>[p[t*9+k*3],p[t*9+k*3+1],p[t*9+k*3+2]]),done=new Set(),hit=new Set();let pairs=0,tests=0;
  G.forEach(list=>{for(let i=0;i<list.length;i++)for(let j=i+1;j<list.length;j++){const a=list[i],b=list[j],key=a<b?a*n+b:b*n+a;if(done.has(key))continue;done.add(key);
    const va=V.subarray(a*3,a*3+3),vb=V.subarray(b*3,b*3+3);if(va[0]===vb[0]||va[0]===vb[1]||va[0]===vb[2]||va[1]===vb[0]||va[1]===vb[1]||va[1]===vb[2]||va[2]===vb[0]||va[2]===vb[1]||va[2]===vb[2])continue;
    let sep=false;for(let c=0;c<3;c++)if(bx[a*6+c]>bx[b*6+3+c]+1e-9||bx[b*6+c]>bx[a*6+3+c]+1e-9){sep=true;break}if(sep)continue;
    tests++;if(triTri(tri(a),tri(b))){pairs++;hit.add(a);hit.add(b)}}});
  return{checked:true,pairs,tris:[...hit],tests,ms:Date.now()-t0}}
window.PRselfint={count,triTri,MAXTRI};
})();
