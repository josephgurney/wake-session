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
let hudClock=0;
function updateHUD(dt){
  hudClock+=dt; if(hudClock<0.08)return; hudClock=0;
  const sp=Math.hypot(R.vel.x,R.vel.z)*2.237; el.speed.textContent=Math.round(sp);
  el.line.textContent=(R.tension/(RIDER_M*G)).toFixed(1)+'×';
  if(R.state==='air'){
    const fs=((R.spin>0)!==R.switchStanceAtTakeoff)?'FS':'BS';
    const bits=[`${R.airT.toFixed(1)} s`]; if(Math.abs(R.spin)>20)bits.push(`${fs} ${Math.round(Math.abs(R.spin))}°`); if(Math.abs(R.flip)>20)bits.push(R.flip>0?'front roll':'backroll'); if(Math.abs(R.roll)>20)bits.push(R.roll>0?'front flip':'tantrum');
    for(const k in R.grabTop)if(R.grabTop[k]>=GRAB_CATCH)bits.push((R.grabTop[k]>=GRAB_FULL?'tweaked ':'')+k.toLowerCase());
    el.air.textContent=bits.join(' · ');
  } else if(R.state==='riding'){
    // what the board is doing, in a word each: loading, switch, a press (by the end that leads), a slide, the handle
    const bits=[], ss=Math.sin(R.slide), across=ss*ss;
    if(R.loading)bits.push(`loading ${Math.round(R.load*100)}%`);
    if(R.switchStance)bits.push('switch');
    if(Math.abs(R.press)>0.3)bits.push(pressLeads()?'nose press':'tail press');
    if(across>0.75)bits.push('butter'); else if(across>0.08)bits.push('slide');
    if(R.reach>0.2)bits.push('handle in'); else if(R.reach<-0.2)bits.push('handle out');
    hudText(el.air,bits.join(' · '));
  }
  else el.air.textContent='';
  // the line and the edge: tight or slack, and how much of which edge the weight is on
  hudText(el.rope,R.state==='bail'?'gone':R.ropeTaut?'tight':'slack');
  const eg=R.state==='riding'?Math.round(Math.min(1,Math.abs(R.heel))*100):0;
  hudText(el.edge,R.state==='air'?'air':R.state==='bail'?'none':eg<5?'flat':`${R.heel>0?'heel':'toe'} ${eg}%`);
}
function hudText(e,s){ if(e.textContent!==s)e.textContent=s; }

// ---------- main loop ----------
const _dbs=new THREE.Vector2();
function resize(){ const w=innerWidth,h=innerHeight; renderer.setSize(w,h,false); camera.aspect=w/h; camera.updateProjectionMatrix();
  renderer.getDrawingBufferSize(_dbs); const bw=Math.max(2,Math.floor(_dbs.x)),bh=Math.max(2,Math.floor(_dbs.y));
  post.sceneRT.setSize(bw,bh); post.bright.setSize(Math.max(2,bw>>2),Math.max(2,bh>>2)); post.blurA.setSize(Math.max(2,bw>>2),Math.max(2,bh>>2)); post.blurB.setSize(Math.max(2,bw>>2),Math.max(2,bh>>2));
  post.finalMat.uniforms.uRes.value.set(bw,bh); spray.mat.uniforms.uViewH.value=bh; reflRT.setSize(Math.max(2,Math.floor(bw*reflScale)),Math.max(2,Math.floor(bh*reflScale))); }
performance.mark('tyc:built');
addEventListener('resize',resize); resize(); setQuality(isTouchDevice?1:2);
// The loading screen holds the card back until the rider and the crew are in and a few frames have drawn them, so their
// shaders have compiled before anyone takes the handle. If a model never reports back, it lets go after 15 s anyway.
function bootDone(){ if(booted)return; booted=true; bootStep('ready'); }
Promise.allSettled([loadRiderModel(),loadCrew()]).then(()=>{ bootStep('models'); let n=0; const tick=()=>{ if(++n<3)requestAnimationFrame(tick); else bootDone(); }; requestAnimationFrame(tick); });
setTimeout(bootDone,15000);
resetRider(); updateCamera(0,true); updateSessionHUD(); djBoot();
Object.defineProperty(R,'switchStanceAtTakeoff',{get(){return R._sst;},set(v){R._sst=v;}}); R._sst=false;
const _takeoff=takeoff; // record stance at takeoff for FS/BS naming
function physics(dt){
  const sub=Math.max(1,Math.ceil(dt/(1/120))); const h=dt/sub;
  for(let i=0;i<sub;i++){ boatZ+=BOAT_SPEED*h; simTime+=h; const wasRiding=R.state==='riding'; stepRider(h); if(wasRiding&&R.state==='air')R._sst=R.switchStance; }
}
let last=performance.now();
function frame(now){
  requestAnimationFrame(frame);
  const raw=(now-last)/1000; let dt=Math.min(0.05,raw); last=now; if(dt<=0)dt=0.0001;
  if(document.visibilityState==='visible' && raw<0.5)autoQuality(raw);
  tick(dt);
}
// one frame of the game: also called by tools/probe.js to step it by hand when the page isn't animating
function tick(dt){
  if(!paused){ gatherInput(); physics(dt); }   // Settings pauses the ride: the world holds still, sound and music play on
  updateBoatVisual(dt); updateRiderVisual(paused?0.0001:dt); if(!paused)updateEffects(dt); updateCamera(dt,false); updateAudio(dt); djUpdate(dt); updateHUD(dt); updateFade(dt);
  // scrolling world
  // the grid stays on the boat's track (its fine band is the wake) and reaches out the way the camera looks: ahead for
  // the chase cameras, back down the wake from the tower. Snapped to its own spacing, so vertices never swim.
  const sp=WATER_SP; camera.getWorldDirection(_wDir);
  waterNear.position.set(0,0,Math.round((camera.position.z+62*clamp(_wDir.z*4,-1,1))/sp)*sp);
  waterFar.position.set(camera.position.x,-0.02,camera.position.z);
  const hw=waterNear.geometry.userData.half; waterFar.material.uniforms.uNearRect.value.set(waterNear.position.x,waterNear.position.z,hw[0]-1,hw[1]-1);
  sky.position.copy(camera.position); hills.position.set(camera.position.x,0,camera.position.z);
  shore.position.z=Math.round(camera.position.z/LAND_P)*LAND_P;
  skyUniforms.uTime.value=simTime;
  treeUniforms.uTime.value=simTime; updateTreeLod();
  for(const m of [waterNear.material,waterFar.material]){ m.uniforms.uTime.value=simTime; m.uniforms.uBoat.value.set(0,0,boatZ-STERN_OFF); m.uniforms.uWakePh.value=wakePh(boatZ); }
  renderer.shadowMap.needsUpdate=true;
  renderReflection();
  renderPost();
}
requestAnimationFrame(frame);
