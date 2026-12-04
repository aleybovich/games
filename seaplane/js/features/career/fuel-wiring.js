// Fuel in the work mode wired to the sim (PLAN 1.2, Costs; Failure and risk): the pump at each dock and
// buying from it, fuel by boat when the tank ran dry on the water, and the range ring on the nav map.
// Fuel follows the Fuel & weight setting: at Off it is free and nothing is bought. Wiring only: prices are
// economy-model.js, ranges fuel-plan-model.js, the ledger costs-model.js, the ring range-view.js.
import {
  EMERGENCY_MAX_SPEED_MPS,
  EMPTY_FUEL_KG,
  JOB_LOG_TYPE,
  OVERDRAFT_LIMIT_USD,
} from './config.js';
import { recordPurchase } from './costs-model.js';
import { emergencyQuote, fuelCostUsd, pumpAt } from './economy-model.js';
import { money } from './format-model.js';
import { rangeKm } from './fuel-plan-model.js';
import { createRangeLayer } from './range-view.js';

const FUEL_REAL = 'real';
const BOAT_BANNER_S = 6;
/** Less than this is not worth a purchase. */
const MIN_PURCHASE_KG = 0.5;

/** journey, docks, economy: journey-wiring.js, dock-wiring.js, economy-wiring.js. */
export function createFuel(sim, journey, docks, economy) {
  const work = journey.work;
  const plane = sim.plane;
  let boatWasOffered = false;

  const aircraft = () => sim.service('aircraft');
  const fuelReal = () => {
    const service = aircraft();
    return !!service && service.level() === FUEL_REAL;
  };

  /** The pump at `dock` (default: the one the aircraft sits at): { sells, usdPerKg }, or null away from a dock. */
  function pump(dock) {
    const at = dock || (journey.working() ? docks.current() : null);
    return at ? pumpAt(at, docks.home, economy.level()) : null;
  }

  /** Puts `kg` in the tank (refuel), counts the purchase and the tank's new average price. */
  function fill(kg, usd) {
    const tank = { kg: sim.aircraft.fuelKg, usdPerKg: work.tankUsdPerKg };
    const added = aircraft().refuel(kg);
    work.tankUsdPerKg = recordPurchase(work.ledger, { kg: added, usd }, tank);
    return added;
  }

  /**
   * Buys `kg` at the pump of the dock the aircraft sits at (no more than the tank takes; paid down to the
   * overdraft limit). -> { kg, usd } or null (not working, not at a pump, Fuel & weight Off, no money).
   */
  function buy(kg) {
    const here = pump();
    if (!here || !here.sells || !fuelReal() || !(kg > 0)) return null;
    const service = aircraft();
    const roomKg = service.fuel().capacityKg - sim.aircraft.fuelKg;
    const wantedKg = Math.min(kg, roomKg);
    if (!(wantedKg >= MIN_PURCHASE_KG)) return null;
    const usd = fuelCostUsd(wantedKg, here.usdPerKg);
    if (!journey.charge(usd, 'fuel', -OVERDRAFT_LIMIT_USD)) return null;
    return { kg: fill(wantedKg, usd), usd };
  }

  /* ---- fuel by boat ---- */

  /** Out of fuel, stopped on the water, working, and not at a dock with a pump of its own. */
  function boatOffered() {
    if (!journey.working() || !fuelReal() || plane.crashed || !plane.onWater) return false;
    if (plane.groundSpeed > EMERGENCY_MAX_SPEED_MPS || sim.aircraft.fuelKg >= EMPTY_FUEL_KG) return false;
    const here = pump();
    return !(here && here.sells);
  }

  function boatQuote() {
    return emergencyQuote(economy.level());
  }

  /** A boat brings fuel at the emergency price, charged even into the red. -> { kg, usd } or null. */
  function callBoat() {
    if (!boatOffered()) return null;
    const quote = boatQuote();
    journey.charge(quote.usd, 'boat');
    const kg = fill(quote.kg, quote.usd);
    work.ledger.boatCalls += 1;
    journey.saveHere();
    const flightlog = sim.service('flightlog');
    if (flightlog) flightlog.record({ type: JOB_LOG_TYPE, title: 'Fuel by boat', detail: Math.round(kg) + ' kg · ' + money(quote.usd), data: { kg, usd: quote.usd } });
    sim.ui.toast('A boat brought ' + Math.round(kg) + ' kg: ' + money(-quote.usd));
    return { kg, usd: quote.usd };
  }

  /** The banner once per dry spell, when the offer comes up. */
  function onFrame() {
    const offered = boatOffered();
    if (offered && !boatWasOffered) {
      sim.ui.banner('Out of fuel', { text: 'A boat brings ' + boatQuote().kg + ' kg for ' + money(boatQuote().usd) + ': press FUEL BY BOAT.', kind: 'warn', seconds: BOAT_BANNER_S });
    }
    boatWasOffered = offered;
  }

  /* ---- the range ring ---- */

  /** The range to the reserve now (km), or null for no ring: not working, or Fuel & weight Off. */
  function rangeNow() {
    if (!journey.working() || !fuelReal() || plane.crashed) return null;
    return rangeKm(sim.aircraft.fuelKg, !plane.onWater);
  }

  sim.map.addLayer(createRangeLayer(rangeNow));
  sim.on('frame', onFrame);

  return { pump, buy, boatOffered, boatQuote, callBoat, rangeNow, fuelReal };
}
