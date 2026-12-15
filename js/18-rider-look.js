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
  frame:[{id:'pink',n:'Pink',c:'#e6007e'},{id:'black',n:'Black',c:'#141518'},{id:'navy',n:'Navy',c:'#1f1b48'},
    {id:'yellow',n:'Yellow',c:'#ffed00'},{id:'white',n:'White',c:'#f4f4f2'},{id:'teal',n:'Teal',c:'#00b2a9'}],
  lens:[{id:'orange',n:'Orange',c:'#ff7a1a'},{id:'silver',n:'Silver',c:'#c9ced6'},{id:'blue',n:'Blue',c:'#2a7fff'},
    {id:'green',n:'Green',c:'#27c46b'},{id:'pink',n:'Pink',c:'#ff5fb0'},{id:'grey',n:'Grey',c:'#2b2e36'},{id:'none',n:'None'}],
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
const RL_TINTED=new Set(['shorts','vest','helmet','frame','lens','tee','wetsuit','hoodie','cap','hat','hair','hairlong','hairtail']);
function lookTintMat(m){
  const A={value:new THREE.Color(1,1,1)}, B={value:new THREE.Color(1,1,1)}; m.userData.tA=A; m.userData.tB=B;
  m.onBeforeCompile=sh=>{
    sh.uniforms.uTintA=A; sh.uniforms.uTintB=B;
    sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\nuniform vec3 uTintA;\nuniform vec3 uTintB;')
      .replace('#include <color_fragment>','#if defined( USE_COLOR_ALPHA )\ndiffuseColor.rgb*=vColor.rgb*mix(uTintA,uTintB,vColor.a);\n#elif defined( USE_COLOR )\ndiffuseColor.rgb*=vColor.rgb*uTintA;\n#endif');
  };
  m.customProgramCacheKey=()=>'rider-tint';
}
const _lkA=new THREE.Color(), _lkB=new THREE.Color(), _lkS=new THREE.Color(), _lkD=new THREE.Color();
let LOOKP=null; // part name -> mesh, for the model on the rider
function lookAttach(model){ LOOKP={}; model.traverse(o=>{ if(o.isMesh&&o.material)LOOKP[o.material.name]=o; }); lookApply(); }
function lookTint(name,a,b){
  const me=LOOKP&&LOOKP[name]; if(!me)return; const u=me.material.userData; if(!u.tA)return;
  u.tA.value.set(a); u.tB.value.set(b||a);
}
function lookShow(name,on){ const me=LOOKP&&LOOKP[name]; if(me)me.visible=!!on; }

// show the look on the rider: which parts, their colours, the skin
function lookApply(L=LOOK){
  if(!LOOKP)return false;
  const top=L.top, head=L.head;
  for(const t of ['vest','tee','wetsuit','hoodie'])lookShow(t,t===top);
  lookShow('helmet',head==='helmet'); lookShow('strap',head==='helmet');
  lookShow('cap',head==='cap'); lookShow('hat',head==='hat'); lookShow('hair',head==='short');
  lookShow('hairlong',head==='long'); lookShow('hairtail',head==='long'&&top!=='hoodie');
  lookShow('skin',true); lookShow('eyes',true); lookShow('shorts',true); lookShow('boots',true); lookShow('frame',true);
  lookShow('lens',L.lens!=='none');
  const tc=lookFind('topc',L.topc,L)||RL_TOPC[0]; lookTint(top,tc.c,RL_FIXED[top]||tc.c);
  const sh=lookFind('shorts',L.shorts,L)||RL_OPTS.shorts[0]; lookTint('shorts',sh.c,sh.c2);
  const hc=lookFind('headc',L.headc,L)||lookHeadColours(head)[0];
  lookTint('helmet',hc.c); lookTint('cap',hc.c); lookTint('hat',hc.c); lookTint('hair',hc.c); lookTint('hairlong',hc.c); lookTint('hairtail',hc.c);
  const fr=lookFind('frame',L.frame,L)||RL_OPTS.frame[0]; lookTint('frame',fr.c);
  const ln=lookFind('lens',L.lens,L)||RL_OPTS.lens[0]; if(ln.c)lookTint('lens',ln.c);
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
// a random look, from a seeded or plain random: every row, every choice in it
function lookRandom(rnd=Math.random){
  const o={}; for(const k of RL_KEYS){ if(k==='headc')continue; const a=RL_OPTS[k]; o[k]=a[Math.floor(rnd()*a.length)%a.length].id; }
  const h=lookHeadColours(o.head); o.headc=h[Math.floor(rnd()*h.length)%h.length].id; return o;
}

// the crew are the same model: they keep the vest, the helmet that is their haircut and the plain parts, and none of the new garments
const RL_CREW_HIDE=['tee','wetsuit','hoodie','cap','hat','hair','hairlong','hairtail'];
if(typeof addCrew==='function'){
  const addCrewPlain=addCrew;
  addCrew=function(model,o){ model.traverse(x=>{ if(x.isMesh&&RL_CREW_HIDE.includes(x.material.name))x.visible=false; }); return addCrewPlain(model,o); };
}
