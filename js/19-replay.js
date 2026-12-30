// Replay (v0.17 Clips, docs/superpowers/specs/2026-12-15-clips-design.md): the last 20 s of riding are always kept, as
// the numbers that draw it, not as video. One frame of the rider is the rider's few vectors and every bone's turn (about
// 1.2 kB); the spray is each drop's launch, and the foam each patch's drop, so a replay can be drawn from any camera, at any
// speed, and a clip drawn from it at any size. Written from the end of tick() (js/16-main.js), after everything has moved,
// and only read from: recording changes nothing in the game. Everything is made once, here or at the first frame the rider
// model is in; the frame loop only writes into it.
'use strict';
const RP_HZ=60, RP_SPAN=20, RP_CAP=RP_SPAN*RP_HZ+24, RP_EMIT=48000, RP_FOAM=512, RP_EV=128, RP_STATE=['riding','air','bail'];
// the numbers of R, one float each, that the cameras and a clip's score and sound read
const RPK=['steer','press','tension','slide','ropeTaut','maxH','boardYaw','bailT','roll','flip','spin','airT','travelYaw','heel','wet','on','switchStance'];
const REPLAY={ rec:true, on:false, n:0, head:0, rt:0, t0:0, t1:0, cut:false, bad:null,
  // the screen: the playhead (a time in the recording), what it is doing, and the cut a clip would take
  t:0, playing:false, speed:1, cam:-1, a:0, b:0, ready:false };
// one frame of what the rider is: the vectors above, the rider's, board's and handle's place, every bone's turn, the crew's heads
const RPB={ holder:null, ncrew:-1, FS:0, F:null, T:null, ST:null, BZ:null, SC:null, D:null, acc:0,
  bones:[], pi:[], wq:[], wp:[], root:null, head:null, crew:[], J:[], nodes:[], nB:0, nJ:0, nC:0, oQ:0, oS:0, oJ:0, oN:0, oB:0, oRoot:0, oHead:0, oC:0, oH:0 };
// the spray: one launch each, packed (a drop's position to the float, its speed to 5 mm/s, its life and size to a hundredth)
const RPE={ h:0, n:0, P:new Float32Array(RP_EMIT*3), V:new Int16Array(RP_EMIT*3), T:new Float64Array(RP_EMIT), L:new Uint8Array(RP_EMIT), S:new Uint16Array(RP_EMIT), K:new Uint8Array(RP_EMIT) };
// the foam: where and when each patch was dropped
const RPF={ h:0, n:0, X:new Float32Array(RP_FOAM), Z:new Float32Array(RP_FOAM), S:new Float32Array(RP_FOAM), Y:new Float32Array(RP_FOAM), T:new Float64Array(RP_FOAM) };
// what the game said: a trick's callout, a splash, a landing; for a clip's captions and its sound
const RPV={ h:0, n:0, T:new Float64Array(RP_EV), K:new Uint8Array(RP_EV), A:new Float32Array(RP_EV), B:new Float32Array(RP_EV), N:new Array(RP_EV).fill(''), P:new Array(RP_EV).fill(''), U:new Array(RP_EV).fill(''), X:new Uint8Array(RP_EV) };
const RPV_TRICK=1, RPV_SPLASH=2, RPV_LAND=3;

function replayBytes(){ let b=RPE.P.byteLength+RPE.V.byteLength+RPE.T.byteLength+RPE.L.byteLength+RPE.S.byteLength+RPE.K.byteLength+RPF.X.byteLength*4+RPF.T.byteLength+RPV.T.byteLength+RPV.A.byteLength*2+RPV.K.byteLength+RPV.X.byteLength;
  if(RPB.F)b+=RPB.F.byteLength+RPB.T.byteLength*4+RPB.D.byteLength; return b; }
