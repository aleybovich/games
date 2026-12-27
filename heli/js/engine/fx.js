// Everything that flashes, burns and smokes: tracers, missile motors and their trails, explosions in the air, on
// the ground and on water, flares, burning wrecks, the damaged helicopter's smoke and the rotor's dust.
// Three kinds of thing are drawn here: tracers (a pool of stretched quads flying from muzzle to target), glows
// (lamps that are placed again every frame: flare cores, motors, flashes) and, through particles.js, fire and smoke.
// Everything is pooled with a hard cap and the oldest is reused; nothing is allocated while the game runs.
import { THREE } from './three.js';
import { gfx, LIGHT_UNITS } from './gfx.js';
import { env, ENV_GLSL, envUniform } from './env.js';
import { FLARE } from '../model/config.js';
import { initWake, updateWake, clearWake, splashMark } from './wake.js';
import {
  initParticles, emitFire, emitSmoke, emitSmokeStreak, setSmokeLight, stepParticlesFromFx, clearParticles,
} from './particles.js';

/* ---------- numbers ---------- */
export const TRACER_COUNT = 256;
export const GLOW_COUNT = 192;
const FLASH_COUNT = 24;
const FLARE_COUNT = 48;
const DEBRIS_COUNT = 40;
const COLUMN_COUNT = 16;
const POP_COUNT = 8;
const IMPACT_COUNT = 64;
const TRAIL_COUNT = 64;

const TRACER_MS = 800;
const TRACER_LENGTH_M = 20;
const TRACER_HALF_WIDTH_M = 0.28;
const TRACERS_PER_S = 28;                // 70 rounds a second with a tracer every fourth is 17; a few more for the look
const MIN_TRACERS_PER_BURST = 3, MAX_TRACERS_PER_BURST = 4;
const BURST_GAP_DEFAULT_S = 0.15;       // until two bursts have been seen, assume this long between them
const BURST_GAP_MAX_S = 0.3;
const BURST_SCATTER = 0.004;            // how far apart a burst's lines end, as a share of the range
// Only the strongest channel goes far over 1: a colour with every channel high tone-maps to plain white.
const OWN_TRACER = [11, 1.9, 0.28];     // Soviet 12.7 mm tracer burns red-orange
const ENEMY_TRACER = [2.4, 10, 3.4];    // what comes up at the helicopter is drawn green-white, so the two never mix
const SURFACE_NEAR_M = 4;               // a burst ending this close to the ground or water kicks it up

const GRAVITY_MS2 = 9.81;
const FLARE_DRAG_PER_S = 0.9;           // a flare thrown at 40 m/s is down to a slow fall in two seconds
const FLARE_GLOW_M = 4.8;
const FLARE_SMOKE_STEP_M = 3;
const FLARE_FADE_S = 0.6;
const TRAIL_STEP_M = 8;                 // a missile lays a new length of smoke every this far
const TRAIL_MAX_STEP_M = 30;
const TRAIL_JUMP_M = 120;               // further than this in one frame is a rewind, not flight: start the trail again
// how long each motor burns (s), how big its flame is (m) and how thick its smoke
const MOTOR = {
  r60: { burnS: 2.6, flameM: 5, smokeM: 2.1, lifeS: 5.5 },
  r60ru: { burnS: 2.6, flameM: 5, smokeM: 2.1, lifeS: 5.5 },
  shturm: { burnS: 2.2, flameM: 4.5, smokeM: 1.8, lifeS: 4.5, tailLamp: true },   // its tail lamp burns all the way: the launcher steers by it
  s8: { burnS: 0.9, flameM: 3.5, smokeM: 1.5, lifeS: 2.6 },
  samRadar: { burnS: 6, flameM: 8, smokeM: 3.2, lifeS: 8 },
  samIr: { burnS: 3.2, flameM: 5.5, smokeM: 2.3, lifeS: 6 },
};
const AFTER_BURN_ALPHA = 0.1;           // the thin haze a coasting missile still leaves, so it can be followed
const LIGHT_DECAY_PER_S = 7;
const WASH_MAX_AGL_M = 28;
const MIN_EXPLOSION_M = 2, MAX_EXPLOSION_M = 90;

/* ---------- shaders ---------- */
const NIGHT_GLOW = 0.2;                // by night the exposure is seven times up; lamps come down to keep their colour

const TRACER_VERTEX = /* glsl */`
attribute vec4 t0;attribute vec4 t1;attribute vec4 t2;
uniform float uNow;
${ENV_GLSL}
varying vec3 vColor;varying vec3 vQ;
const float HALF_WIDTH=${TRACER_HALF_WIDTH_M.toFixed(3)};
const float MIN_WIDTH=0.0030;         // never thinner than about two pixels, so the rope stays whole far off
void main(){
  float t=uNow-t0.w;
  float dist=length(t1.xyz);
  vec3 dir=t1.xyz/max(dist,0.001);
  float head=t1.w*t;
  float tail=head-t2.w;
  float dead=(t<0.0||tail>=dist||dist<0.01)?1.0:0.0;
  head=min(head,dist);
  tail=max(tail,0.0);
  vec4 va=viewMatrix*vec4(t0.xyz+dir*tail,1.0);
  vec4 vb=viewMatrix*vec4(t0.xyz+dir*head,1.0);
  float za=max(-va.z,0.5),zb=max(-vb.z,0.5);
  vec2 across=vb.xy/zb-va.xy/za;
  float seen=length(across);
  vec2 ax=seen>0.00001?across/seen:vec2(1.0,0.0);
  vec4 mv=position.x<0.0?va:vb;
  float w=max(HALF_WIDTH,-mv.z*MIN_WIDTH);
  mv.xy+=(ax*position.x+vec2(-ax.y,ax.x)*position.y)*w;
  float halfLength=seen*0.25*(za+zb)/w;
  vQ=vec3(position.x*(halfLength+1.0),position.y,halfLength);
  // the round burns out over the last tenth of its flight
  float burn=1.0-smoothstep(0.9,1.0,tail/max(dist,0.001));
  vColor=t2.rgb*max(HALF_WIDTH/w,0.4)*burn*(1.0-hazeAmount(t0.xyz+dir*head))*mix(1.0,NIGHT_GLOW,NIGHT);
  gl_Position=dead>0.5?vec4(2.0,2.0,2.0,1.0):projectionMatrix*mv;
}`;
const TRACER_FRAGMENT = /* glsl */`
varying vec3 vColor;varying vec3 vQ;
void main(){
  float cx=sign(vQ.x)*max(abs(vQ.x)-vQ.z,0.0);
  float d2=cx*cx+vQ.y*vQ.y;
  if(d2>=1.0)discard;
  float along=clamp(vQ.x/(vQ.z+1.0)*0.5+0.5,0.0,1.0);
  float body=exp(-d2*4.0)-0.018;
  float peak=max(vColor.r,max(vColor.g,vColor.b));
  vec3 col=vColor*body+mix(vColor,vec3(peak),0.5)*exp(-d2*20.0)*0.5;
  gl_FragColor=vec4(col*(0.12+0.88*along*along),1.0);
}`;

