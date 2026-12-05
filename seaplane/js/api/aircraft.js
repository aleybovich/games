'use strict';
/* Aircraft values the flight physics reads and features write (sim.aircraft).
   Defaults reproduce the original fixed aircraft: 1900 kg all-up, engine always
   available at full rated power, lift and drag scales of exactly 1 (a multiplication
   by 1 changes no bit, so the default flight is the original one). Pure data plus small helpers. */
(function () {
  // DHC-2-class floatplane. The three masses add up to the original 1900 kg.
  const EMPTY_MASS_KG = 1560;
  const DEFAULT_PAYLOAD_KG = 160; // pilot and one passenger
  const DEFAULT_FUEL_KG = 180;
  const FUEL_CAPACITY_KG = 260;
  // physics stays stable above this; a bad value from a feature must not blow up the sim
  const MIN_TOTAL_MASS_KG = 800;

  function createAircraft() {
    return {
      emptyMassKg: EMPTY_MASS_KG,
      payloadKg: DEFAULT_PAYLOAD_KG, // people and cargo
      fuelKg: DEFAULT_FUEL_KG,
      fuelCapacityKg: FUEL_CAPACITY_KG,
      engine: {
        running: true, // false: no thrust, propeller winds down
        powerScale: 1, // multiplies available thrust; 1 = rated power
      },
      liftScale: 1, // multiplies the wing's lift coefficient; 1 = the original wing (a STOL kit, a bigger wing: above 1)
      dragScale: 1, // multiplies the airframe's parasite drag; 1 = the original airframe (fairings: below 1)
      /** All-up mass in kg used by the physics this step. */
      totalMassKg: function () {
        return totalMassKg(this);
      },
      /** Thrust multiplier used by the physics this step: 0 when the engine is not running. */
      thrustScale: function () {
        return thrustScale(this);
      },
    };
  }

  function totalMassKg(aircraft) {
    const mass = aircraft.emptyMassKg + aircraft.payloadKg + aircraft.fuelKg;
    return mass > MIN_TOTAL_MASS_KG ? mass : MIN_TOTAL_MASS_KG; // also catches NaN
  }

  function thrustScale(aircraft) {
    const scale = aircraft.engine.powerScale;
    return aircraft.engine.running && scale > 0 ? scale : 0; // also catches NaN
  }

  /** A scale a feature wrote, or 1 for anything that is not a positive number (the physics must not blow up). */
  function scaleOr1(value) {
    return value > 0 && value < Infinity ? value : 1; // also catches NaN
  }

  window.SeaplaneApi = window.SeaplaneApi || {};
  window.SeaplaneApi.createAircraft = createAircraft;
  window.SeaplaneApi.aircraftTotalMassKg = totalMassKg;
  window.SeaplaneApi.aircraftThrustScale = thrustScale;
  window.SeaplaneApi.aircraftLiftScale = function (aircraft) { return scaleOr1(aircraft.liftScale); };
  window.SeaplaneApi.aircraftDragScale = function (aircraft) { return scaleOr1(aircraft.dragScale); };
  window.SeaplaneApi.MIN_TOTAL_MASS_KG = MIN_TOTAL_MASS_KG;
})();
