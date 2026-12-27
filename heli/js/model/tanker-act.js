// What the fuel truck and its driver do, second by second: a list of stages worked out from the plan of the visit
// (tanker-way.js), and where everything is at a moment of it (tankerAct). The visit is a clock and nothing else, so
// a moment of a replay is drawn by asking for that moment. The moves themselves are the designer's
// (actors/person-moves.js): here is only which one, how far into it, and where the person stands. Pure.
//
// Angles called `turn` are the models' own: see tanker-way.js.
import { TANKER } from './config.js';
import { MOVES } from './actors/person-moves.js';
import { POINTS as TRUCK, JOINTS as TRUCK_JOINTS, WHEEL_RADIUS_M } from './actors/fuel-truck.js';
import { JOINTS as PERSON_JOINTS } from './actors/person.js';
import { FILLER, STRIDE_M, REAR_M, WHEELBASE_M, hoseWalkM, wayAt } from './tanker-way.js';
import { clamp, smoothstep, angleDelta } from './rng.js';

const QUARTER = Math.PI / 2;
const STEP = TRUCK.doorStep.at, STAND = TRUCK.cabinetStand.at;
/** The driver in the seat: the person's origin in the truck's frame, sitting. */
export const SEAT = TRUCK.driverSeat.at.map((v, k) => v - PERSON_JOINTS.hips.at[k]);
const SIDE_M = STEP[2] - STAND[2], BACK_M = STEP[0] - STAND[0];      // the walk along the truck, and round its corner

// ---- walking ----------------------------------------------------------------------------------------------------
// A walk begins and ends where the feet pass each other (a quarter into the cycle). The stride grows from nothing
// over the first step and the one after it (`share`, by the cycles walked), and shrinks the same way at the end; the
// person moves by just so much that the foot on the ground stays where it was put (`grown`). The walk to the filler
// ends on a full stride instead, where the next move begins.
const PASSING = 0.25, GROW = 0.75, LOST = 0.25;       // (LOST: the cycles' worth of way those short steps cost)
const eased = u => u * u * (3 - 2 * u);
const share = p => (p <= 0 ? 0 : p < 0.25 ? 0.5 * eased(p / 0.25) : p < GROW ? 0.5 + 0.5 * eased((p - 0.25) / 0.5) : 1);
const grown = p => (p <= 0.25 ? share(p) * Math.max(0, p) : p < GROW ? share(p) * (p - 0.5) + 0.25 : p - LOST);
/** A walk of `metres`: { cycles, stride (a share of the move's own), stops (it shrinks to a stand at the end), seconds }. */
function walkOf(move, metres, stops = true) {
  const { travel, seconds } = MOVES[move];
  const cycles = stops ? Math.ceil((metres / travel + 2 * LOST - 1e-6) * 2) / 2 : metres / travel + LOST;
  return { move, metres, cycles, stops, stride: metres / (travel * (cycles - (stops ? 2 : 1) * LOST)), seconds: cycles * seconds * (stops ? 1 : 1.03) };
}
/** Puts the walk's step at `u` (0..1 of its time) into the person; returns the metres walked. */
function stepWalk(walk, u, person) {
  const slow = 0.88, pace = 2 / (1 + slow);
  const p = walk.cycles * (walk.stops ? u : u < slow ? pace * u : 1 - (1 - u) ** 2 * pace / (2 * (1 - slow)));
  const left = walk.cycles - p, { travel } = MOVES[walk.move];
  person.move = walk.move;
  person.phase = (PASSING + p) % 1;
  person.stride = walk.stride * (walk.stops ? Math.min(share(p), share(left)) : share(p));
  const cycles = walk.stops && left < GROW ? walk.cycles - 2 * LOST - grown(left) : grown(p);
  return walk.stride * travel * cycles;
}
const WALK_SIDE = walkOf('walk', SIDE_M), WALK_BACK = walkOf('walk', BACK_M);
const HOSE_OUT = new Map(), HOSE_BACK = new Map();
for (const strides of [6, 7]) {
  HOSE_OUT.set(strides, walkOf('walkCarry', hoseWalkM(strides), false));
  HOSE_BACK.set(strides, walkOf('walkCarry', hoseWalkM(strides)));
}

// ---- the stages -------------------------------------------------------------------------------------------------

