// The board, the rider (pose solver) and the skinned rider model.
'use strict';

// ---------- the board: a 140 cm wakeboard after the reference, blue and black with neon green ----------
// Continuous rocker that kicks up at the tips, rounded square tips with a small notch, straight rails, 1.8 cm thick
// under the feet and under a centimetre at the tips, thinning to a crisp rail, and a small fin near each tip. Board
// frame: z along it (nose +z), y up out of the deck. The base rides lift above the physics point (the water line), since
// the water mesh, 0.7-1.4 m between vertices, can sit a touch above the true surface. plate: binding plate thickness.
const BOARD={halfL:0.70, halfW:0.212, tip:0.20, thick:0.018, tipThick:0.007, rocker:0.048, kick:0.014, lift:0.006, plate:0.015};
const BOARD_BLUE='#1d8fe3', BOARD_INK='#111317', NEON='#8fe31a';
const boardHalfLen=u=>BOARD.halfL-BOARD.tip+BOARD.tip*Math.pow(Math.max(0,1-Math.pow(Math.abs(u),2.4)),1/2.4)-0.012*Math.exp(-((u/0.14)**2));
const boardRocker=z=>BOARD.lift-0.004+BOARD.rocker*(z/BOARD.halfL)**2+BOARD.kick*smoothstep(0.45,BOARD.halfL,Math.abs(z))**2;
// a point on the board from u across it (-1..1) and v along it (-1..1): x, the base's height, z, the deck's height
function boardPoint(u,v){
  const z=v*boardHalfLen(u), x=u*BOARD.halfW*(1-0.035*Math.min(1,(z/0.5)**2)), a=Math.abs(u);
  const base=boardRocker(z)+0.0035*smoothstep(0.82,1,a); // the base bevels up into the rails
  const t=(BOARD.tipThick+(BOARD.thick-BOARD.tipThick)*Math.pow(Math.max(0,1-(z/BOARD.halfL)**2),0.8))*(1-0.55*smoothstep(0.7,1,a));
  return [x,base,z,base+t];
}
const boardDeckY=z=>boardPoint(0,z/boardHalfLen(0))[3];
// the deck's graphic: black nose with three blue claw slashes, a neon pin line on the diagonal, blue tail with a
// line-drawn lobster. Seen from above with the nose up, +x is to the left, so x maps the other way round to u.
function paintBoardTop(c){
  const x=c.getContext('2d'), w=c.width, h=c.height, ppm=w/(2*BOARD.halfW), X=m=>w*(0.5-m/(2*BOARD.halfW)), Z=m=>h*(0.5-m/(2*BOARD.halfL));
  x.fillStyle=BOARD_BLUE; x.fillRect(0,0,w,h);
  x.fillStyle=BOARD_INK; x.beginPath(); x.moveTo(X(-0.3),Z(0.04)); x.lineTo(X(0.3),Z(0.34)); x.lineTo(X(0.3),0); x.lineTo(X(-0.3),0); x.closePath(); x.fill();
  x.strokeStyle=NEON; x.lineWidth=0.006*ppm; x.beginPath(); x.moveTo(X(-0.3),Z(0.0)); x.lineTo(X(0.3),Z(0.30)); x.stroke();
  x.lineCap='round';
  for(let k=0;k<3;k++){ // claw slashes, tapering toward the tail
    const o=(k-1)*0.075, a=[X(-0.11+o),Z(0.64+o*0.3)], b=[X(0.12+o),Z(0.40+o*0.3)];
    x.strokeStyle=BOARD_BLUE; x.lineWidth=0.034*ppm; x.beginPath(); x.moveTo(...a); x.quadraticCurveTo(X(0.04+o),Z(0.57+o*0.3),...b); x.stroke();
    x.strokeStyle=BOARD_INK; x.lineWidth=0.012*ppm; x.beginPath(); x.moveTo(X(0.06+o),Z(0.47+o*0.3)); x.lineTo(...b); x.stroke();
  }
  x.fillStyle=NEON; for(let k=0;k<3;k++)x.fillRect(X(0.05-k*0.02),Z(-0.6),0.01*ppm,0.05*ppm);
  x.fillRect(X(0.12),Z(0.13),0.06*ppm,0.008*ppm);
  // the lobster, in line: carapace, tail segments and fan, claws, legs, antennae, eyes
  x.save(); x.translate(X(0),Z(-0.47)); x.rotate(0.45); x.scale(ppm,ppm); x.strokeStyle=BOARD_INK; x.fillStyle=BOARD_INK; x.lineWidth=0.0045; x.lineJoin='round';
  const ell=(cx,cy,rx,ry)=>{x.beginPath(); x.ellipse(cx,cy,rx,ry,0,0,Math.PI*2); x.stroke();};
  ell(0,0,0.032,0.05);
  for(let i=0;i<4;i++){ x.beginPath(); x.ellipse(0,0.06+i*0.026,0.028-i*0.003,0.014,0,0,Math.PI); x.stroke(); }
  for(const s of [-1,0,1]){ x.beginPath(); x.ellipse(s*0.018,0.17,0.012,0.022,s*0.35,0,Math.PI*2); x.stroke(); }
  for(const s of [-1,1]){
    x.beginPath(); x.moveTo(s*0.026,-0.03); x.quadraticCurveTo(s*0.07,-0.06,s*0.06,-0.1); x.stroke();
    x.beginPath(); x.moveTo(s*0.06,-0.1); x.quadraticCurveTo(s*0.1,-0.13,s*0.075,-0.18); x.quadraticCurveTo(s*0.06,-0.14,s*0.05,-0.12); x.stroke();
    x.beginPath(); x.moveTo(s*0.06,-0.1); x.quadraticCurveTo(s*0.03,-0.14,s*0.045,-0.175); x.stroke();
    for(let i=0;i<3;i++){ x.beginPath(); x.moveTo(s*0.03,0.0+i*0.016); x.lineTo(s*0.055,0.012+i*0.02); x.lineTo(s*0.062,0.03+i*0.02); x.stroke(); }
    x.beginPath(); x.moveTo(s*0.01,-0.048); x.bezierCurveTo(s*0.03,-0.12,s*0.11,-0.15,s*0.13,-0.24); x.stroke();
    x.beginPath(); x.arc(s*0.012,-0.052,0.0045,0,Math.PI*2); x.fill();
  }
  x.restore();
  // a thin black line round the deck, just inside the rail
  x.strokeStyle=BOARD_INK; x.lineWidth=0.01*ppm; x.beginPath();
  for(let i=0;i<=200;i++){ const t=i/200*Math.PI*2, u=Math.cos(t)>=0?Math.pow(Math.abs(Math.cos(t)),0.6):-Math.pow(Math.abs(Math.cos(t)),0.6), [px,,pz]=boardPoint(u,Math.sin(t)>=0?1:-1);
    const q=[X(px),Z(pz)]; i?x.lineTo(...q):x.moveTo(...q); }
  x.closePath(); x.stroke();
}
// the base: blue, a black tail section, and the Lobster wordmark across the middle. Seen from below with the nose up,
// +x is to the right, so here x maps straight to u.
function paintBoardBase(c){
  const x=c.getContext('2d'), w=c.width, h=c.height, ppm=w/(2*BOARD.halfW), X=m=>w*(0.5+m/(2*BOARD.halfW)), Z=m=>h*(0.5-m/(2*BOARD.halfL));
  x.fillStyle=BOARD_BLUE; x.fillRect(0,0,w,h);
  x.fillStyle=BOARD_INK; x.beginPath(); x.moveTo(X(-0.3),Z(-0.34)); x.lineTo(X(0.3),Z(-0.04)); x.lineTo(X(0.3),h); x.lineTo(X(-0.3),h); x.closePath(); x.fill();
  x.strokeStyle=NEON; x.lineWidth=0.006*ppm; x.beginPath(); x.moveTo(X(-0.3),Z(-0.30)); x.lineTo(X(0.3),Z(0.0)); x.stroke();
  if(lobsterOk()){ const iw=0.34*ppm, ih=iw*LOBSTER_IMG.naturalHeight/LOBSTER_IMG.naturalWidth; x.drawImage(LOBSTER_IMG,X(0)-iw/2,Z(0.33)-ih/2,iw,ih); }
}
// a quad ladder facing the way it should: flipped if its normal points away from want (checked in the middle of the
// grid, since its corners can be sliver triangles)
function ladderFacing(P,U,want){
  let g=ladderGeo(P,U,false); const n=g.attributes.normal, k=(P.length>>1)*P[0].length+(P[0].length>>1);
  if(n.getX(k)*want[0]+n.getY(k)*want[1]+n.getZ(k)*want[2]<0){ g.dispose(); g=ladderGeo(P,U,true); } return g; }
function boardGeos(){
  const NU=40, NV=80, us=[], top=[], bot=[], uvTop=[], uvBot=[];
  for(let j=0;j<=NU;j++){ const s=-1+2*j/NU; us.push(Math.sign(s)*(1-(1-Math.abs(s))**2)); } // close together toward the rails
  for(let i=0;i<=NV;i++){ const v=-1+2*i/NV, rt=[], rb=[], ut=[], ub=[];
    for(const u of us){ const [x,b,z,t]=boardPoint(u,v); rt.push([x,t,z]); rb.push([x,b,z]);
      ut.push([0.5-x/(2*BOARD.halfW),0.5+z/(2*BOARD.halfL)]); ub.push([0.5+x/(2*BOARD.halfW),0.5+z/(2*BOARD.halfL)]); }
    top.push(rt); bot.push(rb); uvTop.push(ut); uvBot.push(ub); }
  // the rail: round the edge of the grid, deck edge to base edge, bulging a touch outward
  const ring=[];
  for(let j=0;j<=NU;j++)ring.push([0,j]); for(let i=1;i<=NV;i++)ring.push([i,NU]); for(let j=NU-1;j>=0;j--)ring.push([NV,j]); for(let i=NV-1;i>=1;i--)ring.push([i,0]);
  const rail=[], uvR=[], n=ring.length;
  for(let k=0;k<=n;k++){
    const [i,j]=ring[k%n], [ia,ja]=ring[(k+n-1)%n], [ib,jb]=ring[(k+1)%n], t=top[i][j], b=bot[i][j];
    let ox=top[ib][jb][2]-top[ia][ja][2], oz=-(top[ib][jb][0]-top[ia][ja][0]); const ol=Math.hypot(ox,oz)||1; ox/=ol; oz/=ol;
    if(ox*t[0]+oz*t[2]<0){ox=-ox; oz=-oz;}
    const d=t[1]-b[1];
    rail.push([t,[t[0]+ox*0.0012,t[1]-d*0.3,t[2]+oz*0.0012],[b[0]+ox*0.0012,b[1]+d*0.3,b[2]+oz*0.0012],b]); uvR.push([[k/n,0],[k/n,0.3],[k/n,0.7],[k/n,1]]);
  }
  // the rail faces outward: check it on the +x rail, halfway along
  let railG=ladderGeo(rail,uvR,false); const k=NU+NV/2;
  if(railG.attributes.normal.getX(k*4+1)<0){ railG.dispose(); railG=ladderGeo(rail,uvR,true); }
  return {top:ladderFacing(top,uvTop,[0,1,0]), base:ladderFacing(bot,uvBot,[0,-1,0]), rail:railG};
}
// a fin under each tip, swept toward the tip it sits under, and a binding plate (black, neon edge) under each boot
function finGeo(dir){
  const s=new THREE.Shape(); s.moveTo(-0.04,0); s.lineTo(0.034,0); s.quadraticCurveTo(0.03,-0.012,0.022,-0.022); s.quadraticCurveTo(0.012,-0.027,0.004,-0.022); s.closePath();
  const g=new THREE.ExtrudeGeometry(s,{depth:0.004,bevelEnabled:true,bevelThickness:0.0012,bevelSize:0.0012,bevelSegments:2,curveSegments:8});
  g.translate(0,0,-0.002); g.rotateY(dir>0?-Math.PI/2:Math.PI/2); return g;
}
function plateGeo(){
  const L=0.33, W=0.13, r=0.05, T=BOARD.plate+0.001, s=new THREE.Shape(); s.moveTo(-L/2+r,-W/2); s.lineTo(L/2-r,-W/2); s.quadraticCurveTo(L/2,-W/2,L/2,-W/2+r); s.lineTo(L/2,W/2-r); s.quadraticCurveTo(L/2,W/2,L/2-r,W/2);
  s.lineTo(-L/2+r,W/2); s.quadraticCurveTo(-L/2,W/2,-L/2,W/2-r); s.lineTo(-L/2,-W/2+r); s.quadraticCurveTo(-L/2,-W/2,-L/2+r,-W/2);
  const g=new THREE.ExtrudeGeometry(s,{depth:T-0.003,bevelEnabled:true,bevelThickness:0.0015,bevelSize:0.0015,bevelSegments:1,curveSegments:10});
  g.rotateX(-Math.PI/2); g.translate(0,0.0015,0); return g; // lying flat, bottom face on y=0, a millimetre into the deck
}

