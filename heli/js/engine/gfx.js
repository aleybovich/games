// The renderer, the one scene and camera, the lights for three.js's own materials, and the post-processing chain
// (HDR scene -> bloom -> filmic grade with vignette and grain -> FXAA). The pixel density, the bloom and the FXAA
// are levers (setPicture): game/quality.js moves them with the level of the picture.
import { THREE } from './three.js';
import { env, installHaze } from './env.js';
import { BASE_FOV_DEG, restFovDeg } from '../model/framing.js';

export const IS_TOUCH = typeof window !== 'undefined' && typeof document !== 'undefined'
  && ((window.matchMedia && matchMedia('(pointer: coarse)').matches) || 'ontouchstart' in window);
const BASE_FOV = BASE_FOV_DEG;
const NEAR_M = 1;
const FAR_M = 240000;
// The bloom was tuned at a strength of 0.4 on three.js r128, whose pass counted its strength twice: once in the
// colour, and once in the alpha (3 x strength) that colour was then blended with. The pass now adds
// 3 x strength x colour, so the same glow is 0.4 x 0.4.
const BLOOM_STRENGTH = 0.16, BLOOM_RADIUS = 0.6, BLOOM_THRESHOLD = 2.4;
const BLOOM_BLUR_RADII = [3, 5, 7, 9, 11];      // texels, one for each of the pass's five levels (each half the size of the last)
// FXAA: an edge is smoothed where the contrast across it is over the first and over the second times the brightest
// pixel there; the third is how much a lone pixel is blended into its neighbours
const FXAA_MIN_CONTRAST = '0.0833', FXAA_RELATIVE_CONTRAST = '0.166', FXAA_SUBPIXEL = '0.75';
/**
 * The game's light strengths are as it was tuned: a surface facing a light of strength 1 comes out as bright as
 * the light's colour. three.js's lights are physical (the same surface comes out at 1/pi of that), so every
 * strength handed to a three.js light is multiplied by this.
 */
export const LIGHT_UNITS = Math.PI;

/** The resting field of view (vertical, degrees) for the window as it is: model/framing.js has the rule. */
export function baseFov() {
  return restFovDeg(innerWidth, innerHeight);
}

export const gfx = {
  renderer: null, scene: null, camera: null,
  composer: null, bloom: null, grade: null, fxaa: null,
  sunLight: null, hemi: null,
  dpr: 1,                // pixels drawn for each CSS pixel along a side, now
  deviceRatio: 1,        // what the screen has
  quality: 'high',       // what was built at the start and stays for the session: 'high' | 'low' (terrain.js, scenery.js)
  hdr: false,            // the scene can be drawn into a half-float picture
  software: false,       // there is no graphics chip behind the context: the processor draws
  onResize: [],
};

const GRADE_SHADER = {
  uniforms: { tDiffuse: { value: null }, uExposure: { value: 1 }, uTime: { value: 0 }, uGrain: { value: 0.025 }, uVignette: { value: 0.36 }, uTint: { value: new THREE.Vector3(0, 0, 0) }, uNight: { value: 0 }, uBalance: { value: new THREE.Vector4(1, 1, 1, 1) } },
  vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
  fragmentShader: /* glsl */`
uniform sampler2D tDiffuse;uniform float uExposure;uniform float uTime;uniform float uGrain;uniform float uVignette;uniform vec3 uTint;uniform float uNight;uniform vec4 uBalance;varying vec2 vUv;
vec3 RRTAndODTFit(vec3 v){vec3 a=v*(v+0.0245786)-0.000090537;vec3 b=v*(0.983729*v+0.4329510)+0.238081;return a/b;}
vec3 aces(vec3 c){const mat3 I=mat3(0.59719,0.07600,0.02840,0.35458,0.90834,0.13383,0.04823,0.01566,0.83777);const mat3 O=mat3(1.60475,-0.10208,-0.00327,-0.53108,1.10813,-0.07276,-0.07367,-0.00605,1.07602);return clamp(O*RRTAndODTFit(I*c),0.0,1.0);}
vec3 toSRGB(vec3 c){return mix(c*12.92,1.055*pow(c,vec3(1.0/2.4))-0.055,step(0.0031308,c));}
float rnd(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
void main(){
  vec2 q=vUv-0.5;float r2=dot(q,q);
  vec3 c=max(texture2D(tDiffuse,vUv).rgb,0.0);
  c=aces(c*uExposure/0.6);
  float l=dot(c,vec3(0.2126,0.7152,0.0722));
  // the weather's own cast and colourfulness (env.js: the mood)
  c=mix(vec3(l),c,(1.10-0.18*uNight)*uBalance.a)*uBalance.rgb;
  // warm highlights, cool shadows; by night the shadows lean blue as the eye sees them
  c=mix(c,c*vec3(1.03,1.0,0.96),smoothstep(0.45,1.0,l));
  c=mix(c,c*vec3(0.92,0.98,1.08+0.10*uNight),1.0-smoothstep(0.0,0.3,l));
  c*=1.0-r2*uVignette;
  c+=uTint*r2*2.4;
  c=toSRGB(clamp(c,0.0,1.0));
  c+=(rnd(vUv*vec2(1920.0,1080.0)+fract(uTime)*91.7)-0.5)*uGrain;
  gl_FragColor=vec4(c,1.0);
}`,
};

