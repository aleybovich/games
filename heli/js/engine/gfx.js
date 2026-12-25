// The renderer, the one scene and camera, the lights for three.js's own materials, and the post-processing chain
// (HDR scene -> bloom -> filmic grade with vignette and grain -> FXAA).
import { THREE } from './three.js';
import { env, installHaze } from './env.js';

export const IS_TOUCH = typeof window !== 'undefined' && typeof document !== 'undefined'
  && ((window.matchMedia && matchMedia('(pointer: coarse)').matches) || 'ontouchstart' in window);
const BASE_FOV = 62;
const MIN_SIDEWAYS_FOV = 50;   // degrees: on an upright phone the view is widened to keep at least this much left to right
const MAX_FOV = 92;
const NEAR_M = 1;
const FAR_M = 240000;
const BLOOM_STRENGTH = 0.55, BLOOM_RADIUS = 0.6, BLOOM_THRESHOLD = 2.4;

/** The resting field of view (vertical, degrees) for the window as it is. */
export function baseFov() {
  const aspect = innerWidth / Math.max(1, innerHeight);
  if (aspect >= 1) return BASE_FOV;
  const needed = 2 * Math.atan(Math.tan(MIN_SIDEWAYS_FOV * Math.PI / 360) / aspect) * 180 / Math.PI;
  return Math.min(MAX_FOV, Math.max(BASE_FOV, needed));
}

export const gfx = {
  renderer: null, scene: null, camera: null,
  composer: null, bloom: null, grade: null, fxaa: null,
  sunLight: null, hemi: null,
  dpr: 1, quality: 'high', hdr: false, webgl2: false,
  onResize: [],
};

const GRADE_SHADER = {
  uniforms: { tDiffuse: { value: null }, uExposure: { value: 1 }, uTime: { value: 0 }, uGrain: { value: 0.025 }, uVignette: { value: 0.36 }, uTint: { value: new THREE.Vector3(0, 0, 0) }, uNight: { value: 0 } },
  vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
  fragmentShader: /* glsl */`
uniform sampler2D tDiffuse;uniform float uExposure;uniform float uTime;uniform float uGrain;uniform float uVignette;uniform vec3 uTint;uniform float uNight;varying vec2 vUv;
vec3 RRTAndODTFit(vec3 v){vec3 a=v*(v+0.0245786)-0.000090537;vec3 b=v*(0.983729*v+0.4329510)+0.238081;return a/b;}
vec3 aces(vec3 c){const mat3 I=mat3(0.59719,0.07600,0.02840,0.35458,0.90834,0.13383,0.04823,0.01566,0.83777);const mat3 O=mat3(1.60475,-0.10208,-0.00327,-0.53108,1.10813,-0.07276,-0.07367,-0.00605,1.07602);return clamp(O*RRTAndODTFit(I*c),0.0,1.0);}
vec3 toSRGB(vec3 c){return mix(c*12.92,1.055*pow(c,vec3(1.0/2.4))-0.055,step(0.0031308,c));}
float rnd(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
void main(){
  vec2 q=vUv-0.5;float r2=dot(q,q);
  vec3 c=max(texture2D(tDiffuse,vUv).rgb,0.0);
  c=aces(c*uExposure/0.6);
  float l=dot(c,vec3(0.2126,0.7152,0.0722));
  c=mix(vec3(l),c,1.10-0.18*uNight);
  // warm highlights, cool shadows; by night the shadows lean blue as the eye sees them
  c=mix(c,c*vec3(1.03,1.0,0.96),smoothstep(0.45,1.0,l));
  c=mix(c,c*vec3(0.92,0.98,1.08+0.10*uNight),1.0-smoothstep(0.0,0.3,l));
  c*=1.0-r2*uVignette;
  c+=uTint*r2*2.4;
  c=toSRGB(clamp(c,0.0,1.0));
  c+=(rnd(vUv*vec2(1920.0,1080.0)+fract(uTime)*91.7)-0.5)*uGrain;
  gl_FragColor=vec4(c,dot(c,vec3(0.299,0.587,0.114)));
}`,
};

