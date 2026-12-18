// Special jobs (PLAN 1.2): cards on a board that are more than a delivery. Pure.
// A special job is a job (job-model.js) with a `skill` part, saved with it:
//   scenic:    { kind: 'scenic', points: [{ kind, name, x, y, z, seen }], score }  sightseers over 2 or 3 sights on
//              the way to the destination; score: their comfort, 0..100 (the missions' smoothness)
//   supplyrun: { kind: 'supplyrun', pier: { x, z, facing } }  an urgent load to an outpost pier with no cabin (the
//              pier of sim.world.addDock); score: the landing there
//   bomber:    { kind: 'bomber', fire: { x, z, strength }, drops, out }  a fire on land: scoop water, drop it; no
//              load; done (and paid by radio) when the fire is out; score: by the drops it took
//   rescue:    { kind: 'rescue', run }  survivors to pick up and put ashore at the destination (a rescue run:
//              rescue-model.js); done when they stand on its dock; no tip
// An outpost pier and a fire are destinations without a board (dest.berthless): the load comes off by stopping at
// the pier's berth. The plans (sights, the pier, the fire, the survivors) are made by skill-wiring.js with the
// missions service and the core; this file turns them into jobs and follows a job's progress.
import {
  BERTH_MAX_SPEED_MPS,
  BOMBER_DROP_SCORES,
  BOMBER_LATE_SCORE,
  OUTPOST_GOODS,
  PASSENGER_CARGO_LABEL,
  PASSENGER_KG,
  SIGHTSEER_KIND,
  SKILL_CHANCE,
  SUPPLY_CARGO_LABEL,
  SUPPLY_MIN_KG,
  SUPPLY_STEP_KG,
} from './config.js';
import { distanceKm } from './job-model.js';
import { jobPay } from './pay-model.js';
import { pick, randomInt } from './rand-model.js';
import { runGoods, runStop, validRun } from './rescue-model.js';
import { pickupStop, waitingAtOrigin } from './passengers-model.js';

/** The kinds a board draws by chance (a rescue is a card only when a distress call reaches the dock). */
export const BOARD_SKILL_KINDS = ['scenic', 'supplyrun', 'bomber'];

const FULL_SCORE = 100;
const METRES_PER_KM = 1000;

/** The kind of special job a card becomes (one of `kinds`, the ones that can be planned here), or null for most cards. */
export function pickSkill(rand, kinds) {
  if (!kinds || !kinds.length) return null;
  if (rand() >= SKILL_CHANCE) return null;
  return pick(rand, kinds);
}

/** The length of the whole route origin -> stops -> dest in km, to one decimal (as it is paid). */
export function routeKm(origin, stops, dest) {
  let metres = 0;
  let from = origin;
  for (const stop of stops.concat([dest])) {
    metres += Math.hypot(stop.x - from.x, stop.z - from.z);
    from = stop;
  }
  return Math.round(metres / (METRES_PER_KM / 10)) / 10;
}

/* ---- making a special job from a card ---- */

function scenicJob(base, plan, rand, capacity) {
  const seats = randomInt(rand, 1, Math.max(1, capacity.seats));
  const points = plan.sights.map(sight => ({ kind: sight.kind, name: sight.name, x: sight.x, y: sight.y, z: sight.z, seen: false }));
  return Object.assign({}, base, {
    kind: 'passengers',
    seats,
    kg: seats * PASSENGER_KG,
    goods: seats === 1 ? SIGHTSEER_KIND[0] : seats + ' ' + SIGHTSEER_KIND[1],
    label: PASSENGER_CARGO_LABEL,
    distanceKm: routeKm(base.origin, points, base.dest),
    skill: { kind: 'scenic', points, score: FULL_SCORE },
  });
}

function supplyRunJob(base, plan, rand, capacity) {
  const steps = Math.max(0, Math.floor((capacity.cargoKg - SUPPLY_MIN_KG) / SUPPLY_STEP_KG));
  const pier = plan.pier;
  const dest = { id: pier.id, name: pier.name, x: pier.berth.x, z: pier.berth.z, berthless: true };
  return Object.assign({}, base, {
    kind: 'supply',
    seats: 0,
    kg: SUPPLY_MIN_KG + randomInt(rand, 0, steps) * SUPPLY_STEP_KG,
    goods: pick(rand, OUTPOST_GOODS),
    label: SUPPLY_CARGO_LABEL,
    dest,
    distanceKm: distanceKm(base.origin, dest),
    newPlace: false,
    skill: { kind: 'supplyrun', pier: { x: pier.x, z: pier.z, facing: pier.facing } },
  });
}

