// Our own air defence in the endless world (its places: guard-posts.js): gun trucks, Gepards, two missile batteries and
// teams with interceptor drones. Each shoots at whatever it can reach for as long as it has something to shoot with; what gets
// past them does so because they miss, are busy, are loading or have run dry. All in the ledger, plain data:
//
//   state.front.guard
//     units   one for each of GUARDS: { id, left (rounds, missiles or drones in the weapon), store (more beside it), loadT (when what
//             is being loaded is in, 0: nothing is), doneS (seconds of loading done while hours went by at once), dueH (the hour the lorry comes with more, 0: none is needed), target (an
//             entity's id, or 0), lookT (when it looks round again), fireT (when it may fire), burst (seconds left of the
//             burst), said (a burst's shot was heard at), shotAt, wonAt (when it last fired, and last brought one down),
//             armAt (a team readies a drone since then, or 0), outH and wreck (guard-hunt.js) }
//     air     missiles and interceptors on their way: { id, kind: 'irist' | 'aim120' | 'interceptor', post (-1: the F-16), target, x, y, z, vx, vy, vz, v
//             (its speed), t, tries, next (the time of its next pass) }
//     saidT   when Control last had a word about them. stopped: how many they have brought down
//     jammed  how many have lost their way (jam.js). tickT: what is done once a second is done again then. hunt: guard-hunt.js. f16: fighter.js
import { AIR, GUARD, JAM, WORLD } from './config.js';
import { askFighter, landFighter, newFighter, stepFighter } from './fighter.js';
import { isOut, newHunt, stepHunt } from './guard-hunt.js';
import { GUARDS, shootersOf } from './guard-posts.js';
import { isJammable, jamPerS, loseWay } from './jam.js';
import { clearSight } from './obstacles.js';
import { nextRandom } from './rng.js';
import { radio } from './spawn.js';
import { AIMS, aimAt, pointOf } from './unit-rig.js';
import * as LAUNCHER from './actors/sam-launcher.js';
import * as STAND from './actors/interceptor-stand.js';
import { killEntity } from './weapons.js';

const newPost = post => ({ id: post.id, left: GUARD[post.kind].MAG, store: GUARD[post.kind].STORE, loadT: 0, doneS: 0, dueH: 0, target: 0, lookT: 0, fireT: 0, burst: 0, said: 0, shotAt: -1e6, wonAt: -1e6, armAt: 0, outH: 0, wreck: false });
export const newGuard = (hours = 0) => ({ units: GUARDS.map(newPost), air: [], saidT: -1e6, stopped: 0, jammed: 0, tickT: 0, hunt: newHunt(hours), f16: newFighter() });
/** What was saved, by this version or one with other posts: nothing in the air, and every post with the ammunition it had, one that is not known as new. */
export function mendGuard(saved, hours = 0) {
  const guard = newGuard(hours);
  if (!saved || !Array.isArray(saved.units)) return guard;
  guard.stopped = Number.isFinite(saved.stopped) ? saved.stopped : 0;
  if (saved.f16 && Number.isFinite(saved.f16.dueH)) guard.f16.dueH = saved.f16.dueH;
  guard.units.forEach((unit, n) => {
    const had = saved.units.find(one => one && one.id === unit.id), spec = GUARD[GUARDS[n].kind];
    if (!had || ![had.left, had.store, had.dueH].every(Number.isFinite)) return;
    unit.left = Math.max(0, Math.min(spec.MAG, had.left));
    unit.store = Math.max(0, Math.min(spec.STORE, had.store));
    unit.dueH = had.dueH;
    unit.outH = Number.isFinite(had.outH) ? had.outH : 0;
    unit.wreck = unit.outH > 0 && had.wreck === true;
  });
  return guard;
}

const isRaider = ent => ent.alive && ent.cls === 'air' && !AIR[ent.kind].gunship && !AIR[ent.kind].fpv;
const byId = (state, id) => { for (const ent of state.ents) if (ent.id === id) return ent; return null; };
const apart = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const SLOW_LAST_M = 1e6;
const isFast = ent => AIR[ent.kind].speedMs >= GUARD.FAST_MS;

/** Whether something is on the way to it, or another team is about to send something. */
const isTaken = (guard, ent, mine) => guard.air.some(one => one.target === ent.id) || guard.units.some(unit => unit !== mine && unit.armAt && unit.target === ent.id);

