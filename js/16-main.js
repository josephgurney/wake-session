// HUD, and the main loop: resize, boot, tick and frame.
'use strict';

// ---------- HUD ----------
const el={line:document.getElementById('line'),score:document.getElementById('score'),best:document.getElementById('best'),falls:document.getElementById('falls'),speed:document.getElementById('speed'),rope:document.getElementById('rope'),edge:document.getElementById('edge'),air:document.getElementById('airline'),trick:document.getElementById('trick'),fade:document.getElementById('fade')};
function updateSessionHUD(){ el.score.textContent=SESSION.score.toLocaleString(); el.best.textContent=`Best trick: ${SESSION.bestName}${SESSION.best?' ('+SESSION.best.toLocaleString()+')':''}`; el.falls.textContent=`Falls: ${SESSION.falls}`; }
let trickTimer=null;
function showTrick(name,pts,sub,isBail){
  const t=el.trick; t.classList.remove('show','bail'); void t.offsetWidth;
  t.querySelector('.name').textContent=name; t.querySelector('.pts').textContent=pts; t.querySelector('.sub').textContent=sub;
  if(isBail)t.classList.add('bail'); t.classList.add('show');
  replayEvent(RPV_TRICK,0,0,name,pts,sub,isBail);   // the replay keeps what was said, for a clip's captions
}
const fade={active:false,t:0,cb:null};
function fadeOut(cb){ fade.active=true; fade.t=0; fade.cb=cb; }
function updateFade(dt){
  if(!fade.active){ el.fade.style.opacity='0'; return; }
  fade.t+=dt;
  if(fade.t<0.3){ el.fade.style.opacity=String(fade.t/0.3); }
  else if(fade.cb){ fade.cb(); fade.cb=null; updateCamera(0,true); el.fade.style.opacity='1'; }
  else { const k=(fade.t-0.3)/0.35; el.fade.style.opacity=String(1-clamp(k,0,1)); if(k>=1)fade.active=false; }
}
// The slim HUD (v0.14): the score, the line while one is alive, the speed and one line of what the rider is doing. The
// read-outs (line load, edge, rope, boat speed, quality, best trick, falls) are behind the numbers switch in Settings,
// body.numbers, and are not written while they are not shown. Nothing here makes an array or an object; a string is
// only made when what it says has changed.
const NUM_KEY='tyc-numbers'; let numbersOn=false;
try{ numbersOn=localStorage.getItem(NUM_KEY)==='1'; }catch(_){}
function setNumbers(v,save){
  numbersOn=!!v; document.body.classList.toggle('numbers',numbersOn); const cb=document.getElementById('set-numbers'); if(cb)cb.checked=numbersOn;
  if(save){ try{ localStorage.setItem(NUM_KEY,numbersOn?'1':'0'); }catch(_){} }
}
const HL={mult:document.getElementById('line-mult'),say:document.getElementById('line-say'),bar:document.getElementById('line-bar'),row:document.getElementById('linehud'),
  goal:document.getElementById('goal'),goalDone:document.getElementById('goal-done'),goalNext:document.getElementById('goal-next'),
  deg:document.getElementById('degrees'),degN:document.getElementById('deg-n'),degName:document.getElementById('deg-name'),
  barW:-1,sayT:-1,goalT:-1,degOn:false,degHid:false,degV:-1,n:0,x0:0,y0:0,x1:0,y1:0,
  airOn:false,airHid:false,an:0,ax0:0,ay0:0,ax1:0,ay1:0};   // (the state line is under the speed on a phone, where the rider can be: it goes while he is under it, as the counter does)
