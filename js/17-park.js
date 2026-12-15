// The park: four floating features on the boat lake, the surface under a point, contact, and the course.
'use strict';

// ---------- features as data ----------
// A feature is a small record: its kind, where it sits (x, z), the way it points (yaw: 0 is up the lake, +z, the way the
// boat goes; the same yaw as a board's heading), its length and half width, and a friction number. One function, parkQ,
// gives the surface under a point: the height, the normal and which feature. The riding step (js/11-game.js) takes that
// for the water's wherever a feature is; the line, the wake and the water are not touched. Nothing here pulls the rider
// toward a feature's middle: there is no force, torque or position correction toward a centre line anywhere in this file.
// Across a pipe, and only there, gravity rolls the board off the round top, away from the middle.
//   kicker: 4 m long, 2 m wide, all ramp, rising 1 m at the lip (h = H u^1.8: 24 degrees at the lip) with a drop behind it
//   box:    10 m long, 1 m wide, 0.4 m high, a 2.4 m ramp at each end
//   rail:   9 m long, 0.15 m wide, 0.45 m high, the same ramps (a thin bar on its floats)
//   pipe:   8 m long, 0.35 m across, 0.45 m high, round on top (gravity pushes off the middle as it would a drum)
// Friction is a deceleration against the rider's way over the (still) feature, mu g, never past rest: the plastic is wet.
const PARK_KINDS={
  kicker:{len:4,  hw:1.0,   H:1.0,  ramp:4,         mu:0.10},
  box:   {len:10, hw:0.5,   H:0.4,  ramp:PARK_RAMP, mu:0.10},
  rail:  {len:9,  hw:0.075, H:0.45, ramp:PARK_RAMP, mu:0.07},
  pipe:  {len:8,  hw:0.175, H:0.45, ramp:PARK_RAMP, mu:0.07}};
