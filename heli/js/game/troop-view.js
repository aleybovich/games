// The troops along the front, drawn (their rules: model/front-field.js): trenches, men, guns and tanks that are no targets of their
// own, and the shooting between the lines, which is a show: what it does is for the war to say (model/ground/). views.js lends its
// models and its pools.
import { footOf, isShown, poseUnit } from '../engine/models.js';
import { simEvent } from '../engine/fx.js';
import { sceneryTrodden } from '../engine/scenery.js';
import { troopsFor } from '../model/front-field.js';

const NOTHING = [];
const SEEN_M = 7000, STEP_S = 0.34, AHEAD_S = 1.5;
const FOOT_M = [3, 1.5], LEAN_MOST_RAD = 0.25, LEAN_SEEN_M = 1500;     // how a thing stands on a slope: felt so far along and across
const turn = { px: 0, look: 0, load: 0, rolled: 0, aims: false, turret: 0, tilt: 0 };
const lean = slope => Math.max(-LEAN_MOST_RAD, Math.min(LEAN_MOST_RAD, Math.atan(slope)));
/** Turns a group as the ground lies under it: it stands on its wheels, not in the slope. */
export function leanOnGround(group, map, x, z, yaw, [long, wide] = FOOT_M) {
  const s = Math.sin(yaw), c = Math.cos(yaw);
  group.rotation.x = lean((map.heightAt(x + s * long, z - c * long) - map.heightAt(x - s * long, z + c * long)) / (2 * long));
  group.rotation.z = lean((map.heightAt(x + c * wide, z + s * wide) - map.heightAt(x - c * wide, z - s * wide)) / (2 * wide));
}

/** pose: the state, or a moment of the replay. viewOf(id, kind, wreck): views.js's. pixels: a metre at one metre. */
export function drawTroops(pose, map, eye, pixels, dt, viewOf) {
  if (!pose.front || !pose.front.ground) { sceneryTrodden(NOTHING); return; }
  const { t, list, cleared } = troopsFor(map, pose), ahead = Math.max(0, Math.min(AHEAD_S, pose.t - t)), foot = Math.floor(pose.t / STEP_S) % 2;
  sceneryTrodden(cleared);
  for (const one of list) {
    const x = one.x + one.vx * ahead, z = one.z + one.vz * ahead, distance = Math.hypot(x - eye.x, z - eye.z);
    turn.px = pixels / Math.max(1, distance);
    if (distance > SEEN_M || !isShown(one.kind, turn.px)) continue;
    const { group } = viewOf(one.id, one.kind.startsWith('walking') && foot ? one.kind + '2' : one.kind, one.burnt);
    group.position.set(x, map.heightAt(x, z), z);
    group.rotation.set(0, -one.yaw, 0, 'YXZ');
    if (distance < LEAN_SEEN_M) leanOnGround(group, map, x, z, one.yaw, footOf(one.kind) || FOOT_M);
    poseUnit(group, dt, turn);
  }
  if (dt > 0) shootAcross(pose, map, list, eye, dt);
}

// ---- the shooting between the lines -----------------------------------------------------------------------------

/** kind: how often one of them shoots (seconds), how far it reaches, what falls there (metres; 0: bullets), how high it shoots from. */
const SHOOTS = {
  kneeling: [1.6, 420, 0, 1.3], lying: [1.4, 420, 0, 0.4], nest: [0.8, 700, 0, 1], tank: [7, 1300, 5, 1.9], leopard: [7, 1300, 5, 1.9],
  ifv: [2.2, 1000, 0, 1.9], m113: [1.8, 800, 0, 2.2], mortar: [9, 2900, 4, 1.8], gunpit: [11, 0, 0, 2.4],
};
const SHOT_SEEN_M = 5000, NEAR_M = 2500;
const burst = { type: 'gun', from: 0, x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0, hit: false }, shell = { type: 'explode', x: 0, y: 0, z: 0, size: 4, kind: 'ground' };
function shootAcross(pose, map, list, eye, dt) {
  for (const ent of pose.ents) if (ent.alive && ent.ai && ent.ai.fires) shoot(ent, ent.kind, 'them', map, eye, dt);
  for (const one of list) if (one.state === 'firing') shoot(one, one.kind.replace(/(us|them)$/, ''), one.side, map, eye, dt);
}
function shoot(from, kind, side, map, eye, dt) {
  const how = SHOOTS[kind], distance = Math.hypot(from.x - eye.x, from.z - eye.z);
  if (!how || distance > SHOT_SEEN_M || Math.random() > dt / how[0] * (distance > NEAR_M ? 0.4 : 1)) return;
  const [, reach, size, up] = how, yaw = from.yaw + (Math.random() - 0.5) * 0.35, far = (reach || 300) * (0.55 + 0.45 * Math.random());
  burst.from = side === 'us' ? -2 : 0;
  burst.x = from.x + Math.sin(yaw) * 3; burst.y = map.heightAt(from.x, from.z) + up; burst.z = from.z - Math.cos(yaw) * 3;
  burst.tx = from.x + Math.sin(yaw) * far; burst.tz = from.z - Math.cos(yaw) * far;
  const ground = map.heightAt(burst.tx, burst.tz);
  // (a howitzer and a mortar shoot over everything: only the flash is seen)
  burst.ty = kind === 'gunpit' || kind === 'mortar' ? burst.y + far * 1.2 : ground;
  simEvent(burst);
  if (!size) return;
  shell.x = burst.tx; shell.y = ground; shell.z = burst.tz; shell.size = size;
  shell.kind = map.isWater(shell.x, shell.z) ? 'water' : 'ground';
  simEvent(shell);
}
