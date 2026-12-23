// Cameras: the filmer, the classic follow, long lens, boat tower and helmet, and the landing jolt.
'use strict';
// camera
// cam.mode indexes CAMS. Each camera is a small function that says where it wants to be this frame; updateCamera does
// the rest: damping, staying clear of the water, the roll with the edge, the handheld sway and the landing jolt.
// The first three keep their old numbers (the tools know them by number); the camera button goes round CAM_ORDER.
//   fish: barrel distortion in the final pass (js/03-post.js), blur: how much of the speed blur this lens takes,
//   focus: the rider is in the picture, and the blur is to leave them sharp wherever they are in it
const CAMS=[
  {id:'classic',name:'Classic',sub:'The old faithful',fish:0.05,blur:0.35,focus:1,aim:camClassic},
  {id:'longlens',name:'Long lens',sub:'From way back',fish:0,blur:0.2,focus:1,aim:camLongLens},
  {id:'tower',name:'Tower',sub:'The view from the boat',fish:0,blur:0,focus:0,aim:camTower},
  {id:'filmer',name:'Filmer',sub:'Your mate on a board',fish:0.24,blur:1,focus:1,aim:camFilmer},
  {id:'helmet',name:'Helmet',sub:'Mind your head',fish:0.3,blur:1,focus:0,aim:camHelmet}];
const CAM_ORDER=[3,0,1,2,4], CAM_KEY='tyc-cam';
const cam={pos:V3(0,2.6,-28),look:V3(0,1,0),mode:3,fov:54,snap:false,trauma:0,
  // the filmer's own state. Side to side it works in the boat's frame (anc, off, bz), so it carries no lag from the
  // 9.4 m/s the whole scene travels at
  side:1,air:0,bailK:0,off:0,dist:3.45,h:0.7,y:0.7,anc:V3(),bz:0,
  // the helmet's: its steadied view, how far it has let go of the head in a bail, and whether the head is hidden
  q:new THREE.Quaternion(),free:0,tilt:-22*DEG,hideHead:false,blur:0};
try{ const i=CAMS.findIndex(c=>c.id===localStorage.getItem(CAM_KEY)); if(i>=0)cam.mode=i; }catch(_){}
const SHAKE=matchMedia('(prefers-reduced-motion: reduce)').matches?0:1;
// the name tag: which camera this is, for a moment after a change
const camTagEl=document.getElementById('camtag'); let camTagT=0;
function camTag(c){
  if(!camTagEl)return;
  camTagEl.querySelector('b').textContent=c.name; camTagEl.querySelector('small').textContent=c.sub;
  camTagEl.classList.add('show'); clearTimeout(camTagT); camTagT=setTimeout(()=>camTagEl.classList.remove('show'),1900);
}
function setCam(i){ cam.mode=clamp(i|0,0,CAMS.length-1); cam.snap=true; try{ localStorage.setItem(CAM_KEY,CAMS[cam.mode].id); }catch(_){} camTag(CAMS[cam.mode]); }
function cycleCam(){ setCam(CAM_ORDER[(CAM_ORDER.indexOf(cam.mode)+1)%CAM_ORDER.length]); }

// What a camera asks for: where to stand and look (damped at the rates rp, rl), the lens (fov, fov0 on a cut), the roll.
// own: it has already put cam.pos and cam.look where they go; rigid: fixed to something, no damping; keep: the rider's
// body, to be held inside the frame (mid: how far off the middle, side to side, the hips may sit); quat: it turns the
// camera itself; clear: least height over the water at the lens.
const CT={pos:V3(),look:V3(),rp:[1,1,1],rl:[1,1,1],fov:54,fov0:54,roll:0,own:false,rigid:false,keep:null,mid:0.55,quat:null,clear:0.3,sway:0,near:0.1};
// where the rider's body is in the world, from the pose this frame just solved: hips, the top of the head and the
// board's tips. rough: from the physics alone (a cut to a new place, before the pose has caught up)
const CB={hips:V3(),head:V3(),nose:V3(),tail:V3()};
function camBody(rough){
  if(rough||J.sh.lengthSq()<1e-6){ for(const k in CB)CB[k].copy(R.pos); CB.hips.y+=0.82; CB.head.y+=1.62; CB.nose.z+=BOARD.halfL; CB.tail.z-=BOARD.halfL; return CB; }
  rider.localToWorld(CB.hips.copy(J.hips));
  rider.localToWorld(CB.head.copy(J.head).addScaledVector(J.headUp,0.15));
  rider.localToWorld(CB.nose.set(0,0,BOARD.halfL).applyQuaternion(board.quaternion).add(board.position));
  rider.localToWorld(CB.tail.set(0,0,-BOARD.halfL).applyQuaternion(board.quaternion).add(board.position));
  return CB;
}
// time to splashdown and where, for a rider in the air
const _land=V3();
function camLanding(){
  const h=Math.max(0,R.pos.y-waterAt(R.pos.x,R.pos.z,boatZ,simTime)), vy=R.vel.y, tl=(vy+Math.sqrt(vy*vy+2*G*h))/G;
  _land.set(R.pos.x+R.vel.x*tl,0,R.pos.z+R.vel.z*tl); _land.y=waterAt(_land.x,_land.z,boatZ+BOAT_SPEED*tl,simTime+tl);
  return tl;
}