function bomberJob(base, plan) {
  const fire = plan.fire;
  const dest = { id: fire.id, name: fire.name, x: fire.x, z: fire.z, berthless: true };
  return Object.assign({}, base, {
    kind: 'supply',
    seats: 0,
    kg: 0,
    goods: 'Water',
    label: SUPPLY_CARGO_LABEL,
    dest,
    distanceKm: distanceKm(base.origin, dest),
    newPlace: false,
    skill: { kind: 'bomber', fire: { x: fire.x, z: fire.z, strength: 1 }, drops: 0, out: false },
  });
}

const BUILDERS = { scenic: scenicJob, supplyrun: supplyRunJob, bomber: bomberJob };

/**
 * The card `base` (a job drawn by job-model.js) made a special job of `kind` with its plan: scenic { sights:
 * [{ kind, name, x, y, z }] }, supplyrun { pier: { id, name, x, z, facing, berth: { x, z } } }, bomber { fire:
 * { id, name, x, z } }. rand: the card's own seeded series; capacity: { cargoKg, seats }.
 */
export function skillJob(base, kind, plan, rand, capacity, payFactor) {
  const job = BUILDERS[kind](base, plan, rand, capacity);
  job.special = false;
  delete job.bonus;
  job.pay = jobPay(job, payFactor);
  return job;
}

/**
 * A rescue as a job on the board of `origin` (a distress call that reached the dock): run (rescue-model.js), its
 * drop-off the destination. id: the card's id.
 */
export function rescueJob(id, origin, run, payFactor) {
  const from = { id: origin.id, name: origin.name, x: origin.x, z: origin.z };
  const drop = run.drop;
  const job = {
    id,
    kind: 'passengers',
    origin: from,
    dest: { id: drop.id, name: drop.name, x: drop.x, z: drop.z },
    distanceKm: routeKm(from, [run.at], drop),
    kg: 0,
    seats: run.count,
    goods: runGoods(run),
    label: PASSENGER_CARGO_LABEL,
    special: false,
    newPlace: false,
    pay: 0,
    skill: { kind: 'rescue', run },
  };
  job.pay = jobPay(job, payFactor);
  return job;
}

/* ---- following the job ---- */

function seenCount(job) {
  let count = 0;
  for (const point of job.skill.points) if (point.seen) count++;
  return count;
}

/**
 * How far the job has got, as a number that grows with every step done (passengers aboard, sights seen, survivors
 * aboard, drops made); -1 while a job's passengers still wait at the dock it was taken at.
 */
export function stageOf(job) {
  if (waitingAtOrigin(job)) return -1;
  if (!job || !job.skill) return 0;
  const skill = job.skill;
  if (skill.kind === 'scenic') return seenCount(job);
  if (skill.kind === 'rescue') return skill.run.aboard ? 1 : 0;
  if (skill.kind === 'bomber') return skill.drops + (skill.out ? 1 : 0);
  return 0;
}

/**
 * Where to fly next: { x, y, z, label, step: 'sight' | 'pickup' | 'fire' | 'dest', index (of the sight), of }.
 * A sight's y is its top (the target marker points there); a place on the water has y 0. Passengers still on the
 * dock the job was taken at are picked up first.
 */
export function nextStop(job) {
  if (waitingAtOrigin(job)) return pickupStop(job);
  const skill = job.skill;
  if (skill && skill.kind === 'scenic') {
    const index = skill.points.findIndex(point => !point.seen);
    if (index >= 0) {
      const point = skill.points[index];
      return { x: point.x, y: Math.max(0, point.y), z: point.z, label: point.name, step: 'sight', index, of: skill.points.length };
    }
  }
  if (skill && skill.kind === 'rescue') {
    const stop = runStop(skill.run);
    return { x: stop.x, y: 0, z: stop.z, label: stop.label, step: stop.step, index: 0, of: 1 };
  }
  if (skill && skill.kind === 'bomber') return { x: job.dest.x, y: 0, z: job.dest.z, label: 'Fire', step: 'fire', index: 0, of: 1 };
  return { x: job.dest.x, y: 0, z: job.dest.z, label: job.dest.name, step: 'dest', index: 0, of: 1 };
}