// ---------- rider ----------
const rider=new THREE.Group(); scene.add(rider);
// the board, plates and fins hang off their own group, so a grab can turn the board against the body (placeBoard)
const board=new THREE.Group(); rider.add(board);
// What is drawn of the board hangs from boardShow. board is where the physics pose has the board (a bail's ragdoll starts
// from it); the shown pose can turn the board under the body on top of that (the float's poke, solveLoose).
const boardShow=new THREE.Group(); board.add(boardShow);
const RM={
  skin:mat(0xd9a37e,{roughness:0.55}),
  vest:mat(0xe63946,{roughness:0.8,map:noiseTex(64,210,60,70,28,3)}),
  shorts:mat(0x1d2d44,{roughness:0.85,map:noiseTex(64,34,48,70,22,5)}),
  hair:mat(0x2b1d14,{roughness:0.9}),
  boardTop:new THREE.MeshPhysicalMaterial({map:texOf(canvasOf(512,1690)),roughness:0.32,metalness:0,clearcoat:0.7,clearcoatRoughness:0.12}),
  boardBase:new THREE.MeshPhysicalMaterial({map:texOf(canvasOf(512,1690)),roughness:0.25,metalness:0,clearcoat:0.8,clearcoatRoughness:0.06}),
  boardRail:new THREE.MeshPhysicalMaterial({color:0x111317,roughness:0.3,metalness:0,clearcoat:0.8,clearcoatRoughness:0.08}),
  plate:new THREE.MeshPhysicalMaterial({color:0x141518,roughness:0.75,metalness:0,sheen:0.3,sheenRoughness:0.6}),
  plateEdge:new THREE.MeshStandardMaterial({color:0x8fe31a,roughness:0.5}),
  bind:mat(0x2a2a2e,{roughness:0.6}),
  accent:mat(0x00b298,{roughness:0.45})
};
const P={}; // parts
{
  const bg=boardGeos();
  boardShow.add(new THREE.Mesh(bg.top,RM.boardTop),new THREE.Mesh(bg.base,RM.boardBase),new THREE.Mesh(bg.rail,RM.boardRail));
  const paintBoard=()=>{ paintBoardTop(RM.boardTop.map.image); paintBoardBase(RM.boardBase.map.image); RM.boardTop.map.needsUpdate=RM.boardBase.map.needsUpdate=true; };
  paintBoard(); if(!lobsterOk())LOBSTER_IMG.addEventListener('load',paintBoard);
  for(const z of [0.585,-0.585]){ const fin=new THREE.Mesh(finGeo(z),RM.boardRail); fin.position.set(0,boardRocker(z)+0.001,z); fin.rotation.x=-Math.atan(2*BOARD.rocker*z/BOARD.halfL**2); boardShow.add(fin); }
  // binding plates under the boots; the skinned model stands its soles on them (setupRig)
  P.bindings=[]; const plate=plateGeo();
  for(const z of [0.26,-0.26]){
    const deck=boardDeckY(z), pl=new THREE.Mesh(plate,[RM.plate,RM.plateEdge]); pl.position.set(0,deck-0.001,z);
    pl.rotation.set(-Math.atan(2*BOARD.rocker*z/BOARD.halfL**2),(z>0?1:-1)*12*DEG,0,'YXZ'); boardShow.add(pl);
    const b=new THREE.Mesh(new THREE.BoxGeometry(0.30,0.1,0.24),RM.bind);b.position.set(0,0.09,z);b.rotation.y=(z>0?1:-1)*12*DEG;boardShow.add(b);
    const liner=new THREE.Mesh(new THREE.BoxGeometry(0.24,0.05,0.16),RM.accent);liner.position.set(0,0.165,z);liner.rotation.y=b.rotation.y;boardShow.add(liner);
    P.bindings.push(b,liner);
  }
  P.pelvis=new THREE.Mesh(new THREE.CylinderGeometry(0.135,0.125,0.2,14),RM.shorts); rider.add(P.pelvis);
  P.torso=limbMesh(0.145,RM.skin); rider.add(P.torso);
  P.vest=new THREE.Mesh(new THREE.CylinderGeometry(0.175,0.15,1,16),RM.vest); rider.add(P.vest);
  P.neck=limbMesh(0.045,RM.skin); rider.add(P.neck);
  P.head=new THREE.Mesh(new THREE.SphereGeometry(0.105,18,14),RM.skin); rider.add(P.head);
  P.hair=new THREE.Mesh(new THREE.SphereGeometry(0.108,18,14,0,Math.PI*2,0,Math.PI*0.55),RM.hair); P.head.add(P.hair); P.hair.position.y=0.015;
  P.face=new THREE.Mesh(new THREE.BoxGeometry(0.16,0.045,0.03),mat(0x111111,{roughness:0.15,metalness:0.2})); P.head.add(P.face); P.face.position.set(0,0.015,0.095);
  P.thighF=limbMesh(0.078,RM.shorts); P.thighB=limbMesh(0.078,RM.shorts); P.shinF=limbMesh(0.06,RM.skin); P.shinB=limbMesh(0.06,RM.skin);
  P.uarmF=limbMesh(0.05,RM.skin); P.uarmB=limbMesh(0.05,RM.skin); P.farmF=limbMesh(0.042,RM.skin); P.farmB=limbMesh(0.042,RM.skin);
  const sph=(r,m)=>{const s=new THREE.Mesh(new THREE.SphereGeometry(r,12,10),m);s.castShadow=true;return s;};
  P.handF=sph(0.045,RM.skin); P.handB=sph(0.045,RM.skin);
  P.shJF=sph(0.068,RM.vest); P.shJB=sph(0.068,RM.vest); P.elJF=sph(0.046,RM.skin); P.elJB=sph(0.046,RM.skin); P.kneeF=sph(0.066,RM.skin); P.kneeB=sph(0.066,RM.skin);
  P.bootF=new THREE.Mesh(new THREE.CylinderGeometry(0.072,0.085,0.17,12),RM.bind); P.bootB=P.bootF.clone();
  for(const k of ['thighF','thighB','shinF','shinB','uarmF','uarmB','farmF','farmB','handF','handB','shJF','shJB','elJF','elJB','kneeF','kneeB','bootF','bootB'])rider.add(P[k]);
  rider.traverse(o=>{ if(o.isMesh){ o.castShadow=true; } });
}
const handle=new THREE.Mesh(new THREE.CylinderGeometry(0.018,0.018,0.36,8),mat(0x111111,{roughness:0.5})); handle.geometry.rotateZ(Math.PI/2); scene.add(handle);
const ropeSegs=[]; {const m=mat(0xe8e4d8,{roughness:0.9});for(let i=0;i<16;i++){const s=new THREE.Mesh(new THREE.CylinderGeometry(0.011,0.011,1,5),m);scene.add(s);ropeSegs.push(s);}}

// joints, all in rider space: board along z (nose +z), chest facing -x, feet locked in the bindings
const makeJoints=()=>({hips:V3(),hipF:V3(),hipB:V3(),kneeF:V3(),kneeB:V3(),footF:V3(0,0.07,0.26),footB:V3(0,0.07,-0.26),sh:V3(),shF:V3(),shB:V3(),elF:V3(),elB:V3(),handF:V3(),handB:V3(),head:V3(),C:V3(),torsoDir:V3(),axis:V3(),handle:V3(),handleAxis:V3(),look:V3(),headUp:V3(0,1,0),headLeft:V3(0,0,1),poleF:V3(),poleB:V3(),kneePoleF:V3(),kneePoleB:V3(),ropeH:V3(0,0,1),phi:0,holdF:1,holdB:1,gripS:1,crane:V3(),boardQ:new THREE.Quaternion(),grabPt:V3()});
const J=makeJoints();   // the physics pose (see JD below for the pose that is shown)
const FACING=-1; // regular stance: chest faces local -x
const COM_H=0.9;  // the centre of mass, this far above the board standing: in the air the body turns about it, not the feet
// the rider's frame (the board) for orientation q: on the water it is the physics point; in the air the centre of mass
// (where the board's point would put it without the trick) follows the flight path and the board swings round it
function riderOrigin(q,out){ out.copy(R.pos); if(R.state==='air')out.add(_ro.set(0,COM_H,0).applyQuaternion(R.baseQuat)).sub(_ro.set(0,COM_H,0).applyQuaternion(q)); return out; }
// the rider's orientation in the air: the spin about the vertical on top of the takeoff heading, then flip and roll
function airQuat(out){ return out.setFromAxisAngle(UP,R.spin*DEG).multiply(R.baseQuat).multiply(_aq2.setFromAxisAngle(_ro.set(1,0,0),R.flip*DEG)).multiply(_aq2.setFromAxisAngle(_ro.set(0,0,1),R.roll*DEG)); }
const _ro=V3(), _aq2=new THREE.Quaternion();
let LEG=0.47; const BOARD_C=V3(0,0.07,0); // thigh/shin length and ankle centre; the skinned model swaps in its own
// where each grab takes hold of the board: indy/tail with the back hand, melon/nose with the front. The indy is caught
// toward the back binding (never behind it), where the tucked back foot holds the board up near the hand
const GRAB_PT={Indy:V3(FACING*0.22,0.05,-0.16),Tail:V3(0,0.05,-0.67),Melon:V3(-FACING*0.22,0.05,0.08),Nose:V3(0,0.05,0.67)};
// A grab runs on a clock while its button is held: the knees come up and the hand reaches the board by GRAB_CATCH, then
// the tweak comes in, fully by GRAB_FULL. Let go and the clock runs back GRAB_BACK times as fast, so the legs come back
// under the rider before the hand returns to the handle, the order real riders use. The pose eases along both curves and
// follows the clock through a soft spring (GRAB_EASE), so nothing starts, stops or turns round with a jolt. Each tweak is how the board turns
// against the body at full stretch, in degrees in the rider's frame: pitch nose down (+), roll heel edge up (+), shifty
// with the nose swinging across in front of the chest (-). The boned leg straightens to `straight` of its full length
// and the other knee tucks to `tuck`. `chest` is where the shoulders turn to reach it, in degrees from square to the toe
// side toward the nose (+) or the tail (-), so the waist folds forward over the grab rather than arching back.
const GRAB_CATCH=0.15, GRAB_FULL=0.48, GRAB_BACK=2;
const GRAB_EASE=0.07;         // seconds: how softly the pose follows the clock
const GRAB_STYLE={
  Melon:{front:true, pitch:28, roll:30, yaw:-20, bone:'F', straight:0.93, tuck:0.55, chest:35},
  Indy: {front:false,pitch:18, roll:-30,yaw:-20, bone:'F', straight:0.93, tuck:0.55, chest:0},
  Nose: {front:true, pitch:-40,roll:0,  yaw:15,  bone:'B', straight:0.93, tuck:0.5,  chest:45},
  Tail: {front:false,pitch:35, roll:8,  yaw:-15, bone:'F', straight:0.93, tuck:0.5,  chest:-40},
};
const GRAB_CROUCH=1.45;       // knees up for a grab: the board comes to the hand, the chest doesn't go to the board
const GRAB_FOLD=[1.25,3];     // the most the waist folds toward the grab at the catch and at full tweak, as far as the hand needs
const GRAB_ARM=0.5;           // grabbing shoulder to grab point the fold aims for, a little inside the arm's reach
const smootherstep=(a,b,x)=>{ const t=clamp((x-a)/(b-a),0,1); return t*t*t*(t*(6*t-15)+10); }; // eases in and out, no jolt at either end
const grabReach=t=>smootherstep(0,GRAB_CATCH,t);                                // the hand's way to the board
const grabTweak=t=>smootherstep(GRAB_CATCH-0.04,GRAB_FULL,t);                    // the tweak as shown, starting as the hand closes
const grabStretch=t=>clamp((t-GRAB_CATCH)/(GRAB_FULL-GRAB_CATCH),0,1);           // how far into the tweak the clock is (the rules)
// critically damped follow toward a target, stable at any frame time; o[k] is the value and o[k+'V'] its rate
function easeTo(o,k,target,time,dt){ const w=2/time, x=w*dt, e=1/(1+x+0.48*x*x+0.235*x*x*x), c=o[k]-target, tmp=(o[k+'V']+w*c)*dt;
  o[k+'V']=(o[k+'V']-w*tmp)*e; o[k]=target+(c+tmp)*e; }
