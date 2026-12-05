// The work loop's journey wired to the sim: the clock, money, the job in the one slot, the cargo
// aboard, saving and a crash. Wiring only: the state and its rules are work-model.js, the pose
// pose-model.js, pay pay-model.js, boards board-model.js. Acts only while the work task runs, so free
// flight and the missions never touch the journey (PLAN 1.2, Persistence). Fuel and costs (W3) are
// fuel-wiring.js and costs-wiring.js: they add steps to the pay slip (addSlipStep) and charge money.
import {
  CREW_KG,
  JOB_LOG_TYPE,
  SAVE_EVERY_S,
  WORK_TASK_ID,
} from './config.js';
import { boardAt, findOpenJob } from './board-model.js';
import { advanceClock } from './clock-model.js';
import { km, money } from './format-model.js';
import { cargoText, jobTitle } from './job-model.js';
import { deliverySlip } from './pay-model.js';
import { capturePose } from './pose-model.js';
import {
  acceptJob, arriveAt, beginWork, crashOutcome, deliverJob, leaveCargo, loseJob, pruneTaken, restoreWork,
} from './work-model.js';
import { createMoney } from './money-wiring.js';

const FUEL_REAL = 'real';
/** Below this a cargo difference is rounding, not cargo. */
const CARGO_EPSILON_KG = 0.5;
const LOST_TEXT = {
  crash: 'Crashed: the job and its cargo are lost.',
  dropped: 'Handed back.',
  left: 'The cargo was left behind.',
};

function copy(value) {
  return value == null ? null : JSON.parse(JSON.stringify(value));
}

/**
 * state: the career's saved object (its `work` part is restored here), save(): writes all of it,
 * docks: dock-wiring.js, economy: economy-wiring.js. Returns the journey's operations for the task, the
 * menu and the service.
 */
