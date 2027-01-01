// The `career` task: the game. One long-running flight from dock to dock, no end screen. Starting it begins the
// journey or puts the aircraft back where it was left; every frame it notices a dock reached, follows a special job
// (skill-wiring.js), a rescue run (rescue-wiring.js), the passengers on and off the docks (passengers-wiring.js),
// a freight job's load going on and off (cargo-wiring.js), the flight's events (events-wiring.js) and the mechanic
// (mechanic-wiring.js), shows the Complete note while one of those is under way at a dock (transfer-note-wiring.js),
// and keeps the action button (UNLOAD / DROP / REPAIR / CALL MECHANIC / BOARD), the objective,
// the target (the job's next stop; while a load waits on its dock, that dock; with no job, the dock the pilot picked on
// the map, in green, else the dock the objective sends the pilot to), the second mark and the chip up to date.
// Wiring only: the journey is journey-wiring.js, the screens work-ui-wiring.js.
import { WORK_TASK_ID } from './config.js';
import { flownAirframe } from './hangar-model.js';
import { chipText, dockTargetFor, objectiveFor } from './objective-model.js';
import { resumePlan } from './pose-model.js';
import { nextStop, stageOf } from './skill-model.js';

/** The objective, chip and target are worked out this often (s); the action button every frame. */
const HUD_EVERY_S = 0.25;
const SEED_RANGE = 4294967296;
const ACTION_BOARD = 'BOARD';
const ACTION_UNLOAD = 'UNLOAD';
/** The marker of a fire stands this far above its ground (m): over the trees round it. */
const FIRE_MARK_UP_M = 12;

/**
 * parts: { journey, docks, ui, skills, rescue, events, mechanic, passengers, cargo, notes } (journey-wiring.js,
 * dock-wiring.js, work-ui-wiring.js, skill-wiring.js, rescue-wiring.js, events-wiring.js, mechanic-wiring.js,
 * passengers-wiring.js, cargo-wiring.js, transfer-note-wiring.js).
 * Returns { def: the task definition, tow() -> { paidUsd } or false }.
 */
