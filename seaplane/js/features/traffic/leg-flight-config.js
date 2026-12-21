// A ferry flown whole ahead of time (docs/ARCHITECTURE.md 4.26, *Whole flights*; leg-flight-model.js): the numbers.
// Units in the names: _S seconds, _M metres, _MS m/s, _DEG degrees, _KG kg. Not in config.js: that file is part of the
// route table's version (tools/gen-ferry-routes.mjs), and these numbers change no route.

export const LEG_FLIGHT = Object.freeze({
  /** The step of the flight model and of the pilot: the player's own step on the water, four times it in the air (as
   *  the traffic steps an aircraft far from the player). */
  WATER_STEP_S: 1 / 120,
  AIR_STEP_S: 1 / 30,
  /** The body's clock when the flight begins (the swell's time): the same for every flight. */
  CLOCK_S: 1000,
  /**
   * What an aircraft type flies as: the airframe (js/api/airframes.js) and its all-up mass. Both types fly the
   * Beaver's numbers, as the traffic's Sea Eagle does (4.26, *Per model*).
   */
  TYPES: Object.freeze({
    beaver: Object.freeze({ airframe: 'beaver', massKg: 1900 }),
    seaeagle: Object.freeze({ airframe: 'beaver', massKg: 1900 }),
  }),
  /** A flight is given up after this long: LIMIT_BASE_S and LIMIT_PER_M for each metre of its route. */
  LIMIT_BASE_S: 900,
  LIMIT_PER_M: 1 / 30,
  /** The track: a point is looked at every SAMPLE_S and kept when the phase or the route point changed, the heading
   *  turned KEEP_TURN_DEG, the speed changed KEEP_SPEED_MS or the climb KEEP_CLIMB_MS since the last kept, or KEEP_S
   *  went by. Kept to TIME_STEP_S, PLACE_STEP_M and ANGLE_STEP_DEG. */
  SAMPLE_S: 0.5,
  KEEP_S: 10,
  KEEP_TURN_DEG: 4,
  KEEP_SPEED_MS: 2,
  KEEP_CLIMB_MS: 1,
  TIME_STEP_S: 0.01,
  PLACE_STEP_M: 0.1,
  ANGLE_STEP_DEG: 0.1,
  /** An aircraft is put into a flight under way (leg-track-model.js flightFrom) in the air only this high over the
   *  water: after the flaps came up in the climb, and before the last of the final. */
  PLACE_CLIMB_MIN_M: 80,
  PLACE_FINAL_MIN_M: 50,
});

/**
 * What the aircraft does at a point of the track: the pilot's phases in the order of a flight (plan-model.js), the
 * taxi out and the taxi in apart.
 */
export const TRACK_CODE = Object.freeze({
  MOORED: 0, TAXI_OUT: 1, LINEUP: 2, TAKEOFF: 3, CLIMB: 4, CRUISE: 5, FINAL: 6, FLARE: 7, ROLLOUT: 8, TAXI_IN: 9, ARRIVED: 10,
});
/** Numbers a point of the track: [tS, x, z, y, headingDeg, code, index (of the route point or the taxi point flown to)]. */
export const TRACK_STRIDE = 7;
