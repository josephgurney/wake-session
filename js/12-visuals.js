// Visuals per frame: the rider's pose and rope, spray emitters, the boat.
'use strict';

// ---------- visuals per frame ----------
const _tiltQ=new THREE.Quaternion(),_yawQ=new THREE.Quaternion(),_tmpQ=new THREE.Quaternion(),_e=new THREE.Euler();
const handleW=V3(),handleAxisW=V3(),_v=V3(),_v2=V3(),_invQ=new THREE.Quaternion(),_layQ=new THREE.Quaternion(),_layY=V3(),_layZ=V3();
const poseParams={rag:false,crouch:0.3,twist:0.85,pull:0,back:0,axis:V3(0,1,0),axisVel:V3(),armReach:0.57*0.96,pylon:V3(),up:V3(0,1,0),look:V3(),handle:V3(),handleAxis:V3(0,0,1),handleFree:false,grab:{name:null,reach:0,reachV:0,tweak:0,tweakV:0,lean:Object.assign(V3(),{xV:0,yV:0,zV:0})},bail:0,dt:1/60};
const OVER_LEAD=0.25, LEAN_MAX=55*DEG, BODY_W=9, BODY_Z=0.75; // how far a rider can hang off the board, and how quickly the body follows the forces
function updateRiderVisual(dt){
  const fresh=poseParams.axis.y===1&&poseParams.axisVel.x===0&&poseParams.axisVel.y===0&&poseParams.axisVel.z===0; // resetRider has just stood the rider up
  rider.position.copy(R.pos);
  const stance=R.switchStance?Math.PI:0; let overLead=0;
  if(R.state==='riding'){
    _yawQ.setFromAxisAngle(UP,R.boardYaw+stance);
    _tiltQ.setFromUnitVectors(UP,_v.copy(R.nrm).lerp(UP,0.25).normalize());
    // rolled onto the edge the weight is on: the one that was built, and sliding, the trailing one. Across the flow the
    // edge that leads cannot be pushed far under (it catches first): it shows as far as the lean a catch takes, no more
    let roll=R.heel;
    if(R.slide!==0){ const ss=Math.sin(R.slide), vlat=R.vel.x*Math.cos(R.boardYaw)-R.vel.z*Math.sin(R.boardYaw);
      const sLead=(vlat>0)!==R.switchStance?1:-1, over=roll*sLead-lerp(1,CATCH_LEAN,ss*ss); if(over>0)roll-=sLead*over;
      overLead=sLead*ss*ss*smoothstep(0,CATCH_LEAN,R.heel*sLead); }
    _tmpQ.setFromAxisAngle(RZ,-roll*EDGE_ROLL);
    R.quat.copy(_tiltQ).multiply(_yawQ).multiply(_tmpQ);
    R.renderQuat.slerp(R.quat,1-Math.exp(-14*dt));
    R.baseQuat.copy(R.renderQuat);
  } else if(R.state==='air'){
    _yawQ.setFromAxisAngle(UP,R.travelYaw+stance); R.baseQuat.slerp(_yawQ,1-Math.exp(-2.5*dt)); // spin is counted from the flight path
    _tmpQ.setFromAxisAngle(UP,R.spin*DEG); R.quat.copy(_tmpQ).multiply(R.baseQuat);
    _tmpQ.setFromAxisAngle(V3(1,0,0),R.flip*DEG); R.quat.multiply(_tmpQ);
    _tmpQ.setFromAxisAngle(V3(0,0,1),R.roll*DEG); R.quat.multiply(_tmpQ);
    R.renderQuat.copy(R.quat);
    // A raley, as shown (R.lay, js/11-game.js): the body swings out along the line, head toward the boat, chest to the
    // water, RALEY_TILT off upright so the board is the highest thing; a spin turns it about its own length. About the
    // centre of mass, like any rotation in the air. R.quat, which the landing is judged by, is left as the physics has it.
    if(R.lay>0){ const pl=pylonPos(), a=RALEY_TILT-Math.PI/2, ca=Math.cos(a), sa=Math.sin(a);
      _v.set(pl.x-R.pos.x,0,pl.z-R.pos.z).normalize();
      _hm.makeBasis(_v2.set(_v.x*sa,ca,_v.z*sa),_layY.set(_v.x*ca,-sa,_v.z*ca),_layZ.crossVectors(UP,_v));
      _layQ.setFromRotationMatrix(_hm).multiply(_tmpQ.setFromAxisAngle(UP,R.spin*DEG));
      R.renderQuat.slerp(_layQ,smootherstep(0,1,R.lay)); }
    riderOrigin(R.renderQuat,rider.position);
  } else if(RAG.on){ // a bail: the rider's frame is the ragdoll's board
    ragBoardFrame(); rider.position.copy(RAG.org); R.renderQuat.setFromRotationMatrix(_hm.makeBasis(RAG.ex,RAG.ey,RAG.ez));
  }
  // a board turning under the body (a slide) does not take the body's lean round with it: the lean stays where it was
  // over the water, and the board comes round beneath
  const sliding=R.state==='riding'&&(R.slide!==0||R.slideVel!==0);
  if(sliding){ poseParams.axis.applyQuaternion(rider.quaternion); poseParams.axisVel.applyQuaternion(rider.quaternion); }
  rider.quaternion.copy(R.renderQuat);
  rider.updateMatrixWorld(true); _invQ.copy(rider.quaternion).invert();
  if(sliding){ poseParams.axis.applyQuaternion(_invQ); poseParams.axisVel.applyQuaternion(_invQ); }
  const pyl=pylonPos();
  // body line: on the water it follows the force the water puts on the board (see stepRider), which is what makes
  // the rider hang back against the rope and lean into a cut; in the air it relaxes to straight over the board.
  if(R.state==='riding'&&R.fw.lengthSq()>1)_v.copy(R.fw).normalize().applyQuaternion(_invQ); else _v.copy(UP);
  const lean=Math.acos(clamp(_v.y,-1,1)); if(lean>LEAN_MAX){ _v2.set(_v.x,0,_v.z).normalize(); _v.set(_v2.x*Math.sin(LEAN_MAX),Math.cos(LEAN_MAX),_v2.z*Math.sin(LEAN_MAX)); }
  // weight put onto the edge that leads a slide brings the body up over the board and on over that edge: the last
  // thing seen before it catches
  if(overLead!==0)_v.lerp(_v2.set(overLead>0?OVER_LEAD:-OVER_LEAD,1,0),Math.abs(overLead)).normalize();
  // sprung rather than snapped, so the body carries its weight through a hard pull or a wake hit
  const ax=poseParams.axis, av=poseParams.axisVel;
  _v2.copy(_v).sub(ax).multiplyScalar(BODY_W*BODY_W).addScaledVector(av,-2*BODY_Z*BODY_W);
  av.addScaledVector(_v2,dt); ax.addScaledVector(av,dt).normalize();
  rider.worldToLocal(poseParams.pylon.copy(pyl)); poseParams.up.copy(UP).applyQuaternion(_invQ);
  // what the rider watches: the line ahead and the boat on the water, the landing in the air
  let tl=9;
  if(R.state==='air'){ const vy=R.vel.y, h=Math.max(0,R.pos.y-waterAt(R.pos.x,R.pos.z,boatZ,simTime)); tl=(vy+Math.sqrt(vy*vy+2*G*h))/G;
    _v.set(R.pos.x+R.vel.x*tl,R.pos.y-h,R.pos.z+R.vel.z*tl);
    // as shown: up the line of flight off the lip, and the landing by the top of the jump
    _v2.set(Math.sin(R.travelYaw),0,Math.cos(R.travelYaw)).multiplyScalar(15).add(R.pos).lerp(pyl,0.2); _v2.y=R.pos.y+0.6;
    rider.worldToLocal(poseD.look.copy(_v2).lerp(_v,smoothstep(3,-0.5,vy))); }
  else { _v.set(Math.sin(R.travelYaw),0,Math.cos(R.travelYaw)).multiplyScalar(15).add(R.pos).lerp(pyl,0.35); _v.y=1.3; rider.worldToLocal(poseD.look.copy(_v)); }
  rider.worldToLocal(poseParams.look.copy(_v));
  // a bail lets go of the handle, which floats where it fell
  poseParams.handleFree=R.state==='bail';
  if(R.state==='bail'){ handleW.set(0,waterAt(0,pyl.z-ROPE_LEN*0.96,boatZ,simTime)+0.05,pyl.z-ROPE_LEN*0.96); rider.worldToLocal(poseParams.handle.copy(handleW)); poseParams.handleAxis.set(1,0,0).applyQuaternion(_invQ); }
  // pose
  // the grab: how far the hand has got to the board and how far the tweak is in (crouchOf brings the knees up for it).
  // The pose eases after the clock, a new grab waits for the last to ease out, and a bail lets go at once.
  const gp=poseParams.grab, live=R.state==='air'?R.grab.name:null;
  if(R.state==='bail'){ gp.name=null; gp.reach=gp.tweak=gp.reachV=gp.tweakV=0; }
  else{
    if(live&&gp.name!==live&&gp.reach<0.01&&gp.tweak<0.01)gp.name=live;
    const on=!!live&&gp.name===live;
    // the hand goes back to the handle unhurried; back on the water the board settles flat quickly
    const reachT=on?grabReach(R.grab.t):0;
    easeTo(gp,'reach',reachT,reachT<gp.reach?GRAB_EASE*1.8:GRAB_EASE,dt); easeTo(gp,'tweak',on?grabTweak(R.grab.t):0,R.state==='air'?GRAB_EASE:0.03,dt);
    gp.reach=clamp(gp.reach,0,1); gp.tweak=clamp(gp.tweak,0,1);
    if(!on&&gp.reach<0.002&&gp.tweak<0.002){ gp.name=null; gp.reach=gp.tweak=gp.reachV=gp.tweakV=0; }
  }
  let crouchT;
  // legs soak up the wake: they fold as the face shoves the board up, and extend as the surface drops away
  if(R.state==='riding')crouchT=0.42+0.4*R.load+0.55*R.landComp+0.12*Math.abs(R.steer)+clamp((R.fw.y/G-1)*0.25,-0.12,0.3);
  else if(R.state==='air')crouchT=0.55+0.75*R.shape; // knees come up as the rider tucks
  else crouchT=0.6;
  poseParams.crouch=damp(poseParams.crouch,clamp(crouchT,0,1.6),R.state==='riding'?9:6,dt);
  poseParams.twist=damp(poseParams.twist,R.state==='air'?0.8:0.85,5,dt); // how far the chest turns from sideways to face the handle
  // rotating in the air (or part way round) pulls the handle in to the waist, and it eases back out after the landing
  const off=(a,per)=>Math.abs(a-per*Math.round(a/per));
  const rotating=R.state==='air'&&(Math.abs(R.spinVel)>90||Math.abs(R.flipVel)>90||Math.abs(R.rollVel)>90||off(R.spin,360)>20||off(R.flip,360)>20||off(R.roll,360)>20);
  // A board sliding on the water does the same: the handle comes in to the hip and the board turns under it, and where
  // that takes the rope behind the rider it is passed round the back (poseParams.back: how much of a slide this is).
  const ss=R.state==='riding'?Math.sin(R.slide):0, slideT=smoothstep(0.02,0.3,ss*ss);
  poseParams.pull=damp(poseParams.pull,rotating?1:slideT,rotating||slideT>poseParams.pull?12:4,dt);
  poseParams.back=damp(poseParams.back,slideT,slideT>poseParams.back?12:4,dt); if(slideT===0&&poseParams.back<1e-4)poseParams.back=0;
  poseParams.bail=R.state==='bail'?R.bailT:0;
  poseParams.rag=R.state==='bail'&&RAG.on;
  poseParams.dt=dt; placeBoard(poseParams); // the board turns against the body for a grab's tweak, and the feet go with it
  if(poseParams.rag)ragToPose(); else { solvePose(poseParams); if(RIG.ready)rigPhysicsPose(); }
  // That was the physics pose (J): the board, the feet, and what a bail would start its ragdoll from. What is shown is
  // the pose on top of it (JD, js/08-rider.js): a posture for each edge, springs, the beats of a jump, an idle.
  looseUpdate(dt,tl,fresh);
  if(poseParams.rag)looseFromRag(dt); else solveLoose(poseD);
  // wet: drying off toward the damp the spray keeps a rider at
  if(R.state!=='bail')R.wet=moveToward(R.wet,R.state==='riding'?0.15:0,dt/14);
  if(RIG.ready){ driveRig(dt); wetRider(); hemStep(paused?0:dt,fresh); } else placeParts();
  if(!poseParams.rag)looseKeep();
  J.look.copy(JD.look); J.headUp.copy(JD.headUp); J.headLeft.copy(JD.headLeft);   // the cameras look through the head as shown
  // handle and rope follow the hands
  rider.localToWorld(handleW.copy(JD.handle)); handleAxisW.copy(JD.handleAxis).applyQuaternion(rider.quaternion).normalize();
  handle.position.copy(handleW); handle.quaternion.setFromUnitVectors(V3(1,0,0),handleAxisW);
  // rope segments with sag when slack
  _v.copy(handleW).sub(pyl); const dist=_v.length(); const ropeL=ROPE_LEN-0.5;
  const sag=R.state==='bail'?0.8:(dist<ropeL-0.08?Math.sqrt(Math.max(0,ropeL*ropeL-dist*dist))*0.35:0);
  const n=ropeSegs.length; let prev=V3().copy(pyl);
  for(let i=0;i<n;i++){const t=(i+1)/n;const p=V3().copy(pyl).lerp(handleW,t);p.y-=sag*Math.sin(t*Math.PI);const wy=waterAt(p.x,p.z,boatZ,simTime)+0.06;if(p.y<wy)p.y=wy;placeLimb(ropeSegs[i],prev,p);prev=p;}
  // the shadow camera straddles rider and boat
  shadowSnap(_v.set(R.pos.x*0.5,0,(R.pos.z+boatZ)*0.5));   // moved by whole texels, so the shadows don't crawl
  sun.position.copy(_v).addScaledVector(SUN,80); sun.target.position.copy(_v);
}
let foamClock=0; const sprayAcc={};
// A board sliding across the flow ploughs: a wide low sheet off the side that leads, pushed on ahead of it along the
// whole length of the board and fanning out past its ends (where a carve's roost goes up and out off one rail). The
// water squeezed out from under a planing plate leaves forward faster than the plate itself, so the sheet runs out
// ahead of the board, low, and the board rides on over where it falls. slideFx is this frame's: the board's middle,
// the way along it (h), the way it is going (d), its speed, and how much of a slide it is at this speed (k). fwd is how
// much faster than the board each kind leaves: the air slows a sheet more than a drop, so it is thrown harder, and the
// wall of it stands just downstream of the leading edge for half a second before the board leaves it behind.
const slideFx={x:0,y:0,z:0,hx:0,hz:0,dx:0,dz:0,sp:0,k:0,dt:0};
function slideThrow(fwd,out,up,spread,life,size,kind){ const F=slideFx, r=Math.random, a=(r()-0.5)*1.3, f=r()*F.dt, v=F.sp*(fwd+0.3*r())+out*r(), w=a*2.6+(r()-0.5)*spread;
  spray.emit(F.x+F.hx*a+F.dx*(0.2+0.1*r())+R.vel.x*f, F.y, F.z+F.hz*a+F.dz*(0.2+0.1*r())+R.vel.z*f, F.dx*v+F.hx*w, up, F.dz*v+F.hz*w, life, size, kind); }
