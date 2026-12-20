'use strict';
/* js/core/postfx.js: Planar water reflection and the post-processing chain (bloom, grade, FXAA). */
/* ---- reflections ---- */
const mirrorCam=new THREE.PerspectiveCamera();mirrorCam.layers.set(0);
const clipPlane=new THREE.Plane(new THREE.Vector3(0,1,0),0.4);
// With the reflection on, the scene is drawn twice a frame: mirrored, cut at the water by clipPlane, and as seen.
// A shader program depends on the number of clip planes, so going from one plane to none and back made three.js
// re-derive the program of every material seen in both views, twice a frame (about 20 a frame, 65 KB of garbage).
// The view as seen therefore carries one plane too, placed so far below the water that it never cuts anything.
const NO_CUT_PLANE_DEPTH_M=1e6;
const MIRROR_CLIP_PLANES=[clipPlane];
const VIEW_CLIP_PLANES=[new THREE.Plane(new THREE.Vector3(0,1,0),NO_CUT_PLANE_DEPTH_M)];
if(reflRT)renderer.clippingPlanes=VIEW_CLIP_PLANES;
const _rf=new THREE.Vector3(),_ru=new THREE.Vector3(),_skyAt=new THREE.Vector3();
// The camera mirrored in the sea plane (y = 0), and the water's matrix from a point of the water to the mirror image.
function placeMirrorCamera(){
  mirrorCam.position.set(camera.position.x,-camera.position.y,camera.position.z);
  _rf.set(0,0,-1).applyQuaternion(camera.quaternion);_rf.y*=-1;_ru.set(0,1,0).applyQuaternion(camera.quaternion);_ru.y*=-1;
  mirrorCam.up.copy(_ru);mirrorCam.lookAt(mirrorCam.position.x+_rf.x,mirrorCam.position.y+_rf.y,mirrorCam.position.z+_rf.z);
  mirrorCam.projectionMatrix.copy(camera.projectionMatrix);mirrorCam.projectionMatrixInverse.copy(camera.projectionMatrixInverse);mirrorCam.updateMatrixWorld();
  waterUniforms.uTexMat.value.set(0.5,0,0,0.5,0,0.5,0,0.5,0,0,0.5,0.5,0,0,0,1).multiply(mirrorCam.projectionMatrix).multiply(mirrorCam.matrixWorldInverse);
}
function renderReflection(){
  if(!reflRT)return;
  placeMirrorCamera();
  _skyAt.copy(sky.position);sky.position.copy(mirrorCam.position);
  renderer.clippingPlanes=MIRROR_CLIP_PLANES;renderer.setRenderTarget(reflRT);renderer.clear();renderer.render(scene,mirrorCam);renderer.setRenderTarget(null);renderer.clippingPlanes=VIEW_CLIP_PLANES;
  sky.position.copy(_skyAt);
}

/* ---- post-processing ---- */
let composer=null,bloom=null,gradePass=null,fxaa=null;
if(POST){
  const rt=new THREE.WebGLRenderTarget(4,4,{type:THREE.HalfFloatType,minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter});
  composer=new THREE.EffectComposer(renderer,rt);composer.setPixelRatio(1); // resize() hands it the canvas's buffer size in device pixels
  composer.addPass(new THREE.RenderPass(scene,camera));
  bloom=new THREE.UnrealBloomPass(new THREE.Vector2(256,256),0.38,0.55,3.0);composer.addPass(bloom);
  gradePass=new THREE.ShaderPass({uniforms:{tDiffuse:{value:null},uExposure:{value:1.0},uNeutral:{value:toneNeutral()?1:0}},
    vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
    fragmentShader:`uniform sampler2D tDiffuse;uniform float uExposure;uniform float uNeutral;varying vec2 vUv;${NEUTRAL_TONE_GLSL}
vec3 RRTAndODTFit(vec3 v){vec3 a=v*(v+0.0245786)-0.000090537;vec3 b=v*(0.983729*v+0.4329510)+0.238081;return a/b;}
vec3 aces(vec3 c){const mat3 I=mat3(0.59719,0.07600,0.02840,0.35458,0.90834,0.13383,0.04823,0.01566,0.83777);const mat3 O=mat3(1.60475,-0.10208,-0.00327,-0.53108,1.10813,-0.07276,-0.07367,-0.00605,1.07602);return clamp(O*RRTAndODTFit(I*c),0.0,1.0);}
vec3 toSRGB(vec3 c){return mix(c*12.92,1.055*pow(c,vec3(1.0/2.4))-0.055,step(0.0031308,c));}
void main(){vec3 c=texture2D(tDiffuse,vUv).rgb*uExposure;c=uNeutral>0.5?neutralLook(c):aces(c/0.6);
  float l=dot(c,vec3(0.2126,0.7152,0.0722));c=mix(vec3(l),c,1.10);
  c=mix(c,c*vec3(1.04,1.0,0.95),smoothstep(0.45,1.0,l));c=mix(c,c*vec3(0.95,1.0,1.05),1.0-smoothstep(0.0,0.30,l));
  vec2 q=vUv-0.5;c*=1.0-dot(q,q)*0.38;c=toSRGB(clamp(c,0.0,1.0));gl_FragColor=vec4(c,dot(c,vec3(0.299,0.587,0.114)));}`});
  composer.addPass(gradePass);
  fxaa=new THREE.ShaderPass(THREE.FXAAShader);composer.addPass(fxaa);
}
// The Colour setting at once where the grade pass tone-maps (High); false where the renderer does (it needs a reload).
function applyToneLive(){
  if(!gradePass)return false;
  gradePass.uniforms.uNeutral.value=toneNeutral()?1:0;
  return true;
}
