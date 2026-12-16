/* Smart printing card (Dashboard): print watchdog, auto bed leveling status, phone monitor link. Real data only. */
(function(){
const grid=document.getElementById('proj-grid');if(!grid)return;
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const get=async u=>{try{const r=await fetch(u);return r.ok?await r.json():null}catch(e){return null}};
const sec=grid.parentElement,card=document.createElement('div');card.id='smart-card';
card.style.cssText='margin:0 0 16px;padding:16px;border-radius:20px;background:rgba(255,255,255,.85);border:1px solid #eadcff;box-shadow:0 4px 18px #7c3aed1f;font-size:14px;color:#2a1659';
card.innerHTML='<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><b style="font-size:17px">🛡️ Smart printing</b><button id="sm-al" type="button" style="padding:6px 14px;border-radius:99px;border:0;background:linear-gradient(90deg,#8b5cf6,#ec4899);color:#fff;font-weight:700;cursor:pointer">🔔 Phone alerts</button> <button id="sm-cam" type="button" style="padding:6px 14px;border-radius:99px;border:0;background:linear-gradient(90deg,#8b5cf6,#ec4899);color:#fff;font-weight:700;cursor:pointer">📷 Camera</button> <button id="sm-mon" type="button" style="padding:6px 14px;border-radius:99px;border:0;background:linear-gradient(90deg,#8b5cf6,#ec4899);color:#fff;font-weight:700;cursor:pointer">📱 Phone monitor</button></div><div id="sm-body" style="margin-top:8px;line-height:1.5"></div>';
sec.insertBefore(card,sec.firstElementChild);
const body=card.querySelector('#sm-body');
async function tick(){
 const L=await get('/api/printers'),W=await get('/api/watchdog');
 if(!L){body.textContent='Server not reachable.';return}
 const S=await Promise.all(L.map(p=>get('/api/printers/'+p.id+'/status')));
 let h='<div><b>Print watchdog:</b> '+(L.length?'watching '+L.length+' printer'+(L.length===1?'':'s')+' while they print. It pauses a print if the nozzle is more than '+(W?W.tempLimit:25)+' °C off target for '+(W?W.tempSecs:20)+' s or nothing moves for '+(W?W.stallSecs:120)+' s. It reads temperatures and progress only (no camera).':'add a printer to start watching.')+'</div>';
 const al=(W&&W.alerts||[]).slice(-3).reverse();
 h+=al.length?al.map(a=>'<div style="color:#b4233a">⚠ '+esc(a.printer)+': '+esc(a.msg)+' <small>('+new Date(a.t*1000).toLocaleTimeString()+')</small></div>').join(''):(L.length?'<div style="color:#059669">No alerts so far.</div>':'');
 const bm=L.map((p,i)=>{const s=S[i]||{};return s.virtual||s.bedMesh!==undefined?esc(p.name)+': '+(s.bedMesh?'mesh probed, bed varies '+s.bedMesh.range+' mm (simulated)':'not probed yet (turn on Auto bed leveling in Studio settings)'):null}).filter(Boolean);
 h+='<div style="margin-top:6px"><b>Auto bed leveling:</b> '+(bm.length?bm.join(' · '):'a G29 line is added to your G-code when you turn it on in Studio settings. Real printers run their own leveling.')+'</div>';
 const fc=S.reduce((n,s)=>n+((s&&s.filamentChanges)||0),0);
 h+='<div style="margin-top:6px"><b>Colour and filament changes:</b> set layers in Studio settings (M600 pause)'+(fc?'. Pauses so far on virtual printers: '+fc:'')+'.</div>';
 const A=await get('/api/alerts');
 if(A){const on=Object.keys(A.events||{}).filter(k=>A.events[k]).map(k=>({problem:'problems',power:'power loss',filament:'filament changes',done:'finished prints'}[k]||k));
  h+='<div style="margin-top:6px"><b>Phone alerts:</b> '+(A.phone?'texts to '+esc(A.masked)+' for '+(on.length?esc(on.join(', ')):'nothing (all switched off)')+'. ':'add your phone number to get a text when something goes wrong. ')
   +(A.provider.kind==='none'?'<span style="color:#b45309">No SMS gateway is set up yet, so alerts show here and on the phone monitor only (see the README, "Phone alerts").</span>':'<span style="color:#059669">SMS: '+esc(A.provider.label)+'.</span>')+'</div>'}
 body.innerHTML=h}
card.querySelector('#sm-cam').onclick=async()=>{
 const L=await get('/api/printers');if(!L||!L.length){alert('Add a printer first.');return}
 const o=document.createElement('div');o.className='pf-modal';
 o.innerHTML='<div class="pf-form" role="dialog" aria-label="Printer camera" style="width:min(560px,100%)"><h3>📷 Printer camera</h3><label>Printer<select id="cm-p">'+L.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name)+'</option>').join('')+'</select></label>'
  +'<div id="cm-box" style="background:#2a2140;border-radius:14px;min-height:160px;display:flex;align-items:center;justify-content:center;overflow:hidden"><img id="cm-img" alt="Printer camera" style="max-width:100%;display:block"><span id="cm-none" style="color:#e9defc;padding:16px;display:none"></span></div>'
  +'<p class="pf-note" id="cm-note"></p><label id="cm-ch" style="display:none">Random faults (to test the watchdog)<select id="cm-c"><option value="0">Off</option><option value="1">Rare (about 1 per print hour)</option><option value="10">Often (about 10 per print hour)</option></select></label>'
  +'<div class="pf-btns"><button class="cm-x" type="button">Close</button></div></div>';
 document.body.appendChild(o);const q=x=>o.querySelector(x);let timer=null,cur=null;
 const load=()=>{const id=q('#cm-p').value;q('#cm-img').src='/api/printers/'+id+'/snapshot?t='+Date.now()};
 q('#cm-img').onload=()=>{q('#cm-img').style.display='block';q('#cm-none').style.display='none'};
 q('#cm-img').onerror=()=>{q('#cm-img').style.display='none';q('#cm-none').style.display='block';q('#cm-none').textContent='No camera picture. A real printer needs a webcam set up in Klipper/Moonraker or OctoPrint.'};
 const pick=async()=>{const id=q('#cm-p').value,s=await get('/api/printers/'+id+'/status');cur=s;const v=!!(s&&s.virtual);
  q('#cm-note').textContent=v?'This is a simulated camera: a top-down picture drawn from the G-code the virtual printer is running. It is not a real photo.':'Live still picture from the printer\'s own webcam, refreshed every 2 seconds.';
  q('#cm-ch').style.display=v?'':'none';if(v)q('#cm-c').value=String([0,1,10].includes(s.chaos)?s.chaos:(s.chaos>0?(s.chaos<=1?1:10):0));load()};
 q('#cm-p').onchange=pick;q('#cm-c').onchange=async()=>{await fetch('/api/printers/'+q('#cm-p').value+'/chaos',{method:'POST',body:JSON.stringify({rate:+q('#cm-c').value})})};
 const close=()=>{clearInterval(timer);o.remove()};q('.cm-x').onclick=close;o.onclick=e=>{if(e.target===o)close()};pick();timer=setInterval(()=>{if(!document.hidden)load()},2000)};
