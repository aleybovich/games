// What the ground crew of a forward base does, second by second, and where each of the three and their trolley are at a
// moment of it. state.crew (crew.js) says what they are at (`stage`), for how long (`t`) and where each stood when it began (`from`); from
// that and the base's layout a list of steps is worked out for each of them, and a moment is looked up in it. So a
// replay, a pause and a rewind draw the crew by asking for that moment, as they do the fuel truck (tanker-act.js). Pure.
//
//   0 marshals the helicopter in, stands before its nose while it is worked on, and gives the all done
//   1 pushes the trolley from the ammunition to a stub wing and loads the rocket pod
//   2 feeds the belt at the nose gun
//
// stages: 'meet' it is coming in | 'work' it stands on the pad and is rearmed | 'done' it is ready: the trolley goes back | 'clear'
//   everybody behind the sandbags, at a run | 'tidy' it has flown off, and the trolley is fetched from where it was dropped | 'cover' shells are coming
import { MOVE, shiftOf } from './crew-rig.js';
import { PUSHER_M } from './farps.js';
import { LOADER, cartAt, cartWay, inCart, inHull, inPose, lineAt, lineOf, paceAt, paceSeconds, wayRound, worldOfPose } from './crew-way.js';
import { angleDelta } from './rng.js';

export const MARSHAL = 0, LOADS = 1, FEEDS = 2;
const WALK_MS = 1.4, RUN_MS = 2.65, PUSH_MS = 1.35, PULL_MS = 1.2, RAMP_S = 0.5;
const MELT_S = 0.28;                  // one move goes over into the next in this time
const QUARTER = Math.PI / 2, QUARTER_S = 0.62, TURN_LEAST_RAD = 0.3, SWING_S = 0.4, STEP_LEAST_M = 0.15, RUN_LEAST_M = 1.2, SWING_RADS = 5;
const MEET = [2, 14.2], WAIT = [12, 11], FACE = [2, 13.5], GUN = [1.55, 5.25];      // [right, ahead]: where 0 marshals (toward the crew's own side), where 2 waits meanwhile, where 0 stands before a helicopter that points elsewhere, where the belt is fed
const PAD_HALF_M = 12, PLATE_M = 0.055;
const LOADS_MOST = 12;                // rockets one after the other: longer than any rearming
const COVER_RISE = 1.1;               // up again so much quicker than down

// ---- steps