const GLOW_VERTEX = /* glsl */`
attribute vec4 g0;attribute vec4 g1;
${ENV_GLSL}
varying vec3 vColor;varying vec2 vQ;
const float MIN_GLOW=0.011;           // a far lamp keeps a core of about a pixel and dims with distance instead
void main(){
  vec4 mv=viewMatrix*vec4(g0.xyz,1.0);
  float r=g0.w;
  float rr=max(r,-mv.z*MIN_GLOW);
  mv.xy+=position.xy*rr;
  vQ=position.xy;
  float small=r/max(rr,0.0001);
  vColor=g1.rgb*small*small*(1.0-hazeAmount(g0.xyz))*mix(1.0,NIGHT_GLOW,NIGHT);
  gl_Position=projectionMatrix*mv;
  // depth as if it stood half a radius nearer, so the ground does not slice a lamp that lies on it
  vec4 nearer=projectionMatrix*vec4(mv.xy,min(mv.z+r*0.5,max(mv.z,-1.5)),1.0);
  gl_Position.z=nearer.z/max(nearer.w,0.0001)*gl_Position.w;
}`;
const GLOW_FRAGMENT = /* glsl */`
varying vec3 vColor;varying vec2 vQ;
void main(){
  float d2=dot(vQ,vQ);
  if(d2>=1.0)discard;
  float core=exp(-d2*55.0);
  float halo=(exp(-d2*5.0)-0.0067)*0.022;
  gl_FragColor=vec4(vColor*(core+halo),1.0);
}`;

/* ---------- pools ---------- */
function slots(count, make) {
  const list = [];
  for (let i = 0; i < count; i++) list.push(make());
  return list;
}
/** A free slot, or else the one that has been in use longest. */
function claimSlot(list) {
  let oldest = list[0];
  for (let i = 0; i < list.length; i++) {
    const slot = list[i];
    if (!slot.on) return slot;
    if (slot.born < oldest.born) oldest = slot;
  }
  return oldest;
}

const flashes = slots(FLASH_COUNT, () => ({ on: false, born: 0, x: 0, y: 0, z: 0, life: 0, size: 0, grow: 0, r: 0, g: 0, b: 0 }));
const flares = slots(FLARE_COUNT, () => ({ on: false, born: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, t: 0, lx: 0, ly: 0, lz: 0 }));
const debris = slots(DEBRIS_COUNT, () => ({ on: false, born: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, t: 0, life: 0, size: 0, lx: 0, ly: 0, lz: 0 }));
const columns = slots(COLUMN_COUNT, () => ({ on: false, born: 0, x: 0, y: 0, z: 0, t: 0, life: 0, size: 0, burnS: 0 }));
const pops = slots(POP_COUNT, () => ({ on: false, born: 0, x: 0, y: 0, z: 0, t: 0, life: 0, size: 0, next: 0 }));
const impacts = slots(IMPACT_COUNT, () => ({ on: false, born: 0, x: 0, y: 0, z: 0, at: 0, kind: 0, big: false }));
const trails = slots(TRAIL_COUNT, () => ({ on: false, born: 0, id: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, lx: 0, ly: 0, lz: 0, motor: null, burning: false, fresh: false }));

const IMPACT_SPARKS = 1, IMPACT_DUST = 2, IMPACT_SPLASH = 3;

let tracers = null;         // { data, buffer, mesh, head, dirty }
let glows = null;           // { data, buffer, mesh, count }
let light = null;
let lightLevel = 0;
let clock = 0;
let map = null;
let lastOwnBurst = -1;
let ux = 0, uy = 1, uz = 0;  // the latest random direction (so none is allocated)

const random = Math.random;
const spread = (amount) => (random() * 2 - 1) * amount;
const between = (low, high) => low + random() * (high - low);
/** How many to emit this frame at `rate` a second: the whole part, and the rest as a chance. */
const howMany = (rate, dt) => Math.floor(rate * dt + random());

function randomDirection() {
  const y = random() * 2 - 1;
  const turn = random() * Math.PI * 2;
  const flat = Math.sqrt(1 - y * y);
  ux = Math.cos(turn) * flat;
  uy = y;
  uz = Math.sin(turn) * flat;
}
/** A random direction in the upper half, leaning up by `lift` (0: any, 1: mostly straight up). */
function randomUp(lift) {
  randomDirection();
  uy = Math.abs(uy) + lift;
  const length = Math.hypot(ux, uy, uz);
  ux /= length; uy /= length; uz /= length;
}

function instancedQuads(count, stride, names, material, order) {
  const data = new Float32Array(count * stride);
  const buffer = new THREE.InstancedInterleavedBuffer(data, stride, 1);
  buffer.setUsage(THREE.DynamicDrawUsage);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setIndex([0, 1, 2, 2, 1, 3]);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
  names.forEach((name, i) => geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(buffer, 4, i * 4)));
  geometry.instanceCount = count;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = order;
  gfx.scene.add(mesh);
  return { data, buffer, mesh, stride };
}

/**
 * Builds the pools and the blast light. `mapData` (model/mapdata.js) is optional: with it, a burst of gunfire that
 * ends on the ground or the water kicks up dust or a splash, and a flare that reaches the ground stays there.
 */
export function initFx(mapData = null) {
  if (tracers) { map = mapData || map; return; }
  map = mapData;
  initParticles();
  initWake();
  const additive = { blending: THREE.AdditiveBlending, transparent: true, depthWrite: false };
  tracers = instancedQuads(TRACER_COUNT, 12, ['t0', 't1', 't2'], new THREE.ShaderMaterial({
    uniforms: { uNow: { value: 0 }, uEnv: envUniform() },
    defines: { NIGHT_GLOW: NIGHT_GLOW.toFixed(3) },
    vertexShader: TRACER_VERTEX, fragmentShader: TRACER_FRAGMENT, ...additive,
  }), 13);
  tracers.head = 0;
  tracers.dirty = false;
  glows = instancedQuads(GLOW_COUNT, 8, ['g0', 'g1'], new THREE.ShaderMaterial({
    uniforms: { uEnv: envUniform() },
    defines: { NIGHT_GLOW: NIGHT_GLOW.toFixed(3) },
    vertexShader: GLOW_VERTEX, fragmentShader: GLOW_FRAGMENT, ...additive,
  }), 14);
  glows.count = 0;
  glows.mesh.visible = false;
  // one light for every blast: it jumps to the latest and dies away. Always in the scene, so no shader is rebuilt.
  light = new THREE.PointLight(0xffb070, 0, 600, 1.5);
  gfx.scene.add(light);
}

/** The shared light the blasts and flares drive (already in the scene). */
export function flashLight() {
  return light;
}