const LINE_SAY=3, GOAL_SAY=4.5;   // s: how long a banked or lost line, and a ticked goal, stay up
// the line's row: what it is worth while it is alive; lineSay puts a last word there when it ends
function lineHUD(){
  if(LINE.links>0){ HL.sayT=-1; hudText(HL.mult,'×'+LINE.mult); const b=lineBonus(); hudText(HL.say,LINE.links===1?'line on':`${LINE.links} tricks${b?' · +'+b.toLocaleString():''}`); HL.row.classList.remove('over'); HL.row.hidden=false; }
  else if(HL.sayT<0)HL.row.hidden=true;
}
function lineSay(text){ HL.sayT=simTime; hudText(HL.mult,''); hudText(HL.say,text); HL.row.classList.add('over'); HL.row.hidden=false; HL.barW=-1; HL.bar.style.transform='scaleX(0)'; }
function goalSay(done,next){ HL.goalT=simTime; hudText(HL.goalDone,done); hudText(HL.goalNext,next?'Next: '+next:'That is all of them'); HL.goal.hidden=false; HL.goal.classList.remove('tick'); void HL.goal.offsetWidth; HL.goal.classList.add('tick'); }
let hudClock=0;
function airYield(){ seeRider(); const over=onRider(HL.ax0,HL.ay0,HL.ax1,HL.ay1,HL.airHid); if(over!==HL.airHid){ HL.airHid=over; el.air.classList.toggle('yield',over); } }
function updateHUD(dt){
  // the counter stays where it is and the rider moves: so whether he is under it is asked every frame, the words only on the clock
  if(HL.degOn&&!HL.deg.hidden){ seeRider(); const over=onRider(HL.x0,HL.y0,HL.x1,HL.y1,HL.degHid); if(over!==HL.degHid){ HL.degHid=over; HL.deg.classList.toggle('yield',over); } }
  if(HL.airOn)airYield();
  hudClock+=dt; if(hudClock<0.08)return; hudClock=0;
  const sp=Math.hypot(R.vel.x,R.vel.z)*2.237; hudText(el.speed,String(Math.round(sp)));
  const st=R.state; let say='', degOn=false;
  if(st==='air'){
    // the one line: the air so far, a grab in hand, a layout
    say=R.airT.toFixed(1)+' s';
    for(let i=0;i<4;i++){ const k=GRAB_ORDER[i]; if(R.grabTop[k]>=GRAB_CATCH)say+=(R.grabTop[k]>=GRAB_FULL?' · tweaked ':' · ')+k.toLowerCase(); }
    if(R.layOn)say+=R.lay>=1?' · laid out':R.lay>RALEY_LAND?' · pull it under':'';
    // the counter: the turn so far on whichever axis has turned most, and what it would land as now
    const as=Math.abs(R.spin), af=Math.abs(R.flip), ar=Math.abs(R.roll), most=Math.max(as,af,ar);
    if(most>20||R.layOn){ degOn=true;
      const sw=R.takeoffSwitch, v=Math.round(most/5)*5;
      const name=trickName(Math.round(R.flip/360),Math.round(R.roll/360),(sw?-1:1)*Math.round(R.spin/180),R.layOn,sw,R.takeoffEdge,R.takeoffWake?1:0);
      if(v!==HL.degV){ HL.degV=v; HL.degN.textContent=v+'°'; }
      hudText(HL.degName,NAMED.base==='Wake Jump'||NAMED.base==='Ollie'?'':name); }
  } else if(st==='riding'){
    // what the board is doing, in a word each: loading, switch, a press (by the end that leads), a slide, the handle
    const ss=Math.sin(R.slide), across=ss*ss;
    if(R.loading)say='loading '+Math.round(R.load*100)+'%';
    if(R.switchStance)say+=(say?' · ':'')+'switch';
    if(Math.abs(R.press)>0.3)say+=(say?' · ':'')+(pressLeads()?'nose press':'tail press');
    if(across>0.75)say+=(say?' · ':'')+'butter'; else if(across>0.08)say+=(say?' · ':'')+'slide';
    if(R.reach>0.2)say+=(say?' · ':'')+'handle in'; else if(R.reach<-0.2)say+=(say?' · ':'')+'handle out';
  }
  hudText(el.air,say);
  if(say!==''){ if(--HL.an<0||!HL.airOn){ HL.an=12; const b=el.air.getBoundingClientRect(); HL.ax0=b.left; HL.ay0=b.top; HL.ax1=b.right; HL.ay1=b.bottom; } HL.airOn=true; airYield(); }
  else if(HL.airOn){ HL.airOn=false; if(HL.airHid){ HL.airHid=false; el.air.classList.remove('yield'); } }
  // the counter sits where the callout comes up, and goes while the rider is under it
  if(degOn){ if(--HL.n<0||!HL.degOn){ HL.n=6; HL.deg.hidden=false; const b=HL.deg.getBoundingClientRect(); HL.x0=b.left; HL.y0=b.top; HL.x1=b.right; HL.y1=b.bottom; }
    seeRider(); const over=onRider(HL.x0,HL.y0,HL.x1,HL.y1,HL.degHid); if(over!==HL.degHid||!HL.degOn){ HL.degHid=over; HL.deg.classList.toggle('yield',over); } }
  else if(HL.degOn){ HL.deg.hidden=true; HL.degV=-1; }
  HL.degOn=degOn;
  // the line: its clock as a bar, and its last word for a moment after it ends; a ticked goal for a moment
  if(LINE.links>0){ const w=Math.round(clamp(LINE.t/LINE_WINDOW,0,1)*50); if(w!==HL.barW){ HL.barW=w; HL.bar.style.transform='scaleX('+w/50+')'; } }
  else if(HL.sayT>=0&&(simTime<HL.sayT||simTime-HL.sayT>LINE_SAY)){ HL.sayT=-1; HL.row.hidden=true; }
  if(HL.goalT>=0&&(simTime<HL.goalT||simTime-HL.goalT>GOAL_SAY)){ HL.goalT=-1; HL.goal.hidden=true; }
  if(!numbersOn)return;
  // behind the switch. The line and the edge: tight or slack, and how much of which edge the weight is on
  hudText(el.line,(R.tension/(RIDER_M*G)).toFixed(1)+'×');
  hudText(el.rope,st==='bail'?'gone':R.ropeTaut?'tight':'slack');
  const eg=st==='riding'?Math.round(Math.min(1,Math.abs(R.heel))*100):0;
  hudText(el.edge,st==='air'?'air':st==='bail'?'none':eg<5?'flat':`${R.heel>0?'heel':'toe'} ${eg}%`);
}
function hudText(e,s){ if(e.textContent!==s)e.textContent=s; }

