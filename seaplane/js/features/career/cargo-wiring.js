// A freight job's load in the world (cargo-model.js): stacked on the job's dock when it is taken, carried aboard by
// four dock hands in a chain while a float lies against the dock; at the destination UNLOAD has them carry it out and
// stack it, and the job is paid when the last piece is on the dock. The pieces are the missions feature's (its
// service's showCargo, never an import). Nothing of it is saved: a reset or rewind finishes a load under way (it is
// aboard, when the job is the one of the moment gone back to) and calls off an unloading (it is still aboard). Without the missions feature, or at a place with no deck
// (a moored boat), it is the old way: loaded at once, paid on UNLOAD. Wiring only.
import { RESCUE_DECK_STOP_M, RESCUE_LEAVE_M } from './config.js';
import { CARGO_MODE, cargoLoad, cargoWords, isFreight } from './cargo-model.js';
import { lineAtWork } from './float-words-model.js';
import { TRANSFER } from './transfer-note-model.js';

/** How often the destination's dock is looked for (s), and how near it the dock hands come out (m). */
const LOOK_EVERY_S = 0.5;
const SHOW_NEAR_M = RESCUE_LEAVE_M;
/** The aircraft is "by the dock" for the words within this distance of it (m). */
const NEAR_DOCK_M = RESCUE_DECK_STOP_M * 2;

/**
 * journey: journey-wiring.js; docks: dock-wiring.js. -> { update(timeS) -> true when the
 * load moved on (all aboard, all out and paid), loading(), unloading(), canUnload(), unload() -> true when the
 * dock hands took it on, target() -> { x, z, label } (the job's dock while its load waits there) or null, words(),
 * busy() (the load goes on or comes off at the dock the aircraft lies at), transfer() (that, for the Complete note:
 * { kind, moved, count }, or null), complete() (the rest of it at once -> true when the last piece is there), hide() }.
 */