const PIPE_R=0.7, PIPE_SEG=8;   // the radius gravity sees across the pipe's top (flatter than the tube it is drawn as, or nobody would hold it)
const PARK={on:true, test:null, feats:[], met:0, by:0, copies:[], mesh:null};
// the course: lane, kind, z along the lap (the first of it is PARK_Z0 up the lake). Left and right take turns, outside the wake.
const PARK_COURSE=[['kicker',-8.5,6],['box',-8.5,19],['rail',-8.5,44],['kicker',9,62],['pipe',9,76]];
function parkMake(kind,x,z,yaw=0){
  const K=PARK_KINDS[kind];
  return {kind,x,z,yaw,sn:Math.sin(yaw),cs:Math.cos(yaw),len:K.len,hl:K.len/2,hw:K.hw,H:K.H,ramp:K.ramp,mu:K.mu};
}
for(const [k,x,z] of PARK_COURSE)PARK.feats.push(parkMake(k,x,z+PARK_Z0,0));
// test features (tools/probe.js) are fixed in the world and do not repeat; null puts the course back
function parkTest(list){ PARK.test=list; }
const PQ={f:-1,h:0,nx:0,ny:1,nz:0,s:0,d:0}, PQ2={f:-1,h:0,nx:0,ny:1,nz:0,s:0,d:0};
// The surface under (x, z) for a board heading by: the feature index, or -1, with the height and normal written into o.
// A board hangs over a feature's own width by some: a little in line with it, more across it (PARK_SUPPORT).
function parkQ(x,z,by,o){
  const L=PARK.test||PARK.feats, per=PARK.test?0:PARK_PERIOD;
  for(let i=0;i<L.length;i++){
    const F=L[i]; let dz=z-F.z; if(per){ let k=Math.round(dz/per); if(k<0)k=0; dz-=k*per; }
    const dx=x-F.x, s=dx*F.sn+dz*F.cs, d=dx*F.cs-dz*F.sn;
    if(s<-F.hl||s>F.hl||d<-F.hw-PARK_SUPPORT[1]||d>F.hw+PARK_SUPPORT[1])continue;
    const sp=Math.sin(by-F.yaw), a=sp*sp, hws=F.hw+PARK_SUPPORT[0]+(PARK_SUPPORT[1]-PARK_SUPPORT[0])*a;
    if(d<-hws||d>hws)continue;
    let h,hs=0,hd=0;
    if(F.kind==='kicker'){ const u=(s+F.hl)/F.len; h=F.H*Math.pow(u,1.8); hs=F.H*1.8*Math.pow(u,0.8)/F.len; }
    else { const e=F.hl-Math.abs(s); if(e<F.ramp){ h=F.H*e/F.ramp; hs=s>0?-F.H/F.ramp:F.H/F.ramp; } else h=F.H;
      if(F.kind==='pipe'){ h-=d*d/(2*PIPE_R); hd=-d/PIPE_R; } }
    // floating: it rides the chop of the water under its middle, but the first 0.15 m of a ramp settles onto the water at its
    // toe, so the surface has no step where the water ends and the feature begins
    { const b=ambientH(F.x,F.z,simTime), k=1-h/PARK_TOE; h+=k>0?b+(waterAt(x,z,boatZ,simTime)-b)*k:b; }
    const nx=-(hs*F.sn+hd*F.cs), nz=-(hs*F.cs-hd*F.sn), il=1/Math.sqrt(nx*nx+1+nz*nz);
    o.f=i; o.h=h; o.nx=nx*il; o.ny=il; o.nz=nz*il; o.s=s; o.d=d; return i;
  }
  o.f=-1; return -1;
}
// is a feature within a few metres (the broad phase: a step near one counts in PARK.met, and looks ahead)?
function parkNear(x,z){
  const L=PARK.test||PARK.feats, per=PARK.test?0:PARK_PERIOD;
  for(let i=0;i<L.length;i++){
    const F=L[i]; let dz=z-F.z; if(per){ let k=Math.round(dz/per); if(k<0)k=0; dz-=k*per; }
    const dx=x-F.x, s=dx*F.sn+dz*F.cs, d=dx*F.cs-dz*F.sn;
    if(s>-F.hl-3&&s<F.hl+3&&d>-F.hw-3&&d<F.hw+3){ PARK.met++; return true; }
  }
  return false;
}
// the height a step ahead, with the features in it
function parkSurf(x,z,by,bz,t){
  const w=waterAt(x,z,bz,t);
  return parkQ(x,z,by,PQ2)>=0&&PQ2.h>w?PQ2.h:w;
}
// The camera stays out of a feature: inside its footprint (and 0.45 m round it) the lens is lifted over the top.
// Returns the height the lens needs at (x, z) at least; allocation-free.
function parkCamY(x,z,y){
  if(!PARK.on)return y;
  const L=PARK.test||PARK.feats, per=PARK.test?0:PARK_PERIOD;
  for(let i=0;i<L.length;i++){
    const F=L[i]; let dz=z-F.z; if(per){ let k=Math.round(dz/per); if(k<0)k=0; dz-=k*per; }
    const dx=x-F.x, s=dx*F.sn+dz*F.cs, d=dx*F.cs-dz*F.sn;
    if(s<-F.hl-0.45||s>F.hl+0.45||d<-F.hw-0.45||d>F.hw+0.45)continue;
    const top=F.H+ambientH(F.x,F.z,simTime)+PARK_CAM; if(y<top)y=top;
  }
  return y;
}
const _pf=V3();
function parkFall(F,verb){
  _pf.set(R.vel.x,0,R.vel.z); if(_pf.lengthSq()>1e-6)_pf.normalize();
  R.on=-1; bail(`${verb} the ${F.kind}`,_pf.clone(),R.vel);
}
const parkFeat=i=>(PARK.test||PARK.feats)[i];
// Contact, after the riding step has moved the rider: onto a feature from the water (a ramp, or a wall that is a fall),
// along it, and off it (the end's ramp is just more riding; a lip or a side is a drop, taken in the riding step with
// the look-ahead). Returns the feature the rider is on, -1 for the water, -9 if the step ended in a fall.
function parkContact(yaw){
  const f=parkQ(R.pos.x,R.pos.z,yaw,PQ), w=waterAt(R.pos.x,R.pos.z,boatZ,simTime), on=f>=0&&PQ.h>w+PARK_LOW;
  if(R.on<0){
    if(!on)return -1;
    if(PQ.h-R.pos.y>PARK_STEP){ parkFall(parkFeat(f),'Clipped'); return -9; }
    R.on=f; parkEnter(f,false,0); return f;
  }
  if(!on){   // ran off its edge or end: a small step down is just riding, more than that is a drop
    const drop=R.pos.y-w;
    if(drop>PARK_DROP){ takeoff(0,false,true); return -9; }
    parkExit(false); R.on=-1; if(AC&&Math.hypot(R.vel.x,R.vel.z)>4)sprayBurst(R.pos,8,0.35);   // off the end of one onto the water: a little splash
    return -1;
  }
  if(f!==R.on){ parkExit(false); R.on=f; parkEnter(f,false,0); }
  return f;
}
// the feature's friction against the way the rider goes (never past rest), and the pipe's roll off its round top
function parkSlide(dt,sp){
  const F=parkFeat(R.on);
  if(sp>0.01){ const m=Math.min(F.mu*G*dt,sp); R.vel.x-=R.vel.x/sp*m; R.vel.z-=R.vel.z/sp*m; }
  if(F.kind==='pipe'&&PQ.f===R.on){ const a=G*PQ.d/PIPE_R*dt; R.vel.x+=F.cs*a; R.vel.z-=F.sn*a; }
}
// in the air above a feature: came down on it from above (a landing), or through its side or end (a wall: a fall).
// Returns the feature to land on, -1 for none, -9 if it was a wall and the rider fell.
function parkAirLand(hWater){
  const f=parkQ(_brd.x,_brd.z,R.travelYaw+R.spin*DEG,PQ);
  if(f>=0&&_brd.y>PQ.h+0.15&&f!==FS.prevF)FS.over=f;   // flying over one (a gap, if it is not the one just left)
  if(f<0||PQ.h<=hWater+PARK_LOW||_brd.y>PQ.h||R.vel.y>=0||R.airT<=0.08)return -1;
  if(PARK.by>=PQ.h-0.08)return f;
  R.pos.copy(_brd); parkFall(parkFeat(f),'Clipped'); return -9;
}

