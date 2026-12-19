// Tunables of the wind feature. Units are in the names: KT knots, MS metres per second,
// M metres, S seconds, DEG degrees. Wind directions are "from" (as a pilot says them),
// clockwise from north; vectors are where the air goes (docs/ARCHITECTURE.md section 3).

export const KT_PER_MS = 1.944;

/* ---- the settings: Wind is Off / Easy / Real, Waves is Easy / Real ---- */
export const LEVEL_OFF = 'off';
export const LEVEL_EASY = 'easy';
export const LEVEL_REAL = 'real';
export const DEFAULT_LEVEL = LEVEL_OFF; // wind
export const DEFAULT_WAVES_LEVEL = LEVEL_EASY; // the original swell
export const LEVEL_OPTIONS = [
  { value: LEVEL_OFF, label: 'Off' },
  { value: LEVEL_EASY, label: 'Easy' },
  { value: LEVEL_REAL, label: 'Real' },
];
export const WAVES_OPTIONS = [
  { value: LEVEL_EASY, label: 'Easy' },
  { value: LEVEL_REAL, label: 'Real' },
];

/** Below this mean speed the air counts as calm (glassy water, "Calm" in the read-out). */
export const CALM_BELOW_KT = 2;

/* ---- conditions rolled for each flight ----
   A level is a list of bands. A flight picks one band with probability `weight` (weights of
   a level add up to 1), then a mean speed uniformly inside the band and a direction anywhere
   on the compass.
     gustFractionMin/Max  gusts and lulls reach this fraction of the mean speed above and below it
     shiftDeg             the mean direction wanders this far to either side during a long flight
     speedDriftFraction   the mean speed wanders by this fraction during a long flight */
export const LEVEL_BANDS = {
  [LEVEL_EASY]: [
    { name: 'light', weight: 1, minKt: 1, maxKt: 8, gustFractionMin: 0.08, gustFractionMax: 0.18, shiftDeg: 8, speedDriftFraction: 0.1 },
  ],
  // "Real" is the full, realistic range, not "always strong": one flight in five is a dead calm,
  // one in four a strong, gusty day.
  [LEVEL_REAL]: [
    { name: 'calm', weight: 0.2, minKt: 0, maxKt: 1.5, gustFractionMin: 0, gustFractionMax: 0, shiftDeg: 0, speedDriftFraction: 0 },
    { name: 'light', weight: 0.25, minKt: 4, maxKt: 9, gustFractionMin: 0.12, gustFractionMax: 0.25, shiftDeg: 12, speedDriftFraction: 0.15 },
    { name: 'moderate', weight: 0.3, minKt: 10, maxKt: 16, gustFractionMin: 0.18, gustFractionMax: 0.3, shiftDeg: 18, speedDriftFraction: 0.15 },
    { name: 'strong', weight: 0.25, minKt: 17, maxKt: 22, gustFractionMin: 0.2, gustFractionMax: 0.32, shiftDeg: 25, speedDriftFraction: 0.12 },
  ],
};

/** How strongly terrain bends the wind (lift, sink, lee turbulence), per level. */
export const LEVEL_TERRAIN_SCALE = {
  [LEVEL_OFF]: 0,
  [LEVEL_EASY]: 0.4,
  [LEVEL_REAL]: 1,
};

/* ---- slow drift of the mean wind during a flight ---- */
export const DRIFT = {
  periodS: 240, // the mean wanders from one value to the next in about this time
  easeInS: 60, // no drift at the moment of the forecast; it fades in over this time
};

/* ---- gusts: smooth noise that travels with the wind ---- */
export const GUST = {
  lengthM: 120, // size of a gust cell along the wind
  widthM: 150, // and across it
  evolveS: 20, // a cell changes shape in about this time, so gusts come and go even in a calm
  detailGain: 0.5, // strength of the second, half-size layer of cells
  veerDegPerGustFraction: 40, // a day with 30% gusts swings 12 degrees to either side in them
  maxOverrideFraction: 1, // an override may ask for gusts up to this fraction of the mean
};

/* ---- the forecast a pilot is given in Real ---- */
export const FORECAST = {
  speedStepKt: 5, // speeds are given as a band this wide: "10-15 kt"
  compassPoints: 8, // directions are given to the nearest of this many points: N, NE, E ...
  gustyAboveKt: 6, // gusts this far above the mean are worth mentioning
};

/* ---- HUD read-out ---- */
export const READOUT = {
  refreshS: 0.5, // the chip is recomputed this often
  smoothingS: 2, // the live speed is averaged over about this time so the digits do not flicker
  arrowMinTurnDeg: 2, // the arrow follows the nose every frame, but is turned on the page only when it is off by this much
};

/* ---- terrain: shelter ----
   The surface shelter rule, shared with the water rendering so that the calm patches seen
   on the water are the ones the aircraft feels. Look upwind from a point at each of
   distancesM; at every probe take the terrain height, counted from sea level and capped at
   heightCapM, and divide it by the probe distance. The largest of these ratios, passed
   through smoothstep(ratioOpen, ratioCalm), is the shelter factor: 0 open water, 1 full lee.
   (sim.world.shelterAt, when the core provides it, follows the same rule and is used instead.) */
export const SHELTER_RULE = Object.freeze({
  distancesM: Object.freeze([60, 150, 350, 700, 1200]),
  heightCapM: 8,
  ratioOpen: 0.002,
  ratioCalm: 0.025,
});

