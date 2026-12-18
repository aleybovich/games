'use strict';
/* js/core/renderer.js: WebGL renderer, scene, camera and quality switches. */
/* =============================== ENGINE =============================== */
const HQ=settings.quality==='high';
const canvas=document.getElementById('gl');
const renderer=new THREE.WebGLRenderer({canvas,antialias:!HQ,logarithmicDepthBuffer:true,powerPreference:'high-performance'});
const GL2=renderer.capabilities.isWebGL2;
const POST=HQ&&GL2&&!!renderer.extensions.get('EXT_color_buffer_float')&&!!THREE.EffectComposer&&!!THREE.UnrealBloomPass&&!!THREE.FXAAShader;
renderer.outputEncoding=POST?THREE.LinearEncoding:THREE.sRGBEncoding;
// tone mapping (renderer.toneMapping, the Colour setting): js/core/tone.js
renderer.toneMappingExposure=1.0;
renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;renderer.shadowMap.autoUpdate=false;
const PIXEL_RATIO=Math.min(window.devicePixelRatio||1,HQ?1.5:1.3);
renderer.setPixelRatio(PIXEL_RATIO);
let renderPixelRatio=PIXEL_RATIO; // what is drawn now: PIXEL_RATIO, or less while frames run long (adaptive-resolution.js)
const scene=new THREE.Scene();
const camera=new THREE.PerspectiveCamera(60,1,0.2,40000);camera.layers.enable(1);
function lin(hex){return new THREE.Color(hex).convertSRGBToLinear();}
const U={uTime:{value:0},tNoise:{value:null},uCloudShift:{value:new THREE.Vector2()}}; // uCloudShift: how far the clouds have drifted (m), sky.js