/* ---------- glows and flashes ---------- */
function addGlow(x, y, z, radius, r, g, b) {
  if (glows.count >= GLOW_COUNT) return;
  const d = glows.data;
  const j = glows.count * 8;
  glows.count++;
  d[j] = x; d[j + 1] = y; d[j + 2] = z; d[j + 3] = radius;
  d[j + 4] = r; d[j + 5] = g; d[j + 6] = b; d[j + 7] = 0;
}

/** A lamp that swells and dies in `life` seconds: the white heart of a blast, a muzzle or a launch. */
function flash(x, y, z, size, life, r, g, b, grow = 1) {
  const f = claimSlot(flashes);
  f.on = true; f.born = clock;
  f.x = x; f.y = y; f.z = z; f.size = size; f.life = life; f.grow = grow;
  f.r = r; f.g = g; f.b = b;
}

function blastLight(x, y, z, level, range) {
  if (level < lightLevel) return;
  lightLevel = level;
  light.position.set(x, y, z);
  light.distance = range;
  light.color.setRGB(1, 0.62, 0.3);
}

function updateFlashes() {
  for (let i = 0; i < FLASH_COUNT; i++) {
    const f = flashes[i];
    if (!f.on) continue;
    const k = (clock - f.born) / f.life;
    if (k >= 1) { f.on = false; continue; }
    const fade = (1 - k) * (1 - k);
    addGlow(f.x, f.y, f.z, f.size * (1 + f.grow * k), f.r * fade, f.g * fade, f.b * fade);
  }
}

/* ---------- tracers ---------- */
function addTracer(x, y, z, tx, ty, tz, headStartS, color, length) {
  const d = tracers.data;
  const j = tracers.head * 12;
  tracers.head = (tracers.head + 1) % TRACER_COUNT;
  tracers.dirty = true;
  d[j] = x; d[j + 1] = y; d[j + 2] = z; d[j + 3] = clock - headStartS;
  d[j + 4] = tx - x; d[j + 5] = ty - y; d[j + 6] = tz - z; d[j + 7] = TRACER_MS;
  d[j + 8] = color[0]; d[j + 9] = color[1]; d[j + 10] = color[2]; d[j + 11] = length;
}

/** The height of the water at x z, for what is laid on it (y: what the caller took it for, without a map). */
function waterAt(x, y, z) {
  return map ? map.heightAt(x, z) : y;
}

function surfaceKind(x, y, z) {
  if (!map) return 0;
  if (y - map.heightAt(x, z) > SURFACE_NEAR_M) return 0;
  return map.isWater(x, z) ? IMPACT_SPLASH : IMPACT_DUST;
}

/** One burst: a few tracers down slightly different lines, a muzzle flash, and what happens where they end. */
function gunBurst(e) {
  const own = e.from === -1, ours = own || e.from === -2;      // -2: the second helicopter's
  const dx = e.tx - e.x, dy = e.ty - e.y, dz = e.tz - e.z;
  const range = Math.hypot(dx, dy, dz);
  if (range < 1) return;
  // the tracers of one burst are spread over the time until the next, so a held trigger is an even stream
  let gap = BURST_GAP_DEFAULT_S;
  if (own) {
    if (lastOwnBurst >= 0 && clock - lastOwnBurst < BURST_GAP_MAX_S) gap = Math.max(0.03, clock - lastOwnBurst);
    lastOwnBurst = clock;
  }
  const scatter = range * BURST_SCATTER;
  const color = ours ? OWN_TRACER : ENEMY_TRACER;
  const count = Math.min(MAX_TRACERS_PER_BURST, Math.max(MIN_TRACERS_PER_BURST, Math.round(gap * TRACERS_PER_S)));
  for (let i = 0; i < count; i++) {
    const headStart = Math.min(gap * i / count, (range * 0.6) / TRACER_MS);
    addTracer(e.x, e.y, e.z, e.tx + spread(scatter), e.ty + spread(scatter), e.tz + spread(scatter), headStart, color, own ? TRACER_LENGTH_M : TRACER_LENGTH_M * 1.25);
  }
  const ax = dx / range, ay = dy / range, az = dz / range;
  const bore = ours ? 1 : 1.7;
  flash(e.x + ax * 0.6, e.y + ay * 0.6, e.z + az * 0.6, 1.5 * bore, 0.05, 16, 7.5, 2, 0.5);
  emitFire(e.x + ax, e.y + ay, e.z + az, ax * 40, ay * 40, az * 40, 0.8 * bore, 0.06, 12, 5, 1.2, 6, 6);
  if (!ours) emitSmoke(e.x, e.y + 0.5, e.z, ax * 6, ay * 6 + 1, az * 6, 1.6, 1.6, 0.6, 0.25, 2, 2.5, 0.6);
  const kind = e.hit ? IMPACT_SPARKS : surfaceKind(e.tx, e.ty, e.tz);
  if (!kind) return;
  const hit = claimSlot(impacts);
  hit.on = true; hit.born = clock;
  hit.x = e.tx; hit.y = e.ty; hit.z = e.tz;
  hit.at = clock + range / TRACER_MS;
  hit.kind = kind;
  hit.big = !own;
}

function strike(hit) {
  const { x, y, z } = hit;
  if (hit.kind === IMPACT_SPARKS) {
    flash(x, y, z, 2.2, 0.08, 30, 22, 10, 0.6);
    for (let i = 0; i < 7; i++) {
      randomDirection();
      const speed = between(12, 55);
      emitFire(x, y, z, ux * speed, uy * speed, uz * speed, between(0.16, 0.3), between(0.18, 0.5), 28, 17, 6, 2, 0, GRAVITY_MS2);
    }
    emitSmoke(x, y, z, spread(2), spread(2), spread(2), 1.2, 0.9, 0.35, 0.3, 1.5, 3, 0.5);
    return;
  }
  const splash = hit.kind === IMPACT_SPLASH;
  if (splash) splashMark(x, waterAt(x, y, z), z, hit.big ? 1.1 : 0.7);
  for (let i = 0; i < 4; i++) {
    randomUp(1.4);
    const speed = between(6, splash ? 20 : 13);
    emitSmoke(x + spread(1.5), y + 0.4, z + spread(1.5), ux * speed, uy * speed, uz * speed, between(0.8, 1.5), between(0.7, 1.5),
      splash ? 0.92 : 0.5, splash ? 0.6 : 0.5, 2.4, splash ? 2.2 : 3.4, splash ? -6 : -1.5, 0, splash ? 0 : 1);
  }
}

function updateImpacts() {
  for (let i = 0; i < IMPACT_COUNT; i++) {
    const hit = impacts[i];
    if (!hit.on || clock < hit.at) continue;
    hit.on = false;
    strike(hit);
  }
}

