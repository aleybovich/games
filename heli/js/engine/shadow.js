// The sun's shadows: one depth picture of what stands near the camera (the helicopter, trees, buildings, the
// bases and landmarks), drawn from the sun by three.js's own shadow pass. three.js's materials (the models) read
// it the library's way; the game's own shaders (ground, scenery, roads) read the same picture through SHADOW_GLSL.
// The picture covers a circle of ground ahead of the camera and moves in whole texels (model/shadow-fit.js).
// The ground itself throws no shadow: it only takes them.
import { THREE } from './three.js';
import { gfx } from './gfx.js';
import { env } from './env.js';
import { fitShadowBox, shadowLengthM } from '../model/shadow-fit.js';

const FOCUS_AHEAD = 0.36;             // the circle's middle lies this share of its diameter ahead of the camera
const FADE_FROM = 0.80;               // shadows fade out over the last fifth of the circle's radius
const LONGEST_SHADOW_M = 320;         // a shadow longer than this is not worth drawing its caster for
const MODEL_BIAS = -0.00004;          // three.js's bias, in shares of the box's depth; and how far it lifts a point off its face
const MODEL_NORMAL_BIAS_TEXELS = 1.4;

const box = { x: 0, y: 0, z: 0, halfW: 1, halfH: 1, towardM: 1, awayM: 1, texelW: 1, texelH: 1 };
const forward = new THREE.Vector3();
const state = { mapSize: 0, rangeM: 0, soft: false, map: null, live: false, old: null };
const oldMatrix = new THREE.Matrix4();           // the matrix that goes with state.old

/** The uniforms of SHADOW_GLSL, shared by reference: `{ ...shadowUniforms }` in a material's own. */
export const shadowUniforms = {
  tShadow: { value: null },
  uShadowMatrix: { value: new THREE.Matrix4() },
  uShadowAt: { value: new THREE.Vector4(0, 0, 1, 0) },
  uShadowLook: { value: new THREE.Vector4(1, 0, 1, 0) },
};

/**
 * GLSL for a fragment shader: sunShadow() says how much of the sun reaches a point (1 in the open, 0 in shadow).
 * `liftTexels` moves the point off its own surface along `n` and `biasM` toward the sun, so a face does not shade
 * itself; `cover` comes back as how far the answer can be trusted (0 outside the circle or with shadows off).
 */
export const SHADOW_GLSL = /* glsl */`
uniform sampler2DShadow tShadow;
uniform mat4 uShadowMatrix;
uniform vec4 uShadowAt;      // the circle of ground that has shadows: middle x, z, radius; w: their strength (0: none)
uniform vec4 uShadowLook;    // x: one texel of the picture, y: 1 for soft edges (four looks, not one), z: metres a texel, w: depth a metre
float sunShadow(vec3 wp,vec3 n,float liftTexels,float biasM,out float cover){
  cover=0.0;
  if(uShadowAt.w<=0.0)return 1.0;
  float d=length(wp.xz-uShadowAt.xy)/uShadowAt.z;
  if(d>=1.0)return 1.0;
  vec3 sc=(uShadowMatrix*vec4(wp+n*(liftTexels*uShadowLook.z),1.0)).xyz;
  if(sc.x<=0.0||sc.x>=1.0||sc.y<=0.0||sc.y>=1.0||sc.z>=1.0)return 1.0;
  sc.z-=biasM*uShadowLook.w;
  float t=uShadowLook.x;
  float lit;
  if(uShadowLook.y>0.5){
    lit=(texture(tShadow,vec3(sc.xy+vec2(-0.9,-0.35)*t,sc.z))+texture(tShadow,vec3(sc.xy+vec2(0.35,-0.9)*t,sc.z))
      +texture(tShadow,vec3(sc.xy+vec2(0.9,0.35)*t,sc.z))+texture(tShadow,vec3(sc.xy+vec2(-0.35,0.9)*t,sc.z)))*0.25;
  }else{
    lit=texture(tShadow,vec3(sc.xy,sc.z));
  }
  cover=(1.0-smoothstep(${FADE_FROM.toFixed(2)},1.0,d))*uShadowAt.w;
  return mix(1.0,lit,cover);
}
`;

/** Switches three.js's shadow pass on for the sun. Call once, after initGfx and before any material is drawn. */
export function initShadows(map) {
  state.map = map;
  gfx.renderer.shadowMap.enabled = true;
  gfx.renderer.shadowMap.type = THREE.PCFShadowMap;
  const light = gfx.sunLight;
  light.castShadow = true;
  // the picture is drawn only while there is a sun and the level asks for shadows (updateShadows)
  light.shadow.autoUpdate = false;
  light.shadow.intensity = 0;
  light.shadow.bias = MODEL_BIAS;
}

function free(map) {
  map.depthTexture.dispose();
  map.dispose();
}

/**
 * How good the shadows are: { mapSize: texels a side (0: no shadows), rangeM: the circle's diameter, soft: four
 * looks at the picture for each pixel instead of one }. The governor (model/governor.js) steps through these.
 */
