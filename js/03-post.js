// Post pipeline: HDR target, bloom, and the final pass: lens (fisheye, speed blur, drops), tone mapping, grade, vignette, grain.
'use strict';

// ---------- the lens: fisheye, speed blur and drops on the glass, all worked into the final pass ----------
// The camera says each frame what lens it has on (lensFrame, from updateCamera); renderPost only puts it on a picture
// taken from exactly where that camera was left. Any other view (the probe's overhead shots, a peek) comes out clean.
const LENS_DROPS=8;
// Barrel distortion that keeps the corners filled: a pixel looks the picture up further out the further it is from the
// middle, scaled so the corners still land on the picture's own corners. So nothing is ever looked up outside 0..1,
// the middle is magnified by 1 + k rc^2 (rc: the corner's radius in frame heights), and the edges' middles are cropped.
const LENS_GLSL=`
      vec2 lensUv(vec2 uv, float k, float asp){ vec2 c=uv-0.5; vec2 p=vec2(c.x*asp,c.y); return 0.5+c*((1.0+k*dot(p,p))/(1.0+k*0.25*(asp*asp+1.0))); }`;
// the same thing the other way, for the cameras and the checks: where a point of the undistorted picture (x, y in -1..1)
// ends up on screen through a lens of strength k. Newton on r (1 + k r^2) = r' (1 + k rc^2).
function lensNdc(x,y,k,asp,out){
  out=out||[0,0];
  if(!(k>0)){ out[0]=x; out[1]=y; return out; }
  const px=x*0.5*asp, py=y*0.5, r1=Math.hypot(px,py), m=1+k*0.25*(asp*asp+1);
  if(r1<1e-9){ out[0]=x*m; out[1]=y*m; return out; }
  let r=r1; const R0=r1*m;
  for(let i=0;i<8;i++)r-=(r+k*r*r*r-R0)/(1+3*k*r*r);
  out[0]=x*r/r1; out[1]=y*r/r1; return out;
}
const lens={fish:0,blur:0,fx:true,n:0,acc:0,pos:V3(),quat:new THREE.Quaternion(),rnd:mulberry32(8128),
  focus:V3(0.5,0.5,0),   // where the rider is in the picture (x, y from the bottom left, 0..1) and how big (z, in frame heights; 0: nowhere)
  drops:Array.from({length:LENS_DROPS},()=>({x:0,y:0,r:0,v:0,age:0,life:0}))};
// the camera's lens for the frame it has just framed, and the drops on it a frame older
function lensFrame(fish,blur,dt){
  lens.fish=fish; lens.blur=blur; lens.pos.copy(camera.position); lens.quat.copy(camera.quaternion);
  let n=0; const U=post.uniforms.uDrops.value;
  for(let i=0;i<LENS_DROPS;i++){ const d=lens.drops[i];
    if(d.life>0){ d.age+=dt; d.y-=d.v*dt; d.v+=0.03*dt; if(d.age>=d.life||d.y<-0.1)d.life=0; }
    if(d.life>0){ n++; const f=smoothstep(0,0.08,d.age)*(1-smoothstep(0.55*d.life,d.life,d.age)); U[i].set(d.x,d.y,d.r*(0.8+0.2*f),f); }
    else U[i].set(0,0,0,0);
  }
  lens.n=n;
}
// Spray on the glass: `strength` is about how many drops. They land down the sides of the frame, never in its middle
// third, slide down and are gone in two to three seconds.
function lensSplash(strength){
  if(!lens.fx||!(strength>0))return;
  lens.acc=Math.min(lens.acc+strength,4);
  const asp=camera.aspect||1.78, rnd=lens.rnd;
  while(lens.acc>=1){ lens.acc-=1;
    let d=lens.drops[0]; for(const o of lens.drops){ if(o.life<=0){ d=o; break; } if(o.age/o.life>d.age/d.life)d=o; }   // a free one, or the oldest
    d.r=0.02+0.04*rnd()*rnd(); const rx=1.15*d.r/asp, x=rx+0.012+rnd()*Math.max(0,1/3-2*rx-0.024);   // 1.15: its lean
    d.x=rnd()<0.5?x:1-x; d.y=0.3+0.62*rnd(); d.v=0.02+1.4*d.r*(0.6+0.8*rnd()); d.age=0; d.life=2+rnd();
  }
}
function lensClear(){ lens.acc=0; for(const d of lens.drops)d.life=0; }
// a burst of spray (a landing, a slam) at p: the closer and harder, the more of it reaches the glass
function lensSpray(p,n,power){
  const reach=3+3.5*power, d=lens.pos.distanceTo(p);
  if(d<reach)lensSplash(Math.min(4,0.33*n*power*Math.pow(1-d/reach,1.5)));
}
// the wall of spray off a cut, thrown from (x, z) along (dx, dz): drops reach the glass while it is between the rider
// and the lens, from close by
function lensWall(x,z,dx,dz,amount,dt){
  const cx=lens.pos.x-x, cz=lens.pos.z-z, d=Math.hypot(cx,cz); if(d<0.3||d>5.5)return;
  const aim=(cx*dx+cz*dz)/d; if(aim>0.5)lensSplash(amount*dt*12*(aim-0.5)*(1-d/5.5));
}

