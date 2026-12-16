/* "My account" panel: click the photo / name chip in the top bar.
   Shows the photo big, lets you change it (cropped square and shrunk), edit your display name, see your sign-in name and a few counts,
   change your password, sign out of every device, jump to the tools, and sign out.
   The photo and name are saved in your account on this computer's PrintReady database (and cached in this browser so the top bar paints at once). */
(()=>{
 const img=document.querySelector('header img[alt="Profile"]');if(!img)return;
 const chip=img.closest('.group')||(img.parentElement&&img.parentElement.parentElement);if(!chip)return;
 const nameEl=[...chip.querySelectorAll('span')].find(s=>s.firstChild&&s.firstChild.nodeType===3&&/Guest/.test(s.firstChild.nodeValue));
 const DEF_IMG=img.src,DEF_NAME='Guest',KEY='pr_profile';
 const load=()=>{try{return JSON.parse(localStorage.getItem(KEY))||{}}catch(e){return{}}};
 const store=p=>{try{localStorage.setItem(KEY,JSON.stringify(p));return true}catch(e){return false}};
 const dn=()=>user?user.charAt(0).toUpperCase()+user.slice(1):DEF_NAME;
 let prof=load(),user='',pop=null,open=false,msgT=0;
 const photo=()=>prof.photo||DEF_IMG,nm=()=>prof.name||dn();
 const api=async(u,b)=>{try{const r=await fetch(u,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)});let d={};try{d=await r.json()}catch(e){}return{ok:r.ok,status:r.status,d}}catch(e){return{ok:false,status:0,d:{}}}};
 const push=async ch=>{const r=await api('/api/profile',ch);if(r.ok)return true;say(r.status===0?'Saved on this screen only - the app is not answering.':(r.d.error||'Could not save that.'));return false};
 const apply=()=>{img.src=photo();if(nameEl)nameEl.firstChild.nodeValue='\n'+nm()+' ';chip.setAttribute('aria-label','Open my account ('+nm()+')');
  if(pop){pop.querySelector('.acct-photo img').src=photo();pop.querySelector('.acct-nm').textContent=nm();pop.querySelector('.acct-reset').hidden=!prof.photo}};
 chip.setAttribute('role','button');chip.tabIndex=0;chip.setAttribute('aria-haspopup','dialog');chip.setAttribute('aria-expanded','false');apply();
 const el=(t,c,h)=>{const e=document.createElement(t);if(c)e.className=c;if(h!==undefined)e.innerHTML=h;return e};
 const say=t=>{if(!pop)return;const m=pop.querySelector('.acct-msg');m.textContent=t;clearTimeout(msgT);msgT=setTimeout(()=>{m.textContent=''},4500)};

 /* big photo */
 const lightbox=()=>{const lb=el('div','acct-lb','<img alt="Your photo"><button type="button" aria-label="Close">✕</button>');lb.querySelector('img').src=photo();
  const off=()=>{lb.remove();document.removeEventListener('keydown',k,true)},k=e=>{if(e.key==='Escape'){e.stopPropagation();off()}};
  lb.onclick=off;document.addEventListener('keydown',k,true);document.body.appendChild(lb);lb.querySelector('button').focus()};

 /* picture -> square, 256 px, jpeg */
 const useFile=async f=>{
  if(!f)return;if(!/^image\//.test(f.type)){say('Please choose a picture file (JPG, PNG, WebP).');return}
  if(f.size>20*1024*1024){say('That picture is over 20 MB. Please pick a smaller one.');return}
  const url=URL.createObjectURL(f);
  try{const im=await new Promise((ok,no)=>{const i=new Image();i.onload=()=>ok(i);i.onerror=()=>no();i.src=url});
   const s=Math.min(im.naturalWidth,im.naturalHeight),c=document.createElement('canvas');c.width=c.height=256;const g=c.getContext('2d');
   g.fillStyle='#fff';g.fillRect(0,0,256,256);g.drawImage(im,(im.naturalWidth-s)/2,(im.naturalHeight-s)/2,s,s,0,0,256,256);
   let q=.88,data=c.toDataURL('image/jpeg',q);while(data.length>170000&&q>.4){q-=.12;data=c.toDataURL('image/jpeg',q)}
   const before=prof;prof=Object.assign({},prof,{photo:data});store(prof);apply();
   if(await push({photo:data}))say('New photo saved to your account 💖');else{}}
  catch(e){say("That picture type can't be opened here. Try a JPG or PNG.")}
  finally{URL.revokeObjectURL(url)}};

 /* name */
 const editName=()=>{const box=pop.querySelector('.acct-name'),cur=nm(),i=el('input','acct-input');i.value=cur;i.maxLength=24;i.setAttribute('aria-label','Your name');
  box.replaceChildren(i);i.focus();i.select();let done=false;
  const fin=ok=>{if(done)return;done=true;if(ok){const v=i.value.trim().slice(0,24);prof=Object.assign({},prof);if(v&&v!==dn())prof.name=v;else delete prof.name;store(prof);push({name:v===dn()?'':v}).then(o=>{if(o)say('Name saved to your account 🐾')})}
   box.replaceChildren(el('span','acct-nm'),el('button','acct-edit','✏️'));wire();apply()};
  i.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();e.stopPropagation();fin(true)}else if(e.key==='Escape'){e.preventDefault();e.stopPropagation();fin(false)}};i.onblur=()=>fin(true)};
 const wire=()=>{const b=pop.querySelector('.acct-edit');b.setAttribute('aria-label','Edit name');b.onclick=editName};

 const build=()=>{
  pop=el('div','acct-pop',`<div class="acct-top"><button type="button" class="acct-photo" aria-label="View my photo bigger"><img alt="Your photo"></button><button type="button" class="acct-cam" aria-label="Change photo" title="Change photo">📷</button>
   <div class="acct-name"><span class="acct-nm"></span><button type="button" class="acct-edit">✏️</button></div><div class="acct-user"></div></div>
   <div class="acct-stats"><div><b class="acct-n1">–</b><small>saved models</small></div><div><b class="acct-n2">–</b><small>printers</small></div></div>
   <div class="acct-links"><a href="studio.html">Open Studio</a><a href="dashboard.html">Dashboard</a><a href="simulator.html">Simulator</a></div>
   <details class="acct-sec"><summary>Password &amp; devices</summary><form class="acct-pw" autocomplete="off"><label>Current password<input type="password" class="pw0" autocomplete="current-password"></label><label>New password (10+ characters)<input type="password" class="pw1" autocomplete="new-password"></label><label>New password again<input type="password" class="pw2" autocomplete="new-password"></label><button type="submit" class="acct-pwgo">Change password</button><small>Changing it signs you out on every other device.</small></form><button type="button" class="acct-all">Sign out on all devices</button></details>
   <div class="acct-foot"><button type="button" class="acct-reset">Use the default photo</button><button type="button" class="acct-out">Sign out</button></div>
   <p class="acct-msg" role="status" aria-live="polite"></p><p class="acct-note">Your photo and name are saved in your PrintReady account on this computer.</p><input type="file" accept="image/*" hidden>`);
  pop.setAttribute('role','dialog');pop.setAttribute('aria-label','My account');pop.hidden=true;document.body.appendChild(pop);wire();
  const file=pop.querySelector('input[type=file]');
  pop.querySelector('.acct-photo').onclick=lightbox;pop.querySelector('.acct-cam').onclick=()=>file.click();file.onchange=()=>{useFile(file.files&&file.files[0]);file.value=''};
  pop.querySelector('.acct-reset').onclick=()=>{prof=Object.assign({},prof);delete prof.photo;store(prof);apply();push({photo:''}).then(o=>{if(o)say('Back to the default photo 🐾')})};
  pop.querySelector('.acct-out').onclick=async function(){this.disabled=true;try{await fetch('/api/auth/logout',{method:'POST'})}finally{location.replace('/login.html')}};
  pop.querySelector('.acct-pw').onsubmit=async e=>{e.preventDefault();const a=pop.querySelector('.pw0').value,n=pop.querySelector('.pw1').value,m=pop.querySelector('.pw2').value;
   if(!a||!n){say('Please fill in your current and new password.');return}if(n.length<10){say('The new password needs at least 10 characters.');return}if(n!==m){say('The two new passwords do not match.');return}
   const btn=pop.querySelector('.acct-pwgo');btn.disabled=true;const r=await api('/api/auth/password',{current:a,new:n});btn.disabled=false;
   if(r.ok){for(const c of['.pw0','.pw1','.pw2'])pop.querySelector(c).value='';say('Password changed. Other devices were signed out 🔒')}else say(r.status===0?'The app is not answering.':(r.d.error||'Could not change it.'))};
  const all=pop.querySelector('.acct-all');all.onclick=async()=>{if(!all.dataset.sure){all.dataset.sure='1';all.textContent='Click again to sign out everywhere';setTimeout(()=>{delete all.dataset.sure;all.textContent='Sign out on all devices'},4000);return}
   all.disabled=true;await api('/api/auth/signout-all',{});location.replace('/login.html')};
  pop.querySelector('.acct-sec').addEventListener('toggle',()=>{place();if(pop.querySelector('.acct-sec').open)pop.querySelector('.acct-sec').scrollIntoView({block:'nearest'})});   // the panel grows: keep it on screen
  pop.addEventListener('keydown',e=>{if(e.key==='Escape'){close();chip.focus()}});
  apply()};
 const place=()=>{if(!pop)return;const r=chip.getBoundingClientRect(),w=pop.offsetWidth||320;const h=pop.offsetHeight||420;pop.style.top=Math.max(10,Math.min(Math.round(r.bottom+10),innerHeight-h-10))+'px';pop.style.left=Math.max(10,Math.min(innerWidth-w-10,r.right-w))+'px'};
 const counts=async()=>{const get=async u=>{try{const r=await fetch(u);return r.ok?await r.json():null}catch(e){return null}};
  const [st,rec,pr]=await Promise.all([get('/api/auth/status'),get('/api/records'),get('/api/printers')]);
  if(!pop)return;if(st&&st.username){user=st.username;pop.querySelector('.acct-user').textContent='Signed in as @'+user}else pop.querySelector('.acct-user').textContent='';
  if(Array.isArray(rec))pop.querySelector('.acct-n1').textContent=rec.length;if(Array.isArray(pr))pop.querySelector('.acct-n2').textContent=pr.length};
 const show=()=>{if(!pop)build();open=true;pop.hidden=false;chip.setAttribute('aria-expanded','true');place();pop.classList.remove('in');void pop.offsetWidth;pop.classList.add('in');counts();pop.querySelector('.acct-photo').focus()};
 const close=()=>{if(!pop||!open)return;open=false;pop.hidden=true;chip.setAttribute('aria-expanded','false')};
 chip.addEventListener('click',e=>{e.preventDefault();open?close():show()});
 chip.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();open?close():show()}});
 document.addEventListener('click',e=>{if(!open)return;const path=e.composedPath?e.composedPath():[e.target];   /* the path is taken when the click happened, so buttons that replace themselves still count as inside */
  if(path.includes(pop)||path.includes(chip)||path.some(n=>n.classList&&n.classList.contains('acct-lb')))return;close()});
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&open&&!document.querySelector('.acct-lb')){close();chip.focus()}});
 addEventListener('resize',place);addEventListener('scroll',place,{passive:true});
 /* bring the saved profile in from the account; an older browser-only photo/name is moved up once */
 (async()=>{try{const r=await fetch('/api/profile');if(!r.ok)return;const d=await r.json();user=d.username||'';const local=load();
  if(!d.name&&!d.photo&&(local.name||local.photo)){const ch={};if(local.name)ch.name=local.name;if(local.photo)ch.photo=local.photo;const m=await api('/api/profile',ch);if(m.ok){d.name=m.d.name;d.photo=m.d.photo}}
  prof={};if(d.name)prof.name=d.name;if(d.photo)prof.photo=d.photo;store(prof);apply()}catch(e){}})();
})();