// the bindings' ankle points on the board (setupRig moves them onto the model's soles); J.footF/J.footB are where they
// are in the rider's frame once the board has turned
const BIND={F:V3(0,0.07,0.26),B:V3(0,0.07,-0.26)};
const _b=V3(), _pt=V3(), _pd=V3(), _hx=V3(), _hy=V3(), _hm=new THREE.Matrix4(), _hf=V3(), _hd=V3();
const crouchOf=p=>lerp(p.crouch,GRAB_CROUCH,p.grab.reach);
// where the hips sit for this crouch: on the line from the board to the centre of mass (p.axis), dropping and sitting
// back as the knees bend
function hipsAt(p,out){ const c=crouchOf(p); out.copy(BOARD_C).addScaledVector(p.axis,2*LEG*(0.989-0.426*c)); out.x-=FACING*0.07*c; return out; }
// The tweak. In the air the body stays on its flight path and the board moves under it. At the full tweak it's turned
// all the way and placed so the boned leg is nearly straight and the other knee tucked: the hip joints sit 0.11 m either
// side of the hips, so the hips can be anywhere on a circle round the line between the bindings, and the point taken
// swings the board up toward the grabbing shoulder. On the way there the board turns and moves in step with the tweak,
// so its path is as smooth as the tweak itself. Sets the board's group and the feet, the grab point and the board's turn
// (J.boardQ) in the rider's frame.
const HIP_Z=V3(0,0,0.11), _bq=new THREE.Quaternion(), _be=new THREE.Euler(), _b1=V3(), _b2=V3(), _b3=V3(), _b4=V3(), _b5=V3(), _b6=V3();
function grabQuat(name,s,out){ const st=GRAB_STYLE[name]; return out.setFromEuler(_be.set(st.pitch*DEG*s,st.yaw*DEG*s,st.roll*DEG*s,'YXZ')); }
function placeBoard(p){
  const gp=p.grab, st=gp.name?GRAB_STYLE[gp.name]:null, s=st?gp.tweak:0;
  _bq.identity(); _b5.set(0,0,0);
  if(st&&s!==0){
    grabQuat(gp.name,1,_bq);
    const H=hipsAt(p,_b1), full=2*LEG;
    const LF=(st.bone==='F'?st.straight:st.tuck)*full, LB=(st.bone==='F'?st.tuck:st.straight)*full;
    const cF=_b2.copy(BIND.F).applyQuaternion(_bq).sub(HIP_Z), cB=_b3.copy(BIND.B).applyQuaternion(_bq).add(HIP_Z);
    const u=_b4.subVectors(cF,cB), D=u.length(); u.multiplyScalar(1/D);
    const a=(LB*LB-LF*LF+D*D)/(2*D), r=Math.sqrt(Math.max(0,LB*LB-a*a)); cB.addScaledVector(u,a); // the circle's centre
    // which way round it: toward where the hips are untweaked (above the board), swung toward the place that would put
    // the grab at the shoulder, but never most of the way round, so the hips can't swing through the board
    _b5.subVectors(H,cB); _b5.addScaledVector(u,-_b5.dot(u)); const hl=Math.max(_b5.length(),1e-6); _b5.multiplyScalar(1/hl);
    cF.copy(GRAB_PT[gp.name]).applyQuaternion(_bq).add(_b6.set(0,-0.42,(st.front?-1:1)*0.19)); cF.addScaledVector(u,-cF.dot(u)).multiplyScalar(1/hl);
    const pl=cF.length(); if(pl>0.9)cF.multiplyScalar(0.9/pl);
    cF.add(_b5).normalize();
    _b5.copy(H).sub(cB).addScaledVector(cF,-r).multiplyScalar(s); // the full tweak's board origin (hips - (centre + r * that way)), in step
    grabQuat(gp.name,s,_bq);
  }
  board.quaternion.copy(_bq); board.position.copy(_b5); J.boardQ.copy(_bq);
  J.footF.copy(BIND.F).applyQuaternion(_bq).add(_b5); J.footB.copy(BIND.B).applyQuaternion(_bq).add(_b5);
  if(gp.name)J.grabPt.copy(GRAB_PT[gp.name]).applyQuaternion(_bq).add(_b5);
}
// The grip. Riding: chest and shoulders square to the handle, both hands overhand either side of centre, arms at one fixed
// reach with a slight bend; when the rider hangs back or crouches it's the body that moves, so the handle ends up low in
// front of the belly. Rotating (spins, flips): the handle is pulled in to the waist on the rope's side and stays there
// while the body turns under it, so it travels round the waist: both hands on it in front, the near hand alone on a side
// (the free arm out for balance), and both again behind the back, where it is handed across: the handle pass.
const GRIP_HALF=0.09, ARM_DROP=40*DEG, WAIST_R=0.2; // half the gap between the hands; arms below "straight out from the chest"; pulled-in radius
const _g1=V3(), _g2=V3(), _g3=V3();
function handleAt(sh,torso,C,reach,shHalf,out){
  _hf.copy(C).addScaledVector(torso,-C.dot(torso)).normalize();                            // straight out from the chest
  _hf.multiplyScalar(Math.cos(ARM_DROP)).addScaledVector(torso,-Math.sin(ARM_DROP));       // tipped down toward the belly
  const d=shHalf-GRIP_HALF; return out.copy(sh).addScaledVector(_hf,Math.sqrt(Math.max(0.01,reach*reach-d*d)));
}
// how firmly the left hand holds the bar, by where the rope is (phi: 0 straight ahead of the hips, + to the rider's left):
// from just right of centre, round the left side, to just past behind the back. The right hand mirrors it.
// (back: in a slide with the line behind the back the pass is done close in behind, within ten degrees of straight
// behind, so that held square with the back to the boat one hand has the handle and the other arm is free to balance)
function holdWeight(phi,back){ const a=phi/DEG; return a>-150?smoothstep(-70,-45,a):back>0?smoothstep(lerp(-150,-170,back),lerp(-168,-180,back),a):smoothstep(-150,-168,a); }
// How far round the chest turns for a rope at phi: toward it, as far as a spine turns. Sliding on the water (back, 0..1:
// how much of a slide it is) the rope can sit behind the rider for as long as they like, so there the chest comes back
// square as the rope crosses the spine instead of going from one shoulder to the other in a step.
function chestTo(phi,back){ const c=clamp(phi,-Math.PI/2,Math.PI/2), a=Math.abs(phi); return back>0&&a>Math.PI/2?c*lerp(1,Math.sin(a),back):c; }
// where the bar is and where the hands are; never further from a shoulder than the arm can reach
function placeGrip(p,sh,shF,shB,shHalf,reach,armMax){
  const torso=J.torsoDir, axis=J.axis, pull=p.pull, gp=p.grab, gr=gp.name?gp.reach:0, front=gr>0&&GRAB_STYLE[gp.name].front;
  if(p.handleFree){ J.handle.copy(p.handle); J.handleAxis.copy(p.handleAxis); }
  else{
    handleAt(sh,torso,J.C,reach,shHalf,_g1);
    _g2.copy(J.hips).addScaledVector(torso,0.12).addScaledVector(J.ropeH,WAIST_R);   // pulled in: at the waist, rope side
    J.handle.copy(_g1).lerp(_g2,pull);
    _g3.crossVectors(torso,J.ropeH).normalize(); if(_g3.dot(axis)<0)_g3.negate();      // the bar lies square to the rope
    J.handleAxis.copy(axis).lerp(_g3,pull).normalize();
    // grabbing, the other hand drives the handle low into the front hip, which keeps the boat from pulling them round
    if(gr>0){ _g2.copy(J.hips).addScaledVector(torso,0.1).addScaledVector(J.C,0.2).addScaledVector(axis,0.1);
      _g3.crossVectors(p.axis,J.ropeH).normalize(); if(_g3.dot(axis)<0)_g3.negate(); // square to the rope, level with the hips: the folded torso tips it otherwise
      J.handle.lerp(_g2,gr); J.handleAxis.lerp(_g3,gr).normalize(); }
  }
  J.holdF=p.handleFree?0:1-pull*(1-holdWeight(J.phi,p.back)); J.holdB=p.handleFree?0:1-pull*(1-holdWeight(-J.phi,p.back));
  if(gr>0&&!p.handleFree){ if(front)J.holdB=lerp(J.holdB,1,gr); else J.holdF=lerp(J.holdF,1,gr); }
  // a hand off the bar goes out to the side for balance
  _g1.copy(shF).addScaledVector(axis,0.4).addScaledVector(J.C,0.15).addScaledVector(torso,-0.15);
  J.handF.copy(_g1).lerp(_g2.copy(J.handle).addScaledVector(J.handleAxis,GRIP_HALF),J.holdF);
  _g1.copy(shB).addScaledVector(axis,-0.4).addScaledVector(J.C,0.15).addScaledVector(torso,-0.15);
  J.handB.copy(_g1).lerp(_g2.copy(J.handle).addScaledVector(J.handleAxis,-GRIP_HALF),J.holdB);
  if(gr>0)(front?J.handF:J.handB).lerp(J.grabPt,gr); // and the grabbing hand takes the board
  if(p.bail>0){J.handF.copy(J.shF).add(_hd.set(Math.sin(p.bail*11)*0.5,0.2+Math.cos(p.bail*8)*0.4,0.3));J.handB.copy(J.shB).add(_hd.set(Math.cos(p.bail*9)*0.5,0.1+Math.sin(p.bail*10)*0.4,-0.3));}
  for(const [h,s] of [[J.handF,shF],[J.handB,shB]]){ _hd.subVectors(h,s); const L=_hd.length(); if(L>armMax)h.copy(s).addScaledVector(_hd,armMax/L); }
}
function solvePose(p){
  const c=crouchOf(p), B=p.axis;
  hipsAt(p,J.hips);
  // a deep lean would pull the front foot out of its binding: slide the hips back within reach of both feet
  for(let k=0;k<2;k++)for(const s of [1,-1]){
    const foot=s>0?J.footF:J.footB; _pd.copy(foot).sub(J.hips); _pd.z-=s*0.11;
    const L=_pd.length(), max=2*LEG*0.985; if(L>max)J.hips.addScaledVector(_pd,1-max/L);
  }
  J.hipF.copy(J.hips); J.hipF.z+=0.11; J.hipB.copy(J.hips); J.hipB.z-=0.11;
  ik2(J.hipF,J.footF,LEG,LEG,_pt.set(FACING,0,0.3),J.kneeF); ik2(J.hipB,J.footB,LEG,LEG,_pt.set(FACING,0,-0.15),J.kneeB);
  // toward the tow point, from the hips
  const toPyl=_pd.copy(p.pylon).sub(J.hips).normalize();
  const hDir=V3(toPyl.x,0,toPyl.z); if(hDir.lengthSq()<1e-4)hDir.set(0,0,1); hDir.normalize();
  // the chest turns from sideways toward the rope, no further than a spine can turn, and mostly stays with the hips while
  // rotating so the handle can go round the back; the torso follows the body line, folding a little as the knees bend
  J.ropeH.copy(hDir); J.phi=Math.atan2(hDir.z,FACING*hDir.x); // rider's left is +z while the chest faces -x
  const gp=p.grab, gr=gp.name?gp.reach:0;
  const psi=lerp(chestTo(J.phi,p.back)*p.twist*(1-0.55*p.pull),gr>0?GRAB_STYLE[gp.name].chest*DEG:0,gr);
  const C=J.C.set(FACING*Math.cos(psi),0,Math.sin(psi));
  const torsoDir=J.torsoDir.copy(B).addScaledVector(C,0.08+0.22*c);
  // a grab folds the body at the waist toward the board, as far as the grabbing shoulder needs to reach it and no further
  if(gr>0){
    _pt.copy(J.grabPt).sub(J.hips); _pt.y=0; _pt.multiplyScalar(1/Math.max(_pt.length(),0.3)); // fades out as it passes under the hips, never flips
    _hd.copy(torsoDir); const side=GRAB_STYLE[gp.name].front?0.19:-0.19, fMax=lerp(GRAB_FOLD[0],GRAB_FOLD[1],gp.tweak);
    // fold f: the torso tipped toward the board, and how far the grabbing shoulder is from the grab point then
    const fold=f=>{ torsoDir.copy(_hd).addScaledVector(_pt,f*gr).addScaledVector(C,0.3*gr).normalize();
      _hy.crossVectors(torsoDir,C).normalize(); return _hx.copy(J.hips).addScaledVector(torsoDir,0.5).addScaledVector(_hy,side).distanceTo(J.grabPt); };
    let f=1, d=fold(f);
    while(d>GRAB_ARM&&f<fMax){ const f2=Math.min(fMax,f+0.1), d2=fold(f2);
      if(d2<=GRAB_ARM){ f+=(f2-f)*(d-GRAB_ARM)/Math.max(d-d2,1e-6); break; } // where it comes in reach, between the steps
      f=f2; d=d2; }
    // the waist eases after the fold it needs (how far and which way) rather than jumping to it
    _pd.copy(_pt).multiplyScalar(f*gr).addScaledVector(C,0.3*gr);
    for(const a of ['x','y','z'])easeTo(gp.lean,a,_pd[a],GRAB_EASE,p.dt);
    torsoDir.copy(_hd).add(gp.lean).normalize();
  } else { gp.lean.set(0,0,0); gp.lean.xV=gp.lean.yV=gp.lean.zV=0; }
  if(p.bail>0){torsoDir.x+=Math.sin(p.bail*9)*0.6;torsoDir.z+=Math.cos(p.bail*7)*0.6;}
  torsoDir.normalize();
  J.sh.copy(J.hips).addScaledVector(torsoDir,0.5);
  const axis=J.axis.crossVectors(torsoDir,C).normalize(); // the rider's left; with the regular stance that's the front shoulder
  J.shF.copy(J.sh).addScaledVector(axis,0.19); J.shB.copy(J.sh).addScaledVector(axis,-0.19);
  J.head.copy(J.sh).addScaledVector(torsoDir,0.21).addScaledVector(C,0.03);
  placeGrip(p,J.sh,J.shF,J.shB,0.19,p.armReach,0.57);
  // elbows hang down and a little out; an arm reaching for the board takes its elbow out and back, clear of the chest
  const poleF=V3().copy(torsoDir).multiplyScalar(-0.8).addScaledVector(axis,0.45);
  const poleB=V3().copy(torsoDir).multiplyScalar(-0.8).addScaledVector(axis,-0.45);
  if(gr>0){ const front=GRAB_STYLE[gp.name].front; _pt.copy(axis).multiplyScalar(front?1:-1).addScaledVector(C,-0.6).addScaledVector(torsoDir,-0.2).normalize();
    (front?poleF:poleB).lerp(_pt,gr); }
  ik2(J.shF,J.handF,0.29,0.28,poleF,J.elF); ik2(J.shB,J.handB,0.29,0.28,poleB,J.elB); J.poleF.copy(poleF); J.poleB.copy(poleB);
  // head turns toward what the rider is watching, as far as a neck allows (about 80° either side of the chest)
  const look=J.look.copy(p.look).sub(J.head).normalize();
  for(let i=0;i<8;i++){ _hx.copy(look).addScaledVector(torsoDir,-look.dot(torsoDir)); _hy.copy(C).addScaledVector(torsoDir,-C.dot(torsoDir));
    if(_hx.normalize().dot(_hy.normalize())>=0.17)break; look.addScaledVector(_hy,0.3).normalize(); }
  _hy.copy(torsoDir).addScaledVector(look,-torsoDir.dot(look)).normalize(); _hx.crossVectors(_hy,look); J.headUp.copy(_hy); J.headLeft.copy(_hx);
}
// the primitive rider (shown when the model can't load), placed on the joints
function placeParts(){
  const J=JD, B=poseParams.axis, torsoDir=J.torsoDir;
  P.pelvis.position.copy(J.hips); P.pelvis.quaternion.setFromUnitVectors(UP,B);
  placeLimb(P.torso,V3().copy(J.hips).addScaledVector(torsoDir,0.04),J.sh);
  placeLimb(P.vest,V3().copy(J.hips).addScaledVector(torsoDir,0.09),V3().copy(J.sh).addScaledVector(torsoDir,0.03));
  placeLimb(P.neck,J.sh,J.head);
  P.head.position.copy(J.head); P.head.quaternion.setFromRotationMatrix(_hm.makeBasis(J.headLeft,J.headUp,J.look));
  placeLimb(P.thighF,J.hipF,J.kneeF); placeLimb(P.thighB,J.hipB,J.kneeB); placeLimb(P.shinF,J.kneeF,J.footF); placeLimb(P.shinB,J.kneeB,J.footB);
  placeLimb(P.uarmF,J.shF,J.elF); placeLimb(P.uarmB,J.shB,J.elB); placeLimb(P.farmF,J.elF,J.handF); placeLimb(P.farmB,J.elB,J.handB);
  P.handF.position.copy(J.handF); P.handB.position.copy(J.handB);
  P.shJF.position.copy(J.shF); P.shJB.position.copy(J.shB); P.elJF.position.copy(J.elF); P.elJB.position.copy(J.elB); P.kneeF.position.copy(J.kneeF); P.kneeB.position.copy(J.kneeB);
  _b.copy(J.kneeF).sub(J.footF).normalize(); P.bootF.position.copy(J.footF).addScaledVector(_b,0.07); P.bootF.quaternion.setFromUnitVectors(UP,_b);
  _b.copy(J.kneeB).sub(J.footB).normalize(); P.bootB.position.copy(J.footB).addScaledVector(_b,0.07); P.bootB.quaternion.setFromUnitVectors(UP,_b);
}

// ---------- v0.11 "Loose": how the body moves (docs/superpowers/specs/2026-12-08-loose-design.md) ----------
// Two poses are kept. J, above, is the pose as v0.10 solved it: the physics pose. The board's tweak, the feet and what a
// bail's ragdoll starts from come from it, so none of that moves with this layer. JD is the pose that is shown: the same
// feet, with a posture for each edge, springs between the game and the body, the beats of a jump and an idle on top.
// The model, the handle and the rope follow JD; the cameras frame J's hips and head and look through JD's eyes.
const JD=makeJoints();
// A posture is the numbers the solver needs on top of the body line. First five follow the knees, the rest the shoulders:
//   hipX  hips toward the heels (+) or the toes, m      hipZ  toward the lead foot (+), m      sit  added to the crouch
//   kneeF, kneeB  where each knee points along the board (the front knee's, the back knee's)
//   pitch  the chest's fold forward, added to what the crouch gives      open  how far the chest turns to the rope (0..1)
//   aimF, aimN, aimU  where the arms aim the handle from the hips: ahead of the chest, toward the lead hip, up, m
//   ext   how long the arms are (1 = the reach)      level  how far the shoulders stay level with the horizon (0..1)
//   drop  the lead shoulder low (-) or high, rad
// At cruise, sit back over the heels and reach forward with the lead shoulder slightly lower.
const POSE_N=13, POSTURES=new Float32Array([
  /* heelside riding */  0.05,-0.02, 0.04, 0.30,-0.12,   0.00, 1.00, 0.40, 0.03,-0.02, 1.01, 0.8,  0,
  /* heelside loaded */  0.08,-0.04, 0.14, 0.34,-0.10,   0.05, 1.00, 0.34, 0.05,-0.05, 1.03, 0.8,  0,
  /* flat riding     */  0.06,-0.035,0.04, 0.36,-0.21,   0.11, 0.62, 0.54, 0.08, 0.19, 0.99, 0.6, -0.06,
  /* flat loaded     */  0.08,-0.05, 0.20, 0.38,-0.26,   0.14, 0.68, 0.44, 0.06, 0.10, 0.98, 0.6, -0.05,
  /* toeside riding  */ -0.10, 0.01,-0.10, 0.24, 0.10,  -0.15, 0.22, 0.22,-0.05, 0.02, 0.90, 0.5, -0.10,
  /* toeside loaded  */ -0.12,-0.01, 0.06, 0.28, 0.06,  -0.09, 0.25, 0.20,-0.06,-0.02, 0.93, 0.5, -0.10,
  /* in the air      */ -0.02, 0.03, 0.00, 0.30,-0.15,   0.00, 0.80, 0.26, 0.06, 0.02, 0.90, 0.35, 0]);
const PV=new Float64Array(POSE_N);
// the blend: eK and eS are the edge (-1 toeside .. +1 heelside) as the knees and as the shoulders have it, l the load
function postureBlend(eK,eS,l,air){
  for(let i=0;i<POSE_N;i++){ const e=i<5?eK:eS, a=Math.min(1,Math.abs(e)), row=(e>=0?0:4)*POSE_N+i;
    const edge=lerp(POSTURES[row],POSTURES[row+POSE_N],l), flat=lerp(POSTURES[2*POSE_N+i],POSTURES[3*POSE_N+i],l);
    PV[i]=lerp(lerp(flat,edge,a),POSTURES[6*POSE_N+i],air); }
}
// The springs. Each channel follows its target as a damped spring would (frequency in Hz, damping ratio, response: how
// much of a step in the target goes straight into its speed), stepped with the spring's exact solution for the frame, so
// any frame time gives the same curve and none can blow up. Reaction channels have no target but zero: the game kicks
// their speed (a landing, a snatch on the line, the water shoving a foot up) and they ring out.
const SPRING_TYPES=[ // f, zeta, response
  [2.4,0.85,0],   // 0 knees and hips taking an edge: quick
  [1.4,0.65,0],   // 1 shoulders, chest and arms following it a beat later, with a little overshoot
  [2.2,1.0,0],    // 2 the load and the line's weight: no bounce
  [2.4,0.8,0],    // 3 the chest's turn to the rope
  [2.0,0.4,0],    // 4 the hips' bounce on a landing: down, back up past it, settled in about 0.7 s
  [1.6,0.5,0],    // 5 the chest folding forward on a landing and the arms dipping: after the knees
  [2.3,0.28,0],   // 6 the wobble of a landing off axis: loose
  [4.5,0.5,0],    // 7 a knee giving as the water shoves its foot up: fast
  [3.4,0.5,0],    // 8 the elbows giving when the line snatches
  [2.2,0.9,0],    // 9 the head
  [2.2,0.55,0],   // 10 an arm that is off the handle
  [5.0,1.0,0],    // 11 a hand letting go and taking hold
];
const S_EK=0,S_ES=1,S_LD=2,S_TN=3,S_AIR=4,S_PSI=5,S_SIDE=6,S_HIPY=7,S_CP=8,S_AU=9,S_WOB=10,S_KF=11,S_KB=12,S_ARM=13,S_HYAW=14,S_HPIT=15,
  S_FX=16,S_FY=17,S_FZ=18,S_GX=19,S_GY=20,S_GZ=21,S_HOLDF=22,S_HOLDB=23,S_N=24;
