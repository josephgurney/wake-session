// Sky shader and the environment map baked from it.
'use strict';

// ---------- sky ----------
const NOISE_GLSL=`
// sin-free hash: world coordinates run into the hundreds of thousands and GPU fast-math sin returns NaN there
float hash(vec2 p){ p=fract(p*vec2(0.1031,0.1030)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  float a=hash(i), b=hash(i+vec2(1.0,0.0)), c=hash(i+vec2(0.0,1.0)), d=hash(i+vec2(1.0,1.0));
  return mix(mix(a,b,f.x),mix(c,d,f.x),f.y); }
float fbm(vec2 p){ float s=0.0, a=0.5; for(int i=0;i<5;i++){ s+=a*vnoise(p); p=p*2.02+vec2(31.0,17.0); a*=0.5; } return s; }`;
const SKY_GLSL=`
uniform vec3 uSun; uniform float uTime;
vec3 skyBase(vec3 d){
  float h=clamp(d.y,0.0,1.0);
  vec3 zen=vec3(0.08,0.26,0.66); vec3 hor=vec3(0.34,0.44,0.58);
  float t=pow(h,0.45);
  vec3 col=mix(hor,zen,t);
  float sd=max(dot(d,uSun),0.0);
  col+=vec3(1.0,0.85,0.65)*pow(sd,6.0)*0.14*(1.0-0.55*t);
  col+=vec3(1.0,0.95,0.88)*pow(sd,120.0)*0.45;
  return col;
}
vec3 skyClouds(vec3 d, vec3 col){
  if(d.y<=0.02) return col;
  vec2 p=d.xz/(d.y+0.12)*1.4+vec2(uTime*0.006,uTime*0.002);
  float n=fbm(p);
  float cov=smoothstep(0.53,0.70,n);
  float dens=smoothstep(0.50,0.85,n);
  float sd=max(dot(d,uSun),0.0);
  vec3 lit=vec3(0.95,0.95,0.94); vec3 dark=vec3(0.56,0.60,0.68);
  vec3 cc=mix(lit,dark,dens*0.8)+vec3(0.6,0.5,0.35)*pow(sd,8.0)*0.25;
  float fade=smoothstep(0.06,0.32,d.y);
  return mix(col,cc,cov*fade*0.9);
}
vec3 skyColor(vec3 d){ return skyClouds(d, skyBase(d)); }`;
const skyUniforms={uSun:{value:SUN},uTime:{value:0}};
const skyMat=new THREE.ShaderMaterial({side:THREE.BackSide,depthWrite:false,fog:false,uniforms:skyUniforms,
  vertexShader:`varying vec3 vDir; void main(){ vDir=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader:`varying vec3 vDir; ${NOISE_GLSL} ${SKY_GLSL}
  void main(){ vec3 d=normalize(vDir); vec3 col;
    if(d.y<0.0){ col=skyBase(vec3(d.x,0.0,d.z)); }
    else { col=skyColor(d); float sd=max(dot(d,uSun),0.0); col+=vec3(1.0,0.98,0.93)*smoothstep(0.99930,0.99975,sd)*40.0; }
    gl_FragColor=vec4(col,1.0); }`});
const sky=new THREE.Mesh(new THREE.SphereGeometry(4500,48,24),skyMat); sky.renderOrder=-10; scene.add(sky);
// Image-based lighting from the same sky, so gelcoat, skin and the wet board pick up real reflections. Below the horizon
// it's the lake (dark, reflecting the haze at a grazing angle) rather than more sky, so nothing is lit from underneath as
// if it stood on a white floor; and there is no sun disc in it, since the sun light already draws its own highlight.
{ const envMat=new THREE.ShaderMaterial({side:THREE.BackSide,depthWrite:false,uniforms:skyUniforms,vertexShader:skyMat.vertexShader,
    fragmentShader:`varying vec3 vDir; ${NOISE_GLSL} ${SKY_GLSL}
    void main(){ vec3 d=normalize(vDir); vec3 col;
      if(d.y<0.0) col=mix(skyBase(vec3(d.x,0.0,d.z))*0.45,vec3(0.018,0.055,0.065),smoothstep(0.0,0.3,-d.y));
      else col=skyColor(d);
      gl_FragColor=vec4(col,1.0); }`});
  const pm=new THREE.PMREMGenerator(renderer); const s=new THREE.Scene(); s.add(new THREE.Mesh(new THREE.SphereGeometry(40,32,16),envMat));
  scene.environment=pm.fromScene(s,0.04,1,200).texture; pm.dispose(); envMat.dispose(); }
