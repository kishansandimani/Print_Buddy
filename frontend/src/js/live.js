/* Live facts for the header chip, the Dashboard greeting and counters. Everything here comes from the server or this browser: no fixed demo values. */
(function(){
const $=id=>document.getElementById(id),pl=(n,w)=>n+' '+w+(n===1?'':'s');
const get=async u=>{try{const r=await fetch(u);return r.ok?await r.json():null}catch(e){return null}};
let models=null;
let nm='';function who(){return nm}
get('/api/profile').then(d=>{if(!d)return;const n=(d.name||d.username||'').trim().split(/\s+/)[0];nm=n?n.charAt(0).toUpperCase()+n.slice(1):'';tick()});
function spoolText(){try{const v=JSON.parse(localStorage.getItem('pr_spool')||'null');return v&&v.total>0?v.name+' · '+Math.round(v.left)+' g':'Not set up'}catch(e){return 'Not set up'}}
async function tick(){
 const L=await get('/api/printers');
 const chip=$('lv-chip'),dot=chip&&chip.previousElementSibling;
 if(L===null){if(chip)chip.textContent='Server not reachable';if(dot)dot.style.background='#c0334d';hero('Start the app with python backend/server.py','Open the app with python backend/server.py (then sign in) to use printers, the queue and your saved models.','The server is not reachable.');const n=$('lv-notes');if(n)n.textContent='0 notifications';return}
 const [Q,H]=await Promise.all([get('/api/queue'),get('/api/history')]);
 const S=await Promise.all(L.map(p=>get('/api/printers/'+p.id+'/status')));
 const on=S.filter(s=>s&&s.state&&s.state!=='offline'&&s.state!=='error').length,pr=S.filter(s=>s&&s.state==='printing').length;
 const wait=(Q||[]).filter(j=>j.status==='queued').length,run=(Q||[]).filter(j=>j.status==='printing').length;
 const txt=!L.length?'No printer added':on+' of '+pl(L.length,'printer')+' online'+(pr?' · '+pr+' printing':on?' · idle':'');
 if(chip)chip.textContent=txt;if(dot)dot.style.background=on?'':'#b7aed0';
 // hero line: the first printer that is printing, else the first printer
 let h='No printer added yet';
 if(L.length){const i=Math.max(0,S.findIndex(s=>s&&s.state==='printing')),p=L[i],s=S[i]||{},t=s.nozzle!=null?Math.round(s.nozzle)+'°C nozzle':'',b=s.bed!=null?Math.round(s.bed)+'°C bed':'';h=p.name+' • '+String(s.state||'unknown').toUpperCase()+(t?' '+t:'')+(b?' / '+b:'')}
 const day=Date.now()-864e5,notes=(H||[]).filter(e=>(e.t||e.time||0)*(e.t>1e12?1:1000)>day).length;
 const sub=(models==null?'':'You have analysed '+pl(models,'model')+'. ')+(L.length?on+' of '+pl(L.length,'printer')+' online. ':'No printer is connected yet. ')+(wait+run?pl(wait+run,'job')+' in the print queue.':'The print queue is empty.');
 hero(h,sub,!L.length?'Hello! Add a printer to get started.':on===L.length?'All '+pl(L.length,'printer')+' online.':on+' of '+pl(L.length,'printer')+' online.');
 const n=$('lv-notes');if(n)n.textContent=pl(notes,'notification')+' today';
 const pc=$('pf-count');if(pc&&!document.querySelector('.pf'))pc.textContent='0 Connected';
 const q=$('pq-side');if(q&&!Q)q.textContent='Idle • 0 In Queue';
}
function hero(printer,sub,bubble){
 const a=$('lv-hero-printer');if(a)a.textContent=printer;const w=$('lv-welcome');if(w){const n=who();w.textContent=n&&n!=='Guest'?'Welcome back, '+n+'!':'Welcome back!'}
 const s=$('lv-sub');if(s)s.textContent=sub;const b=$('lv-bubble');if(b)b.textContent=bubble;const sp=$('lv-spools');if(sp)sp.textContent=spoolText()}
tick();setInterval(()=>{if(!document.hidden)tick()},6000);
window.PRlive={setModels:n=>{models=n;tick()},tick};
})();
