// Ragdoll: a bail hands the rider to a particle body.
'use strict';

// ---------- ragdoll: a bail hands the rider to a particle body that carries its speed and spin into the water ----------
// Position-based dynamics: particles at the joints, held by distance constraints. Bones are fixed lengths; knees, elbows,
// ankles and the spine are ranges. The board is a rigid set of particles with both boots strapped to it. The water holds
// up whatever is under the surface by its volume (the vest floats the chest) and drags on it. The board is a flat plate:
// it skims along its length but digs in on an edge or slaps down flat, so a board that stops dead throws the body over it.
const RAG_PARTS=[ // name, mass kg, radius m, volume m^3, drag area m^2. Hips and legs sink; the vest and lungs float the chest.
  ['nose',0.5,0.03,0.0014,0],['tail',0.5,0.03,0.0014,0],['toeF',0.5,0.03,0.0014,0],['heelF',0.5,0.03,0.0014,0],['toeB',0.5,0.03,0.0014,0],['heelB',0.5,0.03,0.0014,0],
  ['footF',3,0.06,0.0032,0.02],['footB',3,0.06,0.0032,0.02],['kneeF',5,0.07,0.0052,0.04],['kneeB',5,0.07,0.0052,0.04],
  ['hipF',9,0.1,0.009,0.08],['hipB',9,0.1,0.009,0.08],['pf',6,0.12,0.0058,0.08],
  ['shF',7,0.1,0.0105,0.08],['shB',7,0.1,0.0105,0.08],['cf',10,0.14,0.028,0.16],['head',6,0.11,0.0075,0.05],
  ['elF',2.5,0.05,0.0024,0.03],['elB',2.5,0.05,0.0024,0.03],['handF',1.5,0.045,0.0014,0.03],['handB',1.5,0.045,0.0014,0.03]];
const RAG_BOARD=6;                       // the first six particles are the board
const RAG_CD_SKIM=0.28, RAG_CD_SLAP=2.2;  // body drag skidding along the surface / slapping down into it
const RAG_BOARD_CD={len:0.02,edge:1.0,flat:1.2}, RAG_EDGE_DEPTH=0.1; // board drag: along it, across it (the edge), through it
const RAG_ITERS=8, RAG_SUB=2, RAG_TONE=0.04, RAG_KICK=1.6; // solver passes, substeps, how much the body holds its shape, edge-catch pitch rad/s
const RAG_RIGHT=6, RAG_COME_TO=[0.7,1.5]; // after the slam the rider comes round: lifts head and chest, lets the hips sink (m/s^2), from..to s
const RAG={on:false,N:RAG_PARTS.length,I:{},p:[],q:[],v:[],m:[],w:[],r:[],vol:[],A:[],wet:[],sk:[],right:[],cons:[],loc:{},
  ex:V3(),ey:V3(),ez:V3(),org:V3(),com:V3(),vcom:V3()};
