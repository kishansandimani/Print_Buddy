
(function(){
const $$=(s,r=document)=>[...r.querySelectorAll(s)],byTxt=(s,t)=>$$(s).find(e=>e.textContent.trim()===t),has=(s,t)=>$$(s).find(e=>e.textContent.includes(t));
const img=document.querySelector('img[data-alt*="mechanical figurine"]');if(!img)return;
const holder=img.closest('.absolute.inset-0'),root=holder.parentElement;img.style.visibility='hidden';
const cv=document.createElement('canvas');cv.style.cssText='position:absolute;inset:0;width:100%;height:100%;z-index:5;cursor:grab;touch-action:none';root.appendChild(cv);const g=cv.getContext('2d');
const DEF={layer:0,infill:15,walls:2,nozzle:210,bed:60,speed:40,fan:100,retract:0.8,rspeed:35,supports:true,levelling:false,spoolPause:false,colours:'',topLayers:3,bottomLayers:3,adhesion:'skirt',pattern:'lines',zhop:0,outerLast:true};
const MAT={'PLA':{nozzle:210,bed:60,speed:40,fan:100,retract:0.8,rspeed:35},'PLA+':{nozzle:215,bed:60,speed:40,fan:100,retract:0.8,rspeed:35},'Silk PLA':{nozzle:215,bed:60,speed:30,fan:100,retract:0.8,rspeed:30},'PETG':{nozzle:240,bed:80,speed:35,fan:50,retract:1.2,rspeed:30},'ABS':{nozzle:250,bed:100,speed:40,fan:0,retract:0.8,rspeed:35},'TPU (flexible)':{nozzle:225,bed:50,speed:20,fan:60,retract:0.5,rspeed:20},'Nylon-CF':{nozzle:275,bed:90,speed:35,fan:20,retract:1.0,rspeed:30}};
function loadST(){try{return{...DEF,...JSON.parse(localStorage.getItem('pr_settings')||'{}')}}catch(e){return{...DEF}}}
function loadCL(){const d={hex:'#b79cff',fin:'Matte',name:'Lavender'};try{return{...d,...JSON.parse(localStorage.getItem('pr_color')||'{}')}}catch(e){return d}}
let CL=loadCL(),ST=loadST(),EST={},drag=null,M=null,yaw=-.6,pitch=.55,zoom=1,mode='Solid',auto=true,clip=1,S=1,W=0,H=0;
function fit(){const d=devicePixelRatio||1,r=cv.getBoundingClientRect();W=cv.width=r.width*d;H=cv.height=r.height*d;draw()}
addEventListener('resize',fit);
/* ---------- parsing ---------- */
function stl(buf){const len=buf.byteLength,dv=new DataView(buf),head=new TextDecoder().decode(new Uint8Array(buf,0,Math.min(len,2000))),n=len>=84?dv.getUint32(80,true):0,fits=len>=84&&n>0&&84+50*n<=len,asc=/^\s*solid/i.test(head)&&/facet\s+normal/i.test(head)&&(!fits||84+50*n!==len);
 if(fits&&!asc){const p=new Float32Array(n*9);for(let i=0;i<n;i++)for(let k=0;k<9;k++)p[i*9+k]=dv.getFloat32(96+i*50+k*4,true);return p}
 if(!fits&&!asc&&len>=84&&n>0){const m=Math.floor((len-84)/50);if(m>0){const p=new Float32Array(m*9);for(let i=0;i<m;i++)for(let k=0;k<9;k++)p[i*9+k]=dv.getFloat32(96+i*50+k*4,true);
   p.trunc='the file is cut short: it says '+n.toLocaleString()+' triangles but only '+m.toLocaleString()+' are present';p.info='cut-off file';return p}}
  const t=new TextDecoder().decode(buf),a=[],re=/vertex\s+(\S+)\s+(\S+)\s+(\S+)/gi;let m;while(m=re.exec(t))a.push(+m[1],+m[2],+m[3]);return new Float32Array(a.length-a.length%9?a.slice(0,a.length-a.length%9):a)}
function obj(t){const v=[],o=[];for(const l of t.split('\n')){const s=l.trim().split(/\s+/);if(s[0]==='v')v.push([+s[1],+s[2],+s[3]]);else if(s[0]==='f'){const ix=s.slice(1).map(x=>{let i=parseInt(x);return i<0?v.length+i:i-1});for(let i=1;i<ix.length-1;i++)for(const j of[ix[0],ix[i],ix[i+1]])o.push(...v[j])}}return new Float32Array(o)}
async function parse3mf(buf){const u=new Uint8Array(buf),dv=new DataView(buf);let e=-1;for(let i=u.length-22;i>=Math.max(0,u.length-70000);i--){if(dv.getUint32(i,true)===0x06054b50){e=i;break}}
 if(e<0)throw new Error('this does not look like a 3MF (zip) file');const cnt=dv.getUint16(e+10,true);let p=dv.getUint32(e+16,true);const files=[];
 for(let k=0;k<cnt;k++){if(dv.getUint32(p,true)!==0x02014b50)break;const meth=dv.getUint16(p+10,true),csz=dv.getUint32(p+20,true),nl=dv.getUint16(p+28,true),el=dv.getUint16(p+30,true),cl=dv.getUint16(p+32,true),lo=dv.getUint32(p+42,true),name=new TextDecoder().decode(u.subarray(p+46,p+46+nl));files.push({name,meth,csz,lo});p+=46+nl+el+cl}
 const models=files.filter(f=>/\.model$/i.test(f.name));if(!models.length)throw new Error('no 3D model was found inside this 3MF');
 const norm=n=>n.replace(/^\/+/,''),docs={};
 for(const f of models){const nl=dv.getUint16(f.lo+26,true),el=dv.getUint16(f.lo+28,true),st=f.lo+30+nl+el,raw=u.subarray(st,st+f.csz);let xml;
  if(f.meth===0)xml=new TextDecoder().decode(raw);else if(f.meth===8){if(typeof DecompressionStream==='undefined')throw new Error('this browser cannot unzip 3MF files - export STL instead');xml=await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text()}else continue;
  docs[norm(f.name)]=new DOMParser().parseFromString(xml,'application/xml')}
 const cfgText={};for(const f of files){if(!/(^|\/)Metadata\/(Slic3r_PE\.config|project_settings\.config)$/i.test(f.name)||f.csz>3e6)continue;try{const nl=dv.getUint16(f.lo+26,true),el=dv.getUint16(f.lo+28,true),st=f.lo+30+nl+el,raw=u.subarray(st,st+f.csz);cfgText[f.name.split('/').pop().toLowerCase()]=f.meth===0?new TextDecoder().decode(raw):f.meth===8&&typeof DecompressionStream!=='undefined'?await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text():''}catch(e){}}
 const names=Object.keys(docs);if(!names.length)throw new Error('could not read the model inside this 3MF');
 const rootName=names.find(n=>/^3d\/3dmodel\.model$/i.test(n))||names[0],root=docs[rootName].querySelector('model'),K={micron:.001,millimeter:1,centimeter:10,meter:1000,inch:25.4,foot:304.8}[(root&&root.getAttribute('unit'))||'millimeter']||1;
 const ID=[1,0,0,0,1,0,0,0,1,0,0,0],tf=a=>{const v=(a||'').trim().split(/\s+/).map(Number);return v.length===12&&v.every(isFinite)?v:ID};
 const m4=a=>[[a[0],a[1],a[2],0],[a[3],a[4],a[5],0],[a[6],a[7],a[8],0],[a[9],a[10],a[11],1]];
 const mul=(A,B)=>{const a=m4(A),b=m4(B),r=[];for(let i=0;i<4;i++)for(let j=0;j<4;j++){if(j===3&&i<3)continue;r.push(a[i][0]*b[0][j]+a[i][1]*b[1][j]+a[i][2]*b[2][j]+a[i][3]*b[3][j])}return [r[0],r[1],r[2],r[3],r[4],r[5],r[6],r[7],r[8],r[9],r[10],r[11]]};
 const attr=(el,n)=>el.getAttribute('p:'+n)||el.getAttribute(n)||([...el.attributes].find(x=>x.localName===n)||{}).value||'';
 const tri=[],cids=[],pal=[],palIx=new Map(),mats={};
 const hex6=c=>{c=(c||'').trim().replace('#','');if(c.length===3)c=c.split('').map(x=>x+x).join('');return /^[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(c)?'#'+c.slice(0,6).toLowerCase():''};
 names.forEach(n=>{docs[n].querySelectorAll('basematerials').forEach(g=>{mats[n+'#'+g.getAttribute('id')]=[...g.querySelectorAll('base')].map(b=>hex6(b.getAttribute('displaycolor')))});
  docs[n].querySelectorAll('colorgroup').forEach(g=>{mats[n+'#'+g.getAttribute('id')]=[...g.children].filter(c=>c.localName==='color').map(c=>hex6(c.getAttribute('color')))})});
 const pcol=(file,pid,ix)=>{const g=mats[file+'#'+pid];const h=g&&g[+ix||0];if(!h)return -1;let i=palIx.get(h);if(i===undefined){i=pal.length;palIx.set(h,i);pal.push(h)}return i};
 let objects=0;
 function emit(file,id,M,depth){if(depth>8)return;const doc=docs[file];if(!doc)return;const o=doc.querySelector('resources > object[id="'+id+'"]')||doc.querySelector('object[id="'+id+'"]');if(!o)return;
  const mesh=o.querySelector('mesh');
  if(mesh){objects++;const V=[...mesh.querySelectorAll('vertices > vertex')].map(v=>{const x=+v.getAttribute('x'),y=+v.getAttribute('y'),z=+v.getAttribute('z');return[(x*M[0]+y*M[3]+z*M[6]+M[9])*K,(x*M[1]+y*M[4]+z*M[7]+M[10])*K,(x*M[2]+y*M[5]+z*M[8]+M[11])*K]});
   const opid=attr(o,'pid'),opx=attr(o,'pindex')||0;
   mesh.querySelectorAll('triangles > triangle').forEach(t=>{const vs=['v1','v2','v3'].map(a=>V[+t.getAttribute(a)]);if(vs.some(v=>!v))return;vs.forEach(v=>tri.push(v[0],v[1],v[2]));
    const tp=attr(t,'pid')||opid;cids.push(tp?pcol(file,tp,attr(t,'p1')||opx):-1)})}
  o.querySelectorAll('components > component').forEach(c=>{const pth=attr(c,'path');emit(pth?norm(pth):file,c.getAttribute('objectid'),mul(tf(c.getAttribute('transform')),M),depth+1)})}
 const items=[...docs[rootName].querySelectorAll('build > item')];
 if(items.length)items.forEach(it=>emit(rootName,it.getAttribute('objectid'),tf(it.getAttribute('transform')),0));
 else names.forEach(n=>docs[n].querySelectorAll('resources > object').forEach(o=>emit(n,o.getAttribute('id'),ID,0)));
 const out=new Float32Array(tri.length-tri.length%9?tri.slice(0,tri.length-tri.length%9):tri);const bits=[];if(items.length>1||objects>1)bits.push(objects+' objects kept at their plate positions');
 if(pal.length&&cids.length===out.length/9){out.pal=pal.map(h=>{const n=parseInt(h.slice(1),16);return[n>>16&255,n>>8&255,n&255]});out.palHex=pal;const u8=new Uint8Array(cids.length);cids.forEach((c,i)=>u8[i]=c<0?255:c);out.cid=u8;bits.push(pal.length+' colour'+(pal.length>1?'s':'')+' read')}
 const cfg=read3mfSettings(cfgText);if(Object.keys(cfg).length){out.settings=cfg;bits.push('print settings found')}
 if(bits.length)out.info=bits.join(', ');return out}
function read3mfSettings(T){const kv={};const t1=T['slic3r_pe.config'];if(t1)t1.split(/\r?\n/).forEach(l=>{const m=/^;\s*([\w]+)\s*=\s*(.*)$/.exec(l);if(m)kv[m[1]]=m[2].trim()});
 const t2=T['project_settings.config'];if(t2){try{const j=JSON.parse(t2);for(const k in j)kv[k]=Array.isArray(j[k])?String(j[k][0]):String(j[k])}catch(e){}}
 const num=v=>{const x=parseFloat(String(v).replace('%',''));return isFinite(x)?x:null},o={},pick=(...ks)=>{for(const k of ks)if(kv[k]!==undefined&&kv[k]!=='')return kv[k]};
 let v=num(pick('layer_height'));if(v&&v>=.05&&v<=.4)o.layer=[.12,.16,.2,.28].reduce((a,b)=>Math.abs(b-v)<Math.abs(a-v)?b:a);
 v=num(pick('fill_density','sparse_infill_density'));if(v!==null&&v>=0&&v<=100)o.infill=Math.round(v/5)*5;
 v=num(pick('perimeters','wall_loops'));if(v&&v>=1&&v<=4)o.walls=Math.round(v);
 v=num(pick('temperature','nozzle_temperature'));if(v&&v>=150&&v<=320)o.nozzle=Math.round(v);
 v=num(pick('bed_temperature','hot_plate_temp','first_layer_bed_temperature'));if(v!==null&&v>=0&&v<=130)o.bed=Math.round(v);
 v=pick('support_material','enable_support');if(v!==undefined)o.supports=/^(1|true)$/i.test(v);
 v=num(pick('top_solid_layers','top_shell_layers'));if(v&&v>=1&&v<=10)o.topLayers=Math.round(v);
 v=num(pick('bottom_solid_layers','bottom_shell_layers'));if(v&&v>=1&&v<=10)o.bottomLayers=Math.round(v);
 v=pick('fill_pattern','sparse_infill_pattern');if(v)o.pattern=/grid/i.test(v)?'grid':'lines';
 v=num(pick('brim_width'));if(v>0)o.adhesion='brim';else{v=num(pick('skirts','skirt_loops'));if(v===0)o.adhesion='none'}
 v=num(pick('retract_length','retraction_length'));if(v!==null&&v>=0&&v<=10)o.retract=v;
 return o}
async function parseAny(b,name){const x=(name.split('.').pop()||'').toLowerCase();if(x==='stl')return stl(b);if(x==='obj')return obj(new TextDecoder().decode(b));if(x==='3mf')return await parse3mf(b);
 const e=new Error('unsupported');e.kind=/^(step|stp|iges|igs|f3d|sldprt|ipt|3dm|dwg|dxf)$/.test(x)?'cad':'type';e.ext=x;throw e}
const MAXB=250*1048576;
function showErr(m){toast(m,9000);let el=document.querySelector('.up-err');if(!el){const row=document.querySelector('.up-row');if(row){el=document.createElement('div');el.className='up-err';row.after(el)}}if(el)el.textContent=m}
function clearErr(){const el=document.querySelector('.up-err');if(el)el.remove()}
async function ingest(b,name,size,id,stored){try{if(size>MAXB)throw Object.assign(new Error('big'),{kind:'big'});const p=await parseAny(b,name);if(!p||!p.length)throw Object.assign(new Error('empty'),{kind:'empty'});
  for(let i=0;i<Math.min(p.length,600);i++)if(!isFinite(p[i]))throw Object.assign(new Error('bad numbers'),{kind:'empty'});
  S=1;if(sc){sc.value=100;const i=document.getElementById('scale-indicator');if(i)i.textContent='100.0% Uniform'}setMesh(p,name,size);id=id||Date.now();save(id);countUpload();if(!stored)idbPut(id,b,name);clearErr();applyImported(p);toast('Loaded '+name+(p.info?' ('+p.info+')':'')+' ✨',p.info?6000:undefined);if(p.trunc&&DFX&&!DFX.big){DFX.issues.unshift(p.trunc);renderDef()}announceDefects();if(M.dim.some(v=>v>256))setTimeout(()=>toast('Heads up: this model is '+M.dim.map(v=>v.toFixed(0)).join(' × ')+' mm - bigger than a 256 mm print plate. Use the Fit Bed button to scale it down.',9000),2500)}
 catch(e){const k=e.kind;showErr(k==='cad'?name+' is a CAD file. Please export it as STL first (in your CAD program: File → Export → STL) and upload that.':k==='type'?'Please choose an .STL, .OBJ or .3MF file (this one is .'+(e.ext||'?')+').':k==='big'?'That file is over 250 MB - simplify the model in your CAD tool before exporting.':k==='empty'?'I could not find any 3D triangles in '+name+'. The file may be empty or damaged. Try exporting it again as a binary STL.':'Could not open '+name+': '+(e.message||'unknown problem')+'.')}}
async function ingestFile(f){if(/^image\//.test(f.type)||/\.(png|jpe?g|webp|gif|bmp)$/i.test(f.name)){if(window.openPhoto)return openPhoto(f);return toast('Photo to 3D is not available on this page.')}const b=await f.arrayBuffer();return ingest(b,f.name,f.size)}
function loadDemo(){S=1;if(sc){sc.value=100;const i=document.getElementById('scale-indicator');if(i)i.textContent='100.0% Uniform'}setMesh(build(),'demo_model.stl (built-in)',0);clearErr();toast('Demo model loaded. Use Upload my model to try your own.')}
/* ---------- demo kitten ---------- */
function build(){const o=[],TAU=Math.PI*2;const el=(cx,cy,cz,rx,ry,rz,A=22,B=14)=>{const P=(i,j)=>{const a=(i%A)/A*TAU,b=j/B*Math.PI;return[cx+rx*Math.sin(b)*Math.cos(a),cy+ry*Math.sin(b)*Math.sin(a),cz+rz*Math.cos(b)]};
 for(let i=0;i<A;i++)for(let j=0;j<B;j++){const a=P(i,j),b=P(i+1,j),c=P(i+1,j+1),d=P(i,j+1);if(j>0)o.push(...a,...c,...b);if(j<B-1)o.push(...a,...d,...c)}};
 el(0,0,28,22,20,28);el(0,3,68,27,24,22);el(-11,15,5,8,10,6,12,8);el(11,15,5,8,10,6,12,8);el(0,-24,16,5,12,6,12,8);el(0,-34,26,5,8,6,12,8);
 for(const s of[-1,1]){const ap=[s*20,2,98],ct=[s*12,2,82],ring=k=>{const a=(k%10)/10*TAU;return[s*12+9*Math.cos(a),2+7*Math.sin(a),82]};for(let i=0;i<10;i++){o.push(...ap,...ring(i),...ring(i+1));o.push(...ct,...ring(i+1),...ring(i))}}
 return new Float32Array(o)}
/* ---------- defect detection: marks the damage in 3D, shows a card, and speaks it ---------- */
let DFX=null;
function scanDefects(){DFX=null;{const fb=document.getElementById('send-fab');if(fb)fb.style.display=M?'block':'none';['ar-fab','stl-fab'].forEach(i=>{const x=document.getElementById(i);if(x)x.style.display=M&&M.size?'block':'none'})}if(!M||!M.size)return renderDef();   // the built-in demo model has nothing to report
 if(M.n>=150000){DFX={big:true,issues:[],seg:null,on:false};return renderDef()}
 const q=v=>Math.round(v*1e3),ids=new Map(),pts=[],vid=(x,y,z)=>{const k=q(x)+','+q(y)+','+q(z);let i=ids.get(k);if(i===undefined){i=pts.length;ids.set(k,i);pts.push([x,y,z])}return i};
 const und=new Map(),dir=new Map(),seen=new Set();let deg=0,dup=0;
 for(let t=0;t<M.n;t++){const b=t*9,P=M.p,u=[P[b+3]-P[b],P[b+4]-P[b+1],P[b+5]-P[b+2]],w=[P[b+6]-P[b],P[b+7]-P[b+1],P[b+8]-P[b+2]],cx=u[1]*w[2]-u[2]*w[1],cy=u[2]*w[0]-u[0]*w[2],cz=u[0]*w[1]-u[1]*w[0];
  if(cx*cx+cy*cy+cz*cz<1e-12){deg++;continue}
  const V=[vid(P[b],P[b+1],P[b+2]),vid(P[b+3],P[b+4],P[b+5]),vid(P[b+6],P[b+7],P[b+8])],tk=V.slice().sort((x,y)=>x-y).join();
  if(seen.has(tk)){dup++;continue}seen.add(tk);
  for(let i=0;i<3;i++){const a=V[i],c=V[(i+1)%3],k=a<c?a+'|'+c:c+'|'+a;und.set(k,(und.get(k)||0)+1);dir.set(a+'>'+c,(dir.get(a+'>'+c)||0)+1)}}
 const open=[];let nonman=0,inc=0;
 und.forEach((c,k)=>{const[a,b]=k.split('|').map(Number);if(c===1)open.push([a,b]);else if(c>2)nonman++;else if(dir.get(a+'>'+b)!==1)inc++});
 const par=new Map(),find=x=>{while(par.get(x)!==x){par.set(x,par.get(par.get(x)));x=par.get(x)}return x};
 open.forEach(([a,b])=>{if(!par.has(a))par.set(a,a);if(!par.has(b))par.set(b,b);par.set(find(a),find(b))});
 const holes=new Set([...par.keys()].map(find)).size,step=Math.max(1,Math.ceil(open.length/6000)),seg=[];
 for(let i=0;i<open.length;i+=step){const A=pts[open[i][0]],B=pts[open[i][1]];seg.push(A[0],A[1],A[2],B[0],B[1],B[2])}
 const inv=M.sv<0,I=[],pl=(n,w)=>n+' '+w+(n===1?'':'s');
 if(open.length)I.push(pl(open.length,'open edge')+' forming '+pl(holes,'hole')+' (gaps in the surface)');
 if(nonman)I.push(pl(nonman,'edge')+' shared by 3 or more faces (non-manifold joints)');
 if(inv)I.push('the model is inside-out (inverted normals)');
 if(inc)I.push(pl(inc,'face')+' pointing the wrong way');
 if(deg)I.push(pl(deg,'zero-area triangle'));
 if(dup)I.push(pl(dup,'duplicate triangle'));
 let si={checked:false,pairs:0};try{if(window.PRselfint&&M.n<=40000)si=PRselfint.count(M.p,M.n,{max:40000})}catch(e){}
 if(si.checked&&si.pairs)I.push(pl(si.pairs,'pair')+' of faces cut through each other (self-intersection). Fix this in your CAD or mesh tool: Auto-Heal cannot repair it');
 DFX={issues:I,open:open.length,holes,nonman,inv,inc,deg,dup,si,seg:new Float32Array(seg),on:true,hidden:false};renderDef()}
function defText(){if(!DFX)return'';if(DFX.big)return'This model is very large, so I could not scan it fully for defects.';
 if(!DFX.issues.length)return'Model checked. No defects found. It looks ready to print.';
 return'Warning. This model has defects. '+DFX.issues.join('. ')+'. Printing it as it is may fail. Tap Auto-Heal to repair it.'}
function announceDefects(){try{if(DFX&&window.PRvoice)PRvoice.say(defText())}catch(e){}}
function drawDef(T){if(!DFX||!DFX.on||!DFX.seg||!DFX.seg.length)return;const s=DFX.seg;g.save();g.globalAlpha=1;g.lineCap='round';g.strokeStyle='#ff1f4b';g.lineWidth=3;g.shadowColor='rgba(255,31,75,.85)';g.shadowBlur=8;g.beginPath();
 for(let i=0;i<s.length;i+=6){const a=T(s[i],s[i+1],s[i+2]),b=T(s[i+3],s[i+4],s[i+5]);g.moveTo(a[0],a[1]);g.lineTo(b[0],b[1])}g.stroke();g.restore()}
function renderDef(){let el=document.getElementById('defect-card');
 if(!DFX||DFX.hidden){if(el)el.remove();return}
 const bad=DFX.issues.length>0,e=x=>String(x).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
 if(!el){el=document.createElement('div');el.id='defect-card';root.appendChild(el)}
 el.setAttribute('role','status');el.style.cssText='position:absolute;left:14px;bottom:14px;max-width:340px;z-index:9;background:rgba(255,255,255,.96);border:1px solid '+(bad?'#f3a6ba':'#a9e0c8')+';border-radius:16px;padding:12px 14px;box-shadow:0 12px 30px rgba(60,20,90,.18);font:500 12px/1.5 system-ui,sans-serif;color:#2a2340';
 const btn='border:0;border-radius:99px;padding:6px 11px;font:700 11px system-ui,sans-serif;cursor:pointer;';
 el.innerHTML='<div style="display:flex;align-items:center;gap:8px"><b style="font-size:13px;color:'+(bad?'#c0334d':'#12805c')+'">'+(DFX.big?'Large model':bad?'⚠ Defects found':'✓ No defects found')+'</b><button data-a="x" aria-label="Close" style="margin-left:auto;'+btn+'background:#f3eefc;color:#5a00c6">×</button></div>'+
 (DFX.big?'<div>Too large to scan fully, so defects were not checked.</div>':bad?'<ul style="margin:6px 0 8px;padding-left:18px">'+DFX.issues.map(x=>'<li>'+e(x)+'</li>').join('')+'</ul><div style="color:#7a1f35;margin-bottom:8px">Printing this model as it is may fail. '+(DFX.seg&&DFX.seg.length?'Gaps are marked in red.':'')+'</div>':'<div>The mesh is closed and consistent.</div>')+
 '<div style="display:flex;gap:6px;flex-wrap:wrap">'+(bad&&!DFX.big?'<button data-a="h" style="'+btn+'background:linear-gradient(90deg,#7c3aed,#ec4899);color:#fff">Auto-Heal now</button>':'')+'<button data-a="s" style="'+btn+'background:#f3eefc;color:#5a00c6">🔊 Read aloud</button>'+(DFX.seg&&DFX.seg.length?'<button data-a="m" style="'+btn+'background:#f3eefc;color:#5a00c6">'+(DFX.on?'Hide':'Show')+' red marks</button>':'')+'</div>';
 el.onclick=ev=>{const a=ev.target.dataset&&ev.target.dataset.a;if(!a)return;if(a==='x'){DFX.hidden=true;renderDef()}else if(a==='h')heal();else if(a==='s'){try{window.PRvoice&&PRvoice.say(defText(),{force:true})}catch(x){}}else if(a==='m'){DFX.on=!DFX.on;renderDef();draw()}}}
/* ---------- model stats ---------- */
function setMesh(p,name,size){const n=p.length/9,mn=[1e9,1e9,1e9],mx=[-1e9,-1e9,-1e9];let vol=0;
 for(let i=0;i<p.length;i+=3)for(let k=0;k<3;k++){mn[k]=Math.min(mn[k],p[i+k]);mx[k]=Math.max(mx[k],p[i+k])}
 const c=mn.map((v,k)=>(v+mx[k])/2),nm=new Float32Array(n*3);
 for(let t=0;t<n;t++){const b=t*9,a=[p[b],p[b+1],p[b+2]],q=[p[b+3],p[b+4],p[b+5]],r=[p[b+6],p[b+7],p[b+8]];
  const u=[q[0]-a[0],q[1]-a[1],q[2]-a[2]],w=[r[0]-a[0],r[1]-a[1],r[2]-a[2]],x=u[1]*w[2]-u[2]*w[1],y=u[2]*w[0]-u[0]*w[2],z=u[0]*w[1]-u[1]*w[0],l=Math.hypot(x,y,z)||1;
  nm[t*3]=x/l;nm[t*3+1]=y/l;nm[t*3+2]=z/l;vol+=(a[0]*(q[1]*r[2]-q[2]*r[1])-a[1]*(q[0]*r[2]-q[2]*r[0])+a[2]*(q[0]*r[1]-q[1]*r[0]))/6}
 const dim=mx.map((v,k)=>v-mn[k]),rad=Math.hypot(...dim)/2||1,step=Math.max(1,Math.ceil(n/40000)),use=[];for(let t=0;t<n;t+=step)use.push(t);
 M={p,n,nm,mn,mx,c,dim,rad,vol:Math.abs(vol)/1000,sv:vol,name,size,use,colours:null};zoom=1;auto=true;clip=1;info();draw();audit();scanDefects();if(typeof asmLabel==='function')asmLabel()}
window.PRctx={context(){if(!M)return{settings:ST};let ohp=null;try{ohp=analyze().ohp}catch(e){}return{model:{name:M.name,dim:M.dim.map(v=>v*S),vol:M.vol*S**3,tris:M.n},settings:ST,est:EST||{},defects:DFX?{big:!!DFX.big,issues:(DFX.issues||[]).map(String),si:DFX.si?{checked:true}:null}:null,overhang:ohp,bed:[256,256,256]}}};
function info(){if(!M)return;const k=S,d=M.dim.map(v=>v*k),vol=M.vol*k**3,mm=M.dim.reduce((a,b)=>Math.max(a,b))*k;
 $$('p.font-code-md').slice(0,3).forEach((e,i)=>e.firstChild.nodeValue=d[i].toFixed(1)+' ');
 const sv=has('strong','cm³'),sp=has('strong','△');if(sv)sv.textContent=vol.toFixed(1)+' cm³';if(sp)sp.textContent=M.n.toLocaleString()+' △';
 const lay=ST.layer?[ST.layer,'(your setting)']:mm<50?[.12,'Ultra Detail']:mm<130?[.16,'High Detail']:[.2,'Standard'],fv=vol*(.18+.8*ST.infill/100),gr=fv*1.24,len=fv/.02405/100,hrs=fv*1000/(11*lay[0]/.2)/3600+.15;
 const set=(l,v)=>{const e=byTxt('span',l);if(e&&e.nextElementSibling)e.nextElementSibling.textContent=v};
 EST={lay:lay[0]+'mm '+lay[1],time:Math.floor(hrs)+'h '+String(Math.round(hrs%1*60)).padStart(2,'0')+'m',fil:Math.round(gr)+'g (~'+len.toFixed(1)+' meters)'};
 set('Recommended Layer',EST.lay);set('Estimated Print Time',EST.time+' (estimate)');set('Filament Usage',EST.fil)}
function save(id){try{const t=document.createElement('canvas');t.width=360;t.height=270;const c=t.getContext('2d');c.fillStyle='#f1e9ff';c.fillRect(0,0,360,270);const sh=cv.height,sw=Math.min(cv.width,sh*4/3);c.drawImage(cv,(cv.width-sw)/2,0,sw,sh,0,0,360,270);
 const L=JSON.parse(localStorage.getItem('pr_models')||'[]');L.unshift({id,name:M.name,fmt:M.name.split('.').pop().toUpperCase(),n:M.n,dim:M.dim.map(v=>+v.toFixed(1)),vol:+M.vol.toFixed(1),est:EST,score:null,thumb:t.toDataURL('image/jpeg',.75),t:Date.now()});L.splice(8).forEach(r=>idbDel(r.id));localStorage.setItem('pr_models',JSON.stringify(L));srv.then(ok=>ok&&fetch('/api/records',{method:'PUT',body:JSON.stringify(L)}))}catch(e){}}
async function bump(fn){let S=null;try{S=JSON.parse(localStorage.getItem('pr_stats')||'null')}catch(e){}
 if(await srv){try{const j=await fetch('/api/stats').then(r=>r.json());if(j&&j.count!=null)S=j}catch(e){}}
 S=S||{count:0,hours:0,grams:0,meters:0,scoreSum:0,scoreN:0,days:{}};fn(S);const t=JSON.stringify(S);try{localStorage.setItem('pr_stats',t)}catch(e){}
 if(await srv)fetch('/api/stats',{method:'PUT',body:t})}
function countUpload(){const hm=/(\d+)h\s*(\d+)m/.exec(EST.time||''),g=/(\d+)\s*g/.exec(EST.fil||''),m=/~([\d.]+)\s*meters/.exec(EST.fil||'');
 bump(S=>{S.count++;S.hours+=hm?+hm[1]+hm[2]/60:0;S.grams+=g?+g[1]:0;S.meters+=m?+m[1]:0;const k=new Date().toISOString().slice(0,10);S.days[k]=(S.days[k]||0)+1})}
function saveScore(sc){try{const L=JSON.parse(localStorage.getItem('pr_models')||'[]');if(L[0]&&L[0].name===M.name){const old=L[0].score;bump(S=>{if(old==null){S.scoreSum+=sc;S.scoreN++}else S.scoreSum+=sc-old});L[0].score=sc;localStorage.setItem('pr_models',JSON.stringify(L));srv.then(ok=>ok&&fetch('/api/records',{method:'PUT',body:JSON.stringify(L)}))}}catch(e){}}
/* ---------- drawing ---------- */
function draw(){if(!M||!W)return;g.globalAlpha=1;g.clearRect(0,0,W,H);const cy=Math.cos(yaw),sy=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch),k=Math.min(W,H)*.36/M.rad*zoom,ox=W/2,oy=H*.52;
 const T=(x,y,z)=>{x-=M.c[0];y-=M.c[1];z-=M.c[2];const x1=x*cy-y*sy,y1=x*sy+y*cy,y2=y1*cp-z*sp,z2=y1*sp+z*cp;return[ox+x1*k,oy-z2*k,y2]};
 const R=M.rad*1.15,zb=M.mn[2],pl=[[-R,-R],[R,-R],[R,R],[-R,R]].map(q=>T(M.c[0]+q[0],M.c[1]+q[1],zb));
 g.beginPath();pl.forEach((q,i)=>i?g.lineTo(q[0],q[1]):g.moveTo(q[0],q[1]));g.closePath();g.fillStyle='rgba(124,58,237,.10)';g.fill();g.strokeStyle='rgba(124,58,237,.35)';g.lineWidth=2;g.stroke();
 if(mode==='Toolpath'&&G&&G.key===gkey()+useSup){drawPath(T);return}
 const zc=M.mn[2]+clip*M.dim[2]+1e-3,L=[-.4,-.6,.7],list=[],BD=bandsOf().filter(b=>b.hex),NLB=BD.length?nlOf():1;
 for(const t of M.use){const b=t*9;if(clip<1&&(M.p[b+2]+M.p[b+5]+M.p[b+8])/3>zc)continue;const a=T(M.p[b],M.p[b+1],M.p[b+2]),q=T(M.p[b+3],M.p[b+4],M.p[b+5]),r=T(M.p[b+6],M.p[b+7],M.p[b+8]);
  const nx=M.nm[t*3],ny=M.nm[t*3+1],nz=M.nm[t*3+2],x1=nx*cy-ny*sy,y1=nx*sy+ny*cy,ny2=y1*cp-nz*sp,nz2=y1*sp+nz*cp;
  if(ny2>=0&&mode==='Solid'||ny2>=0&&mode==='Overhang Heatmap')continue;list.push([(a[2]+q[2]+r[2])/3,a,q,r,x1*L[0]+ny2*L[1]+nz2*L[2],nz,t])}
 if(mode!=='X-Ray'&&mode!=='Wireframe')list.sort((u,v)=>v[0]-u[0]);
 g.lineJoin='round';g.globalAlpha=(mode==='Solid'&&CL.fin==='Translucent')?.78:1;
 for(const f of list){g.beginPath();g.moveTo(f[1][0],f[1][1]);g.lineTo(f[2][0],f[2][1]);g.lineTo(f[3][0],f[3][1]);g.closePath();
  const sh=Math.max(0,Math.abs(f[4])),l=.38+.62*sh;
  if(mode==='Wireframe'){g.strokeStyle='rgba(99,14,212,.55)';g.lineWidth=.7;g.stroke();continue}
  if(mode==='X-Ray'){g.fillStyle='rgba(124,58,237,.10)';g.fill();g.strokeStyle='rgba(124,58,237,.18)';g.lineWidth=.5;g.stroke();continue}
  let c=paint(l,sh);if(mode==='Solid'){let pc=null;if(M.cid&&M.pal){const ci=M.cid[f[6]];pc=ci===255?null:M.pal[ci]}else if(BD.length){const b0=f[6]*9,z=(M.p[b0+2]+M.p[b0+5]+M.p[b0+8])/3,Ly=Math.floor((z-M.mn[2])/M.dim[2]*NLB)+1;let hx=null;for(const b of BD)if(Ly>=b.layer)hx=b.hex;if(hx)pc=rgbOf(hx)}if(pc)c=[pc[0]*l,pc[1]*l,pc[2]*l]}if(mode==='Overhang Heatmap'){const o=-f[5];if(o>.707)c=[255*l,70*l,100*l];else if(o>.35)c=[255*l,170*l,60*l];else c=[120*l,220*l,170*l]}
  g.fillStyle=g.strokeStyle=`rgb(${c[0]|0},${c[1]|0},${c[2]|0})`;g.lineWidth=.6;g.fill();g.stroke()}drawDef(T)}
(function loop(){if(auto&&!drag){yaw+=.006;draw()}requestAnimationFrame(loop)})();
/* ---------- interaction ---------- */
cv.onpointerdown=e=>{drag=[e.clientX,e.clientY];auto=false;cv.setPointerCapture(e.pointerId);cv.style.cursor='grabbing'};
cv.onpointermove=e=>{if(!drag)return;yaw+=(e.clientX-drag[0])*.01;pitch=Math.max(-1.5,Math.min(1.5,pitch+(e.clientY-drag[1])*.01));drag=[e.clientX,e.clientY];draw()};
cv.onpointerup=()=>{drag=null;cv.style.cursor='grab'};cv.onwheel=e=>{e.preventDefault();zoom=Math.max(.4,Math.min(4,zoom*(e.deltaY<0?1.1:.9)));draw()};
const act='bg-primary-container text-on-primary shadow-sm',off='text-on-surface-variant';
(function(){const x=has('button','X-Ray');if(x){const c=x.cloneNode(true),w=document.createTreeWalker(c,NodeFilter.SHOW_TEXT);let nd;while(nd=w.nextNode())if(nd.nodeValue.includes('X-Ray'))nd.nodeValue='Toolpath';x.parentElement.appendChild(c)}})();
const modes=['Solid','Wireframe','X-Ray','Overhang Heatmap','Toolpath'].map(t=>[t,has('button',t)]);
modes.forEach(([t,b])=>b&&(b.onclick=()=>{if(t==='Toolpath'&&(!G||G.key!==gkey()+useSup)){toast('Slicing… 🍰');setTimeout(()=>{slice(false)},30)}mode=t;modes.forEach(([u,c])=>{if(!c)return;const on=u===t;act.split(' ').forEach(x=>c.classList.toggle(x,on));c.classList.toggle(off,!on)});draw()}));
[['Top',[0,1.5]],['Front',[0,0]],['Right',[1.57,0]],['Iso',[-.6,.55]]].forEach(([t,v])=>{const b=$$('button').find(e=>e.textContent.trim()===t);if(b)b.onclick=()=>{[yaw,pitch]=v;auto=false;draw()}});
[['Auto Center',()=>{zoom=1;yaw=-.6;pitch=.55;auto=true;toast('Centered on the bed.',1800)}],['Lay Flat',()=>layFlat()]].forEach(([t,f])=>{const b=has('button',t);if(b)b.onclick=()=>{f();draw()}});
const sc=document.getElementById('scale-range');if(sc)sc.addEventListener('input',()=>{S=sc.value/100;info()});
const zr=document.querySelector('input[orient=vertical]');if(zr){const lab=byTxt('span','480')||byTxt('p','480');zr.oninput=()=>{clip=zr.value/zr.max;if(lab)lab.textContent=zr.value;draw()}}
/* ---------- stored model files (IndexedDB) ---------- */
const b64=buf=>{let s='';const u=new Uint8Array(buf);for(let i=0;i<u.length;i+=32768)s+=String.fromCharCode.apply(null,u.subarray(i,i+32768));return btoa(s)};
const srv=fetch('/api/ping').then(r=>r.ok).catch(()=>false);
function idbPut(id,buf,name){srv.then(ok=>{if(ok)return fetch('/api/files/'+id,{method:'PUT',headers:{'X-Name':encodeURIComponent(name)},body:buf});if(buf.byteLength>1.5e6)return;try{localStorage.setItem('prf_'+id,JSON.stringify({name,d:b64(buf)}))}catch(e){}})}
function idbDel(id){try{localStorage.removeItem('prf_'+id)}catch(e){}srv.then(ok=>ok&&fetch('/api/files/'+id,{method:'DELETE'}))}
async function idbGet(id){if(await srv){try{const r=await fetch('/api/files/'+id);if(r.ok)return{name:decodeURIComponent(r.headers.get('X-Name')||'model.stl'),buf:await r.arrayBuffer()}}catch(e){}}
 try{const o=JSON.parse(localStorage.getItem('prf_'+id));return o&&{name:o.name,buf:Uint8Array.from(atob(o.d),c=>c.charCodeAt(0)).buffer}}catch(e){return null}}
/* ---------- files ---------- */
function toast(m,ms){try{window.PRsound&&PRsound.toast(m)}catch(e){}try{window.PRvoice&&PRvoice.speakToast(m)}catch(e){}const t=document.createElement('div');t.textContent=m;t.style.cssText='position:fixed;left:50%;top:84px;transform:translateX(-50%);z-index:9999;background:#fff;color:#4a2a8a;font:600 14px system-ui;padding:12px 18px;border-radius:18px;box-shadow:0 10px 30px rgba(124,58,237,.3);max-width:90vw;text-align:center';document.body.appendChild(t);setTimeout(()=>t.remove(),ms||5000)}
document.querySelectorAll('input[type=file]').forEach(i=>{if(i.id==='pr-quick-input')return;i.accept='.stl,.obj,.3mf,.STL,.OBJ,.3MF,image/*';i.onchange=()=>{const f=i.files[0];i.value='';if(f)ingestFile(f)}});
/* ---------- colours (bands by height) + imported 3MF settings ---------- */
const rgbOf=h=>{h=String(h||'').replace('#','');if(h.length===3)h=h.split('').map(c=>c+c).join('');const n=parseInt(h,16);return isFinite(n)?[n>>16&255,n>>8&255,n&255]:null};
const COL=()=>(M&&M.colours!=null)?M.colours:ST.colours;
const bandsOf=()=>{const o=[];String(COL()||'').split(/[ ,;]+/).forEach(x=>{const m=/^(\d+)(?::(#?[0-9a-fA-F]{6}|#?[0-9a-fA-F]{3}))?$/.exec(x);if(m&&+m[1]>1){let h=m[2]||'';if(h&&h[0]!=='#')h='#'+h;o.push({layer:+m[1],hex:h})}});return o.sort((a,b)=>a.layer-b.layer)};
const nlOf=()=>Math.max(1,Math.floor(M.dim[2]*S/Math.max(ST.layer||parseFloat(EST.lay)||.2,M.dim[2]*S/500)));
function bandsFromModel(m){   // stacked colours -> colour changes; colours side by side cannot be done by one nozzle
 if(!m.cid||!m.palHex)return null;const nl=Math.max(2,Math.min(400,Math.round(m.dim[2]/.2))),cnt=[];for(let i=0;i<nl;i++)cnt.push(new Map());
 if(m.n>200000)return null;const lz=z=>Math.min(nl-1,Math.max(0,Math.floor((z-m.mn[2])/m.dim[2]*nl)));
 for(let t=0;t<m.n;t++){const c=m.cid[t];if(c===255)continue;const z0=Math.min(m.p[t*9+2],m.p[t*9+5],m.p[t*9+8]),z1=Math.max(m.p[t*9+2],m.p[t*9+5],m.p[t*9+8]);for(let L=lz(z0);L<=lz(z1);L++)cnt[L].set(c,(cnt[L].get(c)||0)+1)}   // a triangle counts in every layer it spans
 let pure=0,tot=0;const dom=cnt.map(mp=>{let b=-1,bn=0,sm=0;mp.forEach((n,c)=>{sm+=n;if(n>bn){bn=n;b=c}});if(sm){tot++;if(bn/sm>=.9)pure++}return b});
 if(!tot||pure/tot<.9)return{side:true};const runs=[];dom.forEach((c,i)=>{if(c<0)return;const r=runs[runs.length-1];if(r&&r.c===c)r.n++;else runs.push({c,n:1,i})});
 const keep=runs.filter(r=>r.n>=Math.max(2,nl*.04));if(keep.length<2)return null;
 const out=[];for(let i=1;i<keep.length;i++)if(keep[i].c!==keep[i-1].c)out.push(Math.round(keep[i].i/nl*(m.dim[2]/Math.max(.2,ST.layer||.2)))+1+':'+m.palHex[keep[i].c].slice(1));
 return{str:out.join(', '),first:m.palHex[keep[0].c]}}
function applyImported(p){if(!M)return;const msg=[];
 if(p&&p.cid){M.cid=p.cid;M.pal=p.pal;M.palHex=p.palHex;const bd=bandsFromModel(M);
  if(bd&&bd.str){M.colours=bd.str;msg.push('This 3MF has stacked colours, so I added colour changes (M600 pauses) at '+bd.str.split(',').map(x=>'layer '+x.split(':')[0]).join(', ')+'.')}
  else if(bd&&bd.side)msg.push('This 3MF has colours side by side. They are shown in the preview, but one nozzle prints one colour: print the parts separately or use a multi-colour printer.')}
 if(p&&p.settings&&Object.keys(p.settings).length){ST={...ST,...p.settings};saveST();useSup=ST.supports!==false;G=null;info();const n=Object.keys(p.settings).length;
  msg.push('Applied '+n+' print setting'+(n>1?'s':'')+' from the 3MF ('+Object.keys(p.settings).map(k=>({layer:'layer height',infill:'infill',walls:'walls',nozzle:'nozzle temp',bed:'bed temp',supports:'supports',topLayers:'top layers',bottomLayers:'bottom layers',pattern:'infill pattern',adhesion:'adhesion',retract:'retraction'}[k]||k)).join(', ')+').')}
 if(msg.length)setTimeout(()=>toast(msg.join(' ')+' Check or change them in ⚙️ Slicer settings.',11000),700)}
/* ---------- slicer -> G-code + toolpath ---------- */
let G=null,useSup=true;const gkey=()=>M.name+'|'+S+'|'+M.n;
const area=p=>{let a=0;for(let i=0;i<p.length;i++){const q=p[(i+1)%p.length];a+=p[i][0]*q[1]-q[0]*p[i][1]}return a/2};
const inside=(pt,loops)=>{let c=false;for(const l of loops)for(let i=0;i<l.length;i++){const a=l[i],b=l[(i+1)%l.length];if((a[1]>pt[1])!==(b[1]>pt[1])&&pt[0]<(b[0]-a[0])*(pt[1]-a[1])/(b[1]-a[1])+a[0])c=!c}return c};
function offset(l,d,all){const n=l.length;if(n<4)return null;const nr=(a,b)=>{const x=b[0]-a[0],y=b[1]-a[1],m=Math.hypot(x,y)||1;return[y/m,-x/m]},n0=nr(l[0],l[1]),mid=[(l[0][0]+l[1][0])/2+n0[0]*.05,(l[0][1]+l[1][1])/2+n0[1]*.05],sg=inside(mid,all)?1:-1,o=[];
 for(let i=0;i<n;i++){const a=l[(i+n-1)%n],b=l[i],c=l[(i+1)%n],n1=nr(a,b),n2=nr(b,c),f=Math.min(Math.max(1+n1[0]*n2[0]+n1[1]*n2[1],.35),2);o.push([b[0]+sg*d*(n1[0]+n2[0])/f,b[1]+sg*d*(n1[1]+n2[1])/f])}return o}
function spoolWarn(){const i=window.__sliceInfo;if(i&&i.short&&!i.spoolStop)setTimeout(()=>toast('⚠ Your spool may be too small: this print needs about '+i.needG+' g and your spool has '+Math.round(i.spoolLeft)+' g. The print will NOT pause by itself (turn on the pause in Slicer settings if you want that).',9000),1200);else if(i&&i.spoolStop)setTimeout(()=>toast('⚠ Spool low: this print needs about '+i.needG+' g but your spool has '+Math.round(i.spoolLeft)+' g. A filament-change pause was added at layer '+i.spoolStop+'.',9000),1200)}
function slice(dl=true){if(!M)return;const k=S,h0=ST.layer||parseFloat(EST.lay)||.2,H=M.dim[2]*k;let h=Math.max(h0,H/500);const nl=Math.max(1,Math.floor(H/h));h=H/nl;
 const lw=.45,fa=Math.PI*.875*.875,Fo=Math.round(ST.speed*45),Fi=Math.round(ST.speed*54),Ff=Math.round(ST.speed*66),ex=h*lw/fa,cx=(M.mn[0]+M.mx[0])/2,cy=(M.mn[1]+M.mx[1])/2,z0=M.mn[2],P=M.p,n=M.n,out=['; PrintReady AI G-code (experimental, '+ST.walls+' wall'+(ST.walls>1?'s':'')+', '+(ST.pattern==='grid'?'grid':'line')+' infill, '+(ST.adhesion||'skirt')+') - '+M.name,'; layers '+nl+' x '+h.toFixed(3)+' mm','M140 S'+ST.bed,'M104 S'+ST.nozzle,'M190 S'+ST.bed,'M109 S'+ST.nozzle,'G28',...(ST.levelling?['G29 ; auto bed leveling']:[]),'G90','M82','G92 E0','M106 S0','G1 Z0.3 F1200'],lay=[];
 const CCB=bandsOf().filter(b=>b.layer<=nl),CC=new Set(CCB.map(b=>b.layer)),SPL=(()=>{try{const v=JSON.parse(localStorage.getItem('pr_spool')||'null');return v&&v.total>0?+v.left:null}catch(e){return null}})();let spoolStop=0,ccDone=0;
 let E=0,tz=new Float32Array(n*2);const V=(t,i)=>[(P[t*9+i*3]-cx)*k+128,(P[t*9+i*3+1]-cy)*k+128,(P[t*9+i*3+2]-z0)*k];
 for(let t=0;t<n;t++){const a=V(t,0)[2],b=V(t,1)[2],c=V(t,2)[2];tz[t*2]=Math.min(a,b,c);tz[t*2+1]=Math.max(a,b,c)}
 const f=(x,d=3)=>x.toFixed(d);let FM=1,PX=128,PY=128;const BL=Math.max(1,ST.bottomLayers||3),TL=Math.max(1,ST.topLayers||3),ZH=Math.max(0,ST.zhop||0),mv=(x,y,F)=>{PX=x;PY=y;return'G1 X'+f(x)+' Y'+f(y)+' E'+f(E,4)+' F'+Math.round(F*FM)};
 const SG=[];for(let L=0;L<nl;L++){const z=(L+.5)*h,sg=[];
  for(let t=0;t<n;t++){if(tz[t*2]>z||tz[t*2+1]<z)continue;const v=[V(t,0),V(t,1),V(t,2)],pt=[];
   for(let e=0;e<3;e++){const a=v[e],b=v[(e+1)%3];if((a[2]<z)!==(b[2]<z)){const q=(z-a[2])/(b[2]-a[2]);pt.push([a[0]+(b[0]-a[0])*q,a[1]+(b[1]-a[1])*q])}}
   if(pt.length===2)sg.push([pt[0],pt[1]])}SG.push(sg)}
 const gc=.8,gx0=128-M.dim[0]*k/2-2,gy0=128-M.dim[1]*k/2-2,nx=Math.ceil((M.dim[0]*k+4)/gc),ny=Math.ceil((M.dim[1]*k+4)/gc),NC=nx*ny;let SUP=null,supCells=0;
 if(useSup){const OC=SG.map(sg=>{const o=new Uint8Array(NC);for(let j=0;j<ny;j++){const y=gy0+(j+.5)*gc,xs=[];for(const[a,b]of sg)if((a[1]<=y)!==(b[1]<=y))xs.push(a[0]+(y-a[1])/(b[1]-a[1])*(b[0]-a[0]));xs.sort((u,v)=>u-v);
    for(let q=0;q+1<xs.length;q+=2){const i0=Math.max(0,Math.ceil((xs[q]-gx0)/gc-.5)),i1=Math.min(nx-1,Math.floor((xs[q+1]-gx0)/gc-.5));for(let i=i0;i<=i1;i++)o[j*nx+i]=1}}return o});
  const near=(o,i)=>{const x=i%nx,y=(i/nx)|0;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const X=x+dx,Y=y+dy;if(X>=0&&X<nx&&Y>=0&&Y<ny&&o[Y*nx+X])return true}return false};
  SUP=new Array(nl);let up=new Uint8Array(NC);const zero=new Uint8Array(NC);
  for(let L=nl-1;L>=0;L--){const o=OC[L],ab=L+1<nl?OC[L+1]:zero,cu=new Uint8Array(NC);
   for(let i=0;i<NC;i++){if(o[i])continue;if(up[i])cu[i]=1;else if(ab[i]&&!near(o,i))cu[i]=1;if(cu[i])supCells++}SUP[L]=cu;up=cu}}
 for(let L=0;L<nl;L++){const sg=SG[L],cur=[];lay.push(cur);
  if(CC.has(L+1)){const hx=(CCB.find(b=>b.layer===L+1)||{}).hex;out.push('; colour change before layer '+(L+1)+(hx?' to '+hx:''),'M117 Change filament'+(hx?' to '+hx:' (colour)'),'M600');ccDone++}
  if(ST.spoolPause===true&&SPL!==null&&!spoolStop&&E*fa/1000*1.24>=SPL){spoolStop=L+1;out.push('; spool would run out here (you said '+Math.round(SPL)+' g are left)','M117 Spool low: load more filament','M600')}
  const zz=(L+1)*h,draw1=(pts,ty,F)=>{FM=L===0?.5:1;const far=Math.hypot(pts[0][0]-PX,pts[0][1]-PY)>1.5;if(far&&ST.retract>0)out.push('G1 E'+f(E-ST.retract,4)+' F'+Math.round(ST.rspeed*60));if(far&&ZH>0)out.push('G1 Z'+f(zz+ZH)+' F1200');out.push('G0 X'+f(pts[0][0])+' Y'+f(pts[0][1])+' F6000');PX=pts[0][0];PY=pts[0][1];if(far&&ZH>0)out.push('G1 Z'+f(zz)+' F1200');if(far&&ST.retract>0)out.push('G1 E'+f(E,4)+' F'+Math.round(ST.rspeed*60));for(let j=1;j<pts.length;j++){E+=Math.hypot(pts[j][0]-pts[j-1][0],pts[j][1]-pts[j-1][1])*ex;out.push(mv(pts[j][0],pts[j][1],F));cur.push([pts[j-1][0],pts[j-1][1],pts[j][0],pts[j][1],ty])}};
  if(L===2)out.push('M106 S'+Math.round(ST.fan*2.55));out.push('G1 Z'+f((L+1)*h)+' F1200');
  const key=p=>Math.round(p[0]*400)+','+Math.round(p[1]*400),mp=new Map(),used=new Uint8Array(sg.length),loops=[],opens=[];
  sg.forEach((s,i)=>s.forEach(p=>{const q=key(p);(mp.get(q)||mp.set(q,[]).get(q)).push(i)}));
  for(let i=0;i<sg.length;i++){if(used[i])continue;used[i]=1;const path=[sg[i][0],sg[i][1]];let c0=sg[i][1];
   for(;;){const c=(mp.get(key(c0))||[]).find(j=>!used[j]);if(c===undefined)break;used[c]=1;const s=sg[c],nx=key(s[0])===key(c0)?s[1]:s[0];path.push(nx);c0=nx}
   if(path.length>3&&key(path[0])===key(path[path.length-1]))loops.push(path.slice(0,-1));else opens.push(path)}
  const outer=loops.filter(l=>!loops.some(o=>o!==l&&inside(l[0],[o])));
  if(L===0&&ST.adhesion==='brim'){out.push('; brim');outer.forEach(l=>{for(let i=4;i>=1;i--){const o=offset(l,-lw*i,loops);if(o&&o.length>3)draw1([...o,o[0]],0,Fi)}})}
  else if(L===0&&ST.adhesion!=='none'){out.push('; skirt');let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;loops.forEach(l=>l.forEach(p=>{x0=Math.min(x0,p[0]);y0=Math.min(y0,p[1]);x1=Math.max(x1,p[0]);y1=Math.max(y1,p[1])}));
   if(x1>x0)for(let i=1;i>=0;i--){const m=4+i*lw;draw1([[x0-m,y0-m],[x1+m,y0-m],[x1+m,y1+m],[x0-m,y1+m],[x0-m,y0-m]],0,Fi)}}
  const todo=loops.slice(),ord=[];let cp=[PX,PY];while(todo.length){let bi=0,bd=1e18;todo.forEach((l,i)=>l.forEach(p=>{const d=(p[0]-cp[0])**2+(p[1]-cp[1])**2;if(d<bd){bd=d;bi=i}}));const l=todo.splice(bi,1)[0];let bj=0;bd=1e18;l.forEach((p,j)=>{const d=(p[0]-cp[0])**2+(p[1]-cp[1])**2;if(d<bd){bd=d;bj=j}});const r=l.slice(bj).concat(l.slice(0,bj));ord.push(r);cp=r[0]}   // nearest loop first, start at its nearest corner
  ord.forEach(l=>{const ws=[[l,Fo]];if(Math.abs(area(l))>6){for(let w=1;w<ST.walls;w++){const o=offset(l,lw*w,loops);if(!o||!inside(o[0],loops))break;ws.push([o,Fi])}}
   if(ST.outerLast!==false)ws.reverse();ws.forEach(([q,F])=>draw1([...q,q[0]],0,F))});
  opens.forEach(p=>draw1(p,0,Fo));
  const solid=L<BL||L>=nl-TL,dens=solid?1:ST.infill/100,grid=ST.pattern==='grid'&&!solid,reg=[];
  loops.forEach(l=>{const o=offset(l,lw*(ST.walls-.5),loops);if(o&&inside(o[0],loops))reg.push(o)});
  const fillDir=(sw,sp)=>{const seg=[];reg.forEach(l=>l.forEach((p,i)=>{const q=l[(i+1)%l.length];seg.push(sw?[[p[1],p[0]],[q[1],q[0]]]:[p,q])}));
   if(seg.length){let lo=1e9,hi=-1e9;seg.forEach(s=>s.forEach(p=>{lo=Math.min(lo,p[1]);hi=Math.max(hi,p[1])}));let dir=1;
    for(let y=lo+sp/2;y<hi;y+=sp){const xs=[];seg.forEach(s=>{const[a,b]=s;if((a[1]<=y)!==(b[1]<=y))xs.push(a[0]+(y-a[1])/(b[1]-a[1])*(b[0]-a[0]))});xs.sort((u,v)=>u-v);
     const pr=[];for(let i=0;i+1<xs.length;i+=2)if(xs[i+1]-xs[i]>.8)pr.push([xs[i],xs[i+1]]);if(dir<0)pr.reverse();
     pr.forEach(([x1,x2])=>{const A=dir>0?x1:x2,B=dir>0?x2:x1;draw1([sw?[y,A]:[A,y],sw?[y,B]:[B,y]],1,Ff)});dir=-dir}}};
  if(dens>0){if(grid){fillDir(0,lw/dens*2);fillDir(1,lw/dens*2)}else fillDir(L%2,lw/dens)}
  if(SUP){const cu=SUP[L];let dr=1;for(let j=0;j<ny;j+=3){const y=gy0+(j+.5)*gc,runs=[];let i=0;
    while(i<nx){if(cu[j*nx+i]){let i0=i;while(i<nx&&cu[j*nx+i])i++;if(i-i0>=2)runs.push([gx0+i0*gc+.15,gx0+i*gc-.15])}else i++}
    if(dr<0)runs.reverse();runs.forEach(([x1,x2])=>{draw1(dr>0?[[x1,y],[x2,y]]:[[x2,y],[x1,y]],2,Ff)});dr=-dr}}}
 out.push('G1 Z'+f(H+10)+' F1200','M107','M104 S0','M140 S0','M84','; end - filament used approx '+f(E*fa/1000*1.24,1)+' g');
 G={key:gkey()+useSup,lay,h,nl,cx,cy,z0,k};window.__sliceInfo={levelling:!!ST.levelling,colourChanges:ccDone,spoolStop,needG:+(E*fa/1000*1.24).toFixed(1),spoolLeft:SPL,short:SPL!==null&&E*fa/1000*1.24>SPL};
 try{idbPut(1,new TextEncoder().encode(out.join('\n')),M.name.replace(/\.[^.]+$/,'')+'.gcode')}catch(e){}   // lets the Printer Simulator play this G-code
 if(dl){const blob=new Blob([out.join('\n')],{type:'text/plain'}),a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=M.name.replace(/\.[^.]+$/,'')+'.gcode';document.body.appendChild(a);a.click();a.remove();
  toast('G-code ready: '+nl+' layers, '+out.length.toLocaleString()+' lines ('+ST.walls+' wall'+(ST.walls>1?'s':'')+(ST.pattern==='grid'?', grid infill':'')+(supCells?', supports '+supCells+' cells':', no supports needed')+(ST.levelling?', auto bed leveling':'')+(ccDone?', '+ccDone+' colour change'+(ccDone>1?'s':''):'')+'). '+(spoolStop?'⚠ Your spool would run out at layer '+spoolStop+' ('+window.__sliceInfo.needG+' g needed, '+Math.round(SPL)+' g left): a filament-change pause was added. ':(window.__sliceInfo.short?'⚠ Your spool may be too small ('+window.__sliceInfo.needG+' g needed, '+Math.round(SPL)+' g left). ':''))+'Experimental - preview it in the Toolpath view or a G-code viewer first! 🖨️',spoolStop?9000:undefined)}
 window.__gcode=out;draw()}
function drawPath(T){const n=Math.max(1,Math.round(clip*G.nl));g.lineCap='round';
 [[0,'rgba(124,58,237,.95)'],[1,'rgba(255,110,170,.7)'],[2,'rgba(16,185,129,.85)']].forEach(([ty,col])=>{g.beginPath();for(let L=0;L<n;L++){const zz=(L+1)*G.h/G.k+G.z0;for(const s of G.lay[L]){if(s[4]!==ty)continue;const a=T((s[0]-128)/G.k+G.cx,(s[1]-128)/G.k+G.cy,zz),b=T((s[2]-128)/G.k+G.cx,(s[3]-128)/G.k+G.cy,zz);g.moveTo(a[0],a[1]);g.lineTo(b[0],b[1])}}g.strokeStyle=col;g.lineWidth=Math.max(1,Math.min(W,H)*.0035);g.stroke()})}
const jb=has('a','Jump to Slicer');if(jb){const w=document.createTreeWalker(jb,NodeFilter.SHOW_TEXT);let nd;while(nd=w.nextNode())if(nd.nodeValue.includes('Jump to Slicer'))nd.nodeValue='Export G-code (basic)';jb.onclick=e=>{e.preventDefault();slice()}}
/* ---------- print report ---------- */
function analyze(){let oh=0,bad=0,tot=0;const q=v=>Math.round(v*1e3),E=new Map();
 for(let t=0;t<M.n;t++){if(M.nm[t*3+2]<-.707&&M.p[t*9+2]>M.mn[2]+.5)oh++;if(M.n<150000){const V=[0,1,2].map(i=>q(M.p[t*9+i*3])+','+q(M.p[t*9+i*3+1])+','+q(M.p[t*9+i*3+2]));for(let i=0;i<3;i++){const a=V[i],b=V[(i+1)%3],kk=a<b?a+'|'+b:b+'|'+a;E.set(kk,(E.get(kk)||0)+1)}}}
 E.forEach(c=>{tot++;if(c!==2)bad++});const ohp=oh/M.n*100,man=tot?100-bad/tot*100:100;return{bad,ohp,man,score:Math.max(0,Math.round(100-ohp*.6-(100-man)*.8))}}
function report(){if(!M)return;const A=analyze(),esc=x=>String(x).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])),keep=[mode,auto];auto=false;
 mode='Solid';draw();const i1=cv.toDataURL('image/png');mode='Overhang Heatmap';draw();const i2=cv.toDataURL('image/png');mode=keep[0];auto=keep[1];draw();
 const d=M.dim.map(v=>(v*S).toFixed(1)),vol=(M.vol*S**3).toFixed(1),tips=[];
 if(A.ohp>10)tips.push('About '+A.ohp.toFixed(0)+'% of the surface overhangs more than 45°. Turn on tree supports or reorient the model.');else tips.push('Overhangs are low ('+A.ohp.toFixed(1)+'%). Supports are probably not needed.');
 if(A.bad>0)tips.push(A.bad+' open or non-manifold edges found. Repair the mesh (for example in Meshmixer or 3D Builder) before slicing.');else tips.push('The mesh is watertight - no open edges found.');
 tips.push('Recommended layer height: '+(EST.lay||'0.2mm')+'. Estimated print time '+(EST.time||'-')+' using '+(EST.fil||'-')+'.');
 const verdict=A.score>=90?['Ready to print','#0a8f5a']:A.score>=70?['Printable with care','#c27a00']:['Needs fixing first','#c0392b'];
 const w=window.open('','_blank');if(!w){toast('Please allow pop-ups to open the report');return}
 w.document.write(`<!doctype html><meta charset="utf-8"><title>PrintReady report - ${esc(M.name)}</title><style>
 body{font:15px/1.5 system-ui,sans-serif;color:#2a1659;margin:0;padding:32px;background:#fff}h1{margin:0;font-size:28px;color:#7c3aed}.sub{color:#7a6a99;margin-bottom:20px}
 .imgs{display:flex;gap:16px}.imgs figure{flex:1;margin:0;text-align:center;font-size:12px;color:#7a6a99}.imgs img{width:100%;border-radius:16px;background:#f1e9ff}
 table{width:100%;border-collapse:collapse;margin:20px 0}td{padding:9px 12px;border-bottom:1px solid #eadfff}td:first-child{color:#7a6a99;width:42%}
 .badge{display:inline-block;padding:6px 16px;border-radius:999px;color:#fff;font-weight:700;background:${verdict[1]}}li{margin:6px 0}.foot{margin-top:24px;font-size:12px;color:#9a8cb8}
 @media print{body{padding:12px}}</style>
 <h1>PrintReady AI Report</h1><div class="sub">${esc(M.name)} • ${new Date().toLocaleDateString()}</div>
 <p><span class="badge">${verdict[0]} • ${A.score}/100</span></p>
 <div class="imgs"><figure><img src="${i1}"><br>Solid view</figure><figure><img src="${i2}"><br>Overhang heatmap (red = needs support)</figure></div>
 <table><tr><td>Dimensions (W × D × H)</td><td>${d.join(' × ')} mm</td></tr><tr><td>Volume</td><td>${vol} cm³</td></tr><tr><td>Triangles</td><td>${M.n.toLocaleString()}</td></tr>
 <tr><td>Scale</td><td>${(S*100).toFixed(0)}%</td></tr><tr><td>Slicer settings</td><td>${ST.infill}% infill · ${ST.walls} wall${ST.walls>1?'s':''} · ${ST.nozzle}°C nozzle / ${ST.bed}°C bed · ${ST.speed} mm/s · fan ${ST.fan}% · ${matchMat(ST)}</td></tr><tr><td>Layer height</td><td>${esc(EST.lay||'-')}</td></tr><tr><td>Estimated print time</td><td>${esc(EST.time||'-')}</td></tr><tr><td>Filament</td><td>${esc(EST.fil||'-')}</td></tr>
 <tr><td>Overhang faces</td><td>${A.ohp.toFixed(1)}%</td></tr><tr><td>Manifold edges</td><td>${A.man.toFixed(1)}% (${A.bad} open)</td></tr></table>
 <h3>Advice</h3><ul>${tips.map(t=>'<li>'+esc(t)+'</li>').join('')}</ul>
 <div class="foot">Estimates only - generated in your browser by PrintReady AI. Always preview the sliced file before printing.</div>
 <script>setTimeout(function(){print()},500)<\/script>`);w.document.close()}
(function(){const a=has('a','Export G-code');if(!a)return;const r=a.cloneNode(true),w=document.createTreeWalker(r,NodeFilter.SHOW_TEXT);let nd;while(nd=w.nextNode())if(nd.nodeValue.includes('Export G-code'))nd.nodeValue='Print report (PDF)';
 const ic=r.querySelector('.material-symbols-outlined');if(ic)ic.textContent='picture_as_pdf';r.onclick=e=>{e.preventDefault();report()};a.parentElement.appendChild(r)})();
(function(){const a=has('a','Print report');if(!a)return;const r=a.cloneNode(true),w=document.createTreeWalker(r,NodeFilter.SHOW_TEXT);let nd,tx;while(nd=w.nextNode())if(nd.nodeValue.includes('Print report')){tx=nd;nd.nodeValue='Supports: ON 🌳'}
 const ic=r.querySelector('.material-symbols-outlined');if(ic)ic.textContent='forest';r.onclick=e=>{e.preventDefault();useSup=!useSup;ST.supports=useSup;saveST();tx.nodeValue='Supports: '+(useSup?'ON 🌳':'OFF');if(mode==='Toolpath'&&M)slice(false);toast('Supports '+(useSup?'on - overhangs get support lines':'off'))};a.parentElement.appendChild(r)})();
/* ---------- send to printer: slice, upload, start, and watch it in the 3D simulator ---------- */
function sendDialog(list,nm,profs){return new Promise(res=>{
 const esc=x=>String(x).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
 const o=document.createElement('div');o.setAttribute('role','dialog');o.setAttribute('aria-modal','true');o.setAttribute('aria-label','Send to printer');
 o.style.cssText='position:fixed;inset:0;z-index:100000;background:rgba(20,10,40,.55);display:flex;align-items:center;justify-content:center;padding:14px';
 const vps=list.filter(p=>p.virtual),real=list.filter(p=>!p.virtual);let last='';try{last=localStorage.getItem('pr_send_to')||''}catch(e){}
 const sel=vps.find(p=>p.id===last)||vps[0]||null,dims=M.dim.map(v=>v*S);
 const row=(id,label,sub,warn,checked)=>'<label style="display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border:1px solid #e0d3fa;border-radius:14px;margin:6px 0;cursor:pointer"><input type="radio" name="sp" value="'+esc(id)+'"'+(checked?' checked':'')+' style="margin-top:3px"><span><b>'+esc(label)+'</b><br><small style="color:#7a6a99">'+esc(sub)+'</small>'+(warn?'<br><small style="color:#c0334d;font-weight:700">'+esc(warn)+'</small>':'')+'</span></label>';
 const PF=profs||[],modelBox=()=>PF.length?'<div style="margin:-2px 0 8px 34px"><label style="display:block;color:#7a6a99;font-size:12px">Printer model for the new printer</label><select class="sp-model" style="width:100%;padding:7px 9px;border:1px solid #e0d3fa;border-radius:10px;font:600 13px system-ui;margin-top:3px">'+PF.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name)+' · bed '+p.W+' × '+p.D+' × '+p.H+' mm</option>').join('')+'</select><div class="sp-fit" style="color:#c0334d;font-size:12px;margin-top:3px"></div></div>':'';
 const fit=p=>p.bed&&(dims[0]>p.bed[0]+.01||dims[1]>p.bed[1]+.01||dims[2]>p.bed[2]+.01)?'⚠ This model ('+dims.map(v=>v.toFixed(0)).join(' × ')+' mm) is bigger than this printer\'s bed ('+p.bed.join(' × ')+' mm).':'';
 o.innerHTML='<div style="background:#fff;color:#2a2340;border-radius:22px;max-width:460px;width:100%;max-height:92vh;overflow:auto;padding:20px 22px;box-shadow:0 24px 60px rgba(0,0,0,.4);font:500 13px/1.5 system-ui,sans-serif"><h3 style="margin:0 0 2px;font:700 18px system-ui">Send to printer 🖨️</h3><div style="color:#7a6a99;margin-bottom:8px">'+esc(nm)+' · '+dims.map(v=>v.toFixed(1)).join(' × ')+' mm</div><div>'
  +vps.map(p=>row(p.id,'Virtual · '+p.name,'3D simulator · bed '+p.bed.join(' × ')+' mm',fit(p),sel&&p.id===sel.id)).join('')
  +real.map(p=>row(p.id,p.name,p.type==='moonraker'?'Klipper / Moonraker printer':'OctoPrint printer','',false)).join('')
  +row('new','＋ New virtual printer',PF.length?'Choose the printer model below · 3D simulator in your browser':'Ender-3 style 220 · 3D simulator in your browser','',!sel)+modelBox()
  +'</div><label style="display:flex;gap:8px;margin:10px 0 2px"><input type="checkbox" class="sp-start"> Start printing now</label><label style="display:flex;gap:8px;margin:2px 0"><input type="checkbox" class="sp-open"> Open the 3D printer simulator</label><div class="sp-note" style="color:#7a6a99;font-size:12px;margin:6px 0 12px"></div><div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="sp-x" style="border:1px solid #e0d3fa;background:#fff;border-radius:99px;padding:9px 16px;font:700 13px system-ui;cursor:pointer;color:#5a00c6">Cancel</button><button type="button" class="sp-ok" style="border:0;border-radius:99px;padding:9px 20px;font:700 13px system-ui;cursor:pointer;color:#fff;background:linear-gradient(90deg,#7c3aed,#ec4899)">Send</button></div></div>';
 document.body.appendChild(o);
 const st=o.querySelector('.sp-start'),op=o.querySelector('.sp-open'),nt=o.querySelector('.sp-note'),cur=()=>{const r=o.querySelector('input[name=sp]:checked');return r?r.value:''};
 const isV=id=>id==='new'||vps.some(p=>p.id===id);
 const defaults=()=>{const v=isV(cur());st.checked=v;op.checked=v;nt.textContent=v?'The print runs on a virtual printer, so it is safe to start straight away.':'A real printer asks for a final confirmation before it starts.'};
 o.querySelectorAll('input[name=sp]').forEach(r=>r.onchange=defaults);defaults();
 const ms=o.querySelector('.sp-model'),fz=o.querySelector('.sp-fit'),fits=p=>!(dims[0]>p.W+.01||dims[1]>p.D+.01||dims[2]>p.H+.01);
 const mfit=()=>{const p=PF.find(x=>x.id===(ms&&ms.value));if(fz)fz.textContent=p&&!fits(p)?'⚠ This model ('+dims.map(v=>v.toFixed(0)).join(' × ')+' mm) is bigger than this printer\'s bed.':''};
 if(ms){const f0=PF.find(fits);if(f0)ms.value=f0.id;ms.onchange=()=>{const nr=o.querySelector('input[name=sp][value=new]');if(nr){nr.checked=true;defaults()}mfit()};mfit()}
 const kd=e=>{if(e.key==='Escape')done(null)};document.addEventListener('keydown',kd);
 const done=v=>{o.remove();document.removeEventListener('keydown',kd);res(v)};
 o.querySelector('.sp-x').onclick=()=>done(null);o.onclick=e=>{if(e.target===o)done(null)};
 o.querySelector('.sp-ok').onclick=()=>{const id=cur();if(id)done({id,start:st.checked,open:op.checked,profile:ms?ms.value:'ender220'})};
 const f=o.querySelector('input[name=sp]:checked')||o.querySelector('input');if(f)f.focus()})}
async function sendPrinter(){if(!M)return;if(!(await srv))return toast('Sending to a printer needs the local server - run python backend/server.py');
 let list=[];try{list=await fetch('/api/printers').then(r=>r.json())}catch(e){}
 const name=M.name.replace(/\.[^.]+$/,'')+'.gcode',pick=await sendDialog(list,name,await fetch('/api/virtual-printers').then(r=>r.json()).then(j=>j.profiles||[]).catch(()=>[]));if(!pick)return;
 slice(false);toast('Sending… 📤');spoolWarn();
 try{let p;
  if(pick.id==='new'){const r=await fetch('/api/virtual-printers',{method:'POST',body:JSON.stringify({profile:pick.profile||'ender220',speed:10})}),j=await r.json();if(!r.ok)return toast(j.error||'Could not create a virtual printer');p=j}
  else p=list.find(x=>x.id===pick.id);
  if(!p)return toast('That printer is no longer available');
  const dx=p.bed?p.bed[0]/2-128:0,dy=p.bed?p.bed[1]/2-128:0,lines=(!dx&&!dy)?window.__gcode:window.__gcode.map(l=>/^G[01] /.test(l)?l.replace(/X(-?[\d.]+)/,(m,v)=>'X'+(+v+dx).toFixed(2)).replace(/Y(-?[\d.]+)/,(m,v)=>'Y'+(+v+dy).toFixed(2)):l);   // the slicer centres on a 256 mm bed; shift to this printer's bed centre
  const r=await fetch('/api/printers/'+p.id+'/print?name='+encodeURIComponent(name)+'&start=0',{method:'POST',body:new Blob([lines.join('\n')])}),j=await r.json();
  if(!r.ok)return toast('Upload failed: '+(j.error||r.status));
  try{localStorage.setItem('pr_send_to',p.id)}catch(e){}
  let started=false;
  if(pick.start){if(!p.virtual&&!confirm('Uploaded '+name+' to '+p.name+' ✅\n\nStart printing NOW?\n\nOnly press OK if the bed is clear, filament is loaded and you have checked the toolpath.\nCancel = keep the file on the printer without starting.'))toast('Uploaded to '+p.name+' ✨ Start it from your printer when ready.');
   else{const r2=await fetch('/api/printers/'+p.id+'/start?name='+encodeURIComponent(name),{method:'POST'}),j2=await r2.json();started=r2.ok;if(!r2.ok)toast('Not started: '+(j2.error||r2.status))}}
  if(pick.open){toast((started?'Print started on ':'Uploaded to ')+p.name+' 🚀 Opening the 3D simulator…');setTimeout(()=>{location.href='simulator.html#printer='+p.id},700)}
  else if(started)toast('Print started on '+p.name+' 🚀');else if(!pick.start)toast('Uploaded to '+p.name+' ✨')}
 catch(e){toast('Upload failed: '+e.message)}}
const sendFab=document.createElement('button');sendFab.id='send-fab';sendFab.type='button';sendFab.textContent='🖨️ Send to printer';sendFab.setAttribute('aria-label','Send this model to a printer');
sendFab.style.cssText='position:absolute;left:50%;bottom:16px;transform:translateX(-50%);z-index:30;display:none;max-width:calc(100% - 24px);border:0;border-radius:999px;padding:12px 24px;font:700 14px system-ui,sans-serif;color:#fff;background:linear-gradient(90deg,#7c3aed,#ec4899);box-shadow:0 10px 26px rgba(124,58,237,.45);cursor:pointer';
sendFab.onclick=sendPrinter;root.appendChild(sendFab);
const arFab=document.createElement('button');arFab.id='ar-fab';arFab.type='button';arFab.textContent='📱 View in AR';arFab.setAttribute('aria-label','View this model in augmented reality on your phone');arFab.style.display=sendFab.style.display;arFab.onclick=()=>openAR();root.appendChild(arFab);
const stlFab=document.createElement('button');stlFab.id='stl-fab';stlFab.type='button';stlFab.textContent='⬇ Download STL';stlFab.setAttribute('aria-label','Download this model as an STL file, with repairs and scale included');stlFab.style.display=sendFab.style.display;stlFab.onclick=()=>downloadSTL();root.appendChild(stlFab);
if(window.MutationObserver)new MutationObserver(()=>{const d=M&&M.size?sendFab.style.display:'none';arFab.style.display=d;stlFab.style.display=d}).observe(sendFab,{attributes:true,attributeFilter:['style']});   // shown exactly when a model is loaded
(function(){const a=has('a','Export G-code');if(!a)return;const r=a.cloneNode(true),w=document.createTreeWalker(r,NodeFilter.SHOW_TEXT);let nd;while(nd=w.nextNode())if(nd.nodeValue.includes('Export G-code'))nd.nodeValue='Send to printer 🖨️';
 const ic=r.querySelector('.material-symbols-outlined');if(ic)ic.textContent='send';r.onclick=e=>{e.preventDefault();sendPrinter()};a.parentElement.appendChild(r)})();
/* ---------- real file card, session and assistant status (no fixed demo values) ---------- */
(function(){const $=i=>document.getElementById(i),t0=new Date();
 const sz=b=>b>=1048576?(b/1048576).toFixed(1)+' MB':b>=1024?Math.round(b/1024)+' KB':b+' B';
 function paint(){const nm=$('lv-fname'),sub=$('lv-fsub'),bd=$('lv-fbadge');
  if(nm&&sub&&bd){if(!M){nm.textContent='No model loaded';sub.textContent='Drop a file or use the built-in model';bd.textContent='No mesh'}
   else{const fmt=(M.name.split('.').pop()||'').toUpperCase().replace(/\s.*/,''),bad=DFX&&DFX.issues?DFX.issues.length:0;nm.textContent=M.name;
    sub.textContent=(M.size?sz(M.size)+' • ':'built in • ')+(fmt||'mesh')+' • '+M.n.toLocaleString()+' triangles'+(DFX&&DFX.on?(bad?' • '+bad+' issue'+(bad>1?'s':''):' • Watertight'):'');
    bd.textContent=!M.size?'Built-in':DFX&&DFX.big?'Large file':DFX&&DFX.on?(bad?'Needs repair':'Valid mesh'):'Checking…'}}
  const as=$('lv-assist');if(as)as.textContent=M?(DFX&&DFX.on&&DFX.issues&&DFX.issues.length?'Mesh needs a look':'Model loaded'):'Waiting for a model';
  const se=$('lv-session');if(se)se.textContent='Session started '+t0.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}
 paint();setInterval(paint,800)})();
/* ---------- print queue: add this model, or a whole batch ---------- */
async function queuePost(name,lines,target){
 const r=await fetch('/api/queue?name='+encodeURIComponent(name)+'&printer='+encodeURIComponent(target||'any'),{method:'POST',body:new Blob([lines.join('\n')])});let j={};try{j=await r.json()}catch(e){}
 if(!r.ok)throw new Error(j.error||'The queue refused this file');return j}
async function queueDialog(title,intro,withFiles){
 let list=[];try{list=await fetch('/api/printers').then(r=>r.json())}catch(e){}
 return new Promise(res=>{const m=document.createElement('div');m.className='pf-modal';
  m.innerHTML='<div class="pf-form" role="dialog"><h3></h3><p class="pf-note"></p>'+(withFiles?'<label>Models<input id="qd-files" type="file" accept=".stl,.obj,.3mf" multiple></label>':'')+'<label>Send to<select id="qd-target"><option value="any">Any free printer</option></select></label><div class="pf-err" id="qd-err"></div><div class="pf-btns"><button data-x>Cancel</button><button class="pri" data-ok>Add to queue</button></div></div>';
  m.querySelector('h3').textContent=title;m.querySelector('.pf-note').textContent=intro;const sel=m.querySelector('#qd-target');
  list.forEach(p=>{const o=document.createElement('option');o.value=p.id;o.textContent=p.name;sel.appendChild(o)});
  const done=v=>{m.remove();res(v)};m.querySelector('[data-x]').onclick=()=>done(null);m.addEventListener('mousedown',e=>{if(e.target===m)done(null)});
  m.querySelector('[data-ok]').onclick=()=>{const fs=withFiles?[...m.querySelector('#qd-files').files]:null;if(withFiles&&!fs.length){m.querySelector('#qd-err').textContent='Choose one or more STL, OBJ or 3MF files.';return}done({target:sel.value,files:fs})};
  document.body.appendChild(m)})}
async function queueCurrent(){if(!M)return;if(!(await srv))return toast('The print queue needs the local server - run python backend/server.py');
 const pick=await queueDialog('Add to print queue','This slices the model now (experimental slicer) and the next free printer starts it.',false);if(!pick)return;
 try{slice(false);spoolWarn();const j=await queuePost(M.name.replace(/\.[^.]+$/,'')+'.gcode',window.__gcode,pick.target);toast('Added to the queue ✅ (job #'+j.id+'). Watch it on the Dashboard.')}catch(e){toast(e.message||'Could not add to the queue')}}
async function batchQueue(){if(!(await srv))return toast('The print queue needs the local server - run python backend/server.py');
 const pick=await queueDialog('Batch slicing','Slices each model one after another with your current settings and adds it to the queue. The last model stays open in the viewer.',true);if(!pick)return;
 let ok=0;const bad=[];
 for(const f of pick.files){toast('Slicing '+f.name+' ('+(ok+bad.length+1)+'/'+pick.files.length+')…');await new Promise(r=>setTimeout(r,30));
  try{if(f.size>MAXB)throw new Error('over 250 MB');const p=await parseAny(await f.arrayBuffer(),f.name);if(!p||!p.length)throw new Error('empty file');
   S=1;if(sc){sc.value=100;const i=document.getElementById('scale-indicator');if(i)i.textContent='100.0% Uniform'}
   setMesh(p,f.name,f.size);slice(false);await queuePost(f.name.replace(/\.[^.]+$/,'')+'.gcode',window.__gcode,pick.target);ok++}
  catch(e){bad.push(f.name+' ('+(e.kind==='cad'?'CAD file, export as STL':e.kind==='type'?'unsupported type':e.message||'failed')+')')}}
 toast((ok?ok+' model'+(ok>1?'s':'')+' added to the queue ✅':'Nothing was added')+(bad.length?'. Skipped: '+bad.join(', '):''),bad.length?9000:5000)}
(function(){const a=has('a','Export G-code');if(!a)return;[['Add to queue ➕','playlist_add',queueCurrent],['Batch to queue 🗂️','library_add',batchQueue]].forEach(([t,ic,fn])=>{const r=a.cloneNode(true),w=document.createTreeWalker(r,NodeFilter.SHOW_TEXT);let nd;while(nd=w.nextNode())if(nd.nodeValue.includes('Export G-code'))nd.nodeValue=t;
  const i=r.querySelector('.material-symbols-outlined');if(i)i.textContent=ic;r.id=fn===batchQueue?'batch-link':'queue-link';r.onclick=e=>{e.preventDefault();fn()};a.parentElement.appendChild(r)})})();
if(/#batch/.test(location.hash))setTimeout(batchQueue,400);window.addEventListener('hashchange',()=>{if(/#batch/.test(location.hash))batchQueue()});
/* ---------- filament colours + AR ---------- */
const hex2=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16));
function paint(l,sh){const b=hex2(CL.hex);let k=l,add=0;
 switch(CL.fin){case 'Silk':k=Math.pow(l,.8);add=Math.pow(sh,10)*150;break;case 'Metallic':k=l*.8;add=Math.pow(sh,5)*170;break;case 'Glow':k=.62+.38*l;add=45;break;case 'Translucent':k=.55+.45*l;break}
 return b.map(v=>Math.min(255,v*k+add))}
const PAL=[['Pastel pink','#ff9ec7'],['Lavender','#b79cff'],['Mint','#7de0b0'],['Sky blue','#7bc8ff'],['Butter yellow','#ffe27a'],['Peach','#ffb38a'],['White','#f4f4f6'],['Black','#2b2b33'],['Red','#e5383b'],['Orange','#ff8c42'],['Green','#3fa34d'],['Blue','#2f6fe4'],['Silk gold','#d4af37','Silk'],['Silver metal','#b8bcc6','Metallic'],['Glow green','#9dff9d','Glow'],['Clear blue','#8fd3ff','Translucent']],FIN=['Matte','Silk','Metallic','Translucent','Glow'];
const saveCL=()=>{try{localStorage.setItem('pr_color',JSON.stringify(CL))}catch(e){}};
const sizeText=()=>M.dim.map(v=>(v*S).toFixed(1)).join(' × ')+' mm';
function buildGLB(uf=1){const n0=M.n,k=S*uf/1000,P=M.p,flip=M.sv<0,cx=(M.mn[0]+M.mx[0])/2,cy=(M.mn[1]+M.mx[1])/2,z0=M.mn[2],pos=new Float32Array(n0*9),nor=new Float32Array(n0*9),mn=[1e9,1e9,1e9],mx=[-1e9,-1e9,-1e9];let n=0,bad=0;
 // model is Z-up in file units; glTF is Y-up in metres. (X,Y,Z) -> (X,Z,-Y) is a pure rotation, so winding is preserved.
 for(let t=0;t<n0;t++){const b=t*9,V=[];for(let v=0;v<3;v++)V.push([(P[b+v*3]-cx)*k,(P[b+v*3+2]-z0)*k,-(P[b+v*3+1]-cy)*k]);
  if(flip){const x=V[1];V[1]=V[2];V[2]=x}   // inside-out model: reverse the faces so they point outwards
  const ux=V[1][0]-V[0][0],uy=V[1][1]-V[0][1],uz=V[1][2]-V[0][2],wx=V[2][0]-V[0][0],wy=V[2][1]-V[0][1],wz=V[2][2]-V[0][2];
  let nx=uy*wz-uz*wy,ny=uz*wx-ux*wz,nz=ux*wy-uy*wx;const l=Math.hypot(nx,ny,nz);if(!(l>1e-12)){bad++;continue}   // zero-area triangles would have invalid normals
  nx/=l;ny/=l;nz/=l;
  for(let v=0;v<3;v++){const o=n*9+v*3;pos[o]=V[v][0];pos[o+1]=V[v][1];pos[o+2]=V[v][2];nor[o]=nx;nor[o+1]=ny;nor[o+2]=nz;for(let q=0;q<3;q++){if(V[v][q]<mn[q])mn[q]=V[v][q];if(V[v][q]>mx[q])mx[q]=V[v][q]}}
  n++}
 if(!n)return null;const dim=[(mx[0]-mn[0])*1000,(mx[1]-mn[1])*1000,(mx[2]-mn[2])*1000];   // width, height, depth in mm (glTF axes)
 const c=hex2(CL.hex).map(v=>+Math.pow(v/255,2.2).toFixed(4)),F=CL.fin,pbr={baseColorFactor:[c[0],c[1],c[2],F==='Translucent'?.72:1],metallicFactor:F==='Metallic'?1:F==='Silk'?.55:0,roughnessFactor:F==='Metallic'?.35:F==='Silk'?.3:F==='Translucent'?.2:F==='Glow'?.6:.85},
  mat={name:CL.name+' '+F,pbrMetallicRoughness:pbr,doubleSided:true};if(F==='Translucent')mat.alphaMode='BLEND';if(F==='Glow')mat.emissiveFactor=c.map(v=>+(v*.7).toFixed(4));
 const json={asset:{version:'2.0',generator:'PrintReady AI',extras:{units:'metres',sizeMm:dim.map(v=>+v.toFixed(3)),trianglesKept:n,trianglesDropped:bad,reversedWinding:flip}},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0,name:M.name}],meshes:[{primitives:[{attributes:{POSITION:0,NORMAL:1},material:0,mode:4}]}],materials:[mat],
  accessors:[{bufferView:0,componentType:5126,count:n*3,type:'VEC3',min:mn,max:mx},{bufferView:1,componentType:5126,count:n*3,type:'VEC3'}],bufferViews:[{buffer:0,byteOffset:0,byteLength:n*36,target:34962},{buffer:0,byteOffset:n*36,byteLength:n*36,target:34962}],buffers:[{byteLength:n*72}]};
 let js=new TextEncoder().encode(JSON.stringify(json));const pad=(4-js.length%4)%4;if(pad){const t=new Uint8Array(js.length+pad).fill(32);t.set(js);js=t}
 const bin=new Uint8Array(n*72);bin.set(new Uint8Array(pos.buffer,0,n*36),0);bin.set(new Uint8Array(nor.buffer,0,n*36),n*36);
 const h=new DataView(new ArrayBuffer(12+8)),total=12+8+js.length+8+bin.length;h.setUint32(0,0x46546C67,true);h.setUint32(4,2,true);h.setUint32(8,total,true);h.setUint32(12,js.length,true);h.setUint32(16,0x4E4F534A,true);
 const h2=new DataView(new ArrayBuffer(8));h2.setUint32(0,bin.length,true);h2.setUint32(4,0x004E4942,true);return{blob:new Blob([h.buffer,js,h2.buffer,bin],{type:'model/gltf-binary'}),n,bad,flipped:flip,dim}}