const S_TYPE=new Uint8Array([0,1,2,2,2,3,1,4,5,5,6,7,7,8,9,9,10,10,10,10,10,10,11,11]);
const SPX=new Float64Array(S_N), SPV=new Float64Array(S_N), SPT=new Float64Array(S_N), SPP=new Float64Array(S_N);
const SCA=new Float64Array(SPRING_TYPES.length), SCB=new Float64Array(SPRING_TYPES.length), SCC=new Float64Array(SPRING_TYPES.length), SCD=new Float64Array(SPRING_TYPES.length), SCR=new Float64Array(SPRING_TYPES.length);
// idle: the idle motion's size (1, or 0 under prefers-reduced-motion: set from SHAKE on the first frame); react: the
// landing's follow-through (1; the probe switches it off to measure it); x, tg: each channel and its target
const LOOSE={idle:null,react:1,x:SPX,v:SPV,tg:SPT,types:SPRING_TYPES,
  names:['edgeKnees','edgeShoulders','load','tension','air','chestTurn','side','hipBounce','chestFold','armDip','wobble','kneeF','kneeB','armGive','headYaw','headPitch',
    'freeFx','freeFy','freeFz','freeBx','freeBy','freeBz','holdF','holdB']};
function springPrep(dt){ // this frame's step for each type of spring: [x-target, v] -> [A B; C D] [x-target, v]
  for(let k=0;k<SPRING_TYPES.length;k++){ const s=SPRING_TYPES[k], w=2*Math.PI*s[0], z=s[1];
    if(z>=1){ const E=Math.exp(-w*dt); SCA[k]=E*(1+w*dt); SCB[k]=E*dt; SCC[k]=-E*w*w*dt; SCD[k]=E*(1-w*dt); }
    else{ const a=z*w, wd=w*Math.sqrt(1-z*z), E=Math.exp(-a*dt), c=Math.cos(wd*dt), sn=Math.sin(wd*dt);
      SCA[k]=E*(c+a/wd*sn); SCB[k]=E*sn/wd; SCC[k]=-E*w*w/wd*sn; SCD[k]=E*(c-a/wd*sn); }
    SCR[k]=s[2]*z*w; }
}
function springStep(i){ const k=S_TYPE[i], t=SPT[i], e=SPX[i]-t, v=SPV[i]+SCR[k]*(t-SPP[i]);
  SPX[i]=t+SCA[k]*e+SCB[k]*v; SPV[i]=SCC[k]*e+SCD[k]*v; SPP[i]=t; }
function springSnap(i){ SPX[i]=SPP[i]=SPT[i]; SPV[i]=0; }
// what the shown pose is solved from: the body line and the grab's clock are the physics pose's; the rest is its own
const poseD={crouch:0.3,pull:0,back:0,press:0,bail:0,dt:1/60,handleFree:false,armReach:0.57*0.96,axis:null,pylon:null,up:null,handle:null,handleAxis:null,look:V3(),
  grab:{name:null,reach:0,tweak:0,lean:Object.assign(V3(),{xV:0,yV:0,zV:0})},
  lay:0,hipX:0,hipZ:0,hipY:0,tilt:0,poke:0,kneeF:0.3,kneeB:-0.15,pitch:0,psi:0,level:0.6,drop:0,lead:1,aimF:0.33,aimN:0,aimU:0.03,ext:0.94,armOut:0,armUp:0,holdF:1,holdB:1,
  freeF:V3(),freeB:V3(),offKind:0,off:0,tl:9,leadYaw:0,leadPitch:0,leadW:0,idleYaw:0,idlePitch:0,idleSide:0,snap:true};
