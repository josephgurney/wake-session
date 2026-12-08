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
    gpLoading=false; airHeld.slide=airHeld.press=false; flickLetGo(); }
  document.body.classList.toggle('flick',scheme==='flick'); document.body.classList.toggle('simple',scheme==='simple');
  for(const el of document.querySelectorAll('input[name="set-controls"]'))el.checked=el.value===scheme;
  if(save){ try{ localStorage.setItem(SCHEME_KEY,scheme); }catch(_){} }
}
function gatherInput(){ if(scheme==='simple')gatherSimple(); else gatherFlick(); }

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

// ---------- Flick ----------
// The left thumb is the board, on the same floating stick as ever. The right thumb has the right half of the glass
// (#flick-pad) and four things to say on the water, told apart by how the thumb moves and never by a clock or a second
// finger: down and up again is load and pop; dragged slowly down or up while it is down hauls the handle in or lets it
// out; lifted while it is still moving is a flick, a pop with a rotation thrown on it; and a quick stroke straight
// across as it lands is a swipe, a slide and no load at all.
//
// The numbers a thumb is read by. Lengths are shares of the screen's short side (kept between 320 and 800 px, so a big
// tablet does not ask for a bigger thumb), with a floor in px where a phone would make them too fine to hit.
const FLICK={
  WINDOW:100,                    // ms: the thumb's speed as it lifts is how far it went in its last tenth of a second
  MIN:0.7, MIN_PX:340,           // short sides a second: lifted slower than this, it is a plain pop
  FULL:2.5,                      // times that: from there up, the flick is all the rotation the takeoff allows
  FLOOR:0.93,                    // and one only just fast enough is this much of it: a soft flick still gets round
  WAIT:0.5,                      // s: a flick waits this long for the board to leave the water (a pop has 0.35 s to find the lip)
  SWIPE:167,                     // ms: a swipe is travel across in the first sixth of a second of a touch,
  SWIPE_DIST:0.06, SWIPE_PX:24,  // this far, and at least twice as far across as up or down
  SWIPE_TAP:300,                 // ms: a touch that went that far across and is over inside this is a swipe too, never a pop with a roll on it
  SQUARE:95*DEG,                 // a swipe keeps the board turning until it is past square, so lifted early it still comes round to a 180
  SWIPE_LIFE:2,                  // s: and lets go if the board has not got there by then
  DEAD:0.035, DEAD_PX:18,        // the handle: a slow drag this far down or up is nothing yet,
  RANGE:0.13, RANGE_PX:60,       // and this far is all of it
  HANDLE_V:0.6,                  // of MIN: a thumb moving faster than this is flicking, not hauling on the handle
  GRAB:0.04, GRAB_PX:20,         // in the air: the thumb dragged this far from where it landed picks a grab by which way,
  GRAB_KEEP:1.3,                 // and the pick stands until another way leads it by this much
};
const FV={min:0,full:0,swipe:0,dead:0,range:0,hv:0,grab:0};   // the same, in px for this screen
function flickSize(){
  const u=clamp(Math.min(innerWidth,innerHeight),320,800);
  FV.min=Math.max(FLICK.MIN*u,FLICK.MIN_PX); FV.full=FV.min*FLICK.FULL; FV.hv=FV.min*FLICK.HANDLE_V;
  FV.swipe=Math.max(FLICK.SWIPE_DIST*u,FLICK.SWIPE_PX); FV.dead=Math.max(FLICK.DEAD*u,FLICK.DEAD_PX); FV.range=Math.max(FLICK.RANGE*u,FLICK.RANGE_PX);
  FV.grab=Math.max(FLICK.GRAB*u,FLICK.GRAB_PX);
}
flickSize(); addEventListener('resize',flickSize);
// The right thumb. mode: 0 up, 1 down on the water (load), 2 swiped (slide), 3 down in the air (a grab), 4 down and
// meaning nothing. grab: 0 none, 1 indy, 2 melon, 3 nose, 4 tail. st, sx, sy are its last sixteen samples, a ring
// written in place: nothing here is made new while a thumb is down.
const FL={id:null,mode:0,x0:0,y0:0,x:0,y:0,t0:0,load0:0,commit0:false,handle:0,fx:0,fy:0,ft:0,grab:0,far:false,n:0,
  st:new Float64Array(16),sx:new Float32Array(16),sy:new Float32Array(16)};
