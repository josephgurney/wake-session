// Post pipeline: HDR target, bloom, tone mapping, grade, vignette and grain.
'use strict';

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
  post.finalMat=new THREE.ShaderMaterial({uniforms:{tDiffuse:{value:null},tBloom:{value:null},uBloom:{value:0.0},uTime:{value:0},uRes:{value:new THREE.Vector2(1,1)}},vertexShader:vs,depthTest:false,depthWrite:false,
    fragmentShader:`uniform sampler2D tDiffuse; uniform sampler2D tBloom; uniform float uBloom; uniform float uTime; uniform vec2 uRes; varying vec2 vUv;
      vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14),0.0,1.0); }
      float hash(vec2 p){ p=fract(p*vec2(0.1031,0.1030)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x); }
      void main(){
        vec2 uv=vUv; vec2 c=uv-0.5;
        float ca=0.006*dot(c,c);
        vec3 col; col.r=texture2D(tDiffuse,uv+c*ca).r; col.g=texture2D(tDiffuse,uv).g; col.b=texture2D(tDiffuse,uv-c*ca).b;
        col+=texture2D(tBloom,uv).rgb*uBloom;
        float l=dot(col,vec3(0.2126,0.7152,0.0722)); col=mix(vec3(l),col,1.06);
        col=aces(col*1.0);
        float vig=smoothstep(0.98,0.30,length(c)*1.2); col*=mix(0.74,1.0,vig);
        col+=(hash(uv*uRes+fract(uTime*13.7)*17.0)-0.5)*0.022;
        col=pow(max(col,0.0),vec3(1.0/2.2));
        gl_FragColor=vec4(col,1.0);
      }`});
  post.black=new THREE.DataTexture(new Uint8Array([0,0,0,255]),1,1,THREE.RGBAFormat); post.black.needsUpdate=true;
}
function renderPost(){
  renderer.setRenderTarget(post.sceneRT); renderer.render(scene,camera);
  const q=post.quad;
  if(post.bloomOn){
    q.material=post.brightMat; post.brightMat.uniforms.tDiffuse.value=post.sceneRT.texture; renderer.setRenderTarget(post.bright); renderer.render(post.qs,post.cam);
    q.material=post.blurMat; post.blurMat.uniforms.tDiffuse.value=post.bright.texture; post.blurMat.uniforms.uDir.value.set(1.2/post.bright.width,0); renderer.setRenderTarget(post.blurA); renderer.render(post.qs,post.cam);
    post.blurMat.uniforms.tDiffuse.value=post.blurA.texture; post.blurMat.uniforms.uDir.value.set(0,1.2/post.bright.height); renderer.setRenderTarget(post.blurB); renderer.render(post.qs,post.cam);
    post.finalMat.uniforms.tBloom.value=post.blurB.texture; post.finalMat.uniforms.uBloom.value=0.28;
  } else { post.finalMat.uniforms.tBloom.value=post.black; post.finalMat.uniforms.uBloom.value=0; }
  q.material=post.finalMat; post.finalMat.uniforms.tDiffuse.value=post.sceneRT.texture; post.finalMat.uniforms.uTime.value=simTime;
  renderer.setRenderTarget(null); renderer.render(post.qs,post.cam);
}
