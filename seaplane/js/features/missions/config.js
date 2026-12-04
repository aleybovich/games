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