card.querySelector('#sm-al').onclick=async()=>{
 const A=await get('/api/alerts');if(!A)return;const o=document.createElement('div');o.className='pf-modal';
 const INFO={problem:['⚠️','Something is wrong','Temperature problem, a stuck print or a paused print'],power:['⚡','Power cut or printer error','The printer lost power or reported an error'],filament:['🎨','Time to change filament','A colour change (M600) needs you'],done:['🎉','Print finished','Your model is ready to collect']};
 const ev=Object.keys(A.eventNames).map(k=>{const f=INFO[k]||['🔔',A.eventNames[k],''];return '<label class="al-opt"><span class="al-ic">'+f[0]+'</span><span class="al-tx"><b>'+esc(f[1])+'</b><small>'+esc(f[2])+'</small></span><input type="checkbox" data-ev="'+k+'"'+(A.events[k]?' checked':'')+'><i class="al-sw" aria-hidden="true"></i></label>'}).join('');
 o.innerHTML='<div class="pf-form al-form" role="dialog" aria-label="Phone alerts"><h3>🔔 Phone alerts</h3><p class="pf-note al-sub">Get a text message when something needs your attention, so you do not have to keep watching the screen.</p>'
  +'<div id="al-gw" class="al-status"></div>'
  +'<div class="al-step"><span class="al-n">1</span> Your phone number</div>'
  +'<input id="al-ph" type="tel" inputmode="tel" autocomplete="tel" aria-label="Phone number with country code" placeholder="+91 98765 43210" value="'+esc(A.phone)+'"><div class="al-hint" id="al-hint">Start with <b>+</b> and your country code, for example <b>+91</b> for India.</div>'
  +'<div class="al-step"><span class="al-n">2</span> Text me when…</div><div class="al-opts">'+ev+'</div>'
  +'<div class="al-msg" id="al-err" role="status" aria-live="polite"></div>'
  +'<div class="al-step"><span class="al-n">3</span> Recent activity</div><div id="al-log" class="al-log"></div>'
  +'<div class="pf-btns"><button class="al-x" type="button">Close</button><button class="al-t" type="button">Send me a test text</button><button class="pri al-s" type="button">Save</button></div></div>';
 document.body.appendChild(o);const q=x=>o.querySelector(x);
 const cc=(()=>{try{return /Calcutta|Kolkata/.test(Intl.DateTimeFormat().resolvedOptions().timeZone)?'+91':''}catch(e){return ''}})();
 const hint=()=>{const v=q('#al-ph').value.trim(),h=q('#al-hint'),digits=v.replace(/\D/g,'');
  if(cc==='+91'&&v&&!v.startsWith('+')&&/^[6-9]\d{9}$/.test(digits)){h.innerHTML='Add the country code? <button type="button" class="al-fix">Use +91 '+digits+'</button>';h.querySelector('.al-fix').onclick=()=>{q('#al-ph').value='+91'+digits;hint();q('#al-ph').focus()}}
  else if(v&&!v.startsWith('+'))h.innerHTML='<span class="al-warn">Start with + and your country code, for example +91 98765 43210.</span>';
  else h.innerHTML='Start with <b>+</b> and your country code, for example <b>+91</b> for India.'};
 q('#al-ph').addEventListener('input',hint);hint();
 const say=(t,k)=>{const e=q('#al-err');e.className='al-msg'+(k?' '+k:'');e.textContent=t};
 const nice=l=>{const s=String(l.sms||'');return /no SMS gateway/.test(s)?['✉️','Not texted: texts are not switched on yet']:/no phone number/.test(s)?['✉️','Not texted: no phone number saved']:/^sent/i.test(s)?['✅','Text sent']:/limit|too many|duplicate|again/i.test(s)?['⏳','Not texted: '+s]:['⚠️','Text failed: '+s]};
 const paint=d=>{q('#al-gw').className='al-status '+(d.provider.kind==='none'?'off':'on');
  q('#al-gw').innerHTML=d.provider.kind==='none'?'<b>📵 Text messages are not switched on yet</b><span>Alerts still show on this Dashboard and on the phone monitor. To get real texts, the app needs an SMS service.</span><details><summary>How do I switch on texts?</summary><ol><li>Make a free account at <b>twilio.com</b> (or use any SMS web-hook service).</li><li>Copy your Account SID, Auth Token and Twilio phone number.</li><li>Put them in the project settings (README, section “Phone alerts setup”) and restart the app.</li></ol></details>':'<b>✅ Text messages are switched on</b><span>Texts are sent through '+esc(d.provider.label)+'.</span>';
  q('#al-log').innerHTML=(d.log||[]).length?d.log.map(l=>{const n=nice(l);return '<div class="al-li"><span>'+n[0]+'</span><div><div>'+esc(l.text)+'</div><small>'+esc(n[1])+' · '+new Date(l.t*1000).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})+'</small></div></div>'}).join(''):'<div class="al-empty">Nothing yet. Alerts will be listed here.</div>'};paint(A);
 const save=async()=>{const ev={};o.querySelectorAll('[data-ev]').forEach(c=>ev[c.dataset.ev]=c.checked);
  const r=await fetch('/api/alerts',{method:'POST',body:JSON.stringify({phone:q('#al-ph').value,events:ev})}),j=await r.json().catch(()=>({}));
  if(!r.ok){say(j.error||'Could not save.','bad');return false}q('#al-ph').value=j.phone;hint();tick();return true};
 q('.al-s').onclick=async()=>{if(await save()){const d=await get('/api/alerts');say('Saved ✓ '+((d&&d.provider.kind!=='none')?(q('#al-ph').value?'You will get a text on '+q('#al-ph').value+'.':'Add a phone number to get texts.'):'Texts are not switched on yet, so for now alerts show on the Dashboard.'),'ok')}};
 q('.al-t').onclick=async()=>{if(!(await save()))return;q('.al-t').disabled=true;say('Sending…');const r=await fetch('/api/alerts/test',{method:'POST',body:'{}'}),j=await r.json().catch(()=>({}));q('.al-t').disabled=false;
  say(!r.ok?(j.error||'The test failed.'):j.result==='sent'?'Test text sent ✓ Check your phone.':j.result==='no gateway'?'Your number is saved, but no text was sent because texts are not switched on yet (see the box at the top).':'The SMS service did not accept the text. See the activity list below.',!r.ok||j.result==='failed'?'bad':j.result==='sent'?'ok':'warn');
  const d=await get('/api/alerts');if(d)paint(d)};
 q('.al-x').onclick=()=>o.remove();o.onclick=e=>{if(e.target===o)o.remove()}};
