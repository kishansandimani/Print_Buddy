/* Print assistant. Rule-based: a small built-in knowledge base plus the real data of the open model, settings and printers.
   It is NOT a language model. If you connect your own LLM (see README, "AI assistant"), questions can go to it instead.
   PRassist.answer(question, ctx) is a pure function (works in node). The chat panel is built when a page loads it. */
(function(root){
'use strict';
var MATS={
 pla:{n:'PLA',noz:'205-215',bed:'55-60',fan:'100%',note:'Easiest material. Softens near 55-60 °C.'},
 'pla+':{n:'PLA+',noz:'210-225',bed:'55-60',fan:'100%',note:'Tougher than PLA, just as easy.'},
 silk:{n:'Silk PLA',noz:'215-230',bed:'55-60',fan:'100%',note:'Shiny; print a little slower and hotter than PLA.'},
 petg:{n:'PETG',noz:'235-245',bed:'75-80',fan:'30-50%',note:'Tough and water resistant, but strings: keep it dry and tune retraction.'},
 abs:{n:'ABS',noz:'245-255',bed:'95-105',fan:'0-20%',note:'Needs an enclosure and no draught, or it warps.'},
 asa:{n:'ASA',noz:'245-260',bed:'95-105',fan:'0-20%',note:'Like ABS but UV resistant; also needs an enclosure.'},
 tpu:{n:'TPU',noz:'220-230',bed:'40-60',fan:'50-100%',note:'Flexible: print slowly (15-25 mm/s), little or no retraction.'},
 nylon:{n:'Nylon',noz:'255-275',bed:'80-90',fan:'0-20%',note:'Must be dried first; absorbs moisture quickly.'}};
var FIX=[
 {k:/string|oozing|hair|cobweb|wisps/,t:'Stringing (thin threads between parts)',a:['Dry the filament (wet filament is the most common cause).','Lower the nozzle temperature by 5-10 °C.','Turn retraction on: about 0.5-1 mm for direct drive, 4-6 mm for Bowden (⚙️ Slicer settings).','Turn on Z-hop only if the nozzle drags over the print.']},
 {k:/warp|curl|lifting|lift off|corner/,t:'Warping (corners lift off the bed)',a:['Clean the bed with isopropyl alcohol and level it.','Raise the bed temperature (PLA 60, PETG 80, ABS 100 °C).','Use a brim (⚙️ Adhesion: Brim) for large flat parts.','For ABS/ASA use an enclosure and turn the cooling fan off.']},
 {k:/not stick|won.?t stick|adhesion|first layer|come off the bed|detach|doesn.?t stick/,t:'First layer will not stick',a:['Clean the bed; fingerprints stop adhesion.','Level again and lower the nozzle slightly (the first line should be slightly squished).','Slow the first layer. PrintReady prints it at half speed.','Use a brim and check the bed temperature.']},
 {k:/under.?extru|gaps|missing|thin walls|holes in layers|weak layers/,t:'Under-extrusion (gaps or thin lines)',a:['Check for a partial clog: heat up and push filament by hand.','Raise the nozzle temperature by 5-10 °C.','Check the spool is not tangled and the extruder gear is not grinding.','Confirm the filament diameter is 1.75 mm.']},
 {k:/layer shift|shifted|misalign|offset layers/,t:'Layer shifting',a:['Tighten the belts and the pulley grub screws.','Lower the speed and acceleration.','Make sure nothing blocks the head or bed and the cables are free.','Check the stepper driver is not overheating.']},
 {k:/blob|zit|bump|seam/,t:'Blobs and zits',a:['Reduce the nozzle temperature a little.','Turn retraction on and keep it consistent.','Dry the filament.']},
 {k:/elephant|bottom bulge|first layers? wider/,t:'Elephant foot (bottom flares out)',a:['Lower the bed temperature by 5 °C.','Raise the nozzle a hair on the first layer (Z offset).','Add a small chamfer to the bottom edge of the model.']},
 {k:/clog|jam|blocked nozzle|no filament comes/,t:'Clogged nozzle',a:['Heat to 20 °C above printing temperature and push filament through.','Do a cold pull: heat, then pull the filament out cold.','If it keeps happening, replace the nozzle and check for heat creep (fan on the heatsink).']},
 {k:/spaghetti|failed mid|detached mid|knocked off/,t:'Spaghetti / print failed in the middle',a:['Most often the part came off the bed: improve adhesion (brim, clean bed).','Watch the first layers closely; turn on the watchdog on the Dashboard to get a pause and a text.','Reduce supports that have too little contact and slow the print.']},
 {k:/rough|bumpy|ghost|ringing|ripple|wobble|vibration/,t:'Ringing, ghosting or wobble',a:['Lower the print speed and acceleration.','Tighten the frame, belts and bed wheels.','Make sure the printer sits on a firm surface.']},
 {k:/overhang|droop|sag|curl.*overhang|bridge/,t:'Drooping overhangs and bridges',a:['Turn the cooling fan to 100% for PLA.','Print slower on overhangs and lower the temperature a little.','Turn on supports (⚙️ Slicer settings) or re-orient the model: use Lay Flat or the Overhang Heatmap view.']},
 {k:/support.*(hard|stuck|remove)|hard to remove supports/,t:'Supports are hard to remove',a:['Print supports slightly hotter-cooler: lower the temperature a few degrees.','Turn the model so fewer overhangs need support.','Use pliers and a flush cutter; warm the part slightly with a hairdryer.']}];
function has(q,re){return re.test(q)}
function fmt(n,d){return (Math.round(n*Math.pow(10,d||0))/Math.pow(10,d||0)).toString()}
function list(a){return a.map(function(x){return '• '+x}).join('\n')}
function matKey(q){var m=/\b(pla\+|pla plus|silk pla|silk|pla|petg|abs|asa|tpu|nylon)\b/.exec(q);if(!m)return null;var k=m[1];if(k==='pla plus')return 'pla+';if(k==='silk pla')return 'silk';return k}
function modelFacts(m){return m.name+' is '+m.dim.map(function(v){return fmt(v,1)}).join(' × ')+' mm, about '+fmt(m.vol,1)+' cm³, with '+m.tris.toLocaleString()+' triangles.'}
var HELP='Ask me things like:\n• “Is my model OK to print?” (uses the defect scan)\n• “How big is it?” / “Will it fit on the bed?”\n• “How long will it take?” / “How much filament?”\n• “What settings should I use?” / “Do I need supports?”\n• “What temperature for PETG?”\n• “Why is my print stringy / warping / not sticking?”\n• “What are my printers doing?” / “Any alerts?”\nI am a rule-based helper (not a language model). I only know what is on your screen and my built-in tips.';
function answer(question,ctx){
 ctx=ctx||{};var q=' '+String(question||'').toLowerCase().replace(/[^a-z0-9+\-\s.%×x]/g,' ').replace(/\s+/g,' ').trim()+' ';
 var m=ctx.model,S=ctx.settings||{},E=ctx.est||{},P=ctx.printers;
 if(!q.trim())return{text:HELP,topic:'help'};
 if(has(q,/ (help|what can you|what do you know|how do you work) /)||has(q,/^ (hi|hello|hey)\b/))return{text:HELP,topic:'help'};
 // troubleshooting first: it is the most specific
 for(var i=0;i<FIX.length;i++)if(FIX[i].k.test(q))return{text:FIX[i].t+'\n'+list(FIX[i].a),topic:'fix'};
 // how to send
 if(has(q,/ (how (do|can|to) (i )?(send|print|start)|send (it|this|the model)|send to (the )?printer|start (a )?print|add to (the )?queue) /))return{text:'To print: open the Studio, load your model, then use “Send to printer” (pick a printer and press Start) or “Add to queue”. I can never start a print by myself; that always needs your click.',topic:'howto'};
 // printers and alerts
 if(has(q,/ (printers?|queue|printing now|status|alerts?|watchdog|how is the print|progress|time left|remaining) /)&&!has(q,/ (model|stl) /)){
  if(!P)return{text:'I cannot see your printers from this page. Open the Dashboard, or start the local server (python server.py in the backend folder).',topic:'printers'};
  if(!P.length)return{text:'No printers are added yet. On the Dashboard use “+ Virtual printer” to try one, or add a Klipper/OctoPrint printer.',topic:'printers'};
  var lines=P.map(function(p){var s=p.state||'unknown';return '• '+p.name+': '+s+(s==='printing'||s==='paused'?' at '+(p.progress||0)+'%'+(p.file?' ('+p.file+')':''):'')+(p.message?' - '+p.message:'')});
  var al=(ctx.alerts||[]);return{text:lines.join('\n')+(al.length?'\nRecent alerts:\n'+al.slice(-3).map(function(a){return '• '+a.printer+': '+a.msg}).join('\n'):'\nNo alerts from the watchdog.'),topic:'printers'}}
 // materials
 var mk=matKey(q);
 if(mk&&has(q,/ (temp|temperature|heat|hot|settings?|print|how|nozzle|bed|fan) /)){var d=MATS[mk];return{text:d.n+': nozzle '+d.noz+' °C, bed '+d.bed+' °C, fan '+d.fan+'. '+d.note+(S.nozzle?'\nYour current settings: nozzle '+S.nozzle+' °C, bed '+S.bed+' °C.':''),topic:'material'}}
 if(has(q,/ (which|what|best|choose|pick).*(material|filament) | material for /)){return{text:'• PLA: easiest, great for display models.\n• PLA+: tougher everyday parts.\n• PETG: strong, water and a little heat resistant.\n• ABS/ASA: heat and outdoor use, needs an enclosure.\n• TPU: flexible parts.\nTell me what the part is for (display, outdoor, flexible, heat) and I will narrow it down. The Material cost advisor in the Studio compares prices.',topic:'material'}}
 if(has(q,/ (outdoor|outside|sun|uv|car) /))return{text:'For outdoors or a hot car use ASA (best) or PETG. PLA softens near 55-60 °C.',topic:'material'};
 if(has(q,/ (flexible|rubber|bendy|phone case) /))return{text:MATS.tpu.n+': nozzle '+MATS.tpu.noz+' °C, bed '+MATS.tpu.bed+' °C. '+MATS.tpu.note,topic:'material'};
 // model questions
 var needModel=has(q,/ (my|this|the) (model|file|stl|part|print)| model | how (big|large|tall|wide)| fit | size | dimensions? | volume | triangles? | defects? | errors? | ok to print | printable | holes? | manifold | supports? | overhangs? | orient| infill | layer height | time | long | filament | grams? | cost | settings? /);
 if(needModel&&!m)return{text:'No model is open yet. Upload an STL/OBJ/3MF (or a photo with Photo → 3D) in the Studio and ask again, or ask me a general question like “why is my print stringy?”.',topic:'nomodel'};
 if(m){
  if(has(q,/ (defects?|errors?|ok to print|printable|safe to print|problems?|issues?|holes?|manifold|broken|healthy|good to print|check) /)){
   var d=ctx.defects||{};
   if(d.big)return{text:'This model is too large for the full defect scan, so I cannot say it is clean. Try a lower-triangle version.',topic:'defects'};
   if(d.issues&&d.issues.length)return{text:'The defect scan found:\n'+list(d.issues)+'\nPress Auto-Heal (Repair Mesh) to fix holes, flipped faces, duplicates and zero-area triangles. Self-intersections must be fixed in your CAD or mesh tool.',topic:'defects'};
   return{text:'The defect scan found no problems in '+m.name+'. '+(d.si&&d.si.checked?'It also checked for faces cutting through each other: none.':'')+' Still preview the G-code before printing.',topic:'defects'}}
  if(has(q,/ (fit|bed|plate|too (big|large)) /)){var bed=ctx.bed||[256,256,256],over=m.dim.map(function(v,i){return v>bed[i]});return{text:modelFacts(m)+'\nBed: '+bed.join(' × ')+' mm. '+(over.some(Boolean)?'It is too big in '+['X','Y','Z'].filter(function(a,i){return over[i]}).join(', ')+'. Scale it down (Fit Bed) or split it.':'It fits.'),topic:'fit'}}
  if(has(q,/ (how )?(big|large|tall|wide|size|dimensions?|volume|triangles?) /))return{text:modelFacts(m),topic:'size'};
  if(has(q,/ (time|long|hours?|duration|how soon) /)&&E.time)return{text:'Estimated print time for '+m.name+': '+E.time+' (a rough estimate from volume, layer height and speed). The G-code Toolpath view gives a more exact number.',topic:'time'};
  if(has(q,/ (filament|grams?|weight|how much material|meters?) /)&&E.fil)return{text:'Estimated filament: '+E.fil+', based on your infill ('+(S.infill!=null?S.infill+'%':'default')+').',topic:'filament'};
  if(has(q,/ cost | price | how much (does|will) /)&&E.fil){var g=parseFloat(E.fil)||0;return{text:'About '+g+' g of filament. At roughly ₹1,000-1,300 per kg that is ₹'+fmt(g*1.0,0)+'-'+fmt(g*1.3,0)+' for the filament alone. The Material cost advisor adds electricity and wear.',topic:'cost'}}
  if(has(q,/ supports? | overhangs? | orient|which way|lay flat|flat |upside/)){
   var oh=ctx.overhang;return{text:(oh!=null?fmt(oh,0)+'% of the faces are steep overhangs. ':'')+'Supports are '+(S.supports===false?'OFF':'ON')+' in your settings. '+(oh!=null&&oh>15?'That is a lot of overhang: try Lay Flat, or turn the part so the biggest overhang faces up, and keep supports on.':'Overhangs look modest. If the model has a flat side, Lay Flat usually prints best without supports.')+' The Overhang Heatmap view shows exactly where support is needed.',topic:'support'}}
  if(has(q,/ infill | strong | strength /))return{text:'Infill is '+(S.infill!=null?S.infill+'%':'15%')+'. Use 10-15% for display pieces, 20-30% for everyday parts, 40-60% (and 3-4 walls) for strong parts. Walls add more strength than infill, and grid infill is a bit stronger than lines (⚙️ Slicer settings).',topic:'infill'};
  if(has(q,/ (layer height|quality|detail|smooth) /))return{text:'Layer height: 0.12-0.16 mm for fine detail (slow), 0.2 mm standard, 0.28 mm for quick drafts. For '+m.name+' ('+fmt(Math.max.apply(null,m.dim),0)+' mm tall at most) I would use '+(Math.max.apply(null,m.dim)<50?'0.12-0.16 mm':'0.2 mm')+'.',topic:'layer'};
  if(has(q,/ (settings?|recommend|suggest|how should i print|best way) /)){
   var big=Math.max.apply(null,m.dim),ds=ctx.defects||{},bits=[];bits.push('Layer height '+(big<50?'0.12-0.16':'0.2')+' mm');bits.push('Infill '+(S.infill!=null?S.infill:15)+'% (20% if it will be handled, 40%+ if it carries load)');bits.push('Walls 2-3');bits.push('Supports '+(ctx.overhang>15?'ON (steep overhangs)':'only if the heatmap shows red'));bits.push('Brim for tall or thin parts, skirt otherwise');
   return{text:'For '+m.name+':\n'+list(bits)+(ds.issues&&ds.issues.length?'\nFix the '+ds.issues.length+' defect'+(ds.issues.length>1?'s':'')+' first (Auto-Heal).':''),topic:'settings'}}
  if(has(q,/ (what|tell me).*(model|this|file) | about (it|this|the model) | describe /))return{text:modelFacts(m),topic:'size'};
 }
 if(has(q,/ (photo|picture|image) /))return{text:'Use “🖼️ Photo → 3D model” in the Studio. It turns a picture into a relief (brightness = height) or a raised shape for badges and keychains. It is a height-map, not a full 3D scan of an object.',topic:'howto'};
 if(has(q,/ (bambu|multi.?colou?r|colour change|m600) /))return{text:'Colour changes: set layers like “20:ff5fa8, 45:3ccfa6” in ⚙️ Slicer settings. The printer pauses at each (M600) and you swap filament. Bambu Lab printers can be added on the Dashboard (experimental, LAN mode).',topic:'howto'};
 if(has(q,/ (thank|thanks) /))return{text:'You are welcome!',topic:'thanks'};
 return{text:'I am not sure about that one. '+HELP.split('\n').slice(0,1)[0]+'\n'+HELP.split('\n').slice(1,6).join('\n'),topic:'unknown'}}
var API={answer:answer,HELP:HELP,MATS:MATS,FIX:FIX};
if(typeof module!=='undefined'&&module.exports)module.exports=API;else root.PRassist=API;
if(typeof document==='undefined'||!document.body)return;

/* ---------- chat panel ---------- */
var $=function(s,r){return (r||document).querySelector(s)},esc=function(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})};
var tools=$('#fx-tools');if(!tools)return;
var btn=document.createElement('button');btn.textContent='🤖';btn.title='Ask the print assistant';btn.setAttribute('aria-label','Ask the print assistant');tools.appendChild(btn);
var P=document.createElement('div');P.id='fx-ask';P.hidden=true;
P.innerHTML='<div class="ah"><b>🤖 Print assistant</b><button type="button" class="ax" aria-label="Close">×</button></div><div class="al" role="log" aria-live="polite"></div><div class="ac"></div>'
 +'<form class="af"><input type="text" maxlength="400" placeholder="Ask about your model, settings or a print problem" aria-label="Ask the print assistant"><button type="submit">Ask</button></form><small class="an"></small>';