/** Marks the sights `isSeen(point)` says were seen now. Returns the first one newly seen, or null. Scenic jobs only. */
export function seeSights(job, isSeen) {
  if (!job || !job.skill || job.skill.kind !== 'scenic') return null;
  let first = null;
  for (const point of job.skill.points) {
    if (point.seen || !isSeen(point)) continue;
    point.seen = true;
    if (!first) first = point;
  }
  return first;
}

/** A drop on the fire of a bomber job: how strong it burns now, and whether it is out. */
export function noteDrop(job, strength, out) {
  const skill = job.skill;
  skill.drops += 1;
  skill.fire.strength = out ? 0 : strength;
  skill.out = out === true;
  return job;
}

/** Every step before the destination is done: the passengers aboard, all sights shown, the survivors aboard. */
export function isReady(job) {
  if (waitingAtOrigin(job)) return false;
  const skill = job && job.skill;
  if (!skill) return true;
  if (skill.kind === 'scenic') return seenCount(job) === skill.points.length;
  if (skill.kind === 'rescue') return skill.run.aboard === true;
  return true;
}

/** The score for the tip, 0..100, or null: comfort, the landing at the pier, the drops a fire took; a rescue has none. */
export function skillScore(job) {
  const skill = job.skill;
  if (!skill || skill.kind === 'rescue') return null;
  if (skill.kind === 'bomber') return BOMBER_DROP_SCORES[skill.drops - 1] || BOMBER_LATE_SCORE;
  const score = skill.kind === 'supplyrun' ? job.landingScore : skill.score;
  return Number.isFinite(score) ? score : null;
}

/**
 * Is the job done here without the pilot's UNLOAD: a fire that is out, survivors who stand on the dock?
 */
export function isDoneByItself(job) {
  const skill = job && job.skill;
  if (!skill) return false;
  if (skill.kind === 'bomber') return skill.out === true;
  return skill.kind === 'rescue' && skill.run.done === true;
}

/**
 * Can the job be unloaded here by the pilot? Every step done, and at the destination: its berth (dockId, the dock
 * the aircraft sits at, or null) or, for an outpost pier, stopped at its berth (stoppedAtSpot). Never a bomber job
 * or a rescue: they end by themselves (isDoneByItself).
 */
export function isAtJobEnd(job, dockId, stoppedAtSpot) {
  if (!job || !isReady(job)) return false;
  const kind = job.skill ? job.skill.kind : null;
  if (kind === 'bomber' || kind === 'rescue') return false;
  return job.dest.berthless ? stoppedAtSpot === true : dockId === job.dest.id;
}

/** At rest on the water within radiusM of a spot. plane: { onWater, groundSpeed, pos }. */
export function stoppedNear(plane, spot, radiusM) {
  if (!plane.onWater || plane.groundSpeed >= BERTH_MAX_SPEED_MPS) return false;
  return Math.hypot(plane.pos.x - spot.x, plane.pos.z - spot.z) <= radiusM;
}

/** What the card adds: "3 sights", "outpost pier", "fire on land", "2 people adrift". */
export function skillNote(job) {
  const skill = job.skill;
  if (skill.kind === 'scenic') return skill.points.length + ' sights';
  if (skill.kind === 'supplyrun') return 'outpost pier';
  if (skill.kind === 'bomber') return 'scoop and drop';
  return job.goods;
}

/* ---- saving ---- */

function isPoint(value) {
  return value !== null && typeof value === 'object' && Number.isFinite(value.x) && Number.isFinite(value.z);
}

/** Is a saved skill part (and its destination) one that can be flown? Kinds of older versions are not. */
export function validSkill(skill, dest) {
  if (!skill || typeof skill !== 'object') return false;
  if (skill.kind === 'scenic') return Array.isArray(skill.points) && skill.points.length > 0 && skill.points.every(isPoint);
  if (skill.kind === 'supplyrun') return isPoint(skill.pier) && Number.isFinite(skill.pier.facing) && !!dest && dest.berthless === true;
  if (skill.kind === 'bomber') return isPoint(skill.fire) && Number.isFinite(skill.fire.strength) && Number.isFinite(skill.drops);
  return skill.kind === 'rescue' && validRun(skill.run);
}
