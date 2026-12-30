// Your rider: what the rider wears, as data, and the code that puts it on. LOOK is the choice (ids, never colours), lookApply()
// shows it on the model: one top, at most one thing on the head, the skin tone, and the colour of each garment. The model
// (assets/rider.js, tools/build_rider.py) carries every garment as its own part; the game shows the ones that are chosen.
// The default LOOK is the rider the game has always had.
'use strict';

const RL_KEY='tyc-rider';
const RL_DEFAULT={body:'a',skin:'medium',top:'vest',topc:'red',shorts:'navy',head:'helmet',headc:'white',frame:'pink',lens:'orange',board:'crew'};
// each row: its key, its label on the Rider screen, and the choices (id, name, colour, a second colour where a garment has two)
const RL_TOPC=[{id:'red',n:'Red',c:'#c81d25'},{id:'navy',n:'Navy',c:'#1f1b48'},{id:'yellow',n:'Yellow',c:'#ffed00'},
  {id:'pink',n:'Hot pink',c:'#e6007e'},{id:'teal',n:'Teal',c:'#00a5a0'},{id:'white',n:'White',c:'#f2f2ee'}];
const RL_OPTS={
  body:[{id:'a',n:'Classic'},{id:'b',n:'Lighter'}],
  skin:[{id:'fair',n:'Fair',c:'#f2d3b8'},{id:'light',n:'Light',c:'#e3b48f'},{id:'medium',n:'Medium',c:'#c99272'},
    {id:'tan',n:'Tan',c:'#a8704a'},{id:'brown',n:'Brown',c:'#7b4a2e'},{id:'deep',n:'Deep',c:'#4d2c1c'}],
  top:[{id:'vest',n:'Vest'},{id:'tee',n:'Tee'},{id:'wetsuit',n:'Wetsuit'},{id:'hoodie',n:'Hoodie'}],
  topc:RL_TOPC,
  shorts:[{id:'navy',n:'Navy',c:'#16304f',c2:'#00b298'},{id:'black',n:'Black',c:'#16171a',c2:'#e6007e'},{id:'pink',n:'Hot pink',c:'#e6007e',c2:'#1f1b48'},
    {id:'yellow',n:'Yellow',c:'#ffed00',c2:'#1f1b48'},{id:'teal',n:'Teal',c:'#00a5a0',c2:'#ffffff'},{id:'red',n:'Red',c:'#c81d25',c2:'#ffed00'}],
  head:[{id:'helmet',n:'Helmet'},{id:'cap',n:'Cap'},{id:'hat',n:'Bucket hat'},{id:'short',n:'Short hair'},{id:'long',n:'Long hair'}],
  // Preserve the saved frame IDs. Selecting a pair fits its matching mirror first.
  frame:[
    {id:'pink',n:'Arnold Schwarzenipper · Pink',c:'#e6007e',shape:'',mirror:'orange'},
    {id:'black',n:'Arnold Schwarzenipper · Black',c:'#141518',shape:'',mirror:'gold'},
    {id:'navy',n:'Arnold Schwarzenipper · Blue',c:'#1948cc',shape:'',mirror:'blue'},
    {id:'yellow',n:'Afternoon Side Quest · Yellow',c:'#ffed00',shape:'Quest',mirror:'orange'},
    {id:'white',n:'Dr Shakamoto · White',c:'#f4f4f2',shape:'Sport',mirror:'fire'},
    {id:'teal',n:'Prawnography · Teal',c:'#35d6dd',shape:'Round',mirror:'pink'}],
  lens:[{id:'orange',n:'Orange',c:'#ff7a1a',c2:'#ee195b'},{id:'silver',n:'Silver',c:'#eaf5ff',c2:'#647296'},
    {id:'blue',n:'Blue',c:'#2a7fff',c2:'#88e8ff'},{id:'green',n:'Green',c:'#27c46b',c2:'#18cae9'},
    {id:'pink',n:'Pink',c:'#ff5fb0',c2:'#ffb637'},{id:'grey',n:'Grey',c:'#2b2e36',c2:'#73869b'},
    {id:'gold',n:'Gold',c:'#ffb61f',c2:'#fc671e'},{id:'fire',n:'Fire red',c:'#fd223f',c2:'#ff9921'},{id:'none',n:'No shades'}],
  board:[{id:'crew',n:'Crew'},{id:'navy',n:'Navy'},{id:'yellow',n:'Yellow'},{id:'pink',n:'Pink'},{id:'wave',n:'Waves'}]
};
// the colours of the thing worn on the head: the helmet, cap and hat share a set; hair has its own
const RL_HEADC={
  hard:[{id:'white',n:'White',c:'#f6f6f4'},{id:'black',n:'Black',c:'#1a1b1f'},{id:'navy',n:'Navy',c:'#1f1b48'},
    {id:'yellow',n:'Yellow',c:'#ffed00'},{id:'pink',n:'Hot pink',c:'#e6007e'},{id:'teal',n:'Teal',c:'#00a5a0'}],
  hair:[{id:'black',n:'Black',c:'#1a1412'},{id:'brown',n:'Brown',c:'#4a2f1c'},{id:'blonde',n:'Blonde',c:'#c9a25f'},
    {id:'ginger',n:'Ginger',c:'#a8481c'},{id:'pink',n:'Hot pink',c:'#e6007e'}]
};
const lookHairy=h=>h==='short'||h==='long';
const lookHeadColours=h=>lookHairy(h)?RL_HEADC.hair:RL_HEADC.hard;
// the options of a row for a look: the head colours depend on the head
const lookOpts=(key,L=LOOK)=>key==='headc'?lookHeadColours(L.head):RL_OPTS[key];
const RL_KEYS=['body','skin','top','topc','shorts','head','headc','frame','lens','board'];
const RL_FIXED={vest:'#1b1d22',wetsuit:'#1a1b1f'}; // a top's second colour: the dark panels of a vest and a wetsuit