export function createWorkTask(sim, parts) {
  const { journey, docks, ui, skills, rescue, events, mechanic, passengers, cargo, notes } = parts;
  const work = journey.work;
  /** The running task's context, to put the aircraft somewhere after a tow. */
  let live = null;
  /** What the HUD shows now, so it is written only when it changes. */
  const shown = { dockId: null, jobId: null, courseId: null, action: null, objective: '', progress: null, targetKey: undefined, sinceHudS: 0 };
  /** With no job aboard: the dock the objective names, as the target (dockTargetFor), worked out with the objective. */
  let dockTarget = null;

  /* ---- where the flight begins ---- */

  /**
   * Where the aircraft goes on the water for a plan: where the pilot left it; brought to a dock (a tow, a repair:
   * plan.berth), where the type flown lies at that dock's berth (sim.world.berthPose: a longer type further out).
   */
  function waterSpot(plan) {
    if (!plan.berth || typeof sim.world.berthPose !== 'function') return plan;
    return sim.world.berthPose({ x: plan.x, z: plan.z, headingDeg: plan.headingDeg }, flownAirframe(work.hangar));
  }

  /** Back where the journey was left (at home on the first start: the task runner put it there). -> the plan, or null. */
  function place(ctx) {
    const where = work.where;
    const plan = where && resumePlan(where, sim.world.heightAt(where.x, where.z));
    if (!plan) return null;
    if (plan.kind === 'water') {
      const spot = waterSpot(plan);
      ctx.placeOnWater({ x: spot.x, z: spot.z }, plan.headingRad);
    } else {
      ctx.placeAirborne({ x: plan.x, y: plan.y, z: plan.z }, plan.headingRad, plan.airspeedMps);
      ctx.setThrottle(plan.throttle);
    }
    if (plan.flaps !== undefined) ctx.setFlaps(plan.flaps);
    if (plan.trim !== undefined) ctx.setTrim(plan.trim);
    return plan;
  }

  /** The engine as the pilot left it (a pose of an older version does not say: it is left as the reset has it). */
  function setEngine(plan) {
    const service = sim.service('aircraft');
    if (!service || !plan || plan.engineOff === undefined) return;
    if (plan.engineOff) service.stopEngine();
    else service.startEngine();
  }

  /** The aircraft where the journey stands, equipped and fuelled as saved. */
  function settle(ctx) {
    docks.forget();
    const plan = place(ctx);
    journey.equip();
    journey.restoreFuel();
    setEngine(plan);
  }

  function start(ctx) {
    live = ctx;
    journey.begin(Math.floor(ctx.rand() * SEED_RANGE));
    settle(ctx);
    docks.destinations(work.lastDock || docks.home); // most often the board asked for first: look its destinations up now
    shown.dockId = null;
    shown.action = null;
    shown.objective = '';
    shown.progress = null;
    shown.targetKey = undefined;
    dockTarget = null;
    shown.sinceHudS = HUD_EVERY_S;
    journey.saveHere();
  }

  /** The objective and chip at once, not a quarter second later. */
  function refreshSoon() {
    shown.sinceHudS = HUD_EVERY_S;
  }

  // the money chip shows a payment at once (a Coast Air run paid while flying, the price of a pilot)
  sim.on('career:money', refreshSoon);
  // after a rewind the job, the money and the captains are those of that moment: the words follow at once
  sim.on('rewind', refreshSoon);

  /* ---- the action button ---- */

  function unload() {
    // the slip comes up on job:done (work-ui-wiring.js), however the job was delivered; a freight job's is paid
    // when the dock hands have carried its load out (cargo-wiring.js)
    if (cargo.unload() || journey.deliver()) refreshSoon();
  }

  const unloadAction = { label: ACTION_UNLOAD, run: unload };
  const boardAction = { label: ACTION_BOARD, run: () => ui.openBoard() };

  /**
   * The mechanic's own way on while he is out (CALL MECHANIC when the aircraft is too far off for his line); UNLOAD
   * where the job can be unloaded (its berth, or an outpost pier's), and there, while the load comes off, the way out
   * of a fuel leak; else what a special job asks for (DROP), then the way out of a fuel leak (REPAIR, CALL MECHANIC);
   * BOARD at any other dock.
   */
  function actionFor(dock) {
    const callOut = mechanic.active() ? mechanic.action() : null;
    if (callOut) return callOut;
    if (journey.atJobEnd(dock)) return cargo.canUnload() ? unloadAction : mechanic.action();
    return skills.action() || mechanic.action() || (dock && !mechanic.active() ? boardAction : null);
  }

  function showAction(ctx, dock) {
    const action = actionFor(dock);
    const label = action ? action.label : null;
    if (label === shown.action) return;
    shown.action = label;
    if (!action) ctx.action(null);
    else ctx.action(action.label, action.run);
  }

  /* ---- objective, target, chip ---- */

  /** The job's next stop (a sight, the survivors, the fire, else the destination) as the navigation target. */
  function pointAtStop(ctx, stop) {
    if (!stop) {
      ctx.target(null);
      return;
    }
    const y = stop.step === 'fire' ? Math.max(0, sim.world.heightAt(stop.x, stop.z)) + FIRE_MARK_UP_M : stop.y;
    ctx.target({ x: stop.x, y, z: stop.z }, stop.label);
  }

  /** What the target is, as a key: the job and its stage, else the dock pointed at, else '' (none). */
  function targetKey(job, loadStop) {
    if (loadStop) return 'load/' + loadStop.x + '/' + loadStop.z;
    if (job) return 'job/' + job.id + '/' + stageOf(job);
    return dockTarget ? (dockTarget.kind || 'dock') + '/' + dockTarget.id : '';
  }

  /**
   * The navigation target, set only when it changes: none while people or freight go between the aircraft and the
   * dock a float lies against (the pilot is where they should be; it comes back when they are done, or should the
   * aircraft drift off); while a freight job's
   * load still waits on its dock (the pilot left before it was all in), that dock; else the job's next stop; with no
   * job, the dock where work is posted that the objective names (a fire put out in the air, a job handed back, a
   * delivery to an outpost pier, a resume away from a dock), cleared at its berth.
   */
  function showTarget(ctx) {
    const job = work.job;
    const busy = passengers.busy() || cargo.busy();
    const loadStop = cargo.target();
    const key = busy ? 'busy' : targetKey(job, loadStop);
    if (key === shown.targetKey) return;
    shown.targetKey = key;
    if (busy) ctx.target(null);
    else if (loadStop) ctx.target({ x: loadStop.x, y: 0, z: loadStop.z }, loadStop.label);
    else if (job) pointAtStop(ctx, nextStop(job));
    else if (dockTarget) ctx.target(dockTarget, dockTarget.label);
    else ctx.target(null);
  }

  /**
   * The words that come before the job's: the mechanic's while he is out; else, while a line from the dock draws the
   * aircraft in, what the people there say (they are pulling: hold still), then the leak, then passengers getting out
   * and the load.
   */
  function noticeWords() {
    if (mechanic.active()) return mechanic.words();
    const pulling = passengers.drawing() || cargo.drawing() || (rescue.drawing() ? rescue.words() : '');
    return pulling || mechanic.words() || passengers.notice() || cargo.words();
  }

  function showObjective(ctx, dock) {
    const plane = ctx.plane;
    const facts = {
      x: plane.pos.x,
      z: plane.pos.z,
      job: work.job,
      dock,
      course: work.course,
      nearestDock: work.job ? null : docks.nearest(plane.pos.x, plane.pos.z),
      atEnd: journey.atJobEnd(dock),
      comfort: skills.comfort(),
      bomber: skills.bomber(),
      people: rescue.words() || passengers.pickupWords(),
      notice: noticeWords(),
    };
    dockTarget = dockTargetFor(facts);
    const next = objectiveFor(facts);
    const key = next.title + '\n' + next.text;
    if (key !== shown.objective || next.progress !== shown.progress) {
      shown.objective = key;
      shown.progress = next.progress;
      ctx.objective(next.title, next.text, next.progress);
    }
    const stop = cargo.target() || (work.job && nextStop(work.job));
    const toGo = stop ? Math.hypot(stop.x - plane.pos.x, stop.z - plane.pos.z) : null;
    ui.setChip(chipText(work.money, toGo));
  }

  /** The aircraft has come to another berth (or left one). */
  function followDock(dock) {
    const dockId = dock ? dock.id : null;
    if (dockId === shown.dockId) return;
    shown.dockId = dockId;
    refreshSoon();
    if (!dock) return;
    journey.arrive(dock);
    events.arrive(dock);
  }

  /** A drop landed on the fire of a bomber job: saved, and paid when the fire is out. */
  function dropLanded() {
    if (!journey.finish()) journey.saveHere();
    refreshSoon();
  }

  function update(ctx, dt) {
    docks.update(dt);
    const dock = docks.current();
    followDock(dock);
    if (skills.update(dt)) dropLanded();
    if (rescue.update(ctx.time)) refreshSoon();
    if (passengers.update(ctx.time)) refreshSoon();
    if (cargo.update(ctx.time)) refreshSoon();
    events.update(dt);
    mechanic.update(ctx.time);
    notes.update();
    sim.map.setMark(rescue.mark() || mechanic.mark());
    showAction(ctx, dock);
    showHud(ctx, dock, dt);
    showTarget(ctx);
  }

  /** The objective and chip every HUD_EVERY_S, and at once when a job or a course begins or ends (with the target after them). */
  function showHud(ctx, dock, dt) {
    const jobId = work.job ? work.job.id : null;
    const courseId = work.course ? work.course.id : null;
    if (jobId !== shown.jobId || courseId !== shown.courseId) refreshSoon();
    shown.jobId = jobId;
    shown.courseId = courseId;
    shown.sinceHudS += dt;
    if (shown.sinceHudS < HUD_EVERY_S) return;
    shown.sinceHudS = 0;
    showObjective(ctx, dock);
  }

  function end() {
    live = null;
    skills.hide();
    rescue.hide();
    passengers.hide();
    cargo.hide();
    events.hide();
    mechanic.hide();
    notes.hide();
    journey.end();
    ui.setChip(null);
    ui.hideSlip();
  }

  /**
   * A tow from the Work tab: the aircraft at the last dock's berth, the job still aboard. Never refused for want of
   * money: it charges what there is, down to $0. -> { paidUsd }, or false when no work task runs.
   */
  function tow() {
    if (!live) return false;
    const paidUsd = journey.tow();
    if (paidUsd === false) return false;
    mechanic.hide();
    settle(live);
    shown.dockId = null;
    journey.saveHere();
    return { paidUsd };
  }

  const def = {
    id: WORK_TASK_ID,
    title: 'Work',
    tag: 'Open',
    hidden: true,
    brief: 'Pick a job at a dock, fly it, get paid. Your journey is saved; it goes on where you left it.',
    start,
    update,
    end,
  };
  return { def, tow };
}
