// Game state: rope, riding, takeoff, air, landing, bails and scoring.
'use strict';

// ---------- game state ----------
let boatZ=0, simTime=0, started=false, booted=false, muted=false; // booted: the loading screen has finished
const R={
  state:'riding', pos:V3(), vel:V3(0,0,BOAT_SPEED), steer:0, steerIn:0, steerStick:false, flipIn:0, rollIn:0,
  travelYaw:0, boardYaw:0, switchStance:false,
  slide:0, slideVel:0, slideIn:0, heel:0, catchT:0, surf:0, surfT:0, butterT:0, butterSaid:false,
  press:0, pressIn:0, pressEnd:0, pressWas:0, reach:0, handleIn:0, commit:false,
  lipEdge:0, lipLoad:0, takeoffEdge:0, takeoffSwitch:false, lay:0, layOn:false, layArm:false, layHeld:0,
  spin:0, spinVel:0, flip:0, flipVel:0, roll:0, rollVel:0,
  load:0, loading:false, popRequest:false, ropeTaut:true, tension:0, overload:0, popArm:0, popT:0,
  vySurf:0, airT:0, bailT:0, maxH:0, takeoffU:0, takeoffWake:false, takeoffYaw:0,
  grabs:{Indy:0,Melon:0,Nose:0,Tail:0}, grabTop:{Indy:0,Melon:0,Nose:0,Tail:0}, grabHeld:{Indy:false,Melon:false,Nose:false,Tail:false}, grab:{name:null,t:0},
  nrm:V3(0,1,0), fw:V3(0,G,0), crouch:0.3, landComp:0, quat:new THREE.Quaternion(), baseQuat:new THREE.Quaternion(), renderQuat:new THREE.Quaternion(),
  on:-1, drop:null, wet:0, L:{spin:0,flip:0,roll:0}, charge:{spin:0,flip:0,roll:0}, chargeDir:{spin:0,flip:0,roll:0}, chargeT:{spin:0,flip:0,roll:0}, shape:0.45, rotPower:1, lastLanding:null,
};
const SESSION={score:0,best:0,bestName:'none yet',falls:0};
// R.grab is the grab in progress and its clock; per grab, R.grabs is the time the hand was on the board this jump and
// R.grabTop how far its clock got (past GRAB_CATCH it counts, at GRAB_FULL it was tweaked)
function clearGrabs(){ for(const k in R.grabs){ R.grabs[k]=0; R.grabTop[k]=0; } R.grab.name=null; R.grab.t=0; }
const _rr=V3(), _fw=V3();
// The line is a stiff spring that only pulls: it stretches a little under load, goes slack when the rider runs
// toward the boat, and snaps tight again with a jolt. R.tension is the pull in newtons.
// The arms are part of it (R.reach). Pulled in, the line is that much shorter. Let out, the arms have room to give: the
// first REACH_OUT of stretch comes on soft (the arms being drawn long) before the line itself takes up, so a line
// snapping tight arrives as a pull, not a jolt. With the handle left alone it is the line alone.
function applyRope(p,dt){
  _rr.copy(R.pos).sub(p); const dist=_rr.length(); _rr.multiplyScalar(1/dist);
  const rc=R.reach, rate=R.vel.x*_rr.x+R.vel.y*_rr.y+(R.vel.z-BOAT_SPEED)*_rr.z;
  let stretch=dist-ROPE_LEN, T=0; if(rc>0)stretch+=REACH_IN*rc;
  if(stretch>0){
    const give=rc<0?-REACH_OUT*rc:0;
    if(stretch<give){ const u=stretch/give; T=ROPE_K*REACH_SOFT*stretch+ROPE_C*lerp(ARM_DAMP,1,u*u)*rate; }
    else T=ROPE_K*(stretch-give*(1-REACH_SOFT))+ROPE_C*rate;
    if(T<0)T=0;
  }
  R.vel.addScaledVector(_rr,-T/RIDER_M*dt); R.tension=T; R.ropeTaut=T>0;
  // too much pull and the handle is gone
  R.overload=T>HANDLE_MAX*RIDER_M*G?R.overload+dt:0;
}
// The edge the rider has built, -1..1 (R.steer; regular stance: +1 is the heelside edge), toward what is asked for
// (R.steerIn; R.steerStick: it comes from a stick, not a key).
function edgeStep(dt){
  const sw=R.switchStance, top=sw?SWITCH_EDGE:1, want=R.steerIn*top, e=R.steer;
  if(want*e<0 || Math.abs(want)<Math.abs(e)){   // coming off it, or going over to the other edge: quick, and through flat first
    const to=want*e<0?0:want, d=Math.abs(e-to), m=EDGE_RELEASE*dt;
    if(d>m){ R.steer=e+Math.sign(to-e)*m; return; }
    R.steer=to; if(to===want)return; dt-=d/EDGE_RELEASE;
  }
  const rate=lerp(EDGE_FAST,EDGE_SLOW,smoothstep(EDGE_WORK-0.1,EDGE_WORK+0.1,Math.abs(R.steer)/top))*(sw?SWITCH_BUILD:1)*(R.steerStick?EDGE_STICK:1);
  R.steer=moveToward(R.steer,want,rate*dt);
}
// The handle, R.reach: -1 let out to 1 pulled in, toward what is asked for (R.handleIn). Pulling in is the arms against
// the line, on the water (in the air there is nothing to pull against, so there the handle only goes out): at full rate
// up to ARM_HOLD body weights, fading to nothing at ARM_MAX, and with more than that on the line a pulled-in handle is
// dragged back out, faster the more there is.
function reachStep(dt){
  if(R.handleIn===0&&R.reach===0)return;
  const was=R.reach, load=R.tension/(RIDER_M*G);
  let rate=REACH_RATE;
  if(R.handleIn>was)rate=was<0?REACH_RATE:R.state==='air'?0:REACH_PULL*(1-smoothstep(ARM_HOLD,ARM_MAX,load));
  let r=moveToward(was,R.handleIn,rate*dt);
  if(was<0&&r>0)r=0;   // coming back from long, it stops at the line's own length before it pulls
  if(load>ARM_MAX&&was>0)r=Math.max(0,Math.min(r,was-(load-ARM_MAX)*ARM_YIELD*dt));
  R.reach=r;
}
// A press, R.press: the rider's weight over one end of the board, -1..1, + the end at the rider frame's +z (the nose,
// riding regular and in line; riding switch that end trails). The input (R.pressIn, + forward) means the end that leads
// when it goes on, and stays with that end while it is held, so a pressed board can be spun under it.
const pressLeads=()=>(R.press>0)===((Math.cos(R.slide)>=0)!==R.switchStance);   // is it the leading end that is down
function pressStep(dt){
  const pIn=(!R.loading&&R.popT<=0&&!R.commit)?R.pressIn:0, sg=pIn>0?1:pIn<0?-1:0;
  if(sg===0&&R.press===0){ R.pressWas=0; return; }
  if(sg!==R.pressWas){ R.pressWas=sg; if(sg!==0)R.pressEnd=sg*((Math.cos(R.slide)>=0)!==R.switchStance?1:-1); }
  R.press=moveToward(R.press,sg===0?0:Math.abs(pIn)*R.pressEnd,PRESS_RATE*dt);
}
// ---------- the board's own heading ----------
// R.slide is the board's yaw off the carve line (radians, + to the left, the way a + edge turns it), R.slideVel its rate,
// R.slideIn the input (-1..1, + swings the nose to the right). The rider's frame is the board, so a slide turns the
// feet under a body that stays with the line (the pose's business, js/08-rider.js). Riding plain, all of it is zero and
// none of it runs.
const HALF_PI=Math.PI/2;
// How much of a lean still falls on the edge it fell on in line, as the board comes round: all of it as far as square,
// then over to the other edge by the time the stance changes hands, so that changing hands changes nothing.
function slideLean(a){ const x=Math.abs(a); return x<=HALF_PI?1:Math.cos(Math.PI*clamp((x-HALF_PI)/(HALF_PI-SLIDE_WRAP),0,1)); }
// Committed to the wake (see WAKE_COMMIT): on an edge, loading or popping, with the next crest ahead less than
// WAKE_COMMIT seconds away. Let go of all three before the face and it is off again; on the face it stays as it was.
function wakeCommit(){
  const vx=R.vel.x, sx=vx>0?R.pos.x:-R.pos.x, xc=crestX(boatZ-STERN_OFF-R.pos.z), ahead=sx<-xc?-xc-sx:sx<xc?xc-sx:-1;
  if(!(ahead>=0&&ahead<Math.abs(vx)*WAKE_COMMIT))R.commit=false;
  else if(Math.abs(R.steer)>=COMMIT_EDGE||R.loading||R.popT>0)R.commit=true;
  else if(ahead>WAKE_FACE)R.commit=false;
}
function boardStep(dt){
  const free=!R.loading&&R.popT<=0&&!R.commit, sIn=free?R.slideIn:0;   // a rider loading the line, popping, or committed to the wake, is doing neither
  if(sIn===0&&R.slide===0&&R.slideVel===0)return;
  // home: the nearest way of riding in line. fin: how hard the edge holds the board there, while it is more along than across
  // Pressed (pr: how much of a press it is), the board is on one end: the fins are out, it turns freely under a held
  // input instead of stopping square, quicker, and comes back in line more lazily
  const ap=Math.abs(R.press), pr=ap===0?0:smoothstep(0.3,0.7,ap);
  const a=R.slide, home=Math.abs(a)>HALF_PI?(a>0?Math.PI:-Math.PI):0, fin=Math.abs(R.steer)*Math.max(0,Math.cos(2*a))*(1-pr);
  let acc, top=SLIDE_RATE;
  if(sIn!==0){ const way=sIn<0?1:-1, tgt=a*way>SLIDE_ON?way*(Math.PI+SLIDE_HOLD):-sIn*SLIDE_HOLD;   // past SLIDE_ON and going on round: on to the next square
    acc=SLIDE_W*SLIDE_W*(tgt-a)-2*SLIDE_W*R.slideVel-SLIDE_FIN*SLIDE_FIN*fin*(a-home);
    if(pr>0){ top=SLIDE_RATE*lerp(1,PRESS_SPIN,pr); acc=lerp(acc,PRESS_TURN*(-sIn*top-R.slideVel),pr); } }
  else { const w=Math.sqrt(SLIDE_BACK*SLIDE_BACK*(1-PRESS_LOOSE*pr)+SLIDE_FIN*SLIDE_FIN*fin); acc=-w*w*(a-home)-2*w*R.slideVel; }
  R.slideVel=clamp(R.slideVel+clamp(acc,-SLIDE_ACC,SLIDE_ACC)*dt,-top,top);
  R.slide=a+R.slideVel*dt;
  if(Math.abs(R.slide)>Math.PI-SLIDE_WRAP){   // nearly backwards: from here it is the other stance, a little short of in line
    const d=R.slide>0?1:-1; R.slide-=d*Math.PI; R.switchStance=!R.switchStance;
    if(R.surf*d<0)R.surf=0; R.surf+=d; R.surfT=0; }
  if(sIn===0&&Math.abs(R.slide)<2e-4&&Math.abs(R.slideVel)<2e-3){ R.slide=0; R.slideVel=0; }
  // the callouts: a slide held square is a butter slide; half turns count once the board is back in line
  const s=Math.sin(R.slide), across=s*s;
  if(across>0.75){ R.butterT+=dt; if(R.butterT>=BUTTER_TIME&&!R.butterSaid){ R.butterSaid=true; surfaceTrick('Butter Slide',BUTTER_PTS,'Smooth. Held it square.'); } }
  else if(across<0.25){ R.butterT=0; R.butterSaid=false; }
  if(R.surf!==0){
    if(across<0.05&&sIn===0&&Math.abs(R.slideVel)<0.8){ R.surfT+=dt;
      if(R.surfT>=SURF_SETTLE){ const n=Math.abs(R.surf); surfaceTrick(`Surface ${180*n}`,SURF_PTS[Math.min(n,SURF_PTS.length-1)],n%2===0?'All the way round, on the water':R.switchStance?'Riding switch now':'Back the right way round'); R.surf=0; } }
    else R.surfT=0; }
}
function surfaceTrick(name,pts,sub,air=false,book=name,goal=true){
  const paid=lineTrick(name,pts,air);
  SESSION.score+=paid; if(paid>SESSION.best){ SESSION.best=paid; SESSION.bestName=name; }
  bookLand(book); if(goal)goalHit(name==='Butter Slide'?'butter':'surf');
  showTrick(name,`+${paid}`,paid<pts?`${sub} · again ×${LINE.last}`:sub,false); updateSessionHUD();
  dailySurface(name);
}
function boardClear(){ R.commit=false; R.slide=R.slideVel=0; R.heel=0; R.catchT=0; R.surf=0; R.surfT=0; R.butterT=0; R.butterSaid=false; R.press=0; R.pressEnd=0; R.pressWas=0; }
function resetRider(){
  const p=pylonPos();
  R.state='riding'; R.on=-1; parkNoFeat(); R.drop=null; R.pos.set(0,0,p.z-Math.sqrt(ROPE_LEN*ROPE_LEN-PYLON_H*PYLON_H)); R.vel.set(0,0,BOAT_SPEED);
  R.steer=0; R.spin=R.flip=R.roll=0; R.spinVel=R.flipVel=R.rollVel=0; R.switchStance=false; R.travelYaw=0; R.boardYaw=0; boardClear(); R.reach=0;
  R.lipEdge=R.lipLoad=0; R.takeoffEdge=0; R.takeoffSwitch=false; R.lay=0; R.layOn=R.layArm=false; R.layHeld=0; lineBank();   // back behind the boat: what a line had earned is kept
  R.load=0; R.loading=false; R.popRequest=false; R.airT=0; R.vySurf=0; R.bailT=0; R.landComp=0; R.tension=0; R.overload=0; R.popArm=0; R.popT=0;
  clearGrabs();
  R.renderQuat.identity(); R.baseQuat.identity(); RAG.on=false;
  R.fw.set(0,G,0); poseParams.axis.copy(UP); poseParams.axisVel.set(0,0,0); cam.trauma=0;
}
// keep: a drop off a feature, the board left as it was (landed on again, it is as it was; no turn is made of it)
function takeoff(vy,popped,keep){
  if(R.on>=0)parkExit(true); else parkNoFeat();
  R.state='air'; R.airT=0; R.on=-1; PARK.by=R.pos.y; R.vel.y=vy; R.spin=R.flip=R.roll=0; R.spinVel=R.flipVel=R.rollVel=0; R.maxH=0;
  R.takeoffU=R.pos.x; R.takeoffWake=nearCrest(R.pos.x,boatZ-STERN_OFF-R.pos.z);
  R.takeoffYaw=R.travelYaw+(R.switchStance?Math.PI:0);
  // how it was done, for the name: the stance, and the edge held into the lip. And whether this is a takeoff a raley can
  // come off: a wake, a hard heelside edge, a loaded line (the handle decides, here or in the next moment: layStep)
  R.takeoffSwitch=R.switchStance; R.takeoffEdge=R.lipEdge>=EDGE_SAID?1:R.lipEdge<=-EDGE_SAID?-1:0;
  R.lay=0; R.layHeld=0; R.layOn=false; R.layArm=R.takeoffWake&&R.lipEdge>=RALEY_EDGE&&R.lipLoad>=RALEY_LOAD&&R.slide===0&&R.slideVel===0;
  R.baseQuat.copy(R.renderQuat); R.loading=false; R.load=0; R.popped=!!popped; R.spinArmed=R.steerIn===0;
  for(const k in R.L){ R.L[k]=0; R.charge[k]=0; R.chargeT[k]=0; } R.shape=0.3;
  R.rotPower=clamp(0.55+0.1*vy,0.6,1.15); // a bigger pop leaves more to turn with
  clearGrabs();
  // leaving the water with the board turned: the air starts from where the board is, turning as it was
  if(keep&&(R.slide!==0||R.slideVel!==0))R.drop={slide:R.slide,slideVel:R.slideVel,switchStance:R.switchStance}; else R.drop=null;
  if(!keep&&(R.slide!==0||R.slideVel!==0)){ const Lm=ROT.spin.Lmax*R.rotPower;
    R.spin=R.slide/DEG; R.baseQuat.premultiply(_slq.setFromAxisAngle(UP,-R.slide));
    R.L.spin=clamp(R.slideVel/DEG*lerp(ROT.spin.open,ROT.spin.tight,R.shape),-Lm,Lm); }
  boardClear();
  if(AC&&!keep){sprayBurst(R.pos,18,0.6);}
}
function stepRider(dt){
  const pyl=pylonPos();
  if(R.state==='bail'){
    R.bailT+=dt; ragStep(dt); R.pos.copy(RAG.com); R.vel.copy(RAG.vcom); // the camera follows the body
    if(R.bailT>2.6 && !fade.active){fadeOut(()=>resetRider());}
    return;
  }
  if(R.state==='riding'){
    edgeStep(dt);
    const vx=R.vel.x,vz=R.vel.z; const sp=Math.hypot(vx,vz);
    if(sp>0.5)R.travelYaw=Math.atan2(vx,vz);
    wakeCommit(); pressStep(dt); boardStep(dt); reachStep(dt);
    // the board points down the carve line plus its slide; turned across the flow the edge has less to turn it with
    const onF=R.on;   // on a feature (js/17-park.js): no keel and no wet drag under the board, the feature's friction instead
    const ss=Math.sin(R.slide), across=ss*ss;
    const yaw=R.travelYaw+(onF>=0?0:R.steer*EDGE_MAX*(1-across))+R.slide; R.boardYaw=yaw;
    const hx=Math.sin(yaw),hz=Math.cos(yaw),nx=Math.cos(yaw),nz=-Math.sin(yaw);
    const vlat=vx*nx+vz*nz;
    const grip=GRIP*(0.3+0.7*Math.abs(R.steer));
    const ap=Math.abs(R.press);
    const aLat=onF>=0?0:clamp(-grip*vlat,-A_MAX,A_MAX)*(1-(1-SLIDE_GRIP)*across)*(1-PRESS_GRIP*ap);   // the side force: less of it the further across, and with half the board out of the water
    R.vel.x+=nx*aLat*dt; R.vel.z+=nz*aLat*dt;
    const along=vx*hx+vz*hz; const dragA=onF>=0?0:DRAG*along*Math.abs(along)+(0.5+Math.abs(aLat)/EDGE_LD)*clamp(along*4,-1,1);
    R.vel.x-=hx*dragA*dt; R.vel.z-=hz*dragA*dt;
    const scrub=onF>=0?0:SCRUB*across+PRESS_DRAG*ap, ux=sp>0.5?vx/sp:0, uz=sp>0.5?vz/sp:0;   // and what it lost in grip it scrubs, against the way it is going; a pressed end ploughs a little too
    R.vel.x-=ux*scrub*dt; R.vel.z-=uz*scrub*dt;
    if(onF>=0)parkSlide(dt,sp);
    // Which edge the weight is on, toward the board's +x side of the line (R.heel: on the heel edge, 1 all of it): the
    // lean that was built, and sliding, some of it kept on the trailing edge unasked. Too much on the edge that leads,
    // for too long, and it digs in: the board stops and the rider goes on over it.
    const lean=R.steer*slideLean(R.slide)-clamp(vlat/2,-1,1)*SLIDE_TRAIL*across;
    R.heel=R.switchStance?-lean:lean;
    // the edge and the line as they were held into the wake: each a peak that fades, read at the lip (takeoff)
    R.lipEdge=Math.abs(R.heel)>=Math.abs(R.lipEdge)?R.heel:moveToward(R.lipEdge,R.heel,EDGE_FADE*dt);
    const catching=across>0.5&&Math.abs(vlat)>CATCH_SPEED&&lean*vlat>CATCH_LEAN*Math.abs(vlat);
    R.catchT=catching?R.catchT+dt:Math.max(0,R.catchT-2*dt);
    applyRope(pyl,dt); R.vel.y=0; R.pos.x+=R.vel.x*dt; R.pos.z+=R.vel.z*dt;
    R.lipLoad=Math.max(R.tension/(RIDER_M*G),R.lipLoad-LOAD_FADE*dt);
    if(LINE.t>0||GOAL.sw>=0)sessionStep(dt);
    if(R.loading)R.load=Math.min(1,R.load+dt/0.7);
    // a feature here, or just ahead (js/17-park.js): onto it from the water, along it, and its height and normal for the water's.
    // Where there is none this is the water, step for step as it was.
    const near=PARK.on&&(onF>=0||parkNear(R.pos.x,R.pos.z));
    let pf=-1; if(near){ pf=parkContact(yaw); if(pf===-9)return; }
    const hNow=pf>=0?PQ.h:waterAt(R.pos.x,R.pos.z,boatZ,simTime);
    const hNext=near?parkSurf(R.pos.x+R.vel.x*dt,R.pos.z+R.vel.z*dt,yaw,boatZ+BOAT_SPEED*dt,simTime+dt)
      :waterAt(R.pos.x+R.vel.x*dt,R.pos.z+R.vel.z*dt,boatZ+BOAT_SPEED*dt,simTime+dt);
    const vyS=(hNext-hNow)/dt; const aReq=(vyS-R.vySurf)/dt; const vyUp=R.vySurf; R.vySurf=vyS;
    if(pf>=0)parkTrack(dt,yaw);
    R.pos.y=hNow; if(pf>=0)R.nrm.set(PQ.nx,PQ.ny,PQ.nz); else surfaceNormal(R.pos.x,R.pos.z,boatZ,simTime,R.nrm);
    // force the water puts on the board, per kg: grip, drag and support (including the shove up a wake face).
    // For the rider to balance, their centre of mass has to sit on this line, so the pose leans along it.
    _fw.set(nx*aLat-hx*dragA-ux*scrub, G+clamp(aReq,-G,3*G), nz*aLat-hz*dragA-uz*scrub); R.fw.lerp(_fw,1-Math.exp(-dt/0.06));
    R.landComp=Math.max(0,R.landComp-dt*2.2);
    // Pop: let go on the way up a wake and the legs extend through the lip, adding 0.5-2.25 m/s for the next
    // ~0.35 s; let go on flat water and it's an ollie. The wake does most of the lifting: when the surface
    // drops away faster than gravity (the lip), the board leaves with the speed it had going up the ramp.
    R.popT=Math.max(0,R.popT-dt);
    if(R.popRequest){ R.popRequest=false;
      if(vyS>0.8){ R.popArm=0.5+1.75*R.load; R.popT=0.35; R.load=0; }
      else { takeoff(Math.max(vyS,0)+1.6+1.4*R.load,true); R.load=0; } }
    // A committed rider (loading, or popping) stands tall and keeps all of the ramp's lift; a relaxed one soaks it up.
    // Unless they're popping, it takes a real lip (3-4.7 m/s up at the top) to throw them: the ripples behind a wake, the
    // prop-wash boil and the chop together can give 1.5-2.1 m/s, which a rider standing tall still rides over.
    if(R.state==='riding' && pf<0 && vyUp>(R.popT>0?1.5:2.2) && aReq<-G){
      const pop=R.popT>0?R.popArm:0, vy=vyUp-((R.loading||pop>0)?0:ABSORB)+pop;
      if(vy>0.8){ takeoff(vy,pop>0); R.popT=0; } }
    // Off a feature it is the edge that throws the rider (a lip, an end's drop, a side), and with all the speed it came up
    // with: nothing is soaked up. Too slow to throw it (under what a wake takes), or off a side, is a drop: the board as it was.
    if(R.state==='riding' && pf>=0 && hNow-hNext>PARK_DROP){
      const pop=R.popT>0?R.popArm:0, vy=Math.max(vyUp,0)+pop, jump=vyUp>2.2||pop>0;
      takeoff(vy,pop>0,!jump); R.popT=0; }
    if(R.state==='riding' && R.catchT>CATCH_TIME){   // thrown downstream: over the toes onto the face, over the heels onto the back
      const down=vlat>0?CATCH_THROW:-CATCH_THROW; bail(`Caught your ${R.heel>0?'heel':'toe'} edge`,V3(nx*down,-CATCH_SLAM,nz*down),_impact.copy(R.vel).multiplyScalar(CATCH_KEEP)); return; }
    if(R.state==='riding' && R.overload>0.05) bail('Lost the handle');
    return;
  }
  if(R.state==='air'){
    R.airT+=dt; R.vel.y-=G*dt; reachStep(dt); applyRope(pyl,dt); R.pos.addScaledVector(R.vel,dt);
    if(R.layArm||R.layOn)layStep(dt);
    if(R.overload>0.05){ bail('Lost the handle'); return; }
    const sp=Math.hypot(R.vel.x,R.vel.z); if(sp>0.5)R.travelYaw=Math.atan2(R.vel.x,R.vel.z);
    const hGround=waterAt(R.pos.x,R.pos.z,boatZ,simTime);
    R.maxH=Math.max(R.maxH,R.pos.y-hGround);
    // predicted time to splashdown: in the last moment the rider can square up a little, no more
    const vy=R.vel.y,dy=Math.max(0,R.pos.y-hGround); const tLand=(vy+Math.sqrt(vy*vy+2*G*dy))/G;
    if(R.steerIn===0)R.spinArmed=true; // edging into the wake doesn't count as a spin: go through neutral first
    let tuck=false, open=false, charging=false;
    for(const [k,inp] of [['spin',R.spinArmed?R.steerIn:0],['flip',R.flipIn],['roll',R.rollIn]]){
      const c=ROT[k], Lmax=c.Lmax*R.rotPower;
      // winding a rotation in at the lip: starts in the takeoff window, lasts as long as it's held, up to CHARGE_TIME
      if(inp!==0 && R.charge[k]===0 && R.airT<TAKEOFF_WINDOW){ R.charge[k]=1; R.chargeDir[k]=Math.sign(inp); R.chargeT[k]=0; }
      if(R.charge[k]===1 && Math.sign(inp)===R.chargeDir[k] && R.chargeT[k]<CHARGE_TIME){
        charging=true; R.chargeT[k]+=dt; R.L[k]=clamp(R.L[k]+inp*Lmax/CHARGE_TIME*dt,-Lmax,Lmax);
      } else {
        if(R.charge[k]===1)R.charge[k]=2; // let go: the rotation is set
        if(inp!==0 && R.L[k]!==0){ if(Math.sign(inp)===Math.sign(R.L[k]))tuck=true; else open=true; }
      }
    }
    const grabbing=!!R.grab.name;
    R.shape=damp(R.shape, charging?0.5 : tuck?1 : grabbing?0.8 : open?0 : 0.3, 7, dt);
    for(const k of ['spin','flip','roll']){
      const c=ROT[k], vel=R.L[k]/lerp(c.open,c.tight,R.shape); let ang=R[k]+vel*dt;
      if(tLand<0.3){ const err=Math.round(ang/c.period)*c.period-ang; if(Math.abs(err)<ASSIST_MAX)ang+=err*(1-Math.exp(-5*dt)); }
      R[k]=ang; R[k+'Vel']=vel;
    }
    // one grab at a time: its clock runs while the button is held and back (faster) once it's let go; the next grab can
    // start once the hand is back on the handle
    const gr=R.grab;
    if(!gr.name&&!R.layOn)for(const k in R.grabHeld)if(R.grabHeld[k]){ gr.name=k; break; }   // (laid out, both hands are on the handle)
    if(gr.name){ const k=gr.name;
      gr.t=R.grabHeld[k]?Math.min(GRAB_FULL,gr.t+dt):gr.t-GRAB_BACK*dt;
      if(gr.t>=GRAB_CATCH)R.grabs[k]+=dt; R.grabTop[k]=Math.max(R.grabTop[k],gr.t);
      if(gr.t<=0){ gr.name=null; gr.t=0; } }
    // where the board really is: the body turns about its centre of mass, so a trick swings the board round it
    airQuat(_aq); riderOrigin(_aq,_brd);
    // an invert that comes round short (or long) puts the head or back in before the board
    if(R.airT>0.15 && (Math.abs(R.flip)>45||Math.abs(R.roll)>45)){
      const com=_ax2.set(0,COM_H,0).applyQuaternion(R.baseQuat).add(R.pos);
      _ax1.set(0,lerp(0.72,0.45,R.shape),0).applyQuaternion(_aq).add(com); // the head, closer in when tucked
      if(_ax1.y<waterAt(_ax1.x,_ax1.z,boatZ,simTime) || com.y-0.15<waterAt(com.x,com.z,boatZ,simTime)){ headFirst(); return; }
    }
    const hBoard=waterAt(_brd.x,_brd.z,boatZ,simTime);
    if(PARK.on&&parkNear(_brd.x,_brd.z)){   // a feature under the board: down on top of it, or into its side
      const lf=parkAirLand(hBoard); if(lf===-9)return;
      if(lf>=0){ R.pos.copy(_brd); land(PQ.h,lf); return; } }
    if(R.airT>0.08 && _brd.y<=hBoard && R.vel.y<0){ R.pos.copy(_brd); land(hBoard); } // back on the water where the board is
    PARK.by=_brd.y;
  }
}
const _aq=new THREE.Quaternion(), _slq=new THREE.Quaternion(), _ax1=V3(), _ax2=V3(), _brd=V3();
// The raley. R.layArm: this takeoff can be one. The handle let out by the lip, or in the first moment of the air, makes
// it one (R.layOn), unless a flip or a roll has been thrown instead. R.lay is how far the body is laid out, 0..1: out
// while the handle is held out (and for the first RALEY_HOLD s of the air regardless), then back under; pulling the
// handle in brings it under at once. R.layHeld is how long it was fully out. A pose and a clock: nothing here moves the
// rider (js/12-visuals.js and js/08-rider.js show it; land() judges it).
function layStep(dt){
  if(!R.layOn){
    if(R.airT>RALEY_WINDOW||R.L.flip!==0||R.L.roll!==0||R.grab.name){ R.layArm=false; return; }
    if(R.reach>-RALEY_REACH)return;
    R.layOn=true; R.layArm=false;
  }
  const out=R.handleIn<0||(R.airT<RALEY_HOLD&&R.handleIn<=0);
  R.lay=out?Math.min(1,R.lay+dt/RALEY_OUT):Math.max(0,R.lay-dt/RALEY_IN);
  if(R.lay>=1)R.layHeld+=dt;
}
const overUnder=(a,n)=>n===0||Math.abs(a)<Math.abs(n)?'Under':'Over'; // nearest whole turn is none: it never got round
function headFirst(){
  const flipN=Math.round(R.flip/360)*360, rollN=Math.round(R.roll/360)*360;
  const reason=Math.abs(R.flip-flipN)>=Math.abs(R.roll-rollN)
    ? `${overUnder(R.flip,flipN)}-rotated the ${R.flip<0?'backroll':'front roll'}`
    : `${overUnder(R.roll,rollN)}-rotated the ${R.roll<0?'tantrum':'front flip'}`;
  R.lastLanding=null; bail(reason,null,_impact.copy(R.vel));
}
const SPIN_PTS={180:150,360:450,540:900,720:1600,900:2600,1080:4000,1260:6000};
const _ln=V3(), _toe=V3(), _impact=V3(), _low=V3(), _lq=new THREE.Quaternion();
// lf: the feature landed on (js/17-park.js), -1 the water. A feature is still, so its normal is read against the rider's own
// speed; the water's wake travels with the boat.
function land(h,lf=-1){
  _impact.copy(R.vel);
  // a grab still on at touchdown: let go but not quite back is a late release; still tweaked, the board lands crooked and
  // catches on its low side
  const grab=R.grab.name, late=!!grab&&R.grab.t>GRAB_CATCH, crooked=!!grab&&grabStretch(R.grab.t)>0.5;
  if(crooked){ _low.set(0,1,0).applyQuaternion(grabQuat(grab,grabTweak(R.grab.t),_lq)).applyQuaternion(R.quat); _low.y=0;
    if(_low.lengthSq()<1e-4)_low.set(R.vel.x,0,R.vel.z); _low.normalize(); }
  R.grab.name=null; R.grab.t=0;
  // speed into the water surface, measured against the wake (it travels with the boat): a downslope landing is soft
  let vn;
  if(lf>=0){ _ln.set(PQ.nx,PQ.ny,PQ.nz); vn=Math.max(0,-(R.vel.x*_ln.x+R.vel.y*_ln.y+R.vel.z*_ln.z)); }
  else { surfaceNormal(R.pos.x,R.pos.z,boatZ,simTime,_ln);
    vn=Math.max(0,-(R.vel.x*_ln.x+R.vel.y*_ln.y+(R.vel.z-BOAT_SPEED)*_ln.z)); }
  R.pos.y=h; R.vel.y=0;
  cam.trauma=Math.min(1,cam.trauma+clamp((vn-2)/5,0,1)*0.8);
  // board angle: off the flight path (spin) and off flat (flips, rolls), from the nearest whole rotation
  const spinN=Math.round(R.spin/180)*180, spinErr=Math.abs(R.spin-spinN);
  const flipN=Math.round(R.flip/360)*360, flipErr=Math.abs(R.flip-flipN);
  const rollN=Math.round(R.roll/360)*360, rollErr=Math.abs(R.roll-rollN);
  const d=boatZ-STERN_OFF-R.pos.z, u=R.pos.x, xc=crestX(d);
  const inside=Math.abs(u)<xc-0.4;
  R.lastLanding={vn,spinErr,flipErr,rollErr,inside}; replayEvent(RPV_LAND,vn,0);
  // which edge leads: the board slides toward its toe side or its heel side
  _toe.set(FACING,0,0).applyQuaternion(R.quat); _toe.y=0; _toe.normalize();
  const toeLeads=R.vel.x*_toe.x+R.vel.z*_toe.z>0;
  let fail=null, fall=null;
  const short=overUnder;
  if(R.lay>RALEY_LAND){ fail='Still laid out at the water'; fall=V3(R.vel.x,0,R.vel.z).normalize(); }   // a raley never pulled back under: flat on the front
  else if(flipErr>60){ fail=`${short(R.flip,flipN)}-rotated the ${R.flip<0?'backroll':'front roll'}`; fall=V3(R.vel.x,0,R.vel.z).normalize(); }
  else if(rollErr>60){ fail=`${short(R.roll,rollN)}-rotated the ${R.roll<0?'tantrum':'front flip'}`; fall=V3().copy(_toe).multiplyScalar(toeLeads?1:-1); }
  else if(spinErr>45){
    fail=`${short(R.spin,spinN)}-rotated: caught your ${toeLeads?'toe':'heel'} edge`;
    fall=V3().copy(_toe).multiplyScalar(toeLeads?1:-1); // a toe edge throws you on your face, a heel edge onto your back
  }
  else if(lf>=0&&vn>PARK_CASE[parkFeat(lf).kind]){ const k=parkFeat(lf).kind; fail=k==='kicker'?'Cased the kicker':`Slammed the ${k}`; fall=V3(R.vel.x,0,R.vel.z).normalize(); }
  else if(lf<0&&vn>7.5){ fail=inside?'Cased the second wake':'Too much heat into the flats'; fall=V3(R.vel.x,0,R.vel.z).normalize(); }
  else if(crooked){ fail=`Held the ${grab.toLowerCase()} into the landing`; fall=V3().copy(_low); }
  const halfTurns=Math.round(R.spin/180);
  if(fail){ bail(fail,fall,_impact); return; }
  if(halfTurns%2!==0)R.switchStance=!R.switchStance;
  R.state='riding'; R.on=lf; R.steer=0; R.vySurf=0; R.landComp=clamp(vn/6,0.15,1); R.wet=Math.max(R.wet,clamp(vn/8,0.25,0.6));
  // a hard or sideways landing scrubs speed
  const scrub=(1-0.06*Math.max(0,vn-5))*(spinErr>22?0.8:1);
  R.vel.x*=scrub; R.vel.z=BOAT_SPEED+(R.vel.z-BOAT_SPEED)*scrub;
  R.boardYaw=R.travelYaw;
  if(R.drop){ if(R.airT<0.9&&Math.abs(R.spin)<20&&Math.abs(R.flip)<20&&Math.abs(R.roll)<20){ R.slide=R.drop.slide; R.slideVel=R.drop.slideVel; R.switchStance=R.drop.switchStance; } R.drop=null; }   // a drop off a feature keeps the board as it was
  if(lf>=0)parkLandOn(lf,R.vel.x*parkFeat(lf).cs-R.vel.z*parkFeat(lf).sn); else parkLandWater();
  if(lf<0){
  if(AC)playSplash(clamp(vn/6,0.25,1)*0.9);
  sprayBurst(R.pos,24+vn*8,clamp(0.45+vn*0.12,0.5,1.35));   // a soft landing slaps, a hard one throws a crown
  }
  const lay=R.layOn&&R.layHeld>0; R.lay=0; R.layOn=false; R.lipEdge=0; R.lipLoad=0;   // a raley is one that got all the way out
  if(R.airT<0.28 && spinN===0 && flipN===0 && rollN===0)return; // small bump, no callout
  scoreTrick({spin:spinN,flip:flipN,roll:rollN,spinErr,flipErr,rollErr,vn,inside,halfTurns,late,lay,on:lf});
}
// ---------- the trick book ----------
// Every named trick, each with the rotation it means: f whole backrolls (-) or front rolls (+), r whole tantrums (-) or
// front flips (+), s half turns of spin, frontside (+) or backside (-), lay a raley's layout; edge the approach the name
// belongs to (1 heelside, -1 toeside); own: the name is that approach's alone, so off the other edge the trick is called
// by what it is built from. Anything not here is called that way too: the invert, then the spin ("Front Flip BS 360"), a
// half turn as riders say it ("to Revert" frontside, "to Blind" backside, the handle behind). how: what the hands do,
// as keys into HOW (js/16-main.js), for the trick list. fam is the list's heading. Names are wakeboarding's own; the
// ones that need a move the game does not have (wrapped starts, a handle pass thrown by hand) are not here.
const BOOK=[
  {name:'Ollie',fam:'Airs',how:'ollie'},
  {name:'Wake Jump',fam:'Airs',how:'heel pop'},
  {name:'Wake to Wake',fam:'Airs',how:'heel6 pop'},
  {name:'Melon',fam:'Grabs',how:'air gMelon'},{name:'Indy',fam:'Grabs',how:'air gIndy'},{name:'Nose',fam:'Grabs',how:'air gNose'},{name:'Tail',fam:'Grabs',how:'air gTail'},
  {name:'FS 180',fam:'Spins',f:0,r:0,s:1,edge:1,how:'heel pop fs tap'},
  {name:'BS 180',fam:'Spins',f:0,r:0,s:-1,edge:1,how:'heel pop bs tap'},
  {name:'FS 360',fam:'Spins',f:0,r:0,s:2,edge:1,how:'heel pop fs wind open'},
  {name:'BS 360',fam:'Spins',f:0,r:0,s:-2,edge:1,how:'heel pop bs wind open'},
  {name:'FS 540',fam:'Spins',f:0,r:0,s:3,edge:1,how:'heel pop fs wind tuck'},
  {name:'BS 540',fam:'Spins',f:0,r:0,s:-3,edge:1,how:'heel pop bs wind tuck'},
  {name:'Backroll',fam:'Rolls',f:-1,r:0,s:0,edge:1,how:'heel pop backroll'},
  {name:'Roll to Revert',fam:'Rolls',f:-1,r:0,s:1,edge:1,how:'heel pop backroll fs half'},
  {name:'Roll to Blind',fam:'Rolls',f:-1,r:0,s:-1,edge:1,how:'heel pop backroll bs half'},
  {name:'Mobe',fam:'Rolls',f:-1,r:0,s:2,edge:1,own:true,how:'heel pop backroll fs full'},
  {name:'Front Roll',fam:'Rolls',f:1,r:0,s:0,edge:-1,how:'toe pop frontroll'},
  {name:'Scarecrow',fam:'Rolls',f:1,r:0,s:1,edge:-1,own:true,how:'toe pop frontroll fs half'},
  {name:'Tantrum',fam:'Flips',f:0,r:-1,s:0,edge:1,how:'heel pop tantrum'},
  {name:'Tantrum to Blind',fam:'Flips',f:0,r:-1,s:-1,edge:1,how:'heel pop tantrum bs half'},
  {name:'Whirlybird',fam:'Flips',f:0,r:-1,s:-2,edge:1,own:true,how:'heel pop tantrum bs full'},
  {name:'Front Flip',fam:'Flips',f:0,r:1,s:0,edge:-1,how:'toe pop frontflip'},
  {name:'Raley',fam:'Raley',f:0,r:0,s:0,lay:true,edge:1,own:true,how:'hard out under'},
  {name:'Krypt',fam:'Raley',f:0,r:0,s:1,lay:true,edge:1,own:true,how:'hard out fs tap under'},
  {name:'S-Bend',fam:'Raley',f:0,r:0,s:-2,lay:true,edge:1,own:true,how:'hard out bs wind under'},
  {name:'Surface 180',fam:'Surface',how:'slide'},
  {name:'Surface 360',fam:'Surface',how:'slide2'},
  {name:'Butter Slide',fam:'Surface',how:'butter'},
  {name:'50-50',fam:'Park',how:'park5050'},{name:'Boardslide',fam:'Park',how:'parkboard'},{name:'Lipslide',fam:'Park',how:'parklip'},
  {name:'Nose Press',fam:'Park',how:'parknose'},{name:'Tail Press',fam:'Park',how:'parktail'},
  {name:'Transfer',fam:'Park',how:'parktransfer'},{name:'Gap',fam:'Park',how:'parkgap'},
];
const INVERT_F=['Backroll','Front Roll'], INVERT_R=['Tantrum','Front Flip'];
// The name of a rotation: f, r, s and lay as BOOK has them, sw riding switch at the lip, edge the approach (1 heelside,
// -1 toeside, 0 flat), wake 0 off the flat, 1 off a wake, 2 wake to wake (it names an air with no rotation in it).
// Switch first, then the approach where it is not the trick's usual one, then the trick. Called as a trick lands and,
// for the counter, while it turns: NAMED keeps the last answer, so asking again for the same thing makes nothing.
const NAMED={key:-1,name:'',base:''};
function trickName(f,r,s,lay,sw,edge,wake){
  const key=(((f+4)*9+(r+4))*32+(s+16))*72+(lay?36:0)+(sw?18:0)+(edge+1)*6+wake;
  if(key===NAMED.key)return NAMED.name;
  let base=null, usual=1, own=false;
  if(f===0&&r===0&&s===0&&!lay)base=wake===2?'Wake to Wake':wake===1?'Wake Jump':'Ollie';
  else for(let i=0;i<BOOK.length;i++){ const b=BOOK[i]; if(b.f===f&&b.r===r&&b.s===s&&!!b.lay===lay){ base=b.name; usual=b.edge; own=!!b.own; break; } }
  if(base===null||(own&&edge!==0&&edge!==usual)){
    // built: the invert (or two), then the spin
    const a=Math.abs(s), dir=s>0?'FS':'BS';
    usual=(f>0||r>0)&&!(f<0||r<0)?-1:1;
    base=lay?'Raley':'';
    if(f!==0)base+=(base?' ':'')+(Math.abs(f)>1?'Double ':'')+INVERT_F[f<0?0:1];
    if(r!==0)base+=(base?' ':'')+(Math.abs(r)>1?'Double ':'')+INVERT_R[r<0?0:1];
    if(a!==0)base+=base===''?`${dir} ${180*a}`:a===1?(s>0?' to Revert':' to Blind'):` ${dir} ${180*a}`;
  }
  const said=edge!==0&&edge!==usual&&!(wake===0&&f===0&&r===0&&s===0);   // (an ollie is off the flat: no edge to name)
  NAMED.key=key; NAMED.base=base;
  return NAMED.name=(sw?'Switch ':'')+(said?(edge>0?'Heelside ':'Toeside '):'')+base;
}
// ---------- lines ----------
// See LINE_WINDOW (js/01-core.js). LINE.t: seconds of riding left to land the next; links: different tricks in it; pot:
// the points its tricks have paid; mult: what the links make it worth. Its bonus is pot x (mult - 1), held until it
// lapses. names and counts: what is in it and how often, written in place.
const LINE={t:0,n:0,links:0,mult:1,pot:0,surf:0,last:1,names:new Array(24).fill(''),counts:new Int8Array(24),said:'',saidT:0};
const lineBonus=()=>Math.round(LINE.pot*(LINE.mult-1)/10)*10;
// a trick lands: what it pays (less for one already in the line), and what that does to the line
function lineTrick(name,pts,air){
  const L=LINE; L.last=1;
  if(!air&&L.links===0)return pts;                       // a surface move starts nothing
  let i=0; while(i<L.n&&L.names[i]!==name)i++;
  if(i===L.n){ if(L.n<L.names.length){ L.names[i]=name; L.counts[i]=0; L.n++; } else i=L.n-1; }
  const again=L.counts[i]; if(L.counts[i]<100)L.counts[i]++;
  L.last=LINE_REPEAT[Math.min(again,LINE_REPEAT.length-1)];
  const paid=again===0?pts:Math.max(10,Math.round(pts*L.last/10)*10);
  if(air){ if(again===0){ L.links++; L.mult=LINE_MULT[Math.min(L.links,LINE_MULT.length-1)]; } L.t=LINE_WINDOW; L.surf=0; if(L.links>=3)goalHit('line3'); }
  else if(L.surf<LINE_SURF_MAX&&L.t<LINE_SURF){ L.surf++; L.t=LINE_SURF; }
  L.pot+=paid; lineHUD();
  return paid;
}
function lineClear(){ const L=LINE; L.t=0; L.n=0; L.links=0; L.mult=1; L.pot=0; L.surf=0; }
// it lapsed (or the rider was put back behind the boat): the bonus goes on the score
function lineBank(){
  if(LINE.links===0&&LINE.pot===0){ LINE.t=0; return; }
  const b=lineBonus(), links=LINE.links, mult=LINE.mult; lineClear();
  if(b>0){ SESSION.score+=b; lineSay(`${links} trick line ×${mult} · +${b.toLocaleString()} banked`); updateSessionHUD(); }
  dailyBank(links,mult,b);
  lineHUD();
}
function lineFall(){ const b=lineBonus(); lineClear(); if(b>0)lineSay(`Line lost · ${b.toLocaleString()} gone`); lineHUD(); }
// ---------- session goals ----------
// Three at a time, from this list in order; each is ticked once, said, and its place taken by the next. No clock on
// any of them and nothing lost by ignoring them. GOAL.on: the three in play (an index, or -1 once the list is done).
const GOALS=[
  {id:'w2w',say:'Clear both wakes'},
  {id:'grab',say:'Hold a grab for a second'},
  {id:'spin',say:'Land a spin'},
  {id:'line3',say:'Link a three trick line'},
  {id:'switch',say:'Ride switch for ten seconds'},
  {id:'butter',say:'Hold a butter slide'},
  {id:'invert',say:'Land an invert'},
  {id:'toe',say:'Land a trick off your toes'},
  {id:'tweak',say:'Tweak a grab'},
  {id:'sw',say:'Land a trick riding switch'},
  {id:'surf',say:'Spin a surface 180'},
  {id:'raley',say:'Land a raley'},
  {id:'big',say:'Land one trick worth 2,000'},
];
const GOAL={on:[0,1,2],next:3,done:0,sw:0};
function goalHit(id){
  for(let i=0;i<3;i++){ const g=GOAL.on[i]; if(g<0||GOALS[g].id!==id)continue;
    GOAL.done++; GOAL.on[i]=GOAL.next<GOALS.length?GOAL.next++:-1;
    goalSay(GOALS[g].say,GOAL.on[i]<0?null:GOALS[GOAL.on[i]].say); return true; }
  return false;
}
// while riding, and only while there is something to count: the line's clock, and the time spent riding switch
function sessionStep(dt){
  if(LINE.t>0){ LINE.t-=dt; if(LINE.t<=0)lineBank(); }
  if(GOAL.sw>=0){ if(!R.switchStance)GOAL.sw=0; else if((GOAL.sw+=dt)>=GOAL_SWITCH)GOAL.sw=goalHit('switch')?-1:GOAL_SWITCH; }   // (if that goal is not up yet, it waits)
}
// ---------- what has been landed on this device ----------
const BOOK_KEY='tyc-book', LANDED={};
function bookLoad(){ for(const k in LANDED)delete LANDED[k]; try{ const a=JSON.parse(localStorage.getItem(BOOK_KEY)||'[]'); if(Array.isArray(a))for(const n of a)if(typeof n==='string')LANDED[n]=true; }catch(_){} }
function bookLand(name){ if(LANDED[name])return; LANDED[name]=true; try{ localStorage.setItem(BOOK_KEY,JSON.stringify(Object.keys(LANDED))); }catch(_){} }
bookLoad();
const GRAB_ORDER=['Melon','Indy','Nose','Tail'];
function scoreTrick(t){
  let pts=50, name='', grabbed=false, tweak=false; const wake=R.takeoffWake, w2w=wake && wakeToWake(R.takeoffU,R.pos.x,boatZ-STERN_OFF-R.pos.z);
  // a grab counts once the hand is on the board and pays for every second it stays there; the full tweak pays more
  let held=0;
  for(let i=0;i<4;i++){ const k=GRAB_ORDER[i]; if(R.grabTop[k]<GRAB_CATCH)continue;
    const tweaked=R.grabTop[k]>=GRAB_FULL; name+=(name?' ':'')+(tweaked?`Tweaked ${k}`:k); pts+=100+300*R.grabs[k]+(tweaked?150:0); held+=R.grabs[k];
    grabbed=true; tweak=tweak||tweaked; bookLand(k); }
  const sw=R.takeoffSwitch, f=t.flip/360, r=t.roll/360, s=(sw?-1:1)*t.spin/180, sAbs=Math.abs(t.spin), plain=f===0&&r===0&&s===0&&!t.lay;
  // the name: wake to wake, switch, the approach if it is not the usual one, any grabs, then the trick
  const said=trickName(f,r,s,!!t.lay,sw,R.takeoffEdge,w2w?2:wake?1:0), base=NAMED.base, lead=said.slice(0,said.length-base.length);
  name=plain&&grabbed?lead+name:lead+(name?name+' ':'')+base;
  const key=name;   // what a line knows it by
  if(FS.exitName&&simTime-FS.exitT<2.5){ name=`${FS.exitName} to ${name}`; }   // off a slide into the air: the slide's name leads (it has been paid)
  FS.exitName='';
  if(t.on>=0)name+=` onto the ${parkFeat(t.on).kind}`;
  if(w2w&&!(plain&&!grabbed))name='W2W '+name;
  pts += SPIN_PTS[sAbs]||0;
  pts += (Math.abs(t.flip)/360)*650 + (Math.abs(t.roll)/360)*650 + (t.flip&&t.roll?400:0);
  if(t.lay)pts += RALEY_PTS + RALEY_STYLE*R.layHeld;
  pts += R.airT*120 + R.maxH*60;
  let mult=1, sub=[];
  if(w2w){mult*=1.5;sub.push('wake to wake ×1.5');}
  const err=Math.max(t.spinErr,t.flipErr,t.rollErr);
  if(err<14){mult*=1.25;sub.push('clean landing ×1.25');} else if(err>32){mult*=0.7;sub.push('sketchy landing ×0.7');}
  if(t.vn>5){mult*=0.85;sub.push('heavy landing ×0.85');}
  if(t.late){mult*=0.8;sub.push('late release ×0.8');}
  if(R.popped && R.takeoffWake){mult*=1.1;sub.push('popped the lip');}
  if(t.on>=0){mult*=1.2;sub.push('landed on it ×1.2');}
  pts=Math.round(pts*mult/10)*10;
  // the line: the same trick again inside one pays less, and the callout says what the line is worth so far
  const paid=lineTrick(key,pts,true);
  if(paid<pts)sub.push(`again ×${LINE.last}`);
  if(LINE.links>1)sub.push(`line ×${LINE.mult}`);
  sub.push(`${R.airT.toFixed(2)} s air · ${R.maxH.toFixed(1)} m${held?` · ${held.toFixed(2)} s grabbed`:''}${t.lay?` · ${R.layHeld.toFixed(2)} s laid out`:''}`);
  SESSION.score+=paid;
  if(paid>SESSION.best){SESSION.best=paid;SESSION.bestName=name;}
  bookLand(base);
  if(w2w)goalHit('w2w'); if(held>=GOAL_GRAB)goalHit('grab'); if(tweak)goalHit('tweak'); if(s!==0&&f===0&&r===0&&!t.lay)goalHit('spin'); if(f!==0||r!==0)goalHit('invert');
  if(t.lay)goalHit('raley'); if(sw)goalHit('sw'); if(R.takeoffEdge<0&&wake)goalHit('toe'); if(paid>=GOAL_BIG)goalHit('big');
  showTrick(name,`+${paid.toLocaleString()}`,sub.join(' · '),false);
  dailyTrick(name,paid,Math.abs(f),Math.abs(r),sAbs,!!t.lay,!!sw,!!w2w,held,tweak,err<14,R.airT,R.maxH);   // today's challenge (js/21-daily.js) hears it
  updateSessionHUD();
}
function bail(reason,fall,vel){
  ragStart(fall,vel||R.vel,reason); // the ragdoll takes over from the pose, with the rider's speed and spin
  R.grab.name=null; R.grab.t=0;
  R.state='bail'; R.on=-1; parkNoFeat(); R.bailT=0; R.wet=1; boardClear(); R.reach=0; R.layOn=R.layArm=false; lineFall(); SESSION.falls++; cam.trauma=Math.min(1,cam.trauma+0.6); R.tension=0; R.overload=0;
  sprayBurst(R.pos,40,1.0); if(AC)playSplash(1.0);
  showTrick(reason,'','No Risk, No Story. The boat\'s coming round.',true);
  dailyFall();
  updateSessionHUD();
}
// a landing or a slam: droplets, a crown of torn sheets thrown out and up, and a puff of mist
function sprayBurst(p,n,power){
  // the slap: a skirt of fine drops low and fast out of the board's sides; the crown: a ring of drops and torn
  // sheets thrown up and out from round the board, higher the harder it came down; then mist where it falls
  const k=spray.rate, rnd=Math.random, P2=Math.PI*2, vf=BOAT_SPEED*0.75;
  for(let i=0,m=Math.round(n*3*k);i<m;i++){const a=rnd()*P2,r=0.35+0.45*rnd(),o=(1.5+3.5*rnd())*power;
    spray.emit(p.x+Math.cos(a)*r,p.y+0.04,p.z+Math.sin(a)*r*1.3,Math.cos(a)*o,(0.4+1.4*rnd())*power,vf+Math.sin(a)*o,0.3+0.4*rnd(),0.008+0.012*rnd()*rnd(),SPRAY_DROP);}
  for(let i=0,m=Math.round(n*7*k);i<m;i++){const a=rnd()*P2,r=0.45+0.35*rnd(),o=(0.8+2.4*rnd())*power;
    spray.emit(p.x+Math.cos(a)*r,p.y+0.05,p.z+Math.sin(a)*r*1.3,Math.cos(a)*o,(2.0+4.6*Math.pow(rnd(),0.6))*power,vf+Math.sin(a)*o,0.6+0.6*rnd(),0.009+0.018*rnd()*rnd(),SPRAY_DROP);}
  for(let i=0,m=Math.round(n*1.4*k);i<m;i++){const a=rnd()*P2,o=(1.2+2.2*rnd())*power;
    spray.emit(p.x+Math.cos(a)*0.55,p.y+0.05,p.z+Math.sin(a)*0.7,Math.cos(a)*o,(1.8+3.2*rnd())*power,vf+Math.sin(a)*o,0.5+0.4*rnd(),0.07+0.13*rnd(),SPRAY_SHEET);}
  for(let i=0,m=Math.round(n*0.2*k);i<m;i++){const a=rnd()*P2;
    spray.emit(p.x+Math.cos(a)*0.7,p.y+0.3,p.z+Math.sin(a)*0.7,Math.cos(a)*1.2*power,0.5+0.8*rnd()*power,BOAT_SPEED*0.5,1.5+rnd(),0.6+0.8*rnd(),SPRAY_MIST);}
  lensSpray(p,n,power);   // and some of it on the camera's glass, if the camera is close
}