/** Puts steps for one person one after the other. */
function planner({ x, z, turn, move, phase }) {
  const steps = [], at = { x, z, turn };
  let t = 0, slack = 0, dx = 0, dz = 0;      // a turn too small for a shuffle, a way too short for a step: made up for while the next thing is done
  const add = (step, seconds) => { steps.push({ swing: slack, dx, dz, ...step, t0: t, seconds }); slack = dx = dz = 0; t += seconds; return me; };
  const me = {
    steps, at, seconds: () => t,
    /** Plays a move on the spot; backwards when it is `back`. */
    act(name, seconds = MOVE[name].seconds, more = {}) {
      const one = { kind: 'act', move: name, x: at.x, z: at.z, turn: at.turn, ...more };
      const gone = MOVE[name].loop || one.held ? 0 : one.back ? -shiftOf(name, one.share) : shiftOf(name, 1);
      if (one.back) { one.x += Math.sin(at.turn) * gone; one.z += Math.cos(at.turn) * gone; }
      at.x += Math.sin(at.turn) * gone;
      at.z += Math.cos(at.turn) * gone;
      return add(one, seconds);
    },
    wait: seconds => (seconds > 0 ? me.act('stand', seconds) : me),
    /** Turns on the spot, in shuffles of about a quarter. */
    face(turn) {
      const by = angleDelta(at.turn, turn);
      if (Math.abs(by) < TURN_LEAST_RAD) { at.turn = turn; slack -= by; return me; }
      const quarters = Math.max(1, Math.round(Math.abs(by) / QUARTER));
      const one = { kind: 'turn', move: 'turn', x: at.x, z: at.z, turn: at.turn, by, quarters, swing: 0 };
      at.turn = turn;
      return add(one, quarters * QUARTER_S);
    },
    /** Goes along places, the first of them where the person is. */
    go(places, name = 'walk') {
      const line = lineOf([{ x: at.x, z: at.z }, ...places]);
      if (line.length < RUN_LEAST_M) name = 'walk';
      const speed = name === 'duckRun' ? RUN_MS : WALK_MS;
      if (line.length < STEP_LEAST_M) { dx += at.x; dz += at.z; lineAt(line, line.length, spot); at.x = spot.x; at.z = spot.z; dx -= at.x; dz -= at.z; return me; }
      const first = lineAt(line, 0, {}).turn;
      if (name === 'walk') me.face(first);
      const { cycleM } = MOVE[name], cycles = Math.max(0.5, Math.round(2 * line.length / cycleM) / 2);
      const one = { kind: 'way', move: name, line, speed, cycles, stride: line.length / (cycles * cycleM), swing: slack + angleDelta(first, at.turn) };
      lineAt(line, line.length, at);
      return add(one, paceSeconds(line.length, speed, RAMP_S));
    },
    /** Takes the trolley from `a` to `b` metres of its way, backing off with it when b is less. */
    haul(way, a, b) {
      const metres = Math.abs(b - a), speed = b > a ? PUSH_MS : PULL_MS, { cycleM } = MOVE.pushTrolley;
      if (metres < 0.02) return me;
      const cycles = Math.max(0.5, Math.round(2 * metres / cycleM) / 2);
      const one = { kind: 'haul', move: 'pushTrolley', way, a, b, metres, speed, cycles, stride: metres / (cycles * cycleM) };
      lineAt(way, b, at);
      at.turn = cartAt(way, b, PUSHER_M, {}).turn;
      return add(one, paceSeconds(metres, speed, RAMP_S));
    },
  };
  // (up from the ground first, whatever comes)
  if (move === 'takeCover' && phase > 0.15) me.act('takeCover', MOVE.takeCover.seconds * phase / COVER_RISE, { back: true, share: phase });
  return me;
}
const near = (a, b, m) => Math.hypot(a.x - b.x, a.z - b.z) < m;

const plans = new WeakMap();
/** How long each of the three may hold back so that nobody walks into another: the first of these that serves is taken. */
const HOLDS = [0, 0.8, 1.6, 2.6, 4].flatMap((a, _, all) => all.flatMap(b => all.map(c => [a, b, c]))).filter(([a, b, c]) => Math.min(a, b, c) === 0 && a + b + c < 6.7)
  .sort((one, two) => one[0] + one[1] + one[2] - two[0] - two[1] - two[2]);