document.body.appendChild(P);
var log=$('.al',P),inp=$('input',P),note=$('.an',P),llm=null,busy=false;
var CH=['Is my model OK to print?','What settings should I use?','How long will it take?','What are my printers doing?','Why is my print stringy?'];
$('.ac',P).innerHTML=CH.map(function(c){return '<button type="button">'+esc(c)+'</button>'}).join('');
function add(who,t,tag){var d=document.createElement('div');d.className='am '+who;d.innerHTML=esc(t).replace(/\n/g,'<br>')+(tag?'<small>'+esc(tag)+'</small>':'');log.appendChild(d);log.scrollTop=log.scrollHeight;return d}
async function context(){var c={};try{if(window.PRctx)Object.assign(c,window.PRctx.context())}catch(e){}
 try{var r=await fetch('/api/printers');if(r.ok){var L=await r.json();c.printers=await Promise.all(L.map(async function(p){try{var s=await fetch('/api/printers/'+p.id+'/status').then(function(x){return x.json()});return{name:p.name,state:s.state,progress:s.progress,file:s.file,message:s.message}}catch(e){return{name:p.name,state:'unknown'}}}));
  try{var w=await fetch('/api/watchdog').then(function(x){return x.json()});c.alerts=w.alerts||[]}catch(e){}}}catch(e){}
 return c}