// ---------- drawn once ----------
// One merged mesh for the whole lap (flat shaded, vertex colours: yellow, hot pink and navy), repeated down the lake by
// whole laps the way the shore is. A sweep: rings along the length, each a closed section, the top at the profile's height.
const PARK_COL={top:{kicker:[1,0.93,0],box:[0.9,0,0.49],rail:[1,0.93,0],pipe:[0.9,0,0.49]},side:[0.12,0.105,0.28],end:[0.08,0.07,0.2]};
function parkSweep(F){
  const prof=[], N=F.kind==='kicker'?14:0;
  if(N){ for(let i=0;i<=N;i++){ const u=i/N; prof.push([-F.hl+u*F.len,F.H*Math.pow(u,1.8)]); } }
  else prof.push([-F.hl,0],[-F.hl+F.ramp,F.H],[F.hl-F.ramp,F.H],[F.hl,0]);
  const hw=F.hw, bot=-0.3, sec=[];   // the section: points [d, dy below the top or null for the bottom], clockwise from the top left
  if(F.kind==='pipe'){ const n=PIPE_SEG, r=hw; for(let i=0;i<=n;i++){ const t=Math.PI*(1-i/n); sec.push([r*Math.cos(t),r*Math.sin(t)-r,0]); } for(let i=1;i<n;i++){ const t=-Math.PI*i/n; sec.push([r*Math.cos(t),r*Math.sin(t)-r,0]); } }
  else sec.push([-hw,0,0],[hw,0,0],[hw,0,1],[-hw,0,1]);
  const pos=[], ring=prof.map(([s,h])=>sec.map(([d,dy,b])=>[d,b?bot:h+dy,s]));
  const put=(a,b,c)=>{ for(const p of [a,b,c]){ const x=F.x+p[0]*F.cs+p[2]*F.sn, z=F.z-p[0]*F.sn+p[2]*F.cs; pos.push(x,p[1],z); } };
  const colors=[];
  for(let i=0;i<ring.length-1;i++) for(let j=0;j<sec.length;j++){
    const j2=(j+1)%sec.length, a=ring[i][j], b=ring[i][j2], c=ring[i+1][j2], d=ring[i+1][j];
    const top=F.kind==='pipe'?j<PIPE_SEG:j===0; put(a,c,b); put(a,d,c);
    colors.push(top?'top':'side',top?'top':'side');
  }
  // end caps
  for(const [r,flip] of [[ring[0],1],[ring[ring.length-1],0]]){ const n=r.length; for(let j=1;j<n-1;j++){ if(flip)put(r[0],r[j],r[j+1]); else put(r[0],r[j+1],r[j]); colors.push('end'); } }
  return {pos,colors};
}
function parkBuild(){
  const pos=[], col=[];
  for(const F of PARK.feats){ const {pos:p,colors}=parkSweep(F); for(let i=0;i<p.length;i++)pos.push(p[i]);
    for(const c of colors){ const v=c==='top'?PARK_COL.top[F.kind]:c==='end'?PARK_COL.end:PARK_COL.side; for(let k=0;k<3;k++)col.push(v[0],v[1],v[2]); } }
  const g=new THREE.BufferGeometry(); g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3)); g.setAttribute('color',new THREE.Float32BufferAttribute(col,3)); g.computeVertexNormals();
  g.computeBoundingSphere();
  const m=mat(0xffffff,{vertexColors:true,roughness:0.5,metalness:0.0,flatShading:true,side:THREE.DoubleSide});
  PARK.mesh=new THREE.Mesh(g,m); PARK.mesh.castShadow=true; PARK.mesh.receiveShadow=true;
  for(let i=0;i<4;i++){ const me=new THREE.Mesh(g,m); me.castShadow=true; me.receiveShadow=true; me.visible=false; scene.add(me); PARK.copies.push(me); }
}
// each frame: the laps nearest the camera, whole laps down the lake; none before the course's start, none with it off
function parkUpdate(){
  const cz=camera.position.z, k0=Math.floor((cz-PARK_Z0)/PARK_PERIOD)-1;
  for(let i=0;i<PARK.copies.length;i++){ const k=k0+i, me=PARK.copies[i]; me.visible=PARK.on&&k>=0; me.position.z=k*PARK_PERIOD; }
}
parkBuild();