let LOOK=Object.assign({},RL_DEFAULT);
const lookFind=(key,id,L=LOOK)=>{ const o=lookOpts(key,L); for(let i=0;i<o.length;i++)if(o[i].id===id)return o[i]; return null; };

// ---------- saving: ids only, anything unknown falls back to the default ----------
function lookClean(src){
  const o=Object.assign({},RL_DEFAULT); if(!src||typeof src!=='object')return o;
  for(const k of RL_KEYS){ if(k==='headc')continue; const v=src[k]; if(typeof v==='string'&&lookFind(k,v,o))o[k]=v; }
  const h=lookHeadColours(o.head), v=src.headc; o.headc=(typeof v==='string'&&h.some(x=>x.id===v))?v:(o.head===RL_DEFAULT.head?RL_DEFAULT.headc:h[0].id);
  return o;
}
function lookSave(L=LOOK){ try{ localStorage.setItem(RL_KEY,JSON.stringify(lookClean(L))); return true; }catch(e){ return false; } }
function lookLoad(){ let s=null; try{ s=JSON.parse(localStorage.getItem(RL_KEY)); }catch(e){} return lookClean(s); }
LOOK=lookLoad();

// ---------- colour: a garment's vertex colours are a shade, and alpha is the share of its second colour ----------
// (see TINTED in tools/build_rider.py); the two colours are uniforms the material shares with its shader
const RL_SHAPES=[...new Set(RL_OPTS.frame.map(o=>o.shape))];
const RL_TINTED=new Set(['shorts','vest','helmet','tee','wetsuit','hoodie','cap','hat','hair','hairlong','hairtail']);
for(const shape of RL_SHAPES){ RL_TINTED.add('frame'+shape); RL_TINTED.add('lens'+shape); }
// Project the sponsor print in the rest pose so it bends with the shirt. One texture shared
// across all tops and both bodies, using the same local image as the board and boat.
let kitPrint;
function kitWordmark(){
  if(!kitPrint){
    kitPrint=new THREE.Texture(LOBSTER_IMG);
    kitPrint.colorSpace=THREE.SRGBColorSpace;
    kitPrint.anisotropy=4;
    if(lobsterOk())kitPrint.needsUpdate=true;
    else LOBSTER_IMG.addEventListener('load',()=>{kitPrint.needsUpdate=true;},{once:true});
  }
  return kitPrint;
}
const KIT_PRINT_GLSL=`
  // Centred across the back, small on the left chest. The lobsters face out on both sides.
  float rear=1.0-step(0.0,vKit.z);
  float width=mix(0.083,0.17,rear);
  vec2 inkUV=vec2(mix(vKit.x-0.072,-vKit.x,rear), (vKit.y+0.112+uPrintDrop*rear)*5.28)/width+0.5;
  vec4 ink=texture2D(uKitPrint,inkUV);
  vec2 inside=step(vec2(0.0),inkUV)*step(inkUV,vec2(1.0));
  diffuseColor.rgb=mix(diffuseColor.rgb, diffuse*ink.rgb, ink.a*inside.x*inside.y);
`;
// printDrop: how far below the usual place the print on the back sits, in metres (a hoodie's clears its hood)
function lookTintMat(m,neckY,{print:printed=true,printDrop=0}={}){
  const A={value:new THREE.Color(1,1,1)}, B={value:new THREE.Color(1,1,1)}; m.userData.tA=A; m.userData.tB=B; m.userData.printDrop=printDrop;
  const print=printed&&['vest','tee','wetsuit','hoodie'].includes(m.name);
  const frame=m.name.startsWith('frame'), lens=m.name.startsWith('lens');
  const panel=m.name==='shorts'||m.name==='vest';
  m.onBeforeCompile=sh=>{
    sh.uniforms.uTintA=A; sh.uniforms.uTintB=B;
    if(print){
      sh.uniforms.uKitPrint={value:kitWordmark()};
      sh.uniforms.uNeckY={value:neckY}; sh.uniforms.uPrintDrop={value:printDrop};
      sh.vertexShader='varying vec3 vKit;\nuniform float uNeckY;\n'+sh.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\nvKit=position-vec3(0.0,uNeckY,0.0);');
      sh.fragmentShader='varying vec3 vKit;\nuniform sampler2D uKitPrint;\nuniform float uPrintDrop;\n'+sh.fragmentShader;
    }
    if(frame){
      sh.uniforms.uKitPrint={value:kitWordmark()};
      sh.vertexShader='varying vec2 vTemple;\n'+sh.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\nvTemple=uv;');
      sh.fragmentShader='varying vec2 vTemple;\nuniform sampler2D uKitPrint;\n'+sh.fragmentShader;
    }
    if(lens){
      // Keep the sky environment reflection. A thin interference coating shifts
      // towards the secondary tint at grazing angles and catches the horizon.
      sh.fragmentShader=sh.fragmentShader.replace('#include <opaque_fragment>',`
        vec3 eyeRay=normalize(vViewPosition);
        float angle=1.0-abs(dot(normal,eyeRay));
        vec3 ray=reflect(-eyeRay,normal);
        float band=1.0-smoothstep(0.0,0.11,abs(ray.y-0.15));
        outgoingLight+=diffuseColor.rgb*0.22+uTintB*angle*0.48+vec3(0.12,0.15,0.18)*band;
        #include <opaque_fragment>`);
    }
    // The baked mask is soft on coarse parts like the thighs. Sharpen the panel edges
    // and add a thin welt on the seam, filtering it down to a pixel in distant views.
    const edge=panel?`
      float aa=clamp(fwidth(blend)*0.7,0.015,0.45);
      float welt=1.0-smoothstep(0.0,0.045+aa,abs(blend-0.43));
      blend=smoothstep(0.5-aa,0.5+aa,blend);
      diffuseColor.rgb*=1.0-0.54*welt;`:'';
    sh.fragmentShader='uniform vec3 uTintA;\nuniform vec3 uTintB;\n'+sh.fragmentShader.replace('#include <color_fragment>',`
      #if defined( USE_COLOR_ALPHA )
        float blend=vColor.a;
        ${edge}
        diffuseColor.rgb*=vColor.rgb*mix(uTintA,uTintB,blend);
      #elif defined( USE_COLOR )
        diffuseColor.rgb*=vColor.rgb*uTintA;
      #endif
      ${print?KIT_PRINT_GLSL:''}
      ${frame?`
        vec4 logo=texture2D(uKitPrint,vTemple);
        vec2 ok=step(vec2(0.0),vTemple)*step(vTemple,vec2(1.0));
        vec3 ink=mix(vec3(1.0,0.76,0.28),vec3(0.09,0.045,0.16),step(0.47,uTintA.g));
        diffuseColor.rgb=mix(diffuseColor.rgb,ink,logo.a*logo.r*(1.0-logo.b)*ok.x*ok.y);`:''}`);
  };
  m.customProgramCacheKey=()=>'rider-tint-'+Number(print)+Number(panel)+Number(frame)+Number(lens);
}
const _lkA=new THREE.Color(), _lkB=new THREE.Color(), _lkS=new THREE.Color(), _lkD=new THREE.Color();
let LOOKP=null; // part name -> mesh, for the model on the rider
function lookAttach(model){ LOOKP={}; model.traverse(o=>{ if(o.isMesh&&o.material)LOOKP[o.material.name]=o; }); lookApply(); }
function lookTint(name,a,b){
  const me=LOOKP&&LOOKP[name]; if(!me)return; const u=me.material.userData; if(!u.tA)return;
  u.tA.value.set(a); u.tB.value.set(b||a);
}
function lookShow(name,on){ const me=LOOKP&&LOOKP[name]; if(me)me.visible=!!on; }

