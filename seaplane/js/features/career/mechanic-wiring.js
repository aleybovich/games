// A fuel leak mended (PLAN 1.2): the two ways out, as the action button offers them. At a dock (or stopped at an
// outpost pier) REPAIR: the mechanic walks down the dock onto the float. On open water with the engine stopped
// CALL MECHANIC: he comes out in his motor launch. Either way he opens the cowling, mends the line, fills the tank
// and goes; then the bill is paid. At a dock the aircraft is held there while he works, as for passengers; lying a
// few metres off, with the engine that will not start, he throws a line and pulls it in; too far for his line, CALL
// MECHANIC brings him out in the launch instead. Wiring only: the mechanic himself is the missions feature's (through
// its 'missions' service, never an import).
import { CALL_MECHANIC_USD, MECHANIC_MARK_COLOR, MECHANIC_STOPPED_MPS, REPAIR_LEAK_USD, RESCUE_LEAVE_M } from './config.js';
import { drawStops } from './skill-view.js';
import { money } from './format-model.js';
import { DOCK_LINE, floatWords, sceneFloat } from './float-words-model.js';
import { TRANSFER } from './transfer-note-model.js';

const REPAIR_LABEL = 'REPAIR';
const CALL_LABEL = 'CALL MECHANIC';
const MOVING_WORDS = 'Fuel leak: stop the engine to call the mechanic out, or taxi to a dock.';
const FLOAT_WORDS = {
  forWhom: ' for the mechanic',
  coming: 'The mechanic is coming down to throw you a line',
  pulling: 'The mechanic is pulling you in with a line',
  tooFar: 'Too far from the dock for his line: press ' + CALL_LABEL + ', he comes out in his launch',
};
const STUCK_WORDS = {
  pulling: 'The mechanic is pulling the float back to the dock with a line',
  tooFar: 'The mechanic cannot step off: too far from the dock for a line',
};
const JOB_WORDS = {
  waiting: 'The mechanic is coming to the float: hold still.',
  coming: 'The mechanic is on his way: hold still.',
  boarding: 'The mechanic is coming aboard: hold still.',
  working: 'The mechanic is mending the fuel line: hold still.',
  refuel: 'The mechanic is filling the tank.',
  leaving: 'Mended. The mechanic is on his way back.',
  stuck: 'Lay the float against the dock again: the mechanic cannot step off.',
};

/**
 * journey, docks, skills: journey-wiring.js, dock-wiring.js, skill-wiring.js. -> { update(timeS), action(), words(),
 * mark(), active(), transfer(), complete(), hide() }. transfer(): his visit while the pilot only has to wait, for the
 * Complete note ({ kind }, or null); complete(): the rest of it at once -> true when he is off the float. action(): the button to show now ({ label, run }) or null; words(): what the
 * objective panel says about the leak ('' without one); mark(): the launch while it is far off ({ x, z, label,
 * kind }) or null.
 */