/* ---------- explosions ---------- */
function fireball(x, y, z, size, count, up) {
  for (let i = 0; i < count; i++) {
    if (up) randomUp(0.25); else randomDirection();
    const speed = size * between(0.5, 2.2);
    const from = size * between(0, 0.3);
    emitFire(x + ux * from, y + uy * from, z + uz * from, ux * speed, uy * speed + (up ? size * 0.5 : 0), uz * speed,
      size * between(0.75, 1.3), between(0.3, 0.75), between(8, 12), between(3, 4.6), between(0.6, 1.2), 3.4, size * 0.9);
  }
}

function sparks(x, y, z, count, speedLow, speedHigh, up) {
  for (let i = 0; i < count; i++) {
    if (up) randomUp(0.5); else randomDirection();
    const speed = between(speedLow, speedHigh);
    emitFire(x, y, z, ux * speed, uy * speed, uz * speed, between(0.2, 0.42), between(0.5, 1.5), 18, 7.5, 1.6, 1.1, 0, GRAVITY_MS2);
  }
}

/** Burning pieces thrown out on arcs, each trailing its own smoke. */
function throwDebris(x, y, z, count, speedLow, speedHigh, up) {
  for (let i = 0; i < count; i++) {
    if (up) randomUp(0.6); else randomDirection();
    const speed = between(speedLow, speedHigh);
    const piece = claimSlot(debris);
    piece.on = true; piece.born = clock;
    piece.x = piece.lx = x; piece.y = piece.ly = y; piece.z = piece.lz = z;
    piece.vx = ux * speed; piece.vy = uy * speed + 6; piece.vz = uz * speed;
    piece.t = 0; piece.life = between(1.3, 3); piece.size = between(0.6, 1.2);
  }
}

function startColumn(x, y, z, size, life, burnS) {
  const column = claimSlot(columns);
  column.on = true; column.born = clock;
  column.x = x; column.y = y; column.z = z;
  column.t = 0; column.life = life; column.size = size; column.burnS = burnS;
}

function explodeAir(x, y, z, size) {
  flash(x, y, z, size * 1.5, 0.09, 30, 24, 14, 1);
  flash(x, y, z, size * 6, 0.3, 1.2, 0.7, 0.28, 0.6);
  fireball(x, y, z, size, 12, false);
  sparks(x, y, z, Math.round(18 + size), 30, 120, false);
  // the smoke ball: born inside the fire, it glows first, then hangs and drifts on the wind
  for (let i = 0; i < 16; i++) {
    randomDirection();
    const speed = size * between(0.5, 1.9);
    const from = size * between(0.1, 0.4);
    emitSmoke(x + ux * from, y + uy * from, z + uz * from, ux * speed, uy * speed, uz * speed,
      size * between(0.8, 1.3), between(4, 7.5), between(0.05, 0.16), 0.8, 2.3, size * 0.22, between(0.8, 2.4), 1.3, 0, 2.6);
  }
  throwDebris(x, y, z, Math.round(3 + size * 0.2), 20, 60, false);
  blastLight(x, y, z, Math.min(12, 2 + size * 0.5), 250 + size * 40);
}

function explodeGround(x, y, z, size) {
  const base = y + size * 0.3;
  flash(x, base, z, size * 1.5, 0.09, 30, 24, 14, 1);
  flash(x, base, z, size * 6, 0.3, 1.2, 0.7, 0.28, 0.6);
  fireball(x, base, z, size, 12, true);
  sparks(x, base, z, Math.round(14 + size), 25, 90, true);
  // the dirt fountain: thrown up in a cone, it slows, hangs and falls back
  for (let i = 0; i < 26; i++) {
    randomUp(1.6);
    const speed = size * between(1.8, 5.2);
    emitSmoke(x + ux * size * 0.3, y + size * 0.2, z + uz * size * 0.3, ux * speed, uy * speed, uz * speed,
      size * between(0.3, 0.6), between(1.6, 3.4), between(0.2, 0.34), 0.9, 1.5, size * 0.3, -size * 0.55, i < 8 ? 0.8 : 0, 1, 5);
  }
  // dust rolling out along the ground
  for (let i = 0; i < 22; i++) {
    const turn = random() * Math.PI * 2;
    const speed = size * between(1, 3.2);
    emitSmoke(x + Math.cos(turn) * size * 0.4, y + size * 0.25, z + Math.sin(turn) * size * 0.4, Math.cos(turn) * speed, size * between(0.05, 0.3), Math.sin(turn) * speed,
      size * between(0.4, 0.7), between(3, 5.5), between(0.34, 0.46), 0.5, 2.2, size * 0.22, 0.5, 0, 1);
  }
  // the first dark smoke, lit from inside
  for (let i = 0; i < 9; i++) {
    randomUp(0.4);
    const speed = size * between(0.4, 1.4);
    emitSmoke(x + ux * size * 0.3, base + uy * size * 0.3, z + uz * size * 0.3, ux * speed, uy * speed + size * 0.3, uz * speed,
      size * between(0.8, 1.2), between(5, 8), between(0.05, 0.14), 0.8, 1.8, size * 0.25, between(3, 5.5), 1.3, 0, 2.4);
  }
  throwDebris(x, base, z, Math.round(2 + size * 0.15), 18, 45, true);
  startColumn(x, y, z, size * 0.5, 14 + size, 5 + size * 0.3);
  blastLight(x, base, z, Math.min(12, 2 + size * 0.5), 250 + size * 40);
}

function explodeWater(x, y, z, size) {
  splashMark(x, waterAt(x, y, z), z, size);
  flash(x, y + size * 0.3, z, size * 1.2, 0.08, 9, 8, 6.5, 1);
  // the plume: a white column thrown straight up that falls back as rain
  for (let i = 0; i < 26; i++) {
    randomUp(3.2);
    const speed = size * between(1.6, 5.4);
    emitSmoke(x + ux * size * 0.25, y + size * 0.15, z + uz * size * 0.25, ux * speed, uy * speed, uz * speed,
      size * between(0.3, 0.55), between(1.8, 3.4), between(0.84, 0.96), 0.8, 1.35, size * 0.34, -size * 0.6);
  }
  // the ring of spray racing out over the surface
  for (let i = 0; i < 22; i++) {
    const turn = (i + random()) / 22 * Math.PI * 2;
    const speed = size * between(1.8, 3.4);
    emitSmoke(x + Math.cos(turn) * size * 0.3, y + size * 0.12, z + Math.sin(turn) * size * 0.3, Math.cos(turn) * speed, size * between(0.1, 0.5), Math.sin(turn) * speed,
      size * between(0.3, 0.5), between(1.4, 2.6), between(0.86, 0.96), 0.5, 2.3, size * 0.3, -size * 0.08);
  }
  // mist that hangs where the plume was
  for (let i = 0; i < 6; i++) {
    emitSmoke(x + spread(size * 0.5), y + size * between(0.3, 1.2), z + spread(size * 0.5), spread(2), between(1, 4), spread(2),
      size * between(0.8, 1.3), between(3, 5), 0.9, 0.2, 1, size * 0.3, -0.6);
  }
  blastLight(x, y + 2, z, Math.min(6, 1 + size * 0.25), 200 + size * 30);
}

