// Tunables of the air traffic (docs/ARCHITECTURE.md 4.26). Units are in the names or the comments: metres, seconds,
// m/s, knots (Kt), degrees (Deg) unless a name says otherwise.

export const UNITS = Object.freeze({
  KT_PER_MS: 1.944,
  /** plane.pos.y is this far above the water when the floats touch it (m) */
  FLOAT_DEPTH_M: 2.2,
  GRAVITY_MS2: 9.81,
});

/** The menu setting (PLAN rule 11): how much other traffic there is. Store key `set.traffic`. */
export const SETTING = Object.freeze({
  id: 'traffic',
  label: 'Air traffic',
  default: 'rare',
  options: Object.freeze([
    Object.freeze({ value: 'off', label: 'Off' }),
    Object.freeze({ value: 'rare', label: 'Rare' }),
    Object.freeze({ value: 'normal', label: 'Normal' }),
  ]),
});

/**
 * How often a new aircraft turns up, by setting: the wait after a flight starts (s, between the two), the mean wait
 * between one and the next (s, an exponential wait, never shorter than minGapS) and how many fly at once at most.
 * Rare: about one every four minutes; most of the time none is in view.
 */
export const DENSITY = Object.freeze({
  rare: Object.freeze({ firstAfterS: Object.freeze([60, 180]), meanGapS: 240, minGapS: 90, maxAlive: 1 }),
  normal: Object.freeze({ firstAfterS: Object.freeze([30, 90]), meanGapS: 90, minGapS: 35, maxAlive: 2 }),
});

/** Traffic flies only in these tasks: the work game and the test flight; never in a lesson (Landing school, ridge run). */
export const TASKS_WITH_TRAFFIC = Object.freeze(['career', 'free']);

/** What kind of flight a new aircraft makes, by weight (one that finds no place falls back to a pass). */
export const SCENARIO_WEIGHTS = Object.freeze({ pass: 0.45, arrive: 0.3, depart: 0.25 });

/** The physics: the core's own model and step. Far away a body steps less often (a bigger step), never near. */
export const STEP = Object.freeze({
  fixedS: 1 / 120,
  /** beyond this from the player an aircraft in the air steps every FAR_EVERY fixed steps, as one step of that length */
  fullRateM: 2500,
  farEvery: 4,
  /** a frame runs at most this many steps per aircraft (a long frame drops the rest, as the player's does) */
  maxStepsPerFrame: 24,
});

/** Distances from the player (m). */
export const RANGE = Object.freeze({
  /** an aircraft farther than this is gone */
  despawnM: 9000,
  /** the full aircraft model within this, the light one beyond */
  detailM: 380,
  /** ... with a margin, so it does not flick between the two */
  detailHysteresisM: 40,
  /** the light model is not drawn beyond this (it is a dot there; the lights still are) */
  drawM: 9000,
  /** spray and foam from its floats within this */
  effectsM: 700,
  /** shown on the nav map within this */
  mapM: 5000,
  /** its engine heard within this */
  soundM: 1800,
  /** a place to spawn at is at least this far from the player */
  spawnMinM: 2500,
});

/** Speeds the traffic flies (kt) and taxies (m/s), and the flap notches (0, 1 = 15°, 2 = 30°). */
export const SPEEDS = Object.freeze({
  ROTATE_KT: 55,
  CLIMB_KT: 70,
  CLIMB_CLEAN_KT: 82,
  CRUISE_KT: 95,
  INBOUND_KT: 75,
  APPROACH_KT: 63,
  FLAPS_30_BELOW_KT: 74,
  TAXI_MS: 4,
  TAXI_SLOW_MS: 1.6,
  /** the airspeed the aircraft is placed at in the air (m/s): a pass at cruise, an arrival on its approach */
  PLACE_CRUISE_MS: 48,
  PLACE_INBOUND_MS: 38,
});

/** Heights (m above the water) at which things happen. */
export const HEIGHTS = Object.freeze({
  AIRBORNE_M: 8,
  FLAPS_UP_M: 60,
  FLARE_M: 6,
  FLARE_IDLE_M: 0.3,
  /** a go-around climbs to this before it turns for home */
  GO_AROUND_M: 180,
});

