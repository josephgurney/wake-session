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
  bones:[], root:null, head:null, crew:[], J:[], nodes:[], nB:0, nJ:0, nC:0, oQ:0, oS:0, oJ:0, oN:0, oB:0, oRoot:0, oHead:0, oC:0 };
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
  P.root=RIG.bones.Root; P.head=RIG.bones.head;
  for(const F of CREW)P.crew.push(F.bones.head);
  P.J.push(J.hips,J.head,J.headUp,J.look,J.sh,J.headLeft);
  P.nodes.push(rider,board,boardShow,handle);
  P.nB=P.bones.length; P.nJ=P.J.length; P.nC=P.crew.length;
  P.oQ=6+RPK.length+1; P.oS=P.oQ+8; P.oJ=P.oS+4; P.oN=P.oJ+3*P.nJ; P.oB=P.oN+7*P.nodes.length; P.oRoot=P.oB+4*P.nB; P.oHead=P.oRoot+3; P.oC=P.oHead+1;
  const FS=P.oC+4*P.nC;
  if(FS!==P.FS||!P.F){ P.FS=FS; P.F=new Float32Array(RP_CAP*FS); P.T=new Float64Array(RP_CAP); P.ST=new Float64Array(RP_CAP); P.BZ=new Float64Array(RP_CAP); P.SC=new Float64Array(RP_CAP); P.D=new Uint8Array(RP_CAP); }
  P.holder=RIG.holder; P.ncrew=CREW.length; replayClear();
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
}
