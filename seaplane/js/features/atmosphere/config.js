// Tunables of the atmosphere feature (time of day and weather). Units are in the names:
// H hours on the 24-hour game clock, MIN minutes, S seconds, M metres. Colours are linear
// { r, g, b } as sim.env takes them (docs/ARCHITECTURE.md 4.4). "Sun height" is the y of the
// unit vector toward the sun: the sine of its elevation (0 on the horizon, negative below).

/* ---- the settings ---- */
export const TIME_CYCLE = 'cycle';
export const DEFAULT_TIME = 'midday'; // the picture the game always had
export const TIME_OPTIONS = [
  { value: 'morning', label: 'Morning' },
  { value: 'midday', label: 'Midday' },
  { value: 'golden', label: 'Golden' },
  { value: 'dusk', label: 'Dusk' },
  { value: 'night', label: 'Night' },
  { value: TIME_CYCLE, label: 'Cycle' },
];
/** Where the clock stands for each fixed choice of the Time of day setting. */
export const TIME_HOURS = {
  morning: 8.5, // sun 15 degrees up in the east-north-east
  midday: 12, // exactly the core's default sun
  golden: 17, // sun 8 degrees up
  dusk: 18.5, // the sun is setting: afterglow, windows and boat lights lit
  night: 22, // moonlight
};

/** Day length setting: real minutes for 24 game hours (the night goes by faster, see CLOCK). */
export const DEFAULT_DAY_LENGTH_MIN = 60;
export const DAY_LENGTH_OPTIONS = [
  { value: 30, label: '30 min' },
  { value: 60, label: '1 h' },
  { value: 180, label: '3 h' },
];

export const WEATHER_CLEAR = 'clear';
export const WEATHER_CHANGING = 'changing';
export const DEFAULT_WEATHER = WEATHER_CLEAR;
export const WEATHER_KINDS = ['clear', 'haze', 'overcast', 'fog'];
export const WEATHER_LABELS = { clear: 'Clear', haze: 'Haze', overcast: 'Overcast', fog: 'Fog' };
export const WEATHER_OPTIONS = [
  { value: 'clear', label: 'Clear' },
  { value: 'haze', label: 'Haze' },
  { value: 'overcast', label: 'Overcast' },
  { value: 'fog', label: 'Fog' },
  { value: WEATHER_CHANGING, label: 'Changing' },
];

/* ---- the sun's path ----
   The sun travels a tilted circle, as it does in the sky. The circle is turned and tilted so
   that at noon the sun stands exactly where the core's default sun does (the Midday setting is
   the original picture), and sized so that it is above the horizon for 2 * halfDayH hours. */
export const SUN = {
  noonH: 12,
  halfDayH: 6.5, // sunrise 05:30, sunset 18:30
};

/* ---- the clock ---- */
export const CLOCK = {
  cycleStartH: 12, // a cycle that was never run before starts from the default picture
  /** Below this sun height it is dark: the end of usable daylight (sun 4 degrees down). minutesToDark() counts to it. */
  darkBelowSunHeight: -0.065,
  /** While the sun is lower than the moon hand-over the clock runs this many times faster, so a cycle is mostly day. */
  nightRateFactor: 3,
  saveEveryS: 30, // how often a running clock is saved (flying seconds)
  chipStepMin: 5, // the HUD clock shows steps of this many game minutes (fewer DOM writes)
};

/** Sun heights that name the part of the day (the `phase` of time:changed). */
export const PHASE = {
  lowSunBelow: 0.28, // below this the light is warm: 'morning' before noon, 'golden' after
  horizonBelow: 0.03, // the sun is on or under the horizon: 'dawn' / 'dusk'
};

/* ---- the clear sky by sun height ----
   Keys from high sun to deep night; the sky between two keys is a straight blend. The first key
   (full day) is not here: it is the core's default sky, read at start-up, at the noon sun height.
   Golden, dusk and twilight started from tests/harness/look-presets.mjs. `fogColor` is the haze
   colour away from the sun. sunColor is dimmed toward dusk to keep the bloom in check. */