const RAG_RIGHTW={head:1,shF:1,shB:1,cf:0.6,hipF:-1.15,hipB:-1.15,pf:-0.6};
RAG_PARTS.forEach(([n,m,r,vol,A],i)=>{ RAG.I[n]=i; RAG.p.push(V3()); RAG.q.push(V3()); RAG.v.push(V3()); RAG.m.push(m); RAG.w.push(1/m); RAG.r.push(r); RAG.vol.push(vol); RAG.A.push(A); RAG.wet.push(0); RAG.sk.push(0); RAG.loc[n]=V3(); RAG.right.push(RAG_RIGHTW[n]||0); });
const _rm=new THREE.Matrix4(), _rmi=new THREE.Matrix4(), _ra=V3(), _rb=V3(), _rc=V3(), _rd=V3(), _rw=V3(), _rqa=new THREE.Quaternion(), _rqb=new THREE.Quaternion(), _one=V3(1,1,1);
// board frame from its particles: x across (local +x), y up out of the deck, z to the nose
function ragBoardFrame(){
  const g=RAG, P_=g.p, I=g.I;
  g.ez.subVectors(P_[I.nose],P_[I.tail]).normalize();
  g.ex.addVectors(P_[I.toeF],P_[I.toeB]).sub(P_[I.heelF]).sub(P_[I.heelB]).multiplyScalar(FACING);
  g.ex.addScaledVector(g.ez,-g.ex.dot(g.ez)).normalize(); g.ey.crossVectors(g.ez,g.ex);
  g.org.set(0,0,0); for(let i=0;i<RAG_BOARD;i++)g.org.add(P_[i]); g.org.multiplyScalar(1/RAG_BOARD).addScaledVector(g.ey,-0.02);
}
function ragStart(fall,vel,reason){
  const g=RAG, I=g.I, L=g.loc, fromAir=R.state==='air';
  if(J.sh.lengthSq()<1e-6){ placeBoard(poseParams); solvePose(poseParams); } // never posed (a headless run): pose it once
  // where every particle sits in the rider's frame right now
  L.nose.set(0,0.02,0.68); L.tail.set(0,0.02,-0.68);
  for(const [k,sd,z] of [['toeF',1,0.26],['heelF',-1,0.26],['toeB',1,-0.26],['heelB',-1,-0.26]]) L[k].set(FACING*sd*0.2,0.02,z);
  board.updateMatrix(); for(const k of ['nose','tail','toeF','heelF','toeB','heelB'])L[k].applyMatrix4(board.matrix); // as tweaked, with the feet
  for(const k of ['footF','footB','kneeF','kneeB','hipF','hipB','shF','shB','head','elF','elB','handF','handB']) L[k].copy(J[k]);
  _ra.subVectors(J.hipF,J.hipB).normalize(); _rb.crossVectors(_ra,poseParams.axis).normalize(); L.pf.copy(J.hips).addScaledVector(_rb,0.12);
  L.cf.copy(J.sh).addScaledVector(J.C,0.13);
  _rm.compose(riderOrigin(R.renderQuat,_rc),R.renderQuat,_one); const boardY=_rc.y;
  // its velocity: the rider's, plus the turn they had in the air (spin about the vertical, flip and roll about the body)
  _rw.set(0,0,0);
  if(fromAir){
    _rqa.setFromAxisAngle(UP,R.spin*DEG).multiply(R.baseQuat); _rw.addScaledVector(UP,R.spinVel*DEG);
    _rw.addScaledVector(_rc.set(1,0,0).applyQuaternion(_rqa),R.flipVel*DEG);
    _rqa.multiply(_rqb.setFromAxisAngle(_rc.set(1,0,0),R.flip*DEG)); _rw.addScaledVector(_rc.set(0,0,1).applyQuaternion(_rqa),R.rollVel*DEG);
  }
  const hips=_rd.copy(J.hips).applyMatrix4(_rm);
  for(let i=0;i<g.N;i++){
    const p=g.p[i].copy(L[RAG_PARTS[i][0]]).applyMatrix4(_rm);
    g.v[i].copy(vel).add(_ra.subVectors(p,hips).cross(_rw).negate()); // v + w x r
    // a caught edge stops the board, so the body pitches over it toward the edge that dug in
    if(fall&&fall.lengthSq()>0.01) g.v[i].addScaledVector(fall,RAG_KICK*Math.max(0,p.y-boardY));
    g.wet[i]=1; g.sk[i]=0;
  }
  // a handle ripped out of the hands yanks them toward the boat
  if(reason==='Lost the handle'){ _ra.copy(pylonPos()).sub(g.p[I.handF]).normalize();
    for(const [k,s] of [['handF',4],['handB',4],['elF',2.5],['elB',2.5],['shF',1.2],['shB',1.2],['cf',0.8]]) g.v[I[k]].addScaledVector(_ra,s); }
  // constraints: [i, j, shortest, longest, rest, tone]
  const C=g.cons; C.length=0;
  const d=(a,b)=>g.p[I[a]].distanceTo(g.p[I[b]]);
  const fix=(a,b,len)=>{ const r=len==null?d(a,b):len; C.push([I[a],I[b],r,r,r,0]); };
  const range=(a,b,lo,hi,tone)=>{ const r=d(a,b); C.push([I[a],I[b],r*lo,r*hi,r,tone||0]); };
  const apart=(a,b,lo)=>C.push([I[a],I[b],lo,1e9,lo,0]);
  const brd=['nose','tail','toeF','heelF','toeB','heelB','footF','footB'];
  for(let i=0;i<brd.length;i++)for(let j=i+1;j<brd.length;j++)fix(brd[i],brd[j]);       // board and boots: one rigid piece
  fix('hipF','hipB'); fix('hipF','pf'); fix('hipB','pf');                                  // pelvis
  for(const [a,b] of [['shF','shB'],['shF','cf'],['shB','cf'],['shF','head'],['shB','head'],['cf','head']])fix(a,b); // chest and head
  range('hipF','shF',0.82,1.05,RAG_TONE); range('hipB','shB',0.82,1.05,RAG_TONE);         // spine: bends and twists, within limits
  range('hipF','shB',0.85,1.08,RAG_TONE); range('hipB','shF',0.85,1.08,RAG_TONE);
  range('pf','cf',0.6,1.08,RAG_TONE); range('pf','shF',0.8,1.1); range('pf','shB',0.8,1.1); range('hipF','cf',0.7,1.08); range('hipB','cf',0.7,1.08);
  const arm1=RIG.ready?RIG.arm1:0.29, arm2=RIG.ready?RIG.arm2:0.28;
  for(const s of ['F','B']){
    fix('hip'+s,'knee'+s,LEG); fix('knee'+s,'foot'+s,LEG);
    C.push([I['hip'+s],I['foot'+s],0.32,2*LEG*0.995,0,0]);                                  // knee: from folded to straight
    apart('knee'+s,'pf',0.22); C.push([I['knee'+s],I['sh'+s],0,0.5+LEG+0.06,0,0]);         // thigh: not into the belly, not far behind
    // ankle: the boot lets the shin tip about 40 degrees toward the toes or the heels, and holds the board's roll
    const foot=L['foot'+s], knee=L['knee'+s], shin=Math.sqrt(Math.max(0.01,LEG*LEG-(knee.z-foot.z)**2));
    for(const e of ['toe','heel']){ const edge=L[e+s], ds=[d('knee'+s,e+s)];
      for(const a of [-40,40]){ _ra.set(foot.x+FACING*shin*Math.sin(a*DEG),foot.y+shin*Math.cos(a*DEG),knee.z); ds.push(_ra.distanceTo(edge)); }
      C.push([I['knee'+s],I[e+s],Math.min(...ds),Math.max(...ds),0,0]); }
    fix('sh'+s,'el'+s,arm1); fix('el'+s,'hand'+s,arm2);
    C.push([I['sh'+s],I['hand'+s],0.12,arm1+arm2,0,0]);                                     // elbow: folded to straight
    apart('hand'+s,'cf',0.12); apart('hand'+s,'pf',0.12); apart('el'+s,'cf',0.1);
  }
  apart('kneeF','kneeB',0.14);
  ragBoardFrame();                                                                        // the knee rule needs this board's toe side
  for(let k=0;k<12;k++)ragSolve();                                                        // settle the pose onto the constraints
  ragBoardFrame(); ragCom(); g.on=true;
}
function ragSolve(){
  const g=RAG, P_=g.p, W=g.w;
  for(const c of g.cons){
    const a=P_[c[0]], b=P_[c[1]]; _rd.subVectors(b,a); const L=_rd.length(); if(L<1e-9)continue;
    let t; if(L<c[2])t=c[2]; else if(L>c[3])t=c[3]; else if(c[5]>0)t=L+(c[4]-L)*c[5]; else continue;
    const wa=W[c[0]], wb=W[c[1]], k=(L-t)/(L*(wa+wb));
    a.addScaledVector(_rd,wa*k); b.addScaledVector(_rd,-wb*k);
  }
  // knees bend toward the toes, never backward
  const I=g.I; _rc.copy(g.ex).multiplyScalar(FACING);
  for(const s of ['F','B']){
    const h=P_[I['hip'+s]], k=P_[I['knee'+s]], f=P_[I['foot'+s]];
    _ra.subVectors(f,h); const l2=_ra.lengthSq(); if(l2<1e-6)continue;
    _rb.subVectors(k,h); _rb.addScaledVector(_ra,-_rb.dot(_ra)/l2);
    const o=_rb.dot(_rc); if(o<0.03)k.addScaledVector(_rc,0.03-o);
  }
}
function ragSplash(p,v,k){
  const n=Math.round(3+k*14);
  for(let i=0;i<n;i++){ const a=Math.random()*Math.PI*2, r=Math.random();
    spray.emit(p.x+Math.cos(a)*r*0.25,p.y+0.03,p.z+Math.sin(a)*r*0.25, v.x*0.35+Math.cos(a)*r*3*k,0.6+(1+Math.random()*3.5)*k,v.z*0.35+Math.sin(a)*r*3*k, 0.35+Math.random()*0.5,0.05+Math.random()*0.2*k); }
}
function ragStep(dt){
  const g=RAG, n=g.N, h=dt/RAG_SUB, RHO=1000, come=smoothstep(RAG_COME_TO[0],RAG_COME_TO[1],R.bailT);
  for(let sub=0;sub<RAG_SUB;sub++){
    ragBoardFrame();
    for(let i=0;i<n;i++){
      const p=g.p[i], v=g.v[i], r=g.r[i], m=g.m[i];
      const f=clamp((waterAt(p.x,p.z,boatZ,simTime)-(p.y-r))/(2*r),0,1);
      v.y-=G*h;
      if(f>0){
        v.y+=RHO*g.vol[i]*f*G/m*h;                                    // floats by the water it displaces
        if(come>0){ const a=g.right[i]; if(a)v.y+=a*come*RAG_RIGHT*h; } // sitting up in the water to wait for the boat
        if(i<RAG_BOARD){
          // the board plate: little drag along it, the edge digging in across it, a slap through it (all implicit, so stable)
          const k=0.5*RHO*f/m*h, A=0.59/RAG_BOARD;
          const vl=v.dot(g.ez), vw=v.dot(g.ex), vn=v.dot(g.ey);
          const l2=vl/(1+k*RAG_BOARD_CD.len*A*Math.abs(vl)), w2=vw/(1+k*RAG_BOARD_CD.edge*(1.4*RAG_EDGE_DEPTH/RAG_BOARD)*Math.abs(vw)), n2=vn/(1+k*RAG_BOARD_CD.flat*A*Math.abs(vn));
          v.copy(g.ez).multiplyScalar(l2).addScaledVector(g.ex,w2).addScaledVector(g.ey,n2);
        } else {
          // the body: skids along the surface, and takes a hard slap going down into it
          const k=0.5*RHO*g.A[i]*f/m*h, sh=Math.hypot(v.x,v.z), fh=1/(1+k*RAG_CD_SKIM*sh);
          v.x*=fh; v.z*=fh; if(v.y<0)v.y/=1+k*RAG_CD_SLAP*Math.abs(v.y); else v.y/=1+k*RAG_CD_SKIM*v.y;
        }
        v.multiplyScalar(1/(1+1.5*f*h));                                 // and settles once it's floating
        // spray: a burst where a part hits the water, a stream while it skids across it
        const sp=v.length();
        if(g.wet[i]===0 && sp>2.5) ragSplash(p,v,clamp(sp/9,0.2,1)*Math.min(1,m/5+0.3));
        if(sp>3){ g.sk[i]+=h*sp*Math.sqrt(m)*1.2; while(g.sk[i]>1){ g.sk[i]-=1; spray.emit(p.x,p.y+0.04,p.z,v.x*0.5+(Math.random()-0.5)*2,0.8+Math.random()*2.2,v.z*0.5+(Math.random()-0.5)*2,0.3+Math.random()*0.4,0.05+Math.random()*0.12); } }
      }
      g.wet[i]=f;
      g.q[i].copy(p); p.addScaledVector(v,h);
    }
    for(let it=0;it<RAG_ITERS;it++)ragSolve();
    for(let i=0;i<n;i++)g.v[i].subVectors(g.p[i],g.q[i]).multiplyScalar(1/h);
  }
  ragCom();
}
function ragCom(){
  const g=RAG; let M=0; g.com.set(0,0,0); g.vcom.set(0,0,0);
  for(let i=RAG_BOARD;i<g.N;i++){ g.com.addScaledVector(g.p[i],g.m[i]); g.vcom.addScaledVector(g.v[i],g.m[i]); M+=g.m[i]; }
  g.com.multiplyScalar(1/M); g.vcom.multiplyScalar(1/M);
}
// the ragdoll's particles back into the rider's frame, as the joints the rig and the primitive rider are posed from
function ragToPose(){
  const g=RAG, I=g.I, at=(k,out)=>out.copy(g.p[I[k]]).applyMatrix4(_rmi);
  rider.updateMatrixWorld(true); _rmi.copy(rider.matrixWorld).invert();
  for(const k of ['hipF','hipB','kneeF','kneeB','shF','shB','elF','elB','handF','handB','head'])at(k,J[k]);
  J.hips.addVectors(J.hipF,J.hipB).multiplyScalar(0.5); J.sh.addVectors(J.shF,J.shB).multiplyScalar(0.5);
  // pelvis: up from its left-right line and the belly; chest the same from the shoulders and the front of the vest
  at('pf',_ra); _rb.subVectors(J.hipF,J.hipB).normalize(); _ra.sub(J.hips).addScaledVector(_rb,-_ra.dot(_rb)).normalize(); poseParams.axis.crossVectors(_ra,_rb).normalize();
  at('cf',_ra); J.axis.subVectors(J.shF,J.shB).normalize(); J.C.subVectors(_ra,J.sh);
  J.C.addScaledVector(J.axis,-J.C.dot(J.axis)).normalize(); J.torsoDir.crossVectors(J.C,J.axis).normalize();
  J.headUp.subVectors(J.head,J.sh).normalize(); J.look.copy(J.C).addScaledVector(J.headUp,-J.C.dot(J.headUp)-0.3).normalize(); J.headLeft.crossVectors(J.headUp,J.look).normalize();
  // elbows and knees point the way the ragdoll bent them
  for(const [el,sh,hd,pole] of [[J.elF,J.shF,J.handF,J.poleF],[J.elB,J.shB,J.handB,J.poleB],[J.kneeF,J.hipF,J.footF,J.kneePoleF],[J.kneeB,J.hipB,J.footB,J.kneePoleB]]){
    _ra.addVectors(sh,hd).multiplyScalar(0.5); _rb.subVectors(el,_ra); if(_rb.lengthSq()>1e-6)pole.copy(_rb).normalize(); }
  J.holdF=J.holdB=0; J.handle.copy(poseParams.handle); J.handleAxis.copy(poseParams.handleAxis);
  placeParts();
}