// Classic: today's follow, 7.8 m back and a couple of metres up
function camClassic(){
  const sp=Math.hypot(R.vel.x,R.vel.z);
  CT.pos.set(R.pos.x*0.55,1.95+Math.max(0,R.pos.y)*0.45,R.pos.z-7.8); CT.look.set(R.pos.x,R.pos.y+0.8,R.pos.z+5);
  CT.rp[0]=4.5; CT.rp[1]=5; CT.rp[2]=10; CT.rl[0]=7; CT.rl[1]=7; CT.rl[2]=10;
  CT.fov0=52; CT.fov=52+clamp(sp-BOAT_SPEED,0,8)*1.1+(R.state==='air'?3:0); CT.roll=-R.steer*0.025;
}
// Long lens from well back: how wake films are shot, compressed background, rider the same size
function camLongLens(){
  CT.pos.set(R.pos.x*0.75,2.2+Math.max(0,R.pos.y)*0.5,R.pos.z-24); CT.look.set(R.pos.x,R.pos.y+0.9,R.pos.z+1);
  CT.rp[0]=2.5; CT.rp[1]=3; CT.rp[2]=8; CT.rl[0]=6; CT.rl[1]=6; CT.rl[2]=10;
  CT.fov0=19; CT.fov=19+(R.state==='air'?3:0);
}
// The boat's tower, looking back down the line
function camTower(){
  CT.rigid=true; CT.clear=0;
  CT.pos.set(0.0,3.05+0.03*Math.sin(simTime*2.1),boatZ+1.0); CT.look.set(R.pos.x,R.pos.y+0.8,R.pos.z);
  CT.fov0=34; CT.fov=34;
}
// Filmer: a mate on a board three and a half metres off, low, on a wide lens.
// Behind the rider on the boat's axis and a step to one side, so the boat and the wake sit beyond them: the side they
// are heading for while they are near the wakes (they ride into the open half of the frame), a little inside them out
// in the flats (where straight behind already shows the boat off their shoulder, and a step outside would hide it
// behind their back). Off the wake it drops and swings out to the landing side, so the trick is against the sky. But
// it never tips up further than leaves the horizon a good fifth of the way up the frame (horizon), so the water, the
// wake and the boat stay under the rider and you can see how high they are and where they will come down: for a big
// air it backs off instead (as far as airMax) and comes up a little (airUp, per metre they are off the water), until
// the top of the head fits under the top of the frame (top) at the top of the air. They sit in the upper middle, the
// roll with the edge is let go, and it tips down to the landing as they come in. On a bail it backs off and up.
const FILM={dist:3.35,airDist:3.6,min:3.22,max:3.75,airMax:6.5,h:0.7,airH:0.58,airUp:0.16,lo:0.5,hi:0.9,side:1.15,inside:0.4,airSide:2.4,
  bailDist:5.4,bailH:1.4,fov:58,airFov:6,lead:0.26,airLead:0.4,horizon:0.21,top:0.8,airMid:0.3,airLag:0.25};