// Crew and player use the same frames, rubber trims and mirror coating.
function fitShades(parts,frameId,lensId){
  const f=lookFind('frame',frameId)||RL_OPTS.frame[0], l=lookFind('lens',lensId||f.mirror)||RL_OPTS.lens[0];
  for(const suffix of RL_SHAPES){
    const frame=parts['frame'+suffix], lens=parts['lens'+suffix];
    frame.visible=suffix===f.shape&&l.id!=='none';
    lens.visible=frame.visible;
    if(!frame.visible)continue;
    const rim=frame.material.userData, mirror=lens.material.userData;
    rim.tA.value.set(f.c); rim.tB.value.set('#191924');
    mirror.tA.value.set(l.c); mirror.tB.value.set(l.id==='orange'&&f.id==='yellow'?'#ffeb68':l.c2);
  }
}

// show the look on the rider: which parts, their colours, the skin
function lookApply(L=LOOK){
  if(!LOOKP)return false;
  const top=L.top, head=L.head;
  for(const t of ['vest','tee','wetsuit','hoodie'])lookShow(t,t===top);
  lookShow('helmet',head==='helmet'); lookShow('strap',head==='helmet');
  lookShow('cap',head==='cap'); lookShow('hat',head==='hat'); lookShow('hair',head==='short');
  lookShow('hairlong',head==='long'); lookShow('hairtail',head==='long'&&top!=='hoodie');
  lookShow('skin',true); lookShow('eyes',true); lookShow('shorts',true); lookShow('boots',true);
  const tc=lookFind('topc',L.topc,L)||RL_TOPC[0]; lookTint(top,tc.c,RL_FIXED[top]||tc.c);
  const sh=lookFind('shorts',L.shorts,L)||RL_OPTS.shorts[0]; lookTint('shorts',sh.c,sh.c2);
  const hc=lookFind('headc',L.headc,L)||lookHeadColours(head)[0];
  lookTint('helmet',hc.c); lookTint('cap',hc.c); lookTint('hat',hc.c); lookTint('hair',hc.c); lookTint('hairlong',hc.c); lookTint('hairtail',hc.c);
  fitShades(LOOKP,L.frame,L.lens);
  // the skin's colours are baked in at the default tone; a tone is that colour scaled to it
  const sk=lookFind('skin',L.skin,L)||RL_OPTS.skin[2], sm=LOOKP.skin&&LOOKP.skin.material;
  if(sm){ _lkS.set(sk.c); _lkD.set(RL_OPTS.skin[2].c); sm.userData.base=sm.userData.base||new THREE.Color();
    sm.userData.base.setRGB(_lkS.r/_lkD.r,_lkS.g/_lkD.g,_lkS.b/_lkD.b); }
  if(typeof RIG!=='undefined'&&RIG.ready&&typeof wetRider==='function')wetRider();
  if(typeof lookBoard==='function')lookBoard(L.board);
  return true;
}