/** The approach to a landing on the water. */
export const APPROACH = Object.freeze({
  GLIDE_DEG: 4.5,
  /** the aircraft is placed this far out on the extended centreline (m) ... */
  PLACE_MIN_M: 3400,
  PLACE_MAX_M: 5200,
  /** ... with flaps 15 down to this far out, flaps 30 after (m) */
  FLAPS_FULL_M: 2200,
  /** touchdown this far in from where the usable water begins (m), at most this far before the approach point */
  TOUCHDOWN_INSET_M: 160,
  TOUCHDOWN_BEFORE_POINT_MAX_M: 450,
  /** the water from the touchdown on must be at least this long (m) */
  RUN_MIN_M: 520,
  /** the glide path clears the ground by this (m), also this far either side (m), checked every STEP_M */
  CLEARANCE_M: 35,
  SWATH_M: 140,
  STEP_M: 100,
  /** a go-around: still this high this far past the touchdown point, or this far off the line late on final */
  GO_AROUND_HEIGHT_M: 15,
  GO_AROUND_PAST_M: 200,
  GO_AROUND_OFF_LINE_M: 140,
  GO_AROUND_LATE_M: 450,
  /** the rollout ends (taxiing begins) below this ground speed (m/s) */
  ROLLOUT_END_MS: 5,
});

/** A take-off from the water. */
export const DEPARTURE = Object.freeze({
  /** water straight ahead of the take-off point at least this long (m) */
  RUN_MIN_M: 750,
  /** the climb-out is planned at this gradient (height per distance), clearing the ground by CLEARANCE_M, from LIFTOFF_M on */
  CLIMB_GRADIENT: 0.08,
  CLEARANCE_M: 40,
  SWATH_M: 150,
  LIFTOFF_M: 550,
  CHECK_M: 2500,
  STEP_M: 120,
  /** moored at the berth this long before the engine starts (s, between the two) */
  WAIT_S: Object.freeze([6, 20]),
  /** lined up: heading within this of the run (degrees) */
  LINED_UP_DEG: 8,
  /** the exit: how far it flies on after the climb before it is gone (m) */
  EXIT_M: 9000,
});

/**
 * A ferry: a flight of the work game's own company (Coast Air, ARCHITECTURE 4.18.4) from one dock to another, on the
 * whole way: moored off the first dock, taxi out, take off, cruise to the second, land and moor off it. The work
 * game asks for one (planFerry, ferry-model.js) and keeps it (it never goes by itself but beyond RANGE.despawnM).
 */
