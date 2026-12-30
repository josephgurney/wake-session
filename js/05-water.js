// Planar reflection, the water shader and meshes, and the quality tiers.
'use strict';

// ---------- planar reflection: boat, rider, shore and sky mirrored into the water ----------
const reflRT=new THREE.WebGLRenderTarget(2,2,{minFilter:THREE.LinearMipmapLinearFilter,magFilter:THREE.LinearFilter,format:THREE.RGBAFormat,generateMipmaps:true});
const reflCam=new THREE.PerspectiveCamera(); const reflTexMat=new THREE.Matrix4(); let reflOn=true, reflScale=0.5;
const _rPlane=new THREE.Plane(), _rClip=new THREE.Vector4(), _rQ=new THREE.Vector4(), _rRot=new THREE.Matrix4(), _rLook=V3(), _rTarget=V3(), _rPt=V3(0,-0.15,0);
function renderReflection(){
  if(!reflOn)return;
  camera.updateMatrixWorld();
  const cp=camera.position; if(cp.y<0.05)return;
  reflCam.position.set(cp.x,-cp.y,cp.z);
  _rRot.extractRotation(camera.matrixWorld);
  _rLook.set(0,0,-1).applyMatrix4(_rRot).add(cp);
  _rTarget.set(_rLook.x,-_rLook.y,_rLook.z);
  reflCam.up.set(0,1,0).applyMatrix4(_rRot); reflCam.up.y*=-1;
  reflCam.lookAt(_rTarget);
  reflCam.near=camera.near; reflCam.far=camera.far; reflCam.updateMatrixWorld();
  reflCam.projectionMatrix.copy(camera.projectionMatrix);
  reflTexMat.set(0.5,0,0,0.5, 0,0.5,0,0.5, 0,0,0.5,0.5, 0,0,0,1).multiply(reflCam.projectionMatrix).multiply(reflCam.matrixWorldInverse);
  // oblique near plane: clip everything below the surface out of the reflection
  _rPlane.setFromNormalAndCoplanarPoint(UP,_rPt).applyMatrix4(reflCam.matrixWorldInverse);
  _rClip.set(_rPlane.normal.x,_rPlane.normal.y,_rPlane.normal.z,_rPlane.constant);
  const pm=reflCam.projectionMatrix.elements;
  _rQ.x=(Math.sign(_rClip.x)+pm[8])/pm[0]; _rQ.y=(Math.sign(_rClip.y)+pm[9])/pm[5]; _rQ.z=-1; _rQ.w=(1+pm[10])/pm[14];
  _rClip.multiplyScalar(2/_rClip.dot(_rQ));
  pm[2]=_rClip.x; pm[6]=_rClip.y; pm[10]=_rClip.z+1; pm[14]=_rClip.w;
  waterNear.visible=false; waterFar.visible=false; foam.visible=false; treesFar(true);
  renderer.setRenderTarget(reflRT); renderer.render(scene,reflCam);
  waterNear.visible=true; waterFar.visible=true; foam.visible=true; treesFar(false);
}

