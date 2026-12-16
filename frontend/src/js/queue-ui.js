(function(){
const $=(s,r=document)=>r.querySelector(s),esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const byText=(t)=>[...document.querySelectorAll('button')].find(b=>!b.closest('.pf-modal')&&b.textContent.includes(t));
const say=m=>{const t=document.createElement('div');t.className='ui-toast';t.textContent=m;document.body.appendChild(t);setTimeout(()=>t.remove(),3200)};
let Q=[],printers=[],names={};
const word={queued:'Waiting',printing:'Printing',done:'Done',failed:'Failed',cancelled:'Cancelled'};
async function load(){
 try{const r=await fetch('/api/queue');if(!r.ok)return;Q=await r.json()}catch(e){return}
 try{const r=await fetch('/api/printers');if(r.ok){printers=await r.json();names={};printers.forEach(p=>names[p.id]=p.name)}}catch(e){}
 draw()}
function row(j){const where=j.printer?(names[j.printer]||'removed printer'):(j.target&&j.target!=='any'?'waiting for '+(names[j.target]||'its printer'):'any free printer');
 const x=j.status==='queued'||j.status==='printing';
 return `<div class="pq-row"><div><b title="${esc(j.name)}">${esc(j.name)}</b><small>${esc(where)}${j.note&&j.status!=='done'?' • '+esc(j.note):''}</small></div><div style="display:flex;gap:6px;align-items:center"><span class="pq-st" data-s="${j.status}">${word[j.status]||j.status}</span>${x?`<button class="pf-cancel" data-cancel="${j.id}">${j.status==='printing'?'Stop':'Remove'}</button>`:''}</div></div>`}
function html(){return Q.length?Q.slice().reverse().map(row).join(''):'<p class="pq-empty">The queue is empty. Add G-code and the next free printer will pick it up.</p>'}
function draw(){const w=Q.filter(j=>j.status==='queued').length,pr=Q.filter(j=>j.status==='printing').length;
 const b=$('#pq-badge');if(b)b.textContent=w+' waiting';
 const sd=$('#pq-side');if(sd)sd.textContent=(pr?'Printing • ':'Idle • ')+(w+pr)+' In Queue';
 const p=$('#pq-panel');if(p)p.innerHTML=html();
 const l=$('#pq-modal-list');if(l)l.innerHTML=html();
 document.querySelectorAll('[data-cancel]').forEach(b=>b.onclick=async()=>{b.disabled=true;const r=await fetch('/api/queue/'+b.dataset.cancel+'/cancel',{method:'POST'});if(!r.ok)say('Could not stop that job');load()})}
function modal(inner,wide){const m=document.createElement('div');m.className='pf-modal';m.innerHTML=`<div class="pf-form pq-wide" role="dialog">${inner}</div>`;
 const close=()=>{m.remove();document.removeEventListener('keydown',k)};const k=e=>{if(e.key==='Escape')close()};document.addEventListener('keydown',k);
 m.addEventListener('mousedown',e=>{if(e.target===m)close()});document.body.appendChild(m);m.querySelectorAll('[data-close]').forEach(b=>b.onclick=close);return m}
function queueModal(){
 const m=modal(`<h3>Print queue</h3><p class="pf-note">Jobs go to the next free printer, one job per printer at a time. Add finished G-code files here, or use “Add to queue” / “Batch” in the Studio to slice models first.</p>
 <label>Send to<select id="pq-target"><option value="any">Any free printer</option>${printers.map(p=>`<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select></label>
 <label>G-code files<input id="pq-files" type="file" accept=".gcode,.gco,.g" multiple></label><div class="pf-err" id="pq-err"></div>
 <div class="pq-list" id="pq-modal-list"></div>
 <p class="pf-note">Have STL/OBJ/3MF models instead? <a href="studio.html#batch" style="color:#7c3aed;font-weight:600">Slice several in the Studio</a>.</p><div class="pf-btns"><button data-clear>Clear finished</button><button data-close>Close</button><button class="pri" id="pq-add">Add files</button></div>`);
 draw();
 m.querySelector('[data-clear]').onclick=async()=>{await fetch('/api/queue/clear',{method:'POST'});load()};
 m.querySelector('#pq-add').onclick=async()=>{const fs=[...m.querySelector('#pq-files').files],er=m.querySelector('#pq-err');er.textContent='';
  if(!fs.length){er.textContent='Choose one or more .gcode files first.';return}
  let ok=0;for(const f of fs){const r=await fetch('/api/queue?name='+encodeURIComponent(f.name)+'&printer='+encodeURIComponent(m.querySelector('#pq-target').value),{method:'POST',body:await f.arrayBuffer()});
   if(r.ok)ok++;else{let j={};try{j=await r.json()}catch(e){}er.textContent=f.name+': '+(j.error||'refused');break}}
  if(ok){say(ok+' job'+(ok>1?'s':'')+' added');m.querySelector('#pq-files').value=''}load()}}
async function firmware(){
 const m=modal(`<h3>Firmware check</h3><p class="pf-note">Read-only: shows which software each printer reports and whether Moonraker lists updates. Nothing is flashed or changed.</p><div class="pq-list" id="fw-list"><p class="pq-empty">Asking your printers…</p></div><div class="pf-btns"><button data-close>Close</button></div>`);
 let L=[];try{const r=await fetch('/api/firmware');L=r.ok?await r.json():[]}catch(e){}
 const box=m.querySelector('#fw-list');if(!box)return;
 box.innerHTML=L.length?L.map(f=>`<div class="pq-fw"><b>${esc(f.name)}</b> <small>(${esc(f.type)})</small>
  <div>${f.online?'Online':'Offline'}${f.software?' • '+esc(f.software):''}${f.host?' • host '+esc(f.host):''}${f.state?' • '+esc(f.state):''}</div>
  ${f.message&&f.state&&f.state!=='ready'?`<div>${esc(f.message)}</div>`:''}
  <div>${(f.updates&&f.updates.length)?'Updates listed: '+f.updates.map(u=>esc(u.name+' '+u.current+' → '+u.remote)).join(', '):(f.online?'No updates listed by the printer':'Could not reach this printer')}</div></div>`).join(''):'<p class="pq-empty">No printers yet. Add one (or a virtual printer) in the Printers section first.</p>'}
function wire(){const b=byText('Batch Slicing Queue'),f=byText('Firmware Sync');
 if(b)b.addEventListener('click',e=>{e.preventDefault();queueModal()});if(f)f.addEventListener('click',e=>{e.preventDefault();firmware()})}
wire();load();setInterval(()=>{if(!document.hidden)load()},3000);
window.PRqueue={reload:load,open:queueModal,firmware:firmware};
})();
