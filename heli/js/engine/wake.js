// What things leave on the water, drawn as flat patches lying on it: the rings running out from a splash, the foam
// where something blew up or went in, the wake behind a boat under way. The water's own look is water.js's; these
// are laid over it afterwards, and only where there is something: a pool of quads, each written once when it is
// made and grown and faded in the vertex shader from its age (the wakes alone are written again every frame, to
// follow their boats).
import { THREE } from './three.js';
import { gfx } from './gfx.js';
import { ENV_GLSL, envUniform } from './env.js';
import { textures } from './textures.js';
import { waterUniforms } from './water.js';

const WAKE_SLOTS = 12;                 // boats under way at once
const MARK_SLOTS = 116;                // rings and foam at once: the oldest gives way
const COUNT = WAKE_SLOTS + MARK_SLOTS;
const STRIDE = 12;                     // floats a patch: three vec4 (m0..m2)
const ORDER = 2;                       // over the ground, under the rotor's disc, the smoke and the fire
const LIFT_M = 0.1;                    // the patches lie this far above the water, and are drawn a little nearer still
const RING = 0, FOAM = 1, WAKE = 2;
const WAKE_SPREAD = 0.36;              // a wake's arms open at 19.5 degrees to either side, whatever the speed (Kelvin)
const WAKE_LASTS_S = 6.5;              // a wake is as long as the boat runs in this time
const WAKE_FROM_MS = 1.5;              // a boat slower than this leaves none
const WAKE_FULL_MS = 11;               // and from this speed it is as white as it gets
const STERN_M = 2.5;                   // the wake starts this far behind a boat's middle

/**
 *   m0 = the middle x y z (y: the water there), the time it was made
 *   m1 = half its size when made (m), how fast that grows (m/s), how long it lasts (s), what it is
 *   m2 = the way it points (a wake: the boat's bow) x z, how strong 0..1, a wake's length (m)
 */
const VERTEX = /* glsl */`
attribute vec4 m0;attribute vec4 m1;attribute vec4 m2;
uniform float uNow;
uniform vec2 uWaveFrom;
varying vec2 vQ;varying vec3 vSet;varying vec3 vWorld;varying vec2 vGrain;
void main(){
  float age=uNow-m0.w;
  float k=age/max(m1.z,0.001);
  float reach=m1.x+m1.y*age;
  vec2 off=position.xy*reach;
  // (a wake lies astern: as wide as its arms open over its length)
  if(m1.w>1.5)off=vec2(position.x*m2.w*${WAKE_SPREAD.toFixed(3)},(position.y-1.0)*0.5*m2.w);
  vec2 ahead=m2.xy;
  vec2 at=m0.xz+vec2(-ahead.y,ahead.x)*off.x+ahead*off.y;
  vWorld=vec3(at.x,m0.y+${LIFT_M.toFixed(2)},at.y);
  vQ=position.xy;
  vSet=vec3(k,m1.w,m2.z);
  vGrain=(at-uWaveFrom)/17.0;
  gl_Position=(age<0.0||k>=1.0)?vec4(2.0,2.0,2.0,1.0):projectionMatrix*viewMatrix*vec4(vWorld,1.0);
}`;

const FRAGMENT = /* glsl */`
precision highp float;
${ENV_GLSL}
uniform sampler2D tDetail;
varying vec2 vQ;varying vec3 vSet;varying vec3 vWorld;varying vec2 vGrain;
void main(){
  vec4 look=texture2D(tDetail,vGrain);
  float grain=look.r*0.55+look.a*0.45;
  float k=vSet.x,left=1.0-k;
  float d=length(vQ);
  float foam=0.0,lines=0.0;
  if(vSet.y<0.5){
    // rings: three crests running out, the outermost the strongest, each a thin light line; foam where it went in
    float rim=1.0-smoothstep(0.90,1.0,d);
    float crest=cos((d-0.93)*22.0);
    lines=smoothstep(0.55,1.0,crest)*smoothstep(0.12,0.85,d)*rim*left*left;
    foam=(1.0-smoothstep(0.0,0.30+0.25*k,d))*left*left*left*1.3;
  }else if(vSet.y<1.5){
    foam=(1.0-smoothstep(0.35,1.0,d+0.25*(look.g-0.5)))*left*(0.55+0.6*left);
  }else{
    // a wake: 0 at the stern, 1 where it ends; two arms of broken water opening astern, feathered on their
    // outer side, and the churned water of the screw between them
    float t=(1.0-vQ.y)*0.5;
    float x=abs(vQ.x);
    float away=1.0-t;
    float arm=(x-t*0.90)/(0.03+0.10*t);
    float feather=0.5+look.g;
    float mid=x/(0.05+0.17*t);
    foam=max(exp(-arm*arm*(arm>0.0?2.2:0.6))*away*(1.0-smoothstep(0.45,0.85,t))*feather*0.62,exp(-mid*mid)*away*away*(0.75+0.7*look.b)*1.15)*smoothstep(0.0,0.03,t);
  }
  // foam is lace: it holds together only where there is much of it
  foam=smoothstep(0.25,0.75,foam*vSet.z*1.15-(1.0-clamp((grain-0.5)*2.5+0.5,0.0,1.0))*0.7+0.1);
  float a=max(foam*0.92,lines*vSet.z*(0.35+0.3*grain));
  if(a<0.004)discard;
  vec3 col=vec3(0.86)*(AMB_SKY*1.6+SUN_COL*0.6);
  gl_FragColor=vec4(applyHaze(col,vWorld),a*(1.0-hazeAmount(vWorld)));
}`;