const APART_M = 0.6, CART_APART_M = 0.2, TRY_S = 0.2, TRY_MOST_S = 26;
/** Which of the HOLDS keeps the three best out of each other's way, and out of the trolley's, going by the steps nobody holds back in. */
function bestHold(site, crew, plan) {
  const n = Math.ceil(Math.min(plan.ends + 1, TRY_MOST_S) / TRY_S), seen = [];
  for (let i = 0; i <= n; i++) {
    placeAll(site, crew, plan, i * TRY_S, null, tried);
    seen.push([...tried.people, tried.cart].map(({ x, z, turn }) => ({ x, z, turn })));
  }
  const at = (who, i, hold) => seen[Math.max(0, Math.min(n, i - Math.round(hold / TRY_S)))][who];
  let best = HOLDS[0], least = Infinity;
  for (const holds of HOLDS) {
    let sum = 0;
    for (let i = 1; i <= n && sum < least; i++) {
      const a = at(0, i, holds[0]), b = at(1, i, holds[1]), c = at(2, i, holds[2]), cart = at(3, i, holds[LOADS]);
      if (Math.hypot(a.x - b.x, a.z - b.z) < APART_M) sum++;
      if (Math.hypot(a.x - c.x, a.z - c.z) < APART_M) sum++;
      if (Math.hypot(b.x - c.x, b.z - c.z) < APART_M) sum++;
      if (inCart(cart, a.x, a.z, CART_APART_M)) sum++;
      if (inCart(cart, c.x, c.z, CART_APART_M)) sum++;
    }
    if (sum < least) { best = holds; least = sum; }
    if (sum === 0) break;
  }
  return best;
}
const KEPT = 6, kept = new Map();     // a replay reads the same record from one snapshot after another
/** The steps of all three for a stage: { people: [[step, ...] x 3], way: the trolley's, or null, ends: when the last of them has nothing more to do }. */
function planOf(site, crew) {
  if (plans.has(crew.from)) return plans.get(crew.from);
  const name = JSON.stringify([crew.base, crew.stage, crew.stands, crew.hx, crew.hz, crew.hyaw, crew.gun, crew.stores, crew.cart, crew.way, crew.from]);
  let plan = kept.get(name);
  if (!plan) {
    const way = crew.way ? cartWay(site.crew.cart, crew.way, PUSHER_M) : null;
    plan = layOut(site, crew, way, HOLDS[0]);
    const holds = bestHold(site, crew, plan);
    if (holds !== HOLDS[0]) plan = layOut(site, crew, way, holds);
    kept.set(name, plan);
    if (kept.size > KEPT) kept.delete(kept.keys().next().value);
  }
  plans.set(crew.from, plan);
  return plan;
}
function layOut(site, crew, way, holds) {
  const { cart: cartHome, home, lane, exit, corner, side } = site.crew, { stage } = crew;
  const pad = { x: site.x, z: site.z, yaw: site.yaw }, pose = crew.stands ? { x: crew.hx, z: crew.hz, yaw: crew.hyaw } : null;
  const dropped = way && crew.cart > 0 ? cartAt(way, crew.cart, PUSHER_M, {}) : null;
  const people = crew.from.map((one, who) => planner(one).wait(holds[who]));
  const cartThere = dropped || cartHome;
  /** In the way round the end of the sandbags: neither behind them nor outside. */
  const between = who => {
    const { at } = people[who], dx = corner.x - exit.x, dz = corner.z - exit.z, u = ((at.x - exit.x) * dx + (at.z - exit.z) * dz) / (dx * dx + dz * dz);
    return u > 0 && u < 1 && Math.abs((at.x - exit.x) * dz - (at.z - exit.z) * dx) / Math.hypot(dx, dz) < 0.9;
  };
  const behind = who => lane.some(place => near(people[who].at, place, 2)) || home.some(place => near(people[who].at, place, 1.6));
  /** From wherever somebody is to the open ground, clear of the sandbags and of the helicopter's wing. */
  const outOf = who => {
    const { at } = people[who];
    if (between(who)) return near(at, corner, 0.8) ? [] : [corner];
    if (behind(who)) return [...(near(at, home[who], 1.3) ? [lane[who]] : []), exit, corner];
    if (!pose || !inHull(pose, at.x, at.z)) return [];
    const { right, ahead } = inPose(pose, at.x, at.z);
    return ahead > 0.5 ? [worldOfPose(pose, right * 1.1, 2.6)] : [];
  };
  const to = (who, target, name) => {
    const first = outOf(who), from = first.length ? first[first.length - 1] : { ...people[who].at };
    return people[who].go([...first, ...wayRound(from, target, pose, cartThere).slice(1)], name);
  };
  // (a helicopter that stands on their shelter: they stay on the open side of the sandbags)
  const taken = Boolean(pose) && home.some(place => inHull(pose, place.x, place.z));
  const homeward = (who, name) => {
    const { at } = people[who];
    if (taken) { if (!near(at, corner, 2)) to(who, { x: corner.x + (who - 1) * 0.9, z: corner.z }, name); return people[who]; }
    if (between(who)) people[who].go([...(near(at, exit, 0.8) ? [] : [exit]), lane[who], home[who]], name);
    else if (behind(who)) { if (!near(at, home[who], 0.03)) people[who].go([...(near(at, home[who], 1.6) || near(at, lane[who], 0.8) ? [] : [lane[who]]), home[who]], name); }
    else {
      const first = outOf(who), from = first.length ? first[first.length - 1] : { ...people[who].at };
      people[who].go([...first, ...wayRound(from, corner, pose, cartThere).slice(1), exit, lane[who], home[who]], name);
    }
    return people[who].face(home[who].turn);
  };
  const atHandle = way ? lineAt(way, crew.cart, {}) : null, wingWay = way && crew.way;
  /** The four places between the trolley's handle and the pod. */
  const roundCart = () => {
    const s = way.side;
    return [worldOfPose(wingWay, 4.4 * s, 2.55), worldOfPose(wingWay, 1.95 * s, 2.6), worldOfPose(wingWay, LOADER.right * s, LOADER.ahead)];
  };
  const lookBack = pose ? Math.PI - (crew.hyaw + Math.PI) : 0, watch = { watch: true };

  if (stage === 'meet') {
    const spot = worldOfPose(pad, MEET[0] * side, MEET[1]);
    to(MARSHAL, spot).face(Math.atan2(site.x - spot.x, site.z - spot.z)).act('marshalIn', Infinity, watch);
    people[LOADS].wait(0.8);
    if (crew.cart === 0) {
      const handle = { x: cartHome.x - Math.sin(cartHome.turn) * PUSHER_M, z: cartHome.z - Math.cos(cartHome.turn) * PUSHER_M };
      to(LOADS, handle).face(cartHome.turn);
    }
    const wait = worldOfPose(pad, WAIT[0] * side, WAIT[1]);
    people[FEEDS].wait(1.7);
    to(FEEDS, wait).face(Math.atan2(site.x - wait.x, site.z - wait.z));
  }
  if (stage === 'work') {
    const { at } = people[MARSHAL], seen = inPose(pose, at.x, at.z);
    if (behind(MARSHAL) || seen.ahead < 8 || Math.abs(seen.right) > 3.5 || Math.hypot(seen.right, seen.ahead) > 22) to(MARSHAL, worldOfPose(pose, FACE[0] * side, FACE[1]), 'duckRun');
    people[MARSHAL].face(Math.atan2(crew.hx - at.x, crew.hz - at.z)).act('stand', Infinity, watch);
    if (crew.gun) {
      const s = inPose(pose, people[FEEDS].at.x, people[FEEDS].at.z).right >= 0 ? 1 : -1;
      to(FEEDS, worldOfPose(pose, GUN[0] * s, GUN[1]), 'duckRun').face(Math.atan2(-Math.cos(crew.hyaw) * s, -Math.sin(crew.hyaw) * s)).act('loadBelt', Infinity);
    } else homeward(FEEDS, 'walk');
    if (crew.stores && way) {
      people[LOADS].wait(0.5);
      if (!near(people[LOADS].at, atHandle, 0.03)) to(LOADS, atHandle, 'duckRun');
      people[LOADS].face(cartAt(way, crew.cart, PUSHER_M, {}).turn).haul(way, crew.cart, way.length).go(roundCart(), 'walk').face(lookBack);
      for (let k = 0; k < LOADS_MOST; k++) people[LOADS].act('loadRocket');
    } else homeward(LOADS, 'walk');
  }
  if (stage === 'done') {
    people[MARSHAL].act('allDone').act('stand', 0.9);
    homeward(MARSHAL, 'duckRun');
    homeward(FEEDS, 'duckRun');
    if (way && crew.stores && crew.cart > 0) {
      if (near(people[LOADS].at, roundCart()[2], 0.3)) people[LOADS].go([...roundCart().reverse().slice(1), atHandle], 'walk');
      else if (!near(people[LOADS].at, atHandle, 0.03)) to(LOADS, atHandle);
      people[LOADS].face(dropped.turn).haul(way, crew.cart, 0);
    }
    homeward(LOADS, 'walk');
  }
  if (stage === 'tidy') {
    if (way) {
      // (nothing stands in the way any more but the trolley itself)
      const first = outOf(LOADS);
      people[LOADS].go([...first, ...wayRound(first.length ? first[first.length - 1] : { ...people[LOADS].at }, atHandle, null).slice(1)]).face(dropped.turn).haul(way, crew.cart, 0);
    }
    for (const who of [MARSHAL, FEEDS, LOADS]) homeward(who, 'walk');
  }
  if (stage === 'clear') for (const who of [MARSHAL, FEEDS, LOADS]) homeward(who, 'duckRun');
  if (stage === 'cover') for (const who of [MARSHAL, FEEDS, LOADS]) homeward(who, 'duckRun').act('takeCover').act('takeCover', Infinity, { held: true });
  let ends = 0;
  for (const one of people) {
    ends = Math.max(ends, ...one.steps.filter(step => step.seconds < Infinity).map(step => step.t0 + step.seconds));
    const last = one.steps[one.steps.length - 1];
    if (!last || last.seconds < Infinity) one.act('stand', Infinity);
  }
  return { people: people.map(one => one.steps), way, ends };
}
/** True when everybody has done what the stage asks of them. */
export const stageOver = (site, crew) => crew.t >= planOf(site, crew).ends + SWING_S;

