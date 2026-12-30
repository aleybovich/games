// Our own air defence, drawn (its rules: model/guard.js): the vehicles at their posts with their guns after what they
// shoot at, the drones on the pads and those on their way, the missiles. views.js lends its models and its pools.
import { poseUnit } from '../engine/models.js';
import { drawGuardCrew } from '../engine/guard-crew.js';
import { lampHalo, trailShots } from '../engine/fx.js';
import { GUARD } from '../model/config.js';
import { berthOf } from '../model/guard.js';
import { guardsOf } from '../model/guard-posts.js';
import { AIMS, aimAt } from '../model/unit-rig.js';

const SEEN_M = 9000, PADS_SEEN_M = 350, ONE_SEEN_M = 14000;
const LAMP = [0.25, 0.95, 1.25], LAMP_LEAST_M = 0.35, LAMP_SHARE = 0.0028;       // an interceptor is a hand's breadth: a lamp shows where it is
const turn = { px: 0, look: 0, load: 0, rolled: 0, aims: false, turret: 0, tilt: 0 }, p = { x: 0, y: 0, z: 0 }, missiles = [];

/** pose: the state, or a moment of the replay (whose `guard` is between two snapshots). viewOf(id, kind, wreck): views.js's. pixels: a metre at one metre. */
export function drawGuards(pose, map, eye, pixels, dt, viewOf) {
  const guard = pose.guard || (pose.front && pose.front.guard);
  if (!guard) { drawGuardCrew(null, Infinity); return; }
  let crewed = null, least = Infinity, swung = 0;
  for (const at of guardsOf(map)) {
    const distance = Math.hypot(at.x - eye.x, at.y - eye.y, at.z - eye.z), unit = guard.units[at.post];
    if (distance > SEEN_M) continue;
    const { group } = viewOf(at.id, at.kind, Boolean(unit.wreck)), aim = AIMS[at.kind], goal = aim && unit.target && !unit.wreck ? pose.ents.find(ent => ent.id === unit.target) : null;
    turn.px = pixels / Math.max(1, distance);
    turn.aims = Boolean(goal);
    if (goal) aimAt(aim, at.yaw, goal.x - at.x, goal.y - at.y - GUARD.AXLE_M, goal.z - at.z, turn);
    group.position.set(at.x, at.y, at.z);
    group.rotation.set(0, -at.yaw, 0, 'YXZ');
    poseUnit(group, dt, turn);
    if (unit.outH) continue;
    if (at.kind === 'stand' && distance < PADS_SEEN_M) drawPads(at, unit, turn.px, viewOf);
    if ((at.kind === 'stand' || at.kind === 'guntruck') && distance < least) {
      least = distance;
      crewed = at;
      swung = aim ? group.userData.unit.rig.joints[aim.turret].rotation.y : 0;
    }
  }
  drawGuardCrew(crewed, least, crewed && guard.units[crewed.post], swung, pose.t, dt, map);
  missiles.length = 0;
  turn.aims = false;
  if (guard.f16 && guard.f16.on) drawFighter(guard.f16, eye, pixels, dt, viewOf);
  for (const one of guard.air) {
    const distance = Math.hypot(one.x - eye.x, one.y - eye.y, one.z - eye.z), missile = one.kind !== 'interceptor';
    if (distance > ONE_SEEN_M) continue;
    if (missile) missiles.push({ ...one, kind: 'samRadar' });
    const { group } = viewOf(one.id, missile ? 'samRadar' : 'interceptor', false);
    group.position.set(one.x, one.y, one.z);
    group.rotation.set(Math.atan2(one.vy, Math.hypot(one.vx, one.vz)), -Math.atan2(one.vx, -one.vz), 0, 'YXZ');
    if (missile) continue;
    turn.px = pixels / Math.max(1, distance);
    poseUnit(group, dt, turn);
    lampHalo(one.x, one.y, one.z, Math.max(LAMP_LEAST_M, distance * LAMP_SHARE), ...LAMP);
  }
  if (dt > 0 && missiles.length) trailShots(missiles, dt);
}
function drawFighter(f16, eye, pixels, dt, viewOf) {
  const distance = Math.hypot(f16.x - eye.x, f16.y - eye.y, f16.z - eye.z);
  if (distance > ONE_SEEN_M) return;
  const { group } = viewOf('f16', 'f16', false);
  group.position.set(f16.x, f16.y, f16.z);
  group.rotation.set(0, -f16.yaw, -f16.roll, 'YXZ');
  turn.px = pixels / Math.max(1, distance);
  poseUnit(group, dt, turn);
}
/** The drones that wait on their pads, nose up, each with its tail on the middle of its pad. */
function drawPads(at, unit, px, viewOf) {
  turn.px = px * 3;                                   // (whole a little longer than their size asks for: they stand still, near)
  turn.aims = false;
  for (let n = 1; n <= Math.min(GUARD.team.MAG, unit.left); n++) {
    berthOf(at, 'team', n, p);
    const { group } = viewOf(at.id + ':' + n, 'interceptor', false);
    group.rotation.set(Math.PI / 2, -at.yaw, 0, 'YXZ');
    group.position.set(p.x, p.y + 0.225, p.z);
    poseUnit(group, 0, turn);
  }
}
