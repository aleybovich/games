// What moves on a forward base: the windsock, and (with crew-act.js) its people and their trolley. Of the seven bases
// only the one nearest the eye has any of it in the picture; everything is made while the game loads.
import { THREE } from './three.js';
import { gfx } from './gfx.js';
import { env } from './env.js';
import { makeActor, facesOf, glowActors } from './actor.js';
import { smoulderAt } from './fx.js';
import { truckNoise } from './tanker.js';
import { makeCrew, drawCrew } from './base-crew.js';
import { makeGuardCrew } from './guard-crew.js';
import * as BASE_KIT from '../model/actors/base-kit.js';
import { CRATERS, KIT } from '../model/farps.js';
import { WORLD } from '../model/config.js';
import { worldOf } from '../model/world.js';

const SOCK_SEEN_M = 1400;
const FULL_WIND_MS = 8, HANGS_RAD = 1.36, FLIES_RAD = 0.06;    // the sleeve stands out straight in this much wind; in a calm it hangs
const SOCK_UP_M = 6;

const CRATER_LIFT_M = 0.11;           // they lie on the pad's plates
const SMOKE_SEEN_M = 9000, SMOKE_M = 5, SHUT_S = WORLD.SHUT_H * 3600 / WORLD.CLOCK, FLAMES_SHARE = 0.9;    // the first tenth of the time a base is closed something still burns
const NO_BASES = [];                  // (the title's helicopter stands in no world)
const POOL_M = 15, POOL_AHEAD_M = 10, POOL_UP_M = 0.16, POOLS = 2, POOL = [0.085, 0.06, 0.031], NIGHT_FROM = 0.2;       // the light of a lamp mast on the ground, by night
const LAMP_LIGHT = 0.4, WORK_LIGHT = 0.1;       // (as at the fuel truck: tanker.js)
let sock = null, craters = null, pools = null, lit = null, all = [];
let warming = false;
const p = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), turned = new THREE.Quaternion(), size = new THREE.Vector3(), poolAt = new THREE.Matrix4();

/** One of the kit's things as an actor. joint: only what hangs on that joint of it (the rest stands in the site's own mesh). */
function kitActor(name, joint, reachM) {
  const build = (add, options) => {
    if (!joint) { BASE_KIT.build(add, options); return; }
    let on = false;
    const only = Object.fromEntries(['face', 'box', 'cyl'].map(kind => [kind, (...args) => { if (on) add[kind](...args); }]));
    BASE_KIT.build({ ...only, joint(at) { on = at === joint; add.joint(at); } }, options);
  };
  return makeActor({ JOINTS: BASE_KIT.JOINTS, POINTS: BASE_KIT.POINTS, build }, { variant: KIT[name] }, { reachM });
}
/** What shells leave of a pad, one mesh: the kit's crater at each of the places. */
function craterField() {
  const hole = facesOf(BASE_KIT, { variant: KIT.crater });
  const build = add => {
    for (const [right, ahead, by, size] of CRATERS) {
      const sin = Math.sin(by) * size, cos = Math.cos(by) * size;
      for (const { colour, tag, points } of hole) add.face(colour, tag, ...points.map(([x, y, z]) => [x * cos + z * sin - right, y * size, z * cos - x * sin + ahead]));
    }
  };
  const field = makeActor({ JOINTS: {}, POINTS: {}, build }, {}, { reachM: 38 });
  field.mesh.castShadow = false;
  field.mesh.renderOrder = 3;                          // over the pad, which leaves no mark in the depth buffer
  return field;
}
/** Soft round pools of light under the lamp masts, one draw call for all of a base's. */
function lightPools() {
  const RINGS = 5, ROUND = 28, geometry = new THREE.RingGeometry(0.001, 1, ROUND, RINGS).rotateX(-Math.PI / 2), { position } = geometry.attributes;
  const colour = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) { const r = Math.min(1, Math.hypot(position.getX(i), position.getZ(i))); colour.fill((1 - r * r) ** 2, i * 3, i * 3 + 3); }
  geometry.setAttribute('color', new THREE.BufferAttribute(colour, 3));
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -40 }), POOLS);
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 50);
  mesh.visible = false;
  return { mesh };
}
/** Lays them before the masts of a base, each leaning with the ground there. */
function layPools(site, map) {
  const masts = site.items.filter(item => item.type === 'floodlight');
  pools.mesh.count = Math.min(POOLS, masts.length);
  for (let i = 0; i < pools.mesh.count; i++) {
    const { x, z, heading } = masts[i], reach = 8, px = x + Math.sin(heading) * POOL_AHEAD_M, pz = z - Math.cos(heading) * POOL_AHEAD_M;
    p.set(map.heightAt(px - reach, pz) - map.heightAt(px + reach, pz), 2 * reach, map.heightAt(px, pz - reach) - map.heightAt(px, pz + reach)).normalize();
    turned.setFromUnitVectors(UP, p);
    pools.mesh.setMatrixAt(i, poolAt.compose(p.set(px - site.x, map.heightAt(px, pz) - site.y + POOL_UP_M, pz - site.z), turned, size.setScalar(POOL_M)));
  }
  pools.mesh.instanceMatrix.needsUpdate = true;
  pools.mesh.position.set(site.x, site.y, site.z);
}
function drawLight(site, map) {
  const { night } = env;
  if (!truckNoise.on) glowActors(LAMP_LIGHT, LAMP_LIGHT, WORK_LIGHT * night);
  pools.mesh.visible = night > NIGHT_FROM;
  if (!pools.mesh.visible) return;
  if (lit !== site) { layPools(site, map); lit = site; }
  pools.mesh.material.color.setRGB(POOL[0] * night, POOL[1] * night, POOL[2] * night);
}
export function initBaseLife() {
  sock = kitActor('sock', 'sock', 7.5);
  craters = craterField();
  pools = lightPools();
  all = [sock, craters, pools, ...[...makeCrew(), makeGuardCrew()].map(mesh => ({ mesh }))];
  for (const one of all) gfx.scene.add(one.mesh);
}
/** While the game loads: the frames drawn now have everything of it before the eye, so that its shaders are ready when it comes. */
export function warmBaseLife(on) {
  warming = on;
  for (const one of all) { one.mesh.visible = on; one.mesh.frustumCulled = !on; }
}

