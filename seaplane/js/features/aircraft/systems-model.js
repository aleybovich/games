// The aircraft's systems as one object: load, fuel and engine working on the values the flight
// physics reads. Pure: no DOM, no THREE, no sim. `aircraft` is the plain values object
// { emptyMassKg, payloadKg, fuelKg, fuelCapacityKg, engine: { running, powerScale }, totalMassKg() }
// (sim.aircraft in the game, a stand-in in the unit tests). It stays the single source of truth:
// whatever writes it directly is picked up on the next reconcile().
//
// The level is the "Fuel & weight" setting: at 'off' nothing burns and the fuel stays at its
// default (refuel and setFuel change nothing); at 'real' fuel burns, runs out and stops the engine.
// Cargo put aboard with load() is aboard and weighs at both levels: carrying it is the job.
import { ENGINE_REASON_FUEL, LEVEL_OFF, LEVEL_REAL, MAX_CARGO_KG, MAX_TAKEOFF_MASS_KG } from './config.js';
import { createEngineState, engineReport, failEngine, fuelActionForEngine, restoreEngine } from './engine-model.js';
import {
  burnFuel,
  clampFuelKg,
  cruiseFlowKgPerH,
  enduranceMin,
  fuelFlowKgPerH,
  fuelLevel,
  powerFromRpm,
  refuelAmountKg,
} from './fuel-model.js';
import {
  addCargo,
  cargoKg,
  createManifest,
  describeCargo,
  isOverweight,
  leavableKg,
  reconcileLoad,
  removeCargo,
} from './load-model.js';