/** Replaces one piece of a three.js shader chunk, and says so loudly if a new version of the library no longer has it. */
function swapInChunk(name, from, to) {
  const source = THREE.ShaderChunk[name];
  if (!source.includes(from)) throw new Error(`gfx: three.js's ${name} has changed; the game's lighting needs a new look`);
  THREE.ShaderChunk[name] = source.replace(from, to);
}

/**
 * The places where three.js's own lighting of the models (the helicopter, drones, vehicles) is kept as the game
 * was tuned. Call once, before any material is made.
 */
function keepTunedLights() {
  keepPaintBrightness();
  // The hemisphere light is the fill light of the matt paint only. three.js would also mirror it in every surface
  // as a sky of its own: on dark paint and on the glass that shine is brighter than the paint itself.
  swapInChunk('lights_fragment_begin',
    'vec3 radiance = getIndirectLightRadiance( reflect( - geometryViewDir, radianceNormal ), radianceNormal, material.roughness );',
    'vec3 radiance = vec3( 0.0 );');
  // A blast's light fades evenly to nothing at its range. three.js's physical falloff (one over the distance to a
  // power) would leave it dark a few metres from the blast, on a light whose strength was set for the other rule.
  const head = 'float getDistanceAttenuation( const in float lightDistance, const in float cutoffDistance, const in float decayExponent ) {';
  swapInChunk('lights_pars_begin', head, /* glsl */`${head}
	if ( cutoffDistance > 0.0 && decayExponent > 0.0 ) return pow( saturate( 1.0 - lightDistance / cutoffDistance ), decayExponent );
	return 1.0;
}
float physicalDistanceAttenuation( const in float lightDistance, const in float cutoffDistance, const in float decayExponent ) {`);
}

/**
 * The paint scatters all the light that falls on it, and its shine comes on top. three.js would first take away
 * the share the surface mirrors (and give some back as a brighter shine): a few percent darker paint, most at noon.
 */
function keepPaintBrightness() {
  const chunk = 'lights_physical_pars_fragment';
  swapInChunk(chunk, 'reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );', 'reflectedLight.directDiffuse += irradiance * diffuseBRDF;');
  swapInChunk(chunk, 'vec3 diffuse = irradiance * BRDF_Lambert( material.diffuseContribution ) * ( 1.0 - singleScattering - multiScattering );',
    'vec3 diffuse = irradiance * BRDF_Lambert( material.diffuseContribution );');
  swapInChunk(chunk, 'reflectedLight.directSpecular += irradiance * specularBRDF * material.multiScatteringCompensation;',
    'reflectedLight.directSpecular += irradiance * specularBRDF;');
}

/**
 * The canvas's WebGL 2 context, without an alpha channel. three.js would ask for one with alpha whatever it is told,
 * and the browser then has to blend the canvas with the page behind it; the game's picture is opaque. Null where
 * there is no WebGL 2: three.js then tries itself and reports the failure.
 */
function opaqueContext(canvas) {
  if (typeof canvas.getContext !== 'function') return null;
  return canvas.getContext('webgl2', { alpha: false, antialias: false, depth: true, stencil: false, powerPreference: 'high-performance' });
}

/** True where the browser says its WebGL is a software one (SwiftShader, llvmpipe): no phone, and never fast. */
function drawnByProcessor(gl) {
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '');
  return /swiftshader|llvmpipe|software|softpipe/i.test(name);
}

let lookKept = false;
/**
 * Makes every swap of three.js's shader text that keeps the game's look, once: the lighting ones for good, and the
 * bloom's and the anti-aliasing's on a throw-away pass, so that a version of the library without one of those
 * texts stops the game at start-up on any quality, and not when a player first picks High.
 */
export function keepLook() {
  if (lookKept) return;
  keepTunedLights();
  makeBloom().dispose();
  makeFxaa().dispose();
  lookKept = true;
}

