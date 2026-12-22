// The passengers of a work job in the world: on the dock the job was taken at they come down from the shore and come
// aboard once a float lies against it (the job's load goes on when the last is in); put down at the destination
// (UNLOAD) they get out where the aircraft lies against the dock and walk off up it. The rules are
// passengers-model.js; the people are the missions feature's (its service's showPassengers, never an import).
import { PASSENGERS_LEAVE_M, PASSENGERS_NEAR_DOCK_M, PASSENGERS_SHOW_M, RESCUE_DECK_STOP_M } from './config.js';
import { aboardText, boardedByMove, carriesPeople, dockWords, waitingAtOrigin } from './passengers-model.js';
import { lineAtWork } from './float-words-model.js';
import { stoppedNear } from './skill-model.js';
import { TRANSFER } from './transfer-note-model.js';

/** A number from a job's id, so that two jobs from one dock bring different people. */
function idNumber(id) {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return hash % 997;
}

/** The seed of the passengers' looks: the dock, and the job. */
function seedOf(job, site) {
  return { x: site.x + idNumber(job.id), z: site.z };
}

/**
 * journey: journey-wiring.js, docks: dock-wiring.js. -> { update(timeS) -> true when the passengers came aboard,
 * pickupWords(), notice(), busy(), drawing(), transfer(), complete(), hide() }. pickupWords(): what the passengers on the dock ask of the pilot now (''
 * when nothing); notice(): the same for passengers put down and still to get out; busy(): they are coming aboard or
 * getting out at the dock the aircraft lies at; transfer(): that, for the Complete note ({ kind, moved, count }, or
 * null); complete(): the rest of it at once -> true when it is over.
 */
