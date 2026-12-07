// Cameras: follow, long lens, boat tower, and the landing jolt.
'use strict';
// camera
// 0 follow, 1 long lens from well back (how wake films are shot: compressed background, rider the same size), 2 boat tower
const cam={pos:V3(0,2.6,-28),look:V3(0,1,0),mode:0,fov:54,snap:false,trauma:0};
const SHAKE=matchMedia('(prefers-reduced-motion: reduce)').matches?0:1;
function cycleCam(){ cam.mode=(cam.mode+1)%3; cam.snap=true; }
function updateCamera(dt,snap){
  snap=snap||cam.snap; cam.snap=false;
  if(cam.mode===0){
    const sp=Math.hypot(R.vel.x,R.vel.z);
    const tx=R.pos.x*0.55, ty=1.95+Math.max(0,R.pos.y)*0.45, tz=R.pos.z-7.8;
    if(snap){cam.pos.set(tx,ty,tz);cam.look.set(R.pos.x,R.pos.y+0.8,R.pos.z+5);cam.fov=52;}
    cam.pos.x=damp(cam.pos.x,tx,4.5,dt); cam.pos.y=damp(cam.pos.y,ty,5,dt); cam.pos.z=damp(cam.pos.z,tz,10,dt);
    cam.look.x=damp(cam.look.x,R.pos.x,7,dt); cam.look.y=damp(cam.look.y,R.pos.y+0.8,7,dt); cam.look.z=damp(cam.look.z,R.pos.z+5,10,dt);
    camera.position.copy(cam.pos); camera.lookAt(cam.look);
    camera.rotateZ(-R.steer*0.025);
    cam.fov=damp(cam.fov,52+clamp(sp-BOAT_SPEED,0,8)*1.1+(R.state==='air'?3:0),3,dt);
  } else if(cam.mode===1){
    const tx=R.pos.x*0.75, ty=2.2+Math.max(0,R.pos.y)*0.5, tz=R.pos.z-24;
    if(snap){cam.pos.set(tx,ty,tz);cam.look.set(R.pos.x,R.pos.y+0.9,R.pos.z+1);cam.fov=19;}
    cam.pos.x=damp(cam.pos.x,tx,2.5,dt); cam.pos.y=damp(cam.pos.y,ty,3,dt); cam.pos.z=damp(cam.pos.z,tz,8,dt);
    cam.look.x=damp(cam.look.x,R.pos.x,6,dt); cam.look.y=damp(cam.look.y,R.pos.y+0.9,6,dt); cam.look.z=damp(cam.look.z,R.pos.z+1,10,dt);
    camera.position.copy(cam.pos); camera.lookAt(cam.look);
    cam.fov=damp(cam.fov,19+(R.state==='air'?3:0),3,dt);
  } else {
    if(snap)cam.fov=34;
    camera.position.set(0.0,3.05+0.03*Math.sin(simTime*2.1),boatZ+1.0);
    _v.set(R.pos.x,R.pos.y+0.8,R.pos.z); camera.lookAt(_v);
    cam.fov=damp(cam.fov,34,3,dt);
  }
  // landing jolt: a short rotational shake that scales with trauma squared; narrower lenses get a smaller angle
  if(cam.trauma>0){ const s=cam.trauma*cam.trauma*SHAKE*cam.fov/52, t=performance.now()*0.028;
    camera.rotateX((Math.sin(t*1.1)+0.5*Math.sin(t*2.3+1.7))*0.03*s); camera.rotateY((Math.sin(t*0.9+0.6)+0.5*Math.sin(t*2.7))*0.03*s);
    camera.rotateZ((Math.sin(t*1.3+2.1)+0.5*Math.sin(t*3.1))*0.045*s); cam.trauma=Math.max(0,cam.trauma-dt*1.5); }
  camera.fov=cam.fov; camera.updateProjectionMatrix();
}