/** A jet that comes nearly straight at a team: the one moment in which their drones can meet it. A cruise missile is too fast even so. */
const comesAt = (at, ent, range, spec) => ent.kind === 'geran3' && range > spec.AHEAD_M
  && (at.x - ent.x) * ent.vx + (at.z - ent.z) * ent.vz > spec.AHEAD_COS * Math.hypot(at.x - ent.x, at.z - ent.z) * Math.hypot(ent.vx, ent.vz);
/** How far off a post has this one in its reach; Infinity when it cannot shoot at it. */
function reachTo(state, map, unit, post, at, ent) {
  const spec = GUARD[post.kind], { guard } = state.front, range = apart(at, ent);
  if (range > spec.REACH_M) return Infinity;
  if (post.kind === 'team') return (isFast(ent) && ((ent.ai.tried || []).includes(post.id) || !comesAt(at, ent, range, spec))) || isTaken(guard, ent, unit) ? Infinity : range;
  if (post.kind === 'battery') return range < spec.LEAST_M || (!isFast(ent) && range > spec.INNER_M) || isTaken(guard, ent, unit) ? Infinity : range;
  return clearSight(state, map, at.x, at.y + GUARD.EYE_M, at.z, ent.x, ent.y, ent.z) ? range : Infinity;
}
/** The nearest it can reach, a fast one before any other (a team: after any other); the one it has is kept while it can. */
function look(state, map, unit, post, at) {
  const had = unit.target ? byId(state, unit.target) : null;
  if (had && isRaider(had) && reachTo(state, map, unit, post, at, had) < Infinity) return had;
  let best = null, least = Infinity;
  for (const ent of state.ents) {
    if (!isRaider(ent)) continue;
    const range = reachTo(state, map, unit, post, at, ent) + (isFast(ent) === (post.kind === 'team') ? SLOW_LAST_M : 0);
    if (range < least) { least = range; best = ent; }
  }
  return best;
}

// ---- guns -------------------------------------------------------------------------------------------------------

const turns = { turret: 0, tilt: 0 }, from = { x: 0, y: 0, z: 0 };
/** Where the n-th burst of a gun that aims at `goal` leaves, into out. */
export function gunMuzzle(at, goal, n, out) {
  const aim = AIMS[at.kind];
  aimAt(aim, at.yaw, goal.x - at.x, goal.y - at.y - GUARD.AXLE_M, goal.z - at.z, turns);
  return pointOf(aim.module, aim.guns[n % aim.guns.length], { [aim.turret]: turns.turret, [aim.tilt]: turns.tilt }, at, out);
}
const lead = { x: 0, y: 0, z: 0 };
/** A burst goes out: seen and heard only from near, a dice either way when it is over. */
function shoot(state, unit, post, at, ent, dt) {
  const spec = GUARD[post.kind], { heli } = state;
  unit.burst -= dt;
  unit.shotAt = state.t;
  if (state.t >= unit.said && Math.hypot(at.x - heli.x, at.z - heli.z) < GUARD.SEEN_M) {
    unit.said = state.t + spec.EVERY_S;
    const time = apart(at, ent) / GUARD.ROUND_MS, off = GUARD.OFF_M * apart(at, ent) / 1000;
    lead.x = ent.x + ent.vx * time + (nextRandom(state) - 0.5) * off;
    lead.y = ent.y + ent.vy * time + (nextRandom(state) - 0.5) * off;
    lead.z = ent.z + ent.vz * time + (nextRandom(state) - 0.5) * off;
    gunMuzzle(at, lead, Math.floor(state.t / spec.EVERY_S), from);
    state.events.push({ type: 'gun', from: -3, x: from.x, y: from.y, z: from.z, tx: lead.x, ty: lead.y, tz: lead.z, hit: false });
  }
  if (unit.burst > 0) return;
  unit.burst = 0;
  unit.fireT = state.t + spec.REST_S;
  const share = Math.min(1, apart(at, ent) / spec.REACH_M);
  const slow = Math.min(1, AIR.geran2.speedMs / AIR[ent.kind].speedMs), odds = spec.HIT * (1 - share * share) * slow * (GUARD.SMALL[ent.kind] || 1);
  if (nextRandom(state) < odds) won(state, unit, post, ent);
}
function won(state, unit, post, ent) {
  const { guard } = state.front, { heli } = state;
  killEntity(state, ent, 'guns');
  unit.wonAt = state.t;
  unit.target = 0;
  guard.stopped += 1;
  if (Math.hypot(ent.x - heli.x, ent.z - heli.z) < GUARD.WORD_M) word(state, `Control: the ${post.name} ${WON[post.kind]}.`);
}
function word(state, text) {
  const { guard } = state.front;
  if (state.t - guard.saidT < GUARD.WORD_S) return;
  guard.saidT = state.t;
  radio(state, text);
}
const WON = { truck: 'have shot one down', gepard: 'has shot one down', battery: 'has hit one', team: 'has rammed one', f16: 'has shot one down' };
const F16 = { kind: 'f16', name: 'F-16' };

