// What moves on a forward base: the windsock, and (with crew-act.js) its people and their trolley. Of the seven bases
// only the one nearest the eye has any of it in the picture; everything is made while the game loads.
import { THREE } from './three.js';
import { gfx } from './gfx.js';
import { env } from './env.js';
import { makeActor } from './actor.js';
import * as BASE_KIT from '../model/actors/base-kit.js';
import { KIT } from '../model/farps.js';
import { worldOf } from '../model/world.js';

const SOCK_SEEN_M = 1400;
const FULL_WIND_MS = 8, HANGS_RAD = 1.36, FLIES_RAD = 0.06;    // the sleeve stands out straight in this much wind; in a calm it hangs
const SOCK_UP_M = 6;

let sock = null, all = [];
let warming = false;
const p = new THREE.Vector3();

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
export function initBaseLife() {
  sock = kitActor('sock', 'sock', 7.5);
  all = [sock];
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

/** Every frame. eye: the camera's place; time: the clock the wind blows by. */
export function drawBaseLife(map, eye, time) {
  if (!sock) return;
  if (warming) {
    p.set(0, 0, -14).applyQuaternion(gfx.camera.quaternion).add(gfx.camera.position);
    for (const one of all) one.mesh.position.copy(p);
    return;
  }
  baseNear(map, eye);
  sock.mesh.visible = nearest !== null;
  if (!nearest) return;
  drawSock(nearest, time);
}