/** An ammunition dump going up: a great fireball, a rising cloud, rounds cooking off, a tall column of smoke. */
function explodeBig(x, y, z, size) {
  const big = size * 1.5;
  const base = y + big * 0.3;
  flash(x, base, z, big * 1.8, 0.16, 30, 25, 15, 1.2);
  flash(x, base, z, big * 7, 0.6, 1.4, 0.8, 0.3, 0.5);
  fireball(x, base, z, big, 26, true);
  sparks(x, base, z, 60, 40, 170, true);
  // the cloud that rolls up out of the fireball, burning inside for a second or two
  for (let i = 0; i < 24; i++) {
    randomUp(0.5);
    const speed = big * between(0.5, 1.6);
    emitSmoke(x + ux * big * 0.4, base + uy * big * 0.4, z + uz * big * 0.4, ux * speed, uy * speed + big * 0.5, uz * speed,
      big * between(0.9, 1.4), between(9, 15), between(0.04, 0.12), 0.88, 1.3, big * 0.2, between(7, 13), 2.2, 0, 1.3);
  }
  // the blast wave lifts a ring of dust
  for (let i = 0; i < 28; i++) {
    const turn = (i + random()) / 28 * Math.PI * 2;
    const speed = big * between(3.5, 5.5);
    emitSmoke(x + Math.cos(turn) * big * 0.5, y + big * 0.25, z + Math.sin(turn) * big * 0.5, Math.cos(turn) * speed, big * 0.1, Math.sin(turn) * speed,
      big * between(0.5, 0.8), between(3.5, 6), between(0.36, 0.5), 0.4, 2.4, big * 0.3, 0.6, 0, 1);
  }
  for (let i = 0; i < 20; i++) {
    randomUp(1.2);
    const speed = big * between(1.5, 4.5);
    emitSmoke(x + ux * big * 0.3, y + big * 0.2, z + uz * big * 0.3, ux * speed, uy * speed, uz * speed,
      big * between(0.2, 0.4), between(2, 4), between(0.18, 0.3), 0.7, 1.4, big * 0.3, -big * 0.4, 1.4, 1, 3);
  }
  throwDebris(x, base, z, 10, 25, 70, true);
  const pop = claimSlot(pops);
  pop.on = true; pop.born = clock;
  pop.x = x; pop.y = y; pop.z = z; pop.t = 0; pop.life = 3; pop.size = size; pop.next = 0.25;
  startColumn(x, y, z, big * 0.6, 60, 30);
  blastLight(x, base, z, 14, 400 + big * 50);
}

function explode(e) {
  const size = Math.min(MAX_EXPLOSION_M, Math.max(MIN_EXPLOSION_M, e.size || 8));
  if (e.kind === 'ground') explodeGround(e.x, e.y, e.z, size);
  else if (e.kind === 'water') explodeWater(e.x, e.y, e.z, size);
  else if (e.kind === 'big') explodeBig(e.x, e.y, e.z, size);
  else explodeAir(e.x, e.y, e.z, size);
}

/** One round cooking off in a burning dump: a small burst and a spray of sparks going up. */
function cookOff(pop) {
  const x = pop.x + spread(pop.size), z = pop.z + spread(pop.size);
  const y = pop.y + between(1, pop.size * 0.5);
  const size = pop.size * between(0.25, 0.5);
  flash(x, y, z, size * 3, 0.1, 30, 22, 11, 1);
  fireball(x, y, z, size, 4, true);
  sparks(x, y, z, 12, 40, 150, true);
  if (random() < 0.5) throwDebris(x, y, z, 1, 25, 60, true);
  blastLight(x, y, z, 5, 300 + size * 40);
}

function updatePops(dt) {
  for (let i = 0; i < POP_COUNT; i++) {
    const pop = pops[i];
    if (!pop.on) continue;
    pop.t += dt;
    if (pop.t >= pop.life) { pop.on = false; continue; }
    if (pop.t < pop.next) continue;
    pop.next = pop.t + between(0.1, 0.42);
    cookOff(pop);
  }
}

function updateDebris(dt) {
  for (let i = 0; i < DEBRIS_COUNT; i++) {
    const piece = debris[i];
    if (!piece.on) continue;
    piece.t += dt;
    if (piece.t >= piece.life) { piece.on = false; continue; }
    const keep = Math.exp(-0.5 * dt);
    piece.vx *= keep; piece.vz *= keep;
    piece.vy = piece.vy * keep - GRAVITY_MS2 * dt;
    piece.x += piece.vx * dt; piece.y += piece.vy * dt; piece.z += piece.vz * dt;
    const left = 1 - piece.t / piece.life;
    addGlow(piece.x, piece.y, piece.z, piece.size * 3 * left, 22 * left, 10 * left, 2.5 * left);
    // its smoke starts once it is clear of the fireball, or the trails would cross the blast as dark spokes
    if (piece.t > 0.15) {
      emitSmokeStreak(piece.lx, piece.ly, piece.lz, piece.x, piece.y, piece.z, piece.vx * 0.1, piece.vy * 0.1, piece.vz * 0.1,
        piece.size * (0.3 + 0.5 * left), between(0.7, 1.5), 0.16, 0.3 * left + 0.05, 2, 1.8, 0.6, 1.2 * left, 6);
    }
    piece.lx = piece.x; piece.ly = piece.y; piece.lz = piece.z;
  }
}

/** A fire on the ground and the smoke that stands over it. `power` 0..1 dies away as the fire burns out. */
function burn(x, y, z, size, dt, flames, power) {
  const n = howMany(7 * power + 2, dt);
  for (let i = 0; i < n; i++) {
    emitSmoke(x + spread(size * 0.4), y + size * between(0.5, 1), z + spread(size * 0.4), spread(1.5), between(2, 4), spread(1.5),
      size * between(0.9, 1.4), between(8, 13), between(0.04, 0.12), 0.35 + 0.45 * power, 0.5, size * 0.28, between(4, 7.5), flames ? 0.7 : 0, 0, 2.5);
  }
  if (!flames) return;
  const tongues = howMany(16, dt);
  for (let i = 0; i < tongues; i++) {
    emitFire(x + spread(size * 0.5), y + size * between(0.1, 0.4), z + spread(size * 0.5), spread(1.5), between(3, 8), spread(1.5),
      size * between(0.5, 1), between(0.35, 0.8), between(3.4, 5), between(1.1, 1.8), between(0.2, 0.4), 0.6, -size * 0.5);
  }
  if (random() < 6 * dt) {
    randomUp(1.5);
    const speed = between(6, 18);
    emitFire(x + spread(size * 0.4), y + size * 0.4, z + spread(size * 0.4), ux * speed, uy * speed, uz * speed, between(0.15, 0.3), between(0.8, 1.8), 24, 11, 3, 0.8, 0, 3);
  }
  // the fire flickers on whatever stands near it, unless a blast is brighter
  blastLight(x, y + size, z, 1.2 + random() * 0.8, 120 + size * 20);
}