const LS={init:false,lead0:1,state:'riding',hF:0,hB:0,vF:0,vB:0,feet:false,tn:0,takeLoad:0,toeT:0,toeOff:false,toeHeld:0,toeW:0,offT:0,offKind:0,fl:0,press:0,headSide:1,ragT:-1,ragW:0};
const RAG_JOINTS=['hips','hipF','hipB','kneeF','kneeB','sh','shF','shB','elF','elB','handF','handB','head'], RAG_DIRS=['C','torsoDir','axis','look','headUp','headLeft'];
const ragOff=RAG_JOINTS.map(()=>V3()), ragDir=RAG_DIRS.map(()=>V3());
const _l1=V3(),_l2=V3(),_l3=V3(),_l4=V3(),_l5=V3(),_l6=V3(),_ik1=V3(),_ik2=V3();
// two-bone IK as ik2 does it (js/07-boat.js), without making vectors
function ik2n(root,target,l1,l2,pole,out){
  const d=_ik1.copy(target).sub(root); let dist=d.length(); if(dist<1e-5){out.copy(root).addScaledVector(pole,l1);return;}
  dist=Math.min(dist,(l1+l2)*0.995); d.multiplyScalar(1/d.length());
  const a=(l1*l1+dist*dist-l2*l2)/(2*dist), hh=Math.sqrt(Math.max(0,l1*l1-a*a));
  const p=_ik2.copy(pole).addScaledVector(d,-pole.dot(d)); if(p.lengthSq()<1e-6)p.set(0,0,1).addScaledVector(d,-d.z); p.normalize();
  out.copy(root).addScaledVector(d,a).addScaledVector(p,hh);
}
// Once a frame, after the physics pose: read the game, kick and step the springs, and set poseD. tl: seconds to the
// water (in the air); fresh: the rider has just been put back on the water (a reset), so nothing carries over.
function looseUpdate(dt,tl,fresh){
  const p=poseD, P=poseParams, st=R.state, riding=st==='riding', air=st==='air';
  if(LOOSE.idle===null)LOOSE.idle=SHAKE;
  p.axis=P.axis; p.pylon=P.pylon; p.up=P.up; p.handle=P.handle; p.handleAxis=P.handleAxis; p.handleFree=P.handleFree; p.pull=P.pull; p.back=P.back; p.bail=P.bail; p.dt=dt;
  p.grab.name=P.grab.name; p.grab.reach=P.grab.reach; p.grab.tweak=P.grab.tweak;
  const snap=fresh||!LS.init||st==='bail'; LS.init=true;
  // the edge the weight is on (R.heel: riding in line, the one that was built; sliding, the trailing one too), as a share
  // of what this stance can build: all a switch rider has looks like all of it
  const eTop=R.switchStance?SWITCH_EDGE:1, e=riding?clamp(R.heel/eTop,-1,1):0;
  const hl=Math.hypot(P.pylon.x,P.pylon.z)||1, phi=Math.atan2(P.pylon.z,FACING*P.pylon.x); let lead=clamp(1.6*P.pylon.z/hl,-1,1);
  // A raley (R.lay, eased): the frame is laid out along the line (js/12-visuals.js), so the rope is over the head and says
  // nothing about which foot leads or where the chest should turn: those stay as they were at the lip. In it the legs
  // go long, the back arches, the arms reach up the line and nothing tucks.
  const lay=p.lay=air&&R.lay>0?smootherstep(0,1,R.lay):0;
  if(riding)LS.lead0=lead; else if(lay>0){ lead=lerp(lead,LS.lead0,lay); p.pull*=1-lay; }
  const tn=R.tension/(RIDER_M*G), rate=LOOSE.react;
  springPrep(dt);
  // ---- kicks ----
  if(!snap&&dt>0.002){
    if(LS.state==='air'&&riding&&R.lastLanding&&rate>0){ // touchdown: how hard, and how far off axis
      const L=R.lastLanding, vn=L.vn, err=Math.max(L.spinErr,L.flipErr,L.rollErr), heavy=smoothstep(5.3,7,vn), off=smoothstep(10,32,err);
      const res=R.spin-180*Math.round(R.spin/180), sgn=(res||R.flip||R.roll)<0?-1:1;
      SPV[S_HIPY]+=rate*(0.25*vn+1.1*heavy); SPV[S_CP]+=rate*(0.6*vn+2.2*heavy); SPV[S_AU]-=rate*0.36*vn;
      SPV[S_WOB]+=rate*sgn*(3.3*off+0.5*heavy);
      if(Math.max(off,heavy)>0.35){ LS.offT=OFF_LAND; LS.offKind=heavy>off?1:2; }
    }
    if(LS.state==='riding'&&air)LS.takeLoad=SPX[S_LD];
    // the water under each foot: a shove up bends that knee, more where the two differ
    if(riding){ const q=R.renderQuat, nx=2*(q.x*q.z+q.w*q.y), nz=1-2*(q.x*q.x+q.y*q.y);   // the board's nose over the water
      const onF=R.on>=0, hF=onF?R.pos.y:waterAt(R.pos.x+nx*0.26,R.pos.z+nz*0.26,boatZ,simTime), hB=onF?R.pos.y:waterAt(R.pos.x-nx*0.26,R.pos.z-nz*0.26,boatZ,simTime);   // on a feature there is no chop under the feet
      if(LS.feet){ const vF=(hF-LS.hF)/dt, vB=(hB-LS.hB)/dt, dF=clamp(vF-LS.vF,-2.5,2.5), dB=clamp(vB-LS.vB,-2.5,2.5), m=(dF+dB)/2;
        SPV[S_KF]+=1.6*(dF-m)+0.5*m; SPV[S_KB]+=1.6*(dB-m)+0.5*m; LS.vF=vF; LS.vB=vB; } else LS.vF=LS.vB=0;
      LS.hF=hF; LS.hB=hB; LS.feet=true; } else LS.feet=false;
    if(tn>LS.tn)SPV[S_ARM]+=0.22*Math.min(tn-LS.tn,1.5);   // the line snatching: the elbows give
  }
  if(dt>0.002||snap){ LS.state=st; LS.tn=tn; }
  // ---- targets ----
  SPT[S_EK]=e; SPT[S_ES]=e; SPT[S_LD]=riding?R.load:0; SPT[S_TN]=tn; SPT[S_AIR]=air?1:0;
  SPT[S_HIPY]=SPT[S_CP]=SPT[S_AU]=SPT[S_WOB]=SPT[S_KF]=SPT[S_KB]=SPT[S_ARM]=0;
  if(snap){ for(let i=0;i<=S_ARM;i++)springSnap(i); LS.toeT=LS.offT=LS.toeW=LS.toeHeld=0; LS.toeOff=false; LS.feet=false; LS.takeLoad=0; }
  else for(let i=0;i<=S_ARM;i++)if(i!==S_PSI&&i!==S_SIDE)springStep(i);
  const eK=SPX[S_EK], eS=SPX[S_ES], l=clamp(SPX[S_LD],0,1), airW=clamp(SPX[S_AIR],0,1), tnS=SPX[S_TN];
  postureBlend(eK,eS,l,airW);
  // the beats of a jump: the pop through the lip, the float, the reach for the water
  const popUp=riding&&R.popT>0?smoothstep(0,0.6,1-R.popT/0.35):0;
  const popAir=air&&(R.popped||LS.takeLoad>0.3)?1-smoothstep(0.1,0.26,R.airT):0, pop=Math.max(popUp,popAir);
  const reach=air&&R.vel.y<0&&!R.grab.name?(1-smoothstep(0.12,0.34,tl))*(1-smoothstep(0.45,0.85,R.shape)):0;
  // The float. After the pop the knees draw up and the board comes to the body by the top of the jump, the back knee
  // more than the front so the board pokes out ahead; the chest folds a little over it and the handle comes in to the
  // lead hip. All of it by the size of the air (what is flown and what is left of it), so a hop off chop hardly tucks,
  // and less for a rider opening out of a rotation. Then the legs reach.
  const flT=air?smoothstep(FLOAT_AIR[0],FLOAT_AIR[1],R.airT+tl)*smoothstep(0.1,0.42,R.airT)*smoothstep(0.16,0.5,tl)*smoothstep(0.03,0.28,R.shape):0;
  const flL=lay>0?flT*(1-lay):flT, fl=LS.fl=snap?flL:damp(LS.fl,flL,9,dt), poke=p.poke=air?Math.min(fl,smoothstep(0.04,0.3,tl))*(1-0.6*P.pull):0;
  // idle: weight shifting, breath, the hands and shoulders working. Small, and smaller on an edge or under load
  const A=LOOSE.idle*(riding?1-0.5*Math.min(1,Math.abs(eK))-0.3*l:air?0.3:0), t=simTime;
  let crouchT;
  if(riding)crouchT=0.42+0.4*R.load+0.55*R.landComp+0.12*Math.abs(R.steer)/eTop+clamp((R.fw.y/G-1)*0.25,-0.12,0.3)+PV[2]
    +A*0.022*(Math.sin(2.3*t)+0.6*Math.sin(3.37*t+1.1));
  else if(air){ // long out of the pop, up for the float, more by the stick, and all the way for a grab
    const base=0.34+0.96*R.shape;
    crouchT=R.grab.name?0.55+0.75*R.shape:base+Math.max(0,FLOAT_TUCK-base)*flT; }
  else crouchT=0.6;
  // The board's own moves. A press (LS.press, eased after R.press: + the end at the frame's +z) puts the weight over
  // that end, sat a little lower; a slide is ridden sat down into it.
  const prT=riding&&R.press!==0?Math.sign(R.press)*smoothstep(0,1,Math.abs(R.press)):0;
  if(snap)LS.press=prT; else if(prT!==0||LS.press!==0){ LS.press=damp(LS.press,prT,18,dt); if(prT===0&&Math.abs(LS.press)<1e-4)LS.press=0; }
  const pr=p.press=LS.press;
  if(riding&&(pr!==0||p.back>0))crouchT+=PRESS_SIT*Math.abs(pr)+SLIDE_SIT*p.back;
  if(riding&&R.on>=0)crouchT+=PARK_SIT;   // on a feature: knees soft
  if(lay>0)crouchT=lerp(crouchT,RALEY_LEGS,lay);
  crouchT=lerp(lerp(crouchT,0.14,pop),0.3,reach);
  if(snap)p.crouch=clamp(crouchT,0,1.6); else p.crouch=damp(p.crouch,clamp(crouchT,0,1.6),pop>0?16:riding?9:8,dt);
  // knees: each one's give tips the pelvis and shifts the weight over it; together they are the hips' bounce
  const gF=clamp(SPX[S_KF],-0.07,0.09), gB=clamp(SPX[S_KB],-0.07,0.09);
  p.lead=lead; p.tilt=(gF-gB)*0.5-FLOAT_TILT*poke;
  p.hipX=PV[0]+A*0.007*Math.sin(1.47*t+2)-0.03*pop;
  p.hipZ=PV[1]*lead+(gF-gB)*0.35-FLOAT_BACK*poke+A*0.016*(Math.sin(1.19*t+0.4)+0.5*Math.sin(1.93*t));
  p.hipY=clamp(SPX[S_HIPY],-0.07,0.17)+(gF+gB)*0.3;
  p.kneeF=lerp(-PV[4],PV[3],(lead+1)/2); p.kneeB=lerp(-PV[3],PV[4],(lead+1)/2);
  if(pr!==0){ p.hipZ+=PRESS_HIPS*pr; p.tilt+=0.025*pr; }   // over the pressed end, the pelvis tipped with the board
  // chest and arms: under load the handle comes in to the hip; when the line goes soft it drifts out and up
  const pullIn=riding?smoothstep(0.7,2.2,tnS):0, soft=1-smoothstep(0.08,0.3,tnS);
  p.pitch=PV[5]+clamp(SPX[S_CP],-0.2,0.6)-0.06*pop+FLOAT_FOLD*fl+A*0.012*Math.sin(1.76*t);
  if(lay>0)p.pitch-=RALEY_ARCH*lay;
  p.level=PV[11]; p.drop=PV[12]*lead; p.idleSide=A*0.012*Math.sin(1.31*t+0.3);
  p.aimF=PV[7]-0.05*pullIn+0.04*soft-0.07*fl+A*0.008*Math.sin(3.83*t);
  p.aimN=PV[8]*lead+0.08*fl+A*0.012*Math.sin(2.05*t+0.9);
  p.aimU=PV[9]-0.03*pullIn+0.05*soft-0.05*pop+0.03*fl+A*(0.008*Math.sin(1.76*t+0.5)+0.008*Math.sin(2.7*t+1.3));
  p.ext=PV[10]-0.05*soft-0.1*fl; p.armOut=clamp(SPX[S_ARM],-0.03,0.07); p.armUp=clamp(SPX[S_AU],-0.2,0.08);
  if(riding&&R.on>=0){ p.ext+=PARK_ARMS; p.armOut+=PARK_ARMOUT; }   // and the arms out for balance
  // the handle as the rider has it (R.reach): pulled in, the elbows fold and the bar comes low to the lead hip; let out,
  // the arms go long and the chest goes a little way after them
  if(R.reach!==0){ const rin=Math.max(0,R.reach), rout=Math.max(0,-R.reach);
    p.ext+=ARMS_OUT*rout-ARMS_IN*rin; p.aimF+=0.05*rout-0.1*rin; p.aimN+=0.08*rin*lead; p.aimU+=0.04*rout-0.03*rin; p.pitch+=0.07*rout-0.03*rin; }
  p.idleYaw=A*(0.05*Math.sin(0.83*t+1)+0.03*Math.sin(2.1*t)); p.idlePitch=A*0.025*Math.sin(0.7*t+2.2);
  // the chest turns to the rope as far as the posture opens it; loading winds the shoulders against the line
  SPT[S_PSI]=chestTo(phi,P.back)*PV[6]*(1-0.55*P.pull)-0.16*l*lead*(1-airW);
  if(lay>0)SPT[S_PSI]*=1-lay;
  if(snap)springSnap(S_PSI); else springStep(S_PSI);
  p.psi=SPX[S_PSI];
  // hands: the pass round the back as before, eased. The trailing hand comes off after a heavy landing or one off axis,
  // and on a long, relaxed toeside glide (TOE_DWELL s of it: not loading, the line not hauling, not cutting hard across,
  // which is when both hands are wanted). A hand that has come off stays off a good second and takes hold again
  // unhurried: never a flick. Only the line wanting both hands at once brings a trailing hand back sooner.
  const easy=riding&&l<0.15&&!R.loading&&R.landComp<0.05, across=Math.abs(R.vel.x);
  if(easy&&eS<-0.55&&tnS<1.2&&across<3.4)LS.toeT=Math.min(TOE_DWELL,LS.toeT+dt); else LS.toeT=Math.max(0,LS.toeT-4*dt);
  if(!LS.toeOff){ if(LS.toeT>=TOE_DWELL){ LS.toeOff=true; LS.toeHeld=0; } }
  else{ LS.toeHeld+=dt;
    if(!riding||R.loading||l>0.35||tnS>2.2||(LS.toeHeld>=TOE_MIN&&!(easy&&eS<-0.35&&tnS<1.9&&across<4.3)))LS.toeOff=false; }
  LS.toeW=clamp(LS.toeW+(LS.toeOff?dt/0.3:-dt/0.5),0,1);
  LS.offT=Math.max(0,LS.offT-dt);
  const offLand=LS.offT>0?smoothstep(0,0.35,LS.offT):0, offToe=smoothstep(0,1,LS.toeW), off=Math.max(offLand,offToe);
  p.off=off; p.offKind=offLand>offToe?LS.offKind:0;
  SPT[S_HOLDF]=(1-P.pull*(1-holdWeight(phi,P.back)))*(lead<0?1-off:1); SPT[S_HOLDB]=(1-P.pull*(1-holdWeight(-phi,P.back)))*(lead<0?1:1-off);
  if(lay>0){ SPT[S_HOLDF]=lerp(SPT[S_HOLDF],1,lay); SPT[S_HOLDB]=lerp(SPT[S_HOLDB],1,lay); }   // both hands on the bar
  if(snap){ springSnap(S_HOLDF); springSnap(S_HOLDB); } else { springStep(S_HOLDF); springStep(S_HOLDB); }
  p.holdF=clamp(SPX[S_HOLDF],0,1); p.holdB=clamp(SPX[S_HOLDB],0,1);
  // the head leads a rotation: over the shoulder it is turning toward, until the landing comes round
  const sv=R.spinVel, fv=R.flipVel, rv=R.rollVel;
  p.leadW=air?Math.max(smoothstep(150,300,Math.abs(sv)),smoothstep(150,300,Math.abs(fv)),smoothstep(150,300,Math.abs(rv))):0;
  p.leadYaw=clamp(Math.sign(sv)*smoothstep(150,300,Math.abs(sv))+Math.sign(fv)*smoothstep(150,300,Math.abs(fv)),-1,1)*62*DEG;
  p.leadPitch=-Math.sign(rv)*smoothstep(150,300,Math.abs(rv))*34*DEG;
  p.tl=air?tl:9; p.snap=snap;
}
// where the bar is and where the hands are, for the shown pose: the arms aim the handle at a point by the hips and are as
// long as the posture has them; the bar stays on the rope's side of the body, out of the body and over the thighs
function placeGripD(p,sh,shF,shB,shHalf,reach,armMax){
  const Jx=JD, torso=Jx.torsoDir, axis=Jx.axis, pull=p.pull, gp=p.grab, gr=gp.name?gp.reach:0, front=gr>0&&GRAB_STYLE[gp.name].front;
  if(p.handleFree){ Jx.handle.copy(p.handle); Jx.handleAxis.copy(p.handleAxis); }
  else{
    // Where the arms aim the bar: the posture's point by the hips, but never round the far side of the body from the
    // rope, no more than HANDLE_SIDE off the rope's bearing as seen down the body line. On a hard toeside the rope comes
    // from behind the lead hip, and the bar comes round to that hip rather than the rope through the belly.
    const B=p.axis, Cp=_g2.copy(Jx.C).addScaledVector(B,-Jx.C.dot(B)).normalize(), Lp=_g3.crossVectors(B,Cp);
    const rad=Math.hypot(p.aimF,p.aimN), rb=Math.atan2(Jx.ropeH.dot(Lp),Jx.ropeH.dot(Cp));
    let df=Math.atan2(p.aimN,p.aimF)-rb; df-=2*Math.PI*Math.round(df/(2*Math.PI)); const az=rb+clamp(df,-HANDLE_SIDE,HANDLE_SIDE);
    _g1.copy(Jx.hips).addScaledVector(Cp,rad*Math.cos(az)).addScaledVector(Lp,rad*Math.sin(az)).addScaledVector(B,p.aimU).sub(sh).normalize();
    const d=shHalf-GRIP_HALF, len=Math.sqrt(Math.max(0.01,reach*reach*p.ext*p.ext-d*d));
    Jx.handle.copy(sh).addScaledVector(_g1,len).addScaledVector(Jx.ropeH,p.armOut).addScaledVector(torso,p.armUp);
    // out of the body: no nearer the body line than a forearm's width
    _g1.subVectors(Jx.handle,Jx.hips); _g1.addScaledVector(B,-_g1.dot(B)); const r=_g1.length();
    if(r<1e-3)Jx.handle.addScaledVector(Cp,0.2); else if(r<0.2)Jx.handle.addScaledVector(_g1,(0.2-r)/r);
    // no further from the shoulders than the arms are long
    _g1.subVectors(Jx.handle,sh); const far=_g1.length(), most=Math.sqrt(Math.max(0.01,armMax*armMax*0.98-d*d)); if(far>most)Jx.handle.copy(sh).addScaledVector(_g1,most/far);
    // and over the thighs: sat deep, the handle rides just above the lap and the rope clears the knees
    ropeOverThigh(Jx,p,Jx.hipF,Jx.kneeF); ropeOverThigh(Jx,p,Jx.hipB,Jx.kneeB); ropeOverThigh(Jx,p,Jx.hipF,Jx.kneeF);
    _g2.copy(Jx.hips).addScaledVector(torso,0.12).addScaledVector(Jx.ropeH,WAIST_R);   // pulled in: at the waist, rope side
    Jx.handle.lerp(_g2,pull);
    _g3.crossVectors(torso,Jx.ropeH).normalize(); const sq=_g3.dot(axis); if(sq<0)_g3.negate();   // the bar lies square to the rope
    Jx.handleAxis.copy(axis).lerp(_g3,pull).normalize();
    if(p.lay>0){ // laid out: the arms long over the head, up the line to the boat, the bar across it and in line with the shoulders
      _g1.copy(p.pylon).sub(sh).normalize(); _g2.copy(sh).addScaledVector(_g1,Math.sqrt(Math.max(0.01,armMax*armMax*0.94-d*d)));
      Jx.handle.lerp(_g2,p.lay); _g3.copy(axis).addScaledVector(_g1,-axis.dot(_g1)); Jx.handleAxis.lerp(_g3,p.lay).normalize(); }
    // which end is whose flips as the rope passes a shoulder: there the one hand holding has the bar by its middle
    Jx.gripS=lerp(1,clamp(Math.abs(sq)*3,0,1),smoothstep(0.7,1,pull)*(1-gr));
    if(gr>0){ _g2.copy(Jx.hips).addScaledVector(torso,0.1).addScaledVector(Jx.C,0.2).addScaledVector(axis,0.1);
      _g3.crossVectors(p.axis,Jx.ropeH).normalize(); if(_g3.dot(axis)<0)_g3.negate();
      Jx.handle.lerp(_g2,gr); Jx.handleAxis.lerp(_g3,gr).normalize(); }
  }
  const gh=GRIP_HALF*Jx.gripS;
  Jx.holdF=p.handleFree?0:p.holdF; Jx.holdB=p.handleFree?0:p.holdB;
  if(gr>0&&!p.handleFree){ if(front)Jx.holdB=lerp(Jx.holdB,1,gr); else Jx.holdF=lerp(Jx.holdF,1,gr); }
  // a holding arm is only so long: the bar comes to the hand, not the hand off the bar
  if(!p.handleFree&&gr<1){ const lim=armMax*0.995;
    _g2.copy(Jx.handle).addScaledVector(Jx.handleAxis,gh).sub(shF); let L=_g2.length(); if(L>lim)Jx.handle.addScaledVector(_g2,-(1-lim/L)*Jx.holdF*(1-gr));
    _g2.copy(Jx.handle).addScaledVector(Jx.handleAxis,-gh).sub(shB); L=_g2.length(); if(L>lim)Jx.handle.addScaledVector(_g2,-(1-lim/L)*Jx.holdB*(1-gr)); }
  Jx.handF.copy(shF).add(p.freeF).lerp(_g2.copy(Jx.handle).addScaledVector(Jx.handleAxis,gh),Jx.holdF);
  Jx.handB.copy(shB).add(p.freeB).lerp(_g2.copy(Jx.handle).addScaledVector(Jx.handleAxis,-gh),Jx.holdB);
  // a hand on its way to or from the bar goes round the body, not through it
  if(Jx.holdF<1)outOfBody(Jx,Jx.handF,0.17,1-Jx.holdF); if(Jx.holdB<1)outOfBody(Jx,Jx.handB,0.17,1-Jx.holdB);
  if(gr>0)(front?Jx.handF:Jx.handB).lerp(Jx.grabPt,gr);
  if(p.bail>0){Jx.handF.copy(shF).add(_hd.set(Math.sin(p.bail*11)*0.5,0.2+Math.cos(p.bail*8)*0.4,0.3));Jx.handB.copy(shB).add(_hd.set(Math.cos(p.bail*9)*0.5,0.1+Math.sin(p.bail*10)*0.4,-0.3));}
  _hd.subVectors(Jx.handF,shF); let L=_hd.length(); if(L>armMax)Jx.handF.copy(shF).addScaledVector(_hd,armMax/L);
  _hd.subVectors(Jx.handB,shB); L=_hd.length(); if(L>armMax)Jx.handB.copy(shB).addScaledVector(_hd,armMax/L);
}
// pushes a point out from the line of the spine (hips to shoulders) to r, as far as w says
function outOfBody(Jx,v,r,w){
  const a=_l5.subVectors(Jx.sh,Jx.hips), o=_l6.subVectors(v,Jx.hips); o.addScaledVector(a,-clamp(o.dot(a)/a.lengthSq(),0,1));
  const d=o.length(); if(d<r&&d>1e-4)v.addScaledVector(o,(r-d)/d*w);
}
// Lifts the handle until the first metre of rope is a thigh's thickness clear of this thigh (hip to knee): the nearest
// points of the two segments, and up the body line by what is missing.
const ROPE_CLEAR=0.105, HANDLE_SIDE=100*DEG;
// the float: the air (seconds, takeoff to water) it comes in over; the crouch at its fullest; the hips toward the tail
// and the pelvis tipped that way (m); the chest's fold; and the poke, the board turned under the body (pitch: tail up,
// yaw: tail toward the heels, roll, rad, and lifted, m), which with the hips back is the back knee folded more than
// the front
// hands off: how long a relaxed toeside glide lasts before the trailing hand comes off, and the least it then stays off
// (s); how long a landing's balance arm is out, its unhurried return included (s)
const TOE_DWELL=1.5, TOE_MIN=1.1, OFF_LAND=1.0;
// a free hand from its shoulder: toward that side, ahead of the chest and up the spine, m. Rows: any arm off the handle;
// the trailing hand on a relaxed toeside; after a heavy landing; after a landing off axis. FREE_WOB: how far it rides
// against the chest's swing, m for each unit of lean. FREE_CURL: how much of a grip an open hand keeps.
const FREE_ARM=new Float32Array([0.46,0.10,-0.20,  0.30,-0.20,-0.42,  0.34,-0.16,-0.40,  0.48,-0.12,-0.19]), FREE_WOB=0.6, FREE_CURL=0.1;
const RALEY_LEGS=0.24, RALEY_ARCH=0.26;   // laid out: the crouch the legs are left with, and how far the chest lifts off the body line (an arch)
const FLOAT_AIR=[0.5,1.0], FLOAT_TUCK=1.18, FLOAT_BACK=0.05, FLOAT_TILT=0.02, FLOAT_FOLD=0.2, POKE=[13*DEG,-10*DEG,0,0];
function ropeOverThigh(Jx,p,hip,knee){
  const d1=_l5.subVectors(p.pylon,Jx.handle).normalize(), d2=_l6.subVectors(knee,hip), r=_g2.subVectors(Jx.handle,hip);
  const e=d2.lengthSq(), f=d2.dot(r), c=d1.dot(r), b=d1.dot(d2), den=e-b*b; if(e<1e-6)return;
  let u=den>1e-6?clamp((b*f-c*e)/den,0,1):0, t=(b*u+f)/e;
  if(t<0){ t=0; u=clamp(-c,0,1); } else if(t>1){ t=1; u=clamp(b-c,0,1); }
  r.addScaledVector(d1,u).addScaledVector(d2,-t);   // from the thigh's nearest point to the rope's
  const dist=r.length(); if(dist>=ROPE_CLEAR)return;
  const up=dist>1e-4?r.dot(p.axis)/dist:1;
  Jx.handle.addScaledVector(p.axis,up>0?(ROPE_CLEAR-dist)/Math.max(0.4,up):ROPE_CLEAR+dist);
}
// The shown pose. solvePose's structure, with the posture's numbers and the springs' in it. As a grab's hand reaches the
// board (gr -> 1) every addition fades out, so a grab and its tweak are the pose they were.
function solveLoose(p){
  const Jx=JD, c=crouchOf(p), B=p.axis, gp=p.grab, gr=gp.name?gp.reach:0, k=1-gr, snap=p.snap;
  // the board is the physics pose's, but for the float's poke (turned about its middle under the body, tail up and out)
  // and a press (pitched onto one end, about a point toward that end, so the other lifts clear of the water)
  const pk=p.poke*k, pr=p.press; Jx.grabPt.copy(J.grabPt);
  if(pk>1e-4||pr!==0){
    if(pk>1e-4){ boardShow.quaternion.setFromEuler(_be.set(POKE[0]*pk,POKE[1]*pk,POKE[2]*pk,'YXZ')); boardShow.position.set(0,POKE[3]*pk,0); }
    else { boardShow.quaternion.identity(); boardShow.position.set(0,0,0); }
    if(pr!==0){ const th=PRESS_PITCH*pr, zp=pr>0?PRESS_PIVOT:-PRESS_PIVOT;
      boardShow.quaternion.premultiply(_bq.setFromAxisAngle(RX,th)); boardShow.position.applyQuaternion(_bq); boardShow.position.y+=zp*Math.sin(th); boardShow.position.z+=zp*(1-Math.cos(th)); }
    Jx.boardQ.copy(J.boardQ).multiply(boardShow.quaternion);
    Jx.footF.copy(BIND.F).applyQuaternion(boardShow.quaternion).add(boardShow.position).applyQuaternion(board.quaternion).add(board.position);
    Jx.footB.copy(BIND.B).applyQuaternion(boardShow.quaternion).add(boardShow.position).applyQuaternion(board.quaternion).add(board.position); }
  else { boardShow.quaternion.identity(); boardShow.position.set(0,0,0); Jx.footF.copy(J.footF); Jx.footB.copy(J.footB); Jx.boardQ.copy(J.boardQ); }
  hipsAt(p,Jx.hips); Jx.hips.x-=FACING*p.hipX*k; Jx.hips.z+=p.hipZ*k; Jx.hips.addScaledVector(B,-p.hipY*k);
  // within reach of both feet, and no closer to either than a knee folds. The model's pelvis sits square to the body
  // line, so leaning along the board lifts one hip joint and drops the other: the reach is measured from there
  const hz=_l4.set(0,0,1).addScaledVector(B,-B.z).normalize().multiplyScalar(0.11);
  for(let n=0;n<2;n++){
    _pd.copy(Jx.footF).sub(Jx.hips).sub(hz); let L=_pd.length(); const max=2*LEG*0.975, min=2*LEG*0.3;
    if(L>max)Jx.hips.addScaledVector(_pd,1-max/L); else if(L<min&&L>1e-4)Jx.hips.addScaledVector(_pd,(1-min/L)*k);
    _pd.copy(Jx.footB).sub(Jx.hips).add(hz); L=_pd.length();
    if(L>max)Jx.hips.addScaledVector(_pd,1-max/L); else if(L<min&&L>1e-4)Jx.hips.addScaledVector(_pd,(1-min/L)*k);
  }
  if(gr>0)Jx.hips.lerp(J.hips,gr);
  Jx.hipF.copy(Jx.hips); Jx.hipF.z+=0.11; Jx.hipF.y-=p.tilt*k; Jx.hipB.copy(Jx.hips); Jx.hipB.z-=0.11; Jx.hipB.y+=p.tilt*k;
  Jx.kneePoleF.set(FACING,0,lerp(p.kneeF,0.3,gr)); Jx.kneePoleB.set(FACING,0,lerp(p.kneeB,-0.15,gr));
  ik2n(Jx.hipF,Jx.footF,LEG,LEG,Jx.kneePoleF,Jx.kneeF); ik2n(Jx.hipB,Jx.footB,LEG,LEG,Jx.kneePoleB,Jx.kneeB);
  // toward the tow point, from the hips
  const toPyl=_pd.copy(p.pylon).sub(Jx.hips).normalize();
  const hDir=Jx.ropeH.set(toPyl.x,0,toPyl.z); if(hDir.lengthSq()<1e-4)hDir.set(0,0,1); hDir.normalize();
  Jx.phi=Math.atan2(hDir.z,FACING*hDir.x);
  const psi=lerp(p.psi,gr>0?GRAB_STYLE[gp.name].chest*DEG:0,gr);
  const C=Jx.C.set(FACING*Math.cos(psi),0,Math.sin(psi));
  // the torso: along the body line, folded forward by the crouch and the posture, and bent to the side as far as keeps
  // the shoulders level with the horizon (as far as the posture cares to), plus the wobble of a bad landing
  const L0=_l1.crossVectors(B,C).normalize(), bu=B.dot(p.up);
  const a=clamp(Math.atan2(-L0.dot(p.up),Math.max(0.3,bu)),-0.4,0.4)*p.level*smoothstep(0.2,0.7,bu)+p.drop;
  SPT[S_SIDE]=-Math.tan(a)+p.idleSide; if(snap)springSnap(S_SIDE); else springStep(S_SIDE);
  const side=(SPX[S_SIDE]+clamp(SPX[S_WOB],-0.4,0.4))*k;
  const torsoDir=Jx.torsoDir.copy(B).addScaledVector(C,lerp(0.06+0.2*c+p.pitch,0.08+0.22*c,gr)).addScaledVector(L0,side);
  if(gr>0){ // the fold toward the board, as solvePose has it
    _pt.copy(Jx.grabPt).sub(Jx.hips); _pt.y=0; _pt.multiplyScalar(1/Math.max(_pt.length(),0.3));
    _hd.copy(torsoDir); const sd=GRAB_STYLE[gp.name].front?0.19:-0.19, fMax=lerp(GRAB_FOLD[0],GRAB_FOLD[1],gp.tweak);
    let f=1, d=grabFold(Jx,_hd,_pt,C,f,gr,sd);
    while(d>GRAB_ARM&&f<fMax){ const f2=Math.min(fMax,f+0.1), d2=grabFold(Jx,_hd,_pt,C,f2,gr,sd);
      if(d2<=GRAB_ARM){ f+=(f2-f)*(d-GRAB_ARM)/Math.max(d-d2,1e-6); break; }
      f=f2; d=d2; }
    _pd.copy(_pt).multiplyScalar(f*gr).addScaledVector(C,0.3*gr);
    easeTo(gp.lean,'x',_pd.x,GRAB_EASE,p.dt); easeTo(gp.lean,'y',_pd.y,GRAB_EASE,p.dt); easeTo(gp.lean,'z',_pd.z,GRAB_EASE,p.dt);
    torsoDir.copy(_hd).add(gp.lean).normalize();
  } else { gp.lean.set(0,0,0); gp.lean.xV=gp.lean.yV=gp.lean.zV=0; }
  if(p.bail>0){torsoDir.x+=Math.sin(p.bail*9)*0.6;torsoDir.z+=Math.cos(p.bail*7)*0.6;}
  torsoDir.normalize();
  Jx.sh.copy(Jx.hips).addScaledVector(torsoDir,0.5);
  const axis=Jx.axis.crossVectors(torsoDir,C).normalize();
  Jx.shF.copy(Jx.sh).addScaledVector(axis,0.19); Jx.shB.copy(Jx.sh).addScaledVector(axis,-0.19);
  Jx.head.copy(Jx.sh).addScaledVector(torsoDir,0.21).addScaledVector(C,0.03);
  // An arm off the handle is a balance arm: out to the side, nearly straight, a little behind the chest and below the
  // shoulder (FREE_ARM: lower and further back trailing on a toeside or reaching for the water after a heavy landing,
  // wider and higher after one off axis). As the chest swings in a wobble the arm goes the other way, staying out over
  // the water. Each hand is sprung toward where its arm wants to be.
  const trail=p.lead<0?1:-1, wob=clamp(SPX[S_WOB],-0.4,0.4);   // the trailing hand is the front one riding switch
  for(let s=1;s>=-1;s-=2){
    let o=FREE_ARM[0], f=FREE_ARM[1], u=FREE_ARM[2];
    if(s===trail&&p.off>0){ const r=3*(p.offKind+1); o=lerp(o,FREE_ARM[r],p.off); f=lerp(f,FREE_ARM[r+1],p.off); u=lerp(u,FREE_ARM[r+2],p.off); }
    const t=_l2.copy(axis).multiplyScalar(s*o).addScaledVector(C,f).addScaledVector(torsoDir,u+FREE_WOB*s*wob*k);
    const i=s>0?S_FX:S_GX; SPT[i]=t.x; SPT[i+1]=t.y; SPT[i+2]=t.z;
    if(snap){ springSnap(i); springSnap(i+1); springSnap(i+2); } else { springStep(i); springStep(i+1); springStep(i+2); }
    (s>0?p.freeF:p.freeB).set(SPX[i],SPX[i+1],SPX[i+2]);
  }
  placeGripD(p,Jx.sh,Jx.shF,Jx.shB,0.19,p.armReach,0.57);   // (0.57: the stick arm, straight)
  // Elbows hang down and a little out; an arm reaching for the board takes its elbow out and back, clear of the chest.
  // Whatever way an elbow is told to point, there is a place for the hand (in line with it) where that says nothing
  // and the elbow would flip; so each elbow follows its bidding only as fast as the bidding is clear, and otherwise
  // stays where it was.
  // On a toeside, with the handle held in at the hip, they tuck in by the ribs and point back.
  const tuck=clamp(-SPX[S_ES],0,1), pa=0.45-0.3*tuck, pc=-(0.2+0.5*tuck)*k;
  const poleF=_l2.copy(torsoDir).multiplyScalar(-0.8).addScaledVector(axis,pa).addScaledVector(C,pc);
  const poleB=_l3.copy(torsoDir).multiplyScalar(-0.8).addScaledVector(axis,-pa).addScaledVector(C,pc);
  if(gr>0){ const front=GRAB_STYLE[gp.name].front; _pt.copy(axis).multiplyScalar(front?1:-1).addScaledVector(C,-0.6).addScaledVector(torsoDir,-0.2).normalize();
    (front?poleF:poleB).lerp(_pt,gr); }
  elbowPole(Jx.poleF,poleF,Jx.shF,Jx.handF,Jx.elF,p.dt,snap); elbowPole(Jx.poleB,poleB,Jx.shB,Jx.handB,Jx.elB,p.dt,snap);
  ik2n(Jx.shF,Jx.handF,0.29,0.28,Jx.poleF,Jx.elF); ik2n(Jx.shB,Jx.handB,0.29,0.28,Jx.poleB,Jx.elB);
  // The head. It turns toward what the rider watches as far as a neck allows (yaw and pitch against the chest, sprung);
  // through a rotation it leads, over the shoulder the body is turning toward, until the landing comes into view; and
  // it keeps its eyes level with the horizon while the body leans under it, as far as a neck tilts.
  const Cp=_l1.copy(C).addScaledVector(torsoDir,-C.dot(torsoDir)).normalize();
  const look=Jx.look.copy(p.look).sub(Jx.head).normalize();
  let yaw=Math.atan2(look.dot(axis),look.dot(Cp)), pit=Math.asin(clamp(look.dot(torsoDir),-1,1));
  if(Math.abs(yaw)>105*DEG)yaw=LS.headSide*78*DEG; else if(Math.abs(yaw)>12*DEG)LS.headSide=Math.sign(yaw);   // behind: stay over the shoulder it was on
  const seen=Math.abs(yaw)<80*DEG?smoothstep(0.6,0.3,p.tl):0, w=p.leadW*(1-seen);
  SPT[S_HYAW]=clamp(lerp(yaw,p.leadYaw,w),-78*DEG,78*DEG)+p.idleYaw; SPT[S_HPIT]=clamp(lerp(pit,p.leadPitch,w),-40*DEG,34*DEG)+p.idlePitch;
  if(snap){ springSnap(S_HYAW); springSnap(S_HPIT); } else { springStep(S_HYAW); springStep(S_HPIT); }
  yaw=clamp(SPX[S_HYAW],-84*DEG,84*DEG); pit=clamp(SPX[S_HPIT],-48*DEG,42*DEG);
  look.copy(Cp).multiplyScalar(Math.cos(pit)*Math.cos(yaw)).addScaledVector(axis,Math.cos(pit)*Math.sin(yaw)).addScaledVector(torsoDir,Math.sin(pit));
  const u0=_l2.copy(torsoDir).addScaledVector(look,-torsoDir.dot(look)).normalize();                         // up as the neck has it
  const lev=0.8*smoothstep(0.1,0.6,torsoDir.dot(p.up)), u1=_l3.copy(torsoDir).lerp(p.up,lev); u1.addScaledVector(look,-u1.dot(look));
  if(u1.lengthSq()>1e-4){ u1.normalize(); const ang=Math.acos(clamp(u0.dot(u1),-1,1)), lim=30*DEG; u0.lerp(u1,ang>lim?lim/ang:1).normalize(); }
  Jx.headUp.copy(u0); Jx.headLeft.crossVectors(u0,look);
  // looking right over a shoulder, the neck cranes: the head comes forward of the chest and a little off that shoulder.
  // Wearing the helmet camera it cranes the way the head faces as well, chin out, which carries the lens out over the
  // collar and the shoulder it looks across instead of through them (lensRoom, below, does the rest).
  const cw=smoothstep(40*DEG,75*DEG,Math.abs(yaw))*k, cs=yaw<0?-1:1;
  Jx.crane.copy(C).multiplyScalar(0.6*cw).addScaledVector(axis,-0.3*cs*cw);
  if(CAMS[cam.mode].id==='helmet')Jx.crane.addScaledVector(look,HELMET_CRANE);
  Jx.head.addScaledVector(Jx.crane,0.1);
}
// out: the way this elbow points this frame. want: the way it is told to; el: where the elbow was last frame.
function elbowPole(out,want,sh,hand,el,dt,snap){
  const d=_l5.subVectors(hand,sh), L=d.length(); if(L<1e-5){ out.copy(want); return; } d.multiplyScalar(1/L);
  const wl=want.length()||1; want.addScaledVector(d,-want.dot(d)); const m=want.length()/wl;   // how clear the bidding is, 0..1
  const was=_l6.subVectors(el,sh); was.addScaledVector(d,-was.dot(d)); const wm=was.length();
  if(snap||wm<0.02||m>0.999){ out.copy(want); return; }
  if(m<1e-4){ out.copy(was); return; }
  out.copy(was).multiplyScalar(1/wm).lerp(want.multiplyScalar(1/(m*wl)),1-Math.exp(-40*m*m*dt));
}
function grabFold(Jx,from,toward,C,f,gr,side){ const torsoDir=Jx.torsoDir.copy(from).addScaledVector(toward,f*gr).addScaledVector(C,0.3*gr).normalize();
  _hy.crossVectors(torsoDir,C).normalize(); return _hx.copy(Jx.hips).addScaledVector(torsoDir,0.5).addScaledVector(_hy,side).distanceTo(Jx.grabPt); }