async function ask(text){if(busy||!text.trim())return;busy=true;add('me',text);var thinking=add('bot','…');
 try{var ctx=await context(),res=null;
  if(llm&&llm.llm){try{var r=await fetch('/api/assistant',{method:'POST',body:JSON.stringify({question:text,context:{model:ctx.model&&{name:ctx.model.name,dim:ctx.model.dim,vol:ctx.model.vol,tris:ctx.model.tris},settings:ctx.settings,est:ctx.est,defects:ctx.defects&&{issues:ctx.defects.issues},printers:ctx.printers,alerts:(ctx.alerts||[]).slice(-3)}})}),j=await r.json();
    if(j.mode==='llm'&&j.answer)res={text:j.answer,tag:'from your connected language model ('+(j.model||'LLM')+')'};else if(j.error)res={text:PRassist.answer(text,ctx).text,tag:'LLM not reachable ('+j.error+'): built-in rules answered'}}catch(e){}}
  if(!res){var a=answer(text,ctx);res={text:a.text,tag:'built-in rules, not a language model'}}
  thinking.remove();add('bot',res.text,res.tag);if(window.PRvoice&&window.PRvoice.say&&P.dataset.speak==='1')window.PRvoice.say(res.text.split('\n')[0],{force:true})}
 catch(e){thinking.remove();add('bot','Sorry, something went wrong: '+(e&&e.message||e))}busy=false}
$('.af',P).onsubmit=function(e){e.preventDefault();var t=inp.value;inp.value='';ask(t)};
$('.ac',P).onclick=function(e){var b=e.target.closest('button');if(b)ask(b.textContent)};
$('.ax',P).onclick=function(){P.hidden=true};
btn.onclick=async function(){P.hidden=!P.hidden;if(!P.hidden){var vp=document.getElementById('fx-voice');if(vp)vp.hidden=true}if(!P.hidden){if(!log.children.length){add('bot','Hi! Ask me about your model, the best settings, or a print problem. '+'I am a rule-based helper that reads what is on your screen.')}
  if(llm===null){try{llm=await fetch('/api/assistant').then(function(r){return r.ok?r.json():{llm:false}})}catch(e){llm={llm:false}}note.textContent=llm.llm?'A language model is connected ('+esc(llm.model||'')+'). Your question and a short summary of your model and printers are sent to it.':'No language model is connected: answers come from built-in rules and your real data.'}inp.focus()}};
addEventListener('keydown',function(e){if(e.key==='Escape'&&!P.hidden)P.hidden=true});
root.PRask={ask:ask,open:function(){if(P.hidden)btn.click()}};
})(typeof window!=='undefined'?window:globalThis);