function replayClear(){ REPLAY.n=0; REPLAY.head=0; RPE.n=0; RPE.h=0; RPF.n=0; RPF.h=0; RPV.n=0; RPV.h=0; RPB.acc=0; }
// the rider model is in (or a new one is): which bones, in the order a parent comes before its children, and where each goes in a frame
function replayLayout(){
  const P=RPB; P.bones.length=0; P.crew.length=0; P.J.length=0; P.nodes.length=0;
  for(const n in RIG.rest){ const b=RIG.bones[n]; if(b)P.bones.push(b); }
  P.root=RIG.bones.Root; P.head=RIG.bones.head; P.pi.length=0; P.wq.length=0; P.wp.length=0;
  for(const b of P.bones){ P.pi.push(P.bones.indexOf(b.parent)); P.wq.push(RIG.wq[b.name]); P.wp.push(RIG.wp[b.name]); }
  for(const F of CREW)P.crew.push(F.bones.head);
  P.J.push(J.hips,J.head,J.headUp,J.look,J.sh,J.headLeft);
  P.nodes.push(rider,board,boardShow,handle);
  P.nB=P.bones.length; P.nJ=P.J.length; P.nC=P.crew.length;
  P.oQ=6+RPK.length+1; P.oS=P.oQ+8; P.oJ=P.oS+4; P.oN=P.oJ+3*P.nJ; P.oB=P.oN+7*P.nodes.length; P.oRoot=P.oB+4*P.nB; P.oHead=P.oRoot+3; P.oC=P.oHead+1;
  P.oH=P.oC+4*P.nC; const FS=P.oH+9;   // the hems last: nine numbers (HEM.x, js/08-rider.js)
  if(FS!==P.FS||!P.F){ P.FS=FS; P.F=new Float32Array(RP_CAP*FS); P.T=new Float64Array(RP_CAP); P.ST=new Float64Array(RP_CAP); P.BZ=new Float64Array(RP_CAP); P.SC=new Float64Array(RP_CAP); P.D=new Uint8Array(RP_CAP); }
  P.holder=RIG.holder; P.ncrew=CREW.length; RPS.snap=null; replayClear();
}
function rpV(F,o,v){ F[o]=v.x; F[o+1]=v.y; F[o+2]=v.z; }
function rpQ(F,o,q){ F[o]=q.x; F[o+1]=q.y; F[o+2]=q.z; F[o+3]=q.w; }
// One frame, from the end of tick(): at most RP_HZ of them a second, whatever the display does. No objects: the frame
// loop writes into the arrays above and makes nothing (tools/probe.js checkClips reads this function's source for that).
function replayRecord(dt){
  const P=RPB;
  if(!REPLAY.rec||!RIG.ready)return;   // without the rider model there is nothing to show: no replay
  if(P.holder!==RIG.holder||P.ncrew!==CREW.length)replayLayout();
  REPLAY.rt+=dt; P.acc+=dt;
  if(P.acc<1/RP_HZ-1e-6)return;
  P.acc-=1/RP_HZ; if(P.acc>1/RP_HZ)P.acc=0;
  const F=P.F, FS=P.FS, cap=RP_CAP;
  let n=REPLAY.n, last=-1, disc=1;
  if(n>0){ last=(REPLAY.head+n-1)%cap;
    if(spray.clock<P.SC[last]){ replayClear(); n=0; last=-1; }   // the spray's clock was put back: a new run, nothing before it can be shown with it
  }
  if(n>0){ const o=last*FS;
    disc=(Math.abs(R.pos.x-F[o]) + Math.abs(R.pos.y-F[o+1]) + Math.abs(R.pos.z-F[o+2])>5 || REPLAY.rt-P.T[last]>0.1 || REPLAY.cut)?1:0; }
  REPLAY.cut=false;
  while(n>0&&REPLAY.rt-P.T[REPLAY.head]>RP_SPAN+1/RP_HZ){ REPLAY.head=(REPLAY.head+1)%cap; n--; }
  const slot=(REPLAY.head+n)%cap; if(n<cap)n++; else REPLAY.head=(REPLAY.head+1)%cap;
  REPLAY.n=n;
  let o=slot*FS;
  F[o++]=R.pos.x; F[o++]=R.pos.y; F[o++]=R.pos.z; F[o++]=R.vel.x; F[o++]=R.vel.y; F[o++]=R.vel.z;
  for(let i=0;i<RPK.length;i++)F[o++]=R[RPK[i]]||0;
  F[o++]=R.state==='riding'?0:R.state==='air'?1:2;
  rpQ(F,o,R.quat); o+=4; rpQ(F,o,R.baseQuat); o+=4;
  F[o++]=SESSION.score; F[o++]=LINE.links; F[o++]=LINE.mult; F[o++]=LINE.pot;
  for(let i=0;i<P.nJ;i++){ rpV(F,o,P.J[i]); o+=3; }
  for(let i=0;i<P.nodes.length;i++){ const nd=P.nodes[i]; rpV(F,o,nd.position); rpQ(F,o+3,nd.quaternion); o+=7; }
  for(let i=0;i<P.nB;i++){ rpQ(F,o,P.bones[i].quaternion); o+=4; }
  rpV(F,o,P.root.position); o+=3; F[o++]=P.head.scale.x;
  for(let i=0;i<P.nC;i++){ rpQ(F,o,P.crew[i].quaternion); o+=4; }
  for(let i=0;i<9;i++)F[o++]=HEM.x[i];
  P.T[slot]=REPLAY.rt; P.ST[slot]=simTime; P.BZ[slot]=boatZ; P.SC[slot]=spray.clock; P.D[slot]=disc;
  REPLAY.t0=P.T[REPLAY.head]; REPLAY.t1=REPLAY.rt;
}
// a drop of spray leaves: Spray.emit (js/10-particles.js) says so
function replayEmit(x,y,z,vx,vy,vz,life,size,kind,clock){
  const i=RPE.h; RPE.h=i+1===RP_EMIT?0:i+1; if(RPE.n<RP_EMIT)RPE.n++;
  const j=i*3; RPE.P[j]=x; RPE.P[j+1]=y; RPE.P[j+2]=z;
  RPE.V[j]=Math.max(-32767,Math.min(32767,Math.round(vx*200))); RPE.V[j+1]=Math.max(-32767,Math.min(32767,Math.round(vy*200))); RPE.V[j+2]=Math.max(-32767,Math.min(32767,Math.round(vz*200)));
  RPE.T[i]=clock; RPE.L[i]=Math.min(255,Math.round(life*50)); RPE.S[i]=Math.min(65535,Math.round(size*20000)); RPE.K[i]=kind;
}
// a patch of foam is dropped: dropFoam (js/10-particles.js)
function replayFoam(x,z,s,yaw){
  const i=RPF.h; RPF.h=i+1===RP_FOAM?0:i+1; if(RPF.n<RP_FOAM)RPF.n++;
  RPF.X[i]=x; RPF.Z[i]=z; RPF.S[i]=s; RPF.Y[i]=yaw; RPF.T[i]=REPLAY.rt;
}
// the game says something: a trick's callout (kind 1: name, points, line, a fall), a splash (2: how loud), a landing (3: how hard)
function replayEvent(kind,a,b,name,pts,sub,bail){
  if(!REPLAY.rec)return;
  const i=RPV.h; RPV.h=i+1===RP_EV?0:i+1; if(RPV.n<RP_EV)RPV.n++;
  RPV.T[i]=REPLAY.rt; RPV.K[i]=kind; RPV.A[i]=a; RPV.B[i]=b; RPV.N[i]=name||''; RPV.P[i]=pts||''; RPV.U[i]=sub||''; RPV.X[i]=bail?1:0;
  if(kind===RPV_TRICK&&typeof replayHud==='function')replayHud(true);
}

