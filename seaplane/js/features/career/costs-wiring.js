// The work mode's running costs wired to the sim (PLAN 1.2, Costs): km flown in the air and take-offs
// counted for upkeep, the fuel burned since the last pay slip, both put on the next slip (a slip step of
// the journey), and the counters going back with a rewind. Wiring only: the rules are costs-model.js.
import { addBurn, addFlight, addTakeoff, copyCounters, createLedger, settleCosts } from './costs-model.js';
import { withCosts } from './pay-model.js';

const FUEL_REAL = 'real';
/** A jump longer than this in one frame is the aircraft being put somewhere, not flying. */
const TELEPORT_M = 200;
/** A drop larger than this in one frame is fuel set by hand (setFuel), not burned (full power: 0.03 kg/s). */
const BURN_JUMP_KG = 0.5;

/** journey: journey-wiring.js, economy: economy-wiring.js. -> { ledger() a copy of the counters }. */
export function createCosts(sim, journey, economy) {
  const work = journey.work;
  const plane = sim.plane;
  const last = { x: 0, z: 0, fuelKg: NaN };

  const aircraft = () => sim.service('aircraft');
  const fuelReal = () => {
    const service = aircraft();
    return !!service && service.level() === FUEL_REAL;
  };
  const counting = () => journey.working() && sim.mode() === 'fly' && !plane.crashed;

  /** Forget where the aircraft and the fuel were: it was put somewhere, rewound or refuelled. */
  function resync() {
    last.x = plane.pos.x;
    last.z = plane.pos.z;
    last.fuelKg = sim.aircraft.fuelKg;
  }

  function countDistance() {
    const metres = Math.hypot(plane.pos.x - last.x, plane.pos.z - last.z);
    if (!plane.onWater && metres < TELEPORT_M) addFlight(work.ledger, metres);
    last.x = plane.pos.x;
    last.z = plane.pos.z;
  }

  function countFuel() {
    if (!fuelReal()) return;
    const kg = sim.aircraft.fuelKg; // the value itself (ARCHITECTURE 4.5): nothing allocated per frame
    const burned = last.fuelKg - kg;
    if (burned > 0 && burned < BURN_JUMP_KG) addBurn(work.ledger, burned);
    last.fuelKg = kg;
  }

  function onFrame(dt) {
    if (!counting() || !(dt > 0)) return;
    countDistance();
    countFuel();
  }

  function onTakeoff() {
    if (counting()) addTakeoff(work.ledger);
  }

  /** A slip step: the upkeep since the last slip charged, the fuel burned shown at what the tank cost. */
  function settle(slip) {
    const costs = settleCosts(work.ledger, economy.level(), fuelReal() ? work.tankUsdPerKg : 0);
    return withCosts(slip, costs);
  }

  /** The counters go back with a rewind (only a work flight's own snapshots). */
  const rewindState = {
    create: () => ({ working: false, ledger: createLedger() }),
    capture(slot) {
      slot.working = journey.working();
      copyCounters(work.ledger, slot.ledger);
    },
    restore(slot) {
      if (slot.working && journey.working()) copyCounters(slot.ledger, work.ledger);
    },
  };

  journey.addSlipStep(settle);
  sim.on('frame', onFrame);
  sim.on('takeoff', onTakeoff);
  sim.on('reset', resync);
  sim.on('rewind', resync);
  sim.on('aircraft:refuelled', resync);
  sim.on('task:start', resync);
  sim.addRewindState(rewindState);
  resync();

  return { ledger: () => Object.assign({}, work.ledger) };
}