const _fp=V3(), _fl=V3();
// How far off the lens's axis the frame's centre line shows at height y (-1 bottom, 1 top), as a tangent: the fisheye
// undone (js/03-post.js: the middle is magnified, so less of the height than the lens's angle says is in the picture)
function camTanAt(y,fish,fov){ const a=camera.aspect; return y*(1+0.25*fish*y*y)/(1+fish*0.25*(a*a+1))*Math.tan(fov*DEG/2); }
function camFilmer(dt,snap){
  const B=camBody(snap), st=R.state, bailing=st==='bail', hx=B.hips.x, hz=B.hips.z-boatZ, F=FILM;
  const vx=R.vel.x, vzr=R.vel.z-BOAT_SPEED, sp=Math.hypot(R.vel.x,R.vel.z);
  // the side is latched: it only swaps once they are really going the other way, so a wobble can't flip it
  if(!bailing&&Math.abs(vx)>1.6)cam.side=Math.sign(vx);
  // an air worth swinging out for, not a bump over the wake: by how long it will last in all
  let airT=0, tl=0;
  if(st==='air'){ tl=camLanding(); airT=smoothstep(0.3,0.55,R.airT+tl); }
  let offT=lerp(lerp(cam.side*F.side,-Math.sign(hx)*F.inside,smoothstep(2.5,6.5,Math.abs(hx))),cam.side*F.airSide,airT);
  if(bailing)offT=cam.off;
  // the most the lens may tip up (the horizon no lower than F.horizon up the frame), and from that the steepest it may
  // look up at the top of their head (which is to stay under F.top); both as tangents
  const fish=CAMS[3].fish, tUp=-camTanAt(2*F.horizon-1,fish,cam.fov), tTop=Math.tan(Math.atan(tUp)+Math.atan(camTanAt(F.top,fish,cam.fov)));
  let distT=bailing?F.bailDist:lerp(F.dist,F.airDist,airT), hT=bailing?F.bailH:lerp(F.h,F.airH,airT);
  if(st==='air'&&airT>0){
    // how high they will get: where they are, and what is left of the climb. The lens comes up with them a little, and
    // backs off until the head fits: decided at the lip, so it is there before they are
    const rise=R.vel.y>0?R.vel.y*R.vel.y/(2*G):0, w=waterAt(hx,B.hips.z,boatZ,simTime), wl=cam.y-cam.h;
    hT+=airT*Math.min(F.hi-F.airH,F.airUp*Math.max(0,B.hips.y+rise-w-0.9));
    // (the top of them is the head, or in a flip or a roll whatever is uppermost: the board's tips come over the top)
    let reach=Math.max(B.head.y,B.nose.y,B.tail.y)-B.hips.y; if(Math.abs(R.flip)+Math.abs(R.roll)>5)reach=Math.max(reach,1.3);
    const far=(B.hips.y+reach+rise-wl-hT)/tTop, dy=B.hips.y+rise-wl-hT;
    // (and a little over, for the lag of the hand: the rider gets ahead of the lens across the wake)
    distT=Math.min(F.airMax,Math.max(distT,airT*(Math.hypot(far,dy)+F.airLag)));
  }
  if(snap){ cam.air=airT; cam.bailK=bailing?1:0; cam.off=offT; cam.dist=distT; cam.h=hT; cam.anc.set(hx,0,hz); }
  else {
    // out for the air quickly, back after the landing slowly: it settles, it doesn't snap
    const out=st==='air'&&airT>0.3;
    cam.air=damp(cam.air,airT,airT>cam.air?8:2,dt); cam.bailK=damp(cam.bailK,bailing?1:0,bailing?1.5:4,dt);
    cam.off=damp(cam.off,offT,out?6:lerp(3,1.6,cam.air),dt);
    cam.dist=damp(cam.dist,distT,bailing?1.5:distT>cam.dist?6:3,dt); cam.h=damp(cam.h,hT,bailing?1.5:5,dt);
    cam.anc.x=damp(cam.anc.x,hx,10,dt); cam.anc.z=damp(cam.anc.z,hz,8,dt);   // a little lag, like a hand on the camera
  }
  // as far back as the distance leaves once the side step and the height are taken out of it
  const dy0=B.hips.y-cam.y, back=Math.sqrt(Math.max(cam.dist*cam.dist-dy0*dy0-cam.off*cam.off,1.9*1.9));
  const p=_fp.set(cam.anc.x+cam.off,0,boatZ+cam.anc.z-back);
  // height: over the water under the lens (the wake is a real surface), eased so it rides the wake like a board would
  const w0=(waterAt(p.x,p.z,boatZ,simTime)*2+waterAt(p.x-0.5,p.z,boatZ,simTime)+waterAt(p.x+0.5,p.z,boatZ,simTime))/4;
  cam.y=snap?w0+cam.h:damp(cam.y,w0+cam.h,9,dt); p.y=cam.y;
  // handheld: a small slow sway
  if(SHAKE){ const t=simTime; p.x+=0.035*(Math.sin(t*0.83)+0.5*Math.sin(t*1.9+1.3)); p.y+=0.02*(Math.sin(t*1.13+0.7)+0.5*Math.sin(t*2.3)); p.z+=0.03*Math.sin(t*0.71+2.1); }
  // stays dry and sane: the height band over the water under it, and the distance to the rider, held by sliding
  // along the water. Under a very big air it stays at least 2 m out rather than straight underneath.
  const hi=lerp(F.hi,4,cam.bailK), dMax=Math.max(lerp(F.max,7,cam.bailK),cam.dist+0.02);
  for(let i=0;i<2;i++){
    const w=waterAt(p.x,p.z,boatZ,simTime); p.y=clamp(p.y,w+F.lo,w+hi);
    const dx=p.x-B.hips.x, dz=p.z-B.hips.z, dy=p.y-B.hips.y, hh=Math.hypot(dx,dz), d=Math.hypot(hh,dy), dc=clamp(d,F.min,dMax);
    if(dc!==d){ const s=Math.max(Math.sqrt(Math.max(dc*dc-dy*dy,0)),2)/Math.max(hh,1e-3); p.x=B.hips.x+dx*s; p.z=B.hips.z+dz*s; }
  }
  // never within 2 m of any of them, head and board included
  for(const k of ['head','nose','tail']){ const q=B[k], dx=p.x-q.x, dz=p.z-q.z, dy=p.y-q.y, hh=Math.hypot(dx,dz);
    if(hh*hh+dy*dy<2.1*2.1){ const s=Math.sqrt(Math.max(2.1*2.1-dy*dy,0))/Math.max(hh,1e-3); p.x=q.x+dx*s; p.z=q.z+dz*s; } }
  { const w=waterAt(p.x,p.z,boatZ,simTime); p.y=clamp(p.y,w+F.lo,w+hi); }
  cam.y=p.y; cam.pos.copy(p);
  // look: the hips, led along their line so a cut shows what is coming; in the air it tips to the landing as they come down
  // (less of a lead in the air: they are to sit in the middle of the frame, not off in a corner of it)
  const k=1-cam.bailK, l=_fl.copy(B.hips);
  l.x+=clamp(vx*F.lead,-1.5,1.5)*k*lerp(1,F.airLead,cam.air); l.y+=0.05; l.z+=clamp(vzr*0.2,-0.6,0.6)*k;
  // over the top and on the way down it turns toward where they will land, so that is in the picture under them
  // before they get there
  if(st==='air'&&airT>0)l.lerp(_land,0.5*airT*smoothstep(1.0,0.3,tl)*smoothstep(3,0,R.vel.y));
  // Up in the air the lens stops tipping up at tUp: they climb into the upper middle of the frame against the sky, and
  // the horizon, the water, the wake and the boat stay across the bottom of it
  l.y=Math.min(l.y,p.y+tUp*Math.hypot(l.x-p.x,l.z-p.z));
  if(snap)cam.look.copy(l);
  else { cam.look.z+=boatZ-cam.bz; cam.look.x=damp(cam.look.x,l.x,9,dt); cam.look.y=damp(cam.look.y,l.y,8,dt); cam.look.z=damp(cam.look.z,l.z,9,dt); }
  cam.bz=boatZ;
  CT.own=true; CT.keep=B; CT.mid=lerp(0.55,F.airMid,cam.air); CT.clear=F.lo; CT.sway=1;
  CT.fov0=F.fov; CT.fov=clamp(F.fov+clamp(sp-BOAT_SPEED,0,4)*0.25+F.airFov*cam.air,58,64); CT.roll=-R.steer*0.045*(1-cam.air);
}
// Helmet: from the rider's eyes, looking where they are heading and a part of the way to where the head is turned,
// tipped down a little so the hands, the handle and the board's nose are in view (less in the air, where the knees
// come up and the board would fill the picture). A spin or a flip takes the view round with the body. It turns no
// faster than a neck could, however the head whips to spot a landing. The lens sits a hand's width out from the middle
// of the head along its own line of sight, not the head's, so whatever it lags or leads the head by, the head (shrunk
// to a point for this picture) is always behind it and it never looks back through its own neck.
// In a bail the camera comes off: it lets go of the head and pulls back to the filmer's place to watch.
const HELM={fov:86,tilt:-22*DEG,airTilt:-12*DEG,head:0.4,near:0.05,turn:900*DEG,out:0.14};
const _heP=V3(), _heF=V3(), _heU=V3(), _heQ=new THREE.Quaternion(), _heQ2=new THREE.Quaternion(), _heM=new THREE.Matrix4(), _he0=V3(), _heZ=V3(),
  _heX=new THREE.Quaternion(), _heR=V3(1,0,0);
