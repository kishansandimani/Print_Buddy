(function(){
/* Spool Telemetry: a filament log you keep yourself. PrintReady has no spool sensor, so the grams are what you enter. */
const KEY='pr_spool',DEF={name:'My spool',material:'PLA',total:1000,left:1000};
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let sp=Object.assign({},DEF),isSet=false;try{const v=JSON.parse(localStorage.getItem(KEY)||'null');if(v&&v.total>0){sp=Object.assign(sp,v);isSet=true}}catch(e){}
const save=()=>{isSet=true;try{localStorage.setItem(KEY,JSON.stringify(sp))}catch(e){}};
const pct=()=>Math.max(0,Math.min(100,Math.round(sp.left/sp.total*100)));
const lab=[...document.querySelectorAll('span')].find(s=>s.textContent.trim()==='Spool Telemetry'&&!s.children.length);
if(!lab)return;
const card=lab.closest('.flex.flex-col');
function paint(){if(!card)return;const sps=[...card.querySelectorAll('span')];
 const pc=sps.find(s=>/^(\d+%|–)$/.test(s.textContent.trim())),nm=sps.find(s=>/ Left$|g Left$|^Tap to set up$/.test(s.textContent.trim())),bar=card.querySelector('.rounded-full.overflow-hidden>div');
 const nameEl=nm&&nm.previousElementSibling;
 if(pc)pc.textContent=isSet?pct()+'%':'–';if(nm)nm.textContent=isSet?Math.round(sp.left)+'g Left':'Tap to set up';if(nameEl)nameEl.textContent=isSet?sp.name:'No spool yet';
 if(bar){bar.classList.remove('w-[72%]');bar.style.width=isSet?pct()+'%':'0%';bar.style.background=pct()<15?'linear-gradient(90deg,#ff7a8a,#e5484d)':''}}
function latest(){try{const L=JSON.parse(localStorage.getItem('pr_models')||'[]');const r=L[0];if(!r||!r.est)return null;const m=/(\d+)\s*g/.exec(r.est.fil||'');return m?{name:r.name,g:+m[1]}:null}catch(e){return null}}
async function live(){let out=[];try{const r=await fetch('/api/printers');if(!r.ok)return out;const L=await r.json();
  await Promise.all(L.map(async p=>{try{const s=await fetch('/api/printers/'+p.id+'/status').then(r=>r.json());if(s.state==='printing'&&s.filament>0)out.push({name:p.name,m:s.filament/1000,file:s.file})}catch(e){}}))}catch(e){}return out}
function open(){
 const need=latest(),m=document.createElement('div');m.className='pf-modal';
 const warn=need&&need.g>sp.left?'<p class="pf-err">⚠ '+esc(need.name)+' needs about '+need.g+' g but only '+Math.round(sp.left)+' g is left on this spool.</p>':'';
 m.innerHTML=`<div class="pf-form pq-wide" role="dialog" aria-label="Spool telemetry"><h3>Spool telemetry 🧵</h3>
 <div class="spl-top">${isSet?'':'<p style="margin:0 0 6px;color:#7c3aed;font-weight:700">No spool is set up yet. Fill in the form below and press Save.</p>'}<b>${esc(sp.name)}</b> <small>${esc(sp.material)}</small><div class="spl-bar"><i style="width:${pct()}%"></i></div><div><strong>${Math.round(sp.left)} g</strong> left of ${Math.round(sp.total)} g (${pct()}%) · about ${(sp.left/2.98).toFixed(0)} m of 1.75 mm filament</div></div>
 ${need?`<div class="pf-note">Your latest model, <b>${esc(need.name)}</b>, needs about <b>${need.g} g</b> (the Studio's estimate).</div>${warn}`:'<div class="pf-note">Open a model in the Studio to see how much filament it needs.</div>'}
 <div id="spl-live" class="pf-note">Checking your printers…</div>
 <label>Spool name<input id="spl-name" maxlength="40" value="${esc(sp.name)}"></label>
 <label>Material<select id="spl-mat">${['PLA','PLA+','Silk PLA','PETG','ABS','TPU'].map(x=>`<option${x===sp.material?' selected':''}>${x}</option>`).join('')}</select></label>
 <label>Full spool (g)<input id="spl-total" type="number" min="50" max="10000" value="${Math.round(sp.total)}"></label>
 <label>Left on the spool now (g)<input id="spl-left" type="number" min="0" max="10000" value="${Math.round(sp.left)}"></label>
 <div class="pf-err" id="spl-err"></div>
 <p class="pf-note">PrintReady has no scale or spool sensor, so these grams are what you enter. Weigh the spool now and then to keep it honest.</p>
 <div class="pf-btns">${need?'<button id="spl-use">Subtract '+need.g+' g</button>':''}<button id="spl-new">New spool</button><button data-x>Close</button><button class="pri" id="spl-save">Save</button></div></div>`;
 document.body.appendChild(m);
 const close=()=>{m.remove();document.removeEventListener('keydown',k)},k=e=>{if(e.key==='Escape')close()};document.addEventListener('keydown',k);
 m.addEventListener('mousedown',e=>{if(e.target===m)close()});m.querySelector('[data-x]').onclick=close;
 const q=s=>m.querySelector(s),err=q('#spl-err');
 const read=()=>{const t=+q('#spl-total').value,l=+q('#spl-left').value;if(!(t>=50&&t<=10000))return err.textContent='Full spool weight must be 50 to 10000 g.',null;if(!(l>=0&&l<=t))return err.textContent='Left must be between 0 and the full spool weight.',null;err.textContent='';return{name:q('#spl-name').value.trim().slice(0,40)||'My spool',material:q('#spl-mat').value,total:t,left:l}};
 q('#spl-save').onclick=()=>{const v=read();if(!v)return;sp=v;save();paint();close();flash('Spool saved 🧵')};
 q('#spl-new').onclick=()=>{const v=read();if(!v)return;sp=Object.assign(v,{left:v.total});save();paint();close();flash('New full spool: '+Math.round(sp.total)+' g')};
 const u=q('#spl-use');if(u)u.onclick=()=>{sp.left=Math.max(0,sp.left-need.g);save();paint();close();flash('Subtracted '+need.g+' g → '+Math.round(sp.left)+' g left')};
 live().then(L=>{const e=q('#spl-live');if(!e)return;e.innerHTML=L.length?L.map(x=>'🖨️ <b>'+esc(x.name)+'</b> is printing '+esc(x.file||'')+': '+x.m.toFixed(1)+' m used so far (about '+Math.round(x.m*2.98)+' g)').join('<br>'):'No printer is printing right now.'})}
function flash(t){const d=document.createElement('div');d.className='ui-toast';d.textContent=t;document.body.appendChild(d);setTimeout(()=>d.remove(),3000)}
if(card){card.style.cursor='pointer';card.setAttribute('role','button');card.tabIndex=0;card.title='Click to see and edit your filament spool';
 card.addEventListener('click',e=>{if(e.target.closest('a'))return;open()});card.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();open()}})}
paint();window.PRspool={open,paint};
})();