/** `options.context` hands in a ready WebGL 2 context (a test renderer may). */
export function initGfx(canvas, options = {}) {
  installHaze();
  keepLook();
  const context = options.context || opaqueContext(canvas) || undefined;
  const renderer = new THREE.WebGLRenderer({ canvas, context, antialias: false, powerPreference: 'high-performance' });
  renderer.autoClear = true;
  // the grade pass makes sRGB for the screen; three.js must not do it a second time
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  gfx.renderer = renderer;
  // the scene is drawn into a half-float picture, which a browser allows with either of these extensions
  gfx.hdr = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');
  gfx.deviceRatio = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
  gfx.software = drawnByProcessor(renderer.getContext());
  gfx.scene = new THREE.Scene();
  gfx.scene.fog = new THREE.FogExp2(0x000000, 0.00001);   // only switches the haze chunks on (env.js: installHaze)
  gfx.camera = new THREE.PerspectiveCamera(BASE_FOV, 1, NEAR_M, FAR_M);
  gfx.scene.add(gfx.camera);
  gfx.sunLight = new THREE.DirectionalLight(0xffffff, LIGHT_UNITS);
  gfx.scene.add(gfx.sunLight, gfx.sunLight.target);
  gfx.hemi = new THREE.HemisphereLight(0xffffff, 0x000000, LIGHT_UNITS);
  gfx.scene.add(gfx.hemi);
  if (typeof addEventListener === 'function') addEventListener('resize', resize);
  return gfx;
}

/** One piece of an add-on's shader text swapped for another; loud if a new version of the library no longer has it. */
function swapInShader(source, from, to, what) {
  if (!source.includes(from)) throw new Error(`gfx: three.js's ${what} has changed; the game's picture needs a new look`);
  return source.replace(from, to);
}

/**
 * The blur of one level of the bloom, as the game was tuned (three.js r128's): taps one texel apart out to
 * `radius` - 1, weighted by a bell as wide as the radius, the weights summing to one. The pass's own blur is a
 * wider and softer bell, which turns the tight glow round a lamp into a broad haze.
 */
function tuneBlur(material, radius) {
  const uniforms = material.uniforms;
  if (!uniforms.gaussianOffsets || !uniforms.gaussianWeights || !uniforms.centerWeight || !material.defines.KERNEL_PAIRS) {
    throw new Error("gfx: three.js's bloom blur has changed; the game's picture needs a new look");
  }
  const bell = x => Math.exp(-0.5 * x * x / (radius * radius));
  const offsets = [], weights = [];
  let sum = bell(0);
  for (let x = 1; x < radius; x++) {
    offsets.push(x);
    weights.push(bell(x));
    sum += 2 * bell(x);
  }
  material.defines.KERNEL_PAIRS = offsets.length;
  uniforms.centerWeight.value = bell(0) / sum;
  uniforms.gaussianOffsets.value = offsets;
  uniforms.gaussianWeights.value = weights.map(weight => weight / sum);
  material.needsUpdate = true;
}

function makeBloom() {
  const bloom = new THREE.UnrealBloomPass(new THREE.Vector2(256, 256), BLOOM_STRENGTH, BLOOM_RADIUS, BLOOM_THRESHOLD);
  // nothing is swapped here: BLOOM_STRENGTH was worked out for this line of the pass, so check it is still there
  swapInShader(bloom.compositeMaterial.fragmentShader, 'vec3 bloom = 3.0 * bloomStrength * (', '', 'bloom composite');
  bloom.separableBlurMaterials.forEach((material, level) => tuneBlur(material, BLOOM_BLUR_RADII[level]));
  // what is bright enough to bloom is judged with the weights the threshold was tuned with; the pass's own count
  // red for less, and a warm lamp just over the threshold would lose its glow
  const bright = bloom.materialHighPassFilter;
  bright.fragmentShader = swapInShader(bright.fragmentShader, 'float v = luminance( texel.xyz );',
    'float v = dot( texel.xyz, vec3( 0.299, 0.587, 0.114 ) );', 'bloom high-pass shader');
  return bloom;
}

/** The anti-aliasing pass with the thresholds the game was tuned with: it smooths edges and leaves the film grain,
 * the stars and the fine ground alone. The shader's own are lower and soften the whole picture. */
