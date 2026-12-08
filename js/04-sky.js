// Sky shader, the environment map baked from it, and the looks (golden hour, midday) that set the light.
'use strict';

// ---------- sky ----------
const NOISE_GLSL=`
// sin-free hash: world coordinates run into the hundreds of thousands and GPU fast-math sin returns NaN there
float hash(vec2 p){ p=fract(p*vec2(0.1031,0.1030)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  float a=hash(i), b=hash(i+vec2(1.0,0.0)), c=hash(i+vec2(0.0,1.0)), d=hash(i+vec2(1.0,1.0));
  return mix(mix(a,b,f.x),mix(c,d,f.x),f.y); }
float fbm(vec2 p){ float s=0.0, a=0.5; for(int i=0;i<5;i++){ s+=a*vnoise(p); p=p*2.02+vec2(31.0,17.0); a*=0.5; } return s; }`;
// The look: every colour of the light lives in LOOK_U, uniforms shared by reference by the sky, the environment bake,
// the water, the far hills and the spray, and setLook() (below) fills them from the LOOKS table. Midday's values are the
// constants these shaders used to have written into them, so midday draws what it always did.
const _lc=()=>({value:new THREE.Color()}), _lf=()=>({value:0});
const LOOK_U={
  uZen:_lc(), uHor:_lc(), uHorAway:_lc(), uMid:_lc(), uMidSun:_lc(), uMidT:_lf(), uEve:_lf(), uSkyPow:_lf(),             // the gradient
  uGlowCol:_lc(), uGlowP:_lf(), uGlowK:_lf(), uHaloCol:_lc(), uHaloK:_lf(), uDiscCol:_lc(), uDiscK:_lf(), // round the sun
  uCloudLit:_lc(), uCloudDark:_lc(), uCloudSun:_lc(), uCloudSunP:_lf(),                                 // clouds
  uEnvLake:_lc(), uHillHaze:_lf(), uHillLift:_lf(),                                                   // the lake in the bake; the hills' haze
  uDeep:_lc(), uScatter:_lc(), uAerCol:_lc(), uWAmb:_lc(), uWSun:_lc(),                                // water (js/05-water.js)
  uGlitCol:_lc(), uGlitK:_lf(), uGlitRough:_lf(), uFoamAmb:_lc(), uFoamCut:_lf(), uFoamSun:_lc(), uFoamBack:_lc(),   // its glitter and foam
  uSprayAmb:_lc(), uSpraySun:_lc(), uLaceCol:_lc()};                                                    // spray and lace (js/10-particles.js)
