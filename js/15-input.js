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
let gpLoading=false, gpPrevButtons=[];
function pollGamepad(){
  const gps=navigator.getGamepads?navigator.getGamepads():[]; let gp=null; for(const g of gps){ if(g && g.connected){gp=g;break;} }
  document.getElementById('gp').style.display=gp?'block':'none';
  if(!gp)return {steer:0,flip:0,roll:0};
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
  return {steer:-lsx,flip:-lsy,roll:rsx};
}
function gatherInput(){
  for(const k in R.grabHeld)R.grabHeld[k]=!!keys[Object.keys(GRAB_KEYS).find(c=>GRAB_KEYS[c]===k)]||touch.grab[k];
  const g=pollGamepad();
  R.steerIn=clamp((keys.ArrowLeft?1:0)-(keys.ArrowRight?1:0)+g.steer+touch.steer,-1,1);
  R.steerStick=!(keys.ArrowLeft||keys.ArrowRight)&&(g.steer!==0||touch.steer!==0);   // a stick builds an edge quicker than a key (js/11-game.js edgeStep)
  R.flipIn=clamp((keys.ArrowUp?1:0)-(keys.ArrowDown?1:0)+g.flip+touch.flip,-1,1);
  R.rollIn=clamp((keys.KeyE?1:0)-(keys.KeyQ?1:0)+g.roll+touch.roll,-1,1);
}

// ---------- touch controls ----------
const touch={steer:0,flip:0,roll:0,grab:{Indy:false,Melon:false,Nose:false,Tail:false},active:false};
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
  bindHold('b-cam',cycleCam,()=>{});
  bindHold('b-reset',()=>{ if(!fade.active)fadeOut(()=>resetRider()); },()=>{});
  document.getElementById('touch').addEventListener('contextmenu',e=>e.preventDefault());
  if(isTouchDevice)enableTouch();
  window.addEventListener('pointerdown',e=>{ if(e.pointerType==='touch')enableTouch(); },{passive:true});
  window.addEventListener('blur',()=>{ touch.steer=touch.flip=touch.roll=0; for(const k in touch.grab)touch.grab[k]=false; });
}