export const FERRY = Object.freeze({
  /** after the lift-off it climbs straight out along the run this far before it turns for the other dock (m) */
  CLIMB_OUT_M: 800,
  /** the final approach starts this far out on the extended centreline (m): the longest whose glide path is clear */
  FINALS_M: Object.freeze([3000, 2200, 1500]),
  /** the way ends at a line-up point this far out on the extended centreline, heading along it (m): the last leg,
   *  which the pilot flies down to the start of the glide path along the centreline */
  LINE_UP_MIN_M: 300,
  /**
   * The way is built from geometry (ferry-geo-model.js): straight legs and arcs of the turn radius of TURN_SPEED_MS
   * (m/s, the cruise: SPEEDS.CRUISE_KT) at TURN_BANK_DEG (a ferry's pilot banks up to PILOT.FERRY_BANK_MAX_DEG, so
   * the aircraft turns inside the arcs), sampled every PATH_STEP_M; its route points every ARC_STEP_DEG of a turn and every
   * LEG_SPLIT_M of a straight (each leg its own height); the end of a leg is flown at the next one's height for
   * LEG_LEAD_M (the pilot turns early, PLAN.WAYPOINT_M at most)
   */
  TURN_SPEED_MS: 49,
  TURN_BANK_DEG: 30,
  /** ... the whole turns to climb in first at the climb's speed (SPEEDS.CLIMB_CLEAN_KT, some 42 m/s) and a little
   *  more, climbed at CLIMB_TURN_GRADIENT (the traffic's Beaver climbs some 5.9 m/s at 42 m/s at full power in such a
   *  turn: 0.14) */
  CLIMB_TURN_SPEED_MS: 45,
  CLIMB_TURN_GRADIENT: 0.12,
  /** ... the whole turns to come down in (PILOT.TURN_DOWN_MS at PILOT.TURN_DOWN_KT, power back: the Beaver holds some
   *  4.5 m/s in such a turn) planned at TURN_DOWN_PLAN_MS, the ground cleared also at TURN_DOWN_FAST_MS; the pilot's
   *  terrain floor in them the highest ground within the radius and TURN_FLOOR_MARGIN_M of the circle's centre, plus
   *  TERRAIN.CLEARANCE_M (plan.legTurnFloorsM) */
  TURN_DOWN_PLAN_MS: 4,
  TURN_DOWN_FAST_MS: 5,
  TURN_FLOOR_MARGIN_M: 250,
  PATH_STEP_M: 100,
  ARC_STEP_DEG: 30,
  LEG_SPLIT_M: 800,
  LEG_LEAD_M: 500,
  /** the pilot's terrain floor as the plan sees it: the ground ahead along the path (TERRAIN.LOOK_S at FLOOR_SPEED_MS,
   *  a little over the cruise: it looks a little farther than the pilot does) plus TERRAIN.CLEARANCE_M */
  FLOOR_SPEED_MS: 50,
  /** the climb as the plan counts it (height per distance), at full power at the clean climb speed (the traffic's Beaver
   *  climbs about 0.12) */
  CLIMB_GRADIENT: 0.1,
  /** where it must climb or come down more than the way allows: whole turns over the water at the start
   *  (CLIMB_TURNS_MAX at most) or at the line-up (DESCENT_TURNS_MAX), or a longer climb-out straight on (CLIMB_OUT_MAX_M
   *  more at most) or a longer line-up (LINE_UP_MAX_M at most), EXTEND_STEP_M at a time; the shortest that flies of
   *  SHAPE_TRIES_MAX shapes tried at most for one path */
  CLIMB_OUT_MAX_M: 4000,
  LINE_UP_MAX_M: 6000,
  EXTEND_STEP_M: 500,
  CLIMB_TURNS_MAX: 4,
  DESCENT_TURNS_MAX: 4,
  SHAPE_TRIES_MAX: 14,
  /** the way round the high ground is tried too wherever it could be shorter than the way straight there (or there is
   *  none), with each of the DETOUR_ENDS_MAX shortest Dubins paths from the low way's last point to the line-up */
  DETOUR_ENDS_MAX: 3,
  /** of the Dubins paths from the climb-out to a line-up, the WORDS_MAX shortest are tried */
  WORDS_MAX: 3,
  /** the plan comes down at this rate at this speed (m/s; the autopilot comes down at up to AUTOPILOT.PATH_VS_MAX_MS,
   *  and the ground is cleared at that rate too) */
  DESCENT_MS: 2.2,
  DESCENT_SPEED_MS: 48,
  /**
   * The take-offs and landings at a dock (ferry-docks-model.js): along its own run of water first, then every
   * HEADING_STEP_DEG; from its approach point first, then from spots TAXI_SPOTS_M out from it (every 360 /
   * TAXI_SPOT_BEARINGS degrees) on water it can taxi to. At most DEPARTURES_MAX take-offs and ARRIVALS_MAX landings,
   * no two within OPTION_APART_DEG of each other. A metre of taxiing counts TAXI_COST metres of the way.
   */
  HEADING_STEP_DEG: 15,
  TAXI_SPOTS_M: Object.freeze([300, 600, 900]),
  TAXI_SPOT_BEARINGS: 12,
  DEPARTURES_MAX: 4,
  ARRIVALS_MAX: 6,
  OPTION_APART_DEG: 40,
  TAXI_COST: 3,
  /**
   * The way between (ferry-path-model.js): a grid of GRID_M cells, GRID_MARGIN_M round the two ends; a metre over ground
   * costs GROUND_COST more per metre of its height (the water first), never over ground higher than GROUND_MAX_M; legs
   * at most LEG_MAX_M long over ground no more than LEG_GROUND_SLACK_M higher than the cells they replace, each flown
   * CLEARANCE_M over the highest ground under it, at least CRUISE_MIN_M
   */
  GRID_M: 150,
  GRID_MARGIN_M: 4000,
  GROUND_COST: 0.004,
  GROUND_MAX_M: 700,
  /** ... and none whose ground is not this far under the height the aircraft can have climbed to by then (from where
   *  the way starts, at DEPARTURE.CLIMB_GRADIENT along it) */
  CLIMB_CLEARANCE_M: 60,
  LEG_MAX_M: 5000,
  LEG_GROUND_SLACK_M: 20,
  CLEARANCE_M: 140,
  CRUISE_MIN_M: 150,
  /** a leg before a higher one climbs to it, planned at this gradient (the cruise climbs at AUTOPILOT.PATH_VS_MAX_MS) */
  CLIMB_AHEAD_GRADIENT: 0.05,
  /** a landing needs this much water ahead of where its glide path meets the water (the float and the run out, m) */
  LANDING_RUN_M: 850,
  /** along the way the aircraft at least this high over the ground across its track (m; low down 0.6 of its height),
   *  PROFILE_SWATH_LOW_M plus its height either side, PROFILE_SWATH_M at most; and at the start of the final no higher
   *  than this share of the final's length over the glide path */
  PROFILE_CLEARANCE_M: 60,
  PROFILE_SWATH_M: 120,
  PROFILE_SWATH_LOW_M: 30,
  ARRIVE_HIGH_SHARE: 0.01,
  /** of the take-offs and landings of two docks, the WAYS_MAX pairs nearest each other are tried at most */
  WAYS_MAX: 40,
  /** of the ways that fit, the shortest is flown; one that takes off or lands downwind (in more wind than
   *  PLACES.CALM_MS) counts this much longer for each (m) */
  DOWNWIND_PENALTY_M: 20000,
  /**
   * Moored off a dock, not at its berth (the player's): the first spot of these that has water at least DEPTH_M deep
   * within RADIUS_M all round and on the way to it from the approach point. A spot is OUT_M out from the berth toward
   * the approach point and SIDE_M to one side of the lane, right first.
   */
  MOOR_OUT_M: Object.freeze([35, 60, 85]),
  MOOR_SIDE_M: Object.freeze([45, -45, 65, -65]),
  MOOR_DEPTH_M: 2.5,
  MOOR_RADIUS_M: 14,
  MOOR_PATH_STEP_M: 15,
  /** the approach point of the home berth (which has no cabin record) is this far out along its heading (m) */
  HOME_APPROACH_M: 150,
});

