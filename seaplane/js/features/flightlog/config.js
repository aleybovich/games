// Tunables of the flight log: how a landing is graded, what is logged, how much is kept.
// Units are in the names.

/* ---- conversions (docs/ARCHITECTURE.md 3) ---- */
export const MS_TO_FPM = 196.85;
export const MS_TO_KT = 1.944;
export const RAD_TO_DEG = 180 / Math.PI;
export const M_TO_FT = 3.281;

/* ---- landing grade: each factor costs points between a "free" and a "worst" value ---- */
export const PERFECT_SCORE = 100;

/** Sink rate at touchdown. The floats break at about 830 ft/min. */
export const SINK_FREE_FPM = 150;
export const SINK_WORST_FPM = 800;
export const SINK_MAX_POINTS = 45;
/** From here on a touchdown is called firm, then hard. */
export const SINK_FIRM_FPM = 300;
export const SINK_HARD_FPM = 550;

/** Nose attitude at touchdown. Floats want the heels first: a few degrees nose-up. */
export const PITCH_FLAT_FREE_DEG = 2;
export const PITCH_FLAT_WORST_DEG = -5;
export const PITCH_FLAT_MAX_POINTS = 30;
export const PITCH_HIGH_FREE_DEG = 11;
export const PITCH_HIGH_WORST_DEG = 17;
export const PITCH_HIGH_MAX_POINTS = 12;
/** The attitude the feedback recommends. */
export const PITCH_ADVICE = 'about 5° nose-up';

/** Bank at touchdown: one float digs in first. */
export const BANK_FREE_DEG = 3;
export const BANK_WORST_DEG = 15;
export const BANK_MAX_POINTS = 20;

/** Airspeed at touchdown: a fast touchdown skips and takes a long time to stop. */
export const SPEED_FREE_KT = 68;
export const SPEED_WORST_KT = 95;
export const SPEED_MAX_POINTS = 15;

/** Sideways speed over the water at touchdown. */
export const DRIFT_FREE_KT = 3;
export const DRIFT_WORST_KT = 14;
export const DRIFT_MAX_POINTS = 15;

/** Each bounce costs this much, up to the maximum. */
export const BOUNCE_POINTS = 10;
export const BOUNCE_MAX_POINTS = 30;

/** A crosswind widens the free band for bank and drift: degrees and knots per knot of crosswind. */
export const CROSSWIND_BANK_ALLOWANCE_DEG_PER_KT = 0.3;
export const CROSSWIND_DRIFT_ALLOWANCE_KT_PER_KT = 0.25;
export const CROSSWIND_ALLOWANCE_MAX_KT = 15;
/** From this crosswind on the feedback mentions it. */
export const CROSSWIND_NOTABLE_KT = 5;

/** Lowest score for each letter, best first. Anything below the last one, and every crash, is an F. */
export const GRADE_STEPS = [
  { grade: 'A', minScore: 90 },
  { grade: 'B', minScore: 75 },
  { grade: 'C', minScore: 60 },
  { grade: 'D', minScore: 40 },
];
export const FAIL_GRADE = 'F';
/** A landing this good with this little sink is a "greaser". */
export const GREASER_MAX_SINK_FPM = 120;

/* ---- following a landing after the touchdown ---- */
/** The landing is over once the floats have stayed on the water this long. */
export const SETTLE_S = 2;
/** Leaving the water for at least this long counts as a bounce (wave skips are shorter). */
export const BOUNCE_MIN_AIR_S = 0.3;
/** Airborne again for this long: not a bounce any more but a touch-and-go. */
export const GO_AROUND_S = 5;

/* ---- showing the grade ---- */
export const GRADE_BANNER_S = 4.5;
/** Tasks that coach or rate the landing themselves (Landing school's two lessons): the grade is logged but not put on the screen. */
export const QUIET_TASK_IDS = ['school', 'school-fly'];

/* ---- logbook ---- */
export const STORE_KEY = 'flightlog';
export const STORE_VERSION = 1;
/** Entries kept (the totals stay exact however many are dropped). */
export const MAX_ENTRIES = 200;
/** Entries shown in the Logbook tab. */
export const SHOWN_ENTRIES = 60;
/** A flight cut short by a restart is logged only when it lasted this long. */
export const MIN_ABANDONED_FLIGHT_S = 30;
/**
 * Tasks whose failure is not worth a line of its own (the crash is already in the flight entry): free
 * flight, and work (the work mode logs the job lost itself).
 */
export const UNLOGGED_FAIL_TASK_IDS = ['free', 'career'];
export const MENU_SECTION_ID = 'logbook';