// ---- missiles and interceptor drones ----------------------------------------------------------------------------

/** Where the next one of a post stands before it leaves, into out: the open end of a tube, the top of a pad. n: how many are left. */
export function berthOf(at, kind, n, out) {
  return kind === 'battery' ? pointOf(LAUNCHER, 'tube' + Math.max(1, Math.min(8, n)), { canisters: GUARD.TUBES_RAD }, at, out)
    : pointOf(STAND, 'pad' + Math.max(1, Math.min(3, n)), {}, at, out);
}
function letGo(state, unit, post, at, ent) {
  const spec = GUARD[post.kind], missile = post.kind === 'battery', one = { id: state.nextId++, kind: missile ? 'irist' : 'interceptor', post: GUARDS.indexOf(post), target: ent.id, x: 0, y: 0, z: 0, vx: 0, vy: spec.OFF_MS, vz: 0, v: spec.OFF_MS, t: 0, tries: 0, next: 0 };
  berthOf(at, post.kind, unit.left, one);
  state.front.guard.air.push(one);
  if (!missile && isFast(ent)) ent.ai.tried = [...(ent.ai.tried || []), post.id];             // once, each team
  unit.shotAt = state.t;
  unit.armAt = 0;
  unit.left -= 1;
  unit.fireT = state.t + spec.REST_S;
  if (missile && !unit.left) word(state, `Control: the ${post.name} is out of missiles. ${unit.store ? 'It is reloading.' : 'More are on the way by lorry.'}`);
  if (missile && apart(at, state.heli) < GUARD.SEEN_M) state.events.push({ type: 'launch', kind: 'samRadar', owner: -3, x: one.x, y: one.y, z: one.z });
}
/** One of them flies on. False when it is over. */
function fly(state, map, one, dt) {
  const { guard } = state.front, missile = one.kind !== 'interceptor', post = one.post < 0 ? F16 : GUARDS[one.post], spec = GUARD[post.kind], ent = one.target ? byId(state, one.target) : null;
  one.t += dt;
  const fast = !missile && ent && isFast(ent), nears = fast ? ((one.x - ent.x) * ent.vx + (one.y - ent.y) * ent.vy + (one.z - ent.z) * ent.vz) / (apart(one, ent) || 1) : 0;
  // (a jet that has gone past is not caught up with)
  const after = ent && isRaider(ent) && one.t < spec.LIFE_S && one.tries < (fast ? 1 : spec.TRIES) && (!fast || nears > 0);
  if (!after) one.target = 0;                                       // (somebody else may have it now)
  if (!after && missile) return false;
  if (!after) {
    // (nobody flies it any more: it slows down and sinks to the ground)
    const k = 1 - Math.exp(-dt);
    one.vx -= one.vx * k; one.vz -= one.vz * k; one.vy += (-GUARD.SINK_MS - one.vy) * k;
    one.v = Math.hypot(one.vx, one.vy, one.vz);
    one.x += one.vx * dt; one.y += one.vy * dt; one.z += one.vz * dt;
    return one.y > map.heightAt(one.x, one.z) && one.t < spec.LIFE_S + GUARD.DOWN_S;
  }
  let wx = one.vx, wy = one.vy, wz = one.vz;
  if (one.t > spec.UP_S) {
    const time = fast ? apart(one, ent) / (spec.TOP_MS + nears) : Math.min(6, apart(one, ent) / spec.TOP_MS), low = map.heightAt(one.x, one.z) + GUARD.CLEAR_M;
    wx = ent.x + ent.vx * time - one.x; wy = Math.max(ent.y + ent.vy * time, low) - one.y; wz = ent.z + ent.vz * time - one.z;
  }
  one.v = Math.min(spec.TOP_MS, one.v + spec.ACCEL_MS2 * dt);
  // (the way it points turns, and what it does is its speed along that way: the same at any length of a step)
  const far = Math.hypot(wx, wy, wz) || 1, was = Math.hypot(one.vx, one.vy, one.vz) || 1, k = 1 - Math.exp(-spec.TURN * dt);
  const x = one.vx / was * (1 - k) + wx / far * k, y = one.vy / was * (1 - k) + wy / far * k, z = one.vz / was * (1 - k) + wz / far * k, long = Math.hypot(x, y, z) || 1;
  one.vx = x / long * one.v; one.vy = y / long * one.v; one.vz = z / long * one.v;
  // how near this step takes it: the nearest point of its way through it
  const dx = ent.x - one.x, dy = ent.y - one.y, dz = ent.z - one.z, step = one.v * dt;
  const along = Math.max(0, Math.min(step, (dx * one.vx + dy * one.vy + dz * one.vz) / one.v)), share = along / one.v;
  const range = Math.hypot(dx - one.vx * share, dy - one.vy * share, dz - one.vz * share);
  one.x += one.vx * dt; one.y += one.vy * dt; one.z += one.vz * dt;
  if (one.t > spec.UP_S && one.y < map.heightAt(one.x, one.z)) return false;
  if (one.t < one.next || range > spec.FUZE_M) return true;
  one.tries += 1;
  if (nextRandom(state) < (fast ? spec.FAST_HIT : spec.HIT)) { won(state, one.post < 0 ? guard.f16 : guard.units[one.post], post, ent); return false; }
  if (missile) { state.events.push({ type: 'explode', x: one.x, y: one.y, z: one.z, size: 6, kind: 'air' }); return false; }
  one.next = one.t + GUARD.ROUND_AGAIN_S;
  return true;
}