export const SKY_KEYS = [
  {
    name: 'golden',
    sunHeight: 0.14,
    sunColor: { r: 1.0, g: 0.62, b: 0.32 },
    sunLightColor: { r: 1.0, g: 0.72, b: 0.45 },
    sunLightIntensity: 2.2,
    zenithColor: { r: 0.06, g: 0.13, b: 0.36 },
    midColor: { r: 0.20, g: 0.30, b: 0.52 },
    horizonColor: { r: 0.62, g: 0.58, b: 0.60 },
    sunHazeColor: { r: 1.0, g: 0.62, b: 0.30 },
    horizonGlow: 0.45,
    cloudLitColor: { r: 1.25, g: 0.95, b: 0.70 },
    cloudShadeColor: { r: 0.36, g: 0.34, b: 0.44 },
    ambient: 0.45,
    ambientSkyColor: { r: 0.50, g: 0.55, b: 0.75 },
    ambientGroundColor: { r: 0.30, g: 0.24, b: 0.18 },
    daylight: 0.8,
    fogColor: { r: 0.62, g: 0.58, b: 0.60 },
  },
  {
    name: 'dusk',
    sunHeight: 0.012,
    sunColor: { r: 1.0, g: 0.42, b: 0.16 },
    sunLightColor: { r: 1.0, g: 0.55, b: 0.32 },
    sunLightIntensity: 1.0,
    zenithColor: { r: 0.04, g: 0.08, b: 0.24 },
    midColor: { r: 0.16, g: 0.20, b: 0.38 },
    horizonColor: { r: 0.42, g: 0.36, b: 0.44 },
    sunHazeColor: { r: 1.0, g: 0.48, b: 0.20 },
    horizonGlow: 0.7,
    cloudLitColor: { r: 0.95, g: 0.55, b: 0.42 },
    cloudShadeColor: { r: 0.20, g: 0.20, b: 0.30 },
    ambient: 0.36,
    ambientSkyColor: { r: 0.42, g: 0.45, b: 0.70 },
    ambientGroundColor: { r: 0.22, g: 0.18, b: 0.16 },
    daylight: 0.45,
    fogColor: { r: 0.40, g: 0.36, b: 0.44 },
  },
  {
    name: 'twilight',
    sunHeight: -0.065,
    sunColor: { r: 0.5, g: 0.18, b: 0.08 },
    sunLightColor: { r: 1.0, g: 0.55, b: 0.32 },
    sunLightIntensity: 0.6,
    zenithColor: { r: 0.012, g: 0.024, b: 0.085 },
    midColor: { r: 0.04, g: 0.07, b: 0.17 },
    horizonColor: { r: 0.13, g: 0.14, b: 0.24 },
    sunHazeColor: { r: 0.75, g: 0.30, b: 0.14 },
    horizonGlow: 0.8,
    cloudLitColor: { r: 0.20, g: 0.16, b: 0.20 },
    cloudShadeColor: { r: 0.05, g: 0.06, b: 0.10 },
    ambient: 0.2,
    ambientSkyColor: { r: 0.30, g: 0.38, b: 0.70 },
    ambientGroundColor: { r: 0.10, g: 0.10, b: 0.14 },
    daylight: 0.15,
    fogColor: { r: 0.10, g: 0.11, b: 0.19 },
  },
  // The hand-over: the afterglow is gone and the moon has not been switched on. Everything
  // that points at the sun (disc, glow, direct light) is at zero here, so the direction can
  // jump from the sun to the moon at this sun height without anything showing (MOON below).
  {
    name: 'handover',
    sunHeight: -0.16,
    sunColor: { r: 0, g: 0, b: 0 },
    sunLightColor: { r: 0.55, g: 0.68, b: 1.0 },
    sunLightIntensity: 0,
    zenithColor: { r: 0.010, g: 0.018, b: 0.058 },
    midColor: { r: 0.028, g: 0.046, b: 0.115 },
    horizonColor: { r: 0.070, g: 0.090, b: 0.165 },
    sunHazeColor: { r: 0.070, g: 0.090, b: 0.165 },
    horizonGlow: 0,
    cloudLitColor: { r: 0.11, g: 0.12, b: 0.18 },
    cloudShadeColor: { r: 0.035, g: 0.045, b: 0.08 },
    ambient: 0.2,
    ambientSkyColor: { r: 0.30, g: 0.40, b: 0.75 },
    ambientGroundColor: { r: 0.09, g: 0.10, b: 0.14 },
    daylight: 0,
    fogColor: { r: 0.070, g: 0.090, b: 0.165 },
  },
  // Moonlit night: dark but flyable. The "sun" of sim.env is the moon now: a pale disc, cool
  // light with shadows, glitter on the water. The fill light stays high enough to see the shores.
  {
    name: 'night',
    sunHeight: -0.22,
    sunColor: { r: 0.62, g: 0.70, b: 0.86 },
    sunLightColor: { r: 0.55, g: 0.68, b: 1.0 },
    sunLightIntensity: 0.75,
    zenithColor: { r: 0.010, g: 0.018, b: 0.058 },
    midColor: { r: 0.028, g: 0.046, b: 0.115 },
    horizonColor: { r: 0.070, g: 0.090, b: 0.165 },
    sunHazeColor: { r: 0.12, g: 0.16, b: 0.27 },
    horizonGlow: 0,
    cloudLitColor: { r: 0.17, g: 0.20, b: 0.29 },
    cloudShadeColor: { r: 0.035, g: 0.045, b: 0.08 },
    ambient: 0.22,
    ambientSkyColor: { r: 0.30, g: 0.40, b: 0.75 },
    ambientGroundColor: { r: 0.09, g: 0.10, b: 0.14 },
    daylight: 0,
    fogColor: { r: 0.070, g: 0.090, b: 0.165 },
  },
];