function updateColumns(dt) {
  for (let i = 0; i < COLUMN_COUNT; i++) {
    const column = columns[i];
    if (!column.on) continue;
    column.t += dt;
    if (column.t >= column.life) { column.on = false; continue; }
    const power = 1 - column.t / column.life;
    burn(column.x, column.y, column.z, column.size, dt, column.t < column.burnS, power);
  }
}

/* ---------- flares ---------- */
function throwFlare(e) {
  const flare = claimSlot(flares);
  flare.on = true; flare.born = clock;
  flare.x = flare.lx = e.x; flare.y = flare.ly = e.y; flare.z = flare.lz = e.z;
  flare.vx = e.vx || 0; flare.vy = e.vy || 0; flare.vz = e.vz || 0;
  flare.t = 0;
  emitSmoke(e.x, e.y, e.z, flare.vx * 0.3, flare.vy * 0.3, flare.vz * 0.3, 1.2, 1.2, 0.8, 0.35, 2, 3, 0.5, 1.5, 0, 5);
}

function updateFlares(dt) {
  let newest = null;
  const keep = Math.exp(-FLARE_DRAG_PER_S * dt);
  for (let i = 0; i < FLARE_COUNT; i++) {
    const flare = flares[i];
    if (!flare.on) continue;
    flare.t += dt;
    if (flare.t >= FLARE.BURN_S) { flare.on = false; continue; }
    flare.vx *= keep; flare.vz *= keep;
    flare.vy = flare.vy * keep - GRAVITY_MS2 * dt;
    flare.x += flare.vx * dt; flare.y += flare.vy * dt; flare.z += flare.vz * dt;
    if (map) {
      const floor = map.heightAt(flare.x, flare.z) + 0.4;
      if (flare.y < floor) { flare.y = floor; flare.vx = 0; flare.vy = 0; flare.vz = 0; }
    }
    // magnesium: lights in an instant, burns white-yellow and flickers, dies quickly at the end
    const power = Math.min(1, flare.t / 0.08) * Math.min(1, (FLARE.BURN_S - flare.t) / FLARE_FADE_S) * between(0.75, 1.1);
    addGlow(flare.x, flare.y, flare.z, FLARE_GLOW_M * (0.85 + 0.3 * random()), 30 * power, 27 * power, 17 * power);
    if (random() < 26 * dt) {
      emitFire(flare.x, flare.y, flare.z, flare.vx * 0.5 + spread(4), flare.vy * 0.5 - between(1, 5), flare.vz * 0.5 + spread(4),
        between(0.18, 0.34), between(0.35, 0.9), 26, 21, 10, 1, 0, GRAVITY_MS2);
    }
    const moved = Math.hypot(flare.x - flare.lx, flare.y - flare.ly, flare.z - flare.lz);
    if (moved >= FLARE_SMOKE_STEP_M) {
      emitSmokeStreak(flare.lx, flare.ly, flare.lz, flare.x, flare.y, flare.z, spread(0.6), spread(0.4) + 0.5, spread(0.6),
        0.9, between(2.6, 3.8), 0.86, 0.3, 0.5, 1.5, 0.4, 0.9 * power, 5);
      flare.lx = flare.x; flare.ly = flare.y; flare.lz = flare.z;
    }
    if (!newest || flare.born > newest.born) newest = flare;
  }
  return newest;
}

/* ---------- things the loop drives every frame ---------- */
function findTrail(id) {
  for (let i = 0; i < TRAIL_COUNT; i++) {
    if (trails[i].on && trails[i].id === id) return trails[i];
  }
  return null;
}

function layTrail(trail, shot, motor) {
  const dx = shot.x - trail.lx, dy = shot.y - trail.ly, dz = shot.z - trail.lz;
  const moved = Math.hypot(dx, dy, dz);
  if (moved > TRAIL_JUMP_M) { trail.lx = shot.x; trail.ly = shot.y; trail.lz = shot.z; return; }
  if (moved < TRAIL_STEP_M) return;
  const pieces = Math.ceil(moved / TRAIL_MAX_STEP_M);
  const burning = trail.burning;
  for (let i = 0; i < pieces; i++) {
    const a = i / pieces, b = (i + 1) / pieces;
    emitSmokeStreak(trail.lx + dx * a, trail.ly + dy * a, trail.lz + dz * a, trail.lx + dx * b, trail.ly + dy * b, trail.lz + dz * b,
      spread(0.7), spread(0.7), spread(0.7), motor.smokeM * (burning ? between(0.85, 1.2) : 0.7), burning ? motor.lifeS * between(0.8, 1.1) : 2.2,
      0.88, burning ? 0.6 : AFTER_BURN_ALPHA, 0.4, burning ? between(1, 1.6) : 0.8, 0.25, burning ? 1.6 : 0, 9);
  }
  trail.lx = shot.x; trail.ly = shot.y; trail.lz = shot.z;
}

/**
 * Every frame, the live shots [{ id, kind, x, y, z, vx, vy, vz, t }]: a motor flame while the motor burns and an
 * unbroken trail of white smoke behind, laid along the stretch flown since the last frame.
 */
export function trailShots(shots, dt) {
  for (let s = 0; s < shots.length; s++) {
    const shot = shots[s];
    const motor = MOTOR[shot.kind] || MOTOR.r60;
    let trail = findTrail(shot.id);
    if (!trail) {
      trail = claimSlot(trails);
      trail.on = true; trail.born = clock; trail.id = shot.id;
      // a new shot's trail starts where it was a frame ago: at the rail
      trail.lx = shot.x - shot.vx * dt; trail.ly = shot.y - shot.vy * dt; trail.lz = shot.z - shot.vz * dt;
    }
    trail.x = shot.x; trail.y = shot.y; trail.z = shot.z;
    trail.vx = shot.vx; trail.vy = shot.vy; trail.vz = shot.vz;
    trail.motor = motor;
    trail.burning = shot.t < motor.burnS;
    trail.fresh = true;
    layTrail(trail, shot, motor);
  }
}

/**
 * The motor flames. A shot that trailShots has not named since the last frame is gone, and its slot is freed.
 * (So the loop should call trailShots before updateFx: the other way round the flame sits a frame behind.)
 */
