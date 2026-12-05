// Tunables of the crash debrief (PLAN 1.6): what is recorded and the limits a crash is judged by.
// Units are in the names. Every limit says where it comes from: the physics (js/core/physics.js),
// the flight log's landing grade (js/features/flightlog/config.js, the same numbers on purpose:
// tests/unit/debrief-analysis.test.js checks they agree), the help text and Landing school.

/* ---- conversions (docs/ARCHITECTURE.md 3) ---- */
export const MS_TO_KT = 1.944;
export const MS_TO_FPM = 196.85;
export const M_TO_FT = 3.281;
export const RAD_TO_DEG = 180 / Math.PI;
/** Height of the aircraft's origin above the bottom of its floats (sim.plane.altFt uses the same). */
export const FLOAT_OFFSET_M = 2.2;

/* ---- recording ---- */
/** Simulation seconds between two samples of the flight. */
export const RECORD_EVERY_S = 0.25;
/** How far back the record reaches. */
export const RECORD_SPAN_S = 15;
/** Samples kept: the span plus room for the newest and a spare. */
export const RECORD_CAPACITY = Math.ceil(RECORD_SPAN_S / RECORD_EVERY_S) + 2;
/** Simulation time is a sum of 1/120 s steps: compare times with a little slack. */
export const TIME_EPS_S = 1e-6;
/** A touchdown this close before the crash (s) is the crash's own touchdown. */
export const SAME_MOMENT_S = 0.05;

/* ---- windows of the flight before the impact (seconds before it) ---- */
/** A stall warning this recent counts toward the crash. */
export const STALL_LOOKBACK_S = 8;
/** At least this much stall warning (s) before the impact: the wing really stalled. */
export const STALL_MIN_WARNING_S = 0.5;
/** Steep turns this recent count. */
export const BANK_LOOKBACK_S = 6;
/** The final approach: from this long before the impact ... */
export const APPROACH_FROM_S = 12;
/** ... to this long before it (the flare is left out). */
export const APPROACH_TO_S = 2;
/** At least this many samples make an approach worth judging. */
export const APPROACH_MIN_SAMPLES = 8;
/** Descent just before the impact, for flying into terrain. */
export const DESCENT_LOOKBACK_S = 5;
/** How far back the ground and the climb are compared, for flying into terrain. */
export const TERRAIN_LOOKBACK_S = 10;
/** The height above the ground shown for a terrain crash: this long before the impact. */
export const CLEARANCE_LOOKBACK_S = 5;

/* ---- landings (the flight log's landing grade) ---- */
/** Sink rate: firm from here (flight log SINK_FIRM_FPM): "keep it under 300". */
export const SINK_SAFE_FPM = 300;
/** The floats break above 4.2 m/s (physics.js: hard landing). */
export const SINK_BREAK_FPM = 827;
/** Nose attitude at touchdown: at least this much nose-up (flight log PITCH_FLAT_FREE_DEG). */
export const PITCH_SAFE_MIN_DEG = 2;
/** The physics digs the floats in below this pitch (physics.js: nose-down touchdown; flight log PITCH_FLAT_WORST_DEG). */
export const PITCH_DIG_IN_DEG = -5;
/** What the flight log recommends (PITCH_ADVICE). */
export const PITCH_ADVICE = 'about 5° nose-up';
/** Bank at touchdown: free up to this (flight log BANK_FREE_DEG) ... */
export const BANK_SAFE_DEG = 3;
/** ... and the flight log's worst (BANK_FREE_DEG + BANK_WORST_DEG - BANK_FREE_DEG). */
export const BANK_WORST_DEG = 15;
/** Airspeed at touchdown: free up to this (flight log SPEED_FREE_KT) ... */
export const SPEED_SAFE_KT = 68;
/** ... the flight log's worst (SPEED_WORST_KT). */
export const SPEED_WORST_KT = 95;
/** The help text: "Land at 60 kt with flaps 30". */
export const LANDING_SPEED_KT = 60;
export const LANDING_FLAPS = 2;
/** Landing school's glide: 4.5° at 63 kt, "about 500 ft/min". */
export const APPROACH_SINK_FPM = 500;
/** Twice that on final is steep: more than a flare can take out. */
export const STEEP_APPROACH_FPM = 1000;
/** Power at touchdown above this share of full power was left on (Landing school flares at idle). */
export const POWER_HIGH_SHARE = 0.5;
/** Power below this share while the airspeed runs down to the stall was too little (Landing school's final, slower than any cruise, takes 23%). */
export const SLOW_POWER_SHARE = 0.3;
/** A tailwind this strong is worth mentioning (flight log CROSSWIND_NOTABLE_KT). */
export const TAILWIND_NOTABLE_KT = 5;
/** Tailwind at which it counts fully. */
export const TAILWIND_WORST_KT = 15;