// ---------------------------------------------------------------------------------------------------------------------
// Playback. A frame of the recording is put back where the game keeps the rider (R, J, the groups, every bone, the
// forward-kinematics caches the cameras read), between the two frames either side of the time asked, so slow motion is
// smooth. Nothing here makes an object while it runs. What the screen changed is put back by replayClose, from a copy
// taken when it opened (made once, the first time).
const RPI_BY=RPK.indexOf('boardYaw'), RPI_TY=RPK.indexOf('travelYaw'), RPI_ROPE=RPK.indexOf('ropeTaut'), RPI_SW=RPK.indexOf('switchStance');
const _rpq=new THREE.Quaternion(), _rpa=V3(), _rpb=V3(), _rpc=V3(), _rpv=V3(), _rpp=V3();
const RPS={ k:0, a:0, b:0, f:0, sprayM:0, foamUsed:0, snap:null, off:0, keepRec:true };
function rpL(F,oa,ob,i,k){ return F[oa+i]+(F[ob+i]-F[oa+i])*k; }
function rpLq(F,oa,ob,k,q){
  let bx=F[ob], by=F[ob+1], bz=F[ob+2], bw=F[ob+3];
  if(F[oa]*bx+F[oa+1]*by+F[oa+2]*bz+F[oa+3]*bw<0){ bx=-bx; by=-by; bz=-bz; bw=-bw; }
  q.set(F[oa]+(bx-F[oa])*k,F[oa+1]+(by-F[oa+1])*k,F[oa+2]+(bz-F[oa+2])*k,F[oa+3]+(bw-F[oa+3])*k).normalize();
}
function rpLv(F,oa,ob,k,v){ v.set(rpL(F,oa,ob,0,k),rpL(F,oa,ob,1,k),rpL(F,oa,ob,2,k)); }
// which two frames a time falls between, and how far: RPS.a, RPS.b (slots) and RPS.f (0..1; never across a cut)
function rpFind(t){
  const P=RPB, n=REPLAY.n, head=REPLAY.head;
  let lo=0, hi=n-1; while(lo<hi){ const m=(lo+hi+1)>>1; if(P.T[(head+m)%RP_CAP]<=t)lo=m; else hi=m-1; }
  const a=(head+lo)%RP_CAP, b=lo+1<n?(a+1)%RP_CAP:a; RPS.k=lo; RPS.a=a; RPS.b=b; RPS.f=0;
  if(b!==a&&!P.D[b]){ const d=P.T[b]-P.T[a]; if(d>1e-9)RPS.f=Math.max(0,Math.min(1,(t-P.T[a])/d)); }
}
// the rider and the boat's clocks at time t: everything the cameras read, and every node that moves
function replayPose(t){
  const P=RPB; if(REPLAY.n<1||!P.F)return;
  rpFind(t); const F=P.F, FS=P.FS, a=RPS.a, b=RPS.b, k=RPS.f, oa=a*FS, ob=b*FS;
  R.pos.set(rpL(F,oa,ob,0,k),rpL(F,oa,ob,1,k),rpL(F,oa,ob,2,k)); R.vel.set(rpL(F,oa,ob,3,k),rpL(F,oa,ob,4,k),rpL(F,oa,ob,5,k));
  for(let i=0;i<RPK.length;i++){ const x0=F[oa+6+i], x1=F[ob+6+i];
    R[RPK[i]]=(i===RPI_BY||i===RPI_TY)?x0+wrapAngle(x1-x0)*k:(i===RPI_ROPE||i===RPI_SW)?x0>0.5:x0+(x1-x0)*k; }
  R.state=RP_STATE[F[oa+P.oQ-1]|0];
  rpLq(F,oa+P.oQ,ob+P.oQ,k,R.quat); rpLq(F,oa+P.oQ+4,ob+P.oQ+4,k,R.baseQuat);
  for(let i=0;i<P.nJ;i++){ const o=P.oJ+3*i; rpLv(F,oa+o,ob+o,k,P.J[i]); }
  for(let i=0;i<P.nodes.length;i++){ const nd=P.nodes[i], o=P.oN+7*i; rpLv(F,oa+o,ob+o,k,nd.position); rpLq(F,oa+o+3,ob+o+3,k,nd.quaternion); }
  for(let i=0;i<P.nB;i++){ const o=P.oB+4*i; rpLq(F,oa+o,ob+o,k,P.bones[i].quaternion); }
  rpLv(F,oa+P.oRoot,ob+P.oRoot,k,P.root.position);
  for(let i=0;i<P.nC;i++){ const o=P.oC+4*i; rpLq(F,oa+o,ob+o,k,P.crew[i].quaternion); }
  for(let i=0;i<9;i++)HEM.x[i]=rpL(F,oa,ob,P.oH+i,k);
  hemShow();
  simTime=P.ST[a]+(P.ST[b]-P.ST[a])*k; boatZ=P.BZ[a]+(P.BZ[b]-P.BZ[a])*k;
  boat.position.set(0,0.02+0.03*Math.sin(simTime*2.1),boatZ);
  boat.rotation.set(-2.5*DEG+0.4*DEG*Math.sin(simTime*1.7),0,1.2*DEG*Math.sin(simTime*1.3));
  rider.updateMatrixWorld(true);
  // the forward kinematics the cameras read (RIG.wq, RIG.wp): each bone on its parent's
  for(let i=0;i<P.nB;i++){ const pi=P.pi[i], bn=P.bones[i];
    if(pi<0){ P.wq[i].copy(bn.quaternion); P.wp[i].copy(bn.position); }
    else { P.wq[i].copy(P.wq[pi]).multiply(bn.quaternion); P.wp[i].copy(bn.position).applyQuaternion(P.wq[pi]).add(P.wp[pi]); } }
}
// the same, and what the pose leaves behind: the rope between the pylon and the handle, the sun's shadow, the wet, the spray and the foam
function replayShow(t){
  const P=RPB; if(REPLAY.n<1||!P.F)return;
  replayPose(t);
  handleW.copy(handle.position);
  rpRope(); wetRider();
  shadowSnap(_rpv.set(R.pos.x*0.5,0,(R.pos.z+boatZ)*0.5)); sun.position.copy(_rpv).addScaledVector(SUN,80); sun.target.position.copy(_rpv);
  replaySprayAt(P.SC[RPS.a]+(P.SC[RPS.b]-P.SC[RPS.a])*RPS.f); replayFoamAt(t);
}
// js/12-visuals.js's rope, from the pylon to the handle, with the sag it has slack (a bail lets go of the handle)
function rpRope(){
  const pyl=pylonPos(); _rpa.copy(handleW).sub(pyl); const dist=_rpa.length(), ropeL=ROPE_LEN-0.5;
  const sag=R.state==='bail'?0.8:(dist<ropeL-0.08?Math.sqrt(Math.max(0,ropeL*ropeL-dist*dist))*0.35:0);
  const n=ropeSegs.length; _rpb.copy(pyl);
  for(let i=0;i<n;i++){ const tt=(i+1)/n; _rpc.copy(pyl).lerp(handleW,tt); _rpc.y-=sag*Math.sin(tt*Math.PI);
    const wy=waterAt(_rpc.x,_rpc.z,boatZ,simTime)+0.06; if(_rpc.y<wy)_rpc.y=wy; placeLimb(ropeSegs[i],_rpb,_rpc); _rpb.copy(_rpc); }
}
// the spray as it was at spray clock c: the launches up to then, in the ring the shader reads
function rpPut(e){
  const E=RPE, i=(E.h-E.n+e+RP_EMIT*2)%RP_EMIT, S=spray, s=S.i; S.i=(s+1)%S.size; if(S.dn===0)S.d0=s; S.dn=Math.min(S.size,S.dn+1);
  const Pa=S.aP0.array, Va=S.aV0.array, Ta=S.aT.array, j=i*3, q=s*3;
  Pa[q]=E.P[j]; Pa[q+1]=E.P[j+1]; Pa[q+2]=E.P[j+2]; Va[q]=E.V[j]/200; Va[q+1]=E.V[j+1]/200; Va[q+2]=E.V[j+2]/200;
  Ta[s*4]=E.T[i]; Ta[s*4+1]=E.L[i]/50; Ta[s*4+2]=E.S[i]/20000; Ta[s*4+3]=E.K[i];
}
function replaySprayAt(c){
  const E=RPE, S=spray; let lo=0, hi=E.n;   // how many launches were made by clock c
  while(lo<hi){ const m=(lo+hi)>>1; if(E.T[(E.h-E.n+m+RP_EMIT*2)%RP_EMIT]<=c)lo=m+1; else hi=m; }
  const m=lo;
  if(m<RPS.sprayM||RPS.sprayM<0||m-RPS.sprayM>S.size){ // backwards, or far: start the ring again from the newest launches that can still be seen
    const Ta=S.aT.array; for(let i=0;i<S.size;i++)Ta[i*4+1]=0;
    let from=Math.max(0,m-S.size); while(from<m&&E.T[(E.h-E.n+from+RP_EMIT*2)%RP_EMIT]<c-6)from++;
    S.i=0; S.dn=0; for(let e=from;e<m;e++)rpPut(e);
    S.dn=S.size; S.d0=0;
  } else for(let e=RPS.sprayM;e<m;e++)rpPut(e);
  RPS.sprayM=m; S.clock=c; S.update(0);
}
// the foam as it was at time t: the patches dropped in the ten seconds before
function replayFoamAt(t){
  const F=RPF; let used=0;
  for(let j=F.n-1;j>=0&&used<FOAM_N;j--){ const i=(F.h-F.n+j+RP_FOAM*2)%RP_FOAM, age=t-F.T[i]; if(age<0)continue; if(age>FOAM_LIFE)break;
    const d=foamData[used++]; d.x=F.X[i]; d.z=F.Z[i]; d.s=F.S[i]; d.yaw=F.Y[i]; d.t=age; }
  for(let i=used;i<RPS.foamUsed;i++){ foamData[i].t=-1; foam.setMatrixAt(i,_m0); }
  RPS.foamUsed=used; updateFoam(0,simTime);
}
// ---------------------------------------------------------------------------------------------------------------------
// Opening and closing the screen. Everything playback writes is copied first (into arrays made once) and put back exactly.
const RP_CAMKEYS=['fov','trauma','side','air','bailK','off','dist','h','y','bz','free','tilt','blur'];
function rpSnapshot(){
  const P=RPB;
  if(!RPS.snap){
    const nodes=[rider,board,boardShow,handle,boat,camera,sun,sun.target]; for(const s of ropeSegs)nodes.push(s); for(const b of P.bones)nodes.push(b); for(const c of P.crew)nodes.push(c);
    RPS.snap={ nodes, nodeN:new Float64Array(nodes.length*10), nb:P.nB, fk:new Float64Array(P.nB*7), v:new Float64Array(64), sp:null, sv:null, st:null, fd:null, fm:null, fc:null, foamI:0, foamClock:0, i:0, dn:0, d0:0, clock:0, size:0 };
  }
  const S=RPS.snap; let o=0;
  for(let i=0;i<S.nodes.length;i++){ const n=S.nodes[i], q=n.quaternion, p=n.position, c=n.scale, a=S.nodeN; a[o]=p.x; a[o+1]=p.y; a[o+2]=p.z; a[o+3]=q.x; a[o+4]=q.y; a[o+5]=q.z; a[o+6]=q.w; a[o+7]=c.x; a[o+8]=c.y; a[o+9]=c.z; o+=10; }
  o=0; for(let i=0;i<P.nB;i++){ const q=P.wq[i], p=P.wp[i]; S.fk[o]=q.x; S.fk[o+1]=q.y; S.fk[o+2]=q.z; S.fk[o+3]=q.w; S.fk[o+4]=p.x; S.fk[o+5]=p.y; S.fk[o+6]=p.z; o+=7; }
  // R's numbers, the joints the cameras read, the clocks and the camera
  const v=S.v; o=0; v[o++]=R.pos.x; v[o++]=R.pos.y; v[o++]=R.pos.z; v[o++]=R.vel.x; v[o++]=R.vel.y; v[o++]=R.vel.z;
  for(let i=0;i<RPK.length;i++)v[o++]=R[RPK[i]]?+R[RPK[i]]:0;
  S.state=R.state;
  v[o++]=simTime; v[o++]=boatZ; v[o++]=handleW.x; v[o++]=handleW.y; v[o++]=handleW.z; v[o++]=cam.pos.x; v[o++]=cam.pos.y; v[o++]=cam.pos.z; v[o++]=cam.look.x; v[o++]=cam.look.y; v[o++]=cam.look.z;
  v[o++]=cam.anc.x; v[o++]=cam.anc.y; v[o++]=cam.anc.z; v[o++]=cam.q.x; v[o++]=cam.q.y; v[o++]=cam.q.z; v[o++]=cam.q.w;
  for(let i=0;i<RP_CAMKEYS.length;i++)v[o++]=cam[RP_CAMKEYS[i]];
  S.vn=o; S.mode=cam.mode; S.snapFlag=cam.snap; S.hide=cam.hideHead; S.cfov=camera.fov; S.cnear=camera.near; S.paused=paused;
  // R.quat, R.baseQuat and the joints
  S.rq=S.rq||new Float64Array(8+3*P.nJ); R.quat.toArray(S.rq,0); R.baseQuat.toArray(S.rq,4); for(let i=0;i<P.nJ;i++)P.J[i].toArray(S.rq,8+3*i);
  S.hem=S.hem||new Float32Array(9); S.hem.set(HEM.x);
  // the spray ring and the foam
  const sz=spray.n; if(!S.sp||S.sp.length!==sz*3){ S.sp=new Float32Array(sz*3); S.sv=new Float32Array(sz*3); S.st=new Float32Array(sz*4); }
  S.sp.set(spray.aP0.array); S.sv.set(spray.aV0.array); S.st.set(spray.aT.array); S.i=spray.i; S.dn=spray.dn; S.d0=spray.d0; S.clock=spray.clock; S.size=spray.size;
  if(!S.fd){ S.fd=new Float64Array(FOAM_N*5); S.fm=new Float32Array(foam.instanceMatrix.array.length); S.fc=new Float32Array(foam.instanceColor?foam.instanceColor.array.length:0); }
  for(let i=0;i<FOAM_N;i++){ const f=foamData[i]; S.fd[i*5]=f.x; S.fd[i*5+1]=f.z; S.fd[i*5+2]=f.t; S.fd[i*5+3]=f.s; S.fd[i*5+4]=f.yaw; }
  S.fm.set(foam.instanceMatrix.array); if(foam.instanceColor)S.fc.set(foam.instanceColor.array); S.foamI=foamI; S.foamClock=foamClock;
}
function rpRestore(){
  const S=RPS.snap, P=RPB; if(!S)return;
  let o=0;
  for(let i=0;i<S.nodes.length;i++){ const n=S.nodes[i], a=S.nodeN; n.position.set(a[o],a[o+1],a[o+2]); n.quaternion.set(a[o+3],a[o+4],a[o+5],a[o+6]); n.scale.set(a[o+7],a[o+8],a[o+9]); o+=10; }
  o=0; for(let i=0;i<P.nB;i++){ P.wq[i].set(S.fk[o],S.fk[o+1],S.fk[o+2],S.fk[o+3]); P.wp[i].set(S.fk[o+4],S.fk[o+5],S.fk[o+6]); o+=7; }
  const v=S.v; o=0; R.pos.set(v[0],v[1],v[2]); R.vel.set(v[3],v[4],v[5]); o=6;
  for(let i=0;i<RPK.length;i++){ const x=v[o++]; R[RPK[i]]=(i===RPI_ROPE||i===RPI_SW)?x>0.5:x; }
  R.state=S.state; simTime=v[o++]; boatZ=v[o++]; handleW.set(v[o],v[o+1],v[o+2]); o+=3; cam.pos.set(v[o],v[o+1],v[o+2]); o+=3; cam.look.set(v[o],v[o+1],v[o+2]); o+=3;
  cam.anc.set(v[o],v[o+1],v[o+2]); o+=3; cam.q.set(v[o],v[o+1],v[o+2],v[o+3]); o+=4;
  for(let i=0;i<RP_CAMKEYS.length;i++)cam[RP_CAMKEYS[i]]=v[o++];
  cam.mode=S.mode; cam.snap=S.snapFlag; cam.hideHead=S.hide; camera.fov=S.cfov; camera.near=S.cnear; camera.updateProjectionMatrix();
  R.quat.fromArray(S.rq,0); R.baseQuat.fromArray(S.rq,4); for(let i=0;i<P.nJ;i++)P.J[i].fromArray(S.rq,8+3*i);
  HEM.x.set(S.hem); hemShow();
  spray.aP0.array.set(S.sp); spray.aV0.array.set(S.sv); spray.aT.array.set(S.st); spray.clock=S.clock; spray.dn=spray.size; spray.d0=0; spray.update(0); spray.i=S.i; spray.dn=0; spray.d0=S.d0;
  for(let i=0;i<FOAM_N;i++){ const f=foamData[i]; f.x=S.fd[i*5]; f.z=S.fd[i*5+1]; f.t=S.fd[i*5+2]; f.s=S.fd[i*5+3]; f.yaw=S.fd[i*5+4]; }
  foam.instanceMatrix.array.set(S.fm); foam.instanceMatrix.needsUpdate=true; if(foam.instanceColor){ foam.instanceColor.array.set(S.fc); foam.instanceColor.needsUpdate=true; }
  foamI=S.foamI; foamClock=S.foamClock;
  rider.updateMatrixWorld(true); wetRider();
}
// the screen opens: the game holds still, the recording stops, and the playhead goes where it is told (the end, if not)
function replayOpen(t){
  if(REPLAY.on||REPLAY.n<2||paused||!RPB.F)return false;
  rpSnapshot(); REPLAY.on=true; REPLAY.rec=false; paused=true;
  RPS.sprayM=-1; RPS.foamUsed=FOAM_N;   // the first picture clears what the game had in the air and on the water
  REPLAY.playing=false; REPLAY.speed=1; REPLAY.cam=cam.mode; REPLAY_CAM.on=false;
  replaySeek(t===undefined?REPLAY.t1:t);
  return true;
}
// back to the water: the game as it was
function replayClose(){
  if(!REPLAY.on)return;
  rpRestore(); REPLAY.on=false; REPLAY.rec=true; REPLAY.playing=false; REPLAY_CAM.on=false; RPB.acc=0;
  paused=RPS.snap.paused; camera.clearViewOffset(); camera.updateProjectionMatrix();   // the view the screen had lifted above its bar
}
// the playhead to t, with the camera brought up to it from a little before, so a slow camera is where it would have been
function replaySeek(t){
  t=Math.max(REPLAY.t0,Math.min(REPLAY.t1,t)); REPLAY.t=t;
  const pre=Math.max(REPLAY.t0,t-0.4);
  replayPose(pre); updateCamera(1/60,true);
  for(let s=pre+1/60;s<t;s+=1/60){ replayPose(s); updateCamera(1/60,false); }
  replayShow(t); updateCamera(1/60,false);
}
// one frame of the loop while the screen is open: the playhead moves at the speed asked, the picture and the camera follow
function replayFrame(dt){
  if(REPLAY.playing){ REPLAY.t+=dt*REPLAY.speed; if(REPLAY.t>=REPLAY.t1){ REPLAY.t=REPLAY.t1; REPLAY.playing=false; } }
  replayShow(REPLAY.t); updateCamera(dt,false); djUpdate(dt); replayUI();
}
// one recorded frame on (1) or back (-1)
function replayStep(dir){
  REPLAY.playing=false; const t=Math.max(REPLAY.t0,Math.min(REPLAY.t1,REPLAY.t+dir/RP_HZ)); REPLAY.t=t; replayShow(t); updateCamera(1/60,false);
}
// which camera the replay looks through: one of the game's (an index into CAMS) or, with -1, the free one. It does not
// touch the camera the player has saved: the game's own is put back when the screen closes.
function replayCam(i){
  REPLAY.cam=i; REPLAY_CAM.on=i<0; if(i>=0)cam.mode=i; cam.snap=true; replaySeek(REPLAY.t);
}
// ---------------------------------------------------------------------------------------------------------------------
// The clip's default cut: the last trick or line, with a second either side; or, with none, the last five seconds. A line
// is walked back to where it began and its first trick to where that left the water; a fall takes the few seconds before.
function replayTrimDefault(){
  const P=RPB, n=REPLAY.n; let a=REPLAY.t1-5, b=REPLAY.t1;
  if(n>1){
    let ev=-1; for(let j=0;j<RPV.n;j++){ const i=(RPV.h-1-j+RP_EV)%RP_EV; if(RPV.K[i]!==RPV_TRICK||RPV.T[i]<REPLAY.t0)continue; if(RPV.X[i]||RPV.P[i]!==''){ ev=i; break; } }
    if(ev>=0){
      const te=RPV.T[ev]; rpFind(te); let j=RPS.k, k0=j;
      const link=idx=>P.F[((REPLAY.head+idx)%RP_CAP)*P.FS+P.oS+1], st=idx=>P.F[((REPLAY.head+idx)%RP_CAP)*P.FS+P.oQ-1], onF=idx=>P.F[((REPLAY.head+idx)%RP_CAP)*P.FS+6+RPK.indexOf('on')];
      if(RPV.X[ev]){ while(j>0&&te-P.T[(REPLAY.head+j)%RP_CAP]<4)j--; a=P.T[(REPLAY.head+j)%RP_CAP]; b=te+2; }
      else {
        while(j>0&&link(j-1)>0&&te-P.T[(REPLAY.head+j-1)%RP_CAP]<14)j--;       // back to where the line began
        while(j>0&&(st(j-1)!==0||onF(j-1)>=0)&&te-P.T[(REPLAY.head+j-1)%RP_CAP]<14)j--;   // and its first trick to where it left the water
        a=P.T[(REPLAY.head+j)%RP_CAP]; let e=k0; while(e<n-1&&link(e)>0)e++; b=Math.max(te,P.T[(REPLAY.head+e)%RP_CAP]);
      }
      a-=1; b+=1;
    }
  }
  a=Math.max(REPLAY.t0,a); b=Math.min(REPLAY.t1,b);
  if(b-a>15)a=b-15; if(b-a<2){ const m=(a+b)/2; a=m-1; b=m+1; if(a<REPLAY.t0){ a=REPLAY.t0; b=a+2; } if(b>REPLAY.t1){ b=REPLAY.t1; a=b-2; } }
  REPLAY.a=a; REPLAY.b=b;
}
// the cut handles keep a clip between 2 and 15 s, inside what is recorded
function replayTrim(a,b,moved){
  const lo=REPLAY.t0, hi=REPLAY.t1;
  if(moved==='a'){ a=Math.max(lo,Math.min(a,b-2)); if(b-a>15)a=b-15; }
  else if(moved==='b'){ b=Math.min(hi,Math.max(b,a+2)); if(b-a>15)b=a+15; }
  REPLAY.a=a; REPLAY.b=b;
}