card.querySelector('#sm-mon').onclick=async()=>{
 const m=await get('/api/monitor'),o=document.createElement('div');o.className='pf-modal';
 const url=m&&m.running?(m.https?'https':'http')+'://'+m.lanIp+':'+m.port+m.path:'';
 o.innerHTML='<div class="pf-form" role="dialog" aria-label="Phone monitor"><h3>📱 Phone monitor</h3>'+(url?'<p>Open this on a phone on the <b>same Wi-Fi</b>. It shows each printer\'s state, progress and temperatures, and the queue. It is read-only: nobody can control a printer from it.</p><canvas id="sm-qr" style="display:block;margin:8px auto"></canvas><p style="word-break:break-all;font-family:monospace;font-size:12px">'+esc(url)+'</p><p class="pf-note">Anyone with this link can see your printer status, so only share it with people you trust. It changes every time the app starts. Away from home it needs the secure link from Studio &gt; View in AR (not tested here).</p>':'<p>The phone monitor is off because the AR/share server is not running (it was started with <code>--no-ar</code> or its port is busy).</p>')+'<div class="pf-btns"><button type="button" class="c">Close</button></div></div>';
 document.body.appendChild(o);o.querySelector('.c').onclick=()=>o.remove();o.onclick=e=>{if(e.target===o)o.remove()};
 const c=o.querySelector('#sm-qr');if(c&&window.PRqr&&!PRqr.draw(c,url,200))c.style.display='none'};
tick();setInterval(()=>{if(!document.hidden)tick()},6000);
})();