function makeFxaa() {
  let fragment = THREE.FXAAShader.fragmentShader;
  fragment = swapInShader(fragment, 'float _ContrastThreshold = 0.0312;', `float _ContrastThreshold = ${FXAA_MIN_CONTRAST};`, 'FXAA shader');
  fragment = swapInShader(fragment, 'float _RelativeThreshold = 0.063;', `float _RelativeThreshold = ${FXAA_RELATIVE_CONTRAST};`, 'FXAA shader');
  fragment = swapInShader(fragment, 'float _SubpixelBlending = 1.0;', `float _SubpixelBlending = ${FXAA_SUBPIXEL};`, 'FXAA shader');
  return new THREE.ShaderPass({ ...THREE.FXAAShader, fragmentShader: fragment });
}

/**
 * The chain, built once with every pass in it. A pass that the level in use does not want is switched off, never
 * taken out: nothing is compiled or built again in flight.
 */
function buildComposer() {
  const { renderer, scene, camera } = gfx;
  // three.js gives a render target a 24-bit depth buffer, which a view that reaches 240 km needs
  const type = gfx.hdr ? THREE.HalfFloatType : THREE.UnsignedByteType;
  const target = new THREE.WebGLRenderTarget(4, 4, { type, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  const composer = new THREE.EffectComposer(renderer, target);
  composer.setPixelRatio(1); // resize() hands it the buffer size in device pixels
  composer.addPass(new THREE.RenderPass(scene, camera));
  // only light brighter than white blooms, and an 8-bit picture holds none: without HDR there is nothing to do
  gfx.bloom = gfx.hdr ? makeBloom() : null;
  if (gfx.bloom) composer.addPass(gfx.bloom);
  gfx.grade = new THREE.ShaderPass(GRADE_SHADER);
  composer.addPass(gfx.grade);
  gfx.fxaa = makeFxaa();
  composer.addPass(gfx.fxaa);
  gfx.composer = composer;
}

/** The bloom's eleven pictures are not kept while it is off. three.js makes them again when they are next drawn into. */
function freeBloomPictures() {
  const bloom = gfx.bloom;
  bloom.renderTargetBright.dispose();
  for (const target of bloom.renderTargetsHorizontal) target.dispose();
  for (const target of bloom.renderTargetsVertical) target.dispose();
}

/**
 * The levers of the picture that can move in flight: { ratio: pixels drawn for each CSS pixel along a side (never
 * more than the screen has), bloom, fxaa }. Call between two frames. A change of ratio makes the chain's pictures
 * again at the new size; the passes are only switched.
 */
export function setPicture(picture) {
  const first = !gfx.composer;
  if (first) buildComposer();
  const ratio = Math.min(gfx.deviceRatio, picture.ratio);
  const bloom = !!picture.bloom && !!gfx.bloom;
  if (gfx.bloom && gfx.bloom.enabled && !bloom) freeBloomPictures();
  if (gfx.bloom) gfx.bloom.enabled = bloom;
  gfx.fxaa.enabled = !!picture.fxaa;
  if (!first && ratio === gfx.dpr) return;
  gfx.dpr = ratio;
  gfx.renderer.setPixelRatio(ratio);
  resize();
}

/**
 * Runs `draw` (which draws a frame) with every pass switched on, whatever the level wants. Done once behind the
 * loading screen, it gives each pass its shaders before the first frame anyone sees: a pass switched on later in
 * flight then costs nothing but its own work.
 */
export function withEveryPass(draw) {
  const bloomOn = gfx.bloom && gfx.bloom.enabled, fxaaOn = gfx.fxaa.enabled;
  if (gfx.bloom) gfx.bloom.enabled = true;
  gfx.fxaa.enabled = true;
  draw();
  gfx.fxaa.enabled = fxaaOn;
  if (gfx.bloom && !bloomOn) {
    gfx.bloom.enabled = false;
    freeBloomPictures();
  }
}

/**
 * The picture as one of two fixed kinds, for the scripts that draw pictures (tests/harness): 'high' is bloom, FXAA
 * and full pixel density, 'low' neither and close to one device pixel per CSS pixel. The game itself sets a level
 * (game/quality.js), of which there are more.
 */
export function applyQuality(quality) {
  gfx.quality = quality;
  setPicture(quality === 'high' ? { ratio: IS_TOUCH ? 1.5 : 2, bloom: true, fxaa: true } : { ratio: 1.1, bloom: false, fxaa: false });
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
  gfx.grade.uniforms.uBalance.value.set(env.balance.r, env.balance.g, env.balance.b, env.saturation);
  gfx.composer.render();
}

/** Pixels on screen per world unit at one unit of distance: sizes point sprites. */
export function pixelScale() {
  return gfx.renderer.domElement.height / (2 * Math.tan(gfx.camera.fov * Math.PI / 360));
}

export { BASE_FOV };
