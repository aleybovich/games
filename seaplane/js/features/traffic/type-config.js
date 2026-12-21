// The aircraft types the traffic flies (docs/ARCHITECTURE.md 4.26, "Per type"): what a type's body is (its airframe,
// its mass, its fit: the scales the core's flight model takes) and the numbers its pilot and its ferry planner go by
// where they differ from the Beaver's, which are config.js itself. Pure.
//
// The Sea Eagle's numbers were measured with the core's flight model and this pilot (node
// tests/harness/type-numbers.mjs: take-off run, climb, cruise, turns, descent, approach, landing run, taxi); the
// comments quote what was measured, and the limits the planner counts with lie on the safe side of it.

import * as CFG from './config.js';

const freeze = Object.freeze;

/** The type flown when none is named, or one not known. */
export const DEFAULT_TYPE = 'beaver';

/**
 * A type's body: `airframe` (js/api/airframes.js: what the physics touches the world with), `massKg` as flown (the
 * empty aircraft, a pilot and a small load, the tanks two thirds full: what the player's aircraft of the type weighs
 * when a flight starts) with `massSpreadKg` between one aircraft and the next, and the `fit` the core's body takes
 * ({ powerScale, liftScale, dragScale }: the work game's hangar gives the player's aircraft the same,
 * career/hangar-config.js PLANES; tests/unit/traffic/type-config.test.js holds the two together). `sound`: the engine
 * heard (js/api/engine-sound.js: 'radial' | 'twinTurbine').
 */
export const TYPE_BODIES = freeze({
  beaver: freeze({ airframe: 'beaver', massKg: 1900, massSpreadKg: 250, fit: freeze({ powerScale: 1, liftScale: 1, dragScale: 1 }), sound: 'radial' }),
  seaeagle: freeze({
    airframe: 'seaeagle', massKg: 2340, massSpreadKg: 250, fit: freeze({ powerScale: 1.36, liftScale: 1.1, dragScale: 0.85 }), sound: 'twinTurbine',
  }),
});

/**
 * What differs from config.js for a type, by the config's own sections and names (a name left out is the Beaver's).
 */
export const TYPE_OVERRIDES = freeze({
  beaver: freeze({}),
  /**
   * The Sea Eagle, measured at 2,465 kg, its heaviest here (the Beaver at 2,025 kg, its heaviest, beside it). It
   * stalls at 65 kt clean, 60 kt with flaps 15 and 56 kt with flaps 30 (the Beaver 62, 57, 54): each speed is the
   * Beaver's by the same margin over the stall, the cruise the type's own 108 kt. With 1.36 times the power it
   * leaves the water sooner than the Beaver and climbs steeper, so the take-off's and the climb's limits stay the
   * Beaver's; it turns wider at its cruise, comes down flatter, and floats farther in the flare.
   */
  seaeagle: freeze({
    /**
     * Take-off, flaps 15: off the water after 295 m at 67 kt, 8 m up after 457 m, 60 m up after 778 m (the Beaver
     * 284, 507, 848 m): DEPARTURE's 550 m to the lift-off and 750 m of water hold. Clean climb at 89 kt: 7.0 m/s,
     * 0.154 (the Beaver 5.6 m/s, 0.133). Cruise 108 kt at 0.61 of the power. With flaps 30 from 86 kt a final of
     * 1.5 km joined at the cruise's speed is down to 76 kt over the touchdown point and on the water 271 m past it.
     */
    SPEEDS: freeze({
      ROTATE_KT: 60, CLIMB_KT: 76, CLIMB_CLEAN_KT: 89, CRUISE_KT: 108, INBOUND_KT: 81, APPROACH_KT: 68, FLAPS_30_BELOW_KT: 86,
      PLACE_CRUISE_MS: 55, PLACE_INBOUND_MS: 41,
    }),
    /**
     * The landing: on the water 190 to 270 m past the touchdown point at 54 to 57 kt, sinking 0.2 to 1.1 m/s, down to
     * taxi speed 130 to 160 m on, at most 423 m past the point (the Beaver 99 to 133 m past it, 285 m at most): a
     * traffic arrival's water from the touchdown on 140 m longer than the Beaver's.
     */
    APPROACH: freeze({ RUN_MIN_M: 660 }),
    FERRY: freeze({
      /** level turns at 108 kt (55.6 m/s): 541 m of radius at 30 degrees of bank, 480 m at the pilot's 33; planned 554 m */
      TURN_SPEED_MS: 56,
      /** climbing turns at 89 kt (45.3 m/s) at full power: 6.2 to 6.4 m/s, 0.137 to 0.141, radius 309 to 350 m;
       *  planned 407 m at 0.12 */
      CLIMB_TURN_SPEED_MS: 48,
      /** the way down: the autopilot's 2.5 m/s at 108 kt is 0.045 (the Beaver's 0.051); planned 2.2 m/s at 55 m/s, 0.040 */
      DESCENT_SPEED_MS: 55,
      /** ... and its climb to a higher leg in the cruise the same 0.045: planned 0.04 */
      CLIMB_AHEAD_GRADIENT: 0.04,
      /** the pilot looks at the ground TERRAIN.LOOK_S ahead at its speed, 945 m at the cruise; the plan looks 1,090 m
       *  ahead along the path, for the aircraft is a little outside a planned arc while it rolls into it */
      FLOOR_SPEED_MS: 64,
      /** a landing's water ahead of the touchdown point: the Beaver's and the 140 m the Sea Eagle floats farther */
      LANDING_RUN_M: 1000,
    }),
    /**
     * The look at the ground ahead: as far in metres as the Beaver's 19 s at its cruise (950 m), which at 108 kt are
     * 17 s. The Sea Eagle climbs steeper than the Beaver, so the same room is enough; with the Beaver's 19 s (1,060 m)
     * it saw ground beside six of 100 planned ways (tests/harness/ferry-flights.mjs), climbed for it at full power,
     * came to the final 100 to 200 m high and went around.
     */
    TERRAIN: freeze({ LOOK_S: freeze([0, 3.6, 7.1, 11.6, 17]) }),
    /**
     * descending turns power back at 92 kt (the Beaver's margin over the clean stall): it holds 4.5 m/s down, the
     * radius 373 to 421 m at 30 to 33 degrees of bank. A terrain floor, or a leg, less than 250 m over it is held on
     * the path (AUTOPILOT below), not climbed to at full power as the Beaver does from 60 m: rolling into a planned
     * turn the pilot sees for a few seconds the ground straight ahead, beyond the turn; with its power and its 21 kt
     * from the cruise down to the climb's speed the Sea Eagle went up 230 m for such a glimpse, could not come down
     * again in time and reached the final too high (15 of 498 whole flights over the route table went round and 2
     * landed long and ran out of water; tools/measure-leg-flights.mjs). The plan counts with the same number
     * (ferry-geo-model.js stepHeight), so a way is only planned where the slower climb clears the ground.
     */
    PILOT: freeze({ TURN_DOWN_KT: 92, CLIMB_FOR_FLOOR_M: 250 }),
    /**
     * On the path it climbs and comes down at up to 4 m/s (the Beaver 2.5): measured at 2,465 kg at the cruise, 4 m/s
     * up holds 107 kt at 0.92 of the power, 106 kt at 0.96 in a turn at 34 degrees of bank (5 m/s wants all the power
     * in a turn); 4 m/s down holds 108 kt at 0.29. The plan still counts on FERRY's cautious way down.
     */
    AUTOPILOT: freeze({ PATH_VS_MAX_MS: 4 }),
    /** the lead of a turn: the planned arcs' radius (FERRY.TURN_SPEED_MS at FERRY.TURN_BANK_DEG) */
    PLAN: freeze({ TURN_RADIUS_M: 550 }),
  }),
});