// What the shown pose differed from the physics pose by, kept each frame it is solved: the ragdoll starts from the
// physics pose, and the difference fades over the first moments of a bail instead of jumping.
function looseKeep(){ for(let i=0;i<RAG_JOINTS.length;i++)ragOff[i].subVectors(JD[RAG_JOINTS[i]],J[RAG_JOINTS[i]]); LS.ragT=-1; }
// the ragdoll's pose (J, from ragToPose), shown: the same joints, with that difference fading out
function looseFromRag(dt){
  if(LS.ragT<0){ LS.ragT=0; for(let i=0;i<RAG_DIRS.length;i++)ragDir[i].copy(JD[RAG_DIRS[i]]); } else LS.ragT+=dt;
  const w=clamp(1-LS.ragT/0.2,0,1), ww=w*w*(3-2*w);
  for(let i=0;i<RAG_JOINTS.length;i++)JD[RAG_JOINTS[i]].copy(J[RAG_JOINTS[i]]).addScaledVector(ragOff[i],ww);
  for(let i=0;i<RAG_DIRS.length;i++){ const v=JD[RAG_DIRS[i]].copy(J[RAG_DIRS[i]]); if(ww>0)v.lerp(ragDir[i],ww).normalize(); }
  boardShow.quaternion.identity(); boardShow.position.set(0,0,0);
  JD.footF.copy(J.footF); JD.footB.copy(J.footB); JD.boardQ.copy(J.boardQ); JD.handle.copy(J.handle); JD.handleAxis.copy(J.handleAxis);
  JD.poleF.copy(J.poleF); JD.poleB.copy(J.poleB); JD.kneePoleF.copy(J.kneePoleF); JD.kneePoleB.copy(J.kneePoleB); JD.holdF=J.holdF; JD.holdB=J.holdB; JD.phi=J.phi;
  poseD.snap=true; LS.init=false;   // and the springs start afresh when the rider is back on the board
}