// ---- where everybody is

/** Room for crewAct's answer: people [{ x, y, z, turn, move, phase, stride, mix, was: { move, phase, stride } }], cart { x, y, z, turn, m }. For crew-rig.js: poseCrew. */
export function newCrewAct() {
  return {
    people: [0, 1, 2].map(() => ({ x: 0, y: 0, z: 0, turn: 0, move: 'stand', phase: 0, stride: 1, mix: 1, was: { move: 'stand', phase: 0, stride: 1 } })),
    cart: { x: 0, y: 0, z: 0, turn: 0, m: 0 },
  };
}
const spot = { x: 0, z: 0, turn: 0 }, tried = newCrewAct();
const eased = u => { const v = Math.max(0, Math.min(1, u)); return v * v * (3 - 2 * v); };
/** Puts what a step has a person do `t` seconds into it into `out`: move, phase, stride and, unless `poseOnly`, the place. */
function inStep(step, t, heli, out, cart, poseOnly) {
  const u = step.seconds === Infinity ? 0 : Math.min(1, t / step.seconds), move = MOVE[step.move];
  out.move = step.move;
  out.stride = 1;
  let { x, z, turn } = step;
  if (step.kind === 'act') {
    out.phase = step.held ? 1 : move.loop ? t / move.seconds % 1 : step.back ? (1 - u) * step.share : u;
    const shift = move.loop ? 0 : shiftOf(step.move, step.held ? 0 : out.phase);
    if (poseOnly) return;
    x += Math.sin(turn) * shift;
    z += Math.cos(turn) * shift;
    if (step.watch && heli) {
      const dx = heli.x - x, dz = heli.z - z, far = Math.hypot(dx, dz);
      if (far > 1) turn += angleDelta(turn, Math.atan2(dx, dz)) * eased(t / 0.8) * eased((far - 1) / 5);
    }
  } else if (step.kind === 'turn') {
    const done = step.quarters * eased(u);
    out.phase = step.by > 0 ? done % 1 : (step.quarters - done) % 1;
    turn += step.by * done / step.quarters;
  } else if (step.kind === 'way') {
    const m = paceAt(step.line.length, step.speed, RAMP_S, t);
    out.phase = (move.passing + step.cycles * m / step.line.length) % 1;
    out.stride = step.stride;
    if (poseOnly) return;
    lineAt(step.line, m, spot);
    ({ x, z, turn } = spot);
  } else {
    const gone = paceAt(step.metres, step.speed, RAMP_S, t), m = step.a + Math.sign(step.b - step.a) * gone, share = step.cycles * gone / step.metres;
    out.phase = (move.passing + (step.b > step.a ? share : step.cycles - share)) % 1;
    out.stride = step.stride;
    if (poseOnly) return;
    cart.m = m;
    lineAt(step.way, m, spot);
    ({ x, z } = spot);
    turn = cartAt(step.way, m, PUSHER_M, spot).turn;
  }
  if (poseOnly) return;
  if (step.dx || step.dz) { const left = 1 - eased(t / SWING_S); x += step.dx * left; z += step.dz * left; }
  if (step.swing !== 0) turn += step.swing * (1 - eased(t / Math.min(step.seconds, Math.max(SWING_S, Math.abs(step.swing) / SWING_RADS))));
  out.x = x; out.z = z; out.turn = turn;
}
/** Puts everybody and the trolley where the plan has them `time` seconds into the stage, on flat ground. */
function placeAll(site, crew, plan, time, heli, out) {
  const { people, cart } = out;
  cart.m = crew.cart;
  for (let who = 0; who < people.length; who++) {
    const person = people[who], steps = plan.people[who];
    let k = steps.length - 1;
    while (k > 0 && steps[k].t0 > time) k--;
    // (a trolley is where its last hauling left it, whatever its man does now)
    for (let i = 0; i < k; i++) if (steps[i].kind === 'haul') cart.m = steps[i].b;
    const t = time - steps[k].t0;
    inStep(steps[k], t, heli, person, cart, false);
    person.mix = 1;
    if (t >= MELT_S) continue;
    person.mix = eased(t / MELT_S);
    if (k > 0) inStep(steps[k - 1], steps[k - 1].seconds, null, person.was, cart, true);
    else { const { move, phase, stride } = crew.from[who]; person.was.move = move; person.was.phase = phase; person.was.stride = stride; }
  }
  const { m } = cart, { cart: home } = site.crew;
  if (plan.way && m > 0) cartAt(plan.way, m, PUSHER_M, cart);
  else { cart.x = home.x; cart.z = home.z; cart.turn = home.turn; }
  cart.m = m;
}
/**
 * Where the crew of a base is, into `out` (newCrewAct). site: the base's layout; crew: state.crew if it is this base's, else null (they are at
 * home); heli: for whoever watches it; clock: seconds, for those who only stand about; map: for the ground.
 */