export function setShadows(level) {
  const light = gfx.sunLight;
  const size = level.mapSize || 0;
  if (size !== state.mapSize && light.shadow.map) {
    // three.js makes the picture again at the new size in the next frame that draws it, a moment before its own
    // materials read it. The game's shaders are set before that frame is drawn: so that nothing is without
    // shadows for that one frame, they read the old picture once more, with the matrix that goes with it
    // (updateShadows lets go of it once the new one has been drawn)
    if (size > 0 && state.live && !state.old) {
      state.old = light.shadow.map;
      shadowUniforms.uShadowMatrix.value = oldMatrix.copy(light.shadow.matrix);
    } else {
      // no shadows wanted, or none shown; or a second change in the very next frame (only a test does that):
      // nothing is read until the new picture is there
      if (state.old) free(state.old);
      state.old = null;
      free(light.shadow.map);
      shadowUniforms.tShadow.value = null;
      shadowUniforms.uShadowAt.value.w = 0;
    }
    light.shadow.map = null;
  }
  state.mapSize = size;
  state.rangeM = size > 0 ? level.rangeM : 0;
  state.soft = !!level.soft;
  if (size > 0) light.shadow.mapSize.set(size, size);
}

/**
 * The circle of ground that has shadows now, for whoever decides what is drawn into the picture (scenery.js):
 * live (false: no shadows at all), its middle x, z and radius, and the level direction toward the sun.
 */
export const shadowArea = { live: false, x: 0, z: 0, radiusM: 0, sunX: 0, sunZ: 0 };

/** True when a thing `heightM` tall, somewhere within `reachM` of (x, z), can shade the circle. */
export function shadesArea(x, z, reachM, heightM) {
  if (!shadowArea.live) return false;
  // its shadow runs from it away from the sun: the circle, drawn out toward the sun by the shadow's length
  const length = shadowLengthM(env.sunDir.y, heightM, LONGEST_SHADOW_M);
  const dx = x - shadowArea.x, dz = z - shadowArea.z;
  const along = Math.max(0, Math.min(length, dx * shadowArea.sunX + dz * shadowArea.sunZ));
  return Math.hypot(dx - shadowArea.sunX * along, dz - shadowArea.sunZ * along) < shadowArea.radiusM + reachM;
}

/** Every frame, after the camera and the lights are placed: fits the picture to the ground ahead of the camera. */
export function updateShadows() {
  const light = gfx.sunLight, shadow = light.shadow;
  const live = state.mapSize > 0 && env.sunUp;
  state.live = live;
  shadow.autoUpdate = live;
  shadow.intensity = live ? 1 : 0;
  const at = shadowUniforms.uShadowAt.value;
  shadowArea.live = live;
  if (!live) {
    at.w = 0;
    if (state.old) { free(state.old); state.old = null; shadowUniforms.tShadow.value = null; }
    return;
  }
  const camera = gfx.camera, eye = camera.position;
  camera.getWorldDirection(forward);
  const ahead = state.rangeM * FOCUS_AHEAD;
  const fx = eye.x + forward.x * ahead, fz = eye.z + forward.z * ahead;
  // a camera that is nowhere for a frame (a frame of no length can do that) leaves the picture where it was
  if (!Number.isFinite(fx + fz)) return;
  fitShadowBox(box, env.sunDir, fx, state.map.heightAt(fx, fz), fz, state.rangeM, state.mapSize);
  light.target.position.set(box.x, box.y, box.z);
  light.position.set(box.x + env.sunDir.x * box.towardM, box.y + env.sunDir.y * box.towardM, box.z + env.sunDir.z * box.towardM);
  const lens = shadow.camera;
  if (lens.right !== box.halfW || lens.top !== box.halfH || lens.far !== box.towardM + box.awayM) {
    lens.left = -box.halfW; lens.right = box.halfW; lens.top = box.halfH; lens.bottom = -box.halfH;
    lens.near = 0; lens.far = box.towardM + box.awayM;
    lens.updateProjectionMatrix();
  }
  shadow.normalBias = MODEL_NORMAL_BIAS_TEXELS * box.texelW;
  const level = Math.hypot(env.sunDir.x, env.sunDir.z) || 1;
  shadowArea.x = fx; shadowArea.z = fz; shadowArea.radiusM = state.rangeM / 2;
  shadowArea.sunX = env.sunDir.x / level; shadowArea.sunZ = env.sunDir.z / level;
  if (state.old) {
    // the picture of the new size is made and drawn in the frame about to be drawn: the game's shaders keep what
    // they had (the old picture, its matrix, its circle) for this one frame
    if (!shadow.map) return;
    free(state.old);
    state.old = null;
  }
  // until three.js has made the picture (the first frame) there is nothing to read
  at.set(fx, fz, state.rangeM / 2, shadow.map ? 1 : 0);
  shadowUniforms.uShadowLook.value.set(1 / state.mapSize, state.soft ? 1 : 0, box.texelW, 1 / (box.towardM + box.awayM));
  // three.js works the matrix out when it draws the picture, a moment before any material reads it
  shadowUniforms.uShadowMatrix.value = shadow.matrix;
  shadowUniforms.tShadow.value = shadow.map ? shadow.map.depthTexture : null;
}