// ---------- the board: five graphics drawn in code on the deck and the base ----------
// 'crew' is the board the game has always had (paintBoardTop and paintBoardBase, js/08-rider.js). The others are navy, yellow
// and hot pink; each wears its colours on the deck and again on the base, with the Lobster wordmark across the base.
const RL_NAVY='#1f1b48', RL_YELLOW='#ffed00', RL_PINK='#e6007e';
function lookBoardArt(id,c,base){
  const x=c.getContext('2d'), w=c.width, h=c.height, ppm=w/(2*BOARD.halfW), sg=base?1:-1, X=m=>w*(0.5+sg*m/(2*BOARD.halfW)), Z=m=>h*(0.5-m/(2*BOARD.halfL));
  const line=(col,wd,pts,curve)=>{ x.strokeStyle=col; x.lineWidth=wd*ppm; x.lineJoin='round'; x.lineCap='butt'; x.beginPath(); pts.forEach((q,i)=>i?x.lineTo(X(q[0]),Z(q[1])):x.moveTo(X(q[0]),Z(q[1]))); x.stroke(); };
  const bar=(col,z0,z1)=>{ x.fillStyle=col; x.fillRect(0,Z(z1),w,Z(z0)-Z(z1)); };
  if(id==='navy'){
    x.fillStyle=RL_NAVY; x.fillRect(0,0,w,h);
    for(let z=-0.5;z<0.66;z+=0.2){ line(RL_YELLOW,0.05,[[-0.3,z-0.09],[0,z+0.09],[0.3,z-0.09]]); line(RL_PINK,0.01,[[-0.3,z-0.16],[0,z+0.02],[0.3,z-0.16]]); }
  } else if(id==='yellow'){
    x.fillStyle=RL_YELLOW; x.fillRect(0,0,w,h);
    bar(RL_NAVY,0.36,0.52); bar(RL_NAVY,-0.52,-0.36); bar(RL_NAVY,-0.05,0.05);
    bar(RL_PINK,0.325,0.345); bar(RL_PINK,-0.345,-0.325);
  } else if(id==='pink'){
    x.fillStyle=RL_PINK; x.fillRect(0,0,w,h);
    x.fillStyle=RL_NAVY; x.beginPath(); x.moveTo(X(-0.3),Z(0.04)); x.lineTo(X(0.3),Z(0.34)); x.lineTo(X(0.3),0); x.lineTo(X(-0.3),0); x.closePath(); x.fill();
    line(RL_YELLOW,0.012,[[-0.3,0],[0.3,0.30]]); line(RL_YELLOW,0.012,[[-0.3,-0.3],[0.3,0]]);
  } else { // wave
    x.fillStyle=RL_NAVY; x.fillRect(0,0,w,h);
    for(let k=0,z=-0.64;z<0.68;z+=0.11,k++){ const pts=[]; for(let u=-0.3;u<=0.301;u+=0.03)pts.push([u,z+0.035*Math.sin(u*17+k*0.9)]); line(k%2?RL_PINK:RL_YELLOW,0.05,pts); }
  }
  if(base&&lobsterOk()){ const iw=0.34*ppm, ih=iw*LOBSTER_IMG.naturalHeight/LOBSTER_IMG.naturalWidth; x.drawImage(LOBSTER_IMG,X(0)-iw/2,Z(0.33)-ih/2,iw,ih); }
}
let lookBoardId=null;
function lookBoard(id,force){
  const t=RM.boardTop.map, b=RM.boardBase.map; if(!t||!b)return;
  if(!lookFind('board',id,LOOK))id='crew';
  if(id===lookBoardId&&!force)return;
  if(id==='crew'){ paintBoardTop(t.image); paintBoardBase(b.image); } else { lookBoardArt(id,t.image,false); lookBoardArt(id,b.image,true); }
  t.needsUpdate=b.needsUpdate=true; lookBoardId=id;
}
if(!lobsterOk())LOBSTER_IMG.addEventListener('load',()=>{ if(lookBoardId&&LOOKP)lookBoard(lookBoardId,true); }); // the wordmark arrives late: paint again

