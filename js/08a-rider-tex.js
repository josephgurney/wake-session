// The rider's skin and cloth images: what they do to a material, and getting them in without holding anything up.
'use strict';

// ---------- painted images over the model (tools/rider_textures.py makes them, assets/rider-tex.js carries them) ----------
//   skinC   the skin's colour in the body's atlas, as a multiple of the default tone, stored at 0.8 so it can brighten too
//   skinN   its relief (green runs down the image, as the atlas's v does)
//   skinM   red: stubble; green: roughness, 0.7 for no change; blue: where water stands in beads
//   fold    the folds in the cloth, a relief in the same atlas
//   fabric  the weave, a tile of heights: red knit, green woven, blue neoprene
//   pore    the skin's grain, a tile of heights
// They are not part of the first load. A material has one-pixel stand-ins in every slot from the start, so its shader is whole
// from the first frame and putting the real ones in (or taking them out again, on low) compiles nothing. Until they are in,
// and for good if they never come, the skin shows the face baked into the model's vertex colours: uBaked is 1, then 0.
const rtexPixel=(r,g,b,srgb)=>{ const t=new THREE.DataTexture(new Uint8Array([r,g,b,255]),1,1); if(srgb)t.colorSpace=THREE.SRGBColorSpace; t.needsUpdate=true; return t; };
const RTEX_STAND={skinC:rtexPixel(231,231,231,true),skinN:rtexPixel(128,128,255),skinM:rtexPixel(0,179,0),fold:rtexPixel(128,128,255),fabric:rtexPixel(128,128,128),pore:rtexPixel(128,128,128)};
const RTEX_NAMES=Object.keys(RTEX_STAND);
const RTEX={state:'waiting',tex:RTEX_STAND,full:null,half:null,q:2,mats:new Set(),uBaked:{value:1},
  uFabric:{value:RTEX_STAND.fabric},uPore:{value:RTEX_STAND.pore},uFade:{value:0.0024},uSkin:{value:new THREE.Color('#c99272')}};
const RTEX_KIND={skin:'skin',tee:'knit',hoodie:'knit',shorts:'woven',vest:'neoprene',wetsuit:'neoprene'};
// each cloth: its channel of the tile, how wide a tile is on the body and how deep the weave (m), how much it shades, and how
// much of the painted folds it shows: tight foam rubber hardly creases
const RTEX_CLOTH={knit:['r',0.036,0.00030,0.34,1],woven:['g',0.024,0.00016,0.22,1],neoprene:['b',0.030,0.00010,0.10,0.35]};