/* ---- in flight ---- */
/**
 * 1 g stall speed in kt by flap notch at REFERENCE_MASS_KG, from physics.js PHY: CLmax = CL0 + flap lift +
 * CLa x (15° - 1.2° per notch). It grows with the square root of the mass.
 */
export const STALL_KT_BY_FLAPS = [56, 52, 50];
export const REFERENCE_MASS_KG = 1900;
/** Airspeed advice after a stall: the help text's landing speed. */
export const STALL_ADVICE_KT = LANDING_SPEED_KT;
/** Bank beyond this is steep: the stall speed is up a fifth (1 / sqrt(cos 45°)). */
export const STEEP_BANK_DEG = 45;
/** Bank beyond this low over the ground or water (Scenic flight's comfort limit). */
export const LOW_TURN_BANK_DEG = 30;
/** Bank at which a steep turn counts fully: the most full stick commands (physics.js, 60°). */
export const BANK_SPIRAL_WORST_DEG = 60;
/** Sink at the impact from which a steep turn into the water was a spiral dive. */
export const SPIRAL_SINK_FPM = 1500;
/** Sink at the impact from which it was a dive, not a landing (well over twice the floats' limit). */
export const DIVE_SINK_FPM = 2000;
/** Nose attitude at the impact from which a fast arrival was a dive. */
export const DIVE_PITCH_DEG = -8;
/** Sink at which a dive counts fully. */
export const DIVE_WORST_FPM = 4000;
/** Ridge run puts its rings at least 75 m above the ground below them: room to spare over the hills. */
export const TERRAIN_CLEARANCE_FT = 250;
/** The ground rose at least this much (m) under the aircraft in the last seconds: rising ground. */
export const GROUND_RISE_NOTABLE_M = 30;
/** Descending at least this fast (ft/min) just before hitting the ground. */
export const DESCENT_NOTABLE_FPM = 300;
/** Below this (ft above the ground) a stall cannot be recovered from. */
export const STALL_RECOVERY_FT = 300;
/** A stall that began this low was a flare held too high (Landing school flares below 6 m). */
export const FLARE_HEIGHT_FT = 20;
/** Best glide with the engine out, flaps up, at REFERENCE_MASS_KG: 8.7:1 at 64 to 68 kt (PLAN 1.7, measured by
 *  tools/measure-idle-energy.mjs); the Dead stick mission tells the pilot 68 (missions config DEADSTICK.BEST_GLIDE_KT). */
export const BEST_GLIDE_KT = 68;
/** The glide ratio the Dead stick mission plans with: well below the best, for a headwind or a wide pattern (DEADSTICK.FAIR_GLIDE_RATIO). */
export const FAIR_GLIDE_RATIO = 6.3;
/** Maximum take-off mass when the aircraft service does not say (aircraft config MAX_TAKEOFF_MASS_KG). */
export const MAX_TAKEOFF_MASS_KG = 2310;

/* ---- on the water ---- */
/** The floats are wrecked on the ground or sea bed above 4.5 m/s (physics.js): "taxi under 8 kt". */
export const GROUNDING_SPEED_KT = 8;
/** Speed into a boat, ferry or whale at which it counts fully. */
export const COLLISION_WORST_KT = 30;

/* ---- weights of the contributing factors (0..1: how much they explain the crash) ---- */
export const WEIGHT = {
  flapsUp: 0.45,
  flapsHalf: 0.25,
  engineOut: 0.7,
  slowPower: 0.6,
  heavyBase: 0.35,
  heavyPerKg: 1 / 300,
  severityMax: 2,
};
/** Contributing factors shown at most, besides the main cause. */
export const MAX_CONTRIBUTING = 2;
/** A contributing factor must explain at least this much to be shown. */
export const MIN_CONTRIBUTING_WEIGHT = 0.15;