// ---------- the foam's pattern ----------
// One tiling texture, drawn once on the GPU at boot and read by the water shader in place of noise worked out per pixel:
// cheaper, and its mips keep it from shimmering. R: a marbled threshold (foam lingers along the veins, its low values),
// G: bubbles, B: smooth noise (the breeze), A: distance from the borders of a raft of cells, so low values draw lace.
// The recipe is adapted from open-water's foam generator (MIT, (c) 2026 Leonxlnx: see THIRD-PARTY.md).
const FOAM_TEX_GLSL=`varying vec2 vUv;
  float hash1(vec2 p){ p=fract(p*vec2(0.1031,0.1030)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x); }
  vec2 hash2(vec2 p){ return vec2(hash1(p+3.7),hash1(p*1.37+61.3)); }
  // gradient noise that repeats every P cells, about -1 to 1
  float gn(vec2 x, vec2 P){ vec2 i=floor(x), f=fract(x), u=f*f*f*(f*(f*6.0-15.0)+10.0);
    float a=dot(hash2(mod(i,P))*2.0-1.0,f), b=dot(hash2(mod(i+vec2(1.0,0.0),P))*2.0-1.0,f-vec2(1.0,0.0));
    float c=dot(hash2(mod(i+vec2(0.0,1.0),P))*2.0-1.0,f-vec2(0.0,1.0)), d=dot(hash2(mod(i+1.0,P))*2.0-1.0,f-1.0);
    return mix(mix(a,b,u.x),mix(c,d,u.x),u.y)*1.6; }
  float fb(vec2 x, float P){ float s=0.0, a=0.5; for(int i=0;i<4;i++){ s+=a*gn(x,vec2(P)); x*=2.0; P*=2.0; a*=0.5; } return s/0.9375; }
  float ridged(vec2 x, float P){ float s=0.0, a=0.5, n=0.0; for(int i=0;i<5;i++){ s+=a*abs(gn(x,vec2(P))); n+=a; x*=2.0; P*=2.0; a*=0.55; } return s/n; }
  // distances to the nearest and second nearest cell centres
  vec2 cells(vec2 x, float P){ vec2 n=floor(x), f=fract(x), d=vec2(8.0);
    for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 g=vec2(float(i),float(j)), r=g+hash2(mod(n+g,P))-f; float q=dot(r,r);
      if(q<d.x) d=vec2(q,d.x); else if(q<d.y) d.y=q; }
    return sqrt(d); }
  void main(){
    vec2 w=vec2(fb(vUv*3.0,3.0),fb(vUv*3.0+7.0,3.0));
    float vein=ridged((vUv+w*0.08)*5.0,5.0), blob=fb((vUv+w*0.08)*4.0+1.0,4.0)*0.5+0.5;
    vec2 c1=cells((vUv+w*0.06)*7.0,7.0), c2=cells((vUv+w*0.05)*17.0+3.0,17.0), c3=cells(vUv*34.0,34.0);
    float net=min((c1.y-c1.x)*1.7,(c2.y-c2.x)*2.4+0.14);
    gl_FragColor=clamp(vec4(vein*0.81+blob*0.55-0.08, 0.35+0.65*smoothstep(0.0,0.45,c3.y-c3.x), fb(vUv*4.0+11.0,4.0)*0.8+0.5, net),0.0,1.0);
  }`;
function bakeFoamTex(size=512){
  const rt=new THREE.WebGLRenderTarget(size,size,{wrapS:THREE.RepeatWrapping,wrapT:THREE.RepeatWrapping,minFilter:THREE.LinearMipmapLinearFilter,magFilter:THREE.LinearFilter,generateMipmaps:true,depthBuffer:false,anisotropy:Math.min(2,renderer.capabilities.getMaxAnisotropy())});
  const mat=new THREE.ShaderMaterial({depthTest:false,depthWrite:false,toneMapped:false,blending:THREE.NoBlending,vertexShader:'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); }',fragmentShader:FOAM_TEX_GLSL});
  const q=new THREE.Mesh(new THREE.PlaneGeometry(2,2),mat), sc=new THREE.Scene(), prev=renderer.getRenderTarget(); q.frustumCulled=false; sc.add(q);
  renderer.setRenderTarget(rt); renderer.render(sc,new THREE.OrthographicCamera(-1,1,1,-1,0,1)); renderer.setRenderTarget(prev);
  mat.dispose(); q.geometry.dispose(); return rt;
}
const foamRT=bakeFoamTex();