/** Below this sun height sim.env.sky.sunDir points at the moon (must be the sun height of the 'handover' key). */
export const MOON = {
  takesOverBelowSunHeight: -0.16,
};

/* ---- weather ----
   What each kind does to the clear sky of the hour. null means "as the clear day has it".
     cloudCover     0 clear .. 1 closed deck
     densityScale   multiplies the clear day's haze density (which differs by graphics quality)
     densityAddPerM extinction per metre added on top, at sea level
     layerM         the fog thins by 1/e every layerM metres of height
     grey           0..1 how far sky, clouds and sun are pulled to the grey of OVERCAST_LOOK
     sunLight       multiplies the direct light, sunDisc the disc and its glitter
     ambient        multiplies the fill light (an overcast sky lights from everywhere)
     daylight       multiplies the daylight signal (lamps come on earlier under a deck)
     veil           0..1 how far the haze colour is pulled to FOG_VEIL_COLOR */
export const WEATHER = {
  clear: { cloudCover: null, densityScale: 1, densityAddPerM: 0, layerM: null, grey: 0, sunLight: 1, sunDisc: 1, ambient: 1, daylight: 1, veil: 0 },
  // soft light and blue distance: ridges fade out one behind the other, the far shore is a hint
  haze: { cloudCover: 0.32, densityScale: 3.4, densityAddPerM: 0, layerM: 800, grey: 0.15, sunLight: 0.85, sunDisc: 0.8, ambient: 1.08, daylight: 1, veil: 0.6 },
  // a closed grey deck: flat light, soft shadows, a little more haze
  overcast: { cloudCover: 0.95, densityScale: 1.75, densityAddPerM: 0, layerM: null, grey: 1, sunLight: 0.32, sunDisc: 0.3, ambient: 1.45, daylight: 0.8, veil: 0 },
  // a bank that fills the fjords and leaves the ridges in the sun: about 600 m of sight on the
  // water, clear air from some 150 m up. Thick enough to matter, thin enough to land in.
  fog: { cloudCover: 0.45, densityScale: 1, densityAddPerM: 0.0048, layerM: 55, grey: 0.25, sunLight: 0.8, sunDisc: 0.7, ambient: 1.1, daylight: 0.9, veil: 1 },
};

/** The grey day that `grey` pulls toward, as it looks at noon; dimmed with the hour. */
export const OVERCAST_LOOK = {
  sunColor: { r: 0.30, g: 0.28, b: 0.26 },
  zenithColor: { r: 0.30, g: 0.34, b: 0.40 },
  midColor: { r: 0.40, g: 0.44, b: 0.50 },
  horizonColor: { r: 0.56, g: 0.60, b: 0.65 },
  sunHazeColor: { r: 0.62, g: 0.64, b: 0.66 },
  cloudLitColor: { r: 0.72, g: 0.74, b: 0.78 },
  cloudShadeColor: { r: 0.36, g: 0.38, b: 0.42 },
  ambientSkyColor: { r: 0.62, g: 0.66, b: 0.72 },
  fogColor: { r: 0.56, g: 0.60, b: 0.65 },
  glowLeft: 0.15, // share of the dusk band that still shows through a closed deck
};

/** Colour of thick haze and fog at noon; dimmed with the hour. */
export const FOG_VEIL_COLOR = { r: 0.70, g: 0.74, b: 0.78 };

/** The grey looks are dimmed with the hour by the clear horizon's brightness, but never below this share of noon. */
export const LIGHT_LEVEL_MIN = 0.06;

export const VISIBILITY = {
  contrastLeft: 0.05, // sight ends where 5% of an object's contrast is left (the usual definition)
  maxM: 50000,
};

/* ---- how fast weather changes (real seconds; never a pop) ---- */
export const TRANSITION_S = {
  setting: 2.5, // a choice in the menu: quick, behind the menu
  service: 20, // setWeather() without a duration
  changing: 80, // the Changing weather drifting to its next kind
};

/** Weather: Changing. A kind is rolled per flight (by `weight`) and drifts to another every few minutes. */
export const CHANGING = {
  weight: { clear: 0.42, haze: 0.26, overcast: 0.2, fog: 0.12 },
  holdMinS: 180,
  holdMaxS: 420,
};

/** What the pilot is told when the Changing weather turns. */
export const WEATHER_NEWS = {
  clear: 'The sky is clearing',
  haze: 'Haze is building',
  overcast: 'Clouding over',
  fog: 'Fog is rolling into the fjords',
};

export const STORE_KEY = 'atmosphere';
export const STORE_VERSION = 1;