/** A pass: an aircraft cruising by, along the low ground (the fjords). */
export const PASS = Object.freeze({
  /** where the player will be this far ahead (s), the line passes this far to the side of it (m) */
  LEAD_S: 30,
  OFFSET_MIN_M: 250,
  OFFSET_MAX_M: 1600,
  /** the route runs this far before and after that point (m), tried in this many directions */
  BEFORE_M: 3800,
  AFTER_M: 4200,
  DIRECTIONS: 10,
  /** looking stops once this many routes are found (planning a route costs about a millisecond) */
  ENOUGH_LINES: 4,
  /** the route goes on in steps of ROUTE_STEP_M, each the turn (of ROUTE_TURNS_DEG) with the least ground (summed
   *  every ROUTE_STEP_M) over the next ROUTE_LOOK_M; a turn costs ROUTE_TURN_COST_M of ground per degree, straying
   *  from the heading more than ROUTE_FREE_STRAY_DEG ROUTE_STRAY_COST_M per degree; a waypoint every
   *  ROUTE_POINT_EVERY steps. The turns are tried straight on first, then the smaller, the right before the left: a tie
   *  goes to the first */
  ROUTE_STEP_M: 300,
  ROUTE_LOOK_M: 1200,
  ROUTE_TURNS_DEG: Object.freeze([0, 15, -15, 30, -30]),
  ROUTE_TURN_COST_M: 1.2,
  ROUTE_FREE_STRAY_DEG: 50,
  ROUTE_STRAY_COST_M: 6,
  ROUTE_POINT_EVERY: 2,
  /** the ground is looked at this far either side of the route (m) */
  SWATH_M: 160,
  /** cruise height: the highest ground plus CLEARANCE_M, at least MIN_HEIGHT_M, at most MAX_HEIGHT_M (m) */
  CLEARANCE_M: 140,
  MIN_HEIGHT_M: 180,
  MAX_HEIGHT_M: 1400,
  /** a little higher than needed, at random up to this (m) */
  EXTRA_HEIGHT_M: 120,
  /** the lowest lines are the likeliest: a line's weight falls by half per this many metres of height needed */
  HALF_WEIGHT_PER_M: 120,
});