// ---------- water ----------
const waterUniforms={uTime:{value:0},uBoat:{value:V3()},uWakePh:{value:0},uNear:{value:1},uDetail:{value:1},uSun:{value:SUN},uFog:{value:FOG_COLOR},uFogNear:{value:FOG_NEAR},uFogFar:{value:FOG_FAR},uRefl:{value:null},uFoamTex:{value:null},uTexMat:{value:reflTexMat},uReflOn:{value:1},uGlit:{value:0.12},uNearRect:{value:new THREE.Vector4()}};
function waterMaterial(near){
  const u=THREE.UniformsUtils.merge([THREE.UniformsLib.lights,waterUniforms]);
  u.uNear.value=near; u.uRefl.value=reflRT.texture; u.uFoamTex.value=foamRT.texture; u.uTexMat.value=reflTexMat; u.uSun.value=SUN; u.uFog.value=FOG_COLOR;
  Object.assign(u,LOOK_U);   // the look's colours, shared rather than copied, so setLook reaches them
  return new THREE.ShaderMaterial({uniforms:u,lights:true,
    vertexShader:`#include <common>
      #include <shadowmap_pars_vertex>
      uniform float uTime; uniform vec3 uBoat; uniform float uWakePh; uniform float uNear; uniform mat4 uTexMat;
      varying vec3 vWorld; varying vec3 vN; varying vec4 vRefl; ${WAKE_GLSL}
      void main(){
        vec4 wp=modelMatrix*vec4(position,1.0);
        float u=wp.x-uBoat.x; float d=uBoat.z-wp.z;
        vec2 w=wake(u,d,uWakePh);
        float a0=ambient(wp.x,wp.z,uTime);
        // the wake's height fades out over the grid's last few metres, so it meets the flat far plane without a step;
        // its shape carries on there in the per-pixel normals
        float edge=(1.0-smoothstep(100.0,114.0,abs(position.z)))*(1.0-smoothstep(60.0,69.0,abs(position.x)));
        wp.y=uNear*(edge*w.x+a0);
        // the vertex normal is the chop's alone (as slopes); the wake's is worked out per pixel from the formula
        float e=0.25;
        vN=(uNear>0.5)?vec3((a0-ambient(wp.x+e,wp.z,uTime))/e,1.0,(a0-ambient(wp.x,wp.z+e,uTime))/e):vec3(0.0,1.0,0.0);
        vWorld=wp.xyz;
        vRefl=uTexMat*wp;
        vec4 worldPosition=wp;
        vec4 mvPosition=viewMatrix*wp;
        vec3 transformedNormal=normalize((viewMatrix*vec4(0.0,1.0,0.0,0.0)).xyz);
        #include <shadowmap_vertex>
        gl_Position=projectionMatrix*mvPosition;
      }`,
    fragmentShader:`#include <common>
      #include <packing>
      #include <lights_pars_begin>
      #include <shadowmap_pars_fragment>
      uniform float uDetail; uniform vec3 uFog; uniform float uFogNear; uniform float uFogFar; uniform sampler2D uRefl; uniform sampler2D uFoamTex; uniform float uReflOn; uniform float uGlit;
      uniform float uNear; uniform vec4 uNearRect; uniform vec3 uBoat; uniform float uWakePh;
      uniform vec3 uDeep; uniform vec3 uScatter; uniform vec3 uAerCol; uniform vec3 uWAmb; uniform vec3 uWSun;
      uniform vec3 uGlitCol; uniform float uGlitK; uniform float uGlitRough; uniform vec3 uFoamAmb; uniform vec3 uFoamSun; uniform float uFoamCut; uniform vec3 uFoamBack;
      varying vec3 vWorld; varying vec3 vN; varying vec4 vRefl;
      ${NOISE_GLSL} ${SKY_GLSL} ${WAKE_GLSL} ${FOAM_GLSL}
      // the wake's slope (dh/dx, dh/dz) at this pixel, from the same formula the physics uses, so the lip and ripples
      // shade crisply between vertices and the V carries on down the far plane. Differenced wider with distance, which
      // softens the lip far off rather than letting it sparkle. Along the course the shape mostly just moves out with
      // the crest line (0.155 m per m), so dh/dz is taken from dh/dx: two samples a pixel instead of three.
      vec2 wakeSlope(float u, float d, WakeK k, float dist){
        if(abs(u)-k.xc > 2.0*k.W+0.5) return vec2(0.0);
        float e=0.04+dist*0.002;
        float hu=k.ramp*(wakeP(u+e,d,uWakePh,k)-wakeP(u,d,uWakePh,k))/e;
        return vec2(hu, 0.155*sign(u)*hu);
      }
      float chop(vec2 p){
        float h=vnoise(p*1.6+vec2(uTime*0.30,uTime*0.10))*0.5;
        h+=vnoise(p*3.7-vec2(uTime*0.18,uTime*0.36))*0.26;
        if(uDetail>0.5){ h+=vnoise(p*8.3+vec2(uTime*0.55,-uTime*0.25))*0.13; h+=vnoise(p*17.0-vec2(uTime*0.8,uTime*0.45))*0.07; }
        return h;
      }
      void main(){
        // the far plane only fills in beyond the near mesh (uNearRect: its centre and half size, less a metre of overlap).
        // Inside it, it would lie flat across the wake's troughs, and its kilometre-wide triangles lose so much depth
        // precision right under the camera that it drew over the board
        if(uNear<0.5 && abs(vWorld.x-uNearRect.x)<uNearRect.z && abs(vWorld.z-uNearRect.y)<uNearRect.w)discard;
        vec2 xz=vWorld.xz;
        vec3 toCam=cameraPosition-vWorld; float dist=length(toCam); vec3 V=toCam/dist;
        // the wake's terms at this pixel, shared by its normal and its foam (behind the transom only)
        float wu=xz.x-uBoat.x, wd=uBoat.z-xz.y; WakeK wk; if(wd>0.0) wk=wakeK(wd);
        // breeze: patches of ruffled water ("cat's paws") drifting over a calmer lake (after tidewater's SeaDetail, MIT, see
        // THIRD-PARTY.md). Ruffled water has steeper ripples, and from low down it mirrors less of the bright horizon
        // (it's broad and soft, so a coarse mip will do: a plain lookup, no filtering along the view)
        vec2 gp=xz-uTime*vec2(1.6,0.7); float gl=clamp(log2(dist)-2.0,2.0,6.0);
        float gust=smoothstep(0.44,0.60,0.62*textureLod(uFoamTex,gp*vec2(0.0115,0.0062),gl).b+0.38*textureLod(uFoamTex,gp*vec2(0.034,0.019)+0.37,gl).b);
        // fine ripple normals from a small animated height field; strength fades with distance so the horizon stays calm
        float e=0.05+dist*0.003; float amp=0.085*mix(0.55,1.4,gust)/(1.0+dist*0.014);
        float c0=chop(xz), cx=chop(xz+vec2(e,0.0)), cz=chop(xz+vec2(0.0,e));
        vec2 ws=wd>0.0 ? wakeSlope(wu,wd,wk,dist) : vec2(0.0);
        // whitewater: how much foam covers this pixel, and how aerated the water under it is. Worked out in a
        // branch, the pixel's footprint outside it (derivatives are undefined inside one)
        vec2 fdx=dFdx(xz), fdy=dFdy(xz); fwDx=fdx; fwDy=fdy; fwGrad=vec2(0.0);
        vec3 fa=vec3(0.0);
        if(wd>0.0 && wd<170.0 && abs(wu)-wk.xc<1.0) fa=whitewater(xz,wu,wd,wk);
        float foam=fa.x, aer=fa.y, thick=fa.z;
        vec3 N=normalize(vec3(vN.x-ws.x+(c0-cx)/e*amp, 1.0, vN.z-ws.y+(c0-cz)/e*amp));
        float shadow=1.0;
        #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
          shadow=getShadow(directionalShadowMap[0],directionalLightShadows[0].shadowMapSize,directionalLightShadows[0].shadowIntensity,directionalLightShadows[0].shadowBias,directionalLightShadows[0].shadowRadius,vDirectionalShadowCoord[0]);
        #endif
        float ndv=max(dot(N,V),0.001);
        float fres=0.02+0.98*pow(max(1.0-ndv,0.0),5.0);
        vec3 R=reflect(-V,N); R.y=abs(R.y)+0.02;
        vec3 skyCol=skyColor(normalize(R))*0.9;
        if(uReflOn>0.5){
          vec4 rc=vRefl; rc.xy+=N.xz*rc.w*vec2(0.10,0.05)/(1.0+dist*0.01);
          vec2 ruv=clamp(rc.xy/rc.w,0.002,0.998);
          skyCol=texture2D(uRefl,ruv,clamp(dist*0.035,0.0,4.0)).rgb;
        }
        float sunN=max(dot(N,uSun),0.0);
        float lift=clamp(vWorld.y*0.9+0.3,0.0,1.0);
        float back=pow(max(dot(-V,uSun),0.0),2.0);
        float sss=clamp(lift*(0.35+0.65*back)*0.9,0.0,1.0);
        // the body of the water, lit by the sky (uWAmb) and by the sun on the faces turned to it (uWSun): the look's colours
        vec3 wl=uWAmb*0.55+uWSun*(0.45*sunN*shadow);
        vec3 water=mix(uDeep,uScatter,sss)*wl*(0.8+0.2*shadow);
        // aerated water: bubbles under and around the foam scatter light back up (uAerCol) and dull the reflection
        water=mix(water,uAerCol*wl*(0.85+0.15*shadow),aer*0.65);
        fres*=(1.0-0.35*aer)*mix(1.0,mix(1.12,0.5,gust),smoothstep(5.0,30.0,dist)*(1.0-aer));
        // light through the wake: near the lip the wave is thin, so with the sun beyond it the water glows its own colour
        if(wd>0.0){
          float s=abs(wu)-wk.xc, thin=wk.ramp*wk.A/0.354*(0.65*exp(-s*s/0.10)+0.35*exp(-s*s/0.9));
          float thru=pow(max(dot(-V,uSun),0.0),3.0);
          water+=uScatter*uWSun*(thin*thru*1.1*(0.25+0.75*shadow));
        }
        vec3 col=mix(water,skyCol,fres);
        // sun glitter: a GGX lobe, roughened with distance so it does not sparkle into aliasing
        vec3 Hh=normalize(V+uSun); float ndh=max(dot(N,Hh),0.0);
        // (uGlitRough: a low sun's path wants a broader lobe, so the glitter spreads into a band toward the sun)
        float rough=0.07+uGlitRough+0.30*smoothstep(8.0,500.0,dist); float a2=rough*rough; a2*=a2;
        float dd=max(ndh*ndh*(a2-1.0)+1.0,a2); float D=a2/(PI*dd*dd);
        float vh=max(dot(V,Hh),0.0); float F=0.02+0.98*pow(max(1.0-vh,0.0),5.0);
        float spec=min(D*F*uGlit*uGlitK,3.5);
        // glints: that lobe is an average. What carries it is a few square centimetres of ripple at a time that happen to
        // mirror the sun, so count them (after open-water, MIT, see THIRD-PARTY.md): lam is how many to expect in this
        // pixel. Near the lens that's far below one, a few sharp sparkles on dark water; far off there are many, and
        // the count settles to the smooth path. Each pixel draws again 12 times a second. Not on low
        if(uDetail>0.5 && spec>0.02){
          float lam=clamp(D*1.7e-5*abs(fdx.x*fdy.y-fdx.y*fdy.x)/1.5e-4,0.08,40.0);
          vec2 gc=floor(gl_FragCoord.xy); float ph=hash(gc+17.0), rn=hash(gc+31.0*mod(floor(uTime*12.0+ph),64.0));
          float n=0.0, pk=exp(-lam), cdf=pk;
          if(lam<6.0){ for(int i=0;i<12;i++){ if(rn<=cdf)break; n+=1.0; pk*=lam/n; cdf+=pk; } }
          else n=max(lam+sqrt(lam)*(rn-0.5)*3.4,0.0);
          spec=min(spec*mix(1.0,n/lam,0.6*smoothstep(4.0,14.0,dist)),5.0);
        }
        spec*=shadow;
        col+=uGlitCol*spec;
        // foam lit as a surface of its own: lumps from the foam's own slope (fwGrad), a diffuse white under sun and sky, thinner at its edges where the water shows through
        if(foam>0.001){
          vec2 gw=clamp(fwGrad*0.08,-0.5,0.5)*(0.4+0.6*thick);
          vec3 Nf=normalize(N+vec3(-gw.x,0.0,-gw.y));
          float sf=max(dot(Nf,uSun)-uFoamCut,0.0);   // uFoamCut: under a low sun only the slopes turned to it catch it
          vec3 foamCol=mix(vec3(0.66,0.76,0.79),vec3(0.90,0.94,0.96),thick)*(uFoamAmb*0.42+uFoamSun*(0.58*sf*shadow))+uFoamBack*back*shadow;
          col=mix(col,foamCol,foam*mix(0.5,1.0,smoothstep(0.0,0.45,thick)));   // a thin film lets the water through
        }
        float fogK=smoothstep(uFogNear,uFogFar,dist);
        if(fogK>0.0) col=mix(col,skyHaze(-V,uFog),fogK);   // the haze is the horizon the way you look (js/04-sky.js), worked out only where it shows
        gl_FragColor=vec4(col,1.0);
      }`});
}
// A grid w wide and l long, sp between vertices. With fine={half,sp}, the columns within ±half of the centre are fine.sp
// apart instead (the wake needs about 0.2 m to show a 30 degree lip and its ripples); it reaches exactly ±w/2.
function gridGeometry(w,l,sp,fine){
  const xs=[];
  if(fine){ const nf=Math.round(2*fine.half/fine.sp), no=Math.round((w/2-fine.half)/sp), so=(w/2-fine.half)/no;
    for(let i=no;i>0;i--)xs.push(-fine.half-i*so); for(let i=0;i<=nf;i++)xs.push(-fine.half+i*2*fine.half/nf); for(let i=1;i<=no;i++)xs.push(fine.half+i*so); }
  else { const n=Math.round(w/sp); for(let i=0;i<=n;i++)xs.push((i-n/2)*sp); }
  const nx=xs.length, nz=Math.round(l/sp)+1;
  const pos=new Float32Array(nx*nz*3); let k=0;
  for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){pos[k++]=xs[i];pos[k++]=0;pos[k++]=(j-(nz-1)/2)*sp;}
  const idx=new Uint32Array((nx-1)*(nz-1)*6); k=0;
  for(let j=0;j<nz-1;j++)for(let i=0;i<nx-1;i++){const a=j*nx+i,b=a+1,c=a+nx,d=c+1;idx[k++]=a;idx[k++]=c;idx[k++]=b;idx[k++]=b;idx[k++]=c;idx[k++]=d;}
  const g=new THREE.BufferGeometry(); g.setAttribute('position',new THREE.BufferAttribute(pos,3)); g.setIndex(new THREE.BufferAttribute(idx,1));
  g.userData.half=[xs[nx-1],(nz-1)*sp/2]; return g;
}
let WATER_SP=0.7; const _wDir=V3();
const WATER_FINE=12; // the fine band runs ±12 m either side of the boat's track: the wake out to about 70 m behind it
const waterNear=new THREE.Mesh(gridGeometry(140,230,WATER_SP,{half:WATER_FINE,sp:0.2}),waterMaterial(1)); waterNear.frustumCulled=false; waterNear.receiveShadow=true; scene.add(waterNear);
const waterFar=new THREE.Mesh(gridGeometry(9000,9000,1500),waterMaterial(0)); waterFar.frustumCulled=false; waterFar.position.y=-0.02; scene.add(waterFar);
// quality: 2 high, 1 medium, 0 low. Auto mode steps down when frames run long, back up when there is headroom.
const QUALITY=[
  {name:'low',sp:1.4,fine:0.45,pr:1,detail:0,refl:0,bloom:false,shadow:1024,trees:0.3,treeFar:-1e9,treeHide:900,reflTrees:0,spray:0.25,sprayN:4096,props:false},
  {name:'medium',sp:1.0,fine:0.3,pr:1.25,detail:1,refl:0.35,bloom:true,shadow:1024,trees:0.55,treeFar:180,treeHide:1200,reflTrees:550,spray:0.6,sprayN:8192,props:true},
  {name:'high',sp:0.7,fine:0.2,pr:1.75,detail:2,refl:0.5,bloom:true,shadow:2048,trees:1,treeFar:350,treeHide:1550,reflTrees:1550,spray:1,sprayN:16384,props:true}];