/** `options.context` hands in a ready WebGL context (the offscreen test renderer does). */
export function initGfx(canvas, options = {}) {
  installHaze();
  const renderer = new THREE.WebGLRenderer({ canvas, context: options.context, antialias: false, powerPreference: 'high-performance', stencil: true });
  renderer.autoClear = true;
  gfx.renderer = renderer;
  gfx.webgl2 = renderer.capabilities.isWebGL2;
  gfx.hdr = gfx.webgl2 ? !!renderer.extensions.get('EXT_color_buffer_float') : !!renderer.extensions.get('OES_texture_float');
  gfx.scene = new THREE.Scene();
  gfx.scene.fog = new THREE.FogExp2(0x000000, 0.00001);   // only switches the haze chunks on (env.js: installHaze)
  gfx.camera = new THREE.PerspectiveCamera(BASE_FOV, 1, NEAR_M, FAR_M);
  gfx.scene.add(gfx.camera);
  gfx.sunLight = new THREE.DirectionalLight(0xffffff, 1);
  gfx.scene.add(gfx.sunLight, gfx.sunLight.target);
  gfx.hemi = new THREE.HemisphereLight(0xffffff, 0x000000, 1);
  gfx.scene.add(gfx.hemi);
  if (typeof addEventListener === 'function') addEventListener('resize', resize);
  return gfx;
}

/** r128's bloom works in 8-bit targets, whose steps show as blocky halos once the night exposure lifts them. */
function useFloatTargets(bloom, type) {
  const targets = [bloom.renderTargetBright, ...bloom.renderTargetsHorizontal, ...bloom.renderTargetsVertical];
  for (const target of targets) target.texture.type = type;
}

function buildComposer() {
  const { renderer, scene, camera } = gfx;
  const type = !gfx.hdr ? THREE.UnsignedByteType : gfx.webgl2 ? THREE.HalfFloatType : THREE.FloatType;
  // the stencil buffer is asked for only because it makes three.js r128 give the target a 24-bit depth buffer
  const target = new THREE.WebGLRenderTarget(4, 4, { type, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, stencilBuffer: true });
  const composer = new THREE.EffectComposer(renderer, target);
  composer.setPixelRatio(1); // resize() hands it the buffer size in device pixels
  composer.addPass(new THREE.RenderPass(scene, camera));
  gfx.bloom = null; gfx.fxaa = null;
  if (gfx.quality === 'high') {
    gfx.bloom = new THREE.UnrealBloomPass(new THREE.Vector2(256, 256), BLOOM_STRENGTH, BLOOM_RADIUS, BLOOM_THRESHOLD);
    if (gfx.hdr) useFloatTargets(gfx.bloom, type);
    composer.addPass(gfx.bloom);
  }
  gfx.grade = new THREE.ShaderPass(GRADE_SHADER);
  composer.addPass(gfx.grade);
  if (gfx.quality === 'high' && THREE.FXAAShader) {
    gfx.fxaa = new THREE.ShaderPass(THREE.FXAAShader);
    composer.addPass(gfx.fxaa);
  }
  gfx.composer = composer;
}

/** 'high': bloom, FXAA, full pixel density. 'low': neither, and close to one device pixel per CSS pixel. */
export function applyQuality(quality) {
  gfx.quality = quality;
  const device = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
  gfx.dpr = Math.min(device, quality === 'high' ? (IS_TOUCH ? 1.5 : 2) : 1.1);
  gfx.renderer.setPixelRatio(gfx.dpr);
  buildComposer();
  resize();
}

export function resize() {
  const width = innerWidth;
  const height = innerHeight;
  const { renderer, camera, composer } = gfx;
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  const bufferWidth = Math.round(width * gfx.dpr);
  const bufferHeight = Math.round(height * gfx.dpr);
  if (composer) composer.setSize(bufferWidth, bufferHeight);
  if (gfx.fxaa) gfx.fxaa.material.uniforms.resolution.value.set(1 / bufferWidth, 1 / bufferHeight);
  for (const listener of gfx.onResize) listener(width, height);
}

/** Points the lights of three.js's own materials the way the sky says. */
export function syncLights() {
  gfx.sunLight.position.copy(gfx.camera.position).addScaledVector(env.sunDir, 1000);
  gfx.sunLight.target.position.copy(gfx.camera.position);
  gfx.sunLight.color.copy(env.sunColor);
  gfx.hemi.color.copy(env.ambientSky).multiplyScalar(1.6);
  gfx.hemi.groundColor.copy(env.ambientGround).multiplyScalar(2.2);
}

export function renderFrame(timeSeconds) {
  gfx.grade.uniforms.uTime.value = timeSeconds;
  gfx.grade.uniforms.uExposure.value = env.exposure;
  gfx.grade.uniforms.uNight.value = env.night;
  gfx.composer.render();
}

/** Pixels on screen per world unit at one unit of distance: sizes point sprites. */
export function pixelScale() {
  return gfx.renderer.domElement.height / (2 * Math.tan(gfx.camera.fov * Math.PI / 360));
}

export { BASE_FOV };