// the middle of the rider's head at eye level in the world, and which way the head faces (forward and up)
function camEyes(pos,fwd,up){
  fwd.copy(J.look).applyQuaternion(rider.quaternion).normalize(); up.copy(J.headUp).applyQuaternion(rider.quaternion).normalize();
  if(RIG.ready&&J.sh.lengthSq()>1e-6){   // the model's own head: the bone, then up to the level of the sunglasses
    fk('neck_01'); fk('head'); pos.set(0,0.045,0).applyQuaternion(RIG.wq.head).add(RIG.wp.head).applyQuaternion(RIG.holder.quaternion);
    return rider.localToWorld(pos);
  }
  if(J.sh.lengthSq()<1e-6){ fwd.set(0,0,1); up.copy(UP); return pos.copy(R.pos).setY(R.pos.y+1.5); }   // never posed
  return rider.localToWorld(pos.copy(J.head).addScaledVector(J.headUp,0.02));
}
function camHelmet(dt,snap){
  const eye=camEyes(_heP,_heF,_heU), bailing=R.state==='bail';
  // the way they are going, level; in the air, turned as far as the trick has turned them since the lip
  const sp=Math.hypot(R.vel.x,R.vel.z);
  if(sp>0.5)_he0.set(R.vel.x/sp,0,R.vel.z/sp); else _he0.set(0,0,1);
  _heQ.setFromRotationMatrix(_heM.lookAt(_heZ,_he0,UP));
  if(R.state==='air')_heQ.premultiply(_heQ2.copy(R.baseQuat).invert().premultiply(R.quat));
  // and some of the head's own turn
  const tiltT=R.state==='air'?HELM.airTilt:HELM.tilt; cam.tilt=snap?tiltT:damp(cam.tilt,tiltT,5,dt);
  _heQ.slerp(_heQ2.setFromRotationMatrix(_heM.lookAt(_heZ,_heF,_heU)),HELM.head).multiply(_heX.setFromAxisAngle(_heR,cam.tilt));
  cam.free=snap?0:bailing?Math.min(1,cam.free+dt/0.8):0;
  if(snap)cam.q.copy(_heQ);
  else { const a=cam.q.angleTo(_heQ); if(a>1e-6)cam.q.slerp(_heQ,Math.min(1-Math.exp(-14*dt),HELM.turn*dt/a)); }
  eye.addScaledVector(_heF.set(0,0,-1).applyQuaternion(cam.q),HELM.out);
  CT.rigid=true; CT.clear=0.1; CT.near=HELM.near; CT.fov0=CT.fov=HELM.fov; CT.pos.copy(eye); CT.look.copy(eye).add(_heF); CT.quat=cam.q;
  cam.hideHead=true;
  if(bailing){
    // let go: ease from the head to where the filmer would stand for a bail
    const e=smoothstep(0,1,cam.free), first=cam.free<=dt/0.8+1e-9;
    camFilmer(dt,first); CT.own=false; CT.rigid=true; CT.clear=lerp(0.1,FILM.lo,e); CT.sway=0; CT.roll=0; CT.near=lerp(HELM.near,0.1,e);
    CT.fov=CT.fov0=lerp(HELM.fov,FILM.fov,e); CT.pos.copy(eye).lerp(cam.pos,e); CT.look.copy(cam.look);
    _heQ2.setFromRotationMatrix(_heM.lookAt(CT.pos,cam.look,UP)); cam.q.slerp(_heQ2,e); CT.quat=cam.q;
    if(e<1)CT.keep=null; cam.hideHead=CT.pos.distanceTo(eye)<0.5;
  }
}

