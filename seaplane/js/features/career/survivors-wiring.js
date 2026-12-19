// A rescue run (rescue-model.js) in the world: the survivors where they wait (the missions service's people: in a
// skiff adrift, or on a dock), their coming aboard when the aircraft has stopped for them, and their going ashore at
// the drop-off dock. The same for a paid rescue job and for a call taken in flight. Wiring only: what they do is the
// missions feature's (through its service, never an import).
import { RESCUE_DECK_STOP_M, RESCUE_LEAVE_M } from './config.js';
import { floatWords, lineAtWork, sceneFloat } from './float-words-model.js';
import { stoppedNear } from './skill-model.js';
import { TRANSFER } from './transfer-note-model.js';

/** What a step of the run brought: nothing, the survivors came aboard, or they stand on the drop-off dock. */
export const RUN_EVENT = Object.freeze({ NONE: null, ABOARD: 'aboard', ASHORE: 'ashore' });

/**
 * createSurvivors(sim) -> { show(run), update(timeS) -> RUN_EVENT, words(), busy(), drawing(), transfer(), complete(),
 * hide() }. transfer(): they step between a dock and the float against it (not from a skiff), for the Complete note
 * ({ kind, moved, count }, or null); complete(): the rest of that at once -> true when it is over. show(run): the people of
 * this run (null: none; a finished run's people stay on their dock until the aircraft has left). words(): what
 * the pilot is asked to do about them right now ('' when nothing).
 */
export function createSurvivors(sim) {
  const plane = sim.plane;
  const missions = () => sim.service('missions');
  let run = null;
  let scene = null;
  let coming = false;
  /** The people of a finished run, still on their dock. */
  let left = null;
  let leftAt = null;

  function dispose(old) {
    if (old) old.dispose();
  }

  function hide() {
    dispose(scene);
    dispose(left);
    scene = null;
    left = null;
    run = null;
    coming = false;
  }

  function open(next) {
    const service = missions();
    if (!service) return null;
    const at = next.aboard ? null : next.at;
    const made = service.showSurvivors({ count: next.count, seed: { x: next.at.x, z: next.at.z }, at });
    if (next.aboard) made.land(next.drop.deck);
    return made;
  }

  /** Shows the people of `next` (the same run again changes nothing). */
  function show(next) {
    if (next === run) return;
    dispose(scene);
    scene = null;
    coming = false;
    run = next || null;
    if (run && !run.done) scene = open(run);
  }

  /** Has the aircraft stopped for them: beside the skiff, or at the berth of the dock they stand on? */
  function stoppedForThem() {
    if (run.at.kind === 'deck') return stoppedNear(plane, run.at, RESCUE_DECK_STOP_M);
    const where = scene.where() || run.at;
    return missions().atPickup(plane, where);
  }

  /** They set off for the aircraft (again, should it have drifted out of reach). */
  function board() {
    if (coming && (scene.boarding() || scene.aboard())) return;
    coming = true;
    scene.board();
  }

  function pickUp() {
    if (stoppedForThem()) board();
    if (!coming || !scene.aboard()) return RUN_EVENT.NONE;
    run.aboard = true;
    scene.land(run.drop.deck);
    return RUN_EVENT.ABOARD;
  }

  function putAshore() {
    if (!scene.ashore()) return RUN_EVENT.NONE;
    run.done = true;
    dispose(left);
    left = scene;
    leftAt = { x: run.drop.x, z: run.drop.z };
    scene = null;
    return RUN_EVENT.ASHORE;
  }

  /** The people left on a dock go once the aircraft is well away. */
  function tidy(timeS) {
    if (!left) return;
    left.update(timeS);
    if (Math.hypot(plane.pos.x - leftAt.x, plane.pos.z - leftAt.z) < RESCUE_LEAVE_M) return;
    left.dispose();
    left = null;
  }

  function update(timeS) {
    tidy(timeS);
    if (!run || !scene) {
      // without the missions feature nobody can be shown: the run is done by stopping at its places
      if (run && !run.done && !missions()) return stopOnly();
      return RUN_EVENT.NONE;
    }
    scene.update(timeS);
    return run.aboard ? putAshore() : pickUp();
  }

  function stopOnly() {
    if (!run.aboard && stoppedNear(plane, run.at, RESCUE_DECK_STOP_M)) {
      run.aboard = true;
      return RUN_EVENT.ABOARD;
    }
    if (run.aboard && stoppedNear(plane, run.drop, RESCUE_DECK_STOP_M)) {
      run.done = true;
      return RUN_EVENT.ASHORE;
    }
    return RUN_EVENT.NONE;
  }

  /** The float and the dock, by the rule of every dock (float-words-model.js); '' with a float against it. */
  function gapWords(pulling) {
    return floatWords(sceneFloat(scene), { pulling });
  }

  const STAGE_WORDS = { coming: 'Hold still: they are rowing over', tooFast: 'Slow down: they cannot catch you', line: 'They have a line on your float', climbing: 'They are climbing in' };

  /** What the pilot is asked to do about the people now. */
  function words() {
    if (!run || !scene) return '';
    if (run.aboard) {
      const near = Math.hypot(plane.pos.x - run.drop.x, plane.pos.z - run.drop.z) < RESCUE_DECK_STOP_M * 2;
      return near ? gapWords('They are pulling you in with a line') || 'Hold still: they are getting out' : '';
    }
    if (run.at.kind === 'deck') {
      if (!coming) return '';
      return gapWords('They are pulling you in with a line') || 'Hold still: they are climbing in';
    }
    return coming ? STAGE_WORDS[scene.stage()] || '' : '';
  }

  /** Is a line from the dock they wait on coming or drawing the aircraft in (their words then come first)? */
  function drawing() {
    return !!scene && !!scene.line && lineAtWork(scene.line()) && words() !== '';
  }

  /** Are the people of the run busy with the aircraft now (coming over, climbing in or out)? */
  function busy() {
    return !!run && !!scene && (coming || (run.aboard && words() !== ''));
  }

  /** What Complete may finish now (transfer-note-model.js): their boarding from a dock or their getting out at one. */
  function transfer() {
    const way = run && scene ? scene.transfer() : null;
    if (!way || (way === 'in' && !coming)) return null;
    return { kind: way === 'in' ? TRANSFER.SURVIVORS_IN : TRANSFER.SURVIVORS_OUT, moved: scene.moved(), count: run.count };
  }

  /** Complete: the rest at once; update() then reports them aboard, or ashore, as when the last one gets there. */
  function complete() {
    return Boolean(transfer()) && scene.complete();
  }

  return { show, update, words, busy, drawing, transfer, complete, hide };
}