let nearest = null;
/** The forward base nearest the eye: its layout (model/sites.js), or null when none is near enough to see life on. */
function baseNear(map, eye) {
  let least = SOCK_SEEN_M;
  nearest = null;
  for (const site of worldOf(map).sites.bases) {
    const far = Math.hypot(site.x - eye.x, site.z - eye.z);
    if (site.kind === 'farp' && far < least) { least = far; nearest = site; }
  }
  return least;
}
/** The sleeve points down the wind, droops as the wind is light, and never hangs quite still. */
function drawSock(site, time) {
  const item = site.items.find(one => one.type === 'sock'), { wind, windFrom } = env.mood, { mesh, joints } = sock;
  const blown = Math.min(1, wind / FULL_WIND_MS), full = blown * (2 - blown);
  mesh.position.set(item.x, item.y, item.z);
  mesh.rotation.set(0, 0, 0);
  joints.sock.rotation.y = -windFrom * Math.PI / 180 + (0.05 + 0.1 * full) * (Math.sin(time * 1.7) + 0.5 * Math.sin(time * 4.3 + 1));
  joints.sock.rotation.x = HANGS_RAD + (FLIES_RAD - HANGS_RAD) * full + 0.05 * full * Math.sin(time * 5.1);
  sock.settle();
}

/** Lays a mesh on the ground of a base as it leans there, looking ahead as the pad does. */
function lieOn(mesh, site, map) {
  const reach = 20, { x, z } = site;
  p.set(map.heightAt(x - reach, z) - map.heightAt(x + reach, z), 2 * reach, map.heightAt(x, z - reach) - map.heightAt(x, z + reach)).normalize();
  mesh.position.set(x, site.y + CRATER_LIFT_M, z);
  mesh.quaternion.setFromUnitVectors(UP, p).multiply(turned.setFromAxisAngle(UP, Math.PI - site.yaw));
}
/** A closed base smokes until it is mended, less and less. */
function smokeClosed(sites, bases, t, eye, dt) {
  for (const base of bases) {
    const left = base.closedUntil - t;
    if (base.kind !== 'farp' || left <= 0 || Math.hypot(base.x - eye.x, base.z - eye.z) > SMOKE_SEEN_M) continue;
    const site = sites.find(one => one.x === base.x && one.z === base.z), share = Math.min(1, left / SHUT_S);
    if (!site) continue;
    for (const k of [0, 2, 3]) {
      const [right, ahead] = CRATERS[k];
      smoulderAt(site.worldX(right, ahead), site.y + 0.4, site.worldZ(right, ahead), SMOKE_M * (k ? 0.7 : 1), 0.25 + 0.6 * share, k === 0 && share > FLAMES_SHARE && left < 2 * SHUT_S, dt);
    }
  }
}

/** Every frame. pose: the state or a replay's (its bases, t, crew and heli are read); eye: the camera's place; dt: simulated time that passed (0: nothing smokes); time: the clock the wind blows by. */
export function drawBaseLife(pose, map, eye, dt, time) {
  if (!sock) return;
  const { bases = NO_BASES, t = 0 } = pose;
  if (warming) {
    p.set(0, 0, -14).applyQuaternion(gfx.camera.quaternion).add(gfx.camera.position);
    for (const one of all) one.mesh.position.copy(p);
    return;
  }
  const away = baseNear(map, eye);
  sock.mesh.visible = nearest !== null;
  if (dt > 0) smokeClosed(worldOf(map).sites.bases, bases, t, eye, dt);
  const here = nearest && bases.find(base => base.x === nearest.x && base.z === nearest.z);
  drawCrew(nearest, pose.crew, pose.heli, t, map, away);
  craters.mesh.visible = Boolean(here && here.closedUntil > t);
  if (!nearest) { pools.mesh.visible = false; return; }
  drawLight(nearest, map);
  drawSock(nearest, time);
  if (craters.mesh.visible) lieOn(craters.mesh, nearest, map);
}
