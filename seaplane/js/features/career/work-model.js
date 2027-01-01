// The work mode's journey: money, the job in the one slot, the streak, the fuel still to settle, the
// last dock, where the aircraft is, and what happens on accepting, delivering and crashing. Pure.
// Saved inside the career object as `work` (sites-model.js keeps it):
// { v, started, seed, money, fuelKg, fuelDueKg, job, lastDock, where, crashPending, lastSlip, jobsDone, earnedUsd, streak, hangar,
//   outlook, legs, legOpen, quietLegs, event, call, trouble, company, course }
//   job:       the accepted job (job-model.js, skill-model.js, its weather bonus outlook-model.js) plus
//              { grade, rewound, landingScore }, or null
//   fuelDueKg: fuel put in at berths since the last pay slip (it is charged there)
//   lastDock:  { id, name, x, z, headingDeg } the berth where the journey goes on after a crash or a tow
//   where:     the pose to resume (pose-model.js), or null for home
//   earnedUsd: what the pay slips came to, all told (a total for the logbook; never spent from)
//   streak:    deliveries in a row without a crash
//   hangar:    the fleet of aircraft owned, the one flown and the upgrades fitted (hangar-model.js)
//   outlook:   the conditions each card of this round's boards was drawn in (outlook-model.js), so its bonus stays
//   legs, legOpen, quietLegs, event: the flight legs flown and the event of this one (events-model.js)
//   call:      a distress call offered or taken in flight (events-model.js), or null
//   trouble:   the aircraft's trouble (a rough engine, a fuel leak: the aircraft service's record), or null
//   company:   Coast Air, its captains and their jobs on played time, the cards they took (company-model.js)
//   course:    the dock the pilot picked on the map to fly to with no job aboard (course-model.js), or null
import { START_MONEY_USD, WORK_VERSION } from './config.js';
import { courseAt, restoreCourse } from './course-model.js';
import { convertOldCompany, createCompany, isOldCompany, oldPilots, restoreCompany } from './company-model.js';
import { createHangar, restoreHangar } from './hangar-model.js';
import { EVENT_QUIET_START_LEGS } from './config.js';
import { restoreCall, restoreEvent } from './events-model.js';
import { createOutlook, restoreOutlook, validBonus } from './outlook-model.js';
import { validSkill } from './skill-model.js';
import { parkedPose, validPose } from './pose-model.js';

/** A journey that has not begun. */
export function createWork() {
  return {
    v: WORK_VERSION,
    started: false,
    seed: 0,
    money: 0,
    fuelKg: null,
    fuelDueKg: 0,
    job: null,
    lastDock: null,
    where: null,
    crashPending: false,
    lastSlip: null,
    jobsDone: 0,
    earnedUsd: 0,
    streak: 0,
    hangar: createHangar(),
    outlook: createOutlook(),
    legs: 0,
    legOpen: false,
    quietLegs: EVENT_QUIET_START_LEGS,
    event: null,
    call: null,
    trouble: null,
    company: createCompany(),
    course: null,
    rewoundIds: [],
  };
}

/** How many jobs flown with a rewind and back on their board since are remembered (the newest). */
const REWOUND_KEPT = 12;