const TURN_S = 1.05, OPEN_S = 0.9, SETTLE_S = 0.5;
const { SPEED_MS: V, BRAKE_MS2: BRAKE, PULL_MS2: PULL } = TANKER;
const comeSeconds = run => run / V + V / (2 * BRAKE), goSeconds = run => run / V + V / (2 * PULL);
const S = name => MOVES[name].seconds;
/** [name, seconds] up to the moment the fuel flows, and from the moment it has stopped. */
const before = plan => [
  ['come', comeSeconds(plan.come.run)], ['open', SETTLE_S + OPEN_S], ['out', S('climbOut')], ['turnRear', TURN_S], ['walkRear', WALK_SIDE.seconds],
  ['corner', TURN_S], ['walkBack', WALK_BACK.seconds], ['face', TURN_S], ['cabinet', S('openCabinet')], ['take', S('takeNozzle')],
  ['turnHose', TURN_S], ['hose', HOSE_OUT.get(plan.strides).seconds], ['plug', S('plugIn')],
];
const after = plan => [
  ['unplug', S('unplug')], ['turnBack', 2 * TURN_S], ['hoseBack', HOSE_BACK.get(plan.strides).seconds], ['facePump', TURN_S], ['hang', S('hangNozzle')],
  ['close', S('openCabinet')], ['turnCab', TURN_S], ['leave', WALK_BACK.seconds], ['corner2', TURN_S], ['walkCab', WALK_SIDE.seconds],
  ['faceDoor', TURN_S], ['in', S('climbIn')], ['shut', OPEN_S], ['go', goSeconds(plan.go.run)],
];
/** When each stage begins: { before: [[name, start], ...], flowAt, after: [...], goneAfter }. Plain data, kept in the state. */
export function stagesOf(plan) {
  const list = (stages) => { let t = 0; return stages.map(([name, seconds]) => { const at = [name, t, seconds]; t += seconds; return at; }); };
  const first = list(before(plan)), last = list(after(plan));
  const end = stages => stages[stages.length - 1][1] + stages[stages.length - 1][2];
  return { before: first, flowAt: end(first), after: last, goneAfter: end(last) };
}

const now = { name: '', u: 0, s: 0 };
function find(stages, t) {
  let i = 0;
  while (i < stages.length - 1 && t >= stages[i + 1][1]) i++;
  now.name = stages[i][0];
  now.s = t - stages[i][1];
  now.u = clamp(now.s / stages[i][2], 0, 1);
  return now;
}
/** The stage a visit is in: { name, u: how far through it, 0..1, s: seconds into it }. 'flow' is the time the fuel runs. */
export function stageOf(tanker) {
  const { t, doneAt, stages } = tanker;
  if (tanker.brief && t >= stages.before[1][1]) {           // (nobody there any more: it never opened a door)
    const go = stages.after[stages.after.length - 1];
    now.name = 'go'; now.s = t - stages.before[1][1]; now.u = clamp(now.s / go[2], 0, 1);
    return now;
  }
  if (t < stages.flowAt) return find(stages.before, t);
  if (doneAt < 0 || t < doneAt) { now.name = 'flow'; now.s = t - stages.flowAt; now.u = 0; return now; }
  return find(stages.after, t - doneAt);
}
/** True when the truck has driven out of sight. */
export function isGone(tanker) {
  const { t, doneAt, stages, brief } = tanker;
  if (brief) return t > stages.before[1][1] + stages.after[stages.after.length - 1][2];
  return doneAt >= 0 && t > doneAt + stages.goneAfter;
}

// ---- where everything is ----------------------------------------------------------------------------------------

/** An empty answer for tankerAct to fill: made once by whoever draws. */
export function newAct() {
  return {
    // steer: of the front wheels. roll: how far the wheels have turned. rockX, rockZ: the body on its springs.
    // door, cabinet: 0 shut .. 1 open. paid: metres of hose off the reel.
    truck: { x: 0, y: 0, z: 0, turn: 0, pitch: 0, roll: 0, wheel: 0, steer: 0, speed: 0, rockX: 0, rockZ: 0, door: 0, cabinet: 0, paid: 0 },
    // move, phase: the designer's move and how far into it. stride: how much of its step the legs take. load: the arms
    // hold the nozzle while the legs do the move. together: the feet stay side by side. aboard: x y z and
    // turn are in the truck's frame, not the world's; seated: 1 leaning with the truck .. 0 upright on the ground. pull: how far the left hand is on the door's handle.
    person: { x: 0, y: 0, z: 0, turn: 0, move: 'sitDrive', phase: 0, stride: 1, load: false, together: false, aboard: true, seated: 1, pull: 0 },
    // held: in the driver's hand, not in its rest. sling: 1 carried with the hose over the shoulder .. 0 level at the
    // filler. tilt: what brings its spout to the filler's height where the ground is not level. out: there is hose to see.
    nozzle: { held: false, sling: 0, tilt: 0, out: false },
  };
}
const spot = { x: 0, z: 0, turn: 0, bend: 0 }, near = { x: 0, z: 0, turn: 0, bend: 0 };

