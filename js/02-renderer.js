// Renderer, scene, fog, the camera object and the sun.
'use strict';

// ---------- renderer / scene ----------
const canvas=document.getElementById('c');
const renderer=new THREE.WebGLRenderer({canvas,antialias:false,powerPreference:'high-performance'});
const IS_GL2=true; // three.js is WebGL 2 only now
renderer.setPixelRatio(Math.min(devicePixelRatio,1.75));
renderer.setSize(innerWidth,innerHeight,false);
// The scene is rendered as linear HDR into an offscreen target. Tone mapping, bloom, grading and the sRGB
// conversion all happen in the post pass, so the renderer itself stays linear and untouched.
renderer.outputColorSpace=THREE.LinearSRGBColorSpace;
renderer.toneMapping=THREE.NoToneMapping;
renderer.shadowMap.enabled=true; renderer.shadowMap.type=THREE.PCFShadowMap; renderer.shadowMap.autoUpdate=false;
const scene=new THREE.Scene();
const FOG_COLOR=new THREE.Color(0.34,0.44,0.58);
const FOG_NEAR=240, FOG_FAR=2800;
scene.fog=new THREE.Fog(FOG_COLOR,FOG_NEAR,FOG_FAR);
const camera=new THREE.PerspectiveCamera(54,innerWidth/innerHeight,0.1,6000);
// SUN, FOG_COLOR and the two lights hold midday's values here; the look in force (LOOKS and setLook, js/04-sky.js) sets
// them before the first frame. SUN and FOG_COLOR are shared by reference with the sky, water and spray: change them in place.
const SUN=V3(0.42,0.50,0.75).normalize();
// light intensities are physical (three r155+): the old 'artist' units had a factor of pi built in
const hemi=new THREE.HemisphereLight(new THREE.Color(0.50,0.64,0.84),new THREE.Color(0.06,0.11,0.12),0.15*Math.PI); scene.add(hemi); // a little fill; the sky map does most of it
const sun=new THREE.DirectionalLight(new THREE.Color(1.0,0.94,0.84),2.6*Math.PI); scene.add(sun); scene.add(sun.target);
sun.castShadow=true; sun.shadow.mapSize.set(2048,2048);
{const c=sun.shadow.camera; c.left=-26; c.right=26; c.top=26; c.bottom=-26; c.near=1; c.far=160;}
sun.shadow.bias=-0.0004; sun.shadow.normalBias=0.03; sun.shadow.radius=3;