// ---------------------------------------------------------------------------------------------------------------------
// The screen. A bar along the bottom; the picture is lifted so the rider stays clear above it.
const RPU={ bar:document.getElementById('replay'), cap:document.getElementById('rp-cap'), time:document.getElementById('rp-time'), note:document.getElementById('rp-note'), line:document.getElementById('rp-line'),
  track:document.getElementById('rp-track'), sel:document.getElementById('rp-sel'), marks:document.getElementById('rp-marks'), ha:document.getElementById('rp-ha'), hb:document.getElementById('rp-hb'),
  head:document.getElementById('rp-head'), cam:document.getElementById('rp-cam'), play:document.getElementById('rp-play'), open:document.getElementById('replay-open'), last:{ f:-1, a:-1, b:-1 }, hot:0, drag:null, pad:new Uint8Array(16), ticks:[], seq:[] };
const RPU_CAMS=()=>{ if(!RPU.seq.length){ for(const i of CAM_ORDER)RPU.seq.push(i); RPU.seq.push(-1); } return RPU.seq; };
function rpPct(t){ return Math.max(0,Math.min(100,(t-REPLAY.t0)/Math.max(1e-6,REPLAY.t1-REPLAY.t0)*100)); }
function rpFmt(t){ t=Math.max(0,t); const m=Math.floor(t/60); return m+':'+(t%60<10?'0':'')+(t%60).toFixed(1); }
function rpPlace(el,t,v){ const p=rpPct(t); if(el._p!==p){ el._p=p; el.style.left=p+'%'; } el.setAttribute('aria-valuenow',(t-REPLAY.t0).toFixed(1)); if(v)el.setAttribute('aria-valuetext',v); }
// what the bar shows: the playhead, the cut, the time and the length of the clip
function replayUI(){
  if(!REPLAY.on)return;
  const U=RPU, f=rpPct(REPLAY.t), L=U.last;
  if(f!==L.f){ L.f=f; U.head.style.left=f+'%'; U.head.setAttribute('aria-valuenow',(REPLAY.t-REPLAY.t0).toFixed(1)); U.time.textContent=rpFmt(REPLAY.t-REPLAY.t0)+' of '+rpFmt(REPLAY.t1-REPLAY.t0)+' · clip '+(REPLAY.b-REPLAY.a).toFixed(1)+' s'; }
  if(REPLAY.a!==L.a||REPLAY.b!==L.b){ L.a=REPLAY.a; L.b=REPLAY.b; const pa=rpPct(REPLAY.a), pb=rpPct(REPLAY.b);
    U.ha.style.left=pa+'%'; U.hb.style.left=pb+'%'; U.sel.style.left=pa+'%'; U.sel.style.width=(pb-pa)+'%';
    U.ha.setAttribute('aria-valuenow',(REPLAY.a-REPLAY.t0).toFixed(1)); U.hb.setAttribute('aria-valuenow',(REPLAY.b-REPLAY.t0).toFixed(1)); L.f=-1;
    U.time.textContent=rpFmt(REPLAY.t-REPLAY.t0)+' of '+rpFmt(REPLAY.t1-REPLAY.t0)+' · clip '+(REPLAY.b-REPLAY.a).toFixed(1)+' s'; }
  const label=REPLAY.playing?'❚❚':'▶'; if(U.play.textContent!==label){ U.play.textContent=label; U.play.setAttribute('aria-label',REPLAY.playing?'Pause':'Play'); }
}
function replayCamLabel(){ const i=REPLAY.cam, name=i<0?REPLAY_CAM.name:CAMS[i].name; RPU.cam.textContent=name; RPU.cam.setAttribute('aria-label','Camera: '+name+'. Tap for the next one'); }
// the pictures sit above the bar: the view is shifted up by half its height
function replayFit(){
  if(!REPLAY.on)return; const h=Math.round(RPU.bar.getBoundingClientRect().height);
  camera.setViewOffset(innerWidth,innerHeight,0,Math.round(h/2),innerWidth,innerHeight); camera.updateProjectionMatrix();
}
function replayNote(msg){ RPU.note.textContent=msg||''; RPU.note.hidden=!msg; }
// opens the screen from the game: the three ways in (the button, G, the pad's right stick press) all come here
function replayScreen(){
  if(REPLAY.on||!started||paused||REPLAY.n<120||typeof CLIP!=='undefined'&&CLIP.busy||document.querySelector('dialog[open]'))return false;
  for(const k in keys)keys[k]=false; for(const k in R.grabHeld)R.grabHeld[k]=false; R.loading=false; R.popRequest=false;
  touch.steer=touch.flip=touch.roll=0; for(const k in touch.grab)touch.grab[k]=false; flickLetGo();
  replayTrimDefault(); if(!replayOpen(REPLAY.a))return false;
  el.fade.style.opacity='0';
  document.body.classList.add('replaying'); RPU.bar.hidden=false; RPU.cap.hidden=false; replayNote(typeof CLIP!=='undefined'&&CLIP.note?CLIP.note:'');
  RPU.last.f=RPU.last.a=RPU.last.b=-1; rpMarks(); replayCamLabel(); replayFit();
  for(const b of RPU.bar.querySelectorAll('[data-speed]'))b.setAttribute('aria-pressed',b.dataset.speed==='1'?'true':'false');
  replayPlay(true); replayUI(); RPU.play.focus({preventScroll:true});
  return true;
}
function replayExit(){
  if(!REPLAY.on)return;
  if(typeof clipCancel==='function')clipCancel();
  camera.clearViewOffset(); camera.updateProjectionMatrix();
  RPU.bar.hidden=true; RPU.cap.hidden=true; document.body.classList.remove('replaying'); RPU.drag=null;
  for(const k in keys)keys[k]=false;
  replayClose(); RPU.open.classList.remove('hot'); RPU.open.textContent='Replay'; canvas.focus();
}
function replayPlay(on){ if(on&&REPLAY.t>=REPLAY.t1-1/RP_HZ)replaySeek(REPLAY.a); REPLAY.playing=on; replayUI(); }
function replaySpeed(v){ REPLAY.speed=v; for(const b of RPU.bar.querySelectorAll('[data-speed]'))b.setAttribute('aria-pressed',+b.dataset.speed===v?'true':'false'); }
function replayNextCam(){ const s=RPU_CAMS(), i=s.indexOf(REPLAY.cam); replayCam(s[(i+1)%s.length]); replayCamLabel(); }
// callouts on the timeline, so you can see where the tricks were
function rpMarks(){
  const M=RPU.marks; let k=0;
  for(let j=0;j<RPV.n;j++){ const i=(RPV.h-RPV.n+j+RP_EV)%RP_EV; if(RPV.K[i]!==RPV_TRICK||RPV.T[i]<REPLAY.t0||RPV.T[i]>REPLAY.t1)continue;
    let m=RPU.ticks[k]; if(!m){ m=document.createElement('i'); M.appendChild(m); RPU.ticks.push(m); } m.hidden=false; m.style.left=rpPct(RPV.T[i])+'%'; m.title=RPV.N[i]; k++; }
  for(;k<RPU.ticks.length;k++)RPU.ticks[k].hidden=true;
}
// the hud's Replay button: there once there is something to see, and it says what it is for after a trick or a fall
function replayHud(hot){
  const b=RPU.open, ok=started&&REPLAY.n>=120&&!REPLAY.on; if(b.hidden===ok)b.hidden=!ok;
  if(hot&&ok){ b.textContent='Replay that'; b.classList.add('hot'); clearTimeout(RPU.hot); RPU.hot=setTimeout(()=>{ b.textContent='Replay'; b.classList.remove('hot'); },6000); }
}
setInterval(replayHud,1000);
RPU.open.addEventListener('click',()=>{ replayScreen(); });
const rpTimeAt=(e)=>{ const r=RPU.track.getBoundingClientRect(); return REPLAY.t0+Math.max(0,Math.min(1,(e.clientX-r.left)/Math.max(1,r.width)))*(REPLAY.t1-REPLAY.t0); };
function rpDrag(which,e){ RPU.drag=which; try{ e.target.setPointerCapture(e.pointerId); }catch(_){} replayPlay(false); }
function rpMove(e){
  const w=RPU.drag; if(!w)return; const t=rpTimeAt(e);
  if(w==='head')replaySeek(t); else { if(w==='a')replayTrim(t,REPLAY.b,'a'); else replayTrim(REPLAY.a,t,'b'); replaySeek(w==='a'?REPLAY.a:REPLAY.b); }
  replayUI();
}
for(const [el,w] of [[RPU.ha,'a'],[RPU.hb,'b'],[RPU.head,'head']]){
  el.addEventListener('pointerdown',e=>{ e.preventDefault(); e.stopPropagation(); rpDrag(w,e); });
  el.addEventListener('pointermove',rpMove); el.addEventListener('pointerup',e=>{ RPU.drag=null; });
  el.addEventListener('pointercancel',()=>{ RPU.drag=null; });
  el.addEventListener('keydown',e=>{ const big=e.shiftKey?1:0.1; let d=0; if(e.key==='ArrowLeft'||e.key==='ArrowDown')d=-big; else if(e.key==='ArrowRight'||e.key==='ArrowUp')d=big; else return;
    e.preventDefault(); e.stopPropagation(); replayPlay(false);
    if(w==='head')replaySeek(REPLAY.t+d); else { if(w==='a')replayTrim(REPLAY.a+d,REPLAY.b,'a'); else replayTrim(REPLAY.a,REPLAY.b+d,'b'); replaySeek(w==='a'?REPLAY.a:REPLAY.b); } replayUI(); });
}
RPU.line.addEventListener('pointerdown',e=>{ if(e.target!==RPU.line&&e.target!==RPU.track&&e.target!==RPU.sel)return; e.preventDefault(); try{ RPU.line.setPointerCapture(e.pointerId); }catch(_){} RPU.drag='head'; replayPlay(false); replaySeek(rpTimeAt(e)); replayUI(); });
RPU.line.addEventListener('pointermove',rpMove); RPU.line.addEventListener('pointerup',()=>{ RPU.drag=null; });
document.getElementById('rp-exit').addEventListener('click',replayExit);
RPU.play.addEventListener('click',()=>replayPlay(!REPLAY.playing));
document.getElementById('rp-back').addEventListener('click',()=>{ replayStep(-1); replayUI(); });
document.getElementById('rp-fwd').addEventListener('click',()=>{ replayStep(1); replayUI(); });
RPU.cam.addEventListener('click',replayNextCam);
for(const b of RPU.bar.querySelectorAll('[data-speed]'))b.addEventListener('click',()=>replaySpeed(+b.dataset.speed));
// the free camera: drag the picture to look round, the wheel or a pinch to come in and out
{ const pts=new Map(); let pinch=0;
  canvas.addEventListener('pointerdown',e=>{ if(!REPLAY.on||CLIP.busy||REPLAY.cam>=0)return; pts.set(e.pointerId,e); try{ canvas.setPointerCapture(e.pointerId); }catch(_){} pinch=0; });
  canvas.addEventListener('pointermove',e=>{ if(!REPLAY.on||CLIP.busy||!pts.has(e.pointerId))return; const p=pts.get(e.pointerId);
    if(pts.size===1){ REPLAY_CAM.yaw-=(e.clientX-p.clientX)*0.008; REPLAY_CAM.pitch=Math.max(-0.2,Math.min(1.4,REPLAY_CAM.pitch+(e.clientY-p.clientY)*0.006)); }
    pts.set(e.pointerId,e);
    if(pts.size===2){ const it=pts.values(), a=it.next().value, b=it.next().value, d=Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY); if(pinch>0)REPLAY_CAM.dist=Math.max(2,Math.min(14,REPLAY_CAM.dist*pinch/d)); pinch=d; }
    if(!REPLAY.playing)replaySeek(REPLAY.t); });
  const up=e=>{ pts.delete(e.pointerId); pinch=0; }; canvas.addEventListener('pointerup',up); canvas.addEventListener('pointercancel',up);
  canvas.addEventListener('wheel',e=>{ if(!REPLAY.on||CLIP.busy||REPLAY.cam>=0)return; e.preventDefault(); REPLAY_CAM.dist=Math.max(2,Math.min(14,REPLAY_CAM.dist*Math.exp(e.deltaY*0.001))); if(!REPLAY.playing)replaySeek(REPLAY.t); },{passive:false}); }