// uEve turns on the evening sky: a horizon that warms toward the sun and cools to pink away from it, a third colour part
// way up, and a haze that takes the horizon's colour the way you look (skyHaze), so the far water and hills melt into the
// sky. Branched, not multiplied in, so midday runs the old arithmetic.
const SKY_GLSL=`
uniform vec3 uSun; uniform float uTime;
uniform vec3 uZen; uniform vec3 uHor; uniform vec3 uHorAway; uniform vec3 uMid; uniform vec3 uMidSun; uniform float uMidT; uniform float uEve; uniform float uSkyPow;
uniform vec3 uGlowCol; uniform float uGlowP; uniform float uGlowK; uniform vec3 uHaloCol; uniform float uHaloK;
uniform vec3 uCloudLit; uniform vec3 uCloudDark; uniform vec3 uCloudSun; uniform float uCloudSunP;
vec3 skyBase(vec3 d){
  float h=clamp(d.y,0.0,1.0);
  float t=pow(h,uSkyPow);
  vec3 col;
  if(uEve>0.5){
    vec2 a=d.xz, s=uSun.xz;
    float c=dot(a,s)/max(length(a)*length(s),1e-4);
    float k=smoothstep(-0.8,0.95,c);
    vec3 hor=mix(uHorAway,uHor,k), mid=mix(uMid,uMidSun,k*k);
    col=mix(mix(hor,mid,smoothstep(0.0,uMidT,t)),uZen,smoothstep(0.5*uMidT,1.0,t));
  } else col=mix(uHor,uZen,t);
  float sd=max(dot(d,uSun),0.0);
  col+=uGlowCol*pow(sd,uGlowP)*uGlowK*(1.0-0.55*t);
  col+=uHaloCol*pow(sd,120.0)*uHaloK;
  return col;
}
// the colour distant things fade to: the fog colour by day; in the evening, the horizon the way you look
vec3 skyHaze(vec3 d, vec3 fog){
  if(uEve<0.5) return fog;
  vec2 a=d.xz/max(length(d.xz),1e-4);
  return skyBase(vec3(a.x,0.0,a.y));
}
vec3 skyClouds(vec3 d, vec3 col){
  if(d.y<=0.02) return col;
  vec2 p=d.xz/(d.y+0.12)*1.4+vec2(uTime*0.006,uTime*0.002);
  float n=fbm(p);
  float cov=smoothstep(0.53,0.70,n);
  float dens=smoothstep(0.50,0.85,n);
  float sd=max(dot(d,uSun),0.0);
  vec3 cc=mix(uCloudLit,uCloudDark,dens*0.8)+uCloudSun*pow(sd,uCloudSunP)*0.25;
  float fade=smoothstep(0.06,0.32,d.y);
  return mix(col,cc,cov*fade*0.9);
}
vec3 skyColor(vec3 d){ return skyClouds(d, skyBase(d)); }`;
const skyUniforms=Object.assign({uSun:{value:SUN},uTime:{value:0}},LOOK_U);
const skyMat=new THREE.ShaderMaterial({side:THREE.BackSide,depthWrite:false,fog:false,uniforms:skyUniforms,
  vertexShader:`varying vec3 vDir; void main(){ vDir=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader:`varying vec3 vDir; uniform vec3 uDiscCol; uniform float uDiscK; ${NOISE_GLSL} ${SKY_GLSL}
  void main(){ vec3 d=normalize(vDir); vec3 col;
    if(d.y<0.0){ col=skyBase(vec3(d.x,0.0,d.z)); }
    else { col=skyColor(d); float sd=max(dot(d,uSun),0.0); col+=uDiscCol*smoothstep(0.99930,0.99975,sd)*uDiscK; }
    gl_FragColor=vec4(col,1.0); }`});
const sky=new THREE.Mesh(new THREE.SphereGeometry(4500,48,24),skyMat); sky.renderOrder=-10; scene.add(sky);
// Image-based lighting from the same sky, so gelcoat, skin and the wet board pick up real reflections. Below the horizon
// it's the lake (dark, reflecting the haze at a grazing angle) rather than more sky, so nothing is lit from underneath as
// if it stood on a white floor; and there is no sun disc in it, since the sun light already draws its own highlight.
// Baked again by each setLook(); the generator is kept, so a re-bake compiles nothing.
const envGen=new THREE.PMREMGenerator(renderer), envScene=new THREE.Scene(); let envRT=null;
envScene.add(new THREE.Mesh(new THREE.SphereGeometry(40,32,16),new THREE.ShaderMaterial({side:THREE.BackSide,depthWrite:false,uniforms:skyUniforms,vertexShader:skyMat.vertexShader,
  fragmentShader:`varying vec3 vDir; uniform vec3 uEnvLake; ${NOISE_GLSL} ${SKY_GLSL}
  void main(){ vec3 d=normalize(vDir); vec3 col;
    if(d.y<0.0) col=mix(skyBase(vec3(d.x,0.0,d.z))*0.45,uEnvLake,smoothstep(0.0,0.3,-d.y));
    else col=skyColor(d);
    gl_FragColor=vec4(col,1.0); }`})));
function bakeEnv(){
  const t=skyUniforms.uTime.value; skyUniforms.uTime.value=0;   // the clouds where they start, so a bake is the same whenever it's made
  const rt=envGen.fromScene(envScene,0.04,1,200); skyUniforms.uTime.value=t;
  const old=envRT; envRT=rt; scene.environment=rt.texture; if(old)old.dispose();
}

// ---------- looks ----------
// A look is the whole light in one table: the sun (direction, colour, strength), the fill, the sky, the fog, what the
// water, foam and spray take from the light, and a shadow box to suit the sun's height. Colours are linear RGB, as in the
// shaders; intensities are multiplied by pi, as three's physical light units want. exposure and bloom are what the post
// pass should use with the look (js/03-post.js keeps its own for now).
const sunDir=(el,az)=>[Math.sin(az*DEG)*Math.cos(el*DEG),Math.sin(el*DEG),Math.cos(az*DEG)*Math.cos(el*DEG)]; // degrees up; round from +z (down the course) toward +x
const LOOKS={
  // the old fixed light, value for value
  midday:{name:'Midday', sun:[0.42,0.50,0.75], sunCol:[1.0,0.94,0.84], sunI:2.6,
    hemiSky:[0.50,0.64,0.84], hemiGround:[0.06,0.11,0.12], hemiI:0.15, envI:1,
    zen:[0.08,0.26,0.66], hor:[0.34,0.44,0.58], horAway:[0.34,0.44,0.58], mid:[0.34,0.44,0.58], midSun:[0.34,0.44,0.58], midT:0.3, eve:0, skyPow:0.45,
    glow:[1.0,0.85,0.65], glowP:6, glowK:0.14, halo:[1.0,0.95,0.88], haloK:0.45, disc:[1.0,0.98,0.93], discK:40,
    cloudLit:[0.95,0.95,0.94], cloudDark:[0.56,0.60,0.68], cloudSun:[0.6,0.5,0.35], cloudSunP:8,
    envLake:[0.018,0.055,0.065], hillHaze:1, hillLift:0, fog:[0.34,0.44,0.58],
    deep:[0.010,0.045,0.060], scatter:[0.035,0.19,0.21], aer:[0.09,0.30,0.30], waterAmb:[1,1,1], waterSun:[1,1,1],
    glit:[1.0,0.96,0.88], glitK:1, glitRough:0, foamAmb:[1,1,1], foamCut:0, foamSun:[1,1,1], foamBack:[0.05,0.07,0.07],
    sprayAmb:[0.55,0.63,0.72], spraySun:[1.0,0.94,0.84], lace:[0.86,0.91,0.95],
    shadow:{lr:26, tb:26, bias:-0.0004, normalBias:0.03}, exposure:1, bloom:0.28},
  // golden hour: the sun low ahead of the rider and off to one side, so a camera behind sees the spray and the crests lit
  // through and a sun path on the water toward the boat
  golden:{name:'Golden hour', sun:sunDir(12,28), sunCol:[1.0,0.48,0.18], sunI:2.6,
    hemiSky:[0.30,0.34,0.60], hemiGround:[0.10,0.06,0.04], hemiI:0.3, envI:1,
    // linear colours this saturated come out of the tone curve as a warm evening; paler ones go grey and filmy.
    // The pink is real: the band opposite a low sun
    zen:[0.02,0.07,0.26], hor:[0.75,0.30,0.09], horAway:[0.42,0.22,0.28], mid:[0.16,0.24,0.40], midSun:[0.52,0.31,0.24], midT:0.34, eve:1, skyPow:0.5,
    glow:[1.0,0.50,0.14], glowP:3, glowK:0.28, halo:[1.0,0.50,0.15], haloK:0.8, disc:[1.0,0.55,0.20], discK:20,
    cloudLit:[0.92,0.48,0.26], cloudDark:[0.16,0.13,0.22], cloudSun:[1.0,0.35,0.08], cloudSunP:5,
    envLake:[0.012,0.022,0.028], hillHaze:0.6, hillLift:0.25, fog:[0.55,0.30,0.18],
    // the wake: churned water darker and grey-green, warm on the faces turned to the sun; foam cream to peach where the sun
    // finds it and a cool lavender-grey where it does not, dimmer than midday; a broader, stronger glitter lobe for the sun path
    deep:[0.007,0.022,0.022], scatter:[0.028,0.088,0.066], aer:[0.070,0.135,0.100], waterAmb:[0.55,0.62,0.68], waterSun:[2.3,1.30,0.60],
    glit:[1.0,0.50,0.16], glitK:5.5, glitRough:0.07, foamAmb:[0.36,0.35,0.60], foamCut:0.12, foamSun:[2.9,1.32,0.46], foamBack:[0.05,0.02,0.006],
    sprayAmb:[0.30,0.26,0.40], spraySun:[1.0,0.45,0.14], lace:[0.62,0.50,0.50],
    shadow:{lr:26, tb:12, bias:-0.0004, normalBias:0.05}, exposure:1, bloom:0.28}};
const LOOK_KEY='tyc.look', LOOK_DEFAULT='golden';
const LOOK_MAP={uZen:'zen',uHor:'hor',uHorAway:'horAway',uMid:'mid',uMidSun:'midSun',uMidT:'midT',uEve:'eve',uSkyPow:'skyPow',uGlowCol:'glow',uGlowP:'glowP',uGlowK:'glowK',
  uHaloCol:'halo',uHaloK:'haloK',uDiscCol:'disc',uDiscK:'discK',uCloudLit:'cloudLit',uCloudDark:'cloudDark',uCloudSun:'cloudSun',uCloudSunP:'cloudSunP',
  uEnvLake:'envLake',uHillHaze:'hillHaze',uHillLift:'hillLift',uDeep:'deep',uScatter:'scatter',uAerCol:'aer',uWAmb:'waterAmb',uWSun:'waterSun',uGlitCol:'glit',uGlitK:'glitK',uGlitRough:'glitRough',uFoamAmb:'foamAmb',uFoamCut:'foamCut',uFoamSun:'foamSun',uFoamBack:'foamBack',uSprayAmb:'sprayAmb',uSpraySun:'spraySun',uLaceCol:'lace'};
let currentLook=null;
// Apply a look now: uniforms, lights, fog, the shadow box and a fresh environment map. Safe at any time, paused or not:
// every look runs the same shaders, so it compiles nothing, and it costs one environment bake. Remembered unless save
// is false. Returns false for a name it doesn't know.
function setLook(name,{save=true}={}){
  const L=Object.prototype.hasOwnProperty.call(LOOKS,name)?LOOKS[name]:null; if(!L) return false;
  SUN.set(L.sun[0],L.sun[1],L.sun[2]).normalize();
  sun.color.setRGB(...L.sunCol); sun.intensity=L.sunI*Math.PI;
  hemi.color.setRGB(...L.hemiSky); hemi.groundColor.setRGB(...L.hemiGround); hemi.intensity=L.hemiI*Math.PI;
  scene.environmentIntensity=L.envI;
  FOG_COLOR.setRGB(...L.fog); scene.fog.color.copy(FOG_COLOR);   // the Fog keeps a copy of its own
  for(const k in LOOK_MAP){ const v=L[LOOK_MAP[k]], u=LOOK_U[k]; if(u.value.isColor) u.value.setRGB(v[0],v[1],v[2]); else u.value=v; }
  const S=L.shadow, c=sun.shadow.camera; c.left=-S.lr; c.right=S.lr; c.top=S.tb; c.bottom=-S.tb; c.updateProjectionMatrix();
  sun.shadow.bias=S.bias; sun.shadow.normalBias=S.normalBias;
  bakeEnv(); renderer.shadowMap.needsUpdate=true;
  currentLook=name;
  if(save){ try{ localStorage.setItem(LOOK_KEY,name); }catch(_){} }
  return true;
}
// The shadow box follows the rider and the boat, so its texels would slide over the lake and the shadow's edges crawl:
// worst with a low sun, whose texels stretch metres long across the water. Moving the box's centre only by whole
// texels, across the sun's rays, keeps them still. (Along the rays it doesn't matter.)
const _shX=V3(), _shY=V3();
function shadowSnap(v){
  const c=sun.shadow.camera, tx=(c.right-c.left)/sun.shadow.mapSize.x, ty=(c.top-c.bottom)/sun.shadow.mapSize.y;
  _shX.crossVectors(UP,SUN).normalize(); _shY.crossVectors(SUN,_shX);   // the shadow camera's own x and y (it looks down -SUN, up +y)
  const a=v.dot(_shX), b=v.dot(_shY);
  return v.addScaledVector(_shX,Math.round(a/tx)*tx-a).addScaledVector(_shY,Math.round(b/ty)*ty-b);
}
// the look saved last time, or golden hour, in place before anything is drawn
{ let want=LOOK_DEFAULT; try{ const s=localStorage.getItem(LOOK_KEY); if(s && Object.prototype.hasOwnProperty.call(LOOKS,s)) want=s; }catch(_){}
  setLook(want,{save:false}); }