export function crewAct(site, crew, heli, clock, map, out) {
  const { people, cart } = out;
  if (crew) placeAll(site, crew, planOf(site, crew), crew.t, heli, out);
  else {
    const { home, cart: place } = site.crew;
    people.forEach((person, who) => {
      Object.assign(person, home[who]);
      person.move = 'stand'; person.stride = 1; person.mix = 1;
      person.phase = (clock / MOVE.stand.seconds + who * 0.37) % 1;
    });
    Object.assign(cart, place);
    cart.m = 0;
  }
  for (const person of people) person.y = groundAt(site, person.x, person.z, map);
  cart.y = groundAt(site, cart.x, cart.z, map);
  return out;
}
/** The ground, or the pad's plates over it. */
function groundAt(site, x, z, map) {
  const { right, ahead } = inPose(site, x, z), over = Math.max(Math.abs(right), Math.abs(ahead)) - PAD_HALF_M;
  return map.heightAt(x, z) + PLATE_M * Math.max(0, Math.min(1, 1 - over / 0.3));
}
/** Where everybody is now, as the next stage starts from it: [{ x, z, turn, move, phase, stride } x 3]. */
export const standings = act => act.people.map(({ x, z, turn, move, phase, stride }) => ({ x, z, turn, move, phase, stride }));
/** Whether the trolley can be brought to a helicopter standing at `pose`. */
export const cartReaches = (site, pose) => cartWay(site.crew.cart, pose, PUSHER_M) !== null;