/** Where an aircraft lands or takes off: a cabin's dock (sim.world.cabins), not the player's. */
export const PLACES = Object.freeze({
  /** the berth this far from the player at least and at most (m) */
  ARRIVE_MIN_M: 700,
  ARRIVE_MAX_M: 4500,
  DEPART_MIN_M: 500,
  DEPART_MAX_M: 3500,
  /** never the player's berth: this far from the player, from home and from the map target at least (m) */
  CLEAR_OF_PLAYER_M: 400,
  CLEAR_OF_HOME_M: 600,
  CLEAR_OF_TARGET_M: 200,
  /** usable water: the sea bed at least this deep (m) */
  WATER_DEPTH_M: 1.5,
  /** the run of water is measured this far either way of the approach point, in steps of STEP_M (m) */
  RUN_LOOK_M: 2000,
  RUN_STEP_M: 25,
  /** a wind under this (m/s) is calm: any direction */
  CALM_MS: 2,
  /** moored after an arrival: gone once this long there and the player farther than LEAVE_M (s, m) */
  MOORED_MIN_S: 45,
  LEAVE_M: 1400,
});

/** The autopilot (autopilot-model.js): gains of the control laws, limits, smoothing. */
export const AUTOPILOT = Object.freeze({
  BANK_MAX_DEG: 25,
  BANK_MAX_FINAL_DEG: 15,
  BANK_PER_HEADING_DEG: 1.6,
  BANK_RATE_DEG_S: 12,
  /** full roll input commands this bank (physics.js: rc * 60°) */
  ROLL_FULL_BANK_DEG: 60,
  /** following a line: degrees of track per metre off it, at most this many */
  LINE_DEG_PER_M: 0.3,
  LINE_MAX_DEG: 25,
  /** on the water: rudder per degree of heading error */
  WATER_YAW_PER_DEG: 0.06,

  ATTITUDE_GAIN: 3,
  ATTITUDE_INPUT_MAX: 0.5,
  RUN_ATTITUDE_DEG: 2,
  ROTATE_ATTITUDE_DEG: 8,
  CLIMB_ATTITUDE_DEG: 10,
  CLIMB_ATTITUDE_PER_KT: 0.6,
  CLIMB_ATTITUDE_MIN_DEG: 0,
  CLIMB_ATTITUDE_MAX_DEG: 14,
  CLIMB_ATTITUDE_I: 0.08,
  CLIMB_ATTITUDE_I_MAX_DEG: 8,
  ATTITUDE_I: 1.2,
  ATTITUDE_I_MAX: 0.4,

  PATH_VS_PER_M: 0.12,
  PATH_VS_MAX_MS: 2.5,
  VS_SLEW_MS2: 0.5,
  VS_GAIN: 0.14,
  VS_I: 0.04,
  VS_I_MAX: 0.3,
  PITCH_DAMPING: 0.5,
  PITCH_INPUT_MAX: 0.55,

  FLARE_VS_MS: -0.35,
  FLARE_VS_PER_M: -0.2,
  FLARE_VS_GAIN: 0.5,
  FLARE_ATTITUDE_MAX_DEG: 9,
  FLARE_ATTITUDE_MIN_DEG: 2,
  ROLLOUT_STICK: 0.5,

  POWER_PER_KT: 0.035,
  POWER_PER_KT_S: 0.05,
  SPEED_RATE_SMOOTH_S: 0.8,
  POWER_I: 0.006,
  POWER_I_MAX: 0.3,
  POWER_MIN: 0.03,
  THROTTLE_RATE_S: 0.25,
  POWER_CRUISE: 0.6,
  POWER_INBOUND: 0.32,
  POWER_APPROACH: 0.23,
  POWER_FLARE: 0.15,

  /** taxiing: throttle per m/s of ground speed short, its integral per m/s s and the integral's limit, the most power */
  TAXI_POWER_PER_MS: 0.06,
  TAXI_POWER_I: 0.02,
  TAXI_POWER_I_MAX: 0.12,
  TAXI_POWER_MAX: 0.3,
  /** the trim wheel (position -1..1) follows the held pitch input at this rate (positions per s per unit input) */
  TRIM_PER_INPUT_S: 0.15,
  TRIM_RATE_S: 0.2,
});