/** The type of that name, or the default's name when it is not known. */
export function typeId(type) {
  return Object.prototype.hasOwnProperty.call(TYPE_BODIES, type) ? type : DEFAULT_TYPE;
}

/** config.js with `overrides` ({ SECTION: { NAME: value } }) laid over it: a config of the same shape. */
export function configWith(base, overrides) {
  const out = Object.assign({}, base);
  for (const [section, values] of Object.entries(overrides || {})) {
    out[section] = freeze(Object.assign({}, base[section], values));
  }
  return freeze(out);
}

const configs = new Map();

/** The config a type's pilot and planner go by: config.js's sections, the type's own numbers laid over them. */
export function typeConfig(type) {
  const id = typeId(type);
  if (!configs.has(id)) configs.set(id, configWith(CFG, TYPE_OVERRIDES[id]));
  return configs.get(id);
}

/** A type's body: TYPE_BODIES' record. */
export function typeBody(type) {
  return TYPE_BODIES[typeId(type)];
}

function turnRadiusM(speedMs, bankDeg, gravityMs2) {
  return speedMs * speedMs / (gravityMs2 * Math.tan(bankDeg * Math.PI / 180));
}

/**
 * What a type flies by, for whoever plans with it (the work game's company through the traffic service's
 * typeNumbers): its body ({ airframe, massKg, massSpreadKg, fit, sound }), the pilot's speeds (kt; taxiMs m/s), and
 * what its ferry planner counts with: the radius of its level turns and of its climbing turns (m), the climb straight
 * and in a turn and the way down in the cruise (height per distance), the descent in a whole turn (m/s), the glide
 * path (degrees), the take-off (m to the lift-off; the water it wants ahead) and the water a landing wants ahead of
 * its touchdown point (m); `config`: the whole config (config.js's sections with the type's numbers).
 */
export function flightNumbers(type) {
  const id = typeId(type);
  const cfg = typeConfig(id);
  const { SPEEDS: S, FERRY: F, DEPARTURE: D, UNITS: U } = cfg;
  return {
    type: id, body: TYPE_BODIES[id],
    rotateKt: S.ROTATE_KT, climbKt: S.CLIMB_CLEAN_KT, cruiseKt: S.CRUISE_KT, inboundKt: S.INBOUND_KT, approachKt: S.APPROACH_KT,
    taxiMs: S.TAXI_MS,
    turnRadiusM: turnRadiusM(F.TURN_SPEED_MS, F.TURN_BANK_DEG, U.GRAVITY_MS2),
    climbTurnRadiusM: turnRadiusM(F.CLIMB_TURN_SPEED_MS, F.TURN_BANK_DEG, U.GRAVITY_MS2),
    climbGradient: F.CLIMB_GRADIENT, climbTurnGradient: F.CLIMB_TURN_GRADIENT, descentGradient: F.DESCENT_MS / F.DESCENT_SPEED_MS,
    turnDownMs: F.TURN_DOWN_PLAN_MS, glideDeg: cfg.APPROACH.GLIDE_DEG,
    liftoffM: D.LIFTOFF_M, takeoffWaterM: D.RUN_MIN_M, landingWaterM: F.LANDING_RUN_M,
    config: cfg,
  };
}