export function createMechanic(sim, journey, docks, skills) {
  const work = journey.work;
  const plane = sim.plane;
  const markAt = { x: 0, z: 0, label: 'Mechanic', kind: 'help', text: '' };
  /** The launch on the map while it is far off (a layer that is always there; empty without a launch). */
  const onMap = [];
  sim.map.addLayer(drawStops(onMap, MECHANIC_MARK_COLOR));
  let scene = null;
  let priceUsd = 0;
  let paid = false;
  let startedAt = null;

  const aircraft = () => sim.service('aircraft');

  function stop() {
    if (scene) scene.dispose();
    scene = null;
    onMap.length = 0;
  }

  /** The deck the mechanic can walk down to the aircraft here, or null on open water (and at a moored boat). */
  function deckHere() {
    const dock = docks.current();
    return dock ? dock.deck : skills.pierDeck(work.job);
  }

  function engineRunning() {
    const service = aircraft();
    return !!service && service.engine().running;
  }

  const stoppedOnWater = () => plane.onWater && plane.groundSpeed < MECHANIC_STOPPED_MPS && !engineRunning();

  function start(deck, usd) {
    const service = sim.service('missions');
    if (scene || !journey.leaking()) return;
    priceUsd = usd;
    paid = false;
    startedAt = { x: plane.pos.x, z: plane.pos.z };
    // without the missions feature nobody can be shown: the leak is mended at once
    if (!service) finish();
    else scene = service.showMechanic(deck ? { dock: deck } : {});
  }

  /** The mechanic is off the float: the line is mended, the tank full, the bill paid. */
  function finish() {
    if (paid) return;
    paid = true;
    const done = journey.mendLeak(priceUsd);
    const fuel = done.fuelKg >= 1 ? ' · ' + Math.round(done.fuelKg) + ' kg of fuel' : '';
    sim.ui.toast('Leak mended' + fuel + ' · ' + money(-done.paidUsd) + '. Press START', 5);
  }

  const repairAction = { label: REPAIR_LABEL + ' ' + money(REPAIR_LEAK_USD), run: () => start(deckHere(), REPAIR_LEAK_USD) };
  const callAction = { label: CALL_LABEL + ' ' + money(CALL_MECHANIC_USD), run: () => start(null, CALL_MECHANIC_USD) };
  /** He waits on the dock, the aircraft out of reach of his line and the engine will not start: he comes by launch. */
  const callOutAction = {
    label: callAction.label,
    run() {
      stop();
      start(null, CALL_MECHANIC_USD);
    },
  };

  /** Waiting on the deck with the aircraft out of reach of his line, and nothing the pilot can do about it? */
  function outOfReach() {
    return Boolean(scene) && scene.job() === 'waiting' && scene.line() === DOCK_LINE.TOO_FAR;
  }

  /**
   * The button for a leak: REPAIR where a deck is in reach, CALL MECHANIC stopped on open water, and CALL MECHANIC
   * while he waits on the dock for an aircraft too far off for his line that cannot be brought in.
   */
  function action() {
    if (plane.crashed || !journey.leaking() || !plane.onWater) return null;
    if (scene) return outOfReach() && stoppedOnWater() ? callOutAction : null;
    if (deckHere()) return repairAction;
    return stoppedOnWater() ? callAction : null;
  }

  /** At a dock, waiting for a float or stuck out on one: the rule of every dock (float-words-model.js). */
  function sceneWords() {
    const job = scene.job();
    if (job === 'waiting') {
      const asked = floatWords(sceneFloat(scene), FLOAT_WORDS);
      return asked ? asked + '.' : JOB_WORDS.waiting;
    }
    if (job === 'stuck' && scene.line() !== DOCK_LINE.NONE) return floatWords(sceneFloat(scene), STUCK_WORDS) + '.';
    return JOB_WORDS[job] || '';
  }

  /** What the objective panel says about the leak, on the water ('' in the air and without a leak). */
  function words() {
    if (scene) return sceneWords();
    if (!journey.leaking()) return '';
    // in the air the amber fuel box and the toast say it: the panel keeps the job
    if (!plane.onWater) return '';
    if (deckHere()) return 'Fuel leak: press REPAIR. The mechanic mends it for ' + money(REPAIR_LEAK_USD) + ' and the fuel.';
    if (stoppedOnWater()) return 'Fuel leak: press CALL MECHANIC. He comes out for ' + money(CALL_MECHANIC_USD) + ' and the fuel.';
    return MOVING_WORDS;
  }

  function mark() {
    const at = scene ? scene.marker() : null;
    onMap.length = 0;
    if (!at) return null;
    markAt.x = at.x;
    markAt.z = at.z;
    onMap.push(markAt);
    return markAt;
  }

  function update(timeS) {
    if (!scene) return;
    scene.update(timeS);
    if (scene.done()) finish();
    const away = Math.hypot(plane.pos.x - startedAt.x, plane.pos.z - startedAt.z);
    if (scene.gone() || plane.crashed || away > RESCUE_LEAVE_M) stop();
  }

  const AT_WORK = Object.freeze({ kind: TRANSFER.MECHANIC });

  /** What Complete may finish now (transfer-note-model.js): his visit once he is at the float, or null. */
  function transfer() {
    return scene && !paid && scene.atWork() ? AT_WORK : null;
  }

  /** Complete: the rest of his visit at once; update() then pays the bill and says so, as when he steps off. */
  function complete() {
    return Boolean(transfer()) && scene.complete();
  }

  // put somewhere else (a reset, a rewind, a tow): he is not left out on a float that is no longer there; the leak
  // stays, and REPAIR or CALL MECHANIC is offered again
  sim.on('reset', stop);
  sim.on('rewind', stop);

  return { update, action, words, mark, active: () => !!scene, transfer, complete, hide: stop };
}
