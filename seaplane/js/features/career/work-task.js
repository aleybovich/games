// The `career` task (menu tab "Work"): one long-running flight from dock to dock, no end screen.
// Starting it begins the journey or puts the aircraft back where it was left; every frame it notices
// a dock reached, follows a skill job (skill-wiring.js), keeps the action button (BOARD / UNLOAD), the objective,
// the target and the chip up to date. Wiring only: the journey is journey-wiring.js, the screens work-ui-wiring.js.
import { WORK_TASK_ID } from './config.js';
import { objectiveFor, chipText } from './objective-model.js';
import { resumePlan } from './pose-model.js';
import { nextStop, stageOf } from './skill-model.js';

/** The objective, chip and target are worked out this often (s); the action button every frame. */
const HUD_EVERY_S = 0.25;
const SEED_RANGE = 4294967296;
const ACTION_BOARD = 'BOARD';
const ACTION_UNLOAD = 'UNLOAD';

/**
 * journey, docks, ui, skills: journey-wiring.js, dock-wiring.js, work-ui-wiring.js, skill-wiring.js.
 * Returns { def: the task definition, tow() -> { paidUsd } or false }.
 */
export function createWorkTask(sim, journey, docks, ui, skills) {
  const work = journey.work;
  /** The running task's context, to put the aircraft somewhere after a tow. */
  let live = null;
  /** What the HUD shows now, so it is written only when it changes. */
  const shown = { dockId: null, action: null, objective: '', targetJobId: undefined, targetStage: 0, sinceHudS: 0 };

  /* ---- where the flight begins ---- */

  /** Back where the journey was left (at home on the first start: the task runner put it there). */
  function place(ctx) {
    const where = work.where;
    const plan = where && resumePlan(where, sim.world.heightAt(where.x, where.z));
    if (!plan) return;
    if (plan.kind === 'water') {
      ctx.placeOnWater({ x: plan.x, z: plan.z }, plan.headingRad);
      return;
    }
    ctx.placeAirborne({ x: plan.x, y: plan.y, z: plan.z }, plan.headingRad, plan.airspeedMps);
    ctx.setThrottle(plan.throttle);
  }

  /** The aircraft where the journey stands, equipped and fuelled as saved. */
  function settle(ctx) {
    docks.forget();
    place(ctx);
    journey.equip();
    journey.restoreFuel();
  }

  function start(ctx) {
    live = ctx;
    journey.begin(Math.floor(ctx.rand() * SEED_RANGE));
    settle(ctx);
    docks.destinations(work.lastDock || docks.home); // most often the board asked for first: look its destinations up now
    shown.dockId = null;
    shown.action = null;
    shown.objective = '';
    shown.targetJobId = undefined;
    shown.sinceHudS = HUD_EVERY_S;
    journey.saveHere();
  }

  /* ---- at a dock ---- */

  function unload() {
    // the slip comes up on job:done (work-ui-wiring.js), however the job was delivered
    if (journey.deliver()) shown.sinceHudS = HUD_EVERY_S; // the objective and chip at once, not a quarter second later
  }

  /** UNLOAD where the job can be unloaded (its berth, or a short lake's buoy); BOARD at any other dock. */
  function actionFor(dock) {
    if (journey.atJobEnd(dock)) return ACTION_UNLOAD;
    return dock ? ACTION_BOARD : null;
  }

  const ACTIONS = { [ACTION_UNLOAD]: unload, [ACTION_BOARD]: () => ui.openBoard() };

  function showAction(ctx, dock) {
    const label = actionFor(dock);
    if (label === shown.action) return;
    shown.action = label;
    if (!label) ctx.action(null);
    else ctx.action(label, ACTIONS[label]);
  }

  /** A rescue's person came aboard: the load goes on, the journey is saved, the objective moves on at once. */
  function pickedUp() {
    journey.equip();
    journey.saveHere();
    shown.sinceHudS = HUD_EVERY_S;
  }

  /* ---- objective, target, chip ---- */

  /** The next stop of the job (a skill job's sight or pickup, else the destination) is the navigation target. */
  function showTarget(ctx) {
    const job = work.job;
    const jobId = job ? job.id : null;
    const stage = stageOf(job);
    if (jobId === shown.targetJobId && stage === shown.targetStage) return;
    shown.targetJobId = jobId;
    shown.targetStage = stage;
    const stop = job && nextStop(job);
    ctx.target(stop ? { x: stop.x, y: stop.y, z: stop.z } : null, stop && stop.label);
  }

  function showObjective(ctx, dock) {
    const plane = ctx.plane;
    const facts = {
      x: plane.pos.x,
      z: plane.pos.z,
      job: work.job,
      dock,
      nearestDock: work.job ? null : docks.nearest(plane.pos.x, plane.pos.z),
      atEnd: journey.atJobEnd(dock),
      comfort: skills.comfort(),
    };
    const next = objectiveFor(facts);
    const key = next.title + '\n' + next.text;
    if (key !== shown.objective) {
      shown.objective = key;
      ctx.objective(next.title, next.text);
    }
    const stop = work.job && nextStop(work.job);
    const toGo = stop ? Math.hypot(stop.x - plane.pos.x, stop.z - plane.pos.z) : null;
    ui.setChip(chipText(work.money, toGo));
  }

  function update(ctx, dt) {
    docks.update(dt);
    const dock = docks.current();
    const dockId = dock ? dock.id : null;
    if (dockId !== shown.dockId) {
      shown.dockId = dockId;
      shown.sinceHudS = HUD_EVERY_S;
      if (dock) journey.arrive(dock);
    }
    if (skills.update(dt, ctx.time)) pickedUp();
    showAction(ctx, dock);
    showTarget(ctx);
    shown.sinceHudS += dt;
    if (shown.sinceHudS < HUD_EVERY_S) return;
    shown.sinceHudS = 0;
    showObjective(ctx, dock);
  }

  function end() {
    live = null;
    skills.hide();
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
    settle(live);
    shown.dockId = null;
    journey.saveHere();
    return { paidUsd };
  }

  const def = {
    id: WORK_TASK_ID,
    title: 'Work',
    tag: 'Open',
    brief: 'Pick a job at a dock, fly it, get paid. Your journey is saved; it goes on where you left it.',
    start,
    update,
    end,
  };
  return { def, tow };
}