function slideDrop(){ const k=slideFx.k, r=Math.random; slideThrow(1.15, 1.5+2.5*k, 0.9+(1.2+2.4*k)*r(), 1.6, 0.45+0.45*r(), 0.011+0.017*r()*r()+0.006*k, SPRAY_DROP); }
function slideSheet(){ const k=slideFx.k, r=Math.random; slideThrow(1.3, 0.6+1.2*k, 1.4+(1.0+2.2*k)*r(), 1.0, 0.45+0.35*r(), 0.26+0.4*r()*(0.5+0.5*k), SPRAY_SHEET); }
function slideMist(){ const r=Math.random; slideThrow(1.3, 0.5, 0.8+1.0*r(), 0.8, 1.2+1.2*r(), 0.7+0.7*r(), SPRAY_MIST); }
function updateEffects(dt){
  // the board while riding: foam on the water, and spray off the edge that's biting, thrown out of the turn
  if(R.state==='riding'&&R.on<0){   // (on a feature there is no water under the board: no foam, no roost, no slide spray)
    const sp=Math.hypot(R.vel.x,R.vel.z), ssl=Math.sin(R.slide), across=ssl*ssl, edge=Math.abs(R.steer)*(1-across), spd=sp/BOAT_SPEED;   // a rail only throws a roost while the board runs along it
    if(across>0.02&&sp>1){ const F=slideFx; F.k=across*Math.pow(clamp(spd,0,1.5),1.5); F.dt=dt;
      F.x=R.pos.x; F.y=R.pos.y+0.04; F.z=R.pos.z; F.hx=Math.sin(R.boardYaw); F.hz=Math.cos(R.boardYaw); F.dx=R.vel.x/sp; F.dz=R.vel.z/sp; F.sp=sp;
      spray.emitRate(sprayAcc,'slideDrop',5200*F.k,dt,slideDrop); spray.emitRate(sprayAcc,'slideSheet',1900*F.k,dt,slideSheet); spray.emitRate(sprayAcc,'slideMist',110*F.k,dt,slideMist); }
    foamClock+=dt; if(foamClock>0.06){foamClock=0;dropFoam(R.pos.x,R.pos.z,0.7+edge*0.8,R.travelYaw);}
    const yaw=R.boardYaw, nx=Math.cos(yaw), nz=-Math.sin(yaw), side=-Math.sign(R.steer||(Math.random()-0.5));
    // the roost: how hard the rail is biting. Next to nothing riding flat; a hard edge at speed throws a wall of
    // spray off the rail, up to about two metres, that hangs and falls behind as the rider carves on. Many small
    // streaked drops make the wall (cheap to fill), a few torn sheets its body, mist where it falls
    const R_ = Math.random, cut=smoothstep(0.12,0.9,edge)*Math.pow(clamp(spd,0,1.5),1.5);
    const ox=R.pos.x+nx*side*0.25, oz=R.pos.z+nz*side*0.25, y0=R.pos.y+0.04;
    // lake-frame launch: outward off the rail, up, and keeping only part of the rider's speed along the line, so
    // each drop is left behind where the rail threw it
    // (spread along the rail, and along the stretch the board covered this frame, so a fast cut leaves no gaps)
    const throwD=(o,up,keep,rail,life,size,kind)=>{ const a=(R_()-0.5)*rail, f=R_()*dt;
      spray.emit(ox+(R_()-0.5)*0.25+R.vel.x*f,y0,oz+a*1.1+R.vel.z*f, nx*side*o+R.vel.x*keep, up, R.vel.z*keep+(R_()-0.5)*1.2, life, size, kind); };
    spray.emitRate(sprayAcc,'drop',30+3000*cut,dt,()=>throwD((1.2+5.5*cut)*(0.35+0.9*R_()), 0.4+(1.0+5.6*cut)*Math.pow(R_(),0.6), 0.25+0.3*R_(), 1,
      0.5+0.7*R_()*(0.4+0.6*cut), 0.008+0.014*R_()*R_()+0.006*cut, SPRAY_DROP));
    spray.emitRate(sprayAcc,'sheet',4+260*cut,dt,()=>throwD((1.0+4.0*cut)*(0.4+0.8*R_()), 0.6+(0.8+4.4*cut)*Math.pow(R_(),0.7), 0.3+0.25*R_(), 0.7,
      0.45+0.55*R_(), 0.06+0.14*R_()*(0.5+0.5*cut), SPRAY_SHEET));
    lensWall(ox,oz,nx*side,nz*side,cut,dt);   // a camera standing in that spray gets it on the glass
    spray.emitRate(sprayAcc,'mist',(2+44*cut),dt,()=>{ spray.emit(ox+nx*side*(0.3+1.2*R_()*cut),y0+0.3+0.6*R_()*cut,oz-0.3-R_()*0.8, nx*side*(0.4+cut*2.2)*R_()+R.vel.x*0.2, 0.4+R_()*(0.4+0.8*cut), R.vel.z*0.45, 1.6+R_()*1.4, 0.5+R_()*(0.4+0.6*cut), SPRAY_MIST); });
  }
  // the boat's prop wash: churn, torn sheets and a mist that hangs over the track
  const sz=boatZ-STERN_OFF;
  spray.emitRate(sprayAcc,'washDrop',300,dt,()=>spray.emit((Math.random()-0.5)*1.3,0.0,sz-0.3-Math.random()*0.8,(Math.random()-0.5)*2.4,1.2+Math.random()*3.4,BOAT_SPEED*0.3+Math.random()*2,0.45+Math.random()*0.5,0.015+Math.random()*0.025,SPRAY_DROP));
  spray.emitRate(sprayAcc,'washSheet',40,dt,()=>spray.emit((Math.random()-0.5)*1.4,0.05,sz-0.4-Math.random()*1.0,(Math.random()-0.5)*2.0,0.8+Math.random()*2.2,BOAT_SPEED*0.35+Math.random()*1.5,0.5+Math.random()*0.5,0.3+Math.random()*0.4,SPRAY_SHEET));
  spray.emitRate(sprayAcc,'washMist',18,dt,()=>spray.emit((Math.random()-0.5)*1.8,0.3,sz-0.8-Math.random()*1.5,(Math.random()-0.5)*1.0,0.3+Math.random()*0.6,BOAT_SPEED*0.45,2.0+Math.random()*1.5,1.0+Math.random()*1.2,SPRAY_MIST));
  // the breaking crests near the boat: drops thrown up and out as each crest spills, and a little mist, from 1 to 12 m
  // behind the transom, most where the crest breaks hardest (crestStrength). The crest runs out at about 1.5 m/s.
  const crestD=()=>{ for(let i=0;i<8;i++){ const d=1+Math.random()*11; if(Math.random()*0.95<crestStrength(d)) return d; } return 2; };
  const onCrest=(d,side)=>{ const x=side*(crestX(d)+(Math.random()-0.35)*0.35); return [x,wakeH(x,d,wakePh(boatZ))+0.03,sz-d]; };
  spray.emitRate(sprayAcc,'crestDrop',220,dt,()=>{ const d=crestD(), side=Math.random()<0.5?-1:1, [x,y,z]=onCrest(d,side);
    spray.emit(x,y,z, side*(0.8+Math.random()*1.5),0.5+Math.random()*1.6,0.25+(Math.random()-0.5)*0.6, 0.35+Math.random()*0.5,0.012+Math.random()*0.022,SPRAY_DROP); });
  spray.emitRate(sprayAcc,'crestMist',16,dt,()=>{ const d=crestD(), side=Math.random()<0.5?-1:1, [x,y,z]=onCrest(d,side);
    spray.emit(x,y+0.08,z, side*(0.3+Math.random()*0.6),0.2+Math.random()*0.4,0.25, 1.2+Math.random()*0.9,0.45+Math.random()*0.6,SPRAY_MIST); });
  spray.update(dt); updateFoam(dt,simTime);
}
function updateBoatVisual(dt){
  boat.position.set(0,0.02+0.03*Math.sin(simTime*2.1),boatZ);
  boat.rotation.set(-2.5*DEG+0.4*DEG*Math.sin(simTime*1.7),0,1.2*DEG*Math.sin(simTime*1.3));
  updateCrew(dt); // heads watch the rider and nod along while Poorly P's set is playing
}