// ---------- post pipeline: HDR target -> bright pass -> blur -> composite ----------
const post={bloomOn:true};
{
  const hdr=IS_GL2 && !!renderer.extensions.get('EXT_color_buffer_float');
  post.hdr=hdr;
  const type=hdr?THREE.HalfFloatType:THREE.UnsignedByteType;
  const opts={minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter,format:THREE.RGBAFormat,type,depthBuffer:true,stencilBuffer:false};
  post.sceneRT=new THREE.WebGLRenderTarget(2,2,Object.assign({samples:4},opts));
  const small={minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter,format:THREE.RGBAFormat,type,depthBuffer:false,stencilBuffer:false};
  post.bright=new THREE.WebGLRenderTarget(2,2,small); post.blurA=new THREE.WebGLRenderTarget(2,2,small); post.blurB=new THREE.WebGLRenderTarget(2,2,small);
  post.cam=new THREE.OrthographicCamera(-1,1,1,-1,0,1);
  post.quad=new THREE.Mesh(new THREE.PlaneGeometry(2,2)); post.qs=new THREE.Scene(); post.qs.add(post.quad);
  const vs=`varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); }`;
  post.brightMat=new THREE.ShaderMaterial({uniforms:{tDiffuse:{value:null},uThresh:{value:hdr?1.0:0.8}},vertexShader:vs,depthTest:false,depthWrite:false,
    fragmentShader:`uniform sampler2D tDiffuse; uniform float uThresh; varying vec2 vUv;
      void main(){ vec3 c=min(texture2D(tDiffuse,vUv).rgb,vec3(4.0)); float l=dot(c,vec3(0.2126,0.7152,0.0722)); float k=smoothstep(uThresh,uThresh+1.5,l); gl_FragColor=vec4(c*k,1.0); }`});
  post.blurMat=new THREE.ShaderMaterial({uniforms:{tDiffuse:{value:null},uDir:{value:new THREE.Vector2(1,0)}},vertexShader:vs,depthTest:false,depthWrite:false,
    fragmentShader:`uniform sampler2D tDiffuse; uniform vec2 uDir; varying vec2 vUv;
      void main(){ vec3 s=texture2D(tDiffuse,vUv).rgb*0.227;
        s+=(texture2D(tDiffuse,vUv+uDir).rgb+texture2D(tDiffuse,vUv-uDir).rgb)*0.1945;
        s+=(texture2D(tDiffuse,vUv+uDir*2.0).rgb+texture2D(tDiffuse,vUv-uDir*2.0).rgb)*0.1216;
        s+=(texture2D(tDiffuse,vUv+uDir*3.0).rgb+texture2D(tDiffuse,vUv-uDir*3.0).rgb)*0.054;
        s+=(texture2D(tDiffuse,vUv+uDir*4.0).rgb+texture2D(tDiffuse,vUv-uDir*4.0).rgb)*0.016;
        gl_FragColor=vec4(s,1.0); }`});
  // The final pass, and the lens in it: fisheye, speed blur and drops on the glass, with no pass or target of its own.
  // One material per quality tier, all built (and compiled) here, so changing tier or camera compiles nothing mid-ride:
  // low has the fisheye only; medium adds up to 4 blur taps and the drops; high up to 8 taps. Where the blur is on, its
  // taps stand in for the three the colour fringe takes, so a blurred pixel costs TAPS + 1 lookups against 4.
  post.uniforms={tDiffuse:{value:null},tBloom:{value:null},uBloom:{value:0.0},uExposure:{value:1.0},uTime:{value:0},uRes:{value:new THREE.Vector2(1,1)},
    uFish:{value:0},uBlur:{value:0},uFocus:{value:new THREE.Vector3(0.5,0.5,0)},uDropN:{value:0},uDrops:{value:Array.from({length:LENS_DROPS},()=>new THREE.Vector4())}};
  const finalFrag=(taps,drops)=>`#define TAPS ${taps}
      #define DROPS ${drops}
      uniform sampler2D tDiffuse; uniform sampler2D tBloom; uniform float uBloom; uniform float uExposure; uniform float uTime; uniform vec2 uRes; uniform float uFish; varying vec2 vUv;
      #if TAPS > 0
      uniform float uBlur; uniform vec3 uFocus;
      #endif
      #if DROPS > 0
      uniform vec4 uDrops[DROPS]; uniform float uDropN;
      #endif
      vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14),0.0,1.0); }
      float hash(vec2 p){ p=fract(p*vec2(0.1031,0.1030)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x); }
      ${LENS_GLSL}
      void main(){
        vec2 uv=vUv; vec2 c=uv-0.5; float asp=uRes.x/uRes.y;
        // where this pixel looks the picture up: through the fisheye, then through any drop on the glass over it.
        // Every lookup below (the picture, its colour fringe, the blur, the bloom) uses this same place.
        vec2 suv=uv; float shade=1.0, glint=0.0, wet=0.0;
        if(uFish>0.0) suv=lensUv(uv,uFish,asp);
        #if DROPS > 0
        if(uDropN>0.5){
          for(int i=0;i<DROPS;i++){
            vec4 d=uDrops[i];
            if(d.z>0.0){
              // not quite round (each leans its own way), with a short tail above: it is sliding down
              vec2 q=(uv-d.xy)*vec2(asp,1.0)/d.z; q.x+=q.y*(fract(d.x*37.0)-0.5)*0.7; if(q.y>0.0) q.y*=0.7;
              float l2=dot(q,q);
              if(l2<1.0){
                // a little lens: it turns the picture behind it over, most strongly at its middle and not at all at
                // its rim, so it has no outline; out of focus (the blur's taps do that), a touch darker round the
                // edge and a small soft highlight
                float m=1.0-l2; m*=m;
                suv-=q*vec2(d.z/asp,d.z)*2.4*m*d.w;
                wet=max(wet,d.w*smoothstep(0.0,0.35,m));
                shade-=0.5*d.w*l2*m;
                glint+=0.12*d.w*smoothstep(0.4,0.0,length(q-vec2(-0.3,0.34)));
              }
            }
          }
          suv=clamp(suv,0.0,1.0);
        }
        #endif
        float ca=0.006*dot(c,c);
        vec3 col;
        #if TAPS > 0
        // speed blur: a streak in toward the middle of the frame. None in its middle third, and none on the rider
        // wherever they are in it (high in a corner, at the top of an air), so they stay sharp
        float amt=0.0;
        if(uBlur>0.0){
          vec2 e2=c*c*4.0; amt=uBlur*smoothstep(0.42,1.0,sqrt(sqrt(dot(e2,e2))));
          if(uFocus.z>0.0) amt*=smoothstep(uFocus.z,uFocus.z*1.9,length((uv-uFocus.xy)*vec2(asp,1.0)));
        }
        amt=max(amt,wet*1.2);
        if(amt>0.004){
          // The taps run along the pixel's own radius, from the red fringe's place outside it to the blue's inside the
          // streak, and each colour takes the stretch that is its own: so the fringe is still there, at no extra lookup.
          float L=amt*0.085, h=(L+2.0*ca)/float(TAPS), j=hash(uv*uRes+fract(uTime*7.3)*31.0);
          vec3 acc=vec3(0.0), ws=vec3(0.0);
          for(int i=0;i<TAPS;i++){
            float s=ca-h*(float(i)+j);
            vec3 away=max(max(vec3(ca-L,-L,-ca-L)-s,s-vec3(ca,0.0,-ca)),0.0);
            vec3 w=max(1.0-away/(1.5*h),0.0);
            acc+=texture2D(tDiffuse,suv+c*s).rgb*w; ws+=w;
          }
          col=acc/max(ws,vec3(1e-3));
        } else {
          col.r=texture2D(tDiffuse,suv+c*ca).r; col.g=texture2D(tDiffuse,suv).g; col.b=texture2D(tDiffuse,suv-c*ca).b;
        }
        #else
        col.r=texture2D(tDiffuse,suv+c*ca).r; col.g=texture2D(tDiffuse,suv).g; col.b=texture2D(tDiffuse,suv-c*ca).b;
        #endif
        col+=texture2D(tBloom,suv).rgb*uBloom;
        col*=shade;
        float l=dot(col,vec3(0.2126,0.7152,0.0722)); col=mix(vec3(l),col,1.06);
        col=aces(col*uExposure);
        col+=glint;
        float vig=smoothstep(0.98,0.30,length(c)*1.2); col*=mix(0.74,1.0,vig);
        col+=(hash(uv*uRes+fract(uTime*13.7)*17.0)-0.5)*0.022;
        col=pow(max(col,0.0),vec3(1.0/2.2));
        gl_FragColor=vec4(col,1.0);
      }`;
  post.finalMats=[[0,0],[4,LENS_DROPS],[8,LENS_DROPS]].map(([taps,drops])=>new THREE.ShaderMaterial({uniforms:post.uniforms,vertexShader:vs,depthTest:false,depthWrite:false,fragmentShader:finalFrag(taps,drops)}));
  post.finalMat=post.finalMats[2];
  post.black=new THREE.DataTexture(new Uint8Array([0,0,0,255]),1,1,THREE.RGBAFormat); post.black.needsUpdate=true;
  for(const m of post.finalMats){ post.quad.material=m; renderer.compile(post.qs,post.cam); }
}
function renderPost(){
  // the game's own camera, as updateCamera left it? Then it wears its lens, and the helmet camera's head is hidden
  // (in this picture only: the reflection and the shadow keep the head. The skinned head comes off inside the render,
  // after its shadow pass, as the rider's meshes come up to be drawn: riderHeadLate in js/13-camera.js)
  const mine=camera.position.equals(lens.pos)&&camera.quaternion.equals(lens.quat), hide=mine&&cam.hideHead;
  const late=hide&&riderHeadLate(true);
  if(hide&&!late)riderHead(false);
  renderer.setRenderTarget(post.sceneRT); renderer.render(scene,camera);
  if(late)riderHeadLate(false);
  if(hide)riderHead(true);
  const q=post.quad, fm=post.finalMat=post.finalMats[quality], u=post.uniforms;
  if(post.bloomOn){
    q.material=post.brightMat; post.brightMat.uniforms.tDiffuse.value=post.sceneRT.texture; renderer.setRenderTarget(post.bright); renderer.render(post.qs,post.cam);
    q.material=post.blurMat; post.blurMat.uniforms.tDiffuse.value=post.bright.texture; post.blurMat.uniforms.uDir.value.set(1.2/post.bright.width,0); renderer.setRenderTarget(post.blurA); renderer.render(post.qs,post.cam);
    post.blurMat.uniforms.tDiffuse.value=post.blurA.texture; post.blurMat.uniforms.uDir.value.set(0,1.2/post.bright.height); renderer.setRenderTarget(post.blurB); renderer.render(post.qs,post.cam);
    u.tBloom.value=post.blurB.texture; u.uBloom.value=LOOKS[currentLook].bloom;
  } else { u.tBloom.value=post.black; u.uBloom.value=0; }
  // "Lens effects" in Settings turns the blur and the drops off; the fisheye belongs to the camera
  u.uFish.value=mine?lens.fish:0; u.uBlur.value=mine&&lens.fx?lens.blur:0; u.uDropN.value=mine&&lens.fx?lens.n:0; u.uFocus.value.copy(lens.focus);
  q.material=fm; u.tDiffuse.value=post.sceneRT.texture; u.uTime.value=simTime; u.uExposure.value=LOOKS[currentLook].exposure;   // the look (js/04-sky.js) sets exposure and bloom strength
  renderer.setRenderTarget(null); renderer.render(post.qs,post.cam);
}