// keep these points of the rider inside the frame: turn the camera the least it takes (yaw about the vertical, pitch
// about its own level axis, so the horizon stays level). Judged on what the lens shows, barrel distortion included.
const _kf=V3(), _kr=V3(), _kv=V3(), _ks=[0,0];
function camKeepIn(B,fish,mid){
  const lim=0.86, top=0.84, asp=camera.aspect, tv=Math.tan(cam.fov*DEG/2), th=tv*asp, mag=1+fish*0.25*(asp*asp+1);
  for(let it=0;it<3;it++){
    camera.updateMatrixWorld();
    let x0=9,x1=-9,y0=9,y1=-9,hx=0,hy=0,n=0;
    for(const k in B){ _kv.copy(B[k]).applyMatrix4(camera.matrixWorldInverse); if(_kv.z>-0.2)continue;
      const s=lensNdc(_kv.x/-_kv.z/th,_kv.y/-_kv.z/tv,fish,asp,_ks); n++;
      if(k==='hips'){ hx=s[0]; hy=s[1]; } x0=Math.min(x0,s[0]); x1=Math.max(x1,s[0]); y0=Math.min(y0,s[1]); y1=Math.max(y1,s[1]); }
    if(!n)return;
    // how far the picture has to move: the whole body inside the edges (it sits high in an air, so the water shows
    // under it), the hips inside the middle of the frame
    const need=(a,b,lo,hi)=>b-a>hi-lo?(lo+hi)/2-(a+b)/2:a<lo?lo-a:b>hi?hi-b:0;
    let sx=need(x0,x1,-lim,lim), sy=need(y0,y1,-lim,top);
    if(Math.abs(hx+sx)>mid)sx=clamp(hx+sx,-mid,mid)-hx; if(Math.abs(hy+sy)>0.6)sy=clamp(hy+sy,-0.6,0.6)-hy;
    if(Math.abs(sx)<1e-4&&Math.abs(sy)<1e-4)return;
    camera.getWorldDirection(_kf);
    _kf.applyAxisAngle(UP,Math.atan(sx*th/mag)); _kr.crossVectors(_kf,UP).normalize(); _kf.applyAxisAngle(_kr,-Math.atan(sy*tv/mag));
    camera.lookAt(_kv.copy(camera.position).add(_kf));
  }
}
// the rider's head, shown or hidden: the helmet camera sits inside it. The skinned head (helmet, sunglasses and strap
// with it) is shrunk to a point on its bone; the primitive rider's is just switched off. js/03-post.js hides it for the
// main picture only, so the water's reflection and the shadow keep it.
function riderHead(show){
  if(RIG.ready&&RIG.bones.head)RIG.bones.head.scale.setScalar(show?1:1e-4);
  else if(P.head)P.head.visible=show&&!RIG.ready;
}
// For the skinned rider that has to happen inside the main picture's render, not before it. three writes a skeleton's
// matrices once per render (and not again in a render that follows one with a shadow pass), then reads them at each
// draw. So a bone shrunk before the render is either too early or too late: on Low, where no reflection is drawn first,
// that render draws the shadow map too and the shadow on the water loses its head; on Medium and High the reflection's
// render has already written the matrices, whole, and the picture keeps the head. riderHeadLate(true) arms the rider's
// own meshes instead: as the first of them comes up to be drawn in the picture (the shadow pass is over by then) the
// bone is shrunk and the matrices written again. riderHeadLate(false), then riderHead(true), after the render. Returns
// false if there is no skinned head to do it to (the primitive rider: riderHead(false) before the render, as before).
const HEADS={meshes:null,late:false,stamp:0};
function riderHeadLate(on){
  const b=RIG.ready&&RIG.bones.head; if(!b)return false;
  if(!HEADS.meshes){ HEADS.meshes=[];
    rider.traverse(o=>{ if(!(o.isSkinnedMesh&&o.skeleton&&o.skeleton.bones.includes(b)))return; HEADS.meshes.push(o);
      o.onBeforeRender=function(){ if(!HEADS.late)return;
        if(b.scale.x>0.5){ b.scale.setScalar(1e-4); b.updateMatrixWorld(true); HEADS.stamp++; }
        const sk=this.skeleton; if(sk.headStamp!==HEADS.stamp){ sk.headStamp=HEADS.stamp; sk.update(); } }; }); }
  HEADS.late=on&&HEADS.meshes.length>0; return HEADS.late;
}