let mvLoad=null;function loadMV(){if(window.customElements&&customElements.get('model-viewer'))return Promise.resolve(true);if(mvLoad)return mvLoad;
 mvLoad=new Promise(res=>{const sc=document.createElement('script');sc.type='module';sc.src='https://ajax.googleapis.com/ajax/libs/model-viewer/3.5.0/model-viewer.min.js';sc.onerror=()=>res(false);document.head.appendChild(sc);setTimeout(()=>res(!!customElements.get('model-viewer')),9000);customElements.whenDefined('model-viewer').then(()=>res(true))});return mvLoad}
const arUnits=[['mm',1],['cm',10],['inches',25.4],['metres',1000]];
async function arExport(uf){const g=buildGLB(uf);if(!g)return null;let info=null;
 if(await srv){try{const r=await fetch('/api/ar',{method:'PUT',headers:{'X-Meta':encodeURIComponent(JSON.stringify({name:M.name,size:g.dim[0].toFixed(1)+' × '+g.dim[2].toFixed(1)+' × '+g.dim[1].toFixed(1)+' mm',color:CL.name+' - '+CL.fin,dim:g.dim.map(v=>+v.toFixed(3))}))},body:g.blob});if(r.ok)info=await r.json()}catch(e){}}
 return{g,info,url:URL.createObjectURL(g.blob)}}