// keys: G opens it from the water; in it, Space plays and pauses, the arrows go a frame (Shift: ten), 1 2 3 are the speeds, C or V the next camera, G, B or Esc go back
addEventListener('keydown',e=>{
  if(e.ctrlKey||e.metaKey||e.altKey)return;
  if(!REPLAY.on){ if(e.code==='KeyG'&&!e.repeat&&replayScreen()){ e.preventDefault(); e.stopImmediatePropagation(); } return; }
  const onBtn=e.target&&e.target.closest&&e.target.closest('button'), thumb=e.target&&e.target.classList&&e.target.classList.contains('rp-thumb');
  let used=true;
  if(e.code==='Escape'||e.code==='KeyG'||e.code==='KeyB')replayExit();
  else if(CLIP.busy&&!(onBtn&&(e.code==='Space'||e.code==='Enter')))used=true;   // while a clip is drawn, only Esc and the Cancel button do anything
  else if(e.code==='Space'||e.code==='Enter'){ if(onBtn){ used=false; } else replayPlay(!REPLAY.playing); }
  else if(thumb)used=false;
  else if(e.code==='ArrowLeft'||e.code==='ArrowRight'){ const d=(e.code==='ArrowLeft'?-1:1)*(e.shiftKey?10:1); replayPlay(false); replayStep(d); replayUI(); }
  else if(e.code==='Digit1')replaySpeed(1); else if(e.code==='Digit2')replaySpeed(0.5); else if(e.code==='Digit3')replaySpeed(0.25);
  else if(e.code==='KeyC'||e.code==='KeyV')replayNextCam();
  else if(e.code==='Tab')used=false;
  else used=true;   // nothing else reaches the game while the screen is up
  if(used)e.preventDefault();
  if(e.code!=='Tab'&&!thumb)e.stopImmediatePropagation();   // a button still gets its click from Space; a handle its own arrow keys
},true);
addEventListener('keyup',e=>{ if(REPLAY.on&&e.code!=='Tab')e.stopImmediatePropagation(); },true);
addEventListener('resize',()=>{ if(REPLAY.on)replayFit(); });
// a gamepad: the right stick's press opens it and shuts it; A plays and pauses, B goes back, the bumpers step, X is the speed, Y the camera. Only looked at while one is plugged in.
let rpPads=0; addEventListener('gamepadconnected',()=>{ rpPads++; }); addEventListener('gamepaddisconnected',()=>{ rpPads=Math.max(0,rpPads-1); });
function replayPad(){
  if(!rpPads)return; const gps=navigator.getGamepads(); let gp=null; for(let i=0;i<gps.length;i++){ if(gps[i]&&gps[i].connected){ gp=gps[i]; break; } } if(!gp)return;
  const P=RPU.pad, now=i=>!!(gp.buttons[i]&&(gp.buttons[i].pressed||gp.buttons[i].value>0.5)), edge=i=>{ const v=now(i); const r=v&&!P[i]; P[i]=v?1:0; return r; };
  if(edge(11)){ if(REPLAY.on)replayExit(); else replayScreen(); }
  if(CLIP.busy)return;
  if(!REPLAY.on){ for(const i of [0,1,2,3,4,5])edge(i); return; }
  if(edge(0))replayPlay(!REPLAY.playing); if(edge(1))replayExit(); if(edge(4)){ replayPlay(false); replayStep(-1); replayUI(); } if(edge(5)){ replayPlay(false); replayStep(1); replayUI(); }
  if(edge(2))replaySpeed(REPLAY.speed===1?0.5:REPLAY.speed===0.5?0.25:1); if(edge(3))replayNextCam();
  const x=gp.axes[0]||0; if(Math.abs(x)>0.25&&!REPLAY.playing){ replaySeek(REPLAY.t+x*0.05); replayUI(); }
}
(function padLoop(){ requestAnimationFrame(padLoop); replayPad(); })();
