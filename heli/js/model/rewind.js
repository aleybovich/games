// The last thirty seconds: snapshots of the whole simulation, poses in between for drawing a replay, and going
// back to fly on from an earlier moment. Pure.
//
// The simulation state is plain data, so a snapshot is its JSON text. One is kept every REWIND.SNAPSHOT_EVERY_S
// for REWIND.SECONDS. Events are not part of a snapshot: they belong to the step that made them.
import { REWIND } from './config.js';
import { lerp, angleDelta } from './rng.js';

const KEEP = Math.round(REWIND.SECONDS / REWIND.SNAPSHOT_EVERY_S) + 1;
const NO_EVENTS = [];
const HELI_LINEAR = ['x', 'y', 'z', 'speed', 'vs', 'agl', 'rotor', 'hp', 'fuelL', 'gunHeat', 'lock', 'flareCover', 'service'];
const HELI_ANGLES = ['yaw', 'pitch', 'roll', 'turretYaw', 'turretPitch'];

/** An empty history. It lives beside the state (game.history), never inside it. */
export function createHistory() {
  return { times: [], snaps: [], from: null, to: null };
}
function forget(history) {
  history.times.length = 0;
  history.snaps.length = 0;
  history.from = null;
  history.to = null;
}
/** Call after every step: keeps a snapshot when the last one is old enough. */
export function record(history, state) {
  const times = history.times, snaps = history.snaps;
  const last = times.length ? times[times.length - 1] : -Infinity;
  if (state.t < last) forget(history);                       // a new sortie began on an old history
  else if (state.t - last < REWIND.SNAPSHOT_EVERY_S - 1e-6) return;
  const events = state.events;
  state.events = NO_EVENTS;
  snaps.push(JSON.stringify(state));
  state.events = events;
  times.push(state.t);
  while (times.length > KEEP) {
    times.shift();
    snaps.shift();
  }
}
/** The stretch of simulation time the history covers: { from, to } in seconds. */
export function span(history) {
  const times = history.times;
  if (times.length === 0) return { from: 0, to: 0 };
  return { from: times[0], to: times[times.length - 1] };
}
/** The index of the last snapshot at or before t (0 when t is earlier than all of them). */
function indexAt(history, t) {
  const times = history.times;
  let index = 0;
  for (let i = 0; i < times.length && times[i] <= t + 1e-9; i++) index = i;
  return index;
}
/** A parsed snapshot, kept while the replay stays between the same two. */
function parsed(history, index, slot) {
  const kept = history[slot];
  const time = history.times[index];
  if (kept && kept.time === time) return kept;
  const state = JSON.parse(history.snaps[index]);
  const byId = new Map();
  for (const ent of state.ents) byId.set(ent.id, ent);
  for (const shot of state.shots) byId.set(shot.id, shot);
  history[slot] = { time, state, byId };
  return history[slot];
}
const turn = (a, b, share) => a + angleDelta(a, b) * share;

function heliPose(a, b, share) {
  const heli = { ...a, warn: { ...a.warn } };
  for (const key of HELI_LINEAR) heli[key] = lerp(a[key], b[key], share);
  for (const key of HELI_ANGLES) heli[key] = turn(a[key], b[key], share);
  return heli;
}
function entPose(a, b, share) {
  return {
    id: a.id, kind: a.kind, cls: a.cls, side: a.side, alive: a.alive, burning: a.burning, seen: a.seen,
    x: lerp(a.x, b.x, share), y: lerp(a.y, b.y, share), z: lerp(a.z, b.z, share),
    yaw: turn(a.yaw, b.yaw, share), pitch: turn(a.pitch, b.pitch, share), roll: turn(a.roll, b.roll, share),
    speed: lerp(a.speed, b.speed, share), hp: a.hp, track: a.track, look: a.look, load: a.load,
  };
}
function shotPose(a, b, share, ahead) {
  const pose = { id: a.id, kind: a.kind, owner: a.owner, x: a.x, y: a.y, z: a.z, vx: a.vx, vy: a.vy, vz: a.vz };
  if (b) {
    pose.x = lerp(a.x, b.x, share);
    pose.y = lerp(a.y, b.y, share);
    pose.z = lerp(a.z, b.z, share);
    return pose;
  }
  pose.x += a.vx * ahead;                                     // it burst before the next snapshot: carry it on
  pose.y += a.vy * ahead;
  pose.z += a.vz * ahead;
  return pose;
}
/** Our air defence: what it does is times, what it has in the air moves as shots do. */
function guardPose(a, b, share, ahead) {
  const { f16 } = a, then = b && b.f16 && b.f16.on ? b.f16 : null;
  const plane = f16 && f16.on ? { ...f16, ...shotPose(f16, then, share, ahead), yaw: turn(f16.yaw, (then || f16).yaw, share), roll: lerp(f16.roll, (then || f16).roll, share) } : null;
  return { units: a.units, f16: plane, air: a.air.map(one => ({ ...shotPose(one, b && b.air.find(other => other.id === one.id), share, ahead), t: one.t + ahead })) };
}
/** The fuel truck's visit is a clock (tanker-act.js): its moment is the snapshot's and the time since. */
function tankerPose(a, b, ahead) {
  if (!a) return null;
  return { ...a, t: a.t + ahead, doneAt: b && b.hx === a.hx && b.t >= a.t ? b.doneAt : a.doneAt };
}
/**
 * What to draw at simulation time t: { t, heli, ents, shots, flares, wing, guard, tanker, crew, ruins, felled, fires, assets, bases }, interpolated between the two snapshots
 * round t (angles the short way round). Only what drawing needs; it is not a state to fly on from.
 */
