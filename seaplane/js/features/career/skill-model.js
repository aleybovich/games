// Skill jobs (PLAN 1.2, row WF): special cards on a board that ask for a skill and tip for it. Pure.
// A skill job is a job (job-model.js) with a `skill` part, saved with it:
//   scenic:    { kind: 'scenic', points: [{ kind, name, x, y, z, seen }], score }  sightseers over 2 or 3 sights on
//              the way to the destination; score: their comfort, 0..100 (the missions' smoothness)
//   rescue:    { kind: 'rescue', pickup: { x, z }, aboard, score }  somebody adrift on open water on the way; the
//              load comes aboard at the pickup; score: the landing before it (0..100), or null
//   shortlake: { kind: 'shortlake' }  a delivery to a small lake with no dock; score: the landing on it
// A short lake is a berthless destination: dest has `berthless: true` and the load comes off by stopping on the
// water near dest (its buoy) instead of at a berth. The plans (sights, the pickup, the lakes) come from the
// missions service; this file turns them into jobs and follows a job's progress.
import {
  BERTH_MAX_SPEED_MPS,
  DESTINATION_MIN_M,
  DESTINATION_RADIUS_M,
  PASSENGER_CARGO_LABEL,
  PASSENGER_KG,
  RESCUE_PEOPLE,
  SHORT_LAKE_MAX_KG,
  SIGHTSEER_KIND,
  SKILL_CHANCE,
  SUPPLY_CARGO_LABEL,
  SUPPLY_GOODS,
  SUPPLY_MIN_KG,
  SUPPLY_STEP_KG,
} from './config.js';
import { distanceKm } from './job-model.js';
import { jobPay } from './pay-model.js';
import { pick, randomInt } from './rand-model.js';

export const SKILL_KINDS = ['scenic', 'rescue', 'shortlake'];
const FULL_SCORE = 100;
const METRES_PER_KM = 1000;

/** The kind of skill job a card becomes (one of `kinds`, the ones that can be planned here), or null for most cards. */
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

/* ---- planning: what is asked of the missions service ---- */

/** Where a rescue's pickup is looked for: the middle of the route, so it is on the way. */
export function routeMiddle(job) {
  return { x: (job.origin.x + job.dest.x) / 2, z: (job.origin.z + job.dest.z) / 2 };
}

/**
 * A short lake for a card from the dock at `origin`: one of `lakes` (the missions service's, [{ id, name, x, z }])
 * that is in reach like any destination and not on the board yet (usedIds); null when there is none.
 */
export function pickLake(lakes, origin, usedIds, rand) {
  const free = lakes.filter(lake => {
    const away = Math.hypot(lake.x - origin.x, lake.z - origin.z);
    return away >= DESTINATION_MIN_M && away <= DESTINATION_RADIUS_M && usedIds.indexOf(lake.id) < 0;
  });
  return free.length ? pick(rand, free) : null;
}

/* ---- making a skill job from a card ---- */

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

function rescueJob(base, plan, rand) {
  const pickup = { x: plan.pickup.x, z: plan.pickup.z };
  return Object.assign({}, base, {
    kind: 'passengers',
    seats: 1,
    kg: PASSENGER_KG,
    goods: pick(rand, RESCUE_PEOPLE),
    label: PASSENGER_CARGO_LABEL,
    distanceKm: routeKm(base.origin, [pickup], base.dest),
    skill: { kind: 'rescue', pickup, aboard: false, score: null },
  });
}

function shortLakeJob(base, plan, rand, capacity) {
  const most = Math.min(capacity.cargoKg, SHORT_LAKE_MAX_KG);
  const steps = Math.max(0, Math.floor((most - SUPPLY_MIN_KG) / SUPPLY_STEP_KG));
  const lake = plan.lake;
  const dest = { id: lake.id, name: lake.name, x: lake.x, z: lake.z, berthless: true };
  return Object.assign({}, base, {
    kind: 'supply',
    seats: 0,
    kg: SUPPLY_MIN_KG + randomInt(rand, 0, steps) * SUPPLY_STEP_KG,
    goods: pick(rand, SUPPLY_GOODS),
    label: SUPPLY_CARGO_LABEL,
    dest,
    distanceKm: distanceKm(base.origin, dest),
    newPlace: false,
    skill: { kind: 'shortlake' },
  });
}

const BUILDERS = { scenic: scenicJob, rescue: rescueJob, shortlake: shortLakeJob };

/**
 * The card `base` (a job drawn by job-model.js) made a skill job of `kind` with its plan from the missions service:
 * scenic { sights: [{ kind, name, x, y, z }] }, rescue { pickup: { x, z } }, shortlake { lake: { id, name, x, z } }.
 * rand: the card's own seeded series; capacity: { cargoKg, seats }. Paid by its whole route (pay-model.js).
 */