// ---------- the trick list ----------
// Opened from the HUD's button, T, or D-pad up on a gamepad; it pauses the ride as Settings does. Every trick in BOOK
// (js/11-game.js) by family, ticked if it has been landed on this device, each with how it is done on the hands in use:
// keys, thumbs or a gamepad, on Flick or Simple (the same five the first ride's card is worded for). Above them, the
// session: its three goals, the best trick and the falls. Built when it opens, while nothing is moving.
// HOW: a trick's `how` is a few of these keys in order; each is one wording, or five (keys, touch on Flick, touch on
// Simple, a gamepad on Flick, a gamepad on Simple). A spin's way is said by the edge it turns toward, which is the same
// on every device and in either stance: frontside is the heelside way.
const HOW={
  ollie:['Hold Space on flat water, then let go','Right thumb down on flat water, then lift','Hold Pop on flat water, then let go','Pull the right stick down on flat water, then let it go','Pull the right stick down on flat water, then let it go'],
  heel:'Cut in on your heels', heel6:'Cut in on your heels from well outside the wake', toe:'Cut in on your toes', hard:'Cut in hard on your heels with the line loaded',
  pop:[', load with Space and let go at the lip',', thumb down to load and lift at the lip',', hold Pop and let go at the lip',', load on the right stick and let go at the lip',', load on the right stick and let go at the lip'],
  air:'In the air',
  gMelon:[', hold A',', put your right thumb down and drag left',', hold Melon',', push the right stick left (or hold LB)',', hold LB'],
  gIndy:[', hold D',', put your right thumb down',', hold Indy',', push the right stick right (or hold RB)',', hold RB'],
  gNose:[', hold W',', put your right thumb down and drag up',', hold Nose',', push the right stick up',', hold LT'],
  gTail:[', hold S',', put your right thumb down and drag down',', hold Tail',', push the right stick down',', hold RT'],
  fs:'. Off the edge, then', bs:'. Off the edge, then',
  tap:{fs:' tap the heelside way',bs:' tap the toeside way'},
  wind:{fs:' hold the heelside way',bs:' hold the toeside way'},
  open:' a moment, and push back to open up for the landing', tuck:' and keep it held to tuck',
  half:{fs:', and tap the heelside way as you leave',bs:', and tap the toeside way as you leave'},
  full:{fs:', and hold the heelside way a moment as you leave',bs:', and hold the toeside way a moment as you leave'},
  backroll:['. Hold ↓ through the lip and keep it held',', then flick sideways toward the tail as your thumb lifts. Left thumb up tucks it round',', left thumb down through the lip, and hold',', then flick the right stick out toward the tail. Left stick up tucks it round',', left stick down through the lip, and hold'],
  frontroll:['. Hold ↑ through the lip and keep it held',', then flick sideways toward the nose as your thumb lifts. Left thumb up tucks it round',', left thumb up through the lip, and hold',', then flick the right stick out toward the nose. Left stick up tucks it round',', left stick up through the lip, and hold'],
  tantrum:['. Hold Q through the lip and keep it held',', then flick down as your thumb lifts. Left thumb up tucks it round','. Hold Tantrum through the lip',', loading with the stick up, then flick it down through the middle. Left stick up tucks it round',', right stick left through the lip, and hold'],
  frontflip:['. Hold E through the lip and keep it held',', then flick up as your thumb lifts. Left thumb up tucks it round','. Hold Front flip through the lip',', loading with the stick down, then flick it up through the middle. Left stick up tucks it round',', right stick right through the lip, and hold'],
  out:['. Hold X as you leave the lip','. Drag your right thumb slowly up as you load, and lift at the lip','. Tap Out as you leave the lip','. Squeeze the left trigger as you leave the lip','. Hold B as you leave the lip'],
  under:['. Let X go to pull the board back under','. The board comes back under on its own',', and tap it again to pull the board back under','. Let it go to pull the board back under','. Let B go to pull the board back under'],
  slide:['On flat water, hold Q or E until the board is past square, then let go','Swipe your right thumb straight across and lift','Hold Tantrum or Front flip until the board is past square, then let go','Push the right stick left or right until the board is past square, then let go','Push the right stick left or right until the board is past square, then let go'],
  slide2:['Hold Q or E past square, let go, and press it again as the board comes round','Swipe straight across twice','Hold Tantrum past square, let go, and press it again as the board comes round','Push the right stick across past square, let go, and push again as the board comes round','Push the right stick across past square, let go, and push again as the board comes round'],
  butter:['Hold Q or E and keep the board square to the boat for a second','Swipe straight across and keep your thumb down for a second','Hold Tantrum or Front flip and keep the board square for a second','Hold the right stick across and keep the board square for a second','Hold the right stick across and keep the board square for a second'],
  park5050:'Ride up the end of a box, rail or pipe in line with it and stay on it to the far end',
  parkboard:'Ride onto a box or rail and slide the board square to it, and keep it square the whole way down',
  parklip:'Ollie across a box or rail from the side, turn the board square on the way down and land with the nose pointing the way you are going',
  parknose:'Slide a box or rail with the weight over the nose end, held down for the length of it',
  parktail:'Slide a box or rail with the weight over the tail end, held down for the length of it',
  parktransfer:'Take off the kicker and land on a box, rail or pipe, not the water',
  parkgap:'Fly over a box, rail or pipe, from a kicker or an ollie, and land past it'
};
// one trick's line for hands v (0 keys, 1 touch on Flick, 2 touch on Simple, 3 a gamepad on Flick, 4 a gamepad on Simple)
function howLine(b,v){
  let out='', dir='fs';
  for(const k of b.how.split(' ')){ if(k==='fs'||k==='bs')dir=k; const h=HOW[k]; out+=typeof h==='string'?h:Array.isArray(h)?h[v]:h[dir]; }
  return out+'.';
}
const bookEl=document.getElementById('book'), bookBody=document.getElementById('book-body');
const bookHands=()=>RD.inp==='keys'?0:RD.inp==='touch'?(scheme==='flick'?1:2):scheme==='flick'?3:4;
const esc=t=>String(t).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function bookFill(v=bookHands()){
  let h=dailyBook()+'<h3>This session</h3><ul class="goals">';
  for(const g of GOAL.on)h+=g<0?'':`<li>${esc(GOALS[g].say)}</li>`;
  h+=`</ul><p class="sess">${GOAL.done} of ${GOALS.length} goals ticked · best trick: ${esc(SESSION.bestName)}${SESSION.best?' ('+SESSION.best.toLocaleString()+')':''} · falls: ${SESSION.falls}</p>`;
  let fam='', n=0, got=0;
  for(const b of BOOK){ if(b.fam!==fam){ h+=`${fam?'</ul>':''}<h3>${esc(b.fam==='Raley'?'The raley family':b.fam)}</h3><ul class="tricks">`; fam=b.fam; }
    const on=!!LANDED[b.name]; n++; if(on)got++;
    h+=`<li class="${on?'on':''}" data-trick="${esc(b.name)}"><i aria-hidden="true">${on?'✓':''}</i><b>${esc(b.name)}</b><span>${esc(howLine(b,v))}</span>${on?'<em class="sr">landed</em>':''}</li>`; }
  bookBody.innerHTML=h+'</ul>'; document.getElementById('book-count').textContent=`${got} of ${n} landed`;
}
function openBook(){
  if(bookEl.open||settingsEl.open||!started)return;
  // let go of everything held, as Settings does, so nothing pops or grabs when the ride starts again
  for(const k in keys)keys[k]=false; for(const k in R.grabHeld)R.grabHeld[k]=false; R.loading=false; R.popRequest=false;
  touch.steer=touch.flip=touch.roll=0; for(const k in touch.grab)touch.grab[k]=false; flickLetGo();
  bookFill(); paused=true; bookEl.showModal(); bookBody.scrollTop=0;
}
bookEl.addEventListener('close',()=>{ paused=false; canvas.focus(); });
bookEl.addEventListener('click',e=>{ if(e.target===bookEl)bookEl.close(); });
document.getElementById('book-open').addEventListener('click',e=>{ openBook(); if(e.detail&&!bookEl.open)canvas.focus(); });
document.getElementById('set-numbers').addEventListener('change',e=>setNumbers(e.target.checked,true));
setNumbers(numbersOn,false);