// The Rider screen's camera (js/18-rider-look.js). It is not in CAMS, so the camera button and the checks that go round CAMS
// never meet it: updateCamera uses it while the screen is open. It stands in front of the rider, a little round to one side
// (yaw), and the rider sits in the picture's left (frac: the part of the width the sheet covers), so the sheet does not.
const RIDER_CAM={closeUp:false,on:false,id:'rider',name:'Rider',sub:'',fish:0,blur:0,focus:0,yaw:0.55,pitch:0.1,dist:4.2,fov:34,frac:0.33,aim:camRiderScreen};
const _rcF=V3(), _rcC=V3(), _rcR=V3();
function camRiderScreen(dt,snap){
  const B=camBody(false); _rcC.copy(B.hips).lerp(B.head,0.2);
  if(RIG.holder)RIG.holder.getWorldDirection(_rcF); else _rcF.set(0,0,-1); _rcF.y=0; if(_rcF.lengthSq()<1e-6)_rcF.set(0,0,-1); _rcF.normalize();   // the way the chest faces
  const close=RIDER_CAM.closeUp&&RIG.ready;
  if(close){
    const head=RIG.bones.head;
    head.getWorldDirection(_rcF); _rcF.y=0; _rcF.normalize();
    _rcC.copy(RIG.eyeOffset).applyMatrix4(head.matrixWorld);
  }
  const a=RIDER_CAM.yaw, ca=Math.cos(a), sa=Math.sin(a), p=RIDER_CAM.pitch;
  const d=close?Math.max(0.53,0.41/(camera.aspect*(1-RIDER_CAM.frac))):RIDER_CAM.dist;
  CT.pos.set(_rcC.x+(_rcF.x*ca+_rcF.z*sa)*d*Math.cos(p),_rcC.y+Math.sin(p)*d,_rcC.z+(_rcF.z*ca-_rcF.x*sa)*d*Math.cos(p));
  // look a little to the camera's right of the rider, which puts the rider left of the middle of the picture
  _rcR.set(CT.pos.z-_rcC.z,0,-(CT.pos.x-_rcC.x)).normalize();
  const shift=RIDER_CAM.frac*Math.tan(RIDER_CAM.fov*DEG/2)*camera.aspect*d;
  CT.look.copy(_rcC).addScaledVector(_rcR,shift);
  CT.rigid=true; CT.clear=0.25; CT.fov0=CT.fov=RIDER_CAM.fov;
}
// The replay's free camera (js/19-replay.js): round the rider at any angle, dragged or pinched, where the game's own five can't go.
const REPLAY_CAM={on:false,id:'free',name:'Free',sub:'drag to look round',fish:0,blur:0,focus:0,yaw:0.7,pitch:0.18,dist:5.5,fov:50,aim:camReplayFree};
function camReplayFree(dt,snap){
  const B=camBody(false); _rcC.copy(B.hips).lerp(B.head,0.3); const p=REPLAY_CAM.pitch;
  CT.pos.set(_rcC.x+Math.sin(REPLAY_CAM.yaw)*Math.cos(p)*REPLAY_CAM.dist,_rcC.y+Math.sin(p)*REPLAY_CAM.dist,_rcC.z-Math.cos(REPLAY_CAM.yaw)*Math.cos(p)*REPLAY_CAM.dist);
  CT.look.copy(_rcC); CT.rigid=true; CT.clear=0.25; CT.fov0=CT.fov=REPLAY_CAM.fov;
}
function updateCamera(dt,snap){
  snap=snap||cam.snap; cam.snap=false;
  const C=RIDER_CAM.on?RIDER_CAM:REPLAY_CAM.on?REPLAY_CAM:(CAMS[cam.mode]||CAMS[0]), T=CT;
  T.own=false; T.rigid=false; T.keep=null; T.mid=0.55; T.quat=null; T.clear=0.3; T.sway=0; T.roll=0; T.near=0.1; cam.hideHead=false;
  C.aim(dt,snap);
  if(snap){ if(!T.own){ cam.pos.copy(T.pos); cam.look.copy(T.look); } cam.fov=T.fov0; }
  if(T.rigid){ cam.pos.copy(T.pos); cam.look.copy(T.look); }
  else if(!T.own){
    cam.pos.x=damp(cam.pos.x,T.pos.x,T.rp[0],dt); cam.pos.y=damp(cam.pos.y,T.pos.y,T.rp[1],dt); cam.pos.z=damp(cam.pos.z,T.pos.z,T.rp[2],dt);
    cam.look.x=damp(cam.look.x,T.look.x,T.rl[0],dt); cam.look.y=damp(cam.look.y,T.look.y,T.rl[1],dt); cam.look.z=damp(cam.look.z,T.look.z,T.rl[2],dt);
  }
  camera.position.copy(cam.pos);
  // stays dry: never less than this over the water under the lens, the wake included
  if(T.clear>0){ const w=waterAt(cam.pos.x,cam.pos.z,boatZ,simTime)+T.clear; if(camera.position.y<w)camera.position.y=w; }
  camera.position.y=parkCamY(camera.position.x,camera.position.z,camera.position.y);   // and out of a feature
  cam.fov=damp(cam.fov,T.fov,3,dt);
  if(T.quat)camera.quaternion.copy(T.quat); else camera.lookAt(cam.look);
  if(T.keep)camKeepIn(T.keep,C.fish,T.mid);
  if(T.roll)camera.rotateZ(T.roll);
  if(T.sway&&SHAKE){ const t=simTime, s=0.006*T.sway;
    camera.rotateX(s*(Math.sin(t*0.97+1.1)+0.5*Math.sin(t*2.1))); camera.rotateY(s*(Math.sin(t*0.77)+0.5*Math.sin(t*1.7+0.4))); camera.rotateZ(s*0.7*Math.sin(t*0.61+0.9)); }
  // landing jolt: a short rotational shake that scales with trauma squared; narrower lenses get a smaller angle
  if(cam.trauma>0){ const s=cam.trauma*cam.trauma*SHAKE*cam.fov/52, t=performance.now()*0.028;
    camera.rotateX((Math.sin(t*1.1)+0.5*Math.sin(t*2.3+1.7))*0.03*s); camera.rotateY((Math.sin(t*0.9+0.6)+0.5*Math.sin(t*2.7))*0.03*s);
    camera.rotateZ((Math.sin(t*1.3+2.1)+0.5*Math.sin(t*3.1))*0.045*s); cam.trauma=Math.max(0,cam.trauma-dt*1.5); }
  camera.near=T.near; camera.fov=cam.fov; camera.updateProjectionMatrix();
  // the lens for this picture (js/03-post.js): the camera's fisheye, and a blur that grows past boat speed and in the air
  const sp=Math.hypot(R.vel.x,R.vel.z), blurT=C.blur*SHAKE*Math.min(1,clamp((sp/BOAT_SPEED-1)/0.3,0,1)*0.75+(R.state==='air'?0.4:0));
  cam.blur=snap?blurT:damp(cam.blur,blurT,4,dt);
  // and where the rider is in it, for the blur to leave alone: the middle of head and board, and their size on screen
  lens.focus.z=0;
  if(C.focus&&cam.blur>0.004){
    const B=camBody(snap), asp=camera.aspect, tv=Math.tan(cam.fov*DEG/2), th=tv*asp; camera.updateMatrixWorld();
    _kv.copy(B.head).applyMatrix4(camera.matrixWorldInverse); _kr.copy(B.nose).add(B.tail).multiplyScalar(0.5).applyMatrix4(camera.matrixWorldInverse);
    if(_kv.z<-0.2&&_kr.z<-0.2){
      lensNdc(_kv.x/-_kv.z/th,_kv.y/-_kv.z/tv,C.fish,asp,_ks); const hx=_ks[0], hy=_ks[1]; lensNdc(_kr.x/-_kr.z/th,_kr.y/-_kr.z/tv,C.fish,asp,_ks);
      lens.focus.set(0.5+0.25*(hx+_ks[0]),0.5+0.25*(hy+_ks[1]),clamp(0.3*Math.hypot((hx-_ks[0])*asp,hy-_ks[1])+0.08,0.12,0.45));
    }
  }
  lensFrame(C.fish,cam.blur,typeof paused!=='undefined'&&paused?0:dt);
}