// ---- ammunition -------------------------------------------------------------------------------------------------

/** A lorry is sent for when half the store is gone, and fills it. */
function order(front, unit, spec) {
  if (unit.dueH && front.hours >= unit.dueH) { unit.store = spec.STORE; unit.dueH = 0; }
  if (!unit.dueH && unit.store < spec.STORE / 2) unit.dueH = front.hours + spec.SUPPLY_H;
}
/** Loading goes on while there is nothing to shoot at, or nothing to shoot with. */
function tend(front, unit, spec, t) {
  order(front, unit, spec);
  if (unit.loadT && t >= unit.loadT) {
    const more = Math.min(spec.LOAD_N, unit.store, spec.MAG - unit.left);
    unit.left += more;
    unit.store -= more;
    unit.loadT = 0;
  }
  if (!unit.loadT && unit.store > 0 && unit.left < spec.MAG && unit.burst <= 0 && (!unit.target || unit.left < spec.SHOT)) unit.loadT = t + spec.LOAD_S;
}
export const canFire = (unit, post) => !isOut(unit) && unit.left >= GUARD[post.kind].SHOT;
const WHAT = { truck: 'rounds', gepard: 'rounds', battery: 'missiles', team: 'drones' };
/** What a post has, in a few words. */
export function leftWords(unit, post) {
  if (isOut(unit)) return unit.wreck ? 'destroyed' : 'damaged';
  if (post.kind === 'jammer') return 'jamming';
  if (canFire(unit, post)) return `${unit.left} ${unit.left === 1 ? WHAT[post.kind].slice(0, -1) : WHAT[post.kind]}${unit.loadT ? ', loading' : ''}`;
  return unit.store > 0 ? 'reloading' : 'empty, waiting for the lorry';
}

// ---- a step -----------------------------------------------------------------------------------------------------