/* ---- terrain: what high ground does to the wind ---- */
export const TERRAIN = {
  shelterMaxReduction: 0.7, // in a full lee the wind at the surface drops by this fraction
  shelterFullBelowM: 10, // shelter is complete up to this height above the surface
  shelterGoneAboveM: 60, // and has faded out at this height
  slopeProbesM: [150, 450], // the slope along the wind is measured over these distances either side
  slopeLimit: 0.5, // slopes steeper than this (rise over run) count as this
  liftPerSlope: 0.7, // vertical air speed per unit of slope, as a fraction of the wind speed
  liftBuildUpM: 30, // no vertical wind at the surface; it builds up over this height above the ground
  liftDecayM: 300, // and dies away with this scale height above the ground
  leeTurbulenceFraction: 0.3, // gusts added in the lee of a steep ridge, as a fraction of the wind speed
};

/* ---- terrain: sampling budget for the aircraft's sampler ----
   Looking at the terrain costs about ten height samples. The aircraft's sampler does it this
   often and blends between two looks, instead of on each of the 120 steps a second. */
export const TERRAIN_BUDGET = {
  refreshS: 0.1, // a new look at the terrain this often (simulation time)
  jumpM: 200, // a move this large between two looks (a reset) starts afresh instead of blending
};

/* ---- sea state (the Waves setting) ----
   Fields are those of sim.env.sea: swellScale multiplies the swell height (1 = the original
   sea), chop is the strength of the small ripples (1 = original), whitecaps is 0..1. */
export const SEA = {
  // what the core starts with, and what Waves: Easy keeps whatever the wind does
  original: Object.freeze({ swellScale: 1, chop: 1, whitecaps: 0, windDirX: 0, windDirZ: 0 }),
  // Waves: Real follows the mean wind speed. [knots, value] points, joined by straight lines.
  // Tuned so that a pilot reads the wind band off the water (PLAN 1.1; look-book presets wind-calm .. wind-strong):
  //   calm 0-3 kt      glassy with a little ripple           chop 0.1-0.3, no whitecaps
  //   light 4-10 kt    ripples, no whitecaps                 chop 0.4-1.1
  //   moderate 11-16   small waves, scattered whitecaps      whitecaps 0.1-0.35
  //   fresh 17-21      many whitecaps, streaks along the wind whitecaps 0.45-0.7 (the shader blows foam into streaks from 0.45)
  //   strong 22+       foam everywhere                       whitecaps 0.75-1
  // Chop never goes below 0.1: on High a perfectly flat sea mirrors the sun as a hard white disc.
  swellScaleByKt: [[0, 0.2], [5, 0.55], [10, 1], [16, 1.4], [22, 1.75], [30, 2]],
  chopByKt: [[0, 0.1], [3, 0.3], [6, 0.75], [10, 1.1], [16, 1.45], [22, 1.75], [30, 2]],
  whitecapsByKt: [[10, 0], [11, 0.1], [16, 0.35], [21, 0.7], [26, 1]],
  settleS: 25, // the sea takes about this long to follow a change of the wind
  // Waves: Real with the wind off rolls the sea of the day as the wind that would raise it.
  // Bands as for the wind: pick one by weight, then a speed inside it.
  rollBands: [
    { name: 'flat', weight: 0.25, minKt: 0, maxKt: 2 },
    { name: 'slight', weight: 0.45, minKt: 3, maxKt: 9 },
    { name: 'moderate', weight: 0.3, minKt: 10, maxKt: 16 },
  ],
};

/* ---- windsock ---- */
export const WINDSOCK = {
  segments: 5, // alternating orange and white bands
  ktPerSegment: 3, // each band fills with another 3 kt of wind: the whole sock stands out at 15 kt
  // the cloth, one tube from the hoop to the tail (windsock-cloth-model.js)
  cloth: {
    ringsPerBand: 10, // rings across each band (the tube bends between them)
    sides: 18, // points round each ring
    fillSpanM: 3, // the stretch of cloth between full and limp
    fillPower: 0.75, // the first knots fill it most: how far the wind reaches into the sock goes as speed ** fillPower
    hangDeg: 88, // limp cloth hangs this far below the horizontal
    lightDroopDeg: 40, // the filled cloth points this far down in the lightest wind, level in a full one
    settlePerM: 2.2, // how quickly along the cloth it turns toward where it wants to point
    maxBendPerM: 1.7, // rad/m: the tightest curve the cloth takes
    holdM: 1.8, // the hoop holds the cloth round this far beyond it (and lets it go flat gradually)
    collapsePerM: 0.48, // how quickly a limp tube flattens along its length at most (half height per metre)
    seamSlipShare: 0.2, // the lower seam goes on by at least this share of the step (it bunches, never folds back)
    limpThickShare: 0.48, // a limp tube's half height in its bend, as a share of its round radius
    limpWidthShare: 0.82, // and its half width
    wrinkleShare: 0.2, // limp cloth's outline ripples by this share in soft folds
    folds: 5, // round the tube
    foldTwistPerM: 1.1, // rad/m: the folds wander along it
    swayM: 0.22, // the tail sways sideways this far (a wave running down the cloth)
    calmSwayShare: 0.25, // a share of that in still air
    swayPerS: 6.5, // rad/s
    swayWaveM: 4.5, // the length of the wave along the cloth
  },
  flutterDeg: 4, // the sock wags this far in a wind that fills it
  flutterPerS: 9, // rad/s
  lengthM: 6,
  mouthRadiusM: 0.8,
  tailRadiusM: 0.36,
  postHeightM: 9,
  floatSizeM: 3.6, // edge of the square pontoon it stands on
  sampleEveryS: 0.25, // the wind at the sock is looked up this often
  swingS: 0.8, // and the sock follows it with this time constant
  aheadOfStartM: 50, // where the sock at the start floats: ahead of the aircraft
  rightOfStartM: 24, // and to its right, out of the take-off path
};