// ---------- what a feature is worth ----------
// The time on a feature is read as it goes (in line with it, square to it, a nose or tail pressed) and paid as the rider
// leaves it: a 50-50, a boardslide, a lipslide, a nose or tail press. Slides are surface moves: they join a line that is
// running, a transfer, a gap and a spin on or off are air moves and start one. A fall pays no slide. Said in the trick
// callout the way the water's tricks are (js/11-game.js surfaceTrick, scoreTrick), and in the trick list (BOOK, 'Park').
const FS={f:-1,t:0,line:0,square:0,nose:0,tail:0,slid:0,from:'end',side:0,across:0,prevF:-1,over:-1,exitName:'',exitT:-9};
const PARK_PAY={'50-50':[120,'Straight down it'],'Boardslide':[160,'Square on it, the whole way'],'Lipslide':[220,'Across it from the side, nose first'],
  'Nose Press':[180,'Weight over the nose'],'Tail Press':[180,'Weight over the tail']};
const PARK_PTS={box:1,rail:1.5,pipe:1.8,kicker:0}, PARK_MIN=0.45;   // what a kind multiplies by, and the least time a slide counts
function parkNoFeat(){ FS.f=-1; FS.t=0; FS.prevF=-1; FS.exitName=''; }
// on: from 'end' (ridden up the ramp) or 'air' (down from above, with the sideways way it was going: side, + toward +d)
function parkEnter(f,air,side){
  FS.f=f; FS.t=FS.line=FS.square=FS.nose=FS.tail=FS.slid=FS.across=0; FS.from=air?'air':'end';
  FS.side=air&&Math.abs(side)>0.3?Math.sign(side):0;   // got on from the side, going toward +d (1) or -d (-1)
}
function parkTrack(dt,yaw){
  if(FS.f!==R.on)return;
  const F=parkFeat(R.on), sp=Math.sin(yaw-F.yaw), a=sp*sp;
  FS.t+=dt; if(a<0.25)FS.line+=dt; else if(a>0.75){ FS.square+=dt; FS.across+=(Math.sin(yaw)*F.cs-Math.cos(yaw)*F.sn)*dt; }   // across: which way the nose points over the width (+ toward +d)
  if(Math.abs(R.press)>0.5){ if(R.press>0)FS.nose+=dt; else FS.tail+=dt; }
  FS.slid+=Math.hypot(R.vel.x,R.vel.z)*dt;
}
function parkExit(air){
  const f=FS.f; FS.prevF=f; FS.over=-1; if(f<0)return;
  const F=parkFeat(f); FS.f=-1; FS.exitName=''; FS.exitT=simTime;
  if(F.kind==='kicker'||FS.t<PARK_MIN)return;
  const T=FS.t; let name=null;
  if(FS.nose+FS.tail>=0.5*T)name=FS.nose>=FS.tail?'Nose Press':'Tail Press';
  else if(FS.square>=0.5*T)name=FS.side!==0&&FS.across*FS.side>0?'Lipslide':'Boardslide';   // on from the side with the nose across the way it was going: a lipslide
  else if(FS.line>=0.6*T)name='50-50';
  if(!name)return;
  const P=PARK_PAY[name], pts=Math.round((P[0]+10*FS.slid)*PARK_PTS[F.kind]/10)*10, full=(R.switchStance?'Switch ':'')+name;
  if(air)FS.exitName=full;
  surfaceTrick(full,pts,`${FS.slid.toFixed(0)} m down the ${F.kind} · ${P[1]}`,false,name,false);
}
// down on a feature from the air: where it came from, a transfer if it left another one, a gap if it flew over one
function parkLandOn(lf,side){
  const prev=FS.prevF, hop=FS.over;
  parkEnter(lf,true,side);
  if(hop>=0&&hop!==lf)surfaceTrick('Gap',PARK_GAP,`Over the ${parkFeat(hop).kind}`,true,'Gap',false);
  if(prev>=0&&prev!==lf&&simTime-FS.exitT<2.5)surfaceTrick('Transfer',PARK_TRANSFER,`${parkFeat(prev).kind} to ${parkFeat(lf).kind}`,true,'Transfer',false);
  FS.over=-1;
}
function parkLandWater(){
  if(FS.over>=0)surfaceTrick('Gap',PARK_GAP,`Over the ${parkFeat(FS.over).kind}`,true,'Gap',false);
  FS.over=-1; FS.prevF=-1;
}