/** The truck's place on its way, `m` metres from where it stops; coming: before that. */
function drive(truck, way, m, coming) {
  wayAt(way, m, spot);
  truck.turn = coming ? spot.turn + Math.PI : spot.turn;
  truck.x = spot.x + Math.sin(truck.turn) * REAR_M;
  truck.z = spot.z + Math.cos(truck.turn) * REAR_M;
  // the front wheels are turned into and out of a bend over some metres
  const reach = 3, a = wayAt(way, Math.max(0, m - reach), spot).turn, b = wayAt(way, m + reach, near).turn;
  truck.steer = Math.atan(angleDelta(a, b) / (2 * reach) * WHEELBASE_M);
}
/** Stands the truck on the ground by its axles. */
function settle(truck, map) {
  const sin = Math.sin(truck.turn), cos = Math.cos(truck.turn), ahead = WHEELBASE_M - REAR_M;
  const front = map.heightAt(truck.x + sin * ahead, truck.z + cos * ahead), rear = map.heightAt(truck.x - sin * REAR_M, truck.z - cos * REAR_M);
  const left = map.heightAt(truck.x + cos, truck.z - sin), right = map.heightAt(truck.x - cos, truck.z + sin);
  truck.y = rear + (front - rear) * REAR_M / WHEELBASE_M;
  truck.pitch = -Math.atan((front - rear) / WHEELBASE_M);
  truck.roll = Math.atan((left - right) / 2);
}
/** Puts the person at (px, pz) of the truck's frame, facing `turn` from the truck's own. */
function stand(person, plan, px, pz, turn) {
  const sin = Math.sin(plan.turn), cos = Math.cos(plan.turn);
  person.x = plan.x + px * cos + pz * sin;
  person.z = plan.z - px * sin + pz * cos;
  person.turn = plan.turn + turn;
  person.aboard = false;
}
/** A turn on the spot: the person goes round by `by` radians in whole shuffles of a quarter turn, `u` the share done. */
function shuffle(person, by, u) {
  const quarters = Math.max(1, Math.round(Math.abs(by) / QUARTER)), done = quarters * (u * u * (3 - 2 * u));
  person.move = 'turn';
  person.phase = by > 0 ? done % 1 : (quarters - done) % 1;
  person.turn += by * done / quarters;
}

/**
 * Where the truck, its driver and the nozzle are at the visit's clock (tanker.t), into `out` (newAct). map: for the
 * height of the ground. Allocates nothing.
 */