/** Seeing the player and keeping clear (avoid-model.js). */
export const AVOID = Object.freeze({
  /** the player is looked at within this distance (m) ... */
  LOOK_M: 2000,
  /** ... a threat when the closest approach is closer than MISS_M across and VERTICAL_M up or down, within LOOK_S */
  LOOK_S: 18,
  MISS_M: 320,
  VERTICAL_M: 120,
  /** on the water: a threat within this, closing (m), and the taxiing aircraft stops */
  WATER_M: 140,
  /** head-on: the player within this of dead ahead and flying within this of the reverse course (degrees) */
  HEAD_ON_BEARING_DEG: 25,
  HEAD_ON_COURSE_DEG: 35,
  /** behind: the player in this arc behind us (degrees from dead astern) */
  ASTERN_DEG: 60,
  /** the turn away (degrees), its bank, and the height to gain or lose (m) when the player is near our height */
  TURN_DEG: 45,
  BANK_DEG: 35,
  HEIGHT_CHANGE_M: 110,
  /** the climb or descent is kept above this much ground (m) */
  MIN_GROUND_M: 150,
  /** the manoeuvre is held at least this long (s), and until the player is past (no longer closing) or beyond LOOK_M */
  HOLD_S: 8,
});

/** Keeping clear of the ground (terrain-model.js). */
export const TERRAIN = Object.freeze({
  /** the ground is looked at this many seconds ahead, and this many degrees either side */
  LOOK_S: Object.freeze([0, 4, 8, 13, 19]),
  SPREAD_DEG: 8,
  /** the height to keep above the highest ground ahead (m) */
  CLEARANCE_M: 130,
  /** a turn away is needed when the ground within ESCAPE_LOOK_M rises faster than CLIMB_GRADIENT can climb over */
  ESCAPE_LOOK_M: 2600,
  ESCAPE_STEP_M: 150,
  /** ... or when the ground straight on within CLOSE_LOOK_M does (turning from the track then, not the heading wanted) */
  CLOSE_LOOK_M: 1200,
  /** ... a ferry on its planned way (checked against this by its planner): only within LEG_LOOK_M along its leg */
  LEG_LOOK_M: 600,
  CLIMB_GRADIENT: 0.1,
  /** turns tried, each side (degrees) */
  ESCAPE_TURNS_DEG: Object.freeze([30, 60, 90, 120, 150]),
});

/** A collision between the player and a traffic aircraft (collision-model.js): their shapes, metres in body axes. */
export const SHAPE = Object.freeze({
  /** segments from a to b with a radius, in the physics' body axes (the model's plus its offset): the wing (its chord
   *  as the radius), the fuselage, the floats, the fin and the tailplane */
  SEGMENTS: Object.freeze([
    Object.freeze({ a: Object.freeze([-7.3, 1.0, 0.3]), b: Object.freeze([7.3, 1.0, 0.3]), r: 0.6 }),
    Object.freeze({ a: Object.freeze([0, -0.6, -2.5]), b: Object.freeze([0, 0.3, 6.9]), r: 0.65 }),
    Object.freeze({ a: Object.freeze([-1.35, -2.0, -2.75]), b: Object.freeze([-1.35, -2.0, 4.85]), r: 0.4 }),
    Object.freeze({ a: Object.freeze([1.35, -2.0, -2.75]), b: Object.freeze([1.35, -2.0, 4.85]), r: 0.4 }),
    Object.freeze({ a: Object.freeze([0, 0.5, 6.3]), b: Object.freeze([0, 2.0, 6.4]), r: 0.3 }),
    Object.freeze({ a: Object.freeze([-2.6, 0.5, 6.4]), b: Object.freeze([2.6, 0.5, 6.4]), r: 0.3 }),
  ]),
  /** nothing can touch when the centres are farther apart than this (m) */
  REACH_M: 17,
  /** the frame's motion is checked in steps of at most this (m) */
  SWEEP_STEP_M: 0.5,
  /** what the player hit, and what the traffic aircraft's crash is called */
  CRASH_REASON: 'Collided with another aircraft',
  /** solid on the water (sim.world.addSolid), in the aircraft's own space: the floats and the fuselage */
  WATER_BOXES: Object.freeze([
    Object.freeze({ x0: -1.76, x1: -0.94, y0: -0.5, y1: 0.55, z0: -2.75, z1: 4.85 }),
    Object.freeze({ x0: 0.94, x1: 1.76, y0: -0.5, y1: 0.55, z0: -2.75, z1: 4.85 }),
    Object.freeze({ x0: -0.65, x1: 0.65, y0: 1.3, y1: 3.1, z0: -2.5, z1: 6.9 }),
  ]),
  WATER_WHAT: 'a floatplane',
});

