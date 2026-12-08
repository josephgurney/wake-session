// Input: keyboard, gamepad and touch.
'use strict';

// ---------- input ----------
const keys={};
const GRAB_KEYS={KeyA:'Melon',KeyD:'Indy',KeyW:'Nose',KeyS:'Tail'};
// nothing starts the session while the loading screen is still up; true once it's running
function begin(){ if(!booted)return false; if(started)return true; started=true; document.getElementById('start').classList.add('hide'); document.body.classList.add('started'); initAudio(); djPlay(); canvas.focus(); return true; }
function onDown(code){
  if(code==='Space'){ if(R.state==='riding'){R.loading=true;} }
  if(GRAB_KEYS[code])R.grabHeld[GRAB_KEYS[code]]=true;
  if(code==='KeyV'||code==='KeyC')cycleCam();
  if(code==='KeyR' && !fade.active)fadeOut(()=>resetRider());
  if(code==='KeyM')setMuted(!muted);
  if(code==='KeyN')djNext();
  if(code==='KeyB')djPrev();
  if(code==='KeyP'){ if(qualityAuto){qualityAuto=false;setQuality(2);} else if(quality>0){setQuality(quality-1);} else {qualityAuto=true;setQuality(2);} qualityTimer=0; }
}
function onUp(code){
  if(code==='Space'){ if(R.state==='riding' && R.loading)R.popRequest=true; R.loading=false; }
  if(GRAB_KEYS[code])R.grabHeld[GRAB_KEYS[code]]=false;
}
addEventListener('keydown',e=>{
  // with Settings open the dialog has the keyboard (arrows move sliders, Esc closes); only the music keys and mute pass
  if(settingsEl.open){ if(!e.repeat && ['KeyM','KeyN','KeyB'].includes(e.code))onDown(e.code); return; }
  if(e.code==='Escape'){ e.preventDefault(); if(!e.repeat && begin())openSettings(); return; }   // preventDefault, or this same Esc closes it again
  if(['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code))e.preventDefault(); if(e.repeat)return; keys[e.code]=true; begin(); onDown(e.code); });
addEventListener('keyup',e=>{ keys[e.code]=false; if(!settingsEl.open)onUp(e.code); });
addEventListener('blur',()=>{ for(const k in keys)keys[k]=false; for(const k in R.grabHeld)R.grabHeld[k]=false; R.loading=false; });
document.getElementById('go').addEventListener('click',begin);
canvas.addEventListener('pointerdown',()=>{ if(started)canvas.focus(); });
// ---------- the two schemes ----------
// Flick (the default): two thumbs on the glass, or two sticks, and the keyboard as it always was. Simple: the buttons
// v0.12 had. The choice is the player's, in Settings, and is kept. Simple is v0.12's own code below, input for input
// (tools/probe.js checkFlick holds it to v0.12's frames), so nothing in it changes.
const SCHEME_KEY='tyc-controls';
let scheme='flick';
try{ if(localStorage.getItem(SCHEME_KEY)==='simple')scheme='simple'; }catch(_){}
function setScheme(v,save){
  v=v==='simple'?'simple':'flick';
  if(v!==scheme){ scheme=v;
    // nothing held carries over from one scheme to the other
    R.loading=false; R.popRequest=false; for(const k in R.grabHeld)R.grabHeld[k]=false;
    touch.steer=touch.flip=touch.roll=0; for(const k in touch.grab)touch.grab[k]=false; touch.setHandle(0);
    gpLoading=false; airHeld.slide=airHeld.press=false; }
  document.body.classList.toggle('flick',scheme==='flick'); document.body.classList.toggle('simple',scheme==='simple');
  for(const el of document.querySelectorAll('input[name="set-controls"]'))el.checked=el.value===scheme;
  if(save){ try{ localStorage.setItem(SCHEME_KEY,scheme); }catch(_){} }
}
function gatherInput(){ gatherSimple(); }

// ---------- Simple: v0.12, as it was ----------
let gpLoading=false, gpPrevButtons=[]; const GP={steer:0,flip:0,roll:0,handle:0};
function pollGamepad(){
  const gps=navigator.getGamepads?navigator.getGamepads():[]; let gp=null; for(const g of gps){ if(g && g.connected){gp=g;break;} }
  document.getElementById('gp').style.display=gp?'block':'none';
  if(!gp){ GP.steer=GP.flip=GP.roll=GP.handle=0; return GP; }
  const dz=v=>Math.abs(v)<0.15?0:v;
  const lsx=dz(gp.axes[0]||0), lsy=dz(gp.axes[1]||0), rsx=dz(gp.axes[2]||0), rsy=dz(gp.axes[3]||0);
  const b=i=>!!(gp.buttons[i]&&gp.buttons[i].pressed);
  if(b(0)||b(1)||b(2)||b(3)||b(9)||Math.abs(lsx)>0.5)begin();
  const loadNow=rsy>0.5||b(0);
  if(loadNow && !gpLoading){ if(R.state==='riding')R.loading=true; }
  if(!loadNow && gpLoading){ if(R.state==='riding' && R.loading)R.popRequest=true; R.loading=false; }
  gpLoading=loadNow;
  R.grabHeld.Melon=R.grabHeld.Melon||b(4); R.grabHeld.Indy=R.grabHeld.Indy||b(5); R.grabHeld.Nose=R.grabHeld.Nose||b(6); R.grabHeld.Tail=R.grabHeld.Tail||b(7);
  if(b(3)&&!gpPrevButtons[3])cycleCam();
  if(started&&b(15)&&!gpPrevButtons[15])djNext();
  if(started&&b(14)&&!gpPrevButtons[14])djPrev();
  if(b(9)&&!gpPrevButtons[9]&&!fade.active)fadeOut(()=>resetRider());
  gpPrevButtons=gp.buttons.map(x=>x.pressed);
  GP.steer=-lsx; GP.flip=-lsy; GP.roll=rsx; GP.handle=(b(2)?1:0)-(b(1)?1:0);   // X pulls the handle in, B lets it out
  return GP;
}
function gatherSimple(){
  for(const k in R.grabHeld)R.grabHeld[k]=!!keys[Object.keys(GRAB_KEYS).find(c=>GRAB_KEYS[c]===k)]||touch.grab[k];
  const g=pollGamepad();
  R.steerIn=clamp((keys.ArrowLeft?1:0)-(keys.ArrowRight?1:0)+g.steer+touch.steer,-1,1);
  R.steerStick=!(keys.ArrowLeft||keys.ArrowRight)&&(g.steer!==0||touch.steer!==0);   // a stick builds an edge quicker than a key (js/11-game.js edgeStep)
  R.flipIn=clamp((keys.ArrowUp?1:0)-(keys.ArrowDown?1:0)+g.flip+touch.flip,-1,1);
  R.rollIn=clamp((keys.KeyE?1:0)-(keys.KeyQ?1:0)+g.roll+touch.roll,-1,1);
  // On the water the same inputs work the board (js/11-game.js): roll slides it round, up and down press an end. A key
  // is all of a press; a stick has to mean it (mostly up or down, and well off centre), so a cut on the stick is not one.
  // Held through a landing they still mean the air: nothing on the water until they have been let go.
  const pk=(keys.ArrowUp?1:0)-(keys.ArrowDown?1:0), ps=g.flip+touch.flip, pa=Math.abs(ps);
  const press=pk!==0?pk:pa>PRESS_STICK&&pa>Math.abs(g.steer+touch.steer)?Math.sign(ps)*Math.min(1,(pa-PRESS_STICK)/(0.85-PRESS_STICK)):0;
  if(R.state!=='riding'){ airHeld.slide=R.rollIn!==0; airHeld.press=R.flipIn!==0; }
  else { if(R.rollIn===0)airHeld.slide=false; if(R.flipIn===0)airHeld.press=false; }
  R.slideIn=airHeld.slide?0:R.rollIn; R.pressIn=airHeld.press?0:press;
  // the handle: Shift or F pulls it in, X lets it out
  if(touch.handle!==0&&R.state==='bail')touch.setHandle(0);   // a fall lets go of the latch
  R.handleIn=clamp(((keys.ShiftLeft||keys.ShiftRight||keys.KeyF)?1:0)-(keys.KeyX?1:0)+g.handle+touch.handle,-1,1);
}
const PRESS_STICK=0.45, airHeld={slide:false,press:false};

// ---------- touch controls ----------
const touch={steer:0,flip:0,roll:0,handle:0,setHandle:null,grab:{Indy:false,Melon:false,Nose:false,Tail:false},active:false};
const isTouchDevice=('ontouchstart' in window)||(navigator.maxTouchPoints||0)>0;
function enableTouch(){ if(touch.active)return; touch.active=true; document.body.classList.add('touch'); document.getElementById('touch').hidden=false; }
{
  const zone=document.getElementById('stick-zone'), base=document.getElementById('stick-base'), knob=document.getElementById('stick-knob');
  let stickId=null, sx=0, sy=0; const RAD=50;
  const dz=v=>Math.abs(v)<0.14?0:(v-Math.sign(v)*0.14)/(1-0.14);
  function moveStick(e){ let dx=e.clientX-sx, dy=e.clientY-sy; const d=Math.hypot(dx,dy); if(d>RAD){dx*=RAD/d;dy*=RAD/d;} knob.style.transform=`translate(${dx}px,${dy}px)`; touch.steer=clamp(dz(-dx/RAD),-1,1); touch.flip=clamp(dz(-dy/RAD),-1,1); }
  zone.addEventListener('pointerdown',e=>{ if(stickId!==null)return; stickId=e.pointerId; sx=e.clientX; sy=e.clientY; try{zone.setPointerCapture(e.pointerId);}catch(_){} base.style.left=sx+'px'; base.style.top=sy+'px'; base.hidden=false; knob.style.transform=''; touch.steer=0; touch.flip=0; begin(); e.preventDefault(); });
  zone.addEventListener('pointermove',e=>{ if(e.pointerId===stickId)moveStick(e); });
  const endStick=e=>{ if(e.pointerId!==stickId)return; stickId=null; touch.steer=0; touch.flip=0; base.hidden=true; knob.style.transform=''; };
  zone.addEventListener('pointerup',endStick); zone.addEventListener('pointercancel',endStick); zone.addEventListener('lostpointercapture',endStick);
  function bindHold(id,down,up){ const el=document.getElementById(id); let held=false;
    const on=e=>{ if(held)return; held=true; try{el.setPointerCapture(e.pointerId);}catch(_){} el.classList.add('on'); begin(); down(); e.preventDefault(); };
    const off=()=>{ if(!held)return; held=false; el.classList.remove('on'); up(); };
    el.addEventListener('pointerdown',on); el.addEventListener('pointerup',off); el.addEventListener('pointercancel',off); el.addEventListener('lostpointercapture',off); el.addEventListener('contextmenu',e=>e.preventDefault()); }
  bindHold('b-pop',()=>onDown('Space'),()=>onUp('Space'));
  for(const k of ['Indy','Melon','Nose','Tail'])bindHold('b-'+k.toLowerCase(),()=>{touch.grab[k]=true;},()=>{touch.grab[k]=false;});
  bindHold('b-tantrum',()=>{touch.roll=-1;},()=>{if(touch.roll<0)touch.roll=0;});
  bindHold('b-frontflip',()=>{touch.roll=1;},()=>{if(touch.roll>0)touch.roll=0;});
  // Pull and Out latch, because the thumb that would hold them is on Pop: a tap puts one on, a tap on it again (or on
  // the other) takes it off, and a fall lets go
  const hb=[document.getElementById('b-out'),null,document.getElementById('b-pull')];
  touch.setHandle=v=>{ touch.handle=v; for(const s of [-1,1]){ hb[s+1].classList.toggle('on',v===s); hb[s+1].setAttribute('aria-pressed',v===s?'true':'false'); } };
  for(const s of [-1,1]){ const el=hb[s+1];
    el.addEventListener('pointerdown',e=>{ begin(); touch.setHandle(touch.handle===s?0:s); e.preventDefault(); }); el.addEventListener('contextmenu',e=>e.preventDefault()); }
  bindHold('b-cam',cycleCam,()=>{});
  bindHold('b-reset',()=>{ if(!fade.active)fadeOut(()=>resetRider()); },()=>{});
  document.getElementById('touch').addEventListener('contextmenu',e=>e.preventDefault());
  if(isTouchDevice)enableTouch();
  window.addEventListener('pointerdown',e=>{ if(e.pointerType==='touch')enableTouch(); },{passive:true});
  window.addEventListener('blur',()=>{ touch.steer=touch.flip=touch.roll=0; for(const k in touch.grab)touch.grab[k]=false; });
}
setScheme(scheme,false);   // the class on the page and the switch in Settings, from what was kept