function updateMotors() {
  for (let i = 0; i < TRAIL_COUNT; i++) {
    const trail = trails[i];
    if (!trail.on) continue;
    if (!trail.fresh) { trail.on = false; continue; }
    trail.fresh = false;
    const motor = trail.motor;
    const speed = Math.hypot(trail.vx, trail.vy, trail.vz) || 1;
    const bx = -trail.vx / speed, by = -trail.vy / speed, bz = -trail.vz / speed;
    if (trail.burning) {
      const flicker = between(0.85, 1.15);
      const size = motor.flameM;
      addGlow(trail.x + bx * 1.5, trail.y + by * 1.5, trail.z + bz * 1.5, size * 1.6 * flicker, 30, 21, 9);
      addGlow(trail.x + bx * size * 0.6, trail.y + by * size * 0.6, trail.z + bz * size * 0.6, size * 0.9, 16, 7, 1.6);
      addGlow(trail.x + bx * size * 1.1, trail.y + by * size * 1.1, trail.z + bz * size * 1.1, size * 0.6, 9, 3, 0.6);
    } else if (motor.tailLamp) {
      addGlow(trail.x + bx, trail.y + by, trail.z + bz, 2.4, 22, 8, 3);
    }
  }
}

/** A falling, burning wreck: call every frame with where it is and how it moves. */
export function trailWreck(x, y, z, vx, vy, vz, dt) {
  const back = dt * 0.5;
  const flames = howMany(34, dt);
  for (let i = 0; i < flames; i++) {
    const lag = random() * dt;
    emitFire(x - vx * lag + spread(0.6), y - vy * lag + spread(0.6), z - vz * lag + spread(0.6), vx * 0.55 + spread(2), vy * 0.55 + spread(2), vz * 0.55 + spread(2),
      between(1.4, 2.6), between(0.2, 0.5), between(8, 12), between(3, 4.5), between(0.5, 1), 2.5, 2);
  }
  const puffs = howMany(42, dt);
  for (let i = 0; i < puffs; i++) {
    emitSmoke(x - vx * back + spread(0.5), y - vy * back + spread(0.5), z - vz * back + spread(0.5), vx * 0.25 + spread(1.5), vy * 0.25 + spread(1.5), vz * 0.25 + spread(1.5),
      between(1.8, 2.8), between(3.5, 6), between(0.04, 0.1), 0.75, 1.6, between(2, 3.4), 0.8, 1.1, 0, 5);
  }
  if (random() < 14 * dt) {
    randomDirection();
    emitFire(x, y, z, vx * 0.4 + ux * 12, vy * 0.4 + uy * 12, vz * 0.4 + uz * 12, between(0.18, 0.3), between(0.5, 1.1), 26, 13, 4, 1, 0, GRAVITY_MS2);
  }
  addGlow(x, y, z, 5, 20, 9, 2.4);
}

/** A wreck burning on the ground: call every frame while it burns. `size` is the fire's width in metres. */
export function burnAt(x, y, z, size, dt) {
  burn(x, y, z, size, dt, true, 1);
  addGlow(x, y + size * 0.4, z, size * 2.2, 10 * between(0.7, 1.1), 4.2, 1);
}

/**
 * A building that has burnt out: call every frame while it smokes. power 1 when it has just been hit, falling to
 * 0 as it burns out; flames while they last.
 */
export function smoulderAt(x, y, z, size, power, flames, dt) {
  burn(x, y, z, size, dt, flames, power);
  if (flames) addGlow(x, y + size * 0.4, z, size * 2.2, 10 * between(0.7, 1.1), 4.2, 1);
}

/** Leaves and twigs thrown out of a tree the blades have gone through, or that has come down. */
function leaves(x, y, z, count, speed) {
  for (let i = 0; i < count; i++) {
    randomDirection();
    const v = speed * between(0.4, 1);
    // the green of them, falling, and the dust and bark that hangs a moment
    emitFire(x + ux * 2, y + uy * 1.5, z + uz * 2, ux * v, uy * v * 0.6 + 3, uz * v, between(0.18, 0.4), between(1.2, 2.6), 0.5, 0.9, 0.16, 1.4, 0, GRAVITY_MS2 * 0.5);
    if (i % 3 === 0) emitSmoke(x + ux * 2, y + uy, z + uz * 2, ux * v * 0.5, uy * v * 0.3 + 1, uz * v * 0.5, between(1.2, 2.4), between(1.2, 2.4), between(0.3, 0.42), 0.45, 1.6, 1.2, 0.3, 0, 1);
  }
}
/** A building coming down on itself: dust rolling out from its foot and going up, and pieces thrown. */
function collapse(e) {
  const size = 10;
  for (let i = 0; i < 34; i++) {
    const turn = random() * Math.PI * 2, speed = size * between(0.8, 2.6);
    emitSmoke(e.x + Math.cos(turn) * size, e.y + between(1, 8), e.z + Math.sin(turn) * size, Math.cos(turn) * speed, between(0.5, 4), Math.sin(turn) * speed,
      size * between(0.5, 0.9), between(4, 8), between(0.3, 0.45), 0.6, 1.6, size * 0.2, 0.8, 0, 1);
  }
  for (let i = 0; i < 12; i++) {
    randomUp(0.5);
    const speed = between(4, 14);
    emitSmoke(e.x + ux * size, e.y + 6 + uy * 6, e.z + uz * size, ux * speed, uy * speed + 3, uz * speed, size * between(0.7, 1.1), between(6, 10), between(0.06, 0.16), 0.8, 1.2, size * 0.2, between(2, 4.5), 0.9, 0, 2.4);
  }
  throwDebris(e.x, e.y + 5, e.z, 6, 10, 28, true);
}
/** The wheels on a roof: grit kicked up from under them. */
function roofDust(e) {
  for (let i = 0; i < 14; i++) {
    const turn = random() * Math.PI * 2, speed = between(3, 9);
    emitSmoke(e.x + Math.cos(turn) * 2, e.y + 0.3, e.z + Math.sin(turn) * 2, Math.cos(turn) * speed, between(0.3, 1.5), Math.sin(turn) * speed, between(1.2, 2.2), between(1.2, 2.2), between(0.32, 0.44), 0.5, 2, 1.2, 0.3, 0, 1);
  }
  sparks(e.x, e.y + 0.3, e.z, 6, 6, 18, true);
}

/** The damaged helicopter's smoke: thin and grey at `amount` 0.2, thick and black with flame at 1. */
export function damageSmoke(x, y, z, vx, vy, vz, amount, dt) {
  if (amount <= 0.02) return;
  const level = Math.min(1, amount);
  const puffs = howMany(34 + 22 * level, dt);
  for (let i = 0; i < puffs; i++) {
    const lag = random() * dt;
    emitSmoke(x - vx * lag + spread(0.4), y - vy * lag + spread(0.3), z - vz * lag + spread(0.4), vx * 0.3 + spread(1.2), vy * 0.3 + spread(1) + 0.5, vz * 0.3 + spread(1.2),
      between(1.1, 1.8) * (0.7 + 0.6 * level), between(2, 3.2) + 2.5 * level, 0.5 - 0.44 * level, 0.3 + 0.5 * level, 1.5, 1.6 + 2 * level, 0.6, level > 0.7 ? 0.3 : 0, 0, 9);
  }
  if (level < 0.75) return;
  const flames = howMany(26 * (level - 0.6), dt);
  for (let i = 0; i < flames; i++) {
    emitFire(x + spread(0.4), y + spread(0.3), z + spread(0.4), vx * 0.6 + spread(1.5), vy * 0.6 + spread(1.5), vz * 0.6 + spread(1.5),
      between(0.9, 1.6), between(0.15, 0.35), 10, 3.6, 0.8, 2.5, 1.5);
  }
}

