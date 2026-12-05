// Tunables of Landing school (docs/ARCHITECTURE.md 4.19). Units are in the names or the comments.
// Speeds are in knots, heights and distances in metres unless a name says otherwise; angles in degrees.

export const UNITS = Object.freeze({
  KT_PER_MS: 1.944,
  FT_PER_M: 3.281,
  FPM_PER_MS: 196.85,
  /** plane.pos.y is this far above the water when the floats touch it (m) */
  FLOAT_DEPTH_M: 2.2,
  GRAVITY_MS2: 9.81,
});

/** The two lessons: one card each in the Missions list. */
export const TASKS = Object.freeze({
  WATCH_ID: 'school',
  GUIDED_ID: 'school-fly',
  /** the Missions list shows the lesson right after this task */
  LISTED_AFTER: 'free',
});

/** The circuit (traffic pattern), in a frame around the touchdown point: along the landing direction, across toward the circuit side. */
export const CIRCUIT = Object.freeze({
  /** circuit height: 800 ft */
  HEIGHT_M: 244,
  /** the downwind leg runs this far to the side of the landing lane */
  WIDTH_M: 1100,
  /** the base leg is this far before the touchdown point: the length of the final */
  FINAL_M: 1500,
  /** the crosswind turn is this far past the touchdown point */
  UPWIND_M: 1000,
  /** the take-off run starts this far before the touchdown point, on the same lane */
  TAKEOFF_BACK_M: 450,
  /** the glide path on final, from the touchdown point: 4.5° is about 500 ft/min at 63 kt */
  GLIDE_DEG: 4.5,
  /** the level-off begins this far below circuit height at least (m) ... */
  LEVEL_LEAD_M: 12,
  /** ... or earlier, when climbing fast: as far as easing the climb at AUTOPILOT.VS_SLEW_MS2 takes, times this */
  LEVEL_LEAD_FACTOR: 1,
});

/** The speeds the lesson flies (kt), the flap notches (0, 1 = 15°, 2 = 30°) and when they come out. */
export const SPEEDS = Object.freeze({
  ROTATE_KT: 55,
  /** the climb after take-off with flaps 15 ... */
  CLIMB_KT: 70,
  /** ... and clean, from FLAPS_UP_M: the nose stays below 12° (the debrief's NOSE_HIGH_DEG) */
  CLIMB_CLEAN_KT: 80,
  DOWNWIND_KT: 80,
  /** after abeam, flaps 15, coming down */
  DESCENT_KT: 70,
  /** base and final with flaps 30 */
  APPROACH_KT: 63,
  /** flaps 15 only below this airspeed (the debrief's FLAPS_15_BELOW_KT) */
  FLAPS_15_BELOW_KT: 82,
  /** flaps 30 only below this airspeed (the debrief's FLAPS_30_BELOW_KT) */
  FLAPS_30_BELOW_KT: 74,
  /** the stall with flaps 0, 15, 30 at the standard mass (the debrief's stall speeds) */
  STALL_KT_BY_FLAPS: Object.freeze([56, 52, 50]),
  /** the slowest the lesson lets anyone fly without a warning: the stall plus this */
  STALL_MARGIN_KT: 5,
});

/** Heights at which things happen (m above the water). */
export const HEIGHTS = Object.freeze({
  /** the take-off is over (climb phase) above this */
  AIRBORNE_M: 8,
  /** flaps up in the climb above this (200 ft) */
  FLAPS_UP_M: 60,
  /** flare below this (20 ft, the debrief's FLARE_HEIGHT_FT) */
  FLARE_M: 6,
});

/** The phase machine (phase-model.js). */
export const PHASES = Object.freeze({
  /** flaps out before the power goes in, at least this long (s) */
  PREPARE_S: 3,
  /** a go-around when still this high (m) ... */
  GO_AROUND_HEIGHT_M: 15,
  /** ... this far past the touchdown point (m) */
  GO_AROUND_PAST_M: 200,
  /** ... or this far off the centreline late on final (m) */
  GO_AROUND_OFF_LINE_M: 160,
  /** ... within this distance of the touchdown point (m) */
  GO_AROUND_LATE_M: 400,
  /** a go-around climbs this long before it counts as a climb again (s) */
  GO_AROUND_S: 6,
  /** stopped on the water: ground speed below this (m/s) */
  STOPPED_MS: 2,
  /** the rollout is over only after this long on the water (s) */
  ROLLOUT_MIN_S: 3,
  /** back to the flare when the floats leave the water again for this long (s) */
  BOUNCE_AIR_S: 0.6,
  /** the bank the turns are planned with (degrees): the turn anticipation comes from it ... */
  TURN_BANK_DEG: 25,
  /** ... plus this many seconds of flight for rolling in */
  TURN_ROLL_IN_S: 4,
  /** a leg counts as joined when the track is this close to it (degrees) */
  ON_TRACK_DEG: 12,
  /** ... and the aircraft this close to its line (m) */
  ON_LINE_M: 40,
  /** "lined up" on final: this close to the centreline (m) */
  LINED_UP_M: 15,
});

