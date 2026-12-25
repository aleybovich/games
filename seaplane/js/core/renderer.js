'use strict';
/* js/core/renderer.js: WebGL renderer, scene, camera and quality switches. */
/* =============================== ENGINE =============================== */
/* Colours: the game does its own conversions. A colour written as a hex number or as r, g, b is taken as it stands,
   as linear light; lin(hex) is for a colour picked as it looks on screen (sRGB). three.js would otherwise convert
   every hex colour by itself (its colour management), so that is off: before any colour is made. */
THREE.ColorManagement.enabled=false;
const HQ=settings.quality==='high';
const canvas=document.getElementById('gl');
const renderer=new THREE.WebGLRenderer({canvas,antialias:!HQ,logarithmicDepthBuffer:true,powerPreference:'high-performance'});
const POST=HQ&&renderer.extensions.has('EXT_color_buffer_float')&&!!THREE.EffectComposer&&!!THREE.UnrealBloomPass&&!!THREE.FXAAShader;
// the screen gets sRGB: from the grade pass where the post-processing is on (postfx.js), else from the renderer
renderer.outputColorSpace=POST?THREE.LinearSRGBColorSpace:THREE.SRGBColorSpace;
// tone mapping (renderer.toneMapping, the Colour setting): js/core/tone.js
renderer.toneMappingExposure=1.0;
renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFShadowMap;renderer.shadowMap.autoUpdate=false;
const PIXEL_RATIO=Math.min(window.devicePixelRatio||1,HQ?1.5:1.3);
renderer.setPixelRatio(PIXEL_RATIO);
let renderPixelRatio=PIXEL_RATIO; // what is drawn now: PIXEL_RATIO, or less while frames run long (adaptive-resolution.js)
const scene=new THREE.Scene();
const camera=new THREE.PerspectiveCamera(60,1,0.2,40000);camera.layers.enable(1);
function lin(hex){return new THREE.Color(hex).convertSRGBToLinear();}
const U={uTime:{value:0},tNoise:{value:null},uCloudShift:{value:new THREE.Vector2()}}; // uCloudShift: how far the clouds have drifted (m), sky.js