let pool = null;
let now = 0;
let head = 0;            // the next ring or foam slot
let wakes = 0;           // wakes asked for this frame
let wakesDrawn = 0;      // and how many slots held one last frame
let until = 0;           // nothing but wakes is left to see after this time
let dirty = false;

/** Builds the pool (once). */
export function initWake() {
  if (pool) return;
  const data = new Float32Array(COUNT * STRIDE);
  const buffer = new THREE.InstancedInterleavedBuffer(data, STRIDE, 1);
  buffer.setUsage(THREE.DynamicDrawUsage);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setIndex([0, 1, 2, 2, 1, 3]);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
  ['m0', 'm1', 'm2'].forEach((name, i) => geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(buffer, 4, i * 4)));
  geometry.instanceCount = COUNT;
  const material = new THREE.ShaderMaterial({
    uniforms: { uNow: { value: 0 }, uEnv: envUniform(), tDetail: { value: textures.detail }, uWaveFrom: waterUniforms.uWaveFrom },
    vertexShader: VERTEX, fragmentShader: FRAGMENT,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    // (lying on the water, they are drawn as if a little nearer, or the two would fight for the pixel)
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = ORDER;
  mesh.visible = false;
  gfx.scene.add(mesh);
  pool = { data, buffer, mesh };
}

function write(slot, x, y, z, born, half, grow, life, kind, aheadX, aheadZ, strength, length) {
  const d = pool.data, j = slot * STRIDE;
  d[j] = x; d[j + 1] = y; d[j + 2] = z; d[j + 3] = born;
  d[j + 4] = half; d[j + 5] = grow; d[j + 6] = life; d[j + 7] = kind;
  d[j + 8] = aheadX; d[j + 9] = aheadZ; d[j + 10] = strength; d[j + 11] = length;
  dirty = true;
}

function mark(x, y, z, half, grow, life, kind, strength, delay = 0) {
  if (!pool) return;
  const slot = WAKE_SLOTS + head;
  head = head + 1 === MARK_SLOTS ? 0 : head + 1;
  write(slot, x, y, z, now + delay, half, grow, life, kind, 0, 1, strength, 0);
  until = Math.max(until, now + delay + life);
}

/**
 * Something went into the water at x z (y: the water there): rings run out from it and foam is left where it went
 * in. sizeM is the splash's own size: under 1 for a bullet, some metres for a rocket or a wreck.
 */
export function splashMark(x, y, z, sizeM) {
  const size = Math.max(0.3, sizeM);
  const lasts = 1.4 + Math.min(4.5, size * 0.45);
  mark(x, y, z, size * 0.9, 1.6 + size * 0.75, lasts, RING, Math.min(1, 0.55 + size * 0.12));
  if (size >= 2) {
    // a blast: a second set of rings after the first, and a patch of foam that outlasts both
    mark(x, y, z, size * 0.5, 1.4 + size * 0.6, lasts * 1.25, RING, 0.8, lasts * 0.22);
    mark(x, y, z, size * 0.75, size * 0.07, 6 + Math.min(12, size * 1.2), FOAM, 1);
  }
}

/**
 * A boat under way, every frame it is drawn: x z its middle, y the water, yaw its heading, speedMs how fast. The
 * wake is as long as the boat is fast.
 */
export function boatWake(x, y, z, yaw, speedMs) {
  if (!pool || speedMs < WAKE_FROM_MS || wakes >= WAKE_SLOTS) return;
  const aheadX = Math.sin(yaw), aheadZ = -Math.cos(yaw);
  const strength = Math.min(1, (speedMs - WAKE_FROM_MS) / (WAKE_FULL_MS - WAKE_FROM_MS));
  write(wakes++, x - aheadX * STERN_M, y, z - aheadZ * STERN_M, now, 0, 0, 1e9, WAKE, aheadX, aheadZ, 0.35 + 0.65 * strength, speedMs * WAKE_LASTS_S);
}

/** Every frame, after the boats have been drawn (boatWake). dt is the simulated time that passed. */
export function updateWake(dt) {
  if (!pool) return;
  // the slots that held a wake last frame and hold none now are emptied
  for (let slot = wakes; slot < wakesDrawn; slot++) write(slot, 0, 0, 0, 0, 0, 0, 0, WAKE, 0, 1, 0, 0);
  wakesDrawn = wakes;
  wakes = 0;
  now += dt;
  pool.mesh.material.uniforms.uNow.value = now;
  pool.mesh.visible = wakesDrawn > 0 || now < until;
  if (dirty) {
    pool.buffer.needsUpdate = true;
    dirty = false;
  }
}

/** Smooths the water over: a new mission, or a jump back in time. */
export function clearWake() {
  if (!pool) return;
  pool.data.fill(0);
  head = 0;
  wakes = 0;
  wakesDrawn = 0;
  now = 0;
  until = 0;
  dirty = true;
  pool.mesh.visible = false;
}

/** For the tests: how many patches are to be seen now. */
export function wakeCount() {
  if (!pool) return 0;
  let count = 0;
  for (let slot = 0; slot < COUNT; slot++) {
    const j = slot * STRIDE, age = now - pool.data[j + 3], life = pool.data[j + 6];
    if (life > 0 && age >= 0 && age < life) count++;
  }
  return count;
}
