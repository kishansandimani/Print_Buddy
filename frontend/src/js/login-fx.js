/* Login page motion + mascots. Pure decoration: sign-in works the same without it (auth.js does the real work).
   - a little pal sits on the form card and reacts: says hi, covers its eyes for the password, gets sad on a wrong password, celebrates a sign-in
   - show/hide password eye, hearts that fill up to the 10 characters a new password needs
   - floating hearts and stars, sparkles that follow the mouse, a confetti burst on success, four pals on the left
   - the card tilts toward the pointer. Everything calm-down for "reduce motion"; nothing here touches your password. */
(()=>{
 const $=s=>document.querySelector(s),reduce=!!(window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches);
 const fine=!!(window.matchMedia&&matchMedia('(pointer: fine)').matches);
 const again=(el,cls)=>{if(!el)return;el.classList.remove(cls);void el.offsetWidth;el.classList.add(cls)};
 const watch=(el,opts,fn)=>{if(el&&window.MutationObserver)new MutationObserver(fn).observe(el,opts)};
 const mk=(tag,cls,html)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(html!==undefined)e.innerHTML=html;return e};
 const pick=a=>a[Math.floor(Math.random()*a.length)];
 const notice=$('#notice'),wrap=$('.form-wrap'),row=$('#confirm-row'),user=$('#username'),pass=$('#password'),conf=$('#confirm'),submit=$('#submit');
 const PALS={pip:{img:'@@IMG login-pip.png@@',eyes:[40,58,45],name:'Pip'},foxy:{img:'@@IMG login-foxy.png@@',eyes:[34,58,34],name:'Foxy'},bamboo:{img:'@@IMG login-bamboo.png@@',name:'Bamboo'},chirpy:{img:'@@IMG login-chirpy.png@@',name:'Chirpy'}};
 const regMode=()=>!!row&&!row.hidden;

 /* ---- notice, mode switch, text swaps (CSS animations are retriggered) ---- */
 watch(notice,{childList:true},()=>{if(!notice.textContent)return;again(notice,'pop');
  if(notice.classList.contains('ok')){document.body.classList.add('signed-in');happy()}else{if(!reduce)again(wrap,'shake');sad()}});
 for(const id of['#title','#subtitle','#mode-label','#switch-copy'])watch($(id),{childList:true},()=>again($(id),'swap'));
 watch(row,{attributes:true,attributeFilter:['hidden']},()=>{if(!row.hidden)again(row,'slide-in');modeChanged()});

 /* ---- the greeter pal on the form card ---- */
 let g=null,bubble=null,wrapImg=null,sayT=0,actT=0,pal='pip',done=false;
 if(wrap){
  g=mk('div','greeter','<div class="bubble"><span></span></div><div class="pal-wrap"><img alt=""><i class="paw p1"></i><i class="paw p2"></i></div>');g.setAttribute('aria-hidden','true');
  wrap.insertBefore(g,wrap.firstChild);bubble=g.querySelector('.bubble span');wrapImg=g.querySelector('.pal-wrap');
  g.onclick=()=>{if(done)return;act('hop');say(pick(['Boop! 💖','Hehe! 🐾','Hi hi! ✨','Cozy day! ☕']));if(!reduce)burst(g,8)};
 }
 const character=n=>{if(!g)return;pal=n;const p=PALS[n],im=g.querySelector('img');im.src=p.img;wrapImg.style.setProperty('--e1',p.eyes[0]);wrapImg.style.setProperty('--e2',p.eyes[1]);wrapImg.style.setProperty('--ey',p.eyes[2])};
 const say=(t,ms)=>{if(!g)return;bubble.textContent=t;again(g,'talk');clearTimeout(sayT);sayT=setTimeout(()=>g.classList.remove('talk'),ms||3600)};
 const act=n=>{if(!g)return;for(const c of['hop','sad','wave','cheer'])g.classList.remove(c);void g.offsetWidth;g.classList.add(n);clearTimeout(actT);actT=setTimeout(()=>g.classList.remove(n),1400)};
 const sad=()=>{if(done)return;act('sad');say('Oops, try again 🥺',4200)};
 const happy=()=>{done=true;if(!g)return;g.classList.remove('shy');act('cheer');say("Yay! Let's go! 🎉",4000);burst(submit,26)};
 const modeChanged=()=>{if(done)return;if(regMode()){character('foxy');act('wave');say('Make an account! 🌸')}else{character('pip');act('wave');say('Welcome back! 💖')}
  hearts&&(hearts.el.hidden=!regMode());if(hearts)hearts.update()};
 character('pip');
 setTimeout(()=>{if(!done&&!g.classList.contains('talk')){act('wave');say(regMode()?'Make an account! 🌸':'Welcome back! 💖',4000)}},900);
 if(user)user.addEventListener('focus',()=>{if(!done)say('Hi! Who are you? 🐾')});
 for(const i of[user,pass,conf])if(i)i.addEventListener('input',()=>{if(g&&!reduce)again(wrapImg,'typed')});
 /* hide the face when a password is typed, peek when it is shown */
 const shy=on=>{if(g&&!done)g.classList.toggle('shy',on)};
 let shown=false;
 for(const i of[pass,conf])if(i){i.addEventListener('focus',()=>{if(!shown){shy(true);say("I won't peek! 🙈")}});i.addEventListener('blur',()=>setTimeout(()=>{if(document.activeElement!==pass&&document.activeElement!==conf)shy(false)},60))}
 /* show / hide password eye */
 if(pass){const w=mk('span','pw');pass.parentNode.insertBefore(w,pass);w.appendChild(pass);
  const b=mk('button','pw-eye','🙈');b.type='button';b.setAttribute('aria-label','Show password');b.setAttribute('aria-pressed','false');w.appendChild(b);
  b.onclick=()=>{shown=!shown;for(const i of[pass,conf])if(i)i.type=shown?'text':'password';b.textContent=shown?'👀':'🙈';b.setAttribute('aria-pressed',String(shown));b.setAttribute('aria-label',shown?'Hide password':'Show password');
   if(shown){shy(false);say('Ooh, I can see it! 👀')}else if(document.activeElement===pass||document.activeElement===conf){shy(true);say("I won't peek! 🙈")}}}
 /* hearts: fill up to the 10 characters a new password needs */
 let hearts=null;
 if(pass&&pass.closest('label')){const el=mk('div','hearts','<span class="hearts-h">'+'<i>♥</i>'.repeat(10)+'</span><span class="hearts-t"></span>');el.hidden=!regMode();el.setAttribute('aria-live','polite');pass.closest('label').after(el);
  const hs=[...el.querySelectorAll('i')],t=el.querySelector('.hearts-t');hs.forEach((h,k)=>h.style.setProperty('--k',k));
  const update=()=>{const n=Math.min(10,(pass.value||'').length);hs.forEach((h,k)=>h.classList.toggle('on',k<n));el.classList.toggle('full',n>=10);t.textContent=n>=10?'Strong enough! 💖':n+' / 10 characters'};
  pass.addEventListener('input',update);hearts={el,update};update()}

 /* ---- floating hearts and stars, mouse sparkles, confetti ---- */
 const EMO=['💖','✨','⭐','🌸','🐾','🫧'];
 function burst(from,n){if(reduce||!from)return;const r=from.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2;
  for(let k=0;k<n;k++){const s=mk('span','confetti',pick(['💖','✨','⭐','🎉','🐾','🌸','💜']));const a=Math.random()*Math.PI*2,d=60+Math.random()*120;
   s.style.cssText='left:'+cx+'px;top:'+cy+'px;font-size:'+(12+Math.random()*14)+'px;--dx:'+Math.cos(a)*d+'px;--dy:'+(Math.sin(a)*d-40)+'px;--r:'+(Math.random()*360-180)+'deg';s.onanimationend=()=>s.remove();document.body.appendChild(s)}}
 if(!reduce){
  const box=mk('div','floaties');box.setAttribute('aria-hidden','true');
  for(let k=0;k<16;k++){const s=mk('span','',pick(EMO));s.style.cssText='left:'+(Math.random()*96+2)+'%;font-size:'+(14+Math.random()*16)+'px;animation-duration:'+(16+Math.random()*16)+'s;animation-delay:-'+(Math.random()*30)+'s;--sx:'+(Math.random()*80-40)+'px';box.appendChild(s)}
  document.body.appendChild(box);
 }
 /* ---- the four pals on the left side ---- */
 const intro=$('.intro');
 if(intro){const row2=mk('div','pals');row2.setAttribute('aria-hidden','true');['bamboo','chirpy','foxy','pip'].forEach((n,i)=>{const im=mk('img','pal');im.alt='';im.src=PALS[n].img;im.title=PALS[n].name;im.style.setProperty('--i',i);
   im.onclick=e=>{again(im,'hop');if(!reduce)burst(im,6)};row2.appendChild(im)});intro.appendChild(row2)}

 /* ---- pointer: tilt the card, leave sparkles (mouse only) ---- */
 if(!reduce&&fine){
  let x=0,y=0,raf=0,last=0,sparks=0;const root=document.documentElement;
  addEventListener('pointermove',e=>{x=e.clientX/innerWidth-.5;y=e.clientY/innerHeight-.5;
   if(!raf)raf=requestAnimationFrame(()=>{raf=0;root.style.setProperty('--mx',x.toFixed(3));root.style.setProperty('--my',y.toFixed(3))});
   const t=Date.now();if(t-last>70&&sparks<22){last=t;sparks++;const s=mk('span','lx-spark',pick(['✨','💖','⭐','🌸']));s.style.cssText='left:'+e.clientX+'px;top:'+e.clientY+'px;font-size:'+(10+Math.random()*9)+'px;--sx:'+(Math.random()*30-15)+'px';s.onanimationend=()=>{s.remove();sparks--};document.body.appendChild(s)}},{passive:true});
  const side=$('.form-side');if(side){side.addEventListener('focusin',()=>document.body.classList.add('typing'));side.addEventListener('focusout',()=>document.body.classList.remove('typing'))}
 }
 /* quiet little tips from the pal while nothing is happening */
 if(g)setInterval(()=>{if(done||g.classList.contains('talk')||g.classList.contains('shy')||document.hidden)return;say(pick(['Your models stay here 🔒','Press Tab to move 🐾','I love 3D printing! 🧸','Stay cozy ☕']),3200)},16000);
})();