/** The stations at work on whatever flies in their reach and can be jammed. */
function jam(state, map) {
  const { guard, day } = state.front, places = shootersOf(map);
  for (const ent of state.ents) {
    if (!isJammable(ent)) continue;
    let hold = 0, who = null;
    for (let n = 0; n < GUARDS.length; n++) {
      if (GUARDS[n].kind !== 'jammer' || isOut(guard.units[n])) continue;
      const at = places[n], more = jamPerS(ent.kind, apart(at, ent));
      if (!more || !clearSight(state, map, at.x, at.y + JAM.MAST_M, at.z, ent.x, ent.y, ent.z)) continue;
      hold += more;
      who = GUARDS[n];
    }
    if (!hold || nextRandom(state) >= 1 - Math.exp(-hold * JAM.EVERY_S)) continue;
    if (JAM.KINDS[ent.kind].by === 'satellites') { guard.jammed += 1; day.stopped += 1; }
    loseWay(state, ent);
    if (Math.hypot(ent.x - state.heli.x, ent.z - state.heli.z) < GUARD.WORD_M) word(state, `Control: the ${who.name} has thrown one off its course.`);
  }
}
export function stepGuard(state, map, dt) {
  const { front } = state, { guard } = front, places = shootersOf(map), { t } = state;
  const fast = guard.f16.on || t >= guard.tickT ? state.ents.filter(ent => isRaider(ent) && isFast(ent) && ent.seen) : [];
  if (t >= guard.tickT) {
    guard.tickT = t + JAM.EVERY_S;
    askFighter(state, fast);
    jam(state, map);
    stepHunt(state, map);
  }
  for (let n = 0; n < guard.units.length; n++) {
    const unit = guard.units[n], post = GUARDS[n], spec = GUARD[post.kind], at = places[n], guns = post.kind === 'truck' || post.kind === 'gepard';
    if (post.kind === 'jammer' || isOut(unit)) continue;
    tend(front, unit, spec, t);
    if (t >= unit.lookT && unit.burst <= 0) {
      unit.lookT = t + GUARD.LOOK_S * (0.8 + 0.4 * n / guard.units.length);
      const ent = look(state, map, unit, post, at), had = unit.target;
      unit.target = ent ? ent.id : 0;
      if (unit.target !== had) unit.armAt = 0;
      if (ent && ent.id !== had) unit.fireT = Math.max(unit.fireT, t + GUARD.AIM_S);
    }
    if (!unit.target || t < unit.fireT) continue;
    const ent = byId(state, unit.target);
    if (!ent || !ent.alive) { unit.target = unit.burst = unit.armAt = 0; continue; }
    if (unit.burst <= 0) {
      if (canFire(unit, post) && post.kind !== 'team') unit.loadT = 0;                 // what was being loaded can wait
      if (!canFire(unit, post) || (unit.loadT && post.kind !== 'team')) { unit.armAt = 0; continue; }
      if (guns) { unit.burst = spec.BURST_S; unit.left -= spec.SHOT; }
    }
    if (guns) { shoot(state, unit, post, at, ent, dt); continue; }
    if (post.kind === 'team') {
      if (guard.air.some(one => one.post === n && one.target)) { unit.armAt = 0; continue; }                  // one pilot flies one
      if (!unit.armAt) { unit.armAt = t; continue; }
      if (t - unit.armAt < spec.ARM_S) continue;
    }
    letGo(state, unit, post, at, ent);
  }
  stepFighter(state, fast, dt, ent => isTaken(guard, ent, null), ent => {
    const { f16 } = guard;
    guard.air.push({ id: state.nextId++, kind: 'aim120', post: -1, target: ent.id, x: f16.x, y: f16.y - 2, z: f16.z, vx: f16.vx, vy: 0, vz: f16.vz, v: GUARD.f16.FLIES_MS, t: 0, tries: 0, next: 0 });
  });
  if (guard.air.length) guard.air = guard.air.filter(one => fly(state, map, one, dt));
}
/** The clock is about to go on by some hours in which nobody flies: what is in the air is over, and nobody has a target. */
export function passGuard(front) {
  front.guard.air = [];
  landFighter(front);
  for (const unit of front.guard.units) unit.target = unit.burst = unit.armAt = unit.loadT = unit.doneS = 0;
}
/** ... and some of those hours: the lorries come, and what they bring is loaded as fast as ever. */
export function restGuard(front, hours) {
  const { units } = front.guard;
  for (let n = 0; n < units.length; n++) {
    const unit = units[n], spec = GUARD[GUARDS[n].kind];
    if (isOut(unit)) continue;
    order(front, unit, spec);
    if (!unit.store || unit.left >= spec.MAG) { unit.doneS = 0; continue; }         // nothing to load, or no room
    unit.doneS += hours * 3600 / WORLD.CLOCK;
    const times = Math.floor(unit.doneS / spec.LOAD_S), more = Math.min(unit.store, spec.MAG - unit.left, spec.LOAD_N * times);
    unit.doneS -= times * spec.LOAD_S;
    unit.left += more;
    unit.store -= more;
  }
}