export function skillJob(base, kind, plan, rand, capacity, payFactor) {
  const job = BUILDERS[kind](base, plan, rand, capacity);
  job.special = false;
  job.pay = jobPay(job, payFactor);
  return job;
}

/* ---- following the job ---- */

function seenCount(job) {
  let count = 0;
  for (const point of job.skill.points) if (point.seen) count++;
  return count;
}

/** How far the job has got, as a number that grows with every step done (sights seen, the pickup). */
export function stageOf(job) {
  if (!job || !job.skill) return 0;
  if (job.skill.kind === 'scenic') return seenCount(job);
  if (job.skill.kind === 'rescue') return job.skill.aboard ? 1 : 0;
  return 0;
}

/**
 * Where to fly next: { x, y, z, label, step: 'sight' | 'pickup' | 'dest', index (of the sight), of (sights) }.
 * A sight's y is its top (the target marker points there); a place on the water has y 0.
 */
export function nextStop(job) {
  const skill = job.skill;
  if (skill && skill.kind === 'scenic') {
    const index = skill.points.findIndex(point => !point.seen);
    if (index >= 0) {
      const point = skill.points[index];
      return { x: point.x, y: Math.max(0, point.y), z: point.z, label: point.name, step: 'sight', index, of: skill.points.length };
    }
  }
  if (skill && skill.kind === 'rescue' && !skill.aboard) {
    return { x: skill.pickup.x, y: 0, z: skill.pickup.z, label: 'Pick-up', step: 'pickup', index: 0, of: 1 };
  }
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

/** The person is aboard (a rescue): the landing before the pickup is the skill's score (null without one). */
export function pickUp(job) {
  job.skill.aboard = true;
  job.skill.score = Number.isFinite(job.landingScore) ? job.landingScore : null;
  return job;
}

/** Every step before the destination is done: all sights shown, the person picked up. */
export function isReady(job) {
  const skill = job && job.skill;
  if (!skill) return true;
  if (skill.kind === 'scenic') return seenCount(job) === skill.points.length;
  if (skill.kind === 'rescue') return skill.aboard === true;
  return true;
}

/** The load that should be aboard now (kg): a rescue's person only once picked up. */
export function cargoDueKg(job) {
  if (job.skill && job.skill.kind === 'rescue' && !job.skill.aboard) return 0;
  return job.kg;
}

/** The skill's score for the tip, 0..100, or null: comfort, the landing at the pickup, the landing on the lake. */
export function skillScore(job) {
  const skill = job.skill;
  if (!skill) return null;
  const score = skill.kind === 'shortlake' ? job.landingScore : skill.score;
  return Number.isFinite(score) ? score : null;
}

/**
 * Can the job be unloaded here? Every step done, and at the destination: its berth (dockId, the dock the aircraft
 * sits at, or null) or, for a berthless one, stopped at its buoy (stoppedAtSpot).
 */
export function isAtJobEnd(job, dockId, stoppedAtSpot) {
  if (!job || !isReady(job)) return false;
  return job.dest.berthless ? stoppedAtSpot === true : dockId === job.dest.id;
}

/**
 * At rest on the water within radiusM of a spot: the rule for a pickup and a berthless stop when the missions
 * feature (whose own rule it is) is missing. plane: { onWater, groundSpeed, pos }.
 */
export function stoppedNear(plane, spot, radiusM) {
  if (!plane.onWater || plane.groundSpeed >= BERTH_MAX_SPEED_MPS) return false;
  return Math.hypot(plane.pos.x - spot.x, plane.pos.z - spot.z) <= radiusM;
}

/** What the card adds: "3 sights", "pick-up at sea", "no dock". */
export function skillNote(job) {
  const skill = job.skill;
  if (skill.kind === 'scenic') return skill.points.length + ' sights';
  if (skill.kind === 'rescue') return 'pick-up at sea';
  return 'no dock';
}

/* ---- saving ---- */

function isPoint(value) {
  return value !== null && typeof value === 'object' && Number.isFinite(value.x) && Number.isFinite(value.z);
}

/** Is a saved skill part (and its destination) one that can be flown? */
export function validSkill(skill, dest) {
  if (!skill || typeof skill !== 'object') return false;
  if (skill.kind === 'scenic') return Array.isArray(skill.points) && skill.points.length > 0 && skill.points.every(isPoint);
  if (skill.kind === 'rescue') return isPoint(skill.pickup);
  return skill.kind === 'shortlake' && !!dest && dest.berthless === true;
}