const seg = (a, b, r) => Object.freeze({ a: Object.freeze(a), b: Object.freeze(b), r });

/**
 * The shape of each model that is not the Beaver (SHAPE above is the Beaver's), by the look's `model`: SEGMENTS and
 * WATER_BOXES as SHAPE's, and REACH_M, how far from its centre any part is (m). The Sea Eagle: its wing, fuselage,
 * floats, fin, tailplane (part-way up the fin) and the two engines.
 */
export const MODEL_SHAPES = Object.freeze({
  beaver: Object.freeze({ SEGMENTS: SHAPE.SEGMENTS, WATER_BOXES: SHAPE.WATER_BOXES, REACH_M: SHAPE.REACH_M / 2 }),
  seaeagle: Object.freeze({
    SEGMENTS: Object.freeze([
      seg([-9.85, 2.0, 0.55], [9.85, 2.3, 0.55], 0.85),
      seg([0, 0.55, -4.5], [0, 1.3, 11.1], 0.95),
      seg([-1.98, -1.9, -4.3], [-1.98, -1.9, 6.2], 0.55),
      seg([1.98, -1.9, -4.3], [1.98, -1.9, 6.2], 0.55),
      seg([0, 1.5, 10.6], [0, 4.6, 10.9], 0.35),
      seg([-3.3, 2.5, 10.3], [3.3, 2.5, 10.3], 0.35),
      seg([-2.95, 1.05, -2.6], [-2.95, 1.3, 0.4], 0.5),
      seg([2.95, 1.05, -2.6], [2.95, 1.3, 0.4], 0.5),
    ]),
    WATER_BOXES: Object.freeze([
      Object.freeze({ x0: -2.54, x1: -1.42, y0: -0.5, y1: 0.95, z0: -4.3, z1: 6.2 }),
      Object.freeze({ x0: 1.42, x1: 2.54, y0: -0.5, y1: 0.95, z0: -4.3, z1: 6.2 }),
      Object.freeze({ x0: -0.86, x1: 0.86, y0: 2.0, y1: 4.3, z0: -4.5, z1: 11.1 }),
    ]),
    REACH_M: 12.5,
  }),
});

/** The shape of a model by name (the Beaver's when not known). */
export function modelShape(model) {
  return MODEL_SHAPES[model] || MODEL_SHAPES.beaver;
}

/** The engine heard from another aircraft (sound-view.js). */
export const SOUND = Object.freeze({
  GAIN: 0.16,
  /** the note at idle and its rise with engine speed (Hz) */
  BASE_HZ: 34,
  PER_RPM_HZ: 118,
  /** the speed of sound (m/s): the note rises toward us and falls away */
  SOUND_MS: 340,
});

/** Its lights (view): blink phases are shifted per aircraft; glow sizes (m). */
export const LIGHTS = Object.freeze({
  NAV_SIZE_M: 0.9,
  STROBE_SIZE_M: 2.4,
  BEACON_SIZE_M: 1.2,
  /** far away the lights keep a few pixels: a nav light at least this many metres across per km away (the strobes
   *  and the beacon in proportion; the nav lights only at dusk and at night) */
  MIN_SIZE_PER_KM_M: 4,
});

