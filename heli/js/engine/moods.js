// The weathers a sortie can be flown in: one row of numbers for each, which the sky, the haze, the light and the
// grade all read, so that they agree. A mission names its row (model/missions.js: `sky`); the hour of the day still
// moves the sun. Pure data: no three.js, so a unit test can hold the table and the missions together.

export const DEFAULT_MOOD = 'fair';

/**
 * cumulus    0..1  how much of the sky the heaped clouds fill (and how much of the ground their shadows)
 * baseM      the height of their flat bases over the sea, metres
 * high       0..1  thin high cloud, far above anything that flies here
 * overcast   0..1  a closed grey deck: the blue goes, the sun is a pale patch
 * haze       x     the haze of distance
 * mist       0..1  mist lying a few tens of metres deep over the water and the low ground
 * sun        x     the direct light of the sun or the moon that reaches the ground
 * glow       x     the warm glow round a low sun
 * stars      x     how many stars the air lets through
 * wind       m/s   the wind over the water (engine/water.js: its waves, its gusts, its whitecaps), and
 * windFrom   the compass bearing it blows from, degrees
 * zenith, horizon   x [r, g, b] on the clear sky's colours (the haze takes the horizon's)
 * exposure   x     how far the eye opens
 * balance    x [r, g, b] on the finished picture; saturation: x on its colourfulness
 */
export const MOODS = {
  // a summer afternoon: heaped clouds over the steppe, their bases high enough to hunt under
  fair: {
    cumulus: 0.60, baseM: 2500, high: 0.20, overcast: 0, haze: 0.9, mist: 0, sun: 1, glow: 1, stars: 1, wind: 5, windFrom: 290,
    zenith: [1, 1, 1], horizon: [1, 1, 1], exposure: 1, balance: [1, 1, 1], saturation: 1,
  },
  // the hour before sunset: towers lit from the side, long warm haze
  golden: {
    cumulus: 0.56, baseM: 1900, high: 0.42, overcast: 0, haze: 1.2, mist: 0, sun: 1, glow: 1.25, stars: 1, wind: 3.2, windFrom: 250,
    zenith: [0.96, 0.98, 1.0], horizon: [1.06, 1.0, 0.92], exposure: 1, balance: [1.03, 1.0, 0.96], saturation: 1.06,
  },
  // sunrise: mist over the estuary, a clear sky with high streaks that have the sun first
  mist: {
    cumulus: 0.12, baseM: 2200, high: 0.55, overcast: 0, haze: 1.25, mist: 1, sun: 0.9, glow: 1.2, stars: 0.6, wind: 0.9, windFrom: 60,
    zenith: [1.0, 1.0, 1.0], horizon: [1.05, 1.0, 1.0], exposure: 1, balance: [1.0, 1.0, 1.02], saturation: 0.96,
  },
  // a heavy grey day: a closed deck, ragged dark cloud under it, flat light and a short view
  overcast: {
    cumulus: 0.62, baseM: 1100, high: 0, overcast: 1, haze: 1.9, mist: 0.12, sun: 0.05, glow: 0.15, stars: 0, wind: 9.5, windFrom: 215,
    zenith: [1, 1, 1], horizon: [1, 1, 1], exposure: 1.4, balance: [0.97, 1.0, 1.04], saturation: 0.80,
  },
  // a clear cold noon: a deep sky, hard white light, the far shore sharp
  cold: {
    cumulus: 0.22, baseM: 2800, high: 0.12, overcast: 0, haze: 0.5, mist: 0, sun: 1.05, glow: 0.7, stars: 1, wind: 7, windFrom: 20,
    zenith: [0.80, 0.90, 1.02], horizon: [0.92, 0.98, 1.04], exposure: 1, balance: [0.98, 1.0, 1.04], saturation: 1.04,
  },
  // just after sunset: the ground has lost the sun, the clouds have not
  afterglow: {
    cumulus: 0.42, baseM: 2000, high: 0.65, overcast: 0, haze: 1.0, mist: 0.15, sun: 1, glow: 1.3, stars: 1, wind: 2.2, windFrom: 270,
    zenith: [1, 1, 1], horizon: [1.05, 1.0, 0.98], exposure: 1, balance: [1.02, 1.0, 1.0], saturation: 1.05,
  },
  // a clear night over the sea: the moon, every star, the towns glowing on the horizon
  moonlit: {
    cumulus: 0.26, baseM: 2000, high: 0.22, overcast: 0, haze: 0.8, mist: 0, sun: 1.15, glow: 1, stars: 1, wind: 3.5, windFrom: 160,
    zenith: [1, 1, 1], horizon: [1, 1, 1], exposure: 1, balance: [1, 1, 1], saturation: 1,
  },
  // a long night of broken cloud: the moon comes and goes, less light, thicker air
  broken: {
    cumulus: 0.64, baseM: 1700, high: 0.10, overcast: 0, haze: 1.25, mist: 0.2, sun: 0.85, glow: 1, stars: 0.75, wind: 6, windFrom: 200,
    zenith: [0.9, 0.95, 1.0], horizon: [1.1, 1.05, 1.0], exposure: 0.95, balance: [1, 1, 1], saturation: 0.95,
  },
};

/** The row for a name, or the fair day for a name the table does not have. */
export const moodOf = id => MOODS[id] || MOODS[DEFAULT_MOOD];

const BLEND_STEPS = 40, CLOSED = 0.5;           // of a mood's overcast: from there up the sky is closed (env.js: no shadows)
const mix = (a, b, share) => a + (b - a) * share;
const WIND_FROM = 230;
const steadies = {};
/** A row for a weather that turns while it is flown in: the wind never changes its side, or every wave on the sea would be somewhere else at once. */
const steady = id => steadies[id] || (steadies[id] = { ...moodOf(id), windFrom: WIND_FROM });
let blended = { key: '', row: null };
/**
 * The weather on its way from one row to another, share 0..1. It moves in small steps, and gives the same object until
 * the next one, so that the clouds are not stood up again every frame.
 */
export function blendOf(from, to, share) {
  const step = Math.round(Math.min(1, Math.max(0, share)) * BLEND_STEPS);
  if (step === 0 || from === to) return steady(from);
  if (step === BLEND_STEPS) return steady(to);
  const key = `${from} ${to} ${step}`;
  if (blended.key === key) return blended.row;
  const a = steady(from), b = steady(to), s = step / BLEND_STEPS, row = {};
  for (const name of Object.keys(a)) row[name] = Array.isArray(a[name]) ? a[name].map((part, i) => mix(part, b[name][i], s)) : mix(a[name], b[name], s);
  // when a deck closes the sun has faded by the time it throws no more shadows, and comes back only after it opens
  if ((a.overcast < CLOSED) !== (b.overcast < CLOSED)) {
    const at = (CLOSED - a.overcast) / (b.overcast - a.overcast);
    row.sun = mix(a.sun, b.sun, b.overcast >= CLOSED ? Math.min(1, s / at) : Math.max(0, (s - at) / (1 - at)));
  }
  blended = { key, row };
  return row;
}