// ---------- main loop ----------
const _dbs=new THREE.Vector2();
// the game at w x h (the window's size, or a clip's: js/20-clip.js)
function sizeTo(w,h){ renderer.setSize(w,h,false); camera.aspect=w/h; camera.updateProjectionMatrix();
  renderer.getDrawingBufferSize(_dbs); const bw=Math.max(2,Math.floor(_dbs.x)),bh=Math.max(2,Math.floor(_dbs.y));
  post.sceneRT.setSize(bw,bh); post.bright.setSize(Math.max(2,bw>>2),Math.max(2,bh>>2)); post.blurA.setSize(Math.max(2,bw>>2),Math.max(2,bh>>2)); post.blurB.setSize(Math.max(2,bw>>2),Math.max(2,bh>>2));
  post.finalMat.uniforms.uRes.value.set(bw,bh); spray.mat.uniforms.uViewH.value=bh; reflRT.setSize(Math.max(2,Math.floor(bw*reflScale)),Math.max(2,Math.floor(bh*reflScale))); }
function resize(){ sizeTo(innerWidth,innerHeight); }
performance.mark('tyc:built');
addEventListener('resize',resize); resize(); setQuality(isTouchDevice?1:2);
// The loading screen holds the card back until the rider and the crew are in and a few frames have drawn them, so their
// shaders have compiled before anyone takes the handle. If a model never reports back, it lets go after 15 s anyway.
function bootDone(){ if(booted)return; booted=true; bootStep('ready'); performance.mark('tyc:ready'); rtexLoad(); }
Promise.allSettled([loadRiderModel(),loadCrew()]).then(()=>{ bootStep('models'); let n=0; const tick=()=>{ if(++n<3)requestAnimationFrame(tick); else bootDone(); }; requestAnimationFrame(tick); });
setTimeout(bootDone,15000);
resetRider(); updateCamera(0,true); updateSessionHUD(); djBoot();
R._sst=false;   // the stance at the lip, as the probes still write it; the game's own is R.takeoffSwitch (js/11-game.js takeoff)
function physics(dt){
  const sub=Math.max(1,Math.ceil(dt/(1/120))); const h=dt/sub;
  for(let i=0;i<sub;i++){ boatZ+=BOAT_SPEED*h; simTime+=h; const wasRiding=R.state==='riding'; stepRider(h); if(wasRiding&&R.state==='air')R._sst=R.switchStance; }
}
let last=performance.now();
function frame(now){
  requestAnimationFrame(frame);
  const raw=(now-last)/1000; let dt=Math.min(0.05,raw); last=now; if(dt<=0)dt=0.0001;
  if(document.visibilityState==='visible' && raw<0.5 && !CLIP.busy)autoQuality(raw);
  tick(dt);
}
// scrolling world: the water, sky, shore and trees follow the camera and the clocks (also used by the clip, js/20-clip.js)
function scrollWorld(){
  // the grid stays on the boat's track (its fine band is the wake) and reaches out the way the camera looks: ahead for
  // the chase cameras, back down the wake from the tower. Snapped to its own spacing, so vertices never swim.
  const sp=WATER_SP; camera.getWorldDirection(_wDir);
  waterNear.position.set(0,0,Math.round((camera.position.z+62*clamp(_wDir.z*4,-1,1))/sp)*sp);
  waterFar.position.set(camera.position.x,-0.02,camera.position.z);
  const hw=waterNear.geometry.userData.half; waterFar.material.uniforms.uNearRect.value.set(waterNear.position.x,waterNear.position.z,hw[0]-1,hw[1]-1);
  sky.position.copy(camera.position); hills.position.set(camera.position.x,0,camera.position.z);
  shore.position.z=Math.round(camera.position.z/LAND_P)*LAND_P; parkUpdate();
  skyUniforms.uTime.value=simTime;
  treeUniforms.uTime.value=simTime; updateTreeLod();
  for(const m of [waterNear.material,waterFar.material]){ m.uniforms.uTime.value=simTime; m.uniforms.uBoat.value.set(0,0,boatZ-STERN_OFF); m.uniforms.uWakePh.value=wakePh(boatZ); }
}
// one frame of the game: also called by tools/probe.js to step it by hand when the page isn't animating
function tick(dt){
  if(CLIP.busy)return;   // a clip is being drawn (js/20-clip.js): it has the renderer
  if(REPLAY.on)replayFrame(dt);   // the replay screen: a recorded frame stands in for the physics, the rider and the effects (js/19-replay.js)
  else {
  if(!paused){ gatherInput(); physics(dt); }   // Settings pauses the ride: the world holds still, sound and music play on
  updateBoatVisual(dt); updateRiderVisual(paused?0.0001:dt); if(!paused)updateEffects(dt); updateCamera(dt,false); updateAudio(dt); djUpdate(dt); updateHUD(dt); updateFade(dt);
  if(!paused)replayRecord(dt);   // the last 20 s, kept for the replay (js/19-replay.js); reads the game, changes nothing
  }
  scrollWorld();
  renderer.shadowMap.needsUpdate=true;
  renderReflection();
  renderPost();
}
requestAnimationFrame(frame);