/** The autopilot (autopilot-model.js): gains of the control laws, limits, and smoothing. */
export const AUTOPILOT = Object.freeze({
  /** the most bank in the circuit, and on final (degrees) */
  BANK_MAX_DEG: 25,
  BANK_MAX_FINAL_DEG: 15,
  /** bank per degree of heading error */
  BANK_PER_HEADING_DEG: 2,
  /** the bank command moves at most this fast (degrees per second): smooth roll-in */
  BANK_RATE_DEG_S: 12,
  /** full roll input commands this bank (physics.js: rc * 60°) */
  ROLL_FULL_BANK_DEG: 60,
  /** intercepting a leg: degrees of track per metre off it, and at most this many degrees */
  INTERCEPT_DEG_PER_M: 0.15,
  INTERCEPT_MAX_DEG: 30,
  /** on final: tighter */
  INTERCEPT_FINAL_DEG_PER_M: 0.3,
  INTERCEPT_FINAL_MAX_DEG: 25,
  /** water steering: rudder per degree of heading error */
  WATER_YAW_PER_DEG: 0.06,

  /** pitch attitude hold (on the water, rotation): input per radian of attitude error, and the most input */
  ATTITUDE_GAIN: 3,
  ATTITUDE_INPUT_MAX: 0.5,
  /** attitude on the take-off run and at rotation (degrees nose-up) */
  RUN_ATTITUDE_DEG: 2,
  ROTATE_ATTITUDE_DEG: 8,
  /** the climb: attitude for the climb speed, plus this per knot too fast, within these limits */
  CLIMB_ATTITUDE_DEG: 10,
  CLIMB_ATTITUDE_PER_KT: 0.6,
  CLIMB_ATTITUDE_MIN_DEG: 0,
  CLIMB_ATTITUDE_MAX_DEG: 15,
  /** ... the speed error is integrated at this rate (degrees per knot-second), up to this much */
  CLIMB_ATTITUDE_I: 0.08,
  CLIMB_ATTITUDE_I_MAX_DEG: 8,
  /** ... and the attitude itself is held without a standing error: its error integrated (input per radian-second) */
  ATTITUDE_I: 1.2,
  ATTITUDE_I_MAX: 0.4,

  /** vertical path: vertical speed per metre off the target height (m/s per m), at most this much (m/s) */
  PATH_VS_PER_M: 0.12,
  PATH_VS_MAX_MS: 2.2,
  /** the vertical speed aimed for changes at most this fast (m/s per s): a gentle level-off and push-over */
  VS_SLEW_MS2: 0.4,
  /** input per m/s of vertical speed error, its integral (per m/s s), the integral's limit, pitch-rate damping */
  VS_GAIN: 0.14,
  VS_I: 0.04,
  VS_I_MAX: 0.25,
  PITCH_DAMPING: 0.5,
  PITCH_INPUT_MAX: 0.55,

  /** the flare: aim for a sink of FLARE_VS_MS plus FLARE_VS_PER_M per metre of height, no more than this nose-up;
   *  the stick only comes back in the flare, never forward (no push toward the water) */
  FLARE_VS_MS: -0.35,
  FLARE_VS_PER_M: -0.2,
  /** input per m/s of vertical speed error in the flare: quicker than on a path */
  FLARE_VS_GAIN: 0.5,
  FLARE_ATTITUDE_MAX_DEG: 9,
  /** ... and the nose comes up to at least this in the flare (the debrief's 5° touchdown attitude, less a little) */
  FLARE_ATTITUDE_MIN_DEG: 2,
  /** on the water after the touchdown: the stick held back this much, so the floats' bows stay up */
  ROLLOUT_STICK: 0.5,

  /** speed by power: throttle per knot, integral per knot-second and its limit */
  POWER_PER_KT: 0.035,
  /** ... and per knot per second the speed is changing: power before the speed is gone */
  POWER_PER_KT_S: 0.05,
  /** the speed's rate of change is smoothed over this long (s) */
  SPEED_RATE_SMOOTH_S: 0.8,
  POWER_I: 0.006,
  POWER_I_MAX: 0.3,
  POWER_MIN: 0.03,
  /** the throttle moves at most this fast (share per second): no jabs */
  THROTTLE_RATE_S: 0.2,
  /** power that holds the speed in each situation at the standard mass (feed-forward) */
  POWER_LEVEL: 0.47,
  POWER_DESCENT: 0.3,
  POWER_APPROACH: 0.23,
  /** a little power through the flare, so it does not sink onto the water as the speed bleeds off, idle from
   *  FLARE_IDLE_M above the water (the debrief counts up to 25% as fine) */
  POWER_FLARE: 0.15,
  FLARE_IDLE_M: 0.3,
});