async function openAR(){if(!M)return;if(M.n>400000)toast('This model is big - AR may be slow on a phone');let uf=1;try{uf=+localStorage.getItem('pr_ar_uf')||1}catch(e){}
 let cur=await arExport(uf);if(!cur){toast('This model has no valid triangles to show in AR.');return}let info=cur.info,url=cur.url,tunnel={state:'idle',url:'',msg:''},alive=true,timer=0,drawn='';
 const escT=x=>String(x).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
 const o=document.createElement('div');o.className='pf-modal';const pal=document.querySelector('#fx-pals img');
 o.innerHTML=`<div class="pf-form ar-form arx"><div class="st-head">${pal?'<img src="'+pal.src+'" alt="">':''}<div><h3>View in AR 🕶️</h3><small class="arx-name"></small></div></div>
 <div class="arx-ready"><b class="ar-check"></b> <span class="ar-size"></span></div><p class="pf-note ar-hint" style="display:none;margin:4px 0 0"></p>
 <div class="arx-grid"><div class="arx-right ar-phone"></div><div class="arx-left"><div class="ar-view"><div class="ar-wait">Loading the 3D preview…</div></div><small class="arx-cap">Drag to turn it around. This is only a preview.</small></div></div>
 <details class="arx-more"><summary>More options</summary><div class="arx-opts"><label>My file was made in <select class="ar-u"></select></label><button type="button" class="ar-dl">Download .glb file</button><label class="arx-man">I have my own https address <input class="ar-base" placeholder="https://..."></label></div><p class="pf-note">Colours on a screen never match real filament exactly - especially silk, metallic and glow types.</p></details>
 <div class="pf-btns"><button type="button" class="c">Close</button></div></div>`;
 o.querySelector('.arx-name').textContent=M.name+' · '+CL.name+' ('+CL.fin+')';
 document.body.appendChild(o);const close=()=>{alive=false;clearTimeout(timer);if(info&&info.running&&(tunnel.state==='ready'||tunnel.state==='starting'))fetch('/api/ar/tunnel',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'stop'})}).catch(()=>{});o.remove();URL.revokeObjectURL(url)};/* closing the window turns the phone link off */o.querySelector('.c').onclick=close;o.onclick=e=>{if(e.target===o)close()};
 const ph=o.querySelector('.ar-phone'),us=o.querySelector('.ar-u'),sz=o.querySelector('.ar-size'),ck=o.querySelector('.ar-check'),ht=o.querySelector('.ar-hint'),B=o.querySelector('.ar-base'),more=o.querySelector('.arx-more');let mvEl=null;
 arUnits.forEach(([n,f])=>us.add(new Option(n,f)));us.value=String(uf);
 const paint=()=>{const d=cur.g.dim,mm=[d[0],d[2],d[1]];sz.textContent='It will appear at its real size: '+mm.map(v=>v.toFixed(1)).join(' × ')+' mm ('+mm.map(v=>(v/25.4).toFixed(2)).join(' × ')+' in)';
  const v=cur.info&&cur.info.verified,bad=v&&v.matches===false;ck.textContent=bad?'⚠ Size check failed':'✓ Ready for AR';ck.style.color=bad?'#c0334d':'#12805c';
  const mx=Math.max(...mm),wrong=mx<5||mx>1500;ht.textContent=wrong?'That size looks '+(mx<5?'tiny':'very large')+'. If your file was made in inches, centimetres or metres, choose that under More options.':cur.g.bad?cur.g.bad+' broken triangle'+(cur.g.bad>1?'s were':' was')+' left out of the AR model.':'';ht.style.display=ht.textContent?'':'none';if(wrong)more.open=true};
 paint();
 us.onchange=async()=>{const f=+us.value;us.disabled=true;const r=await arExport(f);us.disabled=false;if(!r){toast('That unit gives no valid model.');us.value=String(uf);return}URL.revokeObjectURL(url);uf=f;try{localStorage.setItem('pr_ar_uf',String(f))}catch(e){}cur=r;url=r.url;info=r.info||info;paint();if(mvEl)mvEl.setAttribute('src',url);drawn=''}
 o.querySelector('.ar-dl').onclick=()=>{const a=document.createElement('a');a.href=url;a.download=(M.name||'model').replace(/\.[^.]+$/,'').replace(/[^\w.-]+/g,'_')+'.glb';document.body.appendChild(a);a.click();a.remove()};
 const copy=async(t,msg)=>{try{await navigator.clipboard.writeText(t)}catch(e){const i=document.createElement('input');i.value=t;document.body.appendChild(i);i.select();document.execCommand('copy');i.remove()}toast(msg||'Copied.')};
 /* phone steps: 1 secure link, 2 scan, 3 tap */
 const manual=()=>{try{return localStorage.getItem('pr_ar_base')||''}catch(e){return ''}};
 const base=()=>tunnel.state==='ready'&&tunnel.url?tunnel.url:(manual()||(info.https?'https':'http')+'://'+info.lanIp+':'+info.port);
 const secure=()=>/^https:/i.test(base());
 const post=async a=>{try{const r=await fetch('/api/ar/tunnel',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:a})});const d=await r.json();if(r.ok)tunnel=d;else toast(d.error||'That did not work.')}catch(e){toast('The app is not answering.')}};
 const refresh=async()=>{try{const r=await fetch('/api/ar');if(r.ok){const d=await r.json();tunnel=d.tunnel||tunnel;info.https=d.https;info.running=d.running}}catch(e){}};
 const poll=()=>{clearTimeout(timer);if(!alive)return;timer=setTimeout(async()=>{await refresh();draw();if(tunnel.state==='starting')poll()},1500)};
 const draw=()=>{const key=tunnel.state+'|'+tunnel.url+'|'+base()+'|'+tunnel.msg;if(key===drawn)return;drawn=key;const link=base().replace(/\/+$/,'')+info.path,sec=secure();
  const linkRow='<div class="arx-linkrow"><input class="ar-link" readonly aria-label="Link for your phone"><button type="button" class="ar-copy">Copy link</button></div>';
  let main;
  if(tunnel.state==='starting'&&!sec)main='<div class="arx-main"><div class="arx-sec wait"><span class="arx-spin"></span> Getting your phone link ready…</div><small class="arx-fine">About 10 to 30 seconds. Nothing else to do.</small></div>';
  else if(sec)main='<div class="arx-main"><div class="arx-sec ok">🔒 Ready. Scan this with your phone camera</div><div class="arx-qr"><canvas class="ar-qr"></canvas></div><div class="arx-then">Then tap <b>“View in your room”</b> and move the phone slowly over a table.</div>'+linkRow+'<small class="arx-fine">Keep this window open while you use it. Closing it turns the link off.</small></div>';
  else{const miss=tunnel.state==='missing';
   main='<div class="arx-main"><div class="arx-sec warn">'+(miss?'AR on a phone needs one free helper first. Open a terminal (VS Code: Terminal ▸ New Terminal), run this, then restart <code>python backend/server.py</code> and open this window again:':'⚠ '+(tunnel.state==='error'?escT(tunnel.msg||'Something went wrong.'):'Phones only allow AR on a secure link.'))+'</div>'
    +(miss?'<div class="arx-cmd"><code>winget install Cloudflare.cloudflared</code><button type="button" class="arx-cp">Copy</button></div><small class="arx-fine">Mac: <code>brew install cloudflared</code></small>':'')
    +'<button type="button" class="arx-make">Try again</button>'
    +'<div class="arx-alt"><b>No setup? 3D preview only</b><small class="arx-fine">On the same Wi-Fi, scan this to spin the model on your phone. AR itself will not start without the secure link.</small><div class="arx-qr"><canvas class="ar-qr"></canvas></div>'+linkRow+'</div></div>'}
  ph.innerHTML=main;
  const L=ph.querySelector('.ar-link'),qc=ph.querySelector('.ar-qr');if(L)L.value=link;
  if(qc){const okq=window.PRqr&&PRqr.draw(qc,link,sec?200:140);if(!okq)ph.querySelector('.arx-qr').style.display='none'}
  const cc=ph.querySelector('.ar-copy');if(cc)cc.onclick=()=>copy(link,'Link copied.');
  const mk=ph.querySelector('.arx-make');if(mk)mk.onclick=async()=>{mk.disabled=true;await post('start');drawn='';draw();if(tunnel.state==='starting')poll()};
  const cp=ph.querySelector('.arx-cp');if(cp)cp.onclick=()=>copy('winget install Cloudflare.cloudflared','Command copied. Paste it in the terminal.')};
 if(info&&info.running){B.value=manual();B.oninput=()=>{const v=B.value.trim();try{v?localStorage.setItem('pr_ar_base',v):localStorage.removeItem('pr_ar_base')}catch(e){}drawn='';draw()};await refresh();if(!secure()&&(tunnel.state==='idle'||tunnel.state==='missing'))await post('start');draw();if(tunnel.state==='starting')poll()}   // the secure link starts by itself: nothing to click
 else{B.closest('label').style.display='none';ph.innerHTML=info?'<div class="arx-sec warn">Phone sharing is switched off. Start the app again without <code>--no-ar</code> to use it.</div>':'<div class="arx-sec warn">To send this model to your phone, start the app with <code>python backend/server.py</code>. The 3D preview here works without it.</div>'}
 const ok=await loadMV(),box=o.querySelector('.ar-view');
 if(!ok){box.innerHTML='<div class="ar-wait">The 3D preview needs an internet connection (it uses Google\'s free model-viewer). The phone steps still work once you are online.</div>';return}
 box.innerHTML='';const mv=document.createElement('model-viewer');mv.setAttribute('src',url);mv.setAttribute('ar','');mv.setAttribute('ar-modes','webxr scene-viewer quick-look');mv.setAttribute('ar-scale','fixed');mv.setAttribute('ar-placement','floor');mv.setAttribute('xr-environment','');mv.setAttribute('environment-image','neutral');mv.setAttribute('camera-controls','');mv.setAttribute('shadow-intensity','1');mv.setAttribute('exposure','1.1');mv.setAttribute('auto-rotate','');mv.setAttribute('alt','3D model');
 const b=document.createElement('button');b.slot='ar-button';b.className='ar-btn';b.textContent='View in your room (AR)';mv.appendChild(b);box.appendChild(mv);mvEl=mv}