// The grain and the weave have no coordinates of their own: they lie on the body at rest, seen along whichever axis it faces
// most. The surface is bent by the slope of their height on the screen, the way three.js's bump map does it.
const RTEX_GLSL=`
  varying vec3 vRest; varying vec3 vRestN; uniform float uRtFade;
  vec2 rtFlat(vec3 p){ vec3 a=abs(vRestN); return a.x>a.y&&a.x>a.z?p.zy:(a.y>a.z?p.xz:p.xy); }
  vec3 rtBend(vec3 at,vec3 n,vec2 dh,float face){
    vec3 sx=dFdx(at), sy=dFdy(at), r1=cross(sy,n), r2=cross(n,sx); float det=dot(sx,r1)*face;
    return normalize(abs(det)*n-sign(det)*(dh.x*r1+dh.y*r2)); }
`;
const RTEX_AT=`
  vec2 rtP=rtFlat(vRest), rtX=rtFlat(dFdx(vRest)), rtY=rtFlat(dFdy(vRest));
  float rtNear=1.0-smoothstep(uRtFade*0.45,uRtFade,max(length(rtX),length(rtY)));
`;
function rtexSkinShader(sh,u){
  sh.uniforms.uSkin=RTEX.uSkin; sh.uniforms.uBaked=RTEX.uBaked; sh.uniforms.uPore=RTEX.uPore; sh.uniforms.uStubble={value:u.stubble}; sh.uniforms.uWet=u.uWet;
  sh.fragmentShader=(RTEX_GLSL+`
    uniform vec3 uSkin; uniform float uBaked, uStubble, uWet; uniform sampler2D uPore;
    // the grain, and over it water standing in beads: the same tile, larger, cut off at a height
    float rtBead(vec2 p,vec2 x,vec2 y,float k){ return k*smoothstep(0.64,0.80,textureGrad(uPore,p*17.0,x*17.0,y*17.0).r); }
    float rtSkinH(vec2 p,vec2 x,vec2 y,float k){ return 0.00009*textureGrad(uPore,p*42.0,x*42.0,y*42.0).r+0.0007*rtBead(p,x,y,k); }
  `+sh.fragmentShader)
    .replace('#include <map_fragment>','vec3 rtSkin=texture2D(map,vMapUv).rgb/0.8;')
    .replace('#include <color_fragment>',`diffuseColor.rgb*=mix(uSkin*rtSkin,vColor.rgb,uBaked);
      // the palest tones go to white in full sun: hold the brightest skin back, and keep its warmth
      float rtPale=smoothstep(0.38,0.80,dot(diffuseColor.rgb,vec3(0.2126,0.7152,0.0722)));
      diffuseColor.rgb*=mix(vec3(1.0),vec3(0.78,0.66,0.58),rtPale);`)
    .replace('#include <roughnessmap_fragment>',`
      vec3 rtM=texture2D(roughnessMap,vRoughnessMapUv).rgb;
      ${RTEX_AT}
      float rtWet=uWet*rtM.b, roughnessFactor=roughness*clamp(rtM.g/0.7,0.3,1.42);
      diffuseColor.rgb*=mix(vec3(1.0),vec3(0.56,0.54,0.57),rtM.r*uStubble);
      roughnessFactor=mix(roughnessFactor,0.12,rtNear*rtBead(rtP,rtX,rtY,rtWet));`)
    .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
      if(rtNear>0.0){ float h=rtSkinH(rtP,rtX,rtY,rtWet);
        normal=rtBend(-vViewPosition,normal,rtNear*vec2(rtSkinH(rtP+rtX,rtX,rtY,rtWet)-h,rtSkinH(rtP+rtY,rtX,rtY,rtWet)-h),faceDirection); }`);
}
function rtexClothShader(sh,kind){
  const [ch,size,deep,shade]=RTEX_CLOTH[kind], k=(1/size).toFixed(2);
  sh.uniforms.uFabric=RTEX.uFabric;
  sh.fragmentShader=(RTEX_GLSL+`
    uniform sampler2D uFabric;
    float rtWeave(vec2 p,vec2 x,vec2 y){ return textureGrad(uFabric,p*${k},x*${k},y*${k}).${ch}; }
  `+sh.fragmentShader)
    .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
      ${RTEX_AT}
      float rtH=rtWeave(rtP,rtX,rtY);
      diffuseColor.rgb*=1.0+${shade.toFixed(2)}*rtNear*(rtH-0.5);`)
    .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
      if(rtNear>0.0)normal=rtBend(-vViewPosition,normal,${deep.toFixed(6)}*rtNear*vec2(rtWeave(rtP+rtX,rtX,rtY)-rtH,rtWeave(rtP+rtY,rtX,rtY)-rtH),faceDirection);`);
}
function rtexDress(m){ // the images as they stand now, in this material's slots
  const T=RTEX.tex; if(m.userData.rtex.kind==='skin'){ m.map=T.skinC; m.normalMap=T.skinN; m.roughnessMap=T.skinM; } else m.normalMap=T.fold;
}
// kind: 'skin', 'knit', 'woven' or 'neoprene'. stubble: 0 to 1. relief: how much of the skin's painted relief shows.
function rtexBind(m,kind,{stubble=0,relief=1}={}){
  const u=m.userData, first=m.onBeforeCompile, key=Object.hasOwn(m,'customProgramCacheKey')?m.customProgramCacheKey():'';
  u.rtex={kind,stubble}; u.uWet=u.uWet||{value:0};
  const deep=kind==='skin'?relief:RTEX_CLOTH[kind][4]; m.normalScale.set(deep,deep);
  m.onBeforeCompile=(sh,r)=>{
    first.call(m,sh,r); sh.uniforms.uRtFade=RTEX.uFade;
    sh.vertexShader='varying vec3 vRest; varying vec3 vRestN;\n'+sh.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvRest=position; vRestN=normal;');
    if(kind==='skin')rtexSkinShader(sh,{stubble,uWet:u.uWet}); else rtexClothShader(sh,kind);
  };
  m.customProgramCacheKey=()=>'rtex-'+kind+'-'+key;
  rtexDress(m); RTEX.mats.add(m);
  m.addEventListener('dispose',()=>rtexRelease(m));
}
function rtexRelease(m){ RTEX.mats.delete(m); }
function rtexUse(set,baked){ RTEX.tex=set; RTEX.uBaked.value=baked; RTEX.uFabric.value=set.fabric; RTEX.uPore.value=set.pore; for(const m of RTEX.mats)rtexDress(m); }
function rtexStandIn(){ rtexUse(RTEX_STAND,1); }
// all of them in at once, between two frames. High has them whole; medium at half size; low has the skin's colour alone.
function rtexSwap(){
  if(RTEX.state!=='ready')return;
  rtexUse(RTEX.q===2?RTEX.full:RTEX.q===1?RTEX.half:Object.assign({},RTEX_STAND,{skinC:RTEX.half.skinC}),0);
}
function rtexQuality(q){ RTEX.q=q; RTEX.uFade.value=[0.0008,0.0017,0.0024][q]; rtexSwap(); }
async function rtexImage(src,name,scale){ // decoded away from the game's thread
  const im=new Image(); im.src=src; await im.decode();
  const w=Math.max(1,Math.round(im.naturalWidth*scale)), h=Math.max(1,Math.round(im.naturalHeight*scale)); let pic;
  try{ pic=await createImageBitmap(im,{resizeWidth:w,resizeHeight:h,resizeQuality:'high',colorSpaceConversion:'none',premultiplyAlpha:'none'}); if(pic.width!==w)throw 0; }
  catch(e){ pic=document.createElement('canvas'); pic.width=w; pic.height=h; pic.getContext('2d').drawImage(im,0,0,w,h); }   // (an older Safari takes no options)
  const t=new THREE.Texture(pic); t.flipY=false; t.anisotropy=4; t.needsUpdate=true;
  if(name==='skinC')t.colorSpace=THREE.SRGBColorSpace;
  if(name==='fabric'||name==='pore')t.wrapS=t.wrapT=THREE.RepeatWrapping;
  return t;
}
async function rtexDecode(){ // from window.WAKE_RIDER_TEX to textures, whole and half size; false, and the painted face stays, if any is bad
  const data=window.WAKE_RIDER_TEX, fail=e=>{ console.warn('rider textures:',e); RTEX.state='failed'; rtexStandIn(); return false; };
  if(!data)return fail('no images');
  try{
    const sets=[1,0.5].map(()=>({}));
    for(const n of RTEX_NAMES){ const tile=n==='fabric'||n==='pore'; sets[0][n]=await rtexImage(data[n],n,1); sets[1][n]=tile?sets[0][n]:await rtexImage(data[n],n,0.5); }
    [RTEX.full,RTEX.half]=sets; return true;
  }catch(e){ return fail(e); }
}
async function rtexHand(set){ for(const n of RTEX_NAMES){ await new Promise(r=>{ requestAnimationFrame(r); setTimeout(r,120); }); renderer.initTexture(set[n]); } }   // to the graphics card, one a frame
// once, when the game is up (js/16-main.js): fetch, decode, hand over the size in use, swap, then hand over the other size,
// so that a change of quality mid-ride has nothing left to upload
let rtexOnce=null;
function rtexLoad(){
  return rtexOnce=rtexOnce||(async()=>{
    await lookLoadScript('assets/rider-tex.js');
    if(!await rtexDecode())return false;
    const [use,other]=RTEX.q===2?[RTEX.full,RTEX.half]:[RTEX.half,RTEX.full];
    await rtexHand(use); RTEX.state='ready'; rtexSwap(); window.WAKE_RIDER_TEX=null;   // (the text of them is of no more use)
    await rtexHand(other); return true;
  })();
}