/** The nav map's aircraft icon (CSS pixels, multiplied by view.unit). */
export const MAP_ICON = Object.freeze({
  SPAN_PX: 9,
  LENGTH_PX: 9,
  FILL: 'rgba(255,255,255,0.95)',
  OUTLINE: 'rgba(20,24,28,0.9)',
  OUTLINE_PX: 1,
});

/** The phases of a flight (plan-model.js). */
export const PLAN = Object.freeze({
  /** a route's point is passed within this (m); a ferry leads each turn by TURN_RADIUS_M times the tangent of half the
   *  turn, at least LEAD_MIN_M (its planned arcs: FERRY.TURN_SPEED_MS at FERRY.TURN_BANK_DEG, some 420 m) */
  WAYPOINT_M: 500,
  TURN_RADIUS_M: 420,
  LEAD_MIN_M: 120,
  /** taxiing: slow down this far from the berth, a taxi point is passed within TAXI_PASS_M, the berth reached within TAXI_ARRIVED_M */
  TAXI_SLOW_FROM_M: 70,
  TAXI_PASS_M: 25,
  TAXI_ARRIVED_M: 9,
  /** the engine runs this long at the berth before the aircraft taxies out (s) */
  ENGINE_WARM_S: 6,
});

/** The pilot (pilot-model.js): how often it looks at the ground ahead (s); how far below the terrain floor it climbs at
 *  full power (m); on final, the player counts as in the way within this miss (m: on the water beside the lane is fine). */
export const PILOT = Object.freeze({
  TERRAIN_EVERY_S: 0.5,
  CLIMB_FOR_FLOOR_M: 60,
  FINAL_MISS_M: 90,
  /** a ferry's planned descending turn over the water (plan.legTurnFloorsM): down at up to this (m/s, power back),
   *  at this speed (kt) and power to begin from, its terrain floor the one planned for the turn */
  TURN_DOWN_MS: 4.5,
  TURN_DOWN_KT: 85,
  TURN_DOWN_POWER: 0.15,
  /** a ferry on its last leg, along the centreline to the start of its final, holds this over the ground ahead as far
   *  as the start of the final (m; the final's glide path beyond was found clear) */
  LINE_UP_CLEARANCE_M: 60,
  /** a ferry flies the arcs of its planned way (FERRY.TURN_BANK_DEG) banking up to this in the cruise and the climb */
  FERRY_BANK_MAX_DEG: 33,
});

/** A wreck stays this long (s): near the player, and out of the detail range. */
export const WRECK = Object.freeze({ NEAR_S: 90, FAR_S: 25 });

/** A reset or a rewind clears the traffic this close to the aircraft (m), so the pilot is never put back into one. */
export const RESET_CLEAR_RADIUS_M = 600;

/** When no place for a flight is found, try again after this (s). */
export const RETRY_S = 20;

/** The model drawn (view): the offset of the model from the physics' centre and the floats' keel, as the core's (m). */
export const MODEL = Object.freeze({ OFFSET: Object.freeze([0, -0.15, 0.95]), KEEL_Y: -2.33 });

/**
 * The registrations the traffic wears (registration-model.js): Norwegian (LN- and three letters) most of the time,
 * otherwise Canadian (C-F or C-G and three letters, as the player's own); never the player's. The letters are in the
 * livery's colour that stands out most from its body, or near black or near white when none stands out enough
 * (a contrast ratio below MIN_CONTRAST).
 */
export const REGISTRATION = Object.freeze({
  NORWAY_SHARE: 0.75,
  NORWAY_PREFIX: 'LN-',
  CANADA_PREFIXES: Object.freeze(['C-F', 'C-G']),
  LETTERS: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  SUFFIX_LENGTH: 3,
  /** tries for one no other aircraft wears before the series gives up looking (it never ends on an avoided one) */
  TRIES: 20,
  MIN_CONTRAST: 3,
  DARK_INK: 0x1a1d22,
  LIGHT_INK: 0xf2efe6,
});
