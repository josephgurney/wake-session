// Particles: GPU spray and the board's foam.
'use strict';

// ---------- particles ----------
// Spray lives on the GPU. Each particle keeps only where, when and how fast it left the water; the vertex shader works
// out where it is now (drag sideways, gravity down) and where the water is under it, so a drop that falls back in is
// gone. Only the slots written since the last frame go up to the GPU. Three kinds: droplets, streaked along their
// motion; sheets, the torn curtain off an edge; and mist, big, faint and slow, hanging behind the board and the boat.
// Spray is lit from the sun and glows when the sun is behind it, in HDR so the brightest of it catches the bloom.
const SPRAY_DROP=0, SPRAY_SHEET=1, SPRAY_MIST=2;
class Spray{
  constructor(n){
    this.n=n; this.size=n; this.i=0; this.clock=0; this.rate=1; this.d0=0; this.dn=0;
    const g=new THREE.InstancedBufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute([-1,-1,0, 1,-1,0, 1,1,0, -1,1,0],3)); g.setIndex([0,1,2,0,2,3]);
    const attr=(name,size)=>{ const a=new THREE.InstancedBufferAttribute(new Float32Array(n*size),size); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(name,a); return a; };
    this.aP0=attr('aP0',3); this.aV0=attr('aV0',3); this.aT=attr('aT',4); g.instanceCount=n; this.geo=g;
    const m=new THREE.ShaderMaterial({transparent:true,depthWrite:false,
      uniforms:{uClock:{value:0},uWaterT:{value:0},uBoat:{value:V3()},uWakePh:{value:0},uSun:{value:SUN},uViewH:{value:innerHeight},uFog:{value:FOG_COLOR},uFogNear:{value:FOG_NEAR},uFogFar:{value:FOG_FAR},uSprayAmb:LOOK_U.uSprayAmb,uSpraySun:LOOK_U.uSpraySun},
      vertexShader:`attribute vec3 aP0; attribute vec3 aV0; attribute vec4 aT; uniform vec3 uSprayAmb; uniform vec3 uSpraySun;
        uniform float uClock; uniform float uWaterT; uniform vec3 uBoat; uniform float uWakePh; uniform vec3 uSun; uniform float uViewH; uniform float uFogNear; uniform float uFogFar;
        varying vec2 vUv; varying float vA; varying float vKind; varying float vSeed; varying vec3 vLight; varying float vFog;
        ${WAKE_GLSL}
        void main(){
          float tau=uClock-aT.x, life=aT.y, size=aT.z, kind=aT.w;
          if(life<=0.0 || tau<0.0 || tau>life){ gl_Position=vec4(2.0,2.0,2.0,1.0); return; }
          float k=kind<0.5?0.9:(kind<1.5?1.6:2.5), g=kind<0.5?9.81:6.0, e=exp(-k*tau), age=tau/life;
          vec3 p=aP0+vec3(aV0.x,0.0,aV0.z)*(1.0-e)/k;
          vec3 vel=vec3(aV0.x*e,aV0.y-g*tau,aV0.z*e);
          if(kind<1.5) p.y=aP0.y+aV0.y*tau-0.5*g*tau*tau;
          else { p.y=aP0.y+aV0.y*(1.0-e)/k+0.18*tau; vel.y=aV0.y*e+0.18; }
          float h=wake(p.x-uBoat.x,uBoat.z-p.z,uWakePh).x+ambient(p.x,p.z,uWaterT);
          if(kind<1.5 && tau>0.05 && p.y<h-0.02){ gl_Position=vec4(2.0,2.0,2.0,1.0); return; }   // back in the lake
          float grow=kind<0.5?1.0:(kind<1.5?1.0+0.8*age:1.0+1.5*age);
          float w=0.5*size*grow;
          if(kind>1.5) p.y=max(p.y,h+0.45*w);   // mist sits on the water, not through it
          vec4 mv=viewMatrix*vec4(p,1.0);
          float pxPerM=projectionMatrix[1][1]*0.5*uViewH/max(0.1,-mv.z);
          float len=w, alpha=kind<0.5?0.85:(kind<1.5?0.42:0.085);
          vec2 dir=vec2(0.0,1.0);
          if(kind<0.5){ vec2 vv=(viewMatrix*vec4(vel,0.0)).xy; float sv=length(vv); if(sv>1e-3)dir=vv/sv; len=w+0.5*0.03*sv; }   // the streak: its motion over about a 30th of a second, as the lens sees it
          else { float a=fract(aP0.x*3.17+aP0.z*1.31)*6.2832; dir=vec2(cos(a),sin(a)); }   // no sin() of a world position: it goes NaN far down the course
          float px=w*pxPerM;
          if(px<0.75){ float s=0.75/max(px,1e-4); w*=s; len*=s; alpha/=s*s; }             // never thinner than 1.5 px; fainter instead
          // nothing fills the screen as it passes the lens (fill rate): mist up to 9% of the frame's height across,
          // a sheet 4%, a drop 0.6% wide and 5% long. Shrunk, not faded: a drop flying past the lens stays a drop
          float capW=kind<0.5?0.006:(kind<1.5?0.04:0.09);
          { float cap=capW*uViewH/max(px,1e-4); if(cap<1.0){ w*=cap; len*=cap; } }
          if(kind<0.5){ float capL=0.05*uViewH/max(len*pxPerM,1e-4); if(capL<1.0) len*=capL; }
          vec2 perp=vec2(dir.y,-dir.x);   // (perp, dir) right-handed, so the quad faces the camera
          mv.xy+=dir*position.y*len+perp*position.x*w;
          gl_Position=projectionMatrix*mv;
          float fade=kind<0.5?min(1.0,(life-tau)*4.0):(kind<1.5?smoothstep(0.0,0.06,tau)*pow(1.0-age,1.2):smoothstep(0.0,0.25,age)*pow(1.0-age,1.5));
          vA=alpha*fade; vUv=position.xy; vKind=kind; vSeed=fract(aP0.x*3.17+aP0.z*1.31);
          vec3 V=normalize(cameraPosition-p);
          // light through it from a sun behind: water scatters forward, so drops and sheets glow in a tight lobe round
          // the sun (on top of a broad one); mist in a broad one only. Blending can't add up past vLight, so this is
          // also the brightest the spray gets: warm, not white, under a low sun
          float c=max(dot(-V,uSun),0.0), c4=c*c*c*c, c16=c4*c4*c4*c4;
          float back=kind<1.5 ? 0.7*c4+2.1*c16 : 1.3*c4;
          vLight=uSprayAmb+uSpraySun*(0.42+back);   // the look's sky fill and sun
          if(kind>1.5) vLight*=0.9;
          vFog=smoothstep(uFogNear,uFogFar,-mv.z);
        }`,
      fragmentShader:`uniform vec3 uFog; varying vec2 vUv; varying float vA; varying float vKind; varying float vSeed; varying vec3 vLight; varying float vFog;
        ${NOISE_GLSL}
        void main(){
          float r=length(vUv); if(r>1.0)discard;
          float a;
          if(vKind<0.5){ float q=1.0-r*r; a=q*q; }
          else if(vKind<1.5){ float n=vnoise(vUv*2.6+vSeed*37.0)+0.5*vnoise(vUv*6.1-vSeed*11.0); a=smoothstep(1.0,0.25,r)*smoothstep(0.55,1.05,n+0.45*(1.0-r)); }
          else { a=pow(smoothstep(1.0,0.0,r),1.5)*(0.55+0.45*vnoise(vUv*1.7+vSeed*23.0)); }
          a*=vA; if(a<0.003)discard;
          gl_FragColor=vec4(mix(vLight,uFog,vFog),a);
        }`});
    this.mesh=new THREE.Mesh(g,m); this.mesh.frustumCulled=false; scene.add(this.mesh); this.mat=m;
  }
  // kind defaults to a droplet, except that the big lumps the old callers throw (a ragdoll slapping down) read as sheets
  emit(x,y,z,vx,vy,vz,life,size,kind){
    if(kind===undefined)kind=size>0.09?SPRAY_SHEET:SPRAY_DROP;
    const i=this.i; this.i=(i+1)%this.size; if(this.dn===0)this.d0=i; this.dn=Math.min(this.size,this.dn+1);
    const P=this.aP0.array, Vv=this.aV0.array, T=this.aT.array;
    P[i*3]=x; P[i*3+1]=y; P[i*3+2]=z; Vv[i*3]=vx; Vv[i*3+1]=vy; Vv[i*3+2]=vz;
    T[i*4]=this.clock; T[i*4+1]=life; T[i*4+2]=size; T[i*4+3]=kind;
    if(REPLAY.rec)replayEmit(x,y,z,vx,vy,vz,life,size,kind,this.clock);   // the replay keeps every launch (js/19-replay.js)
  }
  // emit about rate*dt particles (times the quality setting), carrying the fraction over in acc[key]
  // how much of the buffer to use (and draw): smaller on the lower settings
  setSize(k){ this.size=Math.min(this.n,k); this.geo.instanceCount=this.size; if(this.i>=this.size)this.i=0; this.dn=0; }
  emitRate(acc,key,rate,dt,fn){ acc[key]=(acc[key]||0)+rate*dt*this.rate; while(acc[key]>=1){ acc[key]-=1; fn(); } }
  update(dt){
    this.clock+=dt;
    const u=this.mat.uniforms; u.uClock.value=this.clock; u.uWaterT.value=simTime; u.uBoat.value.set(0,0,boatZ-STERN_OFF); u.uWakePh.value=wakePh(boatZ);
    if(this.dn>0){
      for(const a of [this.aP0,this.aV0,this.aT]){
        const s=a.itemSize; a.clearUpdateRanges();
        const N=this.size;
        if(this.dn>=N) a.addUpdateRange(0,N*s);
        else if(this.d0+this.dn<=N) a.addUpdateRange(this.d0*s,this.dn*s);
        else { a.addUpdateRange(this.d0*s,(N-this.d0)*s); a.addUpdateRange(0,(this.d0+this.dn-N)*s); }
        a.needsUpdate=true;
      }
      this.dn=0;
    }
  }
}
const spray=new Spray(16384);
// Foam the board leaves on the water: lacy streaks stretched along its line, lingering about ten seconds
function foamTex(){
  // a white sheet with holes punched through it: what's left between the holes is the lace. The holes are squashed
  // along the line, since the decal is stretched three times along it
  const S=256, c=document.createElement('canvas'); c.width=c.height=S; const x=c.getContext('2d'); const rnd=mulberry32(77);
  x.fillStyle='rgba(255,255,255,0.62)'; x.fillRect(0,0,S,S);
  x.globalCompositeOperation='destination-out';
  for(let i=0;i<340;i++){ const r=2.5+Math.pow(rnd(),1.6)*15; x.fillStyle=`rgba(0,0,0,${0.55+0.45*rnd()})`; x.beginPath(); x.ellipse(rnd()*S,rnd()*S,r,r*(0.35+0.25*rnd()),(rnd()-0.5)*0.6,0,7); x.fill(); }
  x.globalCompositeOperation='source-over';
  for(let i=0;i<160;i++){ x.fillStyle=`rgba(255,255,255,${0.35+0.5*rnd()})`; x.beginPath(); x.arc(rnd()*S,rnd()*S,0.6+rnd()*1.8,0,7); x.fill(); }
  x.globalCompositeOperation='destination-in';
  const g=x.createRadialGradient(S/2,S/2,S*0.12,S/2,S/2,S*0.5); g.addColorStop(0,'rgba(0,0,0,1)'); g.addColorStop(0.55,'rgba(0,0,0,0.7)'); g.addColorStop(1,'rgba(0,0,0,0)');
  x.fillStyle=g; x.fillRect(0,0,S,S);
  return new THREE.CanvasTexture(c);
}
const FOAM_N=1200, FOAM_LIFE=10;
const foam=new THREE.InstancedMesh(new THREE.PlaneGeometry(1,1),new THREE.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{uMap:{value:foamTex()},uLaceCol:LOOK_U.uLaceCol},
  vertexShader:`varying vec2 vUv; varying float vA; void main(){ vUv=uv; vA=instanceColor.r; gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.0); }`,
  fragmentShader:`uniform sampler2D uMap; uniform vec3 uLaceCol; varying vec2 vUv; varying float vA; void main(){ float a=texture2D(uMap,vUv).a*vA; if(a<0.004)discard; gl_FragColor=vec4(uLaceCol,a); }`}),FOAM_N);
