// Tunables of the missions feature (PLAN 1.5). Units are in the names or the comments.
// Angles written in degrees here are converted where they are used.

export const UNITS = Object.freeze({
  KT_PER_MS: 1.944,
  FT_PER_M: 3.281,
  FPM_PER_MS: 196.85,
  /** plane.pos.y is this far above the water when the floats touch it (m) */
  FLOAT_DEPTH_M: 2.2,
});

/** Shared by every mission. */
export const COMMON = Object.freeze({
  /** personal bests are saved under this sim.store key, as { v, best: { <mission id>: record } } */
  STORE_KEY: 'missions',
  STORE_VERSION: 1,
  /** "stopped" on the water: ground speed below this (m/s) */
  STOPPED_MS: 2,
  /** a landing without the flight log is graded by sink rate alone: full marks up to this (m/s, down) ... */
  FALLBACK_SINK_FREE_MS: 0.8,
  /** ... and no marks from this sink rate (m/s, down) */
  FALLBACK_SINK_ZERO_MS: 4.5,
  /** the objective progress bar is redrawn only when it moves by this much (0..1) */
  PROGRESS_STEP: 0.01,
});

/* ----------------------------- Scenic flight ----------------------------- */
export const SCENIC = Object.freeze({
  ID: 'scenic',
  /** sights are looked for in this ring around home (m) */
  SEARCH_MIN_M: 1400,
  SEARCH_MAX_M: 3800,
  /** a second, wider search when the first finds too few (m) */
  WIDE_SEARCH_MAX_M: 5600,
  SIGHT_COUNT: 4,
  SIGHT_COUNT_MIN: 3,
  /** two sights are never closer together than this (m) */
  SIGHT_SPACING_M: 900,
  /** random probes spent looking for each kind of sight */
  PROBES_PER_KIND: 300,

  /* a peak: a summit in this height band (m) */
  PEAK_MIN_M: 140,
  PEAK_MAX_M: 520,
  PEAK_CLIMB_STEP_M: 70,
  PEAK_CLIMB_STEPS: 30,
  /* a narrow fjord: water this wide at most (m), with walls and open water along it */
  FJORD_MAX_WIDTH_M: 600,
  FJORD_MIN_WIDTH_M: 110,
  FJORD_PROBE_STEP_M: 30,
  FJORD_WALL_BACK_M: 160,
  FJORD_WALL_MIN_M: 30,
  FJORD_ALONG_M: 300,
  /* an island: land with deep water this close in every direction (m) */
  ISLAND_MAX_RADIUS_M: 330,
  ISLAND_MIN_HEIGHT_M: 6,
  ISLAND_MAX_HEIGHT_M: 160,
  ISLAND_SPOKES: 12,
  ISLAND_PROBE_STEP_M: 30,
  /* a cliff: ground that rises this much (m) within CLIFF_BACK_M of the shore */
  CLIFF_SHORE_MAX_M: 160,
  CLIFF_BACK_M: 220,
  CLIFF_MIN_RISE_M: 150,
  CLIFF_SPOKES: 12,
  CLIFF_PROBE_STEP_M: 20,

  /** a sight is "seen" within this horizontal distance (m) ... */
  VIEW_RADIUS_M: 520,
  /** ... while no more than this far above it (m), i.e. fairly low */
  VIEW_MAX_ABOVE_M: 280,
  /** the marker floats this far above a sight (m) */
  MARKER_ABOVE_M: 90,
  /** land and stop within this distance of the start buoy to finish (m) */
  HOME_RADIUS_M: 450,
  /** the start buoy, from home (m) */
  HOME_BUOY_OFFSET_X_M: 30,
  HOME_BUOY_OFFSET_Z_M: -20,
  /** golden hour, asked of the atmosphere service when there is one (hours, 0..24) */
  GOLDEN_HOUR_H: 19.25,
});