function restoreRewoundIds(saved) {
  return Array.isArray(saved) ? saved.filter(id => typeof id === 'string').slice(-REWOUND_KEPT) : [];
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function finiteOr(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

function countOr0(value) {
  return Math.max(0, Math.floor(finiteOr(value, 0)));
}

function validSite(site) {
  return isPlainObject(site) && typeof site.id === 'string' && Number.isFinite(site.x) && Number.isFinite(site.z);
}

/** A saved job, or null when it cannot be flown (no destination, no load). */
function restoreJob(job) {
  if (!isPlainObject(job) || typeof job.id !== 'string' || !validSite(job.dest) || !validSite(job.origin)) return null;
  if (!Number.isFinite(job.pay) || !Number.isFinite(job.distanceKm)) return null;
  // a job of an older version that is no longer offered (of a kind the game once had) is dropped, at no charge
  if (job.skill !== undefined && !validSkill(job.skill, job.dest)) return null;
  if (!(job.kg > 0) && !job.skill) return null;
  const restored = Object.assign({}, job, { grade: typeof job.grade === 'string' ? job.grade : null, rewound: job.rewound === true });
  const bonus = validBonus(job.bonus);
  if (bonus) restored.bonus = bonus;
  else delete restored.bonus;
  return restored;
}

/** The berth's record: written once, and frozen to say so (a value for the rewind's versions: state-versions-model.js). */
function restoreDock(dock) {
  if (!validSite(dock)) return null;
  return Object.freeze({ id: dock.id, name: String(dock.name || ''), x: dock.x, z: dock.z, headingDeg: finiteOr(dock.headingDeg, 0) });
}

function restoreSlip(slip) {
  return isPlainObject(slip) && Array.isArray(slip.lines) && Number.isFinite(slip.totalUsd) ? slip : null;
}

/**
 * The journey from what the store gave back (missing, damaged or older): every field is checked on
 * its own and a bad one falls back to its default. Money is never below zero.
 */
export function restoreWork(saved) {
  const work = createWork();
  if (!isPlainObject(saved)) return work;
  // an older hangar becomes a fleet whose registrations keep clear of an old company's pilots' aircraft; those
  // pilots then become captains flying their Beavers, added to the fleet, and the hire prices less the Beavers come back
  const hangar = restoreHangar(saved.hangar, oldPilots(saved.company).map(p => p.registration));
  const old = isOldCompany(saved.company) ? convertOldCompany(saved.company, hangar) : null;
  const company = old ? old.company : restoreCompany(saved.company, hangar);
  return Object.assign(work, {
    started: saved.started === true,
    seed: finiteOr(saved.seed, 0) >>> 0,
    money: Math.max(0, finiteOr(saved.money, 0)) + (old ? old.refundUsd : 0),
    fuelKg: Number.isFinite(saved.fuelKg) ? saved.fuelKg : null,
    fuelDueKg: Math.max(0, finiteOr(saved.fuelDueKg, 0)),
    job: restoreJob(saved.job),
    lastDock: restoreDock(saved.lastDock),
    where: validPose(saved.where),
    crashPending: saved.crashPending === true,
    lastSlip: restoreSlip(saved.lastSlip),
    jobsDone: countOr0(saved.jobsDone),
    earnedUsd: Math.max(0, finiteOr(saved.earnedUsd, 0)),
    streak: countOr0(saved.streak),
    hangar,
    outlook: restoreOutlook(saved.outlook),
    legs: countOr0(saved.legs),
    legOpen: saved.legOpen === true,
    quietLegs: Number.isFinite(saved.quietLegs) ? countOr0(saved.quietLegs) : EVENT_QUIET_START_LEGS,
    event: restoreEvent(saved.event),
    call: restoreCall(saved.call),
    trouble: isPlainObject(saved.trouble) ? saved.trouble : null,
    company,
    course: saved.job ? null : restoreCourse(saved.course),
    rewoundIds: restoreRewoundIds(saved.rewoundIds),
  });
}

/**
 * The first start: the starting money, at home (dock: the home berth). Returns false when the journey
 * had begun already (nothing changes then).
 */
export function beginWork(work, seed, dock) {
  if (work.started) return false;
  work.started = true;
  work.seed = seed >>> 0;
  work.money = START_MONEY_USD;
  work.lastDock = restoreDock(dock);
  work.where = null;
  return true;
}

/**
 * The aircraft has reached a dock's berth, where `fuelKg` was put in: the journey goes on from here after a crash, and
 * a course to this dock is flown.
 */
export function arriveAt(work, dock, fuelKg) {
  work.lastDock = restoreDock(dock);
  if (courseAt(work.course, dock)) work.course = null;
  if (fuelKg > 0) work.fuelDueKg += fuelKg;
}

/**
 * Takes a job off a board into the one slot; the job says where to fly now, so a course ends. Returns false (and
 * changes nothing) while another job is in it.
 */
export function acceptJob(work, job) {
  if (work.job || !job) return false;
  // a job flown with a rewind that went back to before it was taken keeps that mark when it is taken again
  work.job = Object.assign({}, job, { grade: null, rewound: work.rewoundIds.indexOf(job.id) >= 0 });
  work.course = null;
  return true;
}

/** The pilot picks the dock to fly to (null: none any more). Returns false (and changes nothing) with a job aboard. */
export function setCourse(work, dock) {
  if (work.job && dock) return false;
  work.course = restoreCourse(dock);
  return true;
}

/**
 * A landing with the job aboard was graded: the last one before UNLOAD counts for the tip. score (0..100, the
 * flight log's) is kept as landingScore for a skill job's tip (skill-model.js).
 */
export function noteLanding(work, grade, score) {
  if (!work.job) return;
  work.job.grade = grade;
  if (Number.isFinite(score)) work.job.landingScore = score;
}

/**
 * The flight went back in time: no landing tip for the job aboard. A rewind takes the whole journey back, but not
 * this mark. before ({ job, rewoundIds }, or nothing when the journey itself did not go back): the job aboard and the
 * ids remembered just before the rewind. A job that was aboard then and is not now (it was taken after the moment
 * gone back to and is on its board again) is remembered in work.rewoundIds, so that taking it again gives the same
 * marked job (acceptJob).
 */
export function noteRewind(work, before) {
  const ids = (before && Array.isArray(before.rewoundIds) ? before.rewoundIds : work.rewoundIds).slice();
  const left = before && before.job && !(work.job && work.job.id === before.job.id) ? before.job.id : null;
  if (left && ids.indexOf(left) < 0) ids.push(left);
  work.rewoundIds = ids.slice(-REWOUND_KEPT);
  if (work.job) work.job.rewound = true;
}

/** Banks a pay slip ({ totalUsd, ... }) for the job in the slot, which is done; the fuel is settled. Returns the job. */
export function deliverJob(work, slip) {
  const job = work.job;
  work.money = Math.max(0, work.money + slip.totalUsd);
  work.lastSlip = slip;
  work.fuelDueKg = 0;
  work.jobsDone += 1;
  work.earnedUsd += Math.max(0, slip.totalUsd);
  work.streak += 1;
  work.job = null;
  return job;
}

/** Empties the slot (handed back, crashed). Returns the job, or null. */
export function loseJob(work) {
  const job = work.job;
  work.job = null;
  return job;
}

/** A crash, rewound or not, ends the streak. */
export function noteCrash(work) {
  work.crashPending = true;
  work.streak = 0;
}

/**
 * The pilot gave up after a crash: the job is lost, the repair is paid as far as the money goes, and the
 * journey goes on at the last dock with a full tank. -> { lostJob (or null), repairUsd (what was paid) }.
 */
export function crashOutcome(work, repairUsd) {
  const lostJob = loseJob(work);
  const paid = pay(work, repairUsd);
  work.crashPending = false;
  work.fuelKg = null;
  work.where = work.lastDock ? parkedPose(work.lastDock) : null;
  // the aircraft comes back mended, and whoever called for help has been found by another crew
  work.trouble = null;
  work.call = null;
  work.event = null;
  return { lostJob, repairUsd: paid };
}

/** A tow to the last dock, with a full tank: paid as far as the money goes, the job stays aboard. -> what was paid. */
export function towOutcome(work, towUsd) {
  const paid = pay(work, towUsd);
  work.fuelKg = null;
  work.where = work.lastDock ? parkedPose(work.lastDock) : null;
  return paid;
}

/** Adds money. Returns whether anything was added. */
export function earn(work, usd) {
  if (!(usd > 0)) return false;
  work.money += usd;
  return true;
}

/** Takes money when there is enough (a purchase). Returns whether it was paid. */
export function spend(work, usd) {
  if (!(usd > 0) || work.money < usd) return false;
  work.money -= usd;
  return true;
}

/** Takes a bill as far as the money goes, never below zero (a repair, a tow). Returns what was paid. */
export function pay(work, usd) {
  const paid = Math.min(work.money, Math.max(0, finiteOr(usd, 0)));
  work.money -= paid;
  return paid;
}