export function createJourney(sim, state, save, docks, economy) {
  state.work = restoreWork(state.work);
  const work = state.work;
  const plane = sim.plane;
  const poseFacts = { x: 0, y: 0, z: 0, onWater: true, headingDeg: 0, airspeedMps: 0, throttle: 0 };
  /** Functions slip -> slip run on every pay slip before it is banked (W3: upkeep and the fuel burned). */
  const slipSteps = [];
  let sinceSaveS = 0;
  const purse = createMoney(sim, work, () => saveNow());

  const working = () => sim.activeTaskId() === WORK_TASK_ID;
  const flyingWork = () => working() && sim.mode() === 'fly' && !plane.crashed;
  const aircraft = () => sim.service('aircraft');

  /* ---- saving ---- */

  function readPose() {
    poseFacts.x = plane.pos.x;
    poseFacts.y = plane.pos.y;
    poseFacts.z = plane.pos.z;
    poseFacts.onWater = plane.onWater;
    poseFacts.headingDeg = plane.heading;
    poseFacts.airspeedMps = plane.ias;
    poseFacts.throttle = plane.throttle;
    return poseFacts;
  }

  /** Remembers where the aircraft is and its fuel (at Fuel & weight Real), while working and in one piece. */
  function capture() {
    if (!working() || plane.crashed) return;
    work.where = capturePose(readPose());
    const service = aircraft();
    if (service && service.level() === FUEL_REAL) work.fuelKg = service.fuel().kg;
  }

  function saveNow() {
    pruneTaken(work);
    sinceSaveS = 0;
    save();
  }

  /** Saves with the aircraft where it is now (a board visit, a delivery, a pause, every SAVE_EVERY_S of flight). */
  function saveHere() {
    capture();
    saveNow();
  }

  /* ---- the clock: runs while the work task flies ---- */

  function onFrame(dt) {
    if (!flyingWork() || !(dt > 0)) return;
    work.clockH = advanceClock(work.clockH, dt);
    sinceSaveS += dt;
    if (sinceSaveS >= SAVE_EVERY_S) saveHere();
  }

  /** The clock goes back with a rewind (only a work flight's own snapshots). */
  const rewindState = {
    create: () => ({ working: false, clockH: 0 }),
    capture(slot) {
      slot.working = working();
      slot.clockH = work.clockH;
    },
    restore(slot) {
      if (slot.working && working()) work.clockH = slot.clockH;
    },
  };

  /* ---- the aircraft: the pilot alone and the job's cargo ---- */

  function cargoAboardKg(service, label) {
    let kg = 0;
    for (const item of service.payload().items) if (item.label === label) kg += item.kg;
    return kg;
  }

  /** The pilot alone (CREW_KG) and the job's cargo aboard. Safe to call again: it loads only what is missing. */
  function equip() {
    const service = aircraft();
    if (!service) return;
    service.setCrew(CREW_KG);
    const job = work.job;
    if (!job) return;
    const missingKg = job.aboardKg - cargoAboardKg(service, job.label);
    if (missingKg > CARGO_EPSILON_KG) service.load({ kg: missingKg, label: job.label, fixed: job.fixed });
  }

  /**
   * Every reset on the water gives the default aircraft (ARCHITECTURE 4.13): in work it is equipped
   * again. An aircraft put somewhere in one piece is no longer a wreck waiting on the crash screen.
   */
  function onReset(info) {
    if (!working()) return;
    work.crashPending = false;
    if (!info.airborne) equip();
  }

  /** The saved fuel back aboard on resuming (Fuel & weight Real; at Off the fuel is always the default). */
  function restoreFuel() {
    const service = aircraft();
    if (service && Number.isFinite(work.fuelKg)) service.setFuel(work.fuelKg);
  }

  /* ---- logbook and events ---- */

  function log(title, detail, data) {
    const flightlog = sim.service('flightlog');
    if (flightlog) flightlog.record({ type: JOB_LOG_TYPE, title, detail, data });
  }

  function lose(reason) {
    const job = loseJob(work);
    if (!job) return null;
    log('Job lost · ' + jobTitle(job), LOST_TEXT[reason] || reason, { jobId: job.id, reason });
    sim.emit('job:lost', { job: copy(job), reason });
    return job;
  }

  /* ---- the journey ---- */

  /** The first start (seed: the career's seed for its boards). Returns false when it had begun already. */
  function begin(seed) {
    if (!beginWork(work, seed, docks.home)) return false;
    saveNow();
    purse.announce(work.money, 'start');
    return true;
  }

  /** The aircraft has reached a dock's berth: a board visit (fuel and cargo stay as they are). */
  function arrive(dock) {
    arriveAt(work, dock);
    docks.destinations(dock);
    saveHere();
  }

  /** The input of the board models for `dock` now, or null while its destinations are being looked up. */
  function boardInput(dock) {
    const destinations = docks.destinationsNow(dock);
    if (!destinations) return null;
    return { seed: work.seed, site: dock, destinations, clockH: work.clockH, taken: work.taken, payFactor: economy.payFactor() };
  }

  /** The board of `dock` now (pay at the Work economy), or null while its destinations are being looked up. */
  function boardOf(dock) {
    const input = boardInput(dock);
    return input && boardAt(input);
  }

  /** Takes job `jobId` off the board of the dock the aircraft sits at and loads it. -> the job, or null. */
  function accept(jobId) {
    const dock = docks.current();
    if (!working() || !dock || work.job) return null;
    const input = boardInput(dock);
    const job = input && findOpenJob(input, jobId);
    if (!job || !acceptJob(work, job)) return null;
    equip();
    saveHere();
    sim.emit('job:accepted', { job: copy(work.job) });
    return copy(work.job);
  }

  /** The job's cargo off at its destination's berth, paid. -> the pay slip, or null when not there. */
  function deliver() {
    const job = work.job;
    const dock = docks.current();
    if (!working() || !job || !dock || dock.id !== job.dest.id) return null;
    const service = aircraft();
    const deliveredKg = service ? service.unload({ label: job.label }).kg : job.aboardKg;
    let slip = Object.assign(deliverySlip(job, deliveredKg, jobTitle(job), economy.label()), { at: Date.now(), clockH: work.clockH });
    for (const step of slipSteps) slip = step(slip);
    deliverJob(work, slip);
    saveHere();
    log(jobTitle(job), cargoText(job) + ' from ' + job.origin.name + ' · ' + km(job.distanceKm * 1000) + ' · paid ' + money(slip.totalUsd),
      { jobId: job.id, kind: job.kind, from: job.origin.id, to: job.dest.id, payUsd: slip.totalUsd });
    sim.emit('job:done', { job: copy(job), slip: copy(slip), money: work.money });
    purse.announce(slip.totalUsd, 'job');
    return copy(slip);
  }

  /** Hands the job back: its cargo comes off. -> the job, or null. */
  function drop() {
    if (!working() || !work.job) return null;
    const service = aircraft();
    if (service) service.unload({ label: work.job.label });
    const job = lose('dropped');
    saveHere();
    return copy(job);
  }

  /** The pilot left some of the job's cargo on the water (the aircraft's own UNLOAD action). */
  function onUnloaded(info) {
    const job = work.job;
    if (!working() || !job || !info.byPilot) return;
    let kg = 0;
    for (const item of info.items) if (item.label === job.label) kg += item.kg;
    if (kg <= 0) return;
    if (leaveCargo(work, kg) <= CARGO_EPSILON_KG) lose('left');
    saveNow();
  }

  /* ---- a crash ---- */

  /** Saved at once: a page closed on the crash screen comes back as a pilot who gave up. */
  function onCrash() {
    if (!working()) return;
    work.crashPending = true;
    saveNow();
  }

  function onRewind() {
    if (!working() || !work.crashPending) return;
    work.crashPending = false;
    saveHere();
  }

  /** The pilot left the crash screen without rewinding (or the page was closed on it): job lost, back at the last dock. */
  function giveUp() {
    if (!work.crashPending) return;
    lose('crash');
    crashOutcome(work);
    saveNow();
  }

  /** The work task ends (another task, the menu, a crash given up): keep where the aircraft is. */
  function end() {
    if (work.crashPending) giveUp();
    else saveHere();
  }

  if (work.crashPending) giveUp();
  sim.on('frame', onFrame);
  sim.on('reset', onReset);
  sim.on('crash', onCrash);
  sim.on('rewind', onRewind);
  sim.on('aircraft:unloaded', onUnloaded);
  sim.on('menu:open', () => {
    if (working() && !plane.crashed) saveHere();
  });
  sim.addRewindState(rewindState);

  return {
    work,
    working,
    begin,
    equip,
    restoreFuel,
    arrive,
    boardOf,
    accept,
    deliver,
    drop,
    end,
    saveHere,
    earn: purse.earn,
    spend: purse.spend,
    charge: purse.charge,
    addSlipStep: step => slipSteps.push(step),
  };
}