export function createSystems(aircraft) {
  // what the aircraft is given at every task start: the values it has before anything changed them
  const defaults = { payloadKg: aircraft.payloadKg, fuelKg: aircraft.fuelKg };
  const manifest = createManifest();
  const engineState = createEngineState();
  let crewKg = defaults.payloadKg;
  let level = LEVEL_OFF;
  let lastFlowKgPerH = fuelFlowKgPerH(0);
  let lowFuelTold = false;

  /* ---- load ---- */

  /** Picks up payload values written directly to the aircraft. Cheap; call before using the manifest. */
  function reconcile() {
    crewKg = reconcileLoad(manifest, crewKg, aircraft.payloadKg);
  }

  function writePayload() {
    aircraft.payloadKg = crewKg + cargoKg(manifest);
  }

  /** Puts cargo aboard: { kg, label, fixed }. Returns { loadedKg, refusedKg, cargoKg, overweight }. */
  function load(spec) {
    reconcile();
    const result = addCargo(manifest, spec);
    writePayload();
    return {
      loadedKg: result.loadedKg,
      refusedKg: result.refusedKg,
      cargoKg: cargoKg(manifest),
      overweight: isOverweight(aircraft.totalMassKg()),
    };
  }

  /** Takes cargo off: everything, or what the filter { kg, label, leavableOnly } allows. Returns { kg, label, items }. */
  function unload(filter) {
    reconcile();
    const removed = removeCargo(manifest, filter);
    writePayload();
    return removed;
  }

  /**
   * Sets the crew weight (pilot and anyone else who is not cargo), e.g. 80 kg for a pilot flying
   * alone; the cargo stays aboard. Until the next task start. Returns the crew weight now.
   */
  function setCrew(kg) {
    reconcile();
    crewKg = kg > 0 ? kg : 0; // also catches NaN
    writePayload();
    return crewKg;
  }

  function payload() {
    reconcile();
    const cargo = describeCargo(manifest);
    const massKg = aircraft.totalMassKg();
    return {
      kg: cargo.kg,
      label: cargo.label,
      items: cargo.items,
      crewKg,
      totalKg: aircraft.payloadKg,
      leavableKg: leavableKg(manifest),
      maxCargoKg: MAX_CARGO_KG,
      massKg,
      maxTakeoffMassKg: MAX_TAKEOFF_MASS_KG,
      overweight: isOverweight(massKg),
    };
  }

  function leavableCargoKg() {
    return leavableKg(manifest);
  }

  /** Everything in the hold, kg. Allocates nothing. */
  function cargoAboardKg() {
    return cargoKg(manifest);
  }

  /* ---- level ---- */

  function burning() {
    return level === LEVEL_REAL;
  }

  /** 'off' | 'real'. Going to 'off' puts the default fuel back aboard (and restarts a starved engine). */
  function setLevel(next) {
    level = next === LEVEL_REAL ? LEVEL_REAL : LEVEL_OFF;
    if (level === LEVEL_OFF) {
      aircraft.fuelKg = defaults.fuelKg;
      lowFuelTold = false;
    }
    settleEngine();
    return level;
  }

  function getLevel() {
    return level;
  }

  /* ---- fuel ---- */

  /**
   * The flow an endurance is quoted at: the present flow, but at least the cruise flow
   * (an engine idling on the water says nothing about how long the fuel lasts in flight).
   */
  function enduranceFlowKgPerH() {
    const cruise = cruiseFlowKgPerH();
    if (!aircraft.engine.running) return cruise;
    return lastFlowKgPerH > cruise ? lastFlowKgPerH : cruise;
  }

  /** Minutes the fuel lasts: Infinity while nothing burns (level 'off'). */
  function currentEnduranceMin() {
    if (!burning()) return Infinity;
    return enduranceMin(aircraft.fuelKg, enduranceFlowKgPerH());
  }

  function fuel() {
    const kg = aircraft.fuelKg;
    return {
      kg,
      capacityKg: aircraft.fuelCapacityKg,
      enduranceMin: currentEnduranceMin(),
      cruiseEnduranceMin: burning() ? enduranceMin(kg, cruiseFlowKgPerH()) : Infinity,
      flowKgPerH: aircraft.engine.running ? lastFlowKgPerH : 0,
      state: fuelLevel(kg),
      burning: burning(),
    };
  }

  /** Adds up to `kg` (nothing given: fills the tank). Returns the kg actually added (0 at level 'off'). */
  function refuel(kg) {
    if (!burning()) return 0;
    const added = refuelAmountKg(aircraft.fuelKg, aircraft.fuelCapacityKg, kg);
    aircraft.fuelKg += added;
    settleEngine();
    return added;
  }

  /** Sets the fuel aboard, limited to what the tank holds (ignored at level 'off'). Returns the quantity aboard. */
  function setFuel(kg) {
    if (!burning()) return aircraft.fuelKg;
    aircraft.fuelKg = clampFuelKg(kg, aircraft.fuelCapacityKg);
    settleEngine();
    return aircraft.fuelKg;
  }

  /**
   * Burns fuel for `seconds` with the engine turning at `rpmFraction` (sim.plane.rpm), then
   * stops an engine that ran dry. Allocates nothing.
   */
  function burn(rpmFraction, seconds) {
    if (aircraft.engine.running) {
      const power = powerFromRpm(rpmFraction);
      lastFlowKgPerH = fuelFlowKgPerH(power);
      if (burning()) aircraft.fuelKg = burnFuel(aircraft.fuelKg, power, seconds);
    }
    settleEngine();
  }

  /* ---- engine ---- */

  /** Stops an engine without fuel and restarts one that starved and has fuel again. */
  function settleEngine() {
    const action = fuelActionForEngine(aircraft.engine, engineState, aircraft.fuelKg, burning());
    if (action === 'stop') failEngine(aircraft.engine, engineState, ENGINE_REASON_FUEL);
    if (action === 'restart') restoreEngine(aircraft.engine, engineState, aircraft.fuelKg);
  }

  function fail(reason) {
    return failEngine(aircraft.engine, engineState, reason);
  }

  function restore() {
    return restoreEngine(aircraft.engine, engineState, burning() ? aircraft.fuelKg : Infinity);
  }

  function engine() {
    return engineReport(aircraft.engine, engineState);
  }

  /** Why the engine is not running (null while it runs). Allocates nothing. */
  function engineReason() {
    return aircraft.engine.running ? null : engineState.reason;
  }

  /* ---- notices ---- */

  /** true once each time the fuel drops into the low band; refuelling re-arms it. */
  function takeLowFuelNotice() {
    const low = burning() && fuelLevel(aircraft.fuelKg) !== 'ok';
    if (!low) lowFuelTold = false;
    if (!low || lowFuelTold) return false;
    lowFuelTold = true;
    return true;
  }

  /* ---- rewind (sim.addRewindState) ---- */

  /** What a rewind brings back: the fuel and whether the low-fuel warning was given. */
  function createRewindSlot() {
    return { fuelKg: 0, lowFuelTold: false };
  }

  function captureRewind(slot) {
    slot.fuelKg = aircraft.fuelKg;
    slot.lowFuelTold = lowFuelTold;
  }

  /**
   * Back to the fuel of the snapshot (at level 'off' the fuel stays the default). An engine that
   * starved comes back to life with that fuel; one a mission failed stays failed: that failure is
   * the mission's progress, like the cargo aboard, which a rewind leaves as it is.
   */
  function restoreRewind(slot) {
    if (burning()) {
      aircraft.fuelKg = clampFuelKg(slot.fuelKg, aircraft.fuelCapacityKg);
      lowFuelTold = slot.lowFuelTold;
    }
    settleEngine();
  }

  /* ---- task start ---- */

  /** Default crew, empty hold, default fuel, engine running: the aircraft every task starts with. */
  function restoreDefaults() {
    manifest.items.length = 0;
    crewKg = defaults.payloadKg;
    aircraft.payloadKg = defaults.payloadKg;
    aircraft.fuelKg = defaults.fuelKg;
    aircraft.engine.running = true;
    engineState.reason = null;
    lastFlowKgPerH = fuelFlowKgPerH(0);
    lowFuelTold = false;
  }

  return {
    defaults,
    reconcile,
    load,
    unload,
    setCrew,
    payload,
    leavableCargoKg,
    cargoKg: cargoAboardKg,
    fuel,
    refuel,
    setFuel,
    burn,
    currentEnduranceMin,
    setLevel,
    level: getLevel,
    fail,
    restore,
    engine,
    engineReason,
    takeLowFuelNotice,
    restoreDefaults,
    createRewindSlot,
    captureRewind,
    restoreRewind,
  };
}