function openColours(){const old=document.getElementById('cl-pop');if(old){old.remove();return}const p=document.createElement('div');p.id='cl-pop';
 p.innerHTML=`<b>Filament colour 🎨</b><div class="cl-sw"></div><div class="cl-fin"></div><div class="cl-row"><input type="color" class="cl-c"><span class="cl-name"></span></div><button type="button" class="cl-ar">View in AR 🕶️</button>`;document.body.appendChild(p);
 const sw=p.querySelector('.cl-sw'),fn=p.querySelector('.cl-fin'),nm=p.querySelector('.cl-name'),ci=p.querySelector('.cl-c');
 const upd=()=>{nm.textContent=CL.name+' · '+CL.fin;ci.value=CL.hex;[...sw.children].forEach(b=>b.classList.toggle('on',b.dataset.hex===CL.hex));[...fn.children].forEach(b=>b.classList.toggle('on',b.textContent===CL.fin));saveCL();draw()};
 PAL.forEach(([n,h,f])=>{const b=document.createElement('button');b.type='button';b.title=n+(f?' ('+f+')':'');b.dataset.hex=h;b.style.background=h;b.onclick=()=>{CL.hex=h;CL.name=n;if(f)CL.fin=f;else if(['Silk','Metallic','Glow','Translucent'].includes(CL.fin)&&PAL.some(x=>x[2]===CL.fin&&x[1]===h)===false&&f===undefined&&false)CL.fin='Matte';upd()};sw.appendChild(b)});
 FIN.forEach(f=>{const b=document.createElement('button');b.type='button';b.textContent=f;b.onclick=()=>{CL.fin=f;upd()};fn.appendChild(b)});
 ci.oninput=()=>{CL.hex=ci.value;CL.name='Custom';upd()};p.querySelector('.cl-ar').onclick=()=>{p.remove();openAR()};upd();
 setTimeout(()=>document.addEventListener('pointerdown',function h(e){if(!p.isConnected){document.removeEventListener('pointerdown',h);return}if(!p.contains(e.target)&&!e.target.closest('#fx-tools')){p.remove();document.removeEventListener('pointerdown',h)}}),50)}