export function tankerAct(tanker, map, out) {
  const { plan } = tanker, { truck, person, nozzle } = out;
  const { name, u, s } = stageOf(tanker);
  const hose = Math.PI / 2 + plan.swing;                    // the way to the helicopter, from the truck's own
  truck.x = plan.x; truck.z = plan.z; truck.turn = plan.turn;
  truck.wheel = truck.steer = truck.speed = truck.door = truck.cabinet = truck.paid = truck.rockX = truck.rockZ = 0;
  person.x = SEAT[0]; person.y = SEAT[1]; person.z = SEAT[2]; person.turn = 0;
  person.move = 'sitDrive'; person.phase = (tanker.t / MOVES.sitDrive.seconds) % 1;
  person.stride = 1; person.load = person.together = false; person.aboard = true; person.seated = 1; person.pull = 0;
  nozzle.held = nozzle.out = false; nozzle.sling = 1; nozzle.tilt = 0;
  const walkM = hoseWalkM(plan.strides);
  switch (name) {
    case 'come': case 'go': {
      const coming = name === 'come', way = coming ? plan.come : plan.go;
      let m;
      if (coming) {
        const left = tanker.stages.before[0][2] - s, braking = V / BRAKE;
        m = left < braking ? left * left * BRAKE / 2 : (left - braking / 2) * V;
        truck.speed = Math.min(V, left * BRAKE);
        if (left < braking) truck.rockX = 0.014 * Math.min(1, left);          // the nose dips as it brakes
      } else {
        const pulling = V / PULL;
        m = s < pulling ? s * s * PULL / 2 : (s - pulling / 2) * V;
        truck.speed = Math.min(V, s * PULL);
        if (s < pulling) truck.rockX = -0.012 * Math.min(1, s * 2, (pulling - s));
      }
      drive(truck, way, m, coming);
      const travelled = coming ? -m : m, fast = truck.speed / V;
      truck.wheel = travelled / WHEEL_RADIUS_M;
      truck.rockX += 0.012 * fast * Math.sin(travelled * 0.9);
      truck.rockZ = 0.024 * fast * Math.sin(travelled * 0.53 + 1);
      break;
    }
    case 'open': case 'shut': {
      const opening = name === 'open', v = clamp(opening ? (s - SETTLE_S) / OPEN_S : 1 - u, 0, 1);
      if (opening) truck.rockX = 0.012 * Math.exp(-5 * s) * Math.sin(11 * s);       // it comes to rest
      truck.door = smoothstep(0.22, 1, v);
      person.phase = 0;
      person.pull = smoothstep(0, 0.22, v) * (1 - smoothstep(0.39, 0.81, v));
      break;
    }
    case 'out': case 'in':
      truck.door = 1;
      person.phase = u;
      if (name === 'out') { person.move = 'climbOut'; person.seated = 1 - smoothstep(0.55, 1, u); break; }
      person.move = 'climbIn';
      person.x = STEP[0]; person.y = STEP[1]; person.z = STEP[2]; person.turn = QUARTER;
      person.seated = smoothstep(0, 0.45, u);
      break;
    case 'turnRear': truck.door = 1 - smoothstep(0, 1, u); stand(person, plan, STEP[0], STEP[2], QUARTER); shuffle(person, QUARTER, u); break;
    case 'walkRear': stand(person, plan, STEP[0], STEP[2] - stepWalk(WALK_SIDE, u, person), Math.PI); break;
    case 'corner': stand(person, plan, STEP[0], STAND[2], Math.PI); shuffle(person, QUARTER, u); break;
    case 'walkBack': stand(person, plan, STEP[0] - stepWalk(WALK_BACK, u, person), STAND[2], -QUARTER); break;
    case 'face': stand(person, plan, STAND[0], STAND[2], -QUARTER); shuffle(person, QUARTER, u); break;
    case 'cabinet': case 'close':
      stand(person, plan, STAND[0], STAND[2], 0);
      person.move = 'openCabinet';
      person.phase = name === 'cabinet' ? u : 1 - u;
      truck.cabinet = smoothstep(0.31, 0.92, person.phase);
      break;
    case 'take': case 'hang':
      stand(person, plan, STAND[0], STAND[2], 0);
      person.move = name === 'take' ? 'takeNozzle' : 'hangNozzle';
      person.phase = u;
      person.together = true;
      truck.cabinet = 1;
      nozzle.held = name === 'take' ? u >= 0.47 : u <= 0.53;
      nozzle.sling = smoothstep(0.76, 1, name === 'take' ? u : 1 - u);
      break;
    case 'turnHose': stand(person, plan, STAND[0], STAND[2], 0); shuffle(person, hose, u); break;
    case 'facePump': stand(person, plan, STAND[0], STAND[2], hose - Math.PI); shuffle(person, Math.PI - hose, u); break;
    case 'hose': case 'hoseBack': {
      const going = name === 'hose', m = stepWalk((going ? HOSE_OUT : HOSE_BACK).get(plan.strides), u, person), along = going ? walkM - m : m;
      person.x = plan.kx - Math.sin(plan.kturn) * along;
      person.z = plan.kz - Math.cos(plan.kturn) * along;
      person.turn = plan.kturn + (going ? 0 : Math.PI);
      person.aboard = false;
      truck.paid = walkM - along;
      break;
    }
    case 'plug': case 'flow': case 'unplug': case 'turnBack':
      person.x = plan.kx; person.z = plan.kz; person.turn = plan.kturn; person.aboard = false;
      truck.paid = walkM;
      if (name === 'turnBack') { shuffle(person, Math.PI, u); break; }
      person.move = name === 'plug' ? 'plugIn' : name === 'flow' ? 'fuelHold' : 'unplug';
      person.phase = name === 'flow' ? (s / S('fuelHold')) % 1 : u;
      person.together = name === 'unplug';
      nozzle.sling = name === 'plug' ? 1 - smoothstep(0, 0.72, u) : name === 'flow' ? 0 : smoothstep(0.28, 1, u);
      break;
    case 'turnCab': stand(person, plan, STAND[0], STAND[2], 0); shuffle(person, QUARTER, u); break;
    case 'leave': stand(person, plan, STAND[0] + stepWalk(WALK_BACK, u, person), STAND[2], QUARTER); break;
    case 'corner2': stand(person, plan, STEP[0], STAND[2], QUARTER); shuffle(person, -QUARTER, u); break;
    case 'walkCab': stand(person, plan, STEP[0], STAND[2] + stepWalk(WALK_SIDE, u, person), 0); break;
    case 'faceDoor': truck.door = smoothstep(0, 1, u); stand(person, plan, STEP[0], STEP[2], 0); shuffle(person, QUARTER, u); break;
    default: break;
  }
  settle(truck, map);
  if (HOSE_STAGES.has(name)) {
    truck.cabinet = 1;
    nozzle.held = nozzle.out = true;
    if (name === 'turnHose' || name === 'turnBack' || name === 'facePump') person.load = true;
  }
  if (truck.cabinet > 0.05) nozzle.out = true;
  if (!person.aboard) { person.seated = 0; person.y = map.heightAt(person.x, person.z); }
  if (nozzle.held && nozzle.sling < 1) {
    // where the ground under the person is not the ground under the helicopter, the nozzle is tipped to meet the filler
    const rise = map.heightAt(tanker.hx, tanker.hz) + FILLER.up - person.y - SPOUT_UP_M;
    nozzle.tilt = -Math.atan(clamp(rise, -0.16, 0.16) / 0.3) * (1 - nozzle.sling);
  }
  return out;
}
const SPOUT_UP_M = 1.5;               // the spout's height in the move fuelHold
const HOSE_STAGES = new Set(['turnHose', 'hose', 'plug', 'flow', 'unplug', 'turnBack', 'hoseBack', 'facePump']);
/** How far the driver is from the helicopter's middle line while at work beside it, metres; far when in or behind the truck. */
export function driverAway(tanker, act) {
  const { plan } = tanker;
  if (!HOSE_STAGES.has(stageOf(tanker).name)) return Infinity;
  return FILLER.x + Math.abs((act.person.x - plan.fillX) * Math.sin(plan.kturn) + (act.person.z - plan.fillZ) * Math.cos(plan.kturn));
}

