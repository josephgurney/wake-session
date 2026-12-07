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
  board.add(new THREE.Mesh(bg.top,RM.boardTop),new THREE.Mesh(bg.base,RM.boardBase),new THREE.Mesh(bg.rail,RM.boardRail));
  const paintBoard=()=>{ paintBoardTop(RM.boardTop.map.image); paintBoardBase(RM.boardBase.map.image); RM.boardTop.map.needsUpdate=RM.boardBase.map.needsUpdate=true; };
  paintBoard(); if(!lobsterOk())LOBSTER_IMG.addEventListener('load',paintBoard);
  for(const z of [0.585,-0.585]){ const fin=new THREE.Mesh(finGeo(z),RM.boardRail); fin.position.set(0,boardRocker(z)+0.001,z); fin.rotation.x=-Math.atan(2*BOARD.rocker*z/BOARD.halfL**2); board.add(fin); }
  // binding plates under the boots; the skinned model stands its soles on them (setupRig)
  P.bindings=[]; const plate=plateGeo();
  for(const z of [0.26,-0.26]){
    const deck=boardDeckY(z), pl=new THREE.Mesh(plate,[RM.plate,RM.plateEdge]); pl.position.set(0,deck-0.001,z);
    pl.rotation.set(-Math.atan(2*BOARD.rocker*z/BOARD.halfL**2),(z>0?1:-1)*12*DEG,0,'YXZ'); board.add(pl);
    const b=new THREE.Mesh(new THREE.BoxGeometry(0.30,0.1,0.24),RM.bind);b.position.set(0,0.09,z);b.rotation.y=(z>0?1:-1)*12*DEG;board.add(b);
    const liner=new THREE.Mesh(new THREE.BoxGeometry(0.24,0.05,0.16),RM.accent);liner.position.set(0,0.165,z);liner.rotation.y=b.rotation.y;board.add(liner);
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
const J={hips:V3(),hipF:V3(),hipB:V3(),kneeF:V3(),kneeB:V3(),footF:V3(0,0.07,0.26),footB:V3(0,0.07,-0.26),sh:V3(),shF:V3(),shB:V3(),elF:V3(),elB:V3(),handF:V3(),handB:V3(),head:V3(),C:V3(),torsoDir:V3(),axis:V3(),handle:V3(),handleAxis:V3(),look:V3(),headUp:V3(0,1,0),headLeft:V3(0,0,1),poleF:V3(),poleB:V3(),kneePoleF:V3(),kneePoleB:V3(),ropeH:V3(0,0,1),phi:0,holdF:1,holdB:1,boardQ:new THREE.Quaternion(),grabPt:V3()};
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
function holdWeight(phi){ const a=phi/DEG; return a>-150?smoothstep(-70,-45,a):smoothstep(-150,-168,a); }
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
  J.holdF=p.handleFree?0:1-pull*(1-holdWeight(J.phi)); J.holdB=p.handleFree?0:1-pull*(1-holdWeight(-J.phi));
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
  const psi=lerp(clamp(J.phi,-Math.PI/2,Math.PI/2)*p.twist*(1-0.55*p.pull),gr>0?GRAB_STYLE[gp.name].chest*DEG:0,gr);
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
  placeParts();
}
// the primitive rider (shown when the model can't load), placed on the joints
function placeParts(){
  const B=poseParams.axis, torsoDir=J.torsoDir;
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

// ---------- rider model: a skinned human (assets/rider.js, built by tools/build_rider.py), posed from the solver's joints ----------
// Every bone's bind rotation is identity, so a bone's rest frame is the model's own axes (+x left, +y up, +z forward) and
// posing is a matter of turning each rest frame onto a target frame. Arms and legs are re-solved on the model's real bone
// lengths, from its real shoulders and hips, so hands land on the handle and soles on the board.
const RIG={ready:false,bones:{},rest:{},rd:{},wq:{},wp:{},curl:{},grip:1,wetMats:[]};
const RX=V3(1,0,0), RY=V3(0,1,0), RZ=V3(0,0,1);
const _fa=V3(),_fb=V3(),_fc=V3(),_ga=V3(),_gb=V3(),_gc=V3(),_fm1=new THREE.Matrix4(),_fm2=new THREE.Matrix4(),_rq=new THREE.Quaternion(),_rq2=new THREE.Quaternion();
const _r1=V3(),_r2=V3(),_r3=V3(),_r4=V3(),_r5=V3(),_r6=V3(),_r7=V3(),_r8=V3(),_r9=V3(),_rbu=V3();
// rotation carrying the frame (main axis a1, second axis b1) onto (a2, b2)
function frameQuat(a1,b1,a2,b2,out){
  _fa.copy(a1).normalize(); _fb.copy(b1).addScaledVector(_fa,-b1.dot(_fa)).normalize(); _fc.crossVectors(_fa,_fb);
  _ga.copy(a2).normalize(); _gb.copy(b2).addScaledVector(_ga,-b2.dot(_ga));
  if(_gb.lengthSq()<1e-8)_gb.crossVectors(_ga,Math.abs(_ga.y)<0.9?RY:RX);
  _gb.normalize(); _gc.crossVectors(_ga,_gb);
  _fm1.makeBasis(_fa,_fb,_fc).transpose(); _fm2.makeBasis(_ga,_gb,_gc).multiply(_fm1);
  return out.setFromRotationMatrix(_fm2);
}
function loadRiderModel(){ // settles once the model is on the rider (or has failed to load)
  return new Promise(done=>{
    if(!window.WAKE_RIDER_GLB || !THREE.GLTFLoader) return done(); // no model: the primitive rider carries on
    let buf;
    try{ const s=atob(window.WAKE_RIDER_GLB); buf=new Uint8Array(s.length); for(let i=0;i<s.length;i++)buf[i]=s.charCodeAt(i); }catch(e){ return done(); }
    new THREE.GLTFLoader().parse(buf.buffer,'',g=>{ try{ setupRig(g); }catch(e){ console.warn('rider model:',e); } done(); },e=>{ console.warn('rider model:',e); done(); });
  });
}
function setupRig(gltf){
  const model=gltf.scene, holder=new THREE.Group(), R=RIG;
  holder.rotation.y=-Math.PI/2; holder.add(model); // the model faces +z; the rider's chest faces -x, nose of the board on their left
  const info=(model.getObjectByName('Rider')||model).userData||{};
  model.traverse(o=>{ if(o.isBone)R.bones[o.name]=o; if(o.isMesh){ o.castShadow=true; o.frustumCulled=false; riderMaterial(o); } });
  if(!R.bones.Root||!R.bones.hand_l) return;
  (function walk(b,at){ R.rest[b.name]=V3().copy(b.position).add(at); R.wq[b.name]=new THREE.Quaternion(); R.wp[b.name]=V3();
    for(const ch of b.children) if(ch.isBone) walk(ch,R.rest[b.name]); })(R.bones.Root,V3());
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
}
const toM=(v,out)=>out.copy(v).applyQuaternion(RIG.qInv); // rider space -> model space (the holder sits at the rider's origin)
// The model's plain materials become physical ones: sheen on the fabric (and a little warm sheen on the skin, a cheap
// stand-in for light scattering under it), a clearcoat on the helmet and the sunglasses. Water darkens and glosses skin and
// fabric, and it dries off: dark is the colour multiplier when soaked.
const RIDER_MAT={
  skin:  {sheen:0.3,sheenRoughness:0.5,sheenColor:[0.85,0.42,0.32],clearcoat:0.04,clearcoatRoughness:0.35, wet:{roughness:0.26,clearcoat:0.5,dark:0.86}},
  vest:  {sheen:0.6,sheenRoughness:0.7,sheenColor:[0.32,0.32,0.34], wet:{roughness:0.4,sheen:0.15,dark:0.62}},
  shorts:{sheen:0.5,sheenRoughness:0.6,sheenColor:[0.3,0.3,0.32], wet:{roughness:0.42,sheen:0.12,dark:0.6}},
  strap: {sheen:0.4,sheenRoughness:0.6,sheenColor:[0.22,0.22,0.24], wet:{roughness:0.45,sheen:0.1,dark:0.8}},
  helmet:{clearcoat:1,clearcoatRoughness:0.1}, frame:{clearcoat:0.6,clearcoatRoughness:0.15}, lens:{clearcoat:1,clearcoatRoughness:0.02}, boots:{}
};
function riderMaterial(o){
  const src=o.material, spec=RIDER_MAT[src.name]; if(!spec)return;
  const m=new THREE.MeshPhysicalMaterial({name:src.name,vertexColors:src.vertexColors,side:src.side,roughness:src.roughness,metalness:src.metalness});
  for(const k in spec){ if(k==='wet')continue; if(k==='sheenColor')m.sheenColor.setRGB(...spec[k]); else m[k]=spec[k]; }
  if(spec.wet){ m.userData.dry={roughness:m.roughness,clearcoat:m.clearcoat,sheen:m.sheen}; m.userData.wet=spec.wet; RIG.wetMats.push(m); }
  o.material=m; src.dispose();
}
function wetRider(){
  for(const m of RIG.wetMats){ const d=m.userData.dry, w=m.userData.wet, k=R.wet;
    m.roughness=lerp(d.roughness,w.roughness,k); if(w.clearcoat!=null)m.clearcoat=lerp(d.clearcoat,w.clearcoat,k);
    if(w.sheen!=null)m.sheen=lerp(d.sheen,w.sheen,k); m.color.setScalar(lerp(1,w.dark,k)); }
}
function setWorld(name,q){ const b=RIG.bones[name]; RIG.wq[name].copy(q); b.quaternion.copy(_rq2.copy(RIG.wq[b.parent.name]).invert().multiply(q)); }
function fk(name){ const b=RIG.bones[name]; return RIG.wp[name].copy(b.position).applyQuaternion(RIG.wq[b.parent.name]).add(RIG.wp[b.parent.name]); }
const FINGER_CURL=[60,75,45], THUMB_CURL=[15,30,25]; // degrees each finger joint folds round the handle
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
function driveRig(dt){
  const R=RIG, B=R.bones, q=_rq;
  const axis=toM(poseParams.axis,_r1), torso=toM(J.torsoDir,_r2), shL=toM(J.axis,_r4);
  // the hips open part of the way toward the handle; the spine takes the rest of the twist up to the squared shoulders
  const hipL=toM(_r3.subVectors(J.hipF,J.hipB),_r3).normalize().lerp(shL,0.4).normalize();
  // hips and spine: the pelvis follows the legs' line, the spine bends from it toward the torso, twisting from hips to shoulders
  B.Root.quaternion.identity(); R.wq.Root.identity();
  const mixUp=(t,out)=>out.copy(axis).lerp(torso,t).normalize(), mixL=(t,out)=>out.copy(hipL).lerp(shL,t).normalize();
  frameQuat(R.rd.pelvis,RX,mixUp(0.3,_r5),hipL,q); setWorld('pelvis',q);
  // place the pelvis so the midpoint of the two hip joints lands on the solver's hips
  _r6.addVectors(B.thigh_l.position,B.thigh_r.position).multiplyScalar(0.5).applyQuaternion(R.wq.pelvis);
  R.wp.pelvis.copy(toM(J.hips,_r5)).sub(_r6); B.Root.position.copy(R.wp.pelvis).sub(B.pelvis.position); R.wp.Root.copy(B.Root.position);
  frameQuat(R.rd.spine_01,RX,mixUp(0.6,_r5),mixL(0.5,_r6),q); setWorld('spine_01',q);
  frameQuat(R.rd.spine_02,RX,mixUp(0.9,_r5),mixL(0.85,_r6),q); setWorld('spine_02',q);
  frameQuat(R.rd.spine_03,RX,torso,shL,q); setWorld('spine_03',q);
  const look=toM(J.look,_r7), hUp=toM(J.headUp,_r8);
  frameQuat(R.rd.neck_01,RX,_r5.copy(torso).multiplyScalar(0.7).addScaledVector(hUp,0.3),_r6.copy(shL).lerp(toM(J.headLeft,_r9),0.5),q); setWorld('neck_01',q);
  frameQuat(RZ,RY,look,hUp,q); setWorld('head',q);
  setWorld('clavicle_l',R.wq.spine_03); setWorld('clavicle_r',R.wq.spine_03);
  for(const n of ['pelvis','spine_01','spine_02','spine_03','clavicle_l','clavicle_r','upperarm_l','upperarm_r','thigh_l','thigh_r'])if(n!=='pelvis')fk(n);
  // the board comes to the hand: if the grab is beyond the arm's reach from the model's own shoulder, the board is pulled
  // in (feet and all) until it isn't, so the hand never closes on thin air
  const gp=poseParams.grab;
  if(gp.name&&gp.reach>0&&!poseParams.rag){
    const S=_r5.copy(R.wp[GRAB_STYLE[gp.name].front?'upperarm_l':'upperarm_r']).applyQuaternion(R.holder.quaternion);
    const d=_r6.subVectors(J.grabPt,S), L=d.length(), max=R.reach*0.98;
    if(L>max){ d.multiplyScalar(-(1-max/L)*gp.reach); board.position.add(d); J.footF.add(d); J.footB.add(d); J.grabPt.add(d); }
  }
  // legs: knee from a two-bone solve to the ankle in the binding, foot flat on the board
  const up=toM(UP,_r9);
  for(const [s,foot,toes,pz] of [['l',J.footF,R.toesF,0.3],['r',J.footB,R.toesB,-0.15]]){
    const H=R.wp['thigh_'+s], A=toM(foot,_r5), K=_r6, pole=poseParams.rag?toM(s==='l'?J.kneePoleF:J.kneePoleB,_r7):toM(_r7.set(FACING,0,pz),_r7);
    ik2(H,A,R.leg1,R.leg2,pole,K);
    // which way the knee points: the knee's offset from the hip-ankle line
    const t=_r8.subVectors(A,H), kneeFwd=_r3.subVectors(K,H);
    kneeFwd.addScaledVector(t,-kneeFwd.dot(t)/Math.max(t.lengthSq(),1e-6));
    if(kneeFwd.lengthSq()<1e-6)kneeFwd.copy(pole);
    frameQuat(R.rd['thigh_'+s],RZ,_r8.subVectors(K,H),kneeFwd,q); setWorld('thigh_'+s,q); fk('calf_'+s);
    frameQuat(R.rd['calf_'+s],RZ,_r8.subVectors(A,K),kneeFwd,q); setWorld('calf_'+s,q); fk('foot_'+s);
    frameQuat(R['footFwd_'+s],RY,toM(_r8.copy(toes).applyQuaternion(J.boardQ),_r8),toM(_rbu.copy(UP).applyQuaternion(J.boardQ),_rbu),q); // flat on the board, however it's turned
    setWorld('foot_'+s,q); setWorld('ball_'+s,q);
  }
  // the grip again from the model's real shoulders and its own reach, so the arms keep the same slight bend
  const SL=R.wp.upperarm_l, SR=R.wp.upperarm_r, hq=R.holder.quaternion;
  const shLr=_r8.copy(SL).applyQuaternion(hq), shRr=_r6.copy(SR).applyQuaternion(hq);
  if(!poseParams.rag)placeGrip(poseParams,_r5.addVectors(shLr,shRr).multiplyScalar(0.5),shLr,shRr,SL.distanceTo(SR)/2,R.reach,R.reach);
  // arms: wrist a palm's width short of the grip point, elbow toward the solver's pole, back of the hand up on the bar
  R.grip=damp(R.grip,poseParams.bail>0?0.15:1,8,dt);
  for(const [s,hand,pole] of [['l',J.handF,J.poleF],['r',J.handB,J.poleB]]){
    const S=R.wp['upperarm_'+s], G=toM(hand,_r5), W=_r6.subVectors(G,S); const d=W.length();
    W.multiplyScalar(Math.max(0,d-0.075)/Math.max(d,1e-6)).add(S);
    const E=_r7; ik2(S,W,R.arm1,R.arm2,toM(pole,_r8),E);
    const fore=_r3.subVectors(W,E), upper=_r4.subVectors(E,S), flex=_r8.copy(fore).addScaledVector(upper,-fore.dot(upper)/Math.max(upper.lengthSq(),1e-6));
    if(flex.lengthSq()<1e-6)toM(pole,flex).negate();
    frameQuat(R.rd['upperarm_'+s],RZ,upper,flex,q); setWorld('upperarm_'+s,q);
    frameQuat(R.rd['lowerarm_'+s],R['back_'+s],fore,up,q); twistLimit(q,'upperarm_'+s,R.rd['lowerarm_'+s],FOREARM_TWIST); setWorld('lowerarm_'+s,q); setWorld('hand_'+s,q);
    const gp=poseParams.grab, onBoard=gp.name&&GRAB_STYLE[gp.name].front===(s==='l')?gp.reach:0, holding=Math.max(s==='l'?J.holdF:J.holdB,onBoard);
    const curl=R.grip*(0.3+0.7*clamp(holding,0,1));
    for(const fn of ['index','middle','ring','pinky','thumb']){ const ang=fn==='thumb'?THUMB_CURL:FINGER_CURL;
      for(let i=1;i<=3;i++) B[fn+'_0'+i+'_'+s].quaternion.setFromAxisAngle(R.curl[fn+'_'+s],ang[i-1]*DEG*curl); }
  }
}
