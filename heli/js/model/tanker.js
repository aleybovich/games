// The fuel truck that comes to a helicopter standing in a field with dry tanks: when it is called, what it gives,
// when the helicopter may lift again, and the words for all that. state.tanker is plain data, null when there is no
// truck: a clock and the plan of the visit (tanker-way.js), from which tanker-act.js says where everybody is. Pure.
import { FLIGHT, HELI, TANKER } from './config.js';
import { nearestBase, baseById, rangeLeftM, cruiseBurn } from './flight.js';
import { planVisit, readyGround } from './tanker-way.js';
import { stagesOf, stageOf, isGone, tankerAct, driverAway, newAct } from './tanker-act.js';

const act = newAct();                 // (filled anew at every use)
const HOSE_IN = new Set(['hose', 'plug', 'flow', 'unplug']);

/** Standing with dry tanks where no open base helps. */
function isDry(state) {
  const heli = state.heli, base = heli.baseId ? baseById(state, heli.baseId) : null;
  return heli.alive && heli.landed && heli.fuelL <= 0 && state.options.fuel !== 'off' && !(base && base.closedUntil <= state.t);
}
/** Nobody drives a fuel truck behind the enemy's front. */
export const outOfReach = (state, map) => map.isOccupied(state.heli.x, state.heli.z);

function call(state, map) {
  const heli = state.heli, plan = planVisit(state, map);
  // hx, hz: where the helicopter stood. doneAt: when the fuel stopped, or -1. brief: it had gone before the truck came.
  // goalL, rateL: what it is given, and how fast (0: not known yet). gotL: so far. asked: the climb has been let go since it began. enough: the pilot said so. ready: may lift. off: it has.
  state.tanker = { t: 0, hx: heli.x, hz: heli.z, plan, stages: stagesOf(plan), doneAt: -1, brief: false, goalL: 0, rateL: 0, gotL: 0, asked: false, enough: false, ready: false, off: false };
  state.events.push({ type: 'tanker', what: 'called' });
  state.events.push({ type: 'radio', from: 'control', text: 'Control: we see you down in a field. A fuel truck is on its way, stay with the helicopter.' });
}
/** True while the helicopter the truck came for is still standing there. */
function isHere(state, tanker) {
  const heli = state.heli;
  return heli.alive && heli.landed && Math.hypot(heli.x - tanker.hx, heli.z - tanker.hz) < 1;
}
/** What the truck gives: a good share of a tank, or what the nearest open base takes if that is more. */
function reckon(state, tanker) {
  const heli = state.heli, base = nearestBase(state, heli.x, heli.z, true);
  const way = base ? Math.hypot(base.x - heli.x, base.z - heli.z) / HELI.CRUISE_SPEED_MS * cruiseBurn(state) : 0;
  tanker.goalL = Math.min(HELI.FUEL_L - heli.fuelL, Math.max(HELI.FUEL_L * TANKER.TANK_SHARE, way * TANKER.REACH_SHARE + TANKER.SPARE_L));
  const longer = tanker.goalL / (HELI.FUEL_L * TANKER.TANK_SHARE);
  tanker.rateL = tanker.goalL / Math.min(TANKER.FLOW_MOST_S, TANKER.FLOW_S * Math.max(1, longer));
  state.events.push({ type: 'tanker', what: 'flow' });
}
function pump(state, tanker, input, dt) {
  const heli = state.heli;
  if (!isHere(state, tanker)) { tanker.doneAt = tanker.t; return; }
  if (!tanker.goalL) reckon(state, tanker);
  const litres = Math.min(tanker.rateL * dt, HELI.FUEL_L - heli.fuelL);
  heli.fuelL += litres;
  tanker.gotL += litres;
  // (a climb held since before the fuel came is impatience, not an answer: it counts once it has been let go)
  if (!(input.lift > FLIGHT.TAKEOFF_LIFT)) tanker.asked = true;
  else if (tanker.asked) tanker.enough = true;
  if (tanker.gotL >= tanker.goalL - 1e-6 || litres <= 0 || (tanker.enough && tanker.gotL >= TANKER.LEAST_L)) tanker.doneAt = tanker.t;
}
/** Keeps the helicopter down while the hose is in it or the driver is under the blades, and says when it may lift. */
function hold(state, map, tanker) {
  const heli = state.heli, held = heli.held;
  heli.held = '';
  if (!isHere(state, tanker)) {
    // (with climb held it is off the moment the rotor lets it, before it could be told that it may)
    if (heli.alive && !heli.landed && tanker.doneAt >= 0 && tanker.gotL > 0) sayReady(state, tanker);
    return;
  }
  if (HOSE_IN.has(stageOf(tanker).name)) { heli.held = 'hose'; return; }
  if (tanker.doneAt < 0 || tanker.t < tanker.doneAt) return;
  if (held === 'hose') { heli.engineOut = false; heli.fuelWarned = false; }        // the hose is out: engines
  if (!tanker.ready && driverAway(tanker, tankerAct(tanker, map, act)) < TANKER.CLEAR_M) heli.held = 'crew';
  if (!heli.held && heli.rotor >= FLIGHT.TAKEOFF_ROTOR) sayReady(state, tanker);
}
function sayReady(state, tanker) {
  if (tanker.ready) return;
  tanker.ready = true;
  state.events.push({ type: 'tanker', what: 'ready' });
}
/** One step. Runs after the helicopter's; reads the lift (climb while the fuel runs means "enough"). */
export function stepTanker(state, map, input, dt) {
  const heli = state.heli;
  let tanker = state.tanker;
  if (heli.engineOut && !tanker && heli.alive) readyGround(state, map, Math.floor(state.t * 60));
  if (tanker) {
    tanker.t += dt;
    if (tanker.t < tanker.stages.before[1][1] && !isHere(state, tanker)) tanker.brief = true;
    if (!tanker.brief && tanker.doneAt < 0 && tanker.t >= tanker.stages.flowAt) pump(state, tanker, input, dt);
    if (!tanker.brief && tanker.t >= tanker.stages.before[1][1] && tanker.t - dt < tanker.stages.before[1][1]) state.events.push({ type: 'tanker', what: 'here' });
    if (tanker.ready && !tanker.off && !heli.landed && heli.agl > 40) { tanker.off = true; state.events.push({ type: 'tanker', what: 'gone' }); }
    hold(state, map, tanker);
    const left = heli.landed && Math.hypot(heli.x - tanker.hx, heli.z - tanker.hz) > TANKER.AGAIN_M && isDry(state);
    if (isGone(tanker) || left) state.tanker = tanker = null;
  } else heli.held = '';
  if (tanker || !isDry(state) || heli.dryT < TANKER.CALL_AFTER_S || outOfReach(state, map)) return;
  if (!state.mission || !state.mission.result) call(state, map);
}

