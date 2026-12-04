'use strict';
/* Aircraft values the flight physics reads and features write (sim.aircraft).
   Defaults reproduce the original fixed aircraft: 1900 kg all-up, engine always
   available at full rated power. Pure data plus two small helpers. */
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

  window.SeaplaneApi = window.SeaplaneApi || {};
  window.SeaplaneApi.createAircraft = createAircraft;
  window.SeaplaneApi.aircraftTotalMassKg = totalMassKg;
  window.SeaplaneApi.aircraftThrustScale = thrustScale;
  window.SeaplaneApi.MIN_TOTAL_MASS_KG = MIN_TOTAL_MASS_KG;
})();