(function(){const t=document.getElementById('fx-tools');if(!t)return;const b=document.createElement('button');b.textContent='🎨';b.title='Filament colour & AR';b.setAttribute('aria-label','Filament colour and AR');b.onclick=openColours;t.insertBefore(b,t.firstChild)})();
/* ---------- print advisor (rule-based tips + material cost comparison, see advisor.js) ---------- */
function openAdvisor(){if(!M||!window.PRadvisorReady)return toast('Open a model first, then press the 💡 Print Advisor button.',3000);
 const A=analyze(),k=S;let base=0,foot=0;const lim=M.mn[2]+.5;
 for(let t=0;t<M.n;t++){const b=t*9,x1=M.p[b+3]-M.p[b],y1=M.p[b+4]-M.p[b+1],z1=M.p[b+5]-M.p[b+2],x2=M.p[b+6]-M.p[b],y2=M.p[b+7]-M.p[b+1],z2=M.p[b+8]-M.p[b+2];
  if(M.nm[t*3+2]<-.99&&M.p[b+2]<lim&&M.p[b+5]<lim&&M.p[b+8]<lim)base+=Math.hypot(y1*z2-z1*y2,z1*x2-x1*z2,x1*y2-y1*x2)/2}
 foot=M.dim[0]*M.dim[1];
 const mat=matchMat(ST).replace(/ \(.*\)$/,''),hm=/(\d+)h\s*(\d+)m/.exec(EST.time||''),gm=/(\d+)\s*g/.exec(EST.fil||'');
 PRAdvisor.open({name:M.name,dim:M.dim.map(v=>v*k),vol:M.vol*k**3,infill:ST.infill,walls:ST.walls,layer:ST.layer||parseFloat(EST.lay)||.2,speed:ST.speed,fan:ST.fan,nozzle:ST.nozzle,bed:ST.bed,
  material:mat,supports:!!useSup,overhangPct:A.ohp,baseContactPct:foot>0?Math.min(100,base/foot*100):null,defects:DFX&&DFX.issues?DFX.issues:(A.bad>0?[A.bad+' open or non-manifold edges']:[]),
  bedSize:[220,220,250],tris:M.n,estHours:hm?+hm[1]+hm[2]/60:0,estGrams:gm?+gm[1]:0})}