// ---- what the screens ask ---------------------------------------------------------------------------------------

/** True from the call until the refuelled helicopter may lift: nothing for the pilot to do but wait. */
export function awaitsFuel(state) {
  const tanker = state.tanker;
  return Boolean(tanker && !tanker.brief && !tanker.ready && isHere(state, tanker));
}
/** How much of what the truck gives is in, 0..1, while the fuel runs; else -1. */
export function fuelShare(state) {
  const tanker = state.tanker;
  return awaitsFuel(state) && tanker.goalL && tanker.doneAt < 0 ? Math.min(1, tanker.gotL / tanker.goalL) : -1;
}
/** What the pilot waits for: 'coming', 'hose', 'flow', 'start', 'ready' (it may lift), or '' with no truck here. */
export function tankerStage(state) {
  const tanker = state.tanker;
  if (!tanker || tanker.brief || !isHere(state, tanker)) return '';
  if (tanker.ready) return 'ready';
  if (tanker.doneAt >= 0) return 'start';
  if (tanker.t >= tanker.stages.flowAt) return 'flow';
  return tanker.t < tanker.stages.before[1][1] ? 'coming' : 'hose';
}
/** Seconds until the truck stands there. */
export const secondsToTruck = state => Math.max(0, state.tanker.stages.before[1][1] - state.tanker.t);
/** Where the fuel on board leads: "Enough to reach Kulbakino. Lift off". */
export function liftWords(state) {
  const heli = state.heli, base = nearestBase(state, heli.x, heli.z, true);
  if (!base) return 'Refuelled. Lift off';
  const enough = rangeLeftM(state) > Math.hypot(base.x - heli.x, base.z - heli.z) * 1.1;
  return enough ? 'Enough to reach ' + base.name + '. Lift off' : 'Not enough to reach ' + base.name + ' yet. Lift off if you must';
}