/** Passenger comfort: what is tolerated, and how fast points are lost beyond it. */
export const COMFORT = Object.freeze({
  START: 100,
  /** scoring starts this long after lift-off, so the last float bounce does not count (s) */
  AIRBORNE_GRACE_S: 1.2,
  /** the passenger feels the load factor smoothed over this long (s): one gusty jolt is not a pull-up */
  G_SMOOTHING_S: 0.3,
  /** load factor: |g - 1| up to this is fine */
  G_TOLERANCE: 0.3,
  G_POINTS_PER_G_S: 14,
  /** bank up to this is fine (degrees) */
  BANK_LIMIT_DEG: 30,
  BANK_POINTS_PER_DEG_S: 0.14,
  /** climb and sink rates up to these are fine (m/s; 1500 and 1100 ft/min) */
  CLIMB_LIMIT_MS: 7.6,
  SINK_LIMIT_MS: 5.6,
  VERTICAL_POINTS_PER_MS_S: 1.2,
  /** sudden control inputs show up as fast rolling and pitching (degrees per second) */
  ROLL_RATE_LIMIT_DEG_S: 24,
  PITCH_RATE_LIMIT_DEG_S: 9,
  JOLT_POINTS_PER_DEG: 0.09,
  /** a stall warning frightens anyone (points per second) */
  STALL_POINTS_PER_S: 4,
  /** landing: a flight-log score of this or better costs nothing ... */
  LANDING_FREE_SCORE: 88,
  /** ... below it, each point of score costs this much comfort */
  LANDING_POINTS_PER_SCORE: 0.4,
  /** the indicator shows a hint while points are lost faster than this (points/s) */
  ALERT_POINTS_PER_S: 0.6,
  /** mood names by score, best first: [lowest score, name] */
  MOODS: Object.freeze([
    Object.freeze([90, 'Delighted']),
    Object.freeze([75, 'Content']),
    Object.freeze([55, 'Uneasy']),
    Object.freeze([30, 'Queasy']),
    Object.freeze([0, 'Wants out']),
  ]),
});

/* ------------------------------- Dead stick ------------------------------ */
export const DEADSTICK = Object.freeze({
  ID: 'deadstick',
  /** the flight starts this far from home (m), over ground at least this high (m) */
  START_MIN_M: 1800,
  START_MAX_M: 5200,
  START_GROUND_MIN_M: 15,
  /** cruise height above sea level (m): picked in this band, and above the ground by the margin */
  CRUISE_MIN_M: 520,
  CRUISE_MAX_M: 760,
  GROUND_MARGIN_M: 260,
  /** cruise airspeed (m/s, about 84 kt) and the power that holds it level (0..1) */
  CRUISE_SPEED_MS: 43,
  CRUISE_THROTTLE: 0.6,
  /** the engine quits after a delay in this band (s) */
  DELAY_MIN_S: 3,
  DELAY_MAX_S: 9,
  /** the marked water lies this far from the start (m) */
  WATER_MIN_M: 1500,
  WATER_MAX_M: 3600,
  /** the marked water: a clear circle and a lane for the landing run (m) */
  SAFE_RADIUS_M: 220,
  SAFE_LANE_M: 700,
  SAFE_LANE_HALF_WIDTH_M: 50,
  SAFE_LANE_STEP_M: 50,
  SAFE_HEADINGS: 12,
  /** the first heading is this far off the direct course to the water (degrees) */
  OFF_COURSE_MIN_DEG: 50,
  OFF_COURSE_MAX_DEG: 150,
  PROBES: 220,
  /* The glide-range check is for a competent pilot rather than a perfect one: it plans with a
     glide ratio well below the aircraft's best (measured in the flight physics by
     tests/e2e/missions-deadstick.test.js), so a headwind or a wide pattern still leaves height. */
  FAIR_GLIDE_RATIO: 7.5,
  BEST_GLIDE_KT: 72,
  /** height lost per radian of turn at 30 degrees of bank and best glide speed (m) */
  TURN_LOSS_M_PER_RAD: 26,
  /** height that must be left on arriving over the water, for the pattern and the flare (m) */
  ARRIVAL_RESERVE_M: 160,
  /** the glide path must clear the ground by this much (m) */
  TERRAIN_CLEARANCE_M: 70,
  GLIDE_STEP_M: 60,
  /** a set-up is also thrown out when it is too easy: more spare height than this on arrival (m) */
  ARRIVAL_SPARE_MAX_M: 420,
  /* scoring, out of 100: the landing (its 0..100 score scaled) and the water it was put down in */
  LANDING_POINTS: 60,
  WATER_POINTS: 40,
  /** open water all round the touchdown: full water points from this much room (m), none below the least (m) */
  ROOM_FULL_M: 120,
  ROOM_NONE_M: 25,
  ROOM_SPOKES: 12,
  ROOM_STEP_M: 10,
  /** the objective changes to the landing advice below this height above the water (m) */
  FINAL_HEIGHT_M: 150,
});