// a script added to the page when it is wanted (the second body: nobody who rides the first pays for it); settles when it ran or failed
const lookScripts={};
function lookLoadScript(src){
  if(lookScripts[src])return lookScripts[src];
  const ver=encodeURIComponent(document.querySelector('.ver')?.textContent.trim()||'');
  return lookScripts[src]=new Promise(done=>{ const el=document.createElement('script'); el.src=src+(ver?'?v='+ver:''); el.onload=()=>done(true); el.onerror=()=>{ delete lookScripts[src]; done(false); }; document.head.append(el); });
}
// change the look, and the body if it is another: settles with the look as it is (a body that would not load stays as it was)
async function lookWear(next){
  const was=RIG.body||'a'; Object.assign(LOOK,lookClean(Object.assign({},LOOK,next)));
  if(RIG.ready&&LOOK.body!==was){ const ok=await loadRiderModel(LOOK.body); if(!ok||RIG.body!==LOOK.body)LOOK.body=RIG.ready?RIG.body:was; }
  else lookApply();
  return LOOK;
}
// Random looks start with a matching frame and mirror, just like a manual choice.
function lookRandom(rnd=Math.random){
  const o={}; for(const k of RL_KEYS){ if(k==='headc'||k==='lens')continue; const a=RL_OPTS[k]; o[k]=a[Math.floor(rnd()*a.length)%a.length].id; }
  o.lens=lookFind('frame',o.frame).mirror;
  const h=lookHeadColours(o.head); o.headc=h[Math.floor(rnd()*h.length)%h.length].id; return o;
}