const HELI_FLAT_M = 9, HELI_FLAT_FROM_M = 9, TRACK_M = 1.7, WORK_M = 2.9, WALK_M = 1.5;
/** Room for laidFlat: strips { ax, az, bx, bz, r }. */
export const newFlat = () => Array.from({ length: 12 }, () => ({ ax: 0, az: 0, bx: 0, bz: 0, r: 0 }));
function strip(out, n, ax, az, bx, bz, r) {
  const one = out[n];
  one.ax = ax; one.az = az; one.bx = bx; one.bz = bz; one.r = r;
  return n + 1;
}
/** The wheels' track along a way, from `a` to `b` metres of it: its straights, and its bend in two pieces. */
function track(out, n, way, a, b) {
  const arc = Math.abs(way.bend) * TANKER.BEND_R_M;
  let from = a;
  for (let i = 0; i < 4 && from < b; i++) {
    const to = i === 3 ? b : Math.min(b, way.lead + arc * i / 2);
    if (to <= from) continue;
    wayAt(way, from, spot); wayAt(way, to, near);
    n = strip(out, n, spot.x, spot.z, near.x, near.z, TRACK_M);
    from = to;
  }
  return n;
}
/**
 * Where a crop lies flat: under a helicopter low over it or on it, where the fuel truck drove and stands, and where its
 * driver walks. Fills `out` (newFlat) and returns how many strips there are; act: tankerAct's answer for this moment.
 */
export function laidFlat(heli, tanker, act, out) {
  let n = 0;
  if (heli.alive && heli.agl < HELI_FLAT_FROM_M) n = strip(out, n, heli.x, heli.z, heli.x, heli.z, HELI_FLAT_M * (heli.landed ? 1 : 1 - heli.agl / HELI_FLAT_FROM_M));
  if (!tanker) return n;
  const { plan } = tanker, { truck } = act, { name } = stageOf(tanker);
  const sin = Math.sin(truck.turn), cos = Math.cos(truck.turn);
  n = strip(out, n, truck.x - sin * 3.6, truck.z - cos * 3.6, truck.x + sin * 3.6, truck.z + cos * 3.6, TRACK_M);
  const gone = Math.hypot(truck.x - plan.x, truck.z - plan.z);
  const m = name === 'come' ? Math.min(plan.come.run, gone) : 0;
  n = track(out, n, plan.come, m, plan.come.run);
  if (name === 'go') n = track(out, n, plan.go, 0, Math.min(plan.go.run, gone));
  if (name === 'come' && gone > 8) return n;
  const s = Math.sin(plan.turn), c = Math.cos(plan.turn), wide = name === 'come' ? 1 - gone / 8 : 1;
  n = strip(out, n, plan.x - s * 3.2, plan.z - c * 3.2, plan.x + s * 1.6, plan.z + c * 1.6, WORK_M * wide);
  return strip(out, n, plan.sx, plan.sz, plan.kx, plan.kz, WALK_M * wide);
}