export function poseAt(history, t) {
  const times = history.times;
  if (times.length === 0) return null;
  const index = indexAt(history, t);
  const next = Math.min(index + 1, times.length - 1);
  const from = parsed(history, index, 'from'), to = parsed(history, next, 'to');
  const gap = to.time - from.time;
  const share = gap > 0 ? Math.min(1, Math.max(0, (t - from.time) / gap)) : 0;
  const ahead = share * gap;
  const pose = { t: from.time + ahead, heli: heliPose(from.state.heli, to.state.heli, share), ents: [], shots: [], flares: [] };
  // the land as it stood then: what had burnt, what had fallen, which landmarks were left (the scenery follows these)
  const wing = from.state.wing, then = to.state.wing;
  if (wing) {
    pose.wing = { ...wing };
    for (const key of ['x', 'y', 'z', 'speed']) pose.wing[key] = lerp(wing[key], (then || wing)[key], share);
    for (const key of ['yaw', 'pitch', 'roll', 'turretYaw', 'turretPitch']) pose.wing[key] = turn(wing[key], (then || wing)[key], share);
  }
  if (from.state.front && from.state.front.guard) pose.guard = guardPose(from.state.front.guard, to.state.front && to.state.front.guard, share, ahead);
  if (from.state.front) pose.front = { ground: from.state.front.ground };       // (that there is a war on the ground: game/troop-view.js)
  pose.tanker = tankerPose(from.state.tanker, to.state.tanker, ahead);
  pose.crew = from.state.crew ? { ...from.state.crew, t: from.state.crew.t + ahead } : null;       // (a clock too: crew-act.js)
  pose.ruins = from.state.ruins;
  pose.felled = from.state.felled;
  pose.fires = from.state.fires;
  pose.assets = from.state.assets;
  pose.bases = from.state.bases;
  for (const ent of from.state.ents) {
    const later = to.byId.get(ent.id);
    if (later || share < 0.5) pose.ents.push(entPose(ent, later || ent, share));
  }
  for (const ent of to.state.ents) {
    if (!from.byId.has(ent.id) && share >= 0.5) pose.ents.push(entPose(ent, ent, 0));
  }
  for (const shot of from.state.shots) pose.shots.push(shotPose(shot, to.byId.get(shot.id), share, ahead));
  for (const flare of from.state.flares) {
    if (flare.life <= ahead) continue;
    pose.flares.push({ x: flare.x + flare.vx * ahead, y: flare.y + flare.vy * ahead, z: flare.z + flare.vz * ahead, life: flare.life - ahead });
  }
  return pose;
}
/**
 * A full copy of the state as it was at (or just before) t, to fly on from. The history forgets everything after
 * that moment. Returns null when there is no history.
 */
export function restore(history, t) {
  const times = history.times;
  if (times.length === 0) return null;
  const index = indexAt(history, t);
  const state = JSON.parse(history.snaps[index]);
  state.events = [];
  times.length = index + 1;
  history.snaps.length = index + 1;
  history.from = null;
  history.to = null;
  return state;
}