/**
 * The ring of dust (or spray, over water) a low helicopter blows out from under itself. x y z is the helicopter,
 * `agl` its height over the surface, `strength` 0..1 how hard the rotor is working.
 */
export function rotorWash(x, y, z, agl, overWater, strength, dt) {
  if (agl >= WASH_MAX_AGL_M || strength <= 0.05) return;
  const power = strength * (1 - agl / WASH_MAX_AGL_M);
  const surface = y - agl;
  const n = howMany((overWater ? 70 : 60) * power, dt);
  for (let i = 0; i < n; i++) {
    const turn = random() * Math.PI * 2;
    const ring = between(6, 13) + agl * 0.4;
    const speed = between(7, 15) * (0.5 + 0.5 * power);
    const cx = Math.cos(turn), cz = Math.sin(turn);
    if (overWater) {
      emitSmoke(x + cx * ring, surface + 0.5, z + cz * ring, cx * speed * 1.2, between(1.5, 4), cz * speed * 1.2,
        between(1.4, 2.6), between(0.9, 1.7), between(0.86, 0.96), 0.6 * power + 0.1, 1.8, between(3, 5), -1.6);
    } else {
      emitSmoke(x + cx * ring, surface + 0.9, z + cz * ring, cx * speed, between(0.5, 2.5), cz * speed,
        between(2.4, 4), between(2, 3.8), between(0.4, 0.54), 0.55 * power + 0.1, 1.5, between(3.5, 6), 1.3, 0, 1);
    }
  }
}

/** What the wheels of a lorry raise off a field: x y z on the ground between them, vx vz how it drives, amount 0..1. */
export function wheelDust(x, y, z, vx, vz, amount, dt) {
  const n = howMany(22 * amount, dt);
  for (let i = 0; i < n; i++) {
    emitSmoke(x + spread(1.1), y + 0.3, z + spread(1.1), vx * 0.25 + spread(1), between(0.4, 1.4), vz * 0.25 + spread(1),
      between(0.9, 1.6), between(1.4, 2.8), between(0.4, 0.52), 0.4 * amount, 1.6, between(1.8, 3.2), 0.6, 0, 1);
  }
}
/** The halo of a lamp for this frame (r g b: its light). */
export function lampHalo(x, y, z, radius, r, g, b) {
  if (glows) addGlow(x, y, z, radius, r, g, b);
}

/* ---------- the frame ---------- */
function launch(e) {
  const rocket = e.kind === 's8';
  const size = rocket ? 3 : 5;
  flash(e.x, e.y, e.z, size * 0.8, 0.08, 14, 8, 3, 0.8);
  for (let i = 0; i < (rocket ? 2 : 4); i++) {
    randomDirection();
    const speed = between(2, 7);
    emitSmoke(e.x + ux, e.y + uy, e.z + uz, ux * speed, uy * speed, uz * speed, between(0.9, 1.5), between(1, 1.9), 0.82, 0.3, 2, between(1.6, 2.6), 0.4, 0.5, 0, 9);
  }
  blastLight(e.x, e.y, e.z, 3, 160);
}

/** One simulation event (ARCHITECTURE section 5): only the kinds that are something to see do anything here. */
export function simEvent(event) {
  if (!tracers) return;
  if (event.type === 'gun') gunBurst(event);
  else if (event.type === 'explode') explode(event);
  else if (event.type === 'flare') throwFlare(event);
  else if (event.type === 'launch') launch(event);
  else if (event.type === 'ruin') collapse(event);
  else if (event.type === 'rotorstrike') leaves(event.x, event.y, event.z, 26, 16);
  else if (event.type === 'felled') leaves(event.x, event.y + 6, event.z, 40, 11);
  else if (event.type === 'bump') roofDust(event);
}

function updateLight(dt, flare) {
  lightLevel *= Math.exp(-LIGHT_DECAY_PER_S * dt);
  // with no blast to outshine it, the newest flare is the light: hard white, flickering
  if (flare && lightLevel < 2.2) {
    lightLevel = between(1.6, 2.2);
    light.position.set(flare.x, flare.y, flare.z);
    light.distance = 420;
    light.color.setRGB(1, 0.95, 0.8);
  }
  if (lightLevel < 0.02) lightLevel = 0;
  // the night exposure is seven times up: the light on the models comes down with the lamps, or they burn out white
  light.intensity = LIGHT_UNITS * lightLevel * (1 + (NIGHT_GLOW - 1) * env.night);
  setSmokeLight(light.position.x, light.position.y, light.position.z, lightLevel * 0.5, light.color.r, light.color.g, light.color.b);
}

function uploadQuads() {
  if (tracers.dirty) {
    tracers.buffer.needsUpdate = true;
    tracers.dirty = false;
  }
  glows.mesh.visible = glows.count > 0;
  glows.mesh.geometry.instanceCount = glows.count;
  if (glows.count > 0) {
    glows.buffer.clearUpdateRanges();
    glows.buffer.addUpdateRange(0, glows.count * 8);
    glows.buffer.needsUpdate = true;
  }
}

/**
 * Advances everything, the particle pools included. `time` is not needed (the effects keep their own clock, which
 * starts again at clearFx) and is accepted for the loop's convenience.
 */
export function updateFx(dt, time = 0) {
  void time;
  if (!tracers) return;
  clock += dt;
  updateImpacts();
  updatePops(dt);
  updateColumns(dt);
  updateDebris(dt);
  const flare = updateFlares(dt);
  updateMotors();
  updateFlashes();
  updateLight(dt, flare);
  tracers.mesh.material.uniforms.uNow.value = clock;
  uploadQuads();
  glows.count = 0;     // wreck and fire glows added before the next updateFx belong to the next frame
  stepParticlesFromFx(dt);
  updateWake(dt);
}

/** Puts everything out: a new mission, or a jump back in time. */
export function clearFx() {
  if (!tracers) return;
  for (const list of [flashes, flares, debris, columns, pops, impacts, trails]) {
    for (let i = 0; i < list.length; i++) list[i].on = false;
  }
  tracers.data.fill(0);
  tracers.head = 0;
  tracers.dirty = true;
  glows.count = 0;
  glows.mesh.visible = false;
  clock = 0;
  lastOwnBurst = -1;
  lightLevel = 0;
  light.intensity = 0;
  setSmokeLight(0, 0, 0, 0, 1, 1, 1);
  clearParticles();
  clearWake();
}