foam.frustumCulled=false; scene.add(foam);
const foamData=[]; for(let i=0;i<FOAM_N;i++){foamData.push({x:0,z:0,t:-1,s:1,yaw:0});}
const _m4=new THREE.Matrix4(),_qFlat=new THREE.Quaternion().setFromAxisAngle(V3(1,0,0),-Math.PI/2),_qYaw=new THREE.Quaternion(),_qD=new THREE.Quaternion(),_col=new THREE.Color(),_sc=V3(),_pp=V3();
const _m0=new THREE.Matrix4().makeScale(0,0,0);
let foamI=0; function dropFoam(x,z,s,yaw){const f=foamData[foamI];foamI=(foamI+1)%FOAM_N;f.x=x;f.z=z;f.t=0;f.s=s*(0.85+0.3*Math.random());f.yaw=yaw+(Math.random()-0.5)*0.3; if(REPLAY.rec)replayFoam(f.x,f.z,f.s,f.yaw);}
{ const c=new THREE.Color(0,0,0); for(let i=0;i<FOAM_N;i++){ foam.setColorAt(i,c); foam.setMatrixAt(i,_m0); } }
function updateFoam(dt,t){
  for(let i=0;i<FOAM_N;i++){
    const f=foamData[i]; if(f.t<0)continue;
    f.t+=dt; if(f.t>FOAM_LIFE){ f.t=-1; foam.setMatrixAt(i,_m0); continue; }
    const k=f.t/FOAM_LIFE, sc=f.s*(0.7+1.3*Math.sqrt(k)), y=waterAt(f.x,f.z,boatZ,t)+0.03;
    _qYaw.setFromAxisAngle(UP,f.yaw); _qD.copy(_qYaw).multiply(_qFlat);
    _m4.compose(_pp.set(f.x,y,f.z),_qD,_sc.set(sc*0.7,sc*2.1,1)); foam.setMatrixAt(i,_m4);
    const a=Math.pow(1-k,1.3)*0.38; _col.setRGB(a,a,a); foam.setColorAt(i,_col);
  }
  foam.instanceMatrix.needsUpdate=true; if(foam.instanceColor)foam.instanceColor.needsUpdate=true;
}