export function createPassengers(sim, journey, docks) {
  const plane = sim.plane;
  const work = journey.work;
  const missions = () => sim.service('missions');
  /** The decks of the docks, by id, once looked up: the deck (as the missions service takes it), or null: none. */
  const decks = new Map();
  /** The passengers of the job in the slot on the dock it was taken at: { jobId, scene, coming }. */
  let waiting = null;
  /** Passengers put down at a dock, getting out and walking off: { scene, x, z, count }. */
  let leaving = null;

  /** The deck of a job's dock: the deck, null (none), or undefined while it is looked up. */
  function deckOf(site) {
    const here = docks.current();
    if (here && here.id === site.id) {
      decks.set(site.id, here.deck || null);
      return here.deck || null;
    }
    if (decks.has(site.id)) return decks.get(site.id);
    decks.set(site.id, undefined);
    docks.dockById(site.id).then(dock => decks.set(site.id, dock ? dock.deck || null : null));
    return undefined;
  }

  function hideWaiting() {
    if (waiting) waiting.scene.dispose();
    waiting = null;
  }

  function hideLeaving() {
    if (leaving) leaving.scene.dispose();
    leaving = null;
  }

  /** The passengers on the dock: nobody can be shown (no missions feature, no deck) -> they are in at once. */
  function showWaiting(job) {
    if (waiting && waiting.jobId === job.id) return;
    hideWaiting();
    if (leaving) return; // the people put down here get out and go first
    const deck = deckOf(job.origin);
    if (deck === undefined) return;
    const service = missions();
    if (!deck || !service) {
      journey.passengersIn();
      return;
    }
    waiting = { jobId: job.id, scene: service.showPassengers({ count: job.seats, seed: seedOf(job, job.origin), at: deck }), coming: false };
  }

  function nearOrigin(job, radiusM) {
    return Math.hypot(plane.pos.x - job.origin.x, plane.pos.z - job.origin.z) <= radiusM;
  }

  /** The aircraft has stopped at their dock: they come (again, should it have drifted off). */
  function callAboard(job) {
    const scene = waiting.scene;
    if (!stoppedNear(plane, job.origin, RESCUE_DECK_STOP_M) || scene.boarding() || scene.aboard()) return;
    scene.board();
    waiting.coming = true;
  }

  /** -> true when the last of them came aboard just now. */
  function followWaiting(timeS) {
    const job = work.job;
    if (!waitingAtOrigin(job) || plane.crashed || !nearOrigin(job, PASSENGERS_SHOW_M)) {
      hideWaiting();
      return false;
    }
    showWaiting(job);
    if (!waiting) return !waitingAtOrigin(job);
    waiting.scene.update(timeS);
    callAboard(job);
    if (!waiting.scene.aboard()) return false;
    hideWaiting();
    journey.passengersIn();
    sim.ui.toast(aboardText(job));
    return true;
  }

  /** Those put down go once they have walked off, or once the aircraft has gone. */
  function followLeaving(timeS) {
    if (!leaving) return;
    leaving.scene.update(timeS);
    const awayM = Math.hypot(plane.pos.x - leaving.x, plane.pos.z - leaving.z);
    if (leaving.scene.gone() || awayM > PASSENGERS_LEAVE_M || plane.crashed) hideLeaving();
  }

  function update(timeS) {
    followLeaving(timeS);
    return followWaiting(timeS);
  }

  /** A job delivered (UNLOAD): its passengers get out where the aircraft lies against the destination's dock. */
  function putDown(payload) {
    const job = payload.job;
    const service = missions();
    if (!journey.working() || !service || !carriesPeople(job) || job.aboard === false) return;
    const deck = deckOf(job.dest);
    if (!deck) return;
    hideLeaving();
    const scene = service.showPassengers({ count: job.seats, seed: seedOf(job, job.dest), at: null });
    scene.land(deck);
    leaving = { scene, x: job.dest.x, z: job.dest.z, count: job.seats };
  }

  /**
   * The aircraft was put somewhere (a reload, a tow): those getting out are out; those waiting on the dock are in if
   * the aircraft is away from it, else they come down to it again.
   */
  function relocated() {
    hideLeaving();
    hideWaiting();
    if (!journey.working() || !work.job) return;
    if (boardedByMove(work.job, plane.pos, PASSENGERS_NEAR_DOCK_M)) journey.equip();
  }

  /**
   * The flight and the journey went back in time: the people shown go, and the job of that moment says where its
   * passengers are (aboard, or waiting on their dock, where they come down again and the boarding starts anew).
   */
  function wentBack() {
    hideLeaving();
    hideWaiting();
  }

  /** What the passengers on the dock ask of the pilot now. */
  function pickupWords() {
    const job = work.job;
    if (!waiting || !waiting.coming || !job || !nearOrigin(job, RESCUE_DECK_STOP_M * 2)) return '';
    return dockWords(waiting.scene.landing(), 'in', waiting.scene.alongside(), waiting.scene.line());
  }

  /** What the passengers put down ask of the pilot until they are out. */
  function notice() {
    if (!leaving || leaving.scene.ashore()) return '';
    if (Math.hypot(plane.pos.x - leaving.x, plane.pos.z - leaving.z) > RESCUE_DECK_STOP_M * 2) return '';
    return dockWords(leaving.scene.landing(), 'out', leaving.scene.alongside(), leaving.scene.line());
  }

  /** Is a line from the dock coming or drawing the aircraft in for them (their words then come first)? -> those words, or ''. */
  function drawing() {
    const pickup = waiting && lineAtWork(waiting.scene.line()) ? pickupWords() : '';
    return pickup || (leaving && lineAtWork(leaving.scene.line()) ? notice() : '');
  }

  /**
   * Are people going between the aircraft and the dock a float lies against (coming aboard, or getting out)? The
   * navigation target is hidden meanwhile: the pilot is where they should be. Before the float is laid against the
   * dock, the target still shows the way in.
   */
  function busy() {
    const scene = boardingScene() || leavingScene();
    return Boolean(scene) && scene.alongside();
  }

  /** The people asked aboard at the dock the aircraft is by and not all in yet: their scene, or null. */
  function boardingScene() {
    const job = work.job;
    const coming = waiting && waiting.coming && job && nearOrigin(job, RESCUE_DECK_STOP_M * 2) && !waiting.scene.aboard();
    return coming ? waiting.scene : null;
  }

  /** The people put down at the dock the aircraft is by and not all up on its deck yet: their scene, or null. */
  function leavingScene() {
    if (!leaving || leaving.scene.ashore()) return null;
    const near = Math.hypot(plane.pos.x - leaving.x, plane.pos.z - leaving.z) <= RESCUE_DECK_STOP_M * 2;
    return near ? leaving.scene : null;
  }

  /**
   * What Complete may finish now (transfer-note-model.js): the boarding, or the getting out, under way at the float
   * against the dock: { kind, moved, count }, or null.
   */
  function transfer() {
    if (!busy()) return null;
    const boarding = boardingScene();
    const scene = boarding || leavingScene();
    if (!scene.transfer()) return null;
    return { kind: boarding ? TRANSFER.BOARDING : TRANSFER.GETTING_OUT, moved: scene.moved(), count: boarding ? work.job.seats : leaving.count };
  }

  /**
   * Complete: the rest at once. Boarding, the last is in (update() then loads them and says so, as ever); getting
   * out, they have walked off and are gone (update() then takes them away). -> true when it is over.
   */
  function complete() {
    if (!transfer()) return false;
    return (boardingScene() || leavingScene()).complete();
  }

  function hide() {
    hideWaiting();
    hideLeaving();
  }

  sim.on('job:done', putDown);
  sim.on('job:lost', hideWaiting);
  sim.on('reset', relocated);
  sim.on('rewind', wentBack);

  return { update, pickupWords, notice, busy, drawing, transfer, complete, hide };
}