// ---------- the Rider screen ----------
// A sheet over the right third of the picture (the right half of a phone's): the rider on the left, turned about by dragging
// the picture or the Turn buttons; the rows of RL_OPTS as swatches (all at least 44 px); the ride is paused while it is open
// (paused, js/14-audio.js: nothing scores). Opens from the Rider button, the U key, D-pad down, or Settings; U, Esc, B or the
// close button shut it. Every change is saved at once (lookSave) and shown at once (lookWear).
const riderEl=document.getElementById('rider'), riderBody=document.getElementById('rider-body');
const RL_ROW_NAMES={body:'Body',skin:'Skin',top:'Top',topc:'Top colour',shorts:'Shorts',head:'Head',headc:'Head colour',frame:'Frames',lens:'Lenses',board:'Board'};
const rlEsc=t=>String(t).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const rlSwatch=(k,o,cls)=>`<button type="button" role="radio" aria-checked="false" class="${cls||'sw'}" data-k="${k}" data-id="${o.id}" aria-label="${rlEsc(o.n)}" title="${rlEsc(o.n)}" style="--c:${o.c||'#888'};--c2:${o.c2||o.c||'#888'}">${o.c?'':rlEsc(o.n)}</button>`;
const rlChip=(k,o)=>`<button type="button" role="radio" aria-checked="false" class="chip" data-k="${k}" data-id="${o.id}">${rlEsc(o.n)}</button>`;
const rlGroup=(k,html,label,cls)=>`<div class="grp ${cls||''}" role="radiogroup" aria-label="${rlEsc(label||RL_ROW_NAMES[k])}" data-g="${k}">${html}</div>`;
const rlHeadColours=()=>rlGroup('headc',lookHeadColours(LOOK.head).map(o=>rlSwatch('headc',o)).join(''),lookHairy(LOOK.head)?'Hair colour':'Colour');
function rlPair(o){
  const [name,colour]=o.n.split(' · ');
  const shape=o.shape==='Round'?'round':o.shape?'shield':'square';
  const tint=lookFind('lens',o.mirror);
  return `<button type="button" role="radio" class="pair" aria-checked="false" data-k="frame" data-id="${o.id}" style="--rim:${o.c};--glass:${tint.c};--edge:${tint.c2}">
    <i aria-hidden="true" class="${shape}"></i><span>${rlEsc(name)} <small>${rlEsc(colour)}</small></span></button>`;
}
function riderBuild(){
  const O=RL_OPTS, sw=(k,cls)=>O[k].map(o=>rlSwatch(k,o,cls)).join(''), chips=k=>O[k].map(o=>rlChip(k,o)).join('');
  riderBody.innerHTML=
    `<h3>Body</h3>${rlGroup('body',chips('body'))}`+
    `<h3>Skin</h3>${rlGroup('skin',sw('skin'))}`+
    `<h3>Top</h3>${rlGroup('top',chips('top'))}${rlGroup('topc',sw('topc'),'Top colour')}`+
    `<h3>Shorts</h3>${rlGroup('shorts',sw('shorts','sw two'))}`+
    `<h3>Head</h3>${rlGroup('head',chips('head'))}<div id="rider-headc">${rlHeadColours()}</div>`+
    `<h3 class="lobsters"><img src="assets/lobster-logo.svg" alt="Lobster Eyewear" width="692" height="349"><span>Proper shades</span></h3>`+
    `<div class="grp"><button type="button" class="chip" data-act="zoom" aria-pressed="false">View close up</button></div>`+
    `<p class="sub">Choose a pair</p>${rlGroup('frame',O.frame.map(rlPair).join(''),'Lobster sunglasses','pairs')}`+
    `<p class="sub">Lenses</p>${rlGroup('lens',O.lens.map(o=>rlSwatch('lens',o,o.c?'sw big mirror':'chip big')).join(''),'Lens colour')}`+
    `<h3>Board</h3>${rlGroup('board',O.board.map(o=>rlSwatch('board',Object.assign({c:RL_BOARD_DOT[o.id][0],c2:RL_BOARD_DOT[o.id][1]},o),'sw two board')).join(''),'Board graphic')}`;
}
const RL_BOARD_DOT={crew:['#1d8fe3','#111317'],navy:['#1f1b48','#ffed00'],yellow:['#ffed00','#1f1b48'],pink:['#e6007e','#1f1b48'],wave:['#1f1b48','#e6007e']};
function riderMark(){ // which swatches are the ones worn
  const hc=document.getElementById('rider-headc'); if(hc&&hc.dataset.head!==LOOK.head){ hc.innerHTML=rlHeadColours(); hc.dataset.head=LOOK.head; riderGrid(); }
  for(const b of riderBody.querySelectorAll('button[data-k]')){ const on=LOOK[b.dataset.k]===b.dataset.id; b.setAttribute('aria-checked',on?'true':'false'); b.tabIndex=on||!b.closest('.grp').querySelector('[aria-checked="true"]')?0:-1; }
}
// the buttons as rows, for the arrow keys and the D-pad: the header's, then each group's
let riderRows=[];
function riderGrid(){ riderRows=[[...riderEl.querySelectorAll('.rhead button')],...[...riderBody.querySelectorAll('.grp')].map(g=>[...g.querySelectorAll('button')])].filter(r=>r.length); }
function riderMove(dr,dc){
  const a=document.activeElement; let r=-1,c=-1; riderRows.forEach((row,i)=>{ const j=row.indexOf(a); if(j>=0){ r=i; c=j; } });
  if(r<0){ const first=riderRows[1]&&(riderRows[1].find(b=>b.getAttribute('aria-checked')==='true')||riderRows[1][0]); if(first)first.focus(); return; }
  if(dr){ r=clamp(r+dr,0,riderRows.length-1); c=Math.min(c,riderRows[r].length-1); } else c=clamp(c+dc,0,riderRows[r].length-1);
  const b=riderRows[r][c]; b.focus(); b.scrollIntoView({block:'nearest'});
}
let riderChain=Promise.resolve(), riderBusy=0;   // a change at a time, in the order they were asked for (a body can take a moment to arrive)
function riderSet(patch){ riderBusy++; riderChain=riderChain.then(()=>lookWear(patch)).then(()=>{ lookSave(); riderMark(); }).catch(e=>console.warn('rider look:',e)).then(()=>{ riderBusy--; }); return riderChain; }
riderEl.addEventListener('click',e=>{
  const b=e.target.closest&&e.target.closest('button[data-k]'); if(b){ const {k,id}=b.dataset;
    if(k!=='frame'&&k!=='lens'&&RIDER_CAM.closeUp)riderZoom(false);
    riderSet(k==='frame'?{frame:id,lens:lookFind(k,id).mirror}:{[k]:id}); return; }
  const t=e.target.closest&&e.target.closest('[data-act]'); if(!t)return;
  if(t.dataset.act==='zoom'){ riderZoom(!RIDER_CAM.closeUp); return; }
  if(t.dataset.act==='surprise'||t.dataset.act==='crew')riderZoom(false);
  if(t.dataset.act==='surprise')riderSet(lookRandom());
  else if(t.dataset.act==='crew')riderSet(Object.assign({},RL_DEFAULT));
  else if(t.dataset.act==='left')RIDER_CAM.yaw+=0.35; else if(t.dataset.act==='right')RIDER_CAM.yaw-=0.35;
  else if(t.dataset.act==='close')riderEl.close();
});
riderEl.addEventListener('keydown',e=>{
  const k={ArrowUp:[-1,0],ArrowDown:[1,0],ArrowLeft:[0,-1],ArrowRight:[0,1]}[e.code]; if(!k)return;
  if(!(document.activeElement&&document.activeElement.closest&&document.activeElement.closest('#rider')))return;
  e.preventDefault(); riderMove(k[0],k[1]);
});
// turning the rider by dragging the picture: the dim backdrop's pointer events reach the dialog itself, outside the sheet
let riderDrag=null;
riderEl.addEventListener('pointerdown',e=>{ if(e.target!==riderEl||e.clientX>=riderEl.getBoundingClientRect().left)return; riderDrag={id:e.pointerId,x:e.clientX,y:e.clientY}; try{ riderEl.setPointerCapture(e.pointerId); }catch(_){} });
riderEl.addEventListener('pointermove',e=>{ if(!riderDrag||e.pointerId!==riderDrag.id)return; RIDER_CAM.yaw-=(e.clientX-riderDrag.x)*0.009; RIDER_CAM.pitch=clamp(RIDER_CAM.pitch+(e.clientY-riderDrag.y)*0.004,-0.12,0.55); riderDrag.x=e.clientX; riderDrag.y=e.clientY; });
const riderDragEnd=e=>{ if(riderDrag&&e.pointerId===riderDrag.id)riderDrag=null; };
riderEl.addEventListener('pointerup',riderDragEnd); riderEl.addEventListener('pointercancel',riderDragEnd);
// the gamepad, while the sheet is open (the game is paused, so its own pollers are idle): D-pad moves, A wears, B shuts, right stick turns
let riderPadOn=false, riderPadPrev=new Uint8Array(16);
function riderPad(){
  if(!riderEl.open){ riderPadOn=false; return; }
  const gps=navigator.getGamepads?navigator.getGamepads():[]; let gp=null; for(const g of gps){ if(g&&g.connected){ gp=g; break; } }
  if(gp){
    const b=i=>gp.buttons[i]&&gp.buttons[i].pressed?1:0, edge=i=>b(i)&&!riderPadPrev[i];
    if(edge(12))riderMove(-1,0); if(edge(13))riderMove(1,0); if(edge(14))riderMove(0,-1); if(edge(15))riderMove(0,1);
    if(edge(0)&&document.activeElement&&riderEl.contains(document.activeElement))document.activeElement.click();
    if(edge(1)||edge(9))riderEl.close();
    const rx=gp.axes[2]||0; if(Math.abs(rx)>0.2)RIDER_CAM.yaw-=rx*0.04;
    for(let i=0;i<16;i++)riderPadPrev[i]=b(i);
  }
  requestAnimationFrame(riderPad);
}
function riderZoom(on){
  const button=riderBody.querySelector('[data-act="zoom"]');
  button.textContent=on?'View full rider':'View close up';
  button.setAttribute('aria-pressed',String(on));
  RIDER_CAM.closeUp=on; RIDER_CAM.yaw=on?0.22:0.55; RIDER_CAM.pitch=on?0.02:0.1;
  cam.snap=true;
}
function openRider(){
  if(riderEl.open||settingsEl.open||bookEl.open||!started||!booted)return;
  for(const k in keys)keys[k]=false; for(const k in R.grabHeld)R.grabHeld[k]=false; R.loading=false; R.popRequest=false;
  touch.steer=touch.flip=touch.roll=0; for(const k in touch.grab)touch.grab[k]=false; flickLetGo();
  if(!riderBody.firstChild)riderBuild();
  riderMark(); riderGrid();
  paused=true; document.body.classList.add('riderscreen'); riderEl.showModal(); riderBody.scrollTop=0;
  riderZoom(false); RIDER_CAM.frac=clamp(riderEl.getBoundingClientRect().width/innerWidth,0.2,0.6); RIDER_CAM.on=true; cam.snap=true;
  riderPadPrev.fill(1); // a button already down is not a press
  if(!riderPadOn){ riderPadOn=true; requestAnimationFrame(riderPad); }
  const f=riderBody.querySelector('[aria-checked="true"]'); if(f)f.focus({preventScroll:true});
}
riderEl.addEventListener('close',()=>{ RIDER_CAM.on=false; cam.snap=true; document.body.classList.remove('riderscreen'); paused=false; canvas.focus(); });
addEventListener('resize',()=>{ if(riderEl.open)RIDER_CAM.frac=clamp(riderEl.getBoundingClientRect().width/innerWidth,0.2,0.6); });
document.getElementById('rider-open').addEventListener('click',e=>{ openRider(); if(e.detail&&!riderEl.open)canvas.focus(); });
document.getElementById('set-rider').addEventListener('click',()=>{ settingsEl.close(); settingsEl.addEventListener('close',openRider,{once:true}); });