/* --------------------------- Search and rescue --------------------------- */
export const RESCUE = Object.freeze({
  ID: 'rescue',
  /** distance bands the tip can name, from home (km) */
  BANDS_KM: Object.freeze([Object.freeze([3, 5]), Object.freeze([4, 6])]),
  /** the party is never closer to home than this (m): out of sight from the start */
  MIN_HOME_DISTANCE_M: 2800,
  /** the tip names one of eight compass sectors; this is its full width (degrees) */
  SECTOR_WIDTH_DEG: 45,
  /** random probes spent looking for a place in the search area */
  PROBES: 500,
  /** how often the party is camped on a shore rather than adrift in a boat (0..1) */
  SHORE_CHANCE: 0.65,
  /* a shore camp: ground in this height band (m) with deep water close by */
  CAMP_MIN_HEIGHT_M: 1.2,
  CAMP_MAX_HEIGHT_M: 14,
  CAMP_WATER_MAX_M: 130,
  CAMP_PROBE_STEP_M: 15,
  CAMP_SPOKES: 12,
  /** the pickup point lies this far past the first deep water (m) */
  PICKUP_PAST_SHORE_M: 35,
  /* landable water next to the target: a clear circle and a straight lane (m) */
  LANDING_SEARCH_M: 420,
  LANDING_CLEAR_RADIUS_M: 110,
  LANDING_LANE_M: 650,
  LANDING_LANE_HALF_WIDTH_M: 40,
  LANDING_LANE_STEP_M: 50,
  LANDING_HEADINGS: 12,
  /** the straight taxi from the landing water to the pickup: half its width and its sampling step (m) */
  TAXI_LANE_HALF_WIDTH_M: 12,
  TAXI_LANE_STEP_M: 20,
  /** a drifting boat needs this much open water around it (m) */
  BOAT_CLEAR_RADIUS_M: 260,
  /** the boat drifts at this speed (m/s), at most this far (m): it stays well inside its clear water */
  BOAT_DRIFT_MS: 0.35,
  BOAT_DRIFT_MAX_M: 120,
  /** the target can be made out from this far (m) with a clear line of sight */
  SPOT_RANGE_SMOKE_M: 2300,
  SPOT_RANGE_BOAT_M: 1500,
  /** the line of sight is drawn to this height above the target (m): the top of the smoke, or the boat's flare */
  SMOKE_SIGHT_HEIGHT_M: 60,
  BOAT_SIGHT_HEIGHT_M: 12,
  LOS_STEP_M: 40,
  /** line of sight is checked this often (s) */
  SPOT_CHECK_S: 0.4,
  /** the pilot's eye is this far above plane.pos (m) */
  EYE_HEIGHT_M: 1.5,
  /** stop within this distance of the pickup point (m) */
  PICKUP_RADIUS_M: 60,
  /** the search is called off after this long (s); the objective warns from this much left (s) */
  TIME_LIMIT_S: 15 * 60,
  TIME_WARNING_S: 3 * 60,
  /** how often the tip is given from a named summit instead of home (0..1) */
  LANDMARK_CHANCE: 0.4,
  /** that summit: at least this high, this far from the target (m) */
  LANDMARK_MIN_HEIGHT_M: 160,
  LANDMARK_MAX_DISTANCE_M: 2600,
  LANDMARK_MIN_DISTANCE_M: 500,
  LANDMARK_PROBES: 40,
  /** a tip from a landmark names a band this wide (km) */
  LANDMARK_BAND_KM: 2,
  SUMMIT_STEP_M: 70,
  SUMMIT_STEPS: 30,
  /* scoring, out of 100: speed (full up to the par time, none at the slow time) and the landing */
  TIME_POINTS: 50,
  LANDING_POINTS: 50,
  PAR_TIME_S: 4 * 60,
  SLOW_TIME_S: 14 * 60,
  /** below this wind (kt) the tip calls the air calm */
  CALM_KT: 3,
});