(function(){const t=document.getElementById('fx-tools');if(!t)return;window.PRadvisorReady=!!window.PRAdvisor;const b=document.createElement('button');b.textContent='💡';b.title='Print Advisor & material cost comparison';b.setAttribute('aria-label','Print Advisor and material cost comparison');b.onclick=openAdvisor;t.insertBefore(b,t.firstChild)})();
/* ---------- slicer settings ---------- */
function saveST(){try{localStorage.setItem('pr_settings',JSON.stringify(ST))}catch(e){}srv.then(ok=>ok&&fetch('/api/settings',{method:'PUT',body:JSON.stringify(ST)}))}
function matchMat(v){return Object.keys(MAT).find(k=>MAT[k].nozzle==v.nozzle&&MAT[k].bed==v.bed&&MAT[k].speed==v.speed&&MAT[k].fan==v.fan&&MAT[k].retract==v.retract&&MAT[k].rspeed==v.rspeed)||'Custom'}
function openSettings(){const o=document.createElement('div');o.className='pf-modal';const pal=document.querySelector('#fx-pals img');
 o.innerHTML=`<form class="pf-form st-form"><div class="st-head">${pal?'<img src="'+pal.src+'" alt="">':''}<div><h3>Slicer settings ⚙️</h3><small>Pick how your models get printed</small></div></div>
 <label>Material<select name="material"><option value="Custom">Custom (my own numbers)</option>${Object.keys(MAT).map(k=>`<option value="${k}">${k}</option>`).join('')}</select></label>
 <label>Layer height<select name="layer"><option value="0">Auto - best for the size of the model</option><option value="0.12">0.12 mm - extra fine (slow, smooth)</option><option value="0.16">0.16 mm - fine</option><option value="0.2">0.20 mm - standard</option><option value="0.28">0.28 mm - draft (fast)</option></select></label>
 <label>Infill - how solid the inside is <output class="st-out"></output><input type="range" name="infill" min="0" max="100" step="5"></label>
 <label>Walls - outer shell layers<select name="walls"><option value="1">1 - fast and thin</option><option value="2">2 - normal</option><option value="3">3 - strong</option><option value="4">4 - extra strong</option></select></label>
 <div class="st-two"><label>Nozzle °C<input name="nozzle" type="number" min="150" max="320"></label><label>Bed °C<input name="bed" type="number" min="0" max="130"></label></div>
 <p class="pf-note">Typical: PLA 205-215 / 60 · PETG 235-245 / 75-80 · ABS 245-255 / 100</p>
 <div class="st-two"><label>Speed (mm/s)<input name="speed" type="number" min="10" max="200"></label><label>Cooling fan %<input name="fan" type="number" min="0" max="100"></label></div>
 <div class="st-two"><label>Retraction (mm)<input name="retract" type="number" min="0" max="10" step="0.1"></label><label>Retract speed (mm/s)<input name="rspeed" type="number" min="5" max="100"></label></div>
 <p class="pf-note">Slower speed looks prettier. Fan 0% for ABS, ~50% for PETG, 100% for PLA. Retraction pulls the filament back during travel moves to reduce stringing: ~0.5-1 mm for direct-drive printers, 4-6 mm for Bowden, 0 to turn it off.</p>
 <div class="st-two"><label>Top solid layers<input name="topLayers" type="number" min="1" max="10"></label><label>Bottom solid layers<input name="bottomLayers" type="number" min="1" max="10"></label></div>
 <div class="st-two"><label>Infill pattern<select name="pattern"><option value="lines">Lines (fast)</option><option value="grid">Grid (stronger)</option></select></label><label>Bed adhesion<select name="adhesion"><option value="skirt">Skirt (clears the nozzle)</option><option value="brim">Brim (sticks better)</option><option value="none">None</option></select></label></div>
 <div class="st-two"><label>Z-hop on travel (mm)<input name="zhop" type="number" min="0" max="2" step="0.1"></label><label class="st-check" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" name="outerLast"> Outer wall last (cleaner surface)</label></div>
 <label class="st-check"><input type="checkbox" name="supports"> Add supports under overhangs</label>
 <label class="st-check"><input type="checkbox" name="levelling"> Auto bed leveling (adds G29 after homing)</label>
 <label class="st-check"><input type="checkbox" name="spoolPause"> Pause the print for a filament change if my spool will run out (off by default: the print stops there until you press Resume)</label>
 <label>Colour changes (multi-colour by height) <input name="colours" type="text" placeholder="e.g. 20:ff5fa8, 45:3ccfa6 (layer:colour). Colour is optional" maxlength="120"></label>
 <p class="pf-note">Each listed layer gets an M600 pause: the printer stops, you swap the filament, then press Resume. Add a colour (like 20:ff5fa8) and the preview shows that colour from that layer up. Printers need M600 support (most Marlin/Klipper setups have it).</p>
 <div class="pf-btns"><button type="button" class="r">Reset</button><button type="button" class="c">Cancel</button><button type="submit" class="pri">Save ✨</button></div></form>`;
 document.body.appendChild(o);const f=o.querySelector('form'),out=o.querySelector('.st-out'),hint=v=>v==0?'none (hollow)':v<=10?'light':v<=25?'normal':v<=50?'strong':v<100?'very strong':'solid';
 const fill=v=>{f.layer.value=String(v.layer);f.infill.value=v.infill;f.walls.value=String(v.walls);f.nozzle.value=v.nozzle;f.bed.value=v.bed;f.speed.value=v.speed;f.fan.value=v.fan;f.retract.value=v.retract;f.rspeed.value=v.rspeed;f.topLayers.value=v.topLayers||3;f.bottomLayers.value=v.bottomLayers||3;f.pattern.value=v.pattern||'lines';f.adhesion.value=v.adhesion||'skirt';f.zhop.value=v.zhop||0;f.outerLast.checked=v.outerLast!==false;f.supports.checked=!!v.supports;f.levelling.checked=!!v.levelling;f.spoolPause.checked=v.spoolPause===true;f.colours.value=(M&&M.colours!=null?M.colours:v.colours)||'';f.material.value=matchMat(v);out.textContent=v.infill+'% ('+hint(+v.infill)+')'};
 fill(ST);f.material.onchange=()=>{const m=MAT[f.material.value];if(m){f.nozzle.value=m.nozzle;f.bed.value=m.bed;f.speed.value=m.speed;f.fan.value=m.fan;f.retract.value=m.retract;f.rspeed.value=m.rspeed}};['nozzle','bed','speed','fan','retract','rspeed'].forEach(k=>f[k].oninput=()=>{f.material.value=matchMat({nozzle:+f.nozzle.value,bed:+f.bed.value,speed:+f.speed.value,fan:+f.fan.value,retract:+f.retract.value,rspeed:+f.rspeed.value})});f.infill.oninput=()=>out.textContent=f.infill.value+'% ('+hint(+f.infill.value)+')';
 o.querySelector('.c').onclick=()=>o.remove();o.querySelector('.r').onclick=()=>fill(DEF);o.onclick=e=>{if(e.target===o)o.remove()};
 const cl=(v,a,b,d)=>{v=parseFloat(v);return isNaN(v)?d:Math.min(b,Math.max(a,v))};
 f.onsubmit=e=>{e.preventDefault();ST={layer:cl(f.layer.value,0,0.4,0),infill:cl(f.infill.value,0,100,15),walls:cl(f.walls.value,1,4,2),nozzle:cl(f.nozzle.value,150,320,210),bed:cl(f.bed.value,0,130,60),speed:cl(f.speed.value,10,200,40),fan:cl(f.fan.value,0,100,100),retract:cl(f.retract.value,0,10,0.8),rspeed:cl(f.rspeed.value,5,100,35),supports:f.supports.checked,levelling:f.levelling.checked,spoolPause:f.spoolPause.checked,colours:f.colours.value.replace(/[^0-9a-fA-F#:, ;]/g,'').slice(0,120),topLayers:cl(f.topLayers.value,1,10,3),bottomLayers:cl(f.bottomLayers.value,1,10,3),pattern:f.pattern.value==='grid'?'grid':'lines',adhesion:['skirt','brim','none'].includes(f.adhesion.value)?f.adhesion.value:'skirt',zhop:cl(f.zhop.value,0,2,0),outerLast:f.outerLast.checked};
  if(M)M.colours=null;useSup=ST.supports;saveST();G=null;o.remove();if(M){info();if(mode==='Toolpath')slice(false)}toast('Settings saved. The slicer and estimates now use them.')}}
(function(){const t=document.getElementById('fx-tools');if(!t)return;const b=document.createElement('button');b.textContent='⚙️';b.title='Slicer settings';b.setAttribute('aria-label','Slicer settings');b.onclick=openSettings;t.insertBefore(b,t.firstChild)})();
useSup=ST.supports!==false;
srv.then(async ok=>{if(!ok)return;try{const j=await fetch('/api/settings').then(r=>r.json());if(j&&Object.keys(j).length){ST={...DEF,...j};try{localStorage.setItem('pr_settings',JSON.stringify(ST))}catch(e){}useSup=ST.supports!==false;G=null;if(M)info()}}catch(e){}});
/* ---------- analysis ---------- */
const run=has('button','Run Printability Analysis');if(run)run.onclick=()=>{if(!M)return;let oh=0,bad=0,tot=0;const q=v=>Math.round(v*1e3),E=new Map();
 for(let t=0;t<M.n;t++){if(M.nm[t*3+2]<-.707&&M.p[t*9+2]>M.mn[2]+.5)oh++;if(M.n<150000){const V=[0,1,2].map(i=>q(M.p[t*9+i*3])+','+q(M.p[t*9+i*3+1])+','+q(M.p[t*9+i*3+2]));for(let i=0;i<3;i++){const a=V[i],b=V[(i+1)%3],kk=a<b?a+'|'+b:b+'|'+a;E.set(kk,(E.get(kk)||0)+1)}}}
 E.forEach(c=>{tot++;if(c!==2)bad++});const ohp=oh/M.n*100,man=tot?100-bad/tot*100:100,score=Math.max(0,Math.round(100-ohp*.6-(100-man)*.8));
 audit();
 mode='Overhang Heatmap';modes.forEach(([u,c])=>{if(!c)return;const on=u===mode;act.split(' ').forEach(x=>c.classList.toggle(x,on));c.classList.toggle(off,!on)});draw();
 saveScore(score);toast(`Printability score ${score}/100 • overhang faces ${ohp.toFixed(1)}% • manifold ${Math.round(man)}%`)};
setMesh(build(),'demo_model.stl (built-in)',0);fit();
function layFlat(){if(!M)return;const P=M.p,n=M.n,bins=new Map();
 for(let t=0;t<n;t++){const b=t*9,u=[P[b+3]-P[b],P[b+4]-P[b+1],P[b+5]-P[b+2]],v=[P[b+6]-P[b],P[b+7]-P[b+1],P[b+8]-P[b+2]],c=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]],a=Math.hypot(...c)/2;if(a<1e-9)continue;
  const nx=c[0]/(2*a),ny=c[1]/(2*a),nz=c[2]/(2*a),k=[nx,ny,nz].map(x=>Math.round(x*12)).join(',');const e=bins.get(k)||{a:0,n:[0,0,0]};e.a+=a;e.n[0]+=nx*a;e.n[1]+=ny*a;e.n[2]+=nz*a;bins.set(k,e)}
 let best=null;bins.forEach(e=>{if(!best||e.a>best.a)best=e});if(!best)return toast('No faces found to lay flat');
 const L=Math.hypot(...best.n),nrm=best.n.map(x=>x/L);let tot=0;bins.forEach(e=>tot+=e.a);
 if(best.a/tot<.03)return toast('I could not find a clear flat side on this model, so I left it as it is',4500);
 const d=[0,0,-1],ax=[nrm[1]*d[2]-nrm[2]*d[1],nrm[2]*d[0]-nrm[0]*d[2],nrm[0]*d[1]-nrm[1]*d[0]],s_=Math.hypot(...ax),c_=nrm[0]*d[0]+nrm[1]*d[1]+nrm[2]*d[2];
 let R;if(s_<1e-6)R=c_>0?[[1,0,0],[0,1,0],[0,0,1]]:[[1,0,0],[0,-1,0],[0,0,-1]];else{const k=ax.map(x=>x/s_),K=[[0,-k[2],k[1]],[k[2],0,-k[0]],[-k[1],k[0],0]];R=[0,1,2].map(i=>[0,1,2].map(j=>(i===j?1:0)+s_*K[i][j]+(1-c_)*(K[i][0]*K[0][j]+K[i][1]*K[1][j]+K[i][2]*K[2][j])))}
 const out=new Float32Array(P.length);let zmin=1e9;for(let i=0;i<P.length;i+=3){const x=P[i],y=P[i+1],z=P[i+2];out[i]=R[0][0]*x+R[0][1]*y+R[0][2]*z;out[i+1]=R[1][0]*x+R[1][1]*y+R[1][2]*z;out[i+2]=R[2][0]*x+R[2][1]*y+R[2][2]*z;if(out[i+2]<zmin)zmin=out[i+2]}
 for(let i=2;i<out.length;i+=3)out[i]-=zmin;setMesh(out,M.name,M.size);toast('Model laid flat on its largest face.',3000)}
/* ---------- live mesh integrity audit ---------- */
function audit(){if(!M)return;setTimeout(()=>{if(!M)return;
 const lab=t=>[...document.querySelectorAll('span')].find(x=>x.textContent.trim()===t&&!x.children.length),row=l=>l&&l.parentElement.parentElement,
  set=(label,txt,ok)=>{const r=row(lab(label));if(!r)return;const v=r.lastElementChild;v.textContent=txt;v.style.color=ok===null?'#8a7fa5':ok?'':'#c0334d';const ic=r.querySelector('.material-symbols-outlined');if(ic){ic.textContent=ok===null?'help':ok?'check_circle':'warning';ic.style.color=ok===null?'#8a7fa5':ok?'':'#c0334d'}};
 let bad=0,man=100;const big=M.n>150000;if(!big){const A=analyze();bad=A.bad;man=A.man}const inv=M.sv<0;
 set('Non-manifold Edges',big?'not checked (big model)':bad+' detected',big?null:bad===0);{const si=DFX&&DFX.si;set('Self-intersecting Faces',si&&si.checked?(si.pairs?si.pairs+' face pair'+(si.pairs===1?'':'s')+' cross':'None found'):(big||M.n>40000?'not checked (big model)':'not checked'),si&&si.checked?si.pairs===0:null)}set('Surface Normals Alignment',inv?'Inverted - flip needed':'Uniform Outward',!inv);
 const score=Math.max(0,Math.round(100-(100-man)*.8-(inv?25:0))),sb=[...document.querySelectorAll('span')].find(x=>/^\d+ \/ 100$/.test(x.textContent.trim()));if(sb)sb.textContent=score+' / 100';
 const vm=[...document.querySelectorAll('span')].find(x=>/^(Valid Mesh|Needs repair)$/i.test(x.textContent.trim()));if(vm)vm.textContent=(bad===0&&!inv)?'Valid Mesh':'Needs repair';
 const mf=[...document.querySelectorAll('span')].find(x=>/^MANIFOLD/.test(x.textContent.trim()));if(mf)mf.textContent='MANIFOLD '+(big?'?':Math.round(man)+'%')},30)}
function fillHoles(tri){const key=(x,y,z)=>Math.round(x*1e3)+','+Math.round(y*1e3)+','+Math.round(z*1e3),ids=new Map(),pts=[];const id=(x,y,z)=>{const k=key(x,y,z);let i=ids.get(k);if(i===undefined){i=pts.length;ids.set(k,i);pts.push([x,y,z])}return i};
 const T=[];for(let i=0;i<tri.length;i+=9)T.push([id(tri[i],tri[i+1],tri[i+2]),id(tri[i+3],tri[i+4],tri[i+5]),id(tri[i+6],tri[i+7],tri[i+8])]);
 const dir=new Map();T.forEach(t=>{for(let k=0;k<3;k++){const a=t[k],b=t[(k+1)%3],q=a+'>'+b;dir.set(q,(dir.get(q)||0)+1)}});
 const bnd=[];dir.forEach((c,k)=>{const[a,b]=k.split('>').map(Number);if(!dir.has(b+'>'+a))bnd.push([a,b])});if(!bnd.length)return{added:[],loops:0};
 const next=new Map();bnd.forEach(([a,b])=>{(next.get(a)||next.set(a,[]).get(a)).push(b)});const used=new Set(),loops=[];
 for(const[a0,b0]of bnd){if(used.has(a0+'>'+b0))continue;const loop=[a0];let b=b0,ok=true;used.add(a0+'>'+b0);
  while(b!==a0){loop.push(b);const c=(next.get(b)||[]).find(x=>!used.has(b+'>'+x));if(c===undefined||loop.length>3000){ok=false;break}used.add(b+'>'+c);b=c}
  if(ok&&loop.length>=3)loops.push(loop)}
 const added=[];loops.forEach(l=>{const c=[0,1,2].map(i=>l.reduce((s,v)=>s+pts[v][i],0)/l.length);for(let k=0;k<l.length;k++){const a=pts[l[k]],b=pts[l[(k+1)%l.length]];added.push(b[0],b[1],b[2],a[0],a[1],a[2],c[0],c[1],c[2])}});return{added,loops:loops.length}}
function heal(){if(!M)return;const P=M.p,n=M.n,out=[],seen=new Set();let deg=0,dup=0;
 for(let t=0;t<n;t++){const b=t*9,a=[P[b],P[b+1],P[b+2]],q=[P[b+3],P[b+4],P[b+5]],r=[P[b+6],P[b+7],P[b+8]],u=[q[0]-a[0],q[1]-a[1],q[2]-a[2]],v=[r[0]-a[0],r[1]-a[1],r[2]-a[2]],cx=u[1]*v[2]-u[2]*v[1],cy=u[2]*v[0]-u[0]*v[2],cz=u[0]*v[1]-u[1]*v[0];
  if(cx*cx+cy*cy+cz*cz<1e-12){deg++;continue}const key=[a,q,r].map(x=>x.map(y=>Math.round(y*1e4)).join(',')).sort().join('|');if(seen.has(key)){dup++;continue}seen.add(key);for(let i=0;i<9;i++)out.push(P[b+i])}
 const flip=M.sv<0;if(flip)for(let i=0;i<out.length;i+=9)for(let k=0;k<3;k++){const t=out[i+3+k];out[i+3+k]=out[i+6+k];out[i+6+k]=t}
 let holes=0,added=0;if(out.length/9<150000){const H=fillHoles(out);holes=H.loops;added=H.added.length/9;for(const v of H.added)out.push(v)}
 if(!deg&&!dup&&!flip&&!holes){const A=analyze();return toast('Nothing to heal: no broken triangles, normals point outward'+(A.bad?', but '+A.bad+' open edges remain that I cannot fill automatically (very large model or a non-manifold joint) - try Meshmixer or 3D Builder.':' and the mesh is watertight ✨'),7000)}
 setMesh(new Float32Array(out),M.name,M.size);const A=analyze(),bits=[];if(flip)bits.push('flipped inside-out normals');if(holes)bits.push('filled '+holes+' hole'+(holes>1?'s':'')+' ('+added+' triangles)');if(deg||dup)bits.push('removed '+deg+' degenerate and '+dup+' duplicate triangles');
 toast('Auto-heal '+bits.join(', ')+' ✨'+(A.bad?' - '+A.bad+' open edges remain (needs a mesh-repair tool)':' - the mesh is now watertight'),8000)}
/* upload row: demo model kept + clear "Upload my model" */
(function(){const inpO=document.querySelector('input[type=file]:not(#pr-quick-input)'),zone=inpO&&inpO.parentElement;if(!zone)return;const row=document.createElement('div');row.className='up-row';
 row.innerHTML='<button type="button" class="up-main">📂 Upload my model</button><button type="button" class="up-demo">🐱 Use demo model</button><small>or drop a file anywhere on this page · STL, OBJ, 3MF · up to 250 MB</small>';zone.parentElement.insertBefore(row,zone);
 row.querySelector('.up-main').onclick=()=>window.PRui&&PRui.pick();row.querySelector('.up-demo').onclick=()=>loadDemo();
 const ph=document.createElement('button');ph.type='button';ph.className='up-photo';ph.textContent='🖼️ Photo → 3D model';ph.onclick=()=>openPhoto();row.querySelector('.up-demo').after(ph);const ph2=document.createElement('button');ph2.type='button';ph2.className='up-photo';ph2.textContent='📸 Photos from all angles → 3D';ph2.title='Front, side, top and bottom photos of one object become one 3D model';ph2.onclick=()=>openMulti();ph.after(ph2)})();
/* ===== Photo -> 3D: a picture becomes a relief or raised shape, then goes through the normal Studio flow (scan, slice, send) ===== */
function openPhoto(file){
 if(!window.PRimg)return toast('Photo to 3D is not available (img2stl.js missing).');
 const m=document.createElement('div');m.className='pf-modal';
 m.innerHTML='<div class="pf-form ph" role="dialog" aria-label="Photo to 3D model"><h3>🖼️ Photo → 3D model</h3><p class="pf-note">A photo has no depth, so PrintReady makes a <b>relief</b> from it: brightness becomes height (like an embossed plate or lithophane), or a <b>raised shape</b> (a badge or keychain from a logo or drawing). It runs in your browser; the picture is not uploaded anywhere.</p>'
 +'<p class="pf-note">Have photos from <b>several sides</b> (front, side, top, bottom)? <button type="button" class="ph-multi" style="border:0;background:none;color:#d6307f;font-weight:700;cursor:pointer;padding:0;text-decoration:underline">Use all-angle mode</button> to get a real 3D shape.</p>'
 +'<label>Picture<input class="ph-file" type="file" accept="image/*"></label><div class="ph-prev"><canvas class="ph-cv" width="240" height="180"></canvas><span class="ph-hint">Preview: white = tallest</span></div>'
 +'<div class="ph-grid"><label>Style<select class="ph-mode"><option value="relief">Relief (brightness = height)</option><option value="shape">Raised shape (cut-out)</option></select></label>'
 +'<label>Tall parts<select class="ph-inv"><option value="0">Bright parts</option><option value="1">Dark parts</option></select></label>'
 +'<label>Width (mm)<input class="ph-w" type="number" min="10" max="250" value="60"></label><label>Raised height (mm)<input class="ph-h" type="number" min="0.2" max="30" step="0.2" value="3"></label>'
 +'<label>Base thickness (mm)<input class="ph-b" type="number" min="0.4" max="10" step="0.2" value="1.2"></label><label>Detail<select class="ph-r"><option value="48">Low (fast)</option><option value="72" selected>Medium</option><option value="110">High (bigger file)</option></select></label>'
 +'<label>Smoothing<select class="ph-s"><option value="0">None</option><option value="1" selected>Light</option><option value="2">Strong</option></select></label><label class="ph-thl">Cut-off<input class="ph-t" type="range" min="10" max="90" value="50"></label></div>'
 +'<div class="pf-err ph-err"></div><div class="pf-btns"><button data-x>Cancel</button><button class="pri" data-go disabled>Create 3D model</button><button class="pri" data-send disabled>Create &amp; send to printer</button></div></div>';
 document.body.appendChild(m);const q=x=>m.querySelector(x),cv=q('.ph-cv'),cx=cv.getContext('2d');let G=null,nm='photo';
 const opts=()=>({mode:q('.ph-mode').value,invert:q('.ph-inv').value==='1',width:+q('.ph-w').value,height:+q('.ph-h').value,base:+q('.ph-b').value,res:+q('.ph-r').value,smooth:+q('.ph-s').value,threshold:+q('.ph-t').value/100});
 const prev=()=>{q('.ph-thl').style.display=q('.ph-mode').value==='shape'?'':'none';if(!G)return;const o=opts(),r=PRimg.toGrid(G.g,G.w,G.h,o),im=cx.createImageData(r.nx,r.ny);
  for(let i=0;i<r.g.length;i++){const v=Math.round(r.g[i]*255);im.data[i*4]=v;im.data[i*4+1]=v;im.data[i*4+2]=v;im.data[i*4+3]=255}
  const t=document.createElement('canvas');t.width=r.nx;t.height=r.ny;t.getContext('2d').putImageData(im,0,0);cx.fillStyle='#e8e0f8';cx.fillRect(0,0,cv.width,cv.height);
  const k=Math.min(cv.width/r.nx,cv.height/r.ny),dw=r.nx*k,dh=r.ny*k;cx.imageSmoothingEnabled=false;cx.drawImage(t,(cv.width-dw)/2,(cv.height-dh)/2,dw,dh)};
 const load=f=>{q('.ph-err').textContent='';const url=URL.createObjectURL(f),img=new Image();
  img.onload=()=>{try{const k=Math.min(1,600/Math.max(img.width,img.height)),w=Math.max(2,Math.round(img.width*k)),h=Math.max(2,Math.round(img.height*k)),c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,w,h);g.drawImage(img,0,0,w,h);
    G={g:PRimg.grayFromRGBA(g.getImageData(0,0,w,h).data,w,h),w,h};nm=f.name.replace(/\.[^.]+$/,'').replace(/[^\w .-]/g,'').trim()||'photo';q('[data-go]').disabled=false;q('[data-send]').disabled=false;prev()}catch(e){q('.ph-err').textContent='Could not read that picture: '+(e&&e.message||e)}URL.revokeObjectURL(url)};
  img.onerror=()=>{q('.ph-err').textContent='I could not open that picture. Try a PNG or JPG.';URL.revokeObjectURL(url)};img.src=url};
 m.querySelectorAll('select,input[type=number],input[type=range]').forEach(e=>e.addEventListener('input',prev));
 q('.ph-file').onchange=e=>{const f=e.target.files[0];if(f)load(f)};q('.ph-multi').onclick=()=>{m.remove();openMulti()};
 const close=()=>m.remove(),make=async send=>{if(!G)return;try{const o=opts(),r=PRimg.build(G.g,G.w,G.h,o),b=PRimg.toStl(r.tris,'PrintReady photo '+nm);close();await ingest(b,nm+' relief.stl',b.byteLength);
   toast('Made a '+r.dim.map(v=>v.toFixed(0)).join(' × ')+' mm model from your photo. Check the preview, then slice or send it.',6000);if(send)await sendPrinter()}catch(e){q('.ph-err').textContent='Could not make the model: '+(e&&e.message||e)}};
 q('[data-x]').onclick=close;m.addEventListener('mousedown',e=>{if(e.target===m)close()});q('[data-go]').onclick=()=>make(false);q('[data-send]').onclick=()=>make(true);prev();if(file)load(file)}