export function createCargo(sim, journey, docks) {
  const work = journey.work;
  const plane = sim.plane;
  /** The load being shown: { view, mode, jobId, count, at: { x, z, name } }, or null. */
  let scene = null;
  /** A load that has gone on or come off, with its dock hands, still on its dock until the aircraft has left. */
  let left = null;
  let sinceLookS = LOOK_EVERY_S;
  let lastTimeS = null;

  const missions = () => sim.service('missions');

  function open(job, mode, deck, at) {
    const service = missions();
    if (!service || !service.showCargo || !deck) return null;
    const load = cargoLoad(job);
    const view = service.showCargo({ dock: deck, count: load.count, kinds: load.kinds, mode });
    return { view, mode, jobId: job.id, count: load.count, at };
  }

  function drop(old) {
    if (old) old.view.dispose();
  }

  /** The scene is over: its dock keeps it until the aircraft has gone. */
  function leave() {
    drop(left);
    left = scene;
    scene = null;
  }

  function cancel() {
    drop(scene);
    scene = null;
  }

  function hide() {
    cancel();
    drop(left);
    left = null;
  }

  /* ---- a job taken: its load on the dock ---- */

  function onAccepted(event) {
    const job = work.job;
    const dock = docks.current();
    if (!job || job.id !== event.job.id || !isFreight(job) || !dock || !dock.deck) return;
    hide();
    scene = open(job, CARGO_MODE.LOAD, dock.deck, { x: dock.x, z: dock.z, name: dock.name });
    if (scene) scene.view.start();
  }

  /* ---- the destination: the dock hands wait there ---- */

  /** The deck of the job's destination when the aircraft is near it, or null. */
  function destDeck(job) {
    if (job.skill && job.skill.kind === 'supplyrun') {
      const pier = job.skill.pier;
      return pier ? { shape: 'pier', x: pier.x, z: pier.z, facing: pier.facing } : null;
    }
    const dock = docks.current() || docks.nearest(plane.pos.x, plane.pos.z);
    return dock && dock.id === job.dest.id ? dock.deck : null;
  }

  /** The dock hands at the destination, when the aircraft is near it and it has a deck. */
  function openDest() {
    const job = work.job;
    if (scene || !isFreight(job)) return;
    if (Math.hypot(plane.pos.x - job.dest.x, plane.pos.z - job.dest.z) > SHOW_NEAR_M) return;
    const deck = destDeck(job);
    if (deck) scene = open(job, CARGO_MODE.UNLOAD, deck, { x: job.dest.x, z: job.dest.z, name: job.dest.name });
  }

  function lookForDest(dt) {
    sinceLookS += dt;
    if (sinceLookS < LOOK_EVERY_S) return;
    sinceLookS = 0;
    openDest();
  }

  /** The unloading that was never begun goes when the aircraft goes. */
  function forgetFarDest() {
    if (!scene || scene.mode !== CARGO_MODE.UNLOAD || scene.started) return;
    if (Math.hypot(plane.pos.x - scene.at.x, plane.pos.z - scene.at.z) > SHOW_NEAR_M * 1.25) cancel();
  }

  /* ---- each frame ---- */

  /** The load is in: the job flies on. -> true. */
  function loaded() {
    leave();
    journey.saveHere();
    return true;
  }

  /** The load is out: paid (the slip comes on job:done). -> true once paid. */
  function unloaded() {
    const current = scene;
    scene = null;
    if (journey.deliver()) {
      drop(left);
      left = current;
      return true;
    }
    scene = current; // not at the berth after all: again next frame
    return false;
  }

  function tidy(timeS) {
    if (!left) return;
    left.view.update(timeS);
    if (Math.hypot(plane.pos.x - left.at.x, plane.pos.z - left.at.z) < RESCUE_LEAVE_M) return;
    drop(left);
    left = null;
  }

  function update(timeS) {
    const dt = lastTimeS === null ? 0 : Math.max(0, timeS - lastTimeS);
    lastTimeS = timeS;
    tidy(timeS);
    if (!work.job || plane.crashed) {
      if (scene && !work.job) cancel();
      return false;
    }
    if (scene && scene.jobId !== work.job.id) cancel();
    lookForDest(dt);
    forgetFarDest();
    if (!scene) return false;
    scene.view.update(timeS);
    if (!scene.view.done()) return false;
    return scene.mode === CARGO_MODE.LOAD ? loaded() : unloaded();
  }

  /* ---- what the task asks ---- */

  const loading = () => !!scene && scene.mode === CARGO_MODE.LOAD && !scene.view.done();
  const unloading = () => !!scene && scene.mode === CARGO_MODE.UNLOAD && !!scene.started;

  /** UNLOAD may be offered (at the job's end): not while the load is still going on, nor while it comes off. */
  function canUnload() {
    return !loading() && !unloading();
  }

  /** UNLOAD pressed at the job's end: the dock hands begin. -> false when there are none (pay at once). */
  function unload() {
    openDest();
    if (!scene || scene.mode !== CARGO_MODE.UNLOAD) return false;
    scene.started = true;
    scene.view.start();
    return true;
  }

  const nearDock = at => Math.hypot(plane.pos.x - at.x, plane.pos.z - at.z) < NEAR_DOCK_M;

  /** While the load waits on the job's dock and the aircraft has gone from it, that dock is where to go. */
  function target() {
    return loading() && !nearDock(scene.at) ? { x: scene.at.x, z: scene.at.z, label: scene.at.name } : null;
  }

  /**
   * Is the load going on or coming off at the dock a float lies against? (The navigation target is hidden meanwhile;
   * before the float is laid against it, the target still shows the way in.)
   */
  function busy() {
    return (loading() || unloading()) && nearDock(scene.at) && scene.view.alongside();
  }

  /** What Complete may finish now (transfer-note-model.js): the loading or the unloading under way, or null. */
  function transfer() {
    if (!busy() || !scene.view.atWork()) return null;
    return { kind: scene.mode === CARGO_MODE.LOAD ? TRANSFER.LOADING : TRANSFER.UNLOADING, moved: scene.view.moved(), count: scene.count };
  }

  /**
   * Complete: every piece through the chain at once and the float hand back on the dock. update() then does what it
   * does when the last piece is there: a load flies on, an unloading is paid. -> true when the last piece is there.
   */
  function complete() {
    return Boolean(transfer()) && scene.view.complete();
  }

  function words() {
    if (!scene || (scene.mode === CARGO_MODE.UNLOAD && !scene.started)) return '';
    const view = scene.view;
    return cargoWords({
      mode: scene.mode,
      started: true,
      done: view.done(),
      moved: view.moved(),
      count: scene.count,
      landing: view.landing(),
      alongside: view.alongside(),
      stuck: view.stuck(),
      line: view.line(),
      near: nearDock(scene.at),
      dockName: scene.at.name,
    });
  }

  /** Is a line from the dock coming or drawing the aircraft in for the dock hands (their words then come first)? -> those words, or ''. */
  function drawing() {
    return scene && lineAtWork(scene.view.line()) ? words() : '';
  }

  /** A reset or rewind: a load under way is aboard, an unloading is called off (the load is still aboard). */
  function settleNow() {
    if (scene && scene.mode === CARGO_MODE.LOAD) journey.saveHere();
    cancel();
    drop(left);
    left = null;
    lastTimeS = null;
  }

  sim.on('job:accepted', onAccepted);
  sim.on('job:lost', hide);
  sim.on('job:done', () => {
    if (scene) cancel();
  });
  sim.on('reset', settleNow);
  sim.on('rewind', settleNow);

  return { update, loading, unloading, canUnload, unload, target, words, busy, drawing, transfer, complete, hide };
}
