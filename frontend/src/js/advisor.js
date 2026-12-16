/* Print Advisor + material cost comparison.
   Rule-based (no language model). Pure functions in PRAdvisor.advise / PRAdvisor.compare, plus a dialog (PRAdvisor.open).
   All numbers are estimates built from the Studio's own volume and settings estimate, not from a G-code simulation. */
(function(root){
'use strict';
// price = typical rupees per kg (same defaults as the Showcase cost estimator); dens = g/cm3 (typical datasheet values);
// speed = slicer preset speed (mm/s) from the Studio material presets.
var MATERIALS={
 'PLA':      {price:1000,dens:1.24,speed:40,strength:3,heat:1,ease:5,flex:1,note:'Easiest to print. Good for display models and prototypes. Softens near 55-60 °C (a hot car will warp it).'},
 'PLA+':     {price:1200,dens:1.24,speed:40,strength:4,heat:1,ease:5,flex:1,note:'Tougher than PLA and just as easy. A good everyday choice for parts that get handled.'},
 'Silk PLA': {price:1400,dens:1.24,speed:30,strength:2,heat:1,ease:4,flex:1,note:'Shiny, good-looking finish for decorative prints. A little brittle and printed slower.'},
 'PETG':     {price:1300,dens:1.27,speed:35,strength:4,heat:2,ease:3,flex:2,note:'Tough and handles some heat and water. Strings more than PLA, so dry filament and retraction matter.'},
 'ABS':      {price:1200,dens:1.04,speed:40,strength:4,heat:4,ease:1,flex:2,note:'Handles heat (about 90 °C). Needs an enclosure, no draught, and warps on large flat parts.'},
 'TPU':      {price:2200,dens:1.21,speed:20,strength:3,heat:2,ease:2,flex:5,note:'Rubber-like and flexible. Prints slowly, ideally on a direct-drive extruder.'}
};
var DEF_COST={kwh:8,watt:120,wear:5,waste:8,markup:0};   // same defaults as the Showcase estimator

function num(v,d){v=parseFloat(v);return isFinite(v)?v:d}
function fmtInr(n){return '₹'+(n>=100?Math.round(n).toLocaleString('en-IN'):n.toFixed(2))}
function fmtTime(h){var m=Math.round(h*60);return Math.floor(m/60)+'h '+String(m%60).padStart(2,'0')+'m'}

// Studio estimate for a given infill (same formula the Studio uses): returns {grams, hours} for PLA at the Studio speed.
function estimate(volCm3,infill,layer){
 var fv=volCm3*(.18+.8*infill/100);
 return {grams:fv*1.24, hours:fv*1000/(11*layer/.2)/3600+.15};
}

function priceOf(hours,grams,matPrice,cost){
 var c=Object.assign({},DEF_COST,cost||{});
 var m=grams/1000*matPrice,e=hours*c.watt/1000*c.kwh,w=hours*c.wear,base=m+e+w,wst=base*c.waste/100,mk=(base+wst)*c.markup/100;
 return {filament:m,electricity:e,wear:w,waste:wst,markup:mk,total:base+wst+mk};
}

/* compare(input, prices, cost) -> rows, one per material, cheapest first.
   input: {vol (cm3, after scale), infill (%), layer (mm), speed (mm/s, the current slicer speed)}
   Grams scale with density. Hours scale with the preset speed relative to the current speed (a rough rule). */
function compare(input,prices,cost){
 var layer=num(input.layer,.2)||.2,est=estimate(num(input.vol,0),num(input.infill,15),layer),cur=num(input.speed,40)||40,rows=[];
 Object.keys(MATERIALS).forEach(function(k){
  var m=MATERIALS[k],p=num(prices&&prices[k],m.price),g=est.grams*m.dens/1.24,h=est.hours*cur/m.speed,c=priceOf(h,g,p,cost);
  rows.push({name:k,price:p,grams:g,hours:h,cost:c,total:c.total,strength:m.strength,heat:m.heat,ease:m.ease,flex:m.flex,note:m.note});
 });
 rows.sort(function(a,b){return a.total-b.total});
 return rows;
}

/* advise(input) -> [{level:'bad'|'warn'|'tip'|'ok', title, text}], most important first.
   input: {dim:[x,y,z] mm after scale, vol cm3, infill, walls, layer, speed, fan, nozzle, bed, material, supports (bool),
           overhangPct, baseContactPct (0-100, null if unknown), defects (array of strings), bedSize:[x,y,z], tris,
           estHours, estGrams, matPrice (Rs/kg), cost}  */
function advise(i){
 var out=[],dim=i.dim||[0,0,0],bed=i.bedSize||[220,220,250],mat=i.material||'Custom',cost=i.cost,
     fp=Math.min(dim[0],dim[1])||1,tall=dim[2]/fp;
 function add(level,title,text){out.push({level:level,title:title,text:text})}

 if(i.defects&&i.defects.length)add('bad','Repair the model first','Problems found: '+i.defects.slice(0,3).join('; ')+'. Use Auto-Heal before slicing, or the print may fail.');
 if(dim[0]>bed[0]||dim[1]>bed[1]||dim[2]>bed[2])add('bad','Does not fit the bed','Size '+dim.map(function(v){return v.toFixed(0)}).join(' × ')+' mm is bigger than a '+bed.join(' × ')+' mm bed. Use Fit to bed, scale it down, or cut it into parts.');
 else if(dim[0]>bed[0]*.95||dim[1]>bed[1]*.95)add('warn','Very close to the bed edge','Skirt, brim and bed-edge heat differences can make this fail. Scale to about 90% if the print is not critical.');

 if(i.baseContactPct!=null&&i.baseContactPct<2&&dim[2]>10)add('warn','Tiny contact with the bed','Only about '+i.baseContactPct.toFixed(1)+'% of the footprint touches the bed. Use Lay Flat, or add a brim, or the print may come loose.');
 if(tall>4)add('warn','Tall and thin','The model is '+tall.toFixed(1)+'× taller than it is wide, so it can wobble near the top. Print slower, use a brim, or lay it down and rely on supports.');

 var oh=num(i.overhangPct,0);
 if(oh>10&&!i.supports)add('warn','Overhangs without supports','About '+oh.toFixed(0)+'% of the surface overhangs more than 45° and supports are off. Turn supports on or rotate the model.');
 else if(oh>10&&i.supports)add('tip','Supports are on, and probably needed','About '+oh.toFixed(0)+'% of the surface overhangs. Supports add filament and cleanup time; try rotating the model to reduce them.');
 else if(oh<=3&&i.supports)add('tip','Supports may be unnecessary','Overhangs are only '+oh.toFixed(1)+'%. Turning supports off saves filament and cleanup.');

 // material vs settings
 if(mat==='ABS'||mat==='ASA'){
  add('warn','ABS needs an enclosure','Print in a draught-free enclosure or box, keep fan near 0% ('+i.fan+'% now) and use a brim on large flat parts to limit warping.');
 }
 if(mat==='PETG'&&num(i.fan,0)>70)add('tip','PETG fan is high','Above about 70% fan, PETG layers bond poorly. 30-50% is usual.');
 if(mat==='TPU'&&num(i.speed,0)>25)add('warn','TPU is printed too fast','Flexible filament buckles in the extruder at speed. Keep it at 20-25 mm/s and retraction low.');
 if(/PLA/.test(mat)&&num(i.bed,0)>70)add('tip','Bed is hotter than PLA needs','PLA sticks at 55-65 °C. A hotter bed wastes power and can soften the first layers.');

 // time / cost savers, using the Studio's own estimate formula
 var layer=num(i.layer,.2)||.2,infill=num(i.infill,15);
 if(infill>40){
  var a=estimate(num(i.vol,0),infill,layer),b=estimate(num(i.vol,0),20,layer),save=a.grams-b.grams;
  if(save>1&&i.matPrice!=null)add('tip','Infill is high','At '+infill+'% infill. 20% is strong enough for most parts and would save about '+save.toFixed(0)+' g of filament (about '+fmtInr(save/1000*i.matPrice)+') and '+fmtTime(Math.max(0,a.hours-b.hours))+'.');
  else if(save>1)add('tip','Infill is high','At '+infill+'% infill. 20% is strong enough for most parts and would save about '+save.toFixed(0)+' g of filament.');
 } else if(infill<10)add('tip','Very low infill','Below 10% the inside is mostly air. Fine for display models, but not for parts that carry load.');
 if(num(i.estHours,0)>10)add('tip','Long print ('+fmtTime(i.estHours)+')','A 0.28 mm layer height or less infill can cut this a lot. Check the power and filament before leaving it overnight.');
 if(layer<=.12&&num(i.estHours,0)>4)add('tip','Very fine layers','0.12 mm roughly doubles the time compared with 0.2 mm. Use it only where the surface detail matters.');
 if(num(i.walls,2)<2&&infill>0)add('tip','Single wall','One wall is weak and shows infill through the surface. Two walls are a safer minimum.');
 if(num(i.tris,0)>0&&i.tris<200)add('tip','Very low-poly model','Curved surfaces will look faceted when printed.');

 var order={bad:0,warn:1,tip:2,ok:3};
 out.sort(function(a,b){return order[a.level]-order[b.level]});
 if(!out.length||out.every(function(t){return t.level==='tip'}))out.unshift({level:'ok',title:'No problems found',text:'Nothing in these rules flags this model. Preview the toolpath before printing anyway.'});
 return out;
}

/* ---------------- dialog (browser only) ---------------- */
var PRICE_KEY='pr_matprices',COST_KEY='pr_cost';
function readJSON(k){try{return JSON.parse(localStorage.getItem(k)||'null')||{}}catch(e){return {}}}
function esc(t){return String(t).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function dots(n){return '●'.repeat(n)+'<span style="opacity:.25">'+'●'.repeat(5-n)+'</span>'}

function open(input){
 if(typeof document==='undefined')return;
 var old=document.getElementById('adv-modal');if(old)old.remove();
 var prices=readJSON(PRICE_KEY),cost=readJSON(COST_KEY),o=document.createElement('div');o.className='pf-modal';o.id='adv-modal';
 function render(){
  var rows=compare(input,prices,cost),cur=rows.filter(function(r){return r.name===input.material})[0],
      cheapest=rows[0],tips=advise(Object.assign({},input,{matPrice:cur?cur.price:rows.filter(function(r){return r.name==='PLA'})[0].price,cost:cost})),
      colour={bad:'#c0334d',warn:'#c27a00',tip:'#5a00c6',ok:'#0a8f5a'},icon={bad:'⛔',warn:'⚠️',tip:'💡',ok:'✅'};
  o.innerHTML='<div class="pf-form adv-form" style="width:min(720px,100%);max-height:90vh;overflow:auto" role="dialog" aria-label="Print Advisor">'
   +'<h3>Print Advisor 💡</h3><small style="color:#7a6a99">Rule-based tips for '+esc(input.name||'this model')+' ('+input.dim.map(function(v){return v.toFixed(0)}).join(' × ')+' mm, '+input.vol.toFixed(1)+' cm³). Not an AI model, and the numbers are estimates.</small>'
   +'<div>'+tips.map(function(t){return '<div style="border-left:4px solid '+colour[t.level]+';padding:6px 10px;margin:6px 0;background:#faf7ff;border-radius:0 10px 10px 0"><b>'+icon[t.level]+' '+esc(t.title)+'</b><div style="font-size:13px">'+esc(t.text)+'</div></div>'}).join('')+'</div>'
   +'<h3 style="margin-top:6px">Material cost comparison</h3>'
   +'<small style="color:#7a6a99">Same model, same infill ('+input.infill+'%) and layer height, one row per material. Cheapest first. Filament price is per kg and editable; electricity, wear, waste and markup come from your Showcase cost settings.</small>'
   +'<div style="overflow:auto"><table style="width:100%;border-collapse:collapse;font-size:13px;min-width:600px"><tr style="text-align:left;color:#7a6a99"><th>Material</th><th>₹/kg</th><th>Weight</th><th>Time</th><th>Cost</th><th>Strength</th><th>Heat</th><th>Ease</th></tr>'
   +rows.map(function(r){var me=r.name===input.material;
     return '<tr style="border-top:1px solid #eee;'+(me?'background:#f3eefc':'')+'" title="'+esc(r.note)+'"><td><b>'+esc(r.name)+'</b>'+(me?' <small>(current)</small>':'')+(r===cheapest?' <small style="color:#0a8f5a">cheapest</small>':'')+'</td>'
      +'<td><input type="number" min="0" step="50" value="'+Math.round(r.price)+'" data-m="'+esc(r.name)+'" aria-label="Price per kg for '+esc(r.name)+'" style="width:72px;padding:3px 6px;border:1px solid #e3d6ff;border-radius:8px"></td>'
      +'<td>'+r.grams.toFixed(0)+' g</td><td>'+fmtTime(r.hours)+'</td><td><b>'+fmtInr(r.total)+'</b></td>'
      +'<td style="color:#7c3aed" title="'+r.strength+'/5">'+dots(r.strength)+'</td><td style="color:#7c3aed" title="'+r.heat+'/5">'+dots(r.heat)+'</td><td style="color:#7c3aed" title="'+r.ease+'/5">'+dots(r.ease)+'</td></tr>'}).join('')
   +'</table></div>'
   +'<p class="pf-note">Weight uses each material\'s density. Time assumes each material\'s usual preset speed, so slow materials like TPU take longer. Ratings are general rules of thumb, not lab data. Hover a row for a note about the material. Prices are typical Indian rupee prices you can change here.</p>'
   +'<div class="pf-btns" style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="adv-reset" style="padding:8px 14px;border-radius:12px;border:0;background:#f3eefc;color:#5a00c6">Reset prices</button><button type="button" class="adv-close c" style="padding:8px 14px;border-radius:12px;border:0;background:#7c3aed;color:#fff">Close</button></div></div>';
  [].forEach.call(o.querySelectorAll('input[data-m]'),function(inp){
   inp.onchange=function(){var v=parseFloat(inp.value);if(isFinite(v)&&v>=0){prices[inp.dataset.m]=v;try{localStorage.setItem(PRICE_KEY,JSON.stringify(prices))}catch(e){}}render()};
  });
  o.querySelector('.adv-close').onclick=function(){o.remove()};
  o.querySelector('.adv-reset').onclick=function(){prices={};try{localStorage.removeItem(PRICE_KEY)}catch(e){}render()};
 }
 o.addEventListener('mousedown',function(e){if(e.target===o)o.remove()});
 document.addEventListener('keydown',function k(e){if(!o.isConnected){document.removeEventListener('keydown',k);return}if(e.key==='Escape'){o.remove();document.removeEventListener('keydown',k)}});
 render();document.body.appendChild(o);
}

var API={MATERIALS:MATERIALS,advise:advise,compare:compare,estimate:estimate,priceOf:priceOf,open:open};
if(typeof module!=='undefined'&&module.exports)module.exports=API;else root.PRAdvisor=API;
})(typeof window!=='undefined'?window:this);