// ---------- rider model: a skinned human (assets/rider.js, built by tools/build_rider.py), posed from the solver's joints ----------
// Every bone's bind rotation is identity, so a bone's rest frame is the model's own axes (+x left, +y up, +z forward) and
// posing is a matter of turning each rest frame onto a target frame. Arms and legs are re-solved on the model's real bone
// lengths, from its real shoulders and hips, so hands land on the handle and soles on the board.
const RIG={ready:false,bones:{},rest:{},rd:{},wq:{},wp:{},curl:{},grip:1,wetMats:[]};
const RX=V3(1,0,0), RY=V3(0,1,0), RZ=V3(0,0,1);
const _fa=V3(),_fb=V3(),_fc=V3(),_ga=V3(),_gb=V3(),_gc=V3(),_fm1=new THREE.Matrix4(),_fm2=new THREE.Matrix4(),_rq=new THREE.Quaternion(),_rq2=new THREE.Quaternion();
const _r1=V3(),_r2=V3(),_r3=V3(),_r4=V3(),_r5=V3(),_r6=V3(),_r7=V3(),_r8=V3(),_r9=V3(),_r10=V3(),_rbu=V3();
// rotation carrying the frame (main axis a1, second axis b1) onto (a2, b2)
function frameQuat(a1,b1,a2,b2,out){
  _fa.copy(a1).normalize(); _fb.copy(b1).addScaledVector(_fa,-b1.dot(_fa)).normalize(); _fc.crossVectors(_fa,_fb);
  _ga.copy(a2).normalize(); _gb.copy(b2).addScaledVector(_ga,-b2.dot(_ga));
  if(_gb.lengthSq()<1e-8)_gb.crossVectors(_ga,Math.abs(_ga.y)<0.9?RY:RX);
  _gb.normalize(); _gc.crossVectors(_ga,_gb);
  _fm1.makeBasis(_fa,_fb,_fc).transpose(); _fm2.makeBasis(_ga,_gb,_gc).multiply(_fm1);
  return out.setFromRotationMatrix(_fm2);
}
function loadRiderModel(which){ // settles once the model is on the rider (or has failed to load); true if it is. which: 'a' (the default body) or 'b'
  which=which||(typeof LOOK!=='undefined'&&LOOK.body==='b'?'b':'a');
  return new Promise(done=>{
    const go=()=>{
      const data=which==='b'?window.WAKE_RIDER_GLB_B:window.WAKE_RIDER_GLB;
      const fail=()=>{ if(which==='b'){ if(typeof LOOK!=='undefined')LOOK.body='a'; loadRiderModel('a').then(done); } else done(false); }; // the second body would not load: the first carries on
      if(!data || !THREE.GLTFLoader) return fail();
      let buf;
      try{ const s=atob(data); buf=new Uint8Array(s.length); for(let i=0;i<s.length;i++)buf[i]=s.charCodeAt(i); }catch(e){ return fail(); }
      new THREE.GLTFLoader().parse(buf.buffer,'',g=>{ let ok=false; try{ setupRig(g); ok=RIG.ready; }catch(e){ console.warn('rider model:',e); } if(ok||which!=='b')done(ok); else fail(); },e=>{ console.warn('rider model:',e); fail(); });
    };
    if(which==='b'&&!window.WAKE_RIDER_GLB_B&&typeof lookLoadScript==='function')lookLoadScript('assets/rider-b.js').then(go); else go(); // only the body that is chosen is fetched
  });
}
function riderRemove(){ // the model comes off the rider (a new body is going on): nothing of it stays in the rig
  const R=RIG; if(!R.holder)return;
  R.ready=false; rider.remove(R.holder);
  R.holder.traverse(o=>{ if(o.isMesh){ o.geometry.dispose(); if(o.material)o.material.dispose(); } if(o.isSkinnedMesh&&o.skeleton)o.skeleton.dispose(); });
  for(const k of ['bones','rest','rd','wq','wp','curl'])for(const n in R[k])delete R[k][n];
  HEM.init=false;   // the next body's hems start still
  R.wetMats.length=0; R.holder=null; RIG_ARM.l.fingers=RIG_ARM.r.fingers=null;
  if(typeof HEADS!=='undefined')HEADS.meshes=null; // the camera's head shrinking hooks the meshes of the old body
}
function setupRig(gltf){
  riderRemove();
  const model=gltf.scene, holder=new THREE.Group(), R=RIG;
  holder.rotation.y=-Math.PI/2; holder.add(model); // the model faces +z; the rider's chest faces -x, nose of the board on their left
  const info=(model.getObjectByName('Rider')||model).userData||{};
  R.body=String(info.body||'A').toLowerCase();
  model.traverse(o=>{ if(o.isBone)R.bones[o.name]=o; if(o.isMesh){ o.castShadow=true; o.receiveShadow=true; o.frustumCulled=false; 
    riderMaterial(o,info.neckY,{printDrop:o.material.name==='hoodie'?info.hoodPrintDrop:0,stubble:R.body==='a'?1:0,relief:R.body==='a'?1:0.6}); } });
  if(!R.bones.Root||!R.bones.hand_l) return;
  (function walk(b,at){ R.rest[b.name]=V3().copy(b.position).add(at); R.wq[b.name]=new THREE.Quaternion(); R.wp[b.name]=V3();
    for(const ch of b.children) if(ch.isBone) walk(ch,R.rest[b.name]); })(R.bones.Root,V3());
  R.eyeOffset=V3().fromArray(info.eyeCentre).sub(R.rest.head);
  const rest=R.rest, dir=(a,b)=>V3().subVectors(rest[b],rest[a]).normalize();
  for(const [a,b] of [['pelvis','spine_01'],['spine_01','spine_02'],['spine_02','spine_03'],['spine_03','neck_01'],['neck_01','head'],
    ['upperarm_l','lowerarm_l'],['lowerarm_l','hand_l'],['upperarm_r','lowerarm_r'],['lowerarm_r','hand_r'],
    ['thigh_l','calf_l'],['calf_l','foot_l'],['thigh_r','calf_r'],['calf_r','foot_r']]) R.rd[a]=dir(a,b);
  const len=(a,b)=>rest[a].distanceTo(rest[b]);
  R.arm1=len('upperarm_l','lowerarm_l'); R.arm2=len('lowerarm_l','hand_l'); R.leg1=len('thigh_l','calf_l'); R.leg2=len('calf_l','foot_l');
  R.reach=(R.arm1+R.arm2)*0.96+0.075; // shoulder to the middle of the grip, elbows slightly bent
  for(const s of ['l','r']){
    // back of the hand at rest (the thumb sits on the palm side), and the axis each finger folds about toward the palm
    const h=rest['hand_'+s], f=dir('hand_'+s,'middle_01_'+s), k=dir('pinky_01_'+s,'index_01_'+s);
    const back=V3().crossVectors(f,k).normalize(); if(V3().subVectors(rest['thumb_02_'+s],h).dot(back)>0)back.negate(); R['back_'+s]=back;
    for(const fn of ['index','middle','ring','pinky','thumb']) R.curl[fn+'_'+s]=V3().crossVectors(dir(fn+'_01_'+s,fn+'_02_'+s),V3().copy(back).negate()).normalize();
    // Oppose the fingers around the bar. Curling the thumb like a fifth finger points it at the water.
    R.curl['thumb_'+s].crossVectors(dir('thumb_01_'+s,'thumb_02_'+s),dir('thumb_01_'+s,'index_02_'+s)).normalize();
    const ff=dir('foot_'+s,'ball_'+s); ff.y=0; R['footFwd_'+s]=ff.normalize();
  }
  // stand the model in the bindings: its own leg length, ankles at sole height on the board, feet centred across it
  const ankleH=info.ankleHeight||0.08, toe=info.toeReach||0.17, heel=info.heelReach||0.06;
  LEG=(R.leg1+R.leg2)/2; BOARD_C.y=boardDeckY(0.26)+BOARD.plate+(info.soleDepth||0.032)+ankleH; // boots' soles on the plates
  for(const [foot,sz,key] of [[BIND.F,1,'toesF'],[BIND.B,-1,'toesB']]){
    R[key]=V3(FACING*Math.cos(12*DEG),0,sz*Math.sin(12*DEG)); // duck stance: front toes angled to the nose, back toes to the tail
    foot.set(0,BOARD_C.y,0.26*sz).addScaledVector(R[key],-(toe-heel)/2);
  }
  R.qInv=new THREE.Quaternion().copy(holder.quaternion).invert();
  for(const k in P){ const o=P[k]; if(o&&o.isMesh)o.visible=false; }
  for(const o of P.bindings)o.visible=false;
  rider.add(holder); R.holder=holder; R.ready=true;
  if(typeof lookAttach==='function')lookAttach(model); // which garments, which colours (js/18-rider-look.js)
}
const toM=(v,out)=>out.copy(v).applyQuaternion(RIG.qInv); // rider space -> model space (the holder sits at the rider's origin)
// The model's plain materials become physical ones: sheen on the fabric (and a little warm sheen on the skin, a cheap
// stand-in for light scattering under it), a clearcoat on the helmet and the sunglasses. Water darkens and glosses skin and
// fabric, and it dries off: dark is the colour multiplier when soaked.
const RIDER_MAT={
  skin:  {sheen:0.16,sheenRoughness:0.65,sheenColor:[0.55,0.24,0.16],clearcoat:0.02,clearcoatRoughness:0.38, wet:{roughness:0.32,clearcoat:0.32,dark:0.88}},
  vest:  {sheen:0.6,sheenRoughness:0.7,sheenColor:[0.32,0.32,0.34], wet:{roughness:0.4,sheen:0.15,dark:0.62}},
  shorts:{sheen:0.5,sheenRoughness:0.6,sheenColor:[0.3,0.3,0.32], wet:{roughness:0.42,sheen:0.12,dark:0.6}},
  strap: {sheen:0.4,sheenRoughness:0.6,sheenColor:[0.22,0.22,0.24], wet:{roughness:0.45,sheen:0.1,dark:0.8}},
  helmet:{clearcoat:0.55,clearcoatRoughness:0.26}, frame:{roughness:0.29,clearcoat:0.5,clearcoatRoughness:0.18}, lens:{metalness:0.68,roughness:0.12,clearcoat:0.48,clearcoatRoughness:0.08}, boots:{roughness:0.57,wet:{roughness:0.36,dark:0.72}},
  // the rest of the wardrobe (js/18-rider-look.js shows one top and one thing on the head)
  tee:    {sheen:0.5,sheenRoughness:0.7,sheenColor:[0.3,0.3,0.32], wet:{roughness:0.5,sheen:0.12,dark:0.6}},
  wetsuit:{sheen:0.3,sheenRoughness:0.5,sheenColor:[0.25,0.25,0.28],clearcoat:0.1,clearcoatRoughness:0.5, wet:{roughness:0.3,clearcoat:0.4,sheen:0.1,dark:0.8}},
  hoodie: {sheen:0.6,sheenRoughness:0.75,sheenColor:[0.3,0.3,0.32], wet:{roughness:0.55,sheen:0.15,dark:0.6}},
  cap:    {sheen:0.5,sheenRoughness:0.7,sheenColor:[0.3,0.3,0.32], wet:{roughness:0.5,sheen:0.12,dark:0.65}},
  hat:    {sheen:0.5,sheenRoughness:0.7,sheenColor:[0.3,0.3,0.32], wet:{roughness:0.5,sheen:0.12,dark:0.65}},
  hair:    {sheen:0.6,sheenRoughness:0.45,sheenColor:[0.25,0.2,0.16], wet:{roughness:0.5,sheen:0.3,dark:0.7}},
  hairlong:{sheen:0.6,sheenRoughness:0.45,sheenColor:[0.25,0.2,0.16], wet:{roughness:0.5,sheen:0.3,dark:0.7}},
  hairtail:{sheen:0.6,sheenRoughness:0.45,sheenColor:[0.25,0.2,0.16], wet:{roughness:0.5,sheen:0.3,dark:0.7}},
  eyes:{}
};
// wet: gets wet and dries with the rider. print: carries the Lobster print (tops). The crew's kit does neither.
function riderMaterial(o,neckY,{wet=true,print=true,printDrop=0,stubble=0,relief=1}={}){
  const src=o.material, key=src.name.startsWith('frame')?'frame':src.name.startsWith('lens')?'lens':src.name;
  const spec=RIDER_MAT[key]; if(!spec)return;
  const m=new THREE.MeshPhysicalMaterial({name:src.name,vertexColors:src.vertexColors,side:src.side,roughness:src.roughness,metalness:src.metalness});
  for(const k in spec){ if(k==='wet')continue; if(k==='sheenColor')m.sheenColor.setRGB(...spec[k]); else m[k]=spec[k]; }
  if(spec.wet&&wet){ m.userData.dry={roughness:m.roughness,clearcoat:m.clearcoat,sheen:m.sheen}; m.userData.wet=spec.wet; RIG.wetMats.push(m); }
  if(typeof RL_TINTED!=='undefined'&&RL_TINTED.has(src.name))lookTintMat(m,neckY??(RIG.body==='b'?1.397:1.488),{print,printDrop}); // its colours are the rider's choice
  if(RTEX_KIND[src.name])rtexBind(m,RTEX_KIND[src.name],{stubble,relief}); // its painted images (js/08a-rider-tex.js)
  if(o.geometry.attributes.uv1)hemBind(m,wet);
  o.material=m; src.dispose();
}
// ---------- hems: the edge of the cloth swings, shorts at each leg and a tee or a hoodie at the waist ----------
// Three damped springs, one for the trunk and one for each leg. What the hips or a knee does, the cloth does late: a change
// of speed throws the hem the other way, and air faster or slower than a steady ride's leans on it. x is how far each hem
// is over (m) and v how fast it goes, both in its bone's own rest frame, trunk, left, right; weights are in the model (uv1:
// how much, and whose; hem_weights in tools/build_rider.py). on: 1, or 0 to hold them still under prefers-reduced-motion
// (set from SHAKE on the first frame, as LOOSE.idle is). A replay writes x and nothing else (js/19-replay.js).
const HEM={ x:new Float32Array(9), v:new Float32Array(9), p:new Float64Array(9), s:new Float64Array(9), init:false, fresh:0, on:null };
const HEM_MAX=0.02, HEM_W=2*Math.PI*2.1, HEM_Z=0.32, HEM_PULL=0.08, HEM_WIND=0.18, HEM_KICK=0.5; // the most a hem goes (m); its swing (rad/s) and damping; how much of a change of speed it takes; the lean for each m/s of extra wind (m/s2); the most one frame can throw it (m/s)
const HEM_IN=0.9;   // cloth going inwards meets the leg: this much of that part of a swing is lost
const uHem={value:[V3(),V3(),V3()]}, HEM_STILL={value:[V3(),V3(),V3()]}, HEM_BONES=['pelvis','calf_l','calf_r'], HEM_FRAME=['pelvis','thigh_l','thigh_r'];
const _hemQ=new THREE.Quaternion(), _hemP=V3(), _hemD=V3(), _hemW=V3();
function hemShow(){ for(let i=0;i<3;i++)uHem.value[i].set(HEM.x[i*3],HEM.x[i*3+1],HEM.x[i*3+2]); }
function hemStep(dt,snap){
  const H=HEM; if(H.on===null)H.on=SHAKE;
  const still=!H.on||quality===0||!RIG.ready; if(!H.init)snap=true;
  if(dt<=0)return;   // a pause: the hems hold where they are, and what they know of the bones' speed holds with them
  const n=Math.max(1,Math.ceil(dt*120)), h=dt/n;
  for(let i=0;i<3;i++){ const o=i*3;
    // the bone in the world, and how much its speed changed
    _hemP.copy(RIG.wp[HEM_BONES[i]]).applyQuaternion(RIG.holder.quaternion).applyQuaternion(rider.quaternion).add(rider.position);
    let vx=(_hemP.x-H.p[o])/dt, vy=(_hemP.y-H.p[o+1])/dt, vz=(_hemP.z-H.p[o+2])/dt; H.p[o]=_hemP.x; H.p[o+1]=_hemP.y; H.p[o+2]=_hemP.z;
    if(vx*vx+vy*vy+vz*vz>3600)snap=true;   // it was put somewhere else
    _hemD.set(vx-H.s[o],vy-H.s[o+1],vz-H.s[o+2]); H.s[o]=vx; H.s[o+1]=vy; H.s[o+2]=vz;
    if(snap||still||H.fresh>0){ H.x[o]=H.x[o+1]=H.x[o+2]=H.v[o]=H.v[o+1]=H.v[o+2]=0; continue; }
    // world -> the bone's rest frame
    _hemQ.copy(rider.quaternion).multiply(RIG.holder.quaternion).multiply(RIG.wq[HEM_FRAME[i]]).invert();
    _hemD.multiplyScalar(-HEM_PULL).clampLength(0,HEM_KICK).applyQuaternion(_hemQ).divideScalar(n);
    _hemW.set(R.vel.x,R.vel.y,R.vel.z-BOAT_SPEED).multiplyScalar(-HEM_WIND).applyQuaternion(_hemQ);
    let x=H.x[o], y=H.x[o+1], z=H.x[o+2]; vx=H.v[o]; vy=H.v[o+1]; vz=H.v[o+2];
    for(let k=0;k<n;k++){ const c=2*HEM_Z*HEM_W, w=HEM_W*HEM_W;
      vx+=_hemD.x+(_hemW.x-w*x-c*vx)*h; vy+=_hemD.y+(_hemW.y-w*y-c*vy)*h; vz+=_hemD.z+(_hemW.z-w*z-c*vz)*h; x+=vx*h; y+=vy*h; z+=vz*h; }
    const m=Math.sqrt(x*x+y*y+z*z); if(m>HEM_MAX){ const f=HEM_MAX/m; x*=f; y*=f; z*=f; vx*=0.5; vy*=0.5; vz*=0.5; }
    H.x[o]=x; H.x[o+1]=y; H.x[o+2]=z; H.v[o]=vx; H.v[o+1]=vy; H.v[o+2]=vz;
  }
  H.fresh=snap?1:0; H.init=true; hemShow();   // the frame after a snap knows where the bones are, but not yet how fast they go
}
// the vertices, before the skeleton moves them; moving: false for the crew, whose hems hold still
function hemBind(m,moving){
  const first=m.onBeforeCompile, key=m.customProgramCacheKey(); m.userData.hem=moving;
  m.onBeforeCompile=(sh,r)=>{ first.call(m,sh,r); sh.uniforms.uHem=moving?uHem:HEM_STILL;
    sh.vertexShader='attribute vec2 uv1;\nuniform vec3 uHem[3];\n'+sh.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
      { vec3 hem=uHem[int(uv1.y*2.0+0.5)]*uv1.x; transformed+=hem-normal*min(0.0,dot(hem,normal))*${HEM_IN.toFixed(2)}; }`); };
  m.customProgramCacheKey=()=>'hem-'+key;
}
function wetRider(){
  for(const m of RIG.wetMats){ const d=m.userData.dry, w=m.userData.wet, k=R.wet; if(m.userData.uWet)m.userData.uWet.value=k;
    m.roughness=lerp(d.roughness,w.roughness,k); if(w.clearcoat!=null)m.clearcoat=lerp(d.clearcoat,w.clearcoat,k);
    if(w.sheen!=null)m.sheen=lerp(d.sheen,w.sheen,k); const f=lerp(1,w.dark,k), bs=m.userData.base; if(bs)m.color.copy(bs).multiplyScalar(f); else m.color.setScalar(f); }
}
function setWorld(name,q){ const b=RIG.bones[name]; RIG.wq[name].copy(q); b.quaternion.copy(_rq2.copy(RIG.wq[b.parent.name]).invert().multiply(q)); }
function fk(name){ const b=RIG.bones[name]; return RIG.wp[name].copy(b.position).applyQuaternion(RIG.wq[b.parent.name]).add(RIG.wp[b.parent.name]); }
const FINGER_CURL=[60,75,45], THUMB_CURL=[24,32,24]; // degrees each finger joint folds round the handle
// A forearm turns about 90° either way from the handshake position (pronation, supination) and no further. q is a bone's
// world rotation; whatever it turns about its own length (axis, in its parent's frame) past `max` is left out.
const FOREARM_TWIST=90*DEG, _tq=new THREE.Quaternion(), _tq2=new THREE.Quaternion();
function twistLimit(q,parent,axis,max){
  _tq.copy(RIG.wq[parent]).invert().multiply(q);                                     // relative to the parent
  const d=_tq.x*axis.x+_tq.y*axis.y+_tq.z*axis.z, ang=2*Math.atan2(d,_tq.w);
  const a=Math.atan2(Math.sin(ang),Math.cos(ang)); if(Math.abs(a)<=max)return q;
  _tq2.set(axis.x*d,axis.y*d,axis.z*d,_tq.w).normalize().invert();                     // undo the twist...
  _tq.multiply(_tq2).multiply(_tq2.setFromAxisAngle(axis,Math.sign(a)*max));           // ...and put back as much as fits
  return q.copy(RIG.wq[parent]).multiply(_tq);
}
// The model's hips, spine and head on a set of joints (the physics pose's or the shown pose's); leaves where its
// shoulders and hip joints are in RIG.wp.
function rigSpine(Jx){
  const R=RIG, B=R.bones, q=_rq;
  const axis=toM(poseParams.axis,_r1), torso=toM(Jx.torsoDir,_r2), shL=toM(Jx.axis,_r4);
  // the hips open part of the way toward the handle; the spine takes the rest of the twist up to the squared shoulders
  const hipL=toM(_r3.subVectors(Jx.hipF,Jx.hipB),_r3).normalize().lerp(shL,0.4).normalize();
  // hips and spine: the pelvis follows the legs' line, the spine bends from it toward the torso, twisting from hips to shoulders
  B.Root.quaternion.identity(); R.wq.Root.identity();
  frameQuat(R.rd.pelvis,RX,_r5.copy(axis).lerp(torso,0.3).normalize(),hipL,q); setWorld('pelvis',q);
  // place the pelvis so the midpoint of the two hip joints lands on the solver's hips
  _r6.addVectors(B.thigh_l.position,B.thigh_r.position).multiplyScalar(0.5).applyQuaternion(R.wq.pelvis);
  R.wp.pelvis.copy(toM(Jx.hips,_r5)).sub(_r6); B.Root.position.copy(R.wp.pelvis).sub(B.pelvis.position); R.wp.Root.copy(B.Root.position);
  frameQuat(R.rd.spine_01,RX,_r5.copy(axis).lerp(torso,0.6).normalize(),_r6.copy(hipL).lerp(shL,0.5).normalize(),q); setWorld('spine_01',q);
  frameQuat(R.rd.spine_02,RX,_r5.copy(axis).lerp(torso,0.9).normalize(),_r6.copy(hipL).lerp(shL,0.85).normalize(),q); setWorld('spine_02',q);
  frameQuat(R.rd.spine_03,RX,torso,shL,q); setWorld('spine_03',q);
  const look=toM(Jx.look,_r7), hUp=toM(Jx.headUp,_r8);
  frameQuat(R.rd.neck_01,RX,_r5.copy(torso).multiplyScalar(0.7).addScaledVector(hUp,0.3).add(toM(Jx.crane,_r10)),_r6.copy(shL).lerp(toM(Jx.headLeft,_r9),0.5),q); setWorld('neck_01',q);
  frameQuat(RZ,RY,look,hUp,q); setWorld('head',q);
  setWorld('clavicle_l',R.wq.spine_03); setWorld('clavicle_r',R.wq.spine_03);
  fk('spine_01'); fk('spine_02'); fk('spine_03'); fk('clavicle_l'); fk('clavicle_r'); fk('upperarm_l'); fk('upperarm_r'); fk('thigh_l'); fk('thigh_r');
}
// The physics pose, finished as v0.10's driveRig finished it: the board comes to the hand (if the grab is beyond the
// arm's reach from the model's own shoulder, the board is pulled in, feet and all, until it isn't, so the hand never
// closes on thin air), and the grip is placed again from the model's real shoulders and its own reach.
function rigPhysicsPose(){
  const R=RIG; rigSpine(J);
  const gp=poseParams.grab;
  if(gp.name&&gp.reach>0){
    const S=_r5.copy(R.wp[GRAB_STYLE[gp.name].front?'upperarm_l':'upperarm_r']).applyQuaternion(R.holder.quaternion);
    const d=_r6.subVectors(J.grabPt,S), L=d.length(), max=R.reach*0.98;
    if(L>max){ d.multiplyScalar(-(1-max/L)*gp.reach); board.position.add(d); J.footF.add(d); J.footB.add(d); J.grabPt.add(d); }
  }
  const SL=R.wp.upperarm_l, SR=R.wp.upperarm_r, hq=R.holder.quaternion;
  const shLr=_r8.copy(SL).applyQuaternion(hq), shRr=_r6.copy(SR).applyQuaternion(hq);
  placeGrip(poseParams,_r5.addVectors(shLr,shRr).multiplyScalar(0.5),shLr,shRr,SL.distanceTo(SR)/2,R.reach,R.reach);
}
const RIG_LEG={l:{thigh:'thigh_l',calf:'calf_l',foot:'foot_l',ball:'ball_l',fwd:'footFwd_l'},r:{thigh:'thigh_r',calf:'calf_r',foot:'foot_r',ball:'ball_r',fwd:'footFwd_r'}};
const RIG_ARM={l:{upper:'upperarm_l',lower:'lowerarm_l',hand:'hand_l',back:'back_l',fingers:null},r:{upper:'upperarm_r',lower:'lowerarm_r',hand:'hand_r',back:'back_r',fingers:null}};
// a leg: knee from a two-bone solve to the ankle in the binding, pointing where the pose points it, foot flat on the board
function rigLeg(n,foot,toes,kneePole){
  const R=RIG, q=_rq, H=R.wp[n.thigh], A=toM(foot,_r5), K=_r6, pole=toM(kneePole,_r7);
  ik2n(H,A,R.leg1,R.leg2,pole,K);
  // which way the knee points: the knee's offset from the hip-ankle line
  const t=_r8.subVectors(A,H), kneeFwd=_r3.subVectors(K,H);
  kneeFwd.addScaledVector(t,-kneeFwd.dot(t)/Math.max(t.lengthSq(),1e-6));
  if(kneeFwd.lengthSq()<1e-6)kneeFwd.copy(pole);
  frameQuat(R.rd[n.thigh],RZ,_r8.subVectors(K,H),kneeFwd,q); setWorld(n.thigh,q); fk(n.calf);
  frameQuat(R.rd[n.calf],RZ,_r8.subVectors(A,K),kneeFwd,q); setWorld(n.calf,q); fk(n.foot);
  frameQuat(R[n.fwd],RY,toM(_r8.copy(toes).applyQuaternion(JD.boardQ),_r8),toM(_rbu.copy(UP).applyQuaternion(JD.boardQ),_rbu),q); // flat on the board, however it's turned
  setWorld(n.foot,q); setWorld(n.ball,q);
}
// an arm: wrist a palm's width short of the grip point, elbow toward the solver's pole, back of the hand up on the bar
// (the hand in line with the forearm, always)
function rigArm(n,hand,elbowPole,holding,up){
  const R=RIG, q=_rq, S=R.wp[n.upper], G=toM(hand,_r5), W=_r6.subVectors(G,S); const d=W.length();
  W.multiplyScalar(Math.max(0,d-0.075)/Math.max(d,1e-6)).add(S);
  const E=_r7; ik2n(S,W,R.arm1,R.arm2,toM(elbowPole,_r8),E);
  const fore=_r3.subVectors(W,E), upper=_r4.subVectors(E,S), flex=_r8.copy(fore).addScaledVector(upper,-fore.dot(upper)/Math.max(upper.lengthSq(),1e-6));
  if(flex.lengthSq()<1e-6)toM(elbowPole,flex).negate();
  frameQuat(R.rd[n.upper],RZ,upper,flex,q); setWorld(n.upper,q);
  frameQuat(R.rd[n.lower],R[n.back],fore,up,q); twistLimit(q,n.upper,R.rd[n.lower],FOREARM_TWIST); setWorld(n.lower,q); setWorld(n.hand,q);
  const curl=R.grip*(FREE_CURL+(1-FREE_CURL)*clamp(holding,0,1)), F=n.fingers;   // off the bar the hand is open and flat
  for(let i=0;i<F.length;i++)F[i].bone.quaternion.setFromAxisAngle(F[i].axis,F[i].ang*DEG*curl);
}
// The helmet camera rides on the head (js/13-camera.js: its lens sits HELM.out ahead of the eyes along its own steadied
// view, and anything within a hand's width of it is cut open by the near plane). On an edge the high shoulder comes up
// beside the head, so with that camera on, a shoulder closer to the lens than LENS_ROOM gives way: its collarbone turns
// it out to that distance, and down the chest as it goes (no further than a shoulder shrugs). The arms follow.
const LENS_ROOM=0.23, LENS_DROP=0.8, LENS_SHRUG=35*DEG, HELMET_CRANE=0.8, _rq3=new THREE.Quaternion();
function lensRoom(){
  const R=RIG; fk('neck_01'); fk('head');
  const L=_r5.set(0,0.045,0).applyQuaternion(R.wq.head).add(R.wp.head), torso=toM(JD.torsoDir,_r4);
  L.addScaledVector(toM(_r6.set(0,0,-1).applyQuaternion(cam.q).applyQuaternion(_rq3.copy(rider.quaternion).invert()),_r6),HELM.out);
  for(let s=0;s<2;s++){
    const cl=s?'clavicle_r':'clavicle_l', ua=s?'upperarm_r':'upperarm_l', S=R.wp[ua], d=_r6.subVectors(S,L), dist=d.length();
    if(dist>=LENS_ROOM||dist<1e-4)continue;
    const a=_r7.subVectors(S,R.wp[cl]), la=a.length(); if(la<1e-4)continue;
    const b=_r8.copy(a).addScaledVector(d.multiplyScalar(1/dist).addScaledVector(torso,-LENS_DROP),LENS_ROOM-dist).normalize(); a.multiplyScalar(1/la);
    _rq3.setFromUnitVectors(a,b); const ang=2*Math.acos(clamp(_rq3.w,-1,1));
    setWorld(cl,_rq.identity().slerp(_rq3,ang>LENS_SHRUG?LENS_SHRUG/ang:1).multiply(R.wq[cl])); fk(ua);
  }
}
// the model on the shown pose (JD): spine, then legs and arms re-solved on its own bone lengths
function driveRig(dt){
  const R=RIG, Jx=JD;
  if(!RIG_ARM.l.fingers)for(const s of ['l','r']){ const F=RIG_ARM[s].fingers=[];
    for(const fn of ['index','middle','ring','pinky','thumb'])for(let i=1;i<=3;i++)F.push({bone:R.bones[fn+'_0'+i+'_'+s],axis:R.curl[fn+'_'+s],ang:(fn==='thumb'?THUMB_CURL:FINGER_CURL)[i-1]}); }
  rigSpine(Jx);
  if(CAMS[cam.mode].id==='helmet'&&!poseParams.rag&&poseParams.bail<=0)lensRoom();
  const up=toM(UP,_r9);
  rigLeg(RIG_LEG.l,Jx.footF,R.toesF,Jx.kneePoleF); rigLeg(RIG_LEG.r,Jx.footB,R.toesB,Jx.kneePoleB);
  // the grip again from the model's real shoulders and its own reach, so the arms keep the bend the posture gives them
  const SL=R.wp.upperarm_l, SR=R.wp.upperarm_r, hq=R.holder.quaternion;
  const shLr=_r8.copy(SL).applyQuaternion(hq), shRr=_r6.copy(SR).applyQuaternion(hq);
  if(!poseParams.rag)placeGripD(poseD,_r5.addVectors(shLr,shRr).multiplyScalar(0.5),shLr,shRr,SL.distanceTo(SR)/2,R.reach,R.reach*1.035);
  R.grip=damp(R.grip,poseParams.bail>0?0.15:1,8,dt);
  const gp=poseParams.grab, gF=gp.name&&GRAB_STYLE[gp.name].front?gp.reach:0, gB=gp.name&&!GRAB_STYLE[gp.name].front?gp.reach:0;
  rigArm(RIG_ARM.l,Jx.handF,Jx.poleF,Math.max(Jx.holdF,gF),up); rigArm(RIG_ARM.r,Jx.handB,Jx.poleB,Math.max(Jx.holdB,gB),up);
}