const waterGeos={}; let quality=2, qualityAuto=true, frameEMA=1/60, qualityTimer=0;
function setQuality(q){
  q=clamp(q,0,QUALITY.length-1); quality=q; const Q=QUALITY[q];
  const gk=Q.sp+'/'+Q.fine; if(!waterGeos[gk])waterGeos[gk]=gridGeometry(140,230,Q.sp,{half:WATER_FINE,sp:Q.fine});
  waterNear.geometry=waterGeos[gk]; WATER_SP=Q.sp;
  reflOn=Q.refl>0; reflScale=Q.refl||0.25; post.bloomOn=Q.bloom;
  for(const m of [waterNear.material,waterFar.material]){ m.uniforms.uDetail.value=Q.detail; m.uniforms.uReflOn.value=reflOn?1:0; }
  if(sun.shadow.mapSize.x!==Q.shadow){ sun.shadow.mapSize.set(Q.shadow,Q.shadow); if(sun.shadow.map){sun.shadow.map.dispose(); sun.shadow.map=null;} }
  setTreeDensity(Q.trees);
  spray.rate=Q.spray; spray.setSize(Q.sprayN); props.visible=Q.props;
  bankCheap.value=q===0?1:0; if(typeof rtexQuality==='function')rtexQuality(q);
  renderer.setPixelRatio(Math.min(devicePixelRatio,Q.pr)); resize();
  const q1=document.getElementById('quality'); if(q1)q1.textContent=`quality: ${Q.name}${qualityAuto?' (auto)':''}`;
}
function autoQuality(dt){
  frameEMA=lerp(frameEMA,dt,0.05); qualityTimer+=dt;
  if(!qualityAuto)return;
  if(frameEMA>1/42 && quality>0 && qualityTimer>2.5){ setQuality(quality-1); qualityTimer=0; }
  else if(frameEMA<1/58 && quality<QUALITY.length-1 && qualityTimer>12){ setQuality(quality+1); qualityTimer=0; }
}