const SW={dir:0,need:0,held:false,prev:0,t:0,out:0};                    // a swipe: which way, how many half turns are still owed, the slide input it makes
const FQ={on:false,go:false,axis:0,dir:0,sgn:0,val:0,t:0,flip:0,roll:0};   // a flick thrown and waiting for the air: axis 1 a roll (R.flipIn), 2 a flip (R.rollIn)
function flickSample(e){ const i=FL.n++&15; FL.st[i]=e.timeStamp; FL.sx[i]=FL.x=e.clientX; FL.sy[i]=FL.y=e.clientY; }
function flickAcross(dx,dy){ const a=Math.abs(dx); return a>=FV.swipe&&a>=2*Math.abs(dy); }
// a swipe: the load the touch began is handed back, and the board is asked round instead. A second one while the
// first is still owed makes it two half turns
function flickSwipe(dx){
  const d=dx>0?1:-1;
  R.loading=false; R.load=FL.load0;
  if(SW.need>0&&SW.dir===d)SW.need++; else { SW.dir=d; SW.need=1; SW.prev=Math.abs(R.slide); }
  SW.held=true; SW.t=simTime;
}
// the lift: how fast was the thumb going over its last tenth of a second, and which way. Where it was a tenth of a
// second ago is its last sample from before then (a still thumb sends none), or the first there is of a shorter touch.
function flickRead(e){
  const t=e.timeStamp, n=Math.min(FL.n,16); let j=-1, dt=FLICK.WINDOW;
  for(let k=1;k<=n;k++){ const i=(FL.n-k)&15; if(t-FL.st[i]>=FLICK.WINDOW){ j=i; break; } }
  if(j<0){ if(n===0)return; j=(FL.n-n)&15; dt=Math.max(t-FL.st[j],16); }
  const dx=e.clientX-FL.sx[j], dy=e.clientY-FL.sy[j], v=Math.hypot(dx,dy)*1000/dt;
  if(v<FV.min)return;
  FQ.on=true; FQ.go=false; FQ.t=simTime; FQ.val=lerp(FLICK.FLOOR,1,clamp((v-FV.min)/(FV.full-FV.min),0,1));
  if(Math.abs(dy)>=Math.abs(dx)){ FQ.axis=2; FQ.dir=dy<0?1:-1; }   // up the glass a front flip, down it a tantrum
  else { FQ.axis=1; FQ.dir=dx<0?1:-1; }                            // across it a roll that way, + to the left
}
// In the air the thumb is the free hand: down is a grab, an indy where it lands, and dragged it is the grab that way
// (up the nose, down the tail, left a melon, right an indy). One at a time, as the hand is one hand.
function flickGrab(dx,dy){
  const ax=Math.abs(dx), ay=Math.abs(dy);
  if(Math.max(ax,ay)<FV.grab)return;   // not far enough to say: whatever it was, it still is
  const k=FLICK.GRAB_KEEP, across=FL.grab===2||(FL.grab===1&&FL.far)?ax*k>=ay:FL.grab>=3?ax>=ay*k:ax>=ay;
  FL.grab=across?(dx<0?2:1):(dy<0?3:4); FL.far=true;
}
function flickLetGo(){ FL.id=null; FL.mode=0; FL.handle=0; FL.grab=0; SW.need=0; SW.held=false; SW.out=0; FQ.on=false; FQ.flip=FQ.roll=0; PG.loading=PG.stick=PG.wait=false; PG.win=PG.rise=-1; }
{
  const zone=document.getElementById('flick-pad');
  zone.addEventListener('pointerdown',e=>{
    if(FL.id!==null)return; FL.id=e.pointerId; try{zone.setPointerCapture(e.pointerId);}catch(_){}
    begin(); e.preventDefault();
    FL.n=0; flickSample(e); FL.x0=FL.fx=e.clientX; FL.y0=FL.fy=e.clientY; FL.t0=e.timeStamp; FL.handle=0; FL.grab=0;
    if(R.state==='riding'){ FL.mode=1; FL.load0=R.load; FL.commit0=R.commit; R.loading=true; }   // as Space going down
    else if(R.state==='air'){ FL.mode=3; FL.grab=1; FL.far=false; }
    else FL.mode=4;
  });
  zone.addEventListener('pointermove',e=>{
    if(e.pointerId!==FL.id)return; flickSample(e);
    // a swipe, while it can still be one: not into a wake the rider was already committed to when the thumb landed
    if(FL.mode===1&&e.timeStamp-FL.t0<=FLICK.SWIPE&&R.state==='riding'&&!FL.commit0&&flickAcross(FL.x-FL.x0,FL.y-FL.y0)){ FL.mode=2; flickSwipe(FL.x-FL.x0); }
    else if(FL.mode===3)flickGrab(FL.x-FL.x0,FL.y-FL.y0);
  });
  const end=(e,lost)=>{
    if(e.pointerId!==FL.id)return; const mode=FL.mode; FL.id=null; FL.mode=0; FL.handle=0; FL.grab=0;
    if(mode===1){
      const riding=R.state==='riding', dx=e.clientX-FL.x0, dy=e.clientY-FL.y0;
      if(!lost&&riding&&!FL.commit0&&e.timeStamp-FL.t0<=FLICK.SWIPE_TAP&&flickAcross(dx,dy)){ flickSwipe(dx); SW.held=false; }
      else { if(!lost)flickRead(e); if(riding&&R.loading)R.popRequest=true; R.loading=false; }   // as Space coming up, with whatever the lift threw
    } else if(mode===2)SW.held=false;
  };
  zone.addEventListener('pointerup',e=>end(e,false)); zone.addEventListener('pointercancel',e=>end(e,true)); zone.addEventListener('lostpointercapture',e=>end(e,true));
  zone.addEventListener('contextmenu',e=>e.preventDefault());
  window.addEventListener('blur',()=>{ if(scheme==='flick')flickLetGo(); });
}
// once a frame: the handle from where the thumb has got to, the swipe's half turns, and a thrown flick on its way in
function flickStep(){
  const riding=R.state==='riding', now=simTime, dt=now-FL.ft;
  if(FL.mode===1){
    // the handle follows a thumb that is not flicking: by how far it is below (in) or above (out) where it landed
    if(!riding)FL.handle=0;
    else if(dt>0&&Math.hypot(FL.x-FL.fx,FL.y-FL.fy)<FV.hv*dt){ const dy=FL.y-FL.y0, a=Math.abs(dy); FL.handle=a<=FV.dead?0:(dy>0?1:-1)*Math.min(1,(a-FV.dead)/(FV.range-FV.dead)); }
  }
  FL.fx=FL.x; FL.fy=FL.y; FL.ft=now;
  if(FL.mode===3&&R.state!=='air'){ FL.mode=4; FL.grab=0; }   // the grab is over when the air is: a thumb still down means nothing until it lifts
  if(!riding||now<SW.t){ SW.need=0; SW.held=false; if(FL.mode===2)FL.mode=4; }
  else if(SW.need>0){ const a=Math.abs(R.slide);
    if(SW.prev<FLICK.SQUARE&&a>=FLICK.SQUARE)SW.need--; else if(!SW.held&&now-SW.t>FLICK.SWIPE_LIFE)SW.need=0;
    SW.prev=a; }
  // The slide input a swipe makes: on until the board is past square, then (if another half turn is owed) off while it
  // comes round by itself to where an input carries it on to the next square instead of pulling it back to this one
  // (SLIDE_ON, js/11-game.js boardStep). A thumb still down holds it square: a butter.
  if(riding&&SW.need>0){ const a=Math.abs(R.slide); SW.out=a>=FLICK.SQUARE&&a<SLIDE_ON+3*DEG&&R.slide*SW.dir<0?0:SW.dir; }
  else SW.out=riding&&SW.held?SW.dir:0;
  // A flick is thrown as the thumb lifts, on the water; it goes in once the board is off it, as a key held from the lip
  // would: the same quarter of a second of winding in, at the strength of the flick. Which roll "left" is depends on
  // where the board is heading as it leaves (a roll goes over the nose or the tail, and those are along the path).
  FQ.flip=FQ.roll=0;
  if(FQ.on){
    if(R.state==='bail'||now<FQ.t||(!FQ.go&&now-FQ.t>FLICK.WAIT))FQ.on=false;
    else if(R.state==='air'){ const k=FQ.axis===1?'flip':'roll';
      if(!FQ.go){
        if(R.charge[k]!==0||R.airT>=TAKEOFF_WINDOW)FQ.on=false;
        else { FQ.go=true; const lat=Math.sin(R.takeoffYaw); FQ.sgn=FQ.axis===2?FQ.dir:FQ.dir*(Math.abs(lat)>0.05?Math.sign(lat):Math.cos(R.takeoffYaw)>=0?1:-1); } }
      else if(R.charge[k]!==1)FQ.on=false;   // wound in (or let go of by something else): done
      if(FQ.on){ if(FQ.axis===1)FQ.flip=FQ.sgn*FQ.val; else FQ.roll=FQ.sgn*FQ.val; } }
  }
}
// ---------- Flick on a gamepad ----------
// The same hands on two sticks. Left stick: the board. Right stick: pulled down or pushed up it loads the line, and let
// go it pops; let go and thrown on through centre to the other side, or out to a side, inside PADF.WINDOW, is a flick
// (up a front flip, down a tantrum, across a roll that way), harder the further out it gets. Left or right without
// loading slides the board, and in the air the stick is the free hand: the grab that way. The triggers are the
// handle, by how far they are squeezed. A still loads, the bumpers still grab, X and B still work the handle.
const PADF={LOAD:0.5,FLICK:0.6,WINDOW:0.14,RISE:0.05,CENTRE:0.3,GRAB:0.5,TRIG:0.06};
const PG={steer:0,vert:0,slide:0,handle:0,grab:0,lb:false,rb:false,loading:false,stick:false,from:0,win:-1,rise:-1,wait:false,state:'riding'};
const padPrev=new Uint8Array(16), gpEl=document.getElementById('gp'), padReset=()=>resetRider();
function padB(gp,i){ const b=gp.buttons[i]; return !!(b&&b.pressed); }
function padV(gp,i){ const b=gp.buttons[i]; return b?(b.value>0?b.value:b.pressed?1:0):0; }
function padDz(v){ return Math.abs(v)<0.15?0:v; }
function pollPadFlick(){
  const gps=navigator.getGamepads?navigator.getGamepads():null; let gp=null;
  if(gps)for(let i=0;i<gps.length;i++){ const g=gps[i]; if(g&&g.connected){gp=g;break;} }
  const show=gp?'block':'none'; if(gpEl.style.display!==show)gpEl.style.display=show;
  PG.slide=0; PG.grab=0;
  if(!gp){ PG.steer=PG.vert=PG.handle=0; PG.lb=PG.rb=false; PG.loading=PG.stick=PG.wait=false; PG.win=PG.rise=-1; return PG; }
  const lsx=padDz(gp.axes[0]||0), lsy=padDz(gp.axes[1]||0), rsx=padDz(gp.axes[2]||0), rsy=padDz(gp.axes[3]||0), a=padB(gp,0);
  if(a||padB(gp,1)||padB(gp,2)||padB(gp,3)||padB(gp,9)||Math.abs(lsx)>0.5)begin();
  const ax=Math.abs(rsx), ay=Math.abs(rsy), mag=Math.hypot(rsx,rsy), now=simTime, st=R.state, riding=st==='riding';
  // a landing or a takeoff with the stick out (on a grab, on a slide) means nothing new until the stick has been home
  if(st!==PG.state){ PG.state=st; if(mag>=PADF.CENTRE&&!PG.stick)PG.wait=true; }
  if(PG.wait&&mag<PADF.CENTRE)PG.wait=false;
  if(now<PG.win-1)PG.win=PG.rise=-1;   // the clock was put back
  // the load: the stick up or down (only begun on the water: in the air that is a grab), or A. As Space, down and up.
  // Not begun in the moment after a pop: the stick going on through centre then is a flick, though the board may still
  // be on the face waiting for the lip.
  const stickLoad=!PG.wait&&ay>PADF.LOAD&&ay>=ax&&(PG.stick||(riding&&now>PG.win)), loadNow=stickLoad||a;
  if(loadNow&&!PG.loading){ if(riding)R.loading=true; PG.from=0; }
  if(stickLoad)PG.from=rsy>0?1:-1;
  if(!loadNow&&PG.loading){ if(riding&&R.loading)R.popRequest=true; R.loading=false; PG.win=now+PADF.WINDOW; }
  PG.loading=loadNow; PG.stick=stickLoad;
  // the flick: out past PADF.FLICK inside the window, any way but back where it loaded from
  if(now<=PG.win&&mag>=PADF.FLICK){ const vert=ay>=ax;
    if(!(vert&&PG.from!==0&&(rsy>0?1:-1)===PG.from)){
      FQ.on=true; FQ.go=false; FQ.t=now; FQ.val=0; PG.win=-1; PG.rise=now+PADF.RISE; PG.wait=true;
      if(vert){ FQ.axis=2; FQ.dir=rsy<0?1:-1; } else { FQ.axis=1; FQ.dir=rsx<0?1:-1; } } }
  if(now<=PG.rise&&FQ.on)FQ.val=Math.max(FQ.val,lerp(FLICK.FLOOR,1,clamp((mag-PADF.FLICK)/(1-PADF.FLICK),0,1)));   // as hard as it got in the next moment
  else if(!PG.wait&&!stickLoad&&now>PG.win){
    if(riding){ if(ax>ay)PG.slide=rsx; }
    else if(st==='air'&&mag>=PADF.GRAB)PG.grab=ax>ay?(rsx<0?2:1):(rsy<0?3:4);
  }
  const rt=padV(gp,7), lt=padV(gp,6);
  PG.handle=(rt>PADF.TRIG?rt:0)-(lt>PADF.TRIG?lt:0)+(padB(gp,2)?1:0)-(padB(gp,1)?1:0);
  PG.lb=padB(gp,4); PG.rb=padB(gp,5);
  const y=padB(gp,3), nx=padB(gp,15), pv=padB(gp,14), rs=padB(gp,9);
  if(y&&!padPrev[3])cycleCam();
  if(started&&nx&&!padPrev[15])djNext();
  if(started&&pv&&!padPrev[14])djPrev();
  if(rs&&!padPrev[9]&&!fade.active)fadeOut(padReset);
  padPrev[3]=y?1:0; padPrev[15]=nx?1:0; padPrev[14]=pv?1:0; padPrev[9]=rs?1:0;
  PG.steer=-lsx; PG.vert=-lsy;
  return PG;
}
function gatherFlick(){
  const g=pollPadFlick();
  flickStep();
  R.grabHeld.Indy=!!keys.KeyD||FL.grab===1||g.grab===1||g.rb; R.grabHeld.Melon=!!keys.KeyA||FL.grab===2||g.grab===2||g.lb;
  R.grabHeld.Nose=!!keys.KeyW||FL.grab===3||g.grab===3; R.grabHeld.Tail=!!keys.KeyS||FL.grab===4||g.grab===4;
  const riding=R.state==='riding', sx=g.steer+touch.steer, sv=g.vert+touch.flip;
  const pk=(keys.ArrowUp?1:0)-(keys.ArrowDown?1:0), rk=(keys.KeyE?1:0)-(keys.KeyQ?1:0);
  R.steerIn=clamp((keys.ArrowLeft?1:0)-(keys.ArrowRight?1:0)+sx,-1,1);
  R.steerStick=!(keys.ArrowLeft||keys.ArrowRight)&&(g.steer!==0||touch.steer!==0);
  // in the air the left stick's up and down starts nothing: up tucks and down opens whichever flip or roll is turning
  // (to the game, an input the way it turns is a tuck and one against it opens: js/11-game.js)
  let tf=0, tr=0;
  if(!riding&&sv!==0){ if(R.charge.flip===2&&R.L.flip!==0)tf=sv*Math.sign(R.L.flip); if(R.charge.roll===2&&R.L.roll!==0)tr=sv*Math.sign(R.L.roll); }
  R.flipIn=clamp(pk+FQ.flip+tf,-1,1);
  R.rollIn=clamp(rk+FQ.roll+tr,-1,1);
  // on the water: up and down on the keys or a stick press an end, as in Simple; the board slides for Q and E, the
  // right stick, or a swipe. A key or stick still held from the air means nothing here until it has been let go.
  const pa=Math.abs(sv), press=pk!==0?pk:pa>PRESS_STICK&&pa>Math.abs(sx)?Math.sign(sv)*Math.min(1,(pa-PRESS_STICK)/(0.85-PRESS_STICK)):0;
  if(!riding){ airHeld.slide=rk!==0; airHeld.press=pk!==0||sv!==0; }
  else { if(rk===0)airHeld.slide=false; if(pk===0&&sv===0)airHeld.press=false; }
  R.slideIn=clamp((airHeld.slide?0:rk)+g.slide+SW.out,-1,1); R.pressIn=airHeld.press?0:press;
  R.handleIn=clamp(((keys.ShiftLeft||keys.ShiftRight||keys.KeyF)?1:0)-(keys.KeyX?1:0)+g.handle+FL.handle,-1,1);
}
setScheme(scheme,false);   // the class on the page and the switch in Settings, from what was kept
