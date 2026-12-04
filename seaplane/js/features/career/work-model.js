// The work mode's journey: money, the clock, the job in the one slot, the last dock, where the
// aircraft is, and what happens on accepting, delivering and crashing. Pure.
// Saved inside the career object as `work` (sites-model.js keeps it, and anything it does not know):
// { v, started, seed, money, clockH, fuelKg, job, taken, lastDock, where, crashPending, slips, jobsDone,
//   tankUsdPerKg, ledger }
//   job:      the accepted job (job-model.js) plus { aboardKg, acceptedH }, or null
//   taken:    { jobId: closesH } of jobs accepted, so their board never shows them again (pruned once closed)
//   lastDock: { id, name, x, z, headingDeg } the berth where the journey goes on after a crash
//   where:    the pose to resume (pose-model.js), or null for home
//   tankUsdPerKg: what the fuel in the tank cost on average (W3; the slip values the fuel burned at it)
//   ledger:   km, take-offs and fuel since the last slip and in all (costs-model.js, W3)
import { FUEL_HOME_USD_PER_KG, SLIPS_KEPT, START_MONEY_USD, WORK_VERSION } from './config.js';
import { createLedger, restoreLedger } from './costs-model.js';
import { dockPose, validPose } from './pose-model.js';

/** A journey that has not begun: no money yet, the clock at its start. */
export function createWork() {
  return {
    v: WORK_VERSION,
    started: false,
    seed: 0,
    money: 0,
    clockH: 0,
    fuelKg: null,
    job: null,
    taken: {},
    lastDock: null,
    where: null,
    crashPending: false,
    slips: [],
    jobsDone: 0,
    tankUsdPerKg: FUEL_HOME_USD_PER_KG,
    ledger: createLedger(),
  };
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function finiteOr(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

function validSite(site) {
  return isPlainObject(site) && typeof site.id === 'string' && Number.isFinite(site.x) && Number.isFinite(site.z);
}

/** A saved job, or null when it cannot be flown (no destination, no load). */
function restoreJob(job) {
  if (!isPlainObject(job) || typeof job.id !== 'string' || !validSite(job.dest) || !validSite(job.origin)) return null;
  if (!(job.kg > 0) || !Number.isFinite(job.pay) || !Number.isFinite(job.distanceKm)) return null;
  const aboardKg = Number.isFinite(job.aboardKg) ? Math.max(0, Math.min(job.kg, job.aboardKg)) : job.kg;
  return Object.assign({}, job, { aboardKg });
}

function restoreDock(dock) {
  if (!validSite(dock)) return null;
  return { id: dock.id, name: String(dock.name || ''), x: dock.x, z: dock.z, headingDeg: finiteOr(dock.headingDeg, 0) };
}

function restoreTaken(taken) {
  const out = {};
  if (!isPlainObject(taken)) return out;
  for (const id of Object.keys(taken)) {
    if (Number.isFinite(taken[id])) out[id] = taken[id];
  }
  return out;
}

/**
 * The journey from what the store gave back (missing, damaged or older): every field is checked on
 * its own and a bad one falls back to its default; fields this version does not know are kept.
 */
export function restoreWork(saved) {
  const work = createWork();
  if (!isPlainObject(saved)) return work;
  Object.assign(work, saved, {
    v: WORK_VERSION,
    started: saved.started === true,
    seed: finiteOr(saved.seed, 0) >>> 0,
    money: finiteOr(saved.money, 0),
    clockH: Math.max(0, finiteOr(saved.clockH, 0)),
    fuelKg: Number.isFinite(saved.fuelKg) ? saved.fuelKg : null,
    job: restoreJob(saved.job),
    taken: restoreTaken(saved.taken),
    lastDock: restoreDock(saved.lastDock),
    where: validPose(saved.where),
    crashPending: saved.crashPending === true,
    slips: Array.isArray(saved.slips) ? saved.slips.filter(isPlainObject).slice(0, SLIPS_KEPT) : [],
    jobsDone: Math.max(0, Math.floor(finiteOr(saved.jobsDone, 0))),
    tankUsdPerKg: Math.max(0, finiteOr(saved.tankUsdPerKg, FUEL_HOME_USD_PER_KG)),
    ledger: restoreLedger(saved.ledger),
  });
  return work;
}

/**
 * The first start: the starting money, the clock at its start, at home (dock: the home berth).
 * Returns false when the journey had begun already (nothing changes then).
 */
export function beginWork(work, seed, dock) {
  if (work.started) return false;
  work.started = true;
  work.seed = seed >>> 0;
  work.money = START_MONEY_USD;
  work.clockH = 0;
  work.lastDock = restoreDock(dock);
  work.where = null;
  return true;
}

/** The aircraft has reached a dock's berth: the journey goes on from here after a crash. */
export function arriveAt(work, dock) {
  work.lastDock = restoreDock(dock);
}

/**
 * Takes a job off a board into the one slot: its whole load is aboard from now on. Returns false
 * (and changes nothing) while another job is in the slot.
 */
export function acceptJob(work, job) {
  if (work.job || !job) return false;
  const accepted = Object.assign({}, job, { aboardKg: job.kg, acceptedH: work.clockH });
  delete accepted.hoursLeft;
  work.job = accepted;
  work.taken[job.id] = job.closesH;
  return true;
}

/** The pilot left `kg` of the job's cargo behind (aircraft UNLOAD 50 KG). Returns what is still aboard. */
export function leaveCargo(work, kg) {
  if (!work.job || !(kg > 0)) return work.job ? work.job.aboardKg : 0;
  work.job.aboardKg = Math.max(0, work.job.aboardKg - kg);
  return work.job.aboardKg;
}

/** Banks a pay slip ({ totalUsd, ... }) for the job in the slot, which is done. Returns the job. */
export function deliverJob(work, slip) {
  const job = work.job;
  work.money += slip.totalUsd;
  work.slips.unshift(slip);
  work.slips.length = Math.min(work.slips.length, SLIPS_KEPT);
  work.jobsDone += 1;
  work.job = null;
  return job;
}

/** Empties the slot (dropped, cargo left behind, crashed). Returns the job, or null. */
export function loseJob(work) {
  const job = work.job;
  work.job = null;
  return job;
}

/**
 * The pilot gave up after a crash (PLAN 1.2: the job and its cargo are lost; no repair costs,
 * reputation or fees before W6, which adds them here). The journey goes on at the last dock.
 * -> { lostJob } (null when the slot was empty).
 */
export function crashOutcome(work) {
  const lostJob = loseJob(work);
  work.crashPending = false;
  work.where = work.lastDock ? dockPose(work.lastDock) : null;
  return { lostJob };
}

/** Forgets accepted jobs whose time on the board is over (they could not come back anyway). */
export function pruneTaken(work) {
  for (const id of Object.keys(work.taken)) {
    if (work.taken[id] <= work.clockH) delete work.taken[id];
  }
}

/** Adds money (whole or not; the view rounds). */
export function earn(work, usd) {
  if (!(usd > 0)) return false;
  work.money += usd;
  return true;
}

/**
 * Takes money that must be paid even into the red (upkeep, fuel by boat), or, with floorUsd, only while the
 * balance stays at or above it (fuel at a pump: -OVERDRAFT_LIMIT_USD). The seam for W6's overdraft rules.
 * Returns whether it was paid.
 */
export function charge(work, usd, floorUsd) {
  if (!(usd > 0)) return false;
  if (Number.isFinite(floorUsd) && work.money - usd < floorUsd) return false;
  work.money -= usd;
  return true;
}

/** Takes money when there is enough (never into the red). Returns whether it was paid. */
export function spend(work, usd) {
  if (!(usd > 0) || work.money < usd) return false;
  work.money -= usd;
  return true;
}