/** The messages: one line at a time, sized to be read (caption-model.js). Seconds of simulated time. */
export const CAPTION = Object.freeze({
  /** a message shows at least this long ... */
  MIN_S: 2.6,
  /** ... plus this per character, up to MAX_S */
  PER_CHAR_S: 0.05,
  MAX_S: 6,
  /** a message waiting in the queue may cut the one showing short, but not before this */
  READ_S: 2.2,
  /** messages kept waiting at most */
  QUEUE_MAX: 3,
});

/** Coaching in Guided (coach-model.js): when a correction is worth saying, and how often. */
export const COACH = Object.freeze({
  /** a fault must last this long before it is mentioned (s) */
  HOLD_S: 1.5,
  /** quiet time between a message going and the next correction (s), by chattiness */
  GAP_S: Object.freeze({ full: 2.5, light: 7 }),
  /** the same correction is not repeated within this (s), by chattiness */
  REPEAT_S: Object.freeze({ full: 10, light: 22 }),
  /** speed: too fast above the target plus this, too slow below it less this (kt) */
  FAST_KT: 7,
  SLOW_KT: 5,
  /** height: too low and too high against the target (m) */
  LOW_M: 15,
  HIGH_M: 20,
  /** steep turn (degrees of bank) */
  BANK_STEEP_DEG: 40,
  /** off the centreline on final (m) */
  OFF_LINE_M: 22,
  /** off the leg's track (degrees), after the phase has run this long (s) */
  OFF_TRACK_DEG: 20,
  TRACK_GRACE_S: 8,
  /** power that counts as full, and as idle */
  FULL_POWER: 0.9,
  IDLE_POWER: 0.15,
});

/** Where to hold the lesson: a lane of open water with a circuit clear of the terrain (site-model.js). */
export const SITE = Object.freeze({
  /** looked for in this ring around home (m) */
  SEARCH_MIN_M: 500,
  SEARCH_MAX_M: 5000,
  /** touchdown points tried */
  CANDIDATES: 90,
  /** landing directions tried per point (evenly round, starting into the wind) */
  DIRECTIONS: 24,
  /** with a wind, only directions this close to straight into it */
  INTO_WIND_MAX_DEG: 30,
  /** the wind is calm below this (kt): any direction */
  CALM_KT: 3,
  /** the lane: deep water from the take-off start to this far past the touchdown point (m) ... */
  LANE_PAST_M: 650,
  /** ... this wide either side of the centreline (m) ... */
  LANE_HALF_WIDTH_M: 45,
  /** ... sampled every this many metres, and at least this deep (m) */
  LANE_STEP_M: 50,
  LANE_DEPTH_M: 2.5,
  /** the flight path clears the ground by this much (m) ... */
  CLEARANCE_M: 60,
  /** ... also this far either side of it (m) ... */
  SWATH_M: 300,
  /** ... sampled every this many metres along it */
  PATH_STEP_M: 120,
  /** the climb is planned at this gradient (height per distance; it really climbs about 1:10) */
  CLIMB_GRADIENT: 0.07,
  /** fallback when nothing is found: open water this far ahead of home, landing north (m) */
  FALLBACK_AHEAD_M: 900,
});

/** Settings (rule 11): how chatty the coaching is. */
export const SETTINGS = Object.freeze({
  COACHING_ID: 'school-coaching',
  COACHING_DEFAULT: 'full',
});

/** The in-world markers: buoys at the touchdown point, gates down the glide path on final. */
export const MARKERS = Object.freeze({
  /** buoy pairs from this far before the touchdown point, every BUOY_STEP_M, BUOY_PAIRS of them (m) */
  BUOY_FIRST_M: -60,
  BUOY_STEP_M: 60,
  BUOY_PAIRS: 6,
  BUOY_HALF_SPACING_M: 28,
  BUOY_SCALE: 1.3,
  /** gates on final, this far before the touchdown point (m) */
  GATE_DISTANCES_M: Object.freeze([1200, 850, 550, 300]),
  GATE_WIDTH_M: 46,
  GATE_HEIGHT_M: 22,
});
