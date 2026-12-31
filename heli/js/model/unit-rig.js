// The vehicles that shoot, theirs and ours, as things with joints: which turret turns, how far a launcher tips, where a missile, a shell or a
// drone leaves, all read from the designer's modules (model/actors). The picture turns the joints with the same angles
// (engine/models-units.js), so what is fired leaves from where it is drawn. Pure.
import * as TOR from './actors/tor.js';
import * as PANTSIR from './actors/pantsir.js';
import * as STRELA from './actors/strela.js';
import * as GUN_TRUCK from './actors/gun-truck.js';
import * as GEPARD from './actors/gepard.js';
import * as LAUNCHER from './actors/drone-launcher.js';
import * as T72 from './actors/tank-t72.js';
import * as BMP from './actors/ifv-bmp.js';
import { clamp, angleDelta } from './rng.js';

/**
 * What turns on a vehicle that aims: `turret` about the upright, `tilt` about the axle across (negative: up), between
 * least and most; missiles, guns: the points they leave from, by turns.
 */
export const AIMS = {
  tor: { module: TOR, turret: 'turret', tilt: 'trackRadar', least: -0.41, most: 0.2, missiles: ['missile'], guns: null },
  pantsir: { module: PANTSIR, turret: 'turret', tilt: 'arms', least: -0.42, most: 0.1, missiles: ['missileL', 'missileR'], guns: ['gunL', 'gunR'] },
  strela: { module: STRELA, turret: 'turret', tilt: 'launcher', least: -0.65, most: 0.1, missiles: ['missile'], guns: null },
  // (the ground war's: a tank only turns toward what it cannot reach)
  tank: { module: T72, turret: 'turret', tilt: 'gun', least: -0.25, most: 0.08, missiles: null, guns: ['muzzle'] },
  ifv: { module: BMP, turret: 'turret', tilt: 'gun', least: -1.2, most: 0.08, missiles: null, guns: ['muzzle'] },
  // (ours: guard.js)
  guntruck: { module: GUN_TRUCK, turret: 'turret', tilt: 'gun', least: -1.35, most: 0.17, missiles: null, guns: ['gunL', 'gunR'] },
  gepard: { module: GEPARD, turret: 'turret', tilt: 'guns', least: -1.45, most: 0.12, missiles: null, guns: ['gunL', 'gunR'] },
};
export const RACK_UP_RAD = 0.262;       // how far a rack with drones on it is raised
export const RAILS = ['rail1', 'rail2', 'rail3', 'rail4', 'rail5'];      // bottom to top

/** The turn of a model about the upright that faces its +z along a heading (0: north, clockwise). */
export const turnOf = yaw => Math.PI - yaw;
/** Where a turret and what tips on it are to point for a target at (dx, dy, dz) from the vehicle, into out { turret, tilt }: the joints' angles. */
export function aimAt(aim, yaw, dx, dy, dz, out) {
  out.turret = -angleDelta(yaw, Math.atan2(dx, -dz));
  out.tilt = clamp(-Math.atan2(dy, Math.hypot(dx, dz)), aim.least, aim.most);
  return out;
}
/** A module's point in the world for a vehicle at { x, y, z, yaw }, into out { x, y, z }; angles: { joint: its angle } of the ones that are turned. */
export function pointOf(module, name, angles, ent, out) {
  const { joint, at } = module.POINTS[name];
  let [x, y, z] = at;
  for (let on = joint; on; on = module.JOINTS[on].parent) {
    const angle = angles[on];
    if (!angle) continue;
    const c = Math.cos(angle), s = Math.sin(angle), [px, py, pz] = module.JOINTS[on].at;
    x -= px; y -= py; z -= pz;
    if (on === 'turret') [x, z] = [x * c + z * s, z * c - x * s];
    else [y, z] = [y * c - z * s, z * c + y * s];
    x += px; y += py; z += pz;
  }
  const c = Math.cos(turnOf(ent.yaw)), s = Math.sin(turnOf(ent.yaw));
  out.x = ent.x + x * c + z * s;
  out.y = ent.y + y;
  out.z = ent.z - x * s + z * c;
  return out;
}

const turns = { turret: 0, tilt: 0 };
/** Where the n-th missile ('missiles') or burst ('guns') of a vehicle leaves when it aims at `target`, into out; false when a kind has no such place. */
export function muzzleOf(ent, target, what, n, out) {
  const aim = AIMS[ent.kind], names = aim && aim[what];
  if (!names) return false;
  aimAt(aim, ent.yaw, target.x - ent.x, target.y - ent.y, target.z - ent.z, turns);
  pointOf(aim.module, names[Math.abs(n) % names.length], { [aim.turret]: turns.turret, [aim.tilt]: turns.tilt }, ent, out);
  return true;
}
/** Where the drone on the n-th rail (0: the lowest) of a launcher's raised rack is, into out. */
export const railOf = (ent, n, out) => pointOf(LAUNCHER, RAILS[clamp(n, 0, RAILS.length - 1)], { rack: -RACK_UP_RAD }, ent, out);
/** How many drones stand on a launcher: `load` as the endless world keeps it, a full rack where nobody counts. */
export const onRack = ent => (ent.load >= 0 ? Math.min(RAILS.length, ent.load) : RAILS.length);