/* ---------- several photos (front, side, top, bottom...) -> one solid, by carving with their outlines ---------- */
function openMulti(files){
 if(!window.PRmv||!window.PRimg)return toast('Multi-angle photos are not available (multiview.js missing).');
 const m=document.createElement('div');m.className='pf-modal';
 const KL={front:'Front',back:'Back',left:'Left side',right:'Right side',top:'Top (from above)',bottom:'Bottom (from below)'};
 m.innerHTML='<div class="pf-form ph" role="dialog" aria-label="Photos from all angles to 3D model"><h3>📸 Photos from all angles → 3D model</h3>'
 +'<p class="pf-note">Add photos of <b>one object</b> from different sides: <b>front, side, top</b> (and back, other side, bottom if you have them). PrintReady cuts the object out of each photo and keeps only the shape that fits <b>all</b> outlines. It runs in your browser; nothing is uploaded.</p>'
 +'<p class="pf-note"><b>For best results:</b> plain light background, object in the middle, camera far away and level with the object, same distance for every photo, photos taken straight-on. <b>Limits:</b> it follows outlines only, so holes, hollows and dents inside the outline cannot be recovered, and it is not a full photo scan.</p>'
 +'<label>Photos (select several at once)<input class="mv-file" type="file" accept="image/*" multiple></label><div class="mv-list"></div>'
 +'<div class="ph-grid"><label>Real height (mm)<input class="mv-h" type="number" min="5" max="250" value="50"></label><label>Detail<select class="mv-r"><option value="48">Low (fast)</option><option value="72" selected>Medium</option><option value="110">High (bigger file)</option></select></label>'
 +'<label>Smoothing<select class="mv-s"><option value="0">None (blocky)</option><option value="1" selected>Light</option><option value="2">Strong</option></select></label><label>Cut-out<input class="mv-t" type="range" min="10" max="90" value="50" title="Move if the pink cut-out is too small or too big"></label></div>'
 +'<div class="mv-sum small"></div><div class="pf-err ph-err"></div><div class="pf-btns"><button data-x>Cancel</button><button class="pri" data-go disabled>Create 3D model</button><button class="pri" data-send disabled>Create &amp; send to printer</button></div></div>';
 document.body.appendChild(m);const q=x=>m.querySelector(x);let P=[];
 const esc=x=>String(x).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
 const strict=()=>+q('.mv-t').value/100;
 const segment=p=>{p.sil=PRmv.silhouette(p.rgba,p.w,p.h,strict());p.crop=PRmv.crop(p.sil)};
 const thumb=p=>{const c=p.cv,g=c.getContext('2d'),w=p.w,h=p.h,im=g.createImageData(w,h);
  for(let i=0;i<w*h;i++){const a=p.rgba[i*4+3]/255,r=p.rgba[i*4]*a+255*(1-a),gg=p.rgba[i*4+1]*a+255*(1-a),b=p.rgba[i*4+2]*a+255*(1-a),f=p.sil.mask[i];
   im.data[i*4]=f?r*.45+255*.55:r*.55+232*.45;im.data[i*4+1]=f?gg*.45+95*.55:gg*.55+224*.45;im.data[i*4+2]=f?b*.45+168*.55:b*.55+248*.45;im.data[i*4+3]=255}
  const t=document.createElement('canvas');t.width=w;t.height=h;t.getContext('2d').putImageData(im,0,0);g.clearRect(0,0,c.width,c.height);const k=Math.min(c.width/w,c.height/h);g.drawImage(t,(c.width-w*k)/2,(c.height-h*k)/2,w*k,h*k)};
 const sum=()=>{const ok=P.filter(p=>p.crop),kinds=new Set(ok.map(p=>p.kind)),can=ok.length>=2&&PRmv.enough(ok.map(p=>({kind:p.kind})));
  q('.mv-sum').textContent=!P.length?'Add at least two photos from different sides.':ok.length+' photo'+(ok.length===1?'':'s')+' · sides: '+[...kinds].map(k=>KL[k]).join(', ')+(can?'':' · add a photo from another direction (front + side, or front + top)');
  q('[data-go]').disabled=q('[data-send]').disabled=!can};
 const list=()=>{const L=q('.mv-list');L.innerHTML='';P.forEach((p,i)=>{const r=document.createElement('div');r.className='mv-row';
   r.innerHTML='<canvas width="96" height="72"></canvas><div><div class="mv-name">'+esc(p.name)+'</div><select class="mv-k" aria-label="Which side is this photo of">'+PRmv.KINDS.map(k=>'<option value="'+k+'"'+(k===p.kind?' selected':'')+'>'+KL[k]+'</option>').join('')+'</select><div class="mv-warn"></div></div><button type="button" class="mv-x" title="Remove this photo" aria-label="Remove this photo">×</button>';
   p.cv=r.querySelector('canvas');r.querySelector('.mv-k').onchange=e=>{p.kind=e.target.value;sum()};r.querySelector('.mv-x').onclick=()=>{P.splice(i,1);list();sum()};
   r.querySelector('.mv-warn').textContent=p.sil.warn.length?'⚠ '+p.sil.warn[0]:'';thumb(p);L.appendChild(r)});sum()};
 const readOne=f=>new Promise(res=>{const url=URL.createObjectURL(f),img=new Image();
  img.onload=()=>{try{const k=Math.min(1,360/Math.max(img.width,img.height)),w=Math.max(8,Math.round(img.width*k)),h=Math.max(8,Math.round(img.height*k)),c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d');g.drawImage(img,0,0,w,h);
    res({name:f.name,rgba:g.getImageData(0,0,w,h).data,w,h})}catch(e){res(null)}URL.revokeObjectURL(url)};img.onerror=()=>{URL.revokeObjectURL(url);res(null)};img.src=url});
 const add=async fl=>{q('.ph-err').textContent='';const arr=[...fl].filter(f=>/^image\//.test(f.type)||/\.(png|jpe?g|webp|gif|bmp)$/i.test(f.name));if(!arr.length)return;
  if(P.length+arr.length>6)q('.ph-err').textContent='Six photos are the most that can be used (one per side). The first six were kept.';
  const got=(await Promise.all(arr.slice(0,6-P.length).map(readOne))),bad=got.filter(x=>!x).length;
  const kinds=PRmv.assignKinds(P.map(p=>p.name).concat(got.filter(Boolean).map(x=>x.name)));let n=P.length;
  got.filter(Boolean).forEach(x=>{x.kind=kinds[n++];segment(x);P.push(x)});if(bad)q('.ph-err').textContent=bad+' file(s) could not be opened as pictures.';list()};
 let tm=null;q('.mv-t').addEventListener('input',()=>{clearTimeout(tm);tm=setTimeout(()=>{P.forEach(p=>{segment(p);if(p.cv)thumb(p)});list()},120)});
 q('.mv-file').onchange=e=>{add(e.target.files);e.target.value=''};
 const close=()=>m.remove(),make=async send=>{q('.ph-err').textContent='Working…';q('[data-go]').disabled=q('[data-send]').disabled=true;await new Promise(r=>setTimeout(r,30));
  try{const views=P.filter(p=>p.crop).map(p=>({kind:p.kind,mask:p.crop})),r=PRmv.build(views,{height:+q('.mv-h').value,res:+q('.mv-r').value,smooth:+q('.mv-s').value}),
    nm=(P[0].name.replace(/\.[^.]+$/,'').replace(/[^\w .-]/g,'').trim()||'photos'),b=PRimg.toStl(r.tris,'PrintReady photos '+nm);
   const mir=r.flips.filter(f=>f.fu||f.fv).map(f=>KL[f.kind]);close();await ingest(b,nm+' from photos.stl',b.byteLength);
   toast('Made a '+r.dim.map(v=>v.toFixed(0)).join(' × ')+' mm model from '+views.length+' photos.'+(mir.length?' ('+mir.join(', ')+' looked mirrored, so it was flipped to fit.)':'')+' Check the preview: outlines cannot show holes or hollows.',9000);if(send)await sendPrinter()}
  catch(e){q('.ph-err').textContent=(e&&e.message||e);sum()}};
 q('[data-x]').onclick=close;m.addEventListener('mousedown',e=>{if(e.target===m)close()});q('[data-go]').onclick=()=>make(false);q('[data-send]').onclick=()=>make(true);sum();if(files&&files.length)add(files)}
window.openMulti=openMulti;
window.openPhoto=openPhoto;
/* viewer toolbar + other previously dead controls */
const ico=n=>$$('button').find(b=>{const q=b.querySelector('.material-symbols-outlined');return q&&q.textContent.trim()===n});
const TB={restart_alt:['Reset view',()=>{yaw=-.6;pitch=.55;zoom=1;auto=true;draw()}],open_with:['Center model',()=>{zoom=1;draw()}],rotate_right:['Turn auto-rotate on/off',()=>{auto=!auto;toast(auto?'Auto-rotate on':'Auto-rotate off',1500)}],aspect_ratio:['Fit to view',()=>{zoom=1;yaw=-.6;pitch=.55;auto=false;draw()}],flip_to_front:['Front view',()=>{yaw=0;pitch=0;auto=false;draw()}],flip:['Back view',()=>{yaw=Math.PI;pitch=0;auto=false;draw()}]};
Object.entries(TB).forEach(([i,[t,fn]])=>{const b=ico(i);if(b){b.title=t;b.setAttribute('aria-label',t);b.onclick=fn}});
const fsb=ico('fullscreen');if(fsb){fsb.title='Fullscreen';fsb.onclick=()=>{if(document.fullscreenElement)document.exitFullscreen();else{const f=root.requestFullscreen||root.webkitRequestFullscreen;if(!f)return toast('Fullscreen is not available in this browser');const r=f.call(root);if(r&&r.catch)r.catch(()=>toast('Your browser blocked fullscreen - try pressing F11'))}}}
const dg=has('button','Diagnostics'),ah=has('button','Repair Mesh');if(dg)dg.onclick=()=>run&&run.onclick&&run.onclick();if(ah)ah.onclick=heal;
/* ===== Assembly: put several parts on one plate, then slice them together ===== */
var ASM={parts:[],src:null,mesh:null,gap:5,turn:true,W:256,D:256,last:null},asmUid=0;
function asmCount(){return ASM.parts.reduce((s,p)=>s+p.copies,0)}
function asmLabel(){try{const a=has('a','Assembly');if(!a)return;const w=document.createTreeWalker(a,NodeFilter.SHOW_TEXT);let nd;
 while(nd=w.nextNode())if(/Assembly/.test(nd.nodeValue)){const n=!M?0:(M===ASM.src||M===ASM.mesh)?asmCount():1;nd.nodeValue='\n            Assembly ('+n+')\n          ';break}}catch(e){}}
function asmVol(p){let v=0;for(let i=0;i<p.length;i+=9)v+=(p[i]*(p[i+4]*p[i+8]-p[i+5]*p[i+7])-p[i+1]*(p[i+3]*p[i+8]-p[i+5]*p[i+6])+p[i+2]*(p[i+3]*p[i+7]-p[i+4]*p[i+6]))/6;return v}
function asmPart(p0,name){let p=p0;if(asmVol(p)<0){p=Float32Array.from(p);for(let i=0;i<p.length;i+=9)for(let k=0;k<3;k++){const t=p[i+3+k];p[i+3+k]=p[i+6+k];p[i+6+k]=t}}   // inside-out parts are turned the right way round
 const mn=[1e9,1e9,1e9],mx=[-1e9,-1e9,-1e9];for(let i=0;i<p.length;i+=3)for(let k=0;k<3;k++){const v=p[i+k];if(v<mn[k])mn[k]=v;if(v>mx[k])mx[k]=v}
 return{id:++asmUid,name,p,n:p.length/9,mn,dim:mx.map((v,k)=>v-mn[k]),copies:1,turned:false}}
function asmFromModel(){const q=S===1?M.p:Float32Array.from(M.p,v=>v*S);ASM.parts=[asmPart(q,M.name)];ASM.src=M;ASM.mesh=null}
/* shelf packing: big parts first, left to right, new row when the row is full. A part may be turned a quarter turn to fit. */
function asmArrange(){const W=ASM.W,D=ASM.D,g=ASM.gap,items=[];for(const pt of ASM.parts)for(let c=0;c<pt.copies;c++)items.push(pt);
 items.sort((a,b)=>Math.max(b.dim[0],b.dim[1])-Math.max(a.dim[0],a.dim[1]));
 const placed=[],left=[];let x=0,y=0,rowH=0;
 const opts=pt=>{const o=[[pt.turned?pt.dim[1]:pt.dim[0],pt.turned?pt.dim[0]:pt.dim[1],pt.turned]];if(ASM.turn)o.push([o[0][1],o[0][0],!pt.turned]);return o};
 for(const pt of items){let ch=opts(pt).find(o=>x+o[0]<=W+1e-6&&y+o[1]<=D+1e-6);
  if(!ch){const ny=y+rowH+(rowH?g:0);const c2=opts(pt).find(o=>o[0]<=W+1e-6&&ny+o[1]<=D+1e-6);if(c2){y=ny;x=0;rowH=0;ch=c2}}
  if(!ch){left.push(pt);continue}
  placed.push({pt,x,y,w:ch[0],d:ch[1],turned:ch[2]});x+=ch[0]+g;rowH=Math.max(rowH,ch[1])}
 const used=placed.reduce((s,p)=>s+p.w*p.d,0)/(W*D);return{placed,left,used}}
function asmBuild(res){let n=0;for(const pl of res.placed)n+=pl.pt.n;const out=new Float32Array(n*9);let o=0;
 for(const pl of res.placed){const P=pl.pt.p,mn=pl.pt.mn,dy=pl.pt.dim[1];
  for(let i=0;i<P.length;i+=9){for(let v=0;v<3;v++){const b=i+v*3;let rx=P[b]-mn[0],ry=P[b+1]-mn[1];if(pl.turned){const t=rx;rx=dy-ry;ry=t}
    out[o+v*3]=pl.x+rx;out[o+v*3+1]=pl.y+ry;out[o+v*3+2]=P[b+2]-mn[2]}o+=9}}
 return out}
function openAssembly(){
 if(!M){toast('Open a model first, then add more parts to the plate 🧩',4500);return}
 if(!(M===ASM.src||M===ASM.mesh)||!ASM.parts.length)asmFromModel();
 const o=document.createElement('div'),pal=document.querySelector('#fx-pals img');o.className='pf-modal';
 o.innerHTML='<div class="pf-form asm"><div class="st-head">'+(pal?'<img src="'+pal.src+'" alt="">':'')+'<div><h3>Assembly 🧩</h3><small>Put several parts on one plate, then slice them together.</small></div></div>'+
  '<div class="asm-grid"><div class="asm-left"><canvas class="asm-plate" width="300" height="300" aria-label="Top view of the plate"></canvas><small class="arx-cap">Top view, front at the bottom</small></div><div class="asm-side"><div class="asm-rows"></div>'+
  '<div class="asm-add"><button type="button" class="asm-file">＋ Add a file…</button><select class="asm-samp" aria-label="Add a sample part"><option value="">＋ Add a sample…</option></select></div></div></div>'+
  '<div class="asm-opts"><label>Gap <input type="number" class="asm-gap" min="0" max="50" step="1"> mm</label><label>Plate <input type="number" class="asm-w" min="50" max="600"> × <input type="number" class="asm-d" min="50" max="600"> mm</label><label class="asm-chk"><input type="checkbox" class="asm-turn"> Turn parts to fit</label></div>'+
  '<p class="asm-info" role="status" aria-live="polite"></p><input type="file" accept=".stl,.obj,.3mf,.STL,.OBJ,.3MF" multiple hidden>'+
  '<div class="pf-btns"><button type="button" class="c">Close</button><button type="button" class="pri asm-go">Use this plate</button></div></div>';
 document.body.appendChild(o);
 const q=s=>o.querySelector(s),rows=q('.asm-rows'),cv=q('.asm-plate'),info=q('.asm-info'),go=q('.asm-go'),file=q('input[type=file]'),samp=q('.asm-samp');
 const close=()=>{o.remove();document.removeEventListener('keydown',esc,true)},esc=e=>{if(e.key==='Escape'){e.stopPropagation();close()}};
 q('.c').onclick=close;o.onclick=e=>{if(e.target===o)close()};document.addEventListener('keydown',esc,true);
 q('.asm-gap').value=ASM.gap;q('.asm-w').value=ASM.W;q('.asm-d').value=ASM.D;q('.asm-turn').checked=ASM.turn;
 if(window.PRsamples)PRsamples.list.forEach(s=>samp.add(new Option(s.name+'  ('+s.desc.split('.')[0]+')',s.id)));else samp.hidden=true;
 const draw=res=>{const s=cv.width/Math.max(ASM.W,ASM.D),g=cv.getContext('2d');g.clearRect(0,0,cv.width,cv.height);g.fillStyle='#f6efff';g.fillRect(0,0,ASM.W*s,ASM.D*s);g.strokeStyle='#bda3f2';g.lineWidth=2;g.strokeRect(1,1,ASM.W*s-2,ASM.D*s-2);
  const cols=['#a78bfa','#f9a8d4','#86efac','#fcd34d','#7dd3fc','#fdba74','#c4b5fd','#fda4af'];
  res.placed.forEach(pl=>{const i=ASM.parts.indexOf(pl.pt),x=pl.x*s,y=(ASM.D-pl.y-pl.d)*s;g.fillStyle=cols[i%cols.length];g.fillRect(x,y,pl.w*s,pl.d*s);g.lineWidth=1;g.strokeStyle='#5b21b6';g.strokeRect(x+.5,y+.5,pl.w*s-1,pl.d*s-1);g.fillStyle='#2b1a4f';g.font='bold 12px system-ui,sans-serif';g.fillText(String(i+1),x+5,y+15)})};
 const render=()=>{const res=ASM.last=asmArrange();rows.textContent='';
  ASM.parts.forEach((pt,i)=>{const r=document.createElement('div');r.className='asm-row';r.dataset.i=i;
   r.innerHTML='<b class="asm-n"></b><span class="asm-nm"></span><small class="asm-sz"></small><span class="asm-cp"><button type="button" data-a="dec" aria-label="Fewer copies">−</button><i></i><button type="button" data-a="inc" aria-label="More copies">＋</button></span><button type="button" data-a="turn" title="Turn this part a quarter turn" aria-label="Turn a quarter turn">↻</button><button type="button" data-a="del" title="Remove this part" aria-label="Remove this part">🗑</button>';
   r.querySelector('.asm-n').textContent=i+1;r.querySelector('.asm-nm').textContent=pt.name;r.querySelector('.asm-nm').title=pt.name;r.querySelector('.asm-sz').textContent=pt.dim.map(v=>v.toFixed(1)).join(' × ')+' mm · '+pt.n.toLocaleString()+' triangles';r.querySelector('.asm-cp i').textContent='×'+pt.copies;
   const t=r.querySelector('[data-a=turn]');t.classList.toggle('on',pt.turned);t.setAttribute('aria-pressed',String(pt.turned));rows.appendChild(r)});
  draw(res);const tri=res.placed.reduce((s,p)=>s+p.pt.n,0);
  if(!ASM.parts.length)info.textContent='There are no parts yet. Add a file or a sample.';
  else if(res.left.length)info.textContent='⚠ '+res.left.length+' piece'+(res.left.length>1?'s do':' does')+' not fit on the plate ('+[...new Set(res.left.map(p=>p.name))].join(', ')+'). Try turning parts, a smaller gap, a bigger plate, or fewer copies.';
  else info.textContent='✓ All '+res.placed.length+' piece'+(res.placed.length>1?'s':'')+' fit. About '+Math.round(res.used*100)+'% of the plate is used ('+tri.toLocaleString()+' triangles).';
  info.className='asm-info'+(res.left.length?' warn':'');go.disabled=!res.placed.length;go.textContent=res.left.length&&res.placed.length?'Use this plate (leave out '+res.left.length+')':'Use this plate';asmLabel()};
 rows.onclick=e=>{const b=e.target.closest('button[data-a]');if(!b)return;const i=+b.closest('.asm-row').dataset.i,pt=ASM.parts[i],a=b.dataset.a;
  if(a==='inc')pt.copies=Math.min(50,pt.copies+1);else if(a==='dec')pt.copies=Math.max(1,pt.copies-1);else if(a==='turn')pt.turned=!pt.turned;else if(a==='del')ASM.parts.splice(i,1);render()};
 q('.asm-gap').oninput=e=>{ASM.gap=Math.max(0,Math.min(50,+e.target.value||0));render()};
 q('.asm-w').oninput=e=>{ASM.W=Math.max(50,Math.min(600,+e.target.value||256));render()};q('.asm-d').oninput=e=>{ASM.D=Math.max(50,Math.min(600,+e.target.value||256));render()};
 q('.asm-turn').onchange=e=>{ASM.turn=e.target.checked;render()};
 q('.asm-file').onclick=()=>file.click();
 file.onchange=async()=>{const fs=[...file.files];file.value='';for(const f of fs){try{if(f.size>250*1048576)throw Object.assign(new Error('big'),{kind:'big'});const p=await parseAny(await f.arrayBuffer(),f.name);if(!p||!p.length)throw Object.assign(new Error('empty'),{kind:'empty'});
   for(let i=0;i<Math.min(p.length,600);i++)if(!isFinite(p[i]))throw Object.assign(new Error('bad'),{kind:'empty'});ASM.parts.push(asmPart(Float32Array.from(p),f.name));toast('Added '+f.name+' ✨',2200)}
  catch(e){toast(e.kind==='cad'?f.name+' is a CAD file - export it as STL first.':e.kind==='big'?f.name+' is over 250 MB.':'I could not open '+f.name+' (it may be empty or damaged).',5000)}}render()};
 samp.onchange=()=>{const id=samp.value;samp.value='';if(!id||!window.PRsamples)return;const s=PRsamples.list.find(x=>x.id===id);ASM.parts.push(asmPart(PRsamples.flat(id),s.name));render()};
 go.onclick=()=>{const res=ASM.last;if(!res||!res.placed.length)return;const out=asmBuild(res);S=1;if(sc){sc.value=100;const i=document.getElementById('scale-indicator');if(i)i.textContent='100.0% Uniform'}
  setMesh(out,'Assembly - '+res.placed.length+' part'+(res.placed.length>1?'s':''),out.byteLength);ASM.mesh=M;ASM.src=null;close();asmLabel();
  toast('Plate ready: '+res.placed.length+' piece'+(res.placed.length>1?'s':'')+', '+Math.round(res.used*100)+'% of the plate'+(res.left.length?' ('+res.left.length+' left out)':'')+'. Check, slice or send it as usual ✨',6000)};
 render();go.focus()}
/* download the model as it is now (repairs and the scale slider included) */
function downloadSTL(){if(!M||!window.PRsamples)return;const base=(M.name||'model').replace(/\.[^.]+$/,'').replace(/[^\w.-]+/g,'_')||'model';
 const bytes=PRsamples.stlFromFlat(M.p,M.n,S,M.sv<0,base);PRsamples.saveBlob(new Blob([bytes],{type:'model/stl'}),base+'-printready.stl');
 toast('Saved '+base+'-printready.stl ('+M.n.toLocaleString()+' triangles'+(S!==1?', scaled to '+(S*100).toFixed(0)+'%':'')+') ⬇️',5000)}
(function(){const a=has('a','Assembly');if(a){a.dataset.wired='1';a.onclick=e=>{e.preventDefault();openAssembly()};a.title='Put several parts on one plate';a.setAttribute('role','button')}asmLabel()})();
function runHash(){let h=decodeURIComponent(location.hash.slice(1));if(!h)return;let m;
 if(/&send=1$/.test(h)){h=h.replace(/&send=1$/,'');let n=0;const t=setInterval(()=>{if(M&&M.size){clearInterval(t);sendPrinter()}else if(++n>60)clearInterval(t)},250)}   // arrived from a Dashboard card's "send to printer": open the printer list as soon as the model is loaded
 if(m=/^upload=(\d+)$/.exec(h)){const id=+m[1];history.replaceState(null,'','studio.html');idbGet(id).then(r=>{if(!r)return showErr('I could not find that file any more - please upload it again.');ingest(r.buf,r.name,r.buf.byteLength,id,true)})}
 else if(m=/^model=(\d+)$/.exec(h)){idbGet(+m[1]).then(async r=>{if(!r)return toast('That model was not kept (files over 1.5 MB need the local server: run python backend/server.py) or it was cleared - please upload it again',8000);try{setMesh(await parseAny(r.buf,r.name),r.name,r.buf.byteLength);toast('Reopened '+r.name+' ✨')}catch(e){showErr('Could not reopen '+r.name)}})}
 else if(h==='analysis')setTimeout(()=>run&&run.onclick&&run.onclick(),500);
 else if(h==='simulator'){const b=has('button','Toolpath');setTimeout(()=>b&&b.click(),500)}
 else if(h==='assistant')setTimeout(()=>window.PRtour&&PRtour.start(),700);
 else if(h==='slicer')setTimeout(openSettings,400);
 else if(h==='colours')setTimeout(openColours,400);
 else if(m=/^material=(.+)$/.exec(h)){const k=m[1];if(MAT[k]){ST={...ST,...MAT[k]};saveST();G=null;if(M)info();setTimeout(()=>{toast('Material preset applied: '+k+' ✨ (temperatures, speed, fan, retraction)',5000);openSettings()},500)}else toast('Unknown material preset',3000)}
 else if(m=/^sample=([a-z0-9-]+)$/.exec(h)){const sm=window.PRsamples&&PRsamples.list.find(x=>x.id===m[1]);if(!sm)toast('I do not know that sample model',3500);else{history.replaceState(null,'','studio.html');const u=PRsamples.stl(sm.id);ingest(u.buffer,sm.file,u.length)}}
 else if(h==='demo')loadDemo()}
addEventListener('hashchange',runHash);
['50%','75%','150%','Fit Bed'].forEach(t=>{const b=$$('button').find(x=>x.textContent.trim()===t);if(!b||!sc)return;b.addEventListener('click',()=>{if(t==='Fit Bed'&&M)sc.value=Math.max(20,Math.min(250,Math.floor(Math.min(250/M.dim[0],250/M.dim[1],250/M.dim[2])*100)));
 setTimeout(()=>{sc.dispatchEvent(new Event('input'));if(t==='Fit Bed')toast('Scaled to fill the 256 mm print plate ('+sc.value+'%) ✨',3500)},0)})});
window.PRstudio={ingestFile,loadDemo,heal,openSettings,openColours,openAssembly,downloadSTL};
setTimeout(runHash,200);
})();