/* ---- targets: what the aircraft should have been doing (the "At impact" panel and "Next time") ---- */
/** Firm from SINK_SAFE_FPM, hard from here (flight log SINK_HARD_FPM): a sink between the two is marginal. */
export const SINK_HARD_FPM = 550;
/** Nose attitude at touchdown: free up to this much nose-up (flight log PITCH_HIGH_FREE_DEG) ... */
export const PITCH_SAFE_MAX_DEG = 11;
/** ... and the flight log's worst (PITCH_HIGH_WORST_DEG): the tail of the floats digs in. */
export const PITCH_HIGH_WORST_DEG = 17;
/** The nose-up attitude to flare to: the flight log's PITCH_ADVICE as a number. */
export const PITCH_FLARE_DEG = 5;
/** Sideways speed over the water at touchdown: free up to this (flight log DRIFT_FREE_KT) ... */
export const DRIFT_SAFE_KT = 3;
/** ... and the flight log's worst (DRIFT_WORST_KT). */
export const DRIFT_WORST_KT = 14;
/** Touchdown airspeed: the help text's 60 kt with flaps 30, give or take this much; scaled with the mass like the stall. */
export const TOUCHDOWN_BAND_KT = 5;
/** Landing school's final: 63 kt with flaps 30 down its 4.5° glide path (school/config.js SPEEDS.APPROACH_KT) ... */
export const APPROACH_SPEED_KT = 63;
/** ... at about this share of full power (school/config.js AUTOPILOT.POWER_APPROACH) ... */
export const APPROACH_POWER_SHARE = 0.23;
/** ... set up from circuit height: flaps 15 abeam the touchdown point at 800 ft (school/config.js CIRCUIT.HEIGHT_M). */
export const FINAL_START_FT = 800;
/** Landing school: flaps 15 below this airspeed ... */
export const FLAPS_15_BELOW_KT = 82;
/** ... and flaps 30 below this one. */
export const FLAPS_30_BELOW_KT = 74;
/** A little power in the flare is fine (Landing school's approach power, rounded up); POWER_HIGH_SHARE is too much. */
export const POWER_FLARE_SHARE = 0.25;
/** The slowest speed to fly: never below the stall plus this (the trim's slowest hands-off speed is stall + 5 kt, PLAN 1.7). */
export const STALL_MARGIN_KT = 5;
/** Climb speed: about 1,100 ft/min at 70 kt at REFERENCE_MASS_KG, full power (PLAN 1.7). */
export const CLIMB_SPEED_KT = 70;
export const CLIMB_RATE_FPM = 1100;
/** Cruise: about 84 kt (missions config DEADSTICK.CRUISE_SPEED_MS 43 m/s) to the take-off trim's 90 kt hands-off (PLAN 1.7). */
export const CRUISE_SPEED_TEXT = '85 to 90 kt';
/** Full power level flight tops out at about 117 kt (PLAN 1.7): any faster and the aircraft is diving. */
export const MAX_LEVEL_SPEED_KT = 117;
/** Past that by this much counts fully as too fast in flight. */
export const OVERSPEED_WORST_KT = 30;
/** Nose attitude in flight: above this it is climbing steeply toward the stall ... */
export const NOSE_HIGH_DEG = 12;
/** ... at the wing's stalling angle (physics.js PHY.aStall, 15°) it counts fully. */
export const NOSE_HIGH_WORST_DEG = 15;
/** In flight a descent over this (ft/min) is steep (STEEP_APPROACH_FPM); a sink over DIVE_SINK_FPM is a dive. */
export const FLIGHT_SINK_SAFE_FPM = APPROACH_SINK_FPM;
/** Wind over this (kt) pushes a floatplane at idle downwind (ARCHITECTURE 10: WATER_WIND in physics.js, about 12 kt). */
export const WATER_WIND_PUSH_KT = 12;
/** A target missed by less than this share of the way to the worst (severity, findings-model.js) is marginal, not bad. */
export const MARGINAL_SEVERITY = 0.5;

/* ---- what happened: the key moments of the last seconds ---- */
/** The timeline looks this far back from the impact. */
export const TIMELINE_SPAN_S = 12;
/** Two moments at least this far apart (s), so the timeline does not repeat itself. */
export const TIMELINE_MIN_GAP_S = 1;
/** The flare or level-off is looked for this close to the impact (s). */
export const FLARE_LOOKBACK_S = 4;
/** A change counts when it is at least this big: sink (ft/min), airspeed (kt), bank (degrees), power (share). */
export const CHANGE_SINK_FPM = 400;
export const CHANGE_SPEED_KT = 8;
export const CHANGE_BANK_DEG = 20;
export const CHANGE_POWER_SHARE = 0.35;
/** The sink came down by at least this much (ft/min) before the impact: a flare or level-off. */
export const FLARE_SINK_DROP_FPM = 300;
/** Sinks and climbs smaller than this (ft/min) are "level" in the timeline. */
export const LEVEL_FPM = 150;
/** Banks smaller than this are not mentioned in the timeline (degrees). */
export const TIMELINE_BANK_DEG = 15;

/* ---- how to do it next time ---- */
/** Faster than the approach speed plus this on final is a go-around (Landing school coaches from 7 kt fast, school/config.js COACH.FAST_KT). */
export const APPROACH_FAST_MARGIN_KT = 10;
/** Check the approach at this height and go around when it is not right: the usual stabilised-approach gate. */
export const GO_AROUND_GATE_FT = 300;
/** Heavier than the reference by more than this (kg): the advice says the speeds and the climb change. */
export const HEAVY_NOTE_KG = 100;
/** Take-off trim flies about this fast hands-off, clean (PLAN 1.7). */
export const TAKEOFF_TRIM_KT = 90;
