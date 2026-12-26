// Weather: what clear, haze, overcast and fog do to the clear sky of the hour, how one kind
// blends into the next, how far one can see, and the roll of the Changing weather.
// Pure: no DOM, no BABYLON, no sim. Nothing in the per-frame functions allocates.

/** The numbers a weather is made of (see WEATHER in config.js). A blend of two weathers is a blend of these. */
export const MIX_FIELDS = [
  'cloudCover', 'densityScale', 'densityAddPerM', 'heightFalloff',
  'grey', 'sunLight', 'sunDisc', 'ambient', 'daylight', 'veil',
];

// relative luminance of a linear colour
const LUMA_R = 0.2126;
const LUMA_G = 0.7152;
const LUMA_B = 0.0722;

function clamp01(value) {
  return Math.min(1, Math.max(0, value));
}

/**
 * A weather from config.js as plain numbers: null fields take the clear day's value, and the
 * layer thickness becomes the height falloff the core wants.
 */
export function resolveWeather(spec, dayLook) {
  return {
    cloudCover: spec.cloudCover == null ? dayLook.cloudCover : spec.cloudCover,
    densityScale: spec.densityScale,
    densityAddPerM: spec.densityAddPerM,
    heightFalloff: spec.layerM == null ? dayLook.fogHeightFalloff : 1 / spec.layerM,
    grey: spec.grey,
    sunLight: spec.sunLight,
    sunDisc: spec.sunDisc,
    ambient: spec.ambient,
    daylight: spec.daylight,
    veil: spec.veil,
  };
}

/** Every kind of `specs` resolved: { clear: {...}, haze: {...}, ... }. */
export function resolveWeathers(specs, dayLook) {
  const resolved = {};
  for (const kind of Object.keys(specs)) resolved[kind] = resolveWeather(specs[kind], dayLook);
  return resolved;
}

function copyMix(from, to) {
  for (let i = 0; i < MIX_FIELDS.length; i++) to[MIX_FIELDS[i]] = from[MIX_FIELDS[i]];
}

/** Slow start, slow end: weather has no edges. */
export function easeInOut(t) {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

/**
 * createWeatherBlend(startMix) -> { current, active(), start(target, seconds), step(dtS) }
 * `current` is the mix in force (a live object: read it, do not keep it). start() heads for
 * another mix from wherever the blend is now, so a change in mid-change does not jump;
 * 0 seconds arrives at once. step() moves it on and returns true while something changed.
 */
export function createWeatherBlend(startMix) {
  const current = Object.assign({}, startMix);
  const from = Object.assign({}, startMix);
  const to = Object.assign({}, startMix);
  const state = { elapsedS: 0, durationS: 0, active: false };

  function arrive() {
    copyMix(to, current);
    state.active = false;
  }

  function start(target, seconds) {
    copyMix(current, from);
    copyMix(target, to);
    state.elapsedS = 0;
    state.durationS = seconds;
    state.active = true;
    if (!(seconds > 0)) arrive();
  }

  function step(dtS) {
    if (!state.active) return false;
    state.elapsedS += dtS;
    if (state.elapsedS >= state.durationS) {
      arrive();
      return true;
    }
    const t = easeInOut(state.elapsedS / state.durationS);
    for (let i = 0; i < MIX_FIELDS.length; i++) {
      const name = MIX_FIELDS[i];
      current[name] = from[name] + (to[name] - from[name]) * t;
    }
    return true;
  }

  return { current, start, step, active: () => state.active };
}

function luminance(colour) {
  return LUMA_R * colour.r + LUMA_G * colour.g + LUMA_B * colour.b;
}

/**
 * How bright the hour is against noon, by the clear horizon: 1 at noon, small at night, never
 * below `floor`. The grey of clouds and fog is given for noon and dimmed by this.
 */
export function lightLevel(horizonColor, noonHorizonColor, floor) {
  const level = luminance(horizonColor) / luminance(noonHorizonColor);
  return Math.min(1, Math.max(floor, level));
}

// moves a colour the share `amount` of the way to `target * level`; amount 0 leaves it untouched to the bit
function pull(colour, target, level, amount) {
  colour.r += (target.r * level - colour.r) * amount;
  colour.g += (target.g * level - colour.g) * amount;
  colour.b += (target.b * level - colour.b) * amount;
}

function scale(colour, factor) {
  colour.r *= factor;
  colour.g *= factor;
  colour.b *= factor;
}

/**
 * Turns the clear look of the hour into the look under the weather `mix`, in place.
 * shades: { overcast (OVERCAST_LOOK), veilColor, noonHorizonColor, lightLevelMin, dayFogDensity }.
 * The clear mix changes nothing, to the last bit.
 */
export function applyWeather(look, mix, shades) {
  const grey = mix.grey;
  const deck = shades.overcast;
  const level = lightLevel(look.horizonColor, shades.noonHorizonColor, shades.lightLevelMin);
  pull(look.zenithColor, deck.zenithColor, level, grey);
  pull(look.midColor, deck.midColor, level, grey);
  pull(look.horizonColor, deck.horizonColor, level, grey);
  pull(look.sunHazeColor, deck.sunHazeColor, level, grey);
  pull(look.cloudLitColor, deck.cloudLitColor, level, grey);
  pull(look.cloudShadeColor, deck.cloudShadeColor, level, grey);
  pull(look.sunColor, deck.sunColor, level, grey);
  pull(look.fogColor, deck.fogColor, level, grey);
  // the fill light only changes its tint: how strong it is at this hour stays with `ambient`
  pull(look.ambientSkyColor, deck.ambientSkyColor, luminance(look.ambientSkyColor) / luminance(deck.ambientSkyColor), grey);
  pull(look.fogColor, shades.veilColor, level, mix.veil);
  scale(look.sunColor, mix.sunDisc);
  look.horizonGlow *= 1 - grey * (1 - deck.glowLeft);
  look.sunLightIntensity *= mix.sunLight;
  look.ambient *= mix.ambient;
  look.daylight *= mix.daylight;
  look.cloudCover = mix.cloudCover;
  look.fogDensity = shades.dayFogDensity * mix.densityScale + mix.densityAddPerM;
  look.fogHeightFalloff = mix.heightFalloff;
  return look;
}

/**
 * How far one can see level with the horizon at a height, in metres: where `contrastLeft` of an
 * object's contrast remains. The haze thins with height as the core draws it.
 */
export function visibilityM(fogDensity, heightFalloff, altitudeM, limits) {
  const densityHere = fogDensity * Math.exp(-Math.max(0, altitudeM) * heightFalloff);
  if (!(densityHere > 0)) return limits.maxM;
  return Math.min(limits.maxM, Math.log(1 / limits.contrastLeft) / densityHere);
}

/* ---- Weather: Changing ---- */

/** A repeatable random source (mulberry32): seededRandom(7)() gives the same series every time. */
export function seededRandom(seed) {
  let a = seed | 0;
  return function next() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A kind of weather drawn by weight ({ clear: 0.4, ... }), never `except` (the weather there is
 * now, so that "changing" changes).
 */
export function pickWeather(weights, rand, except) {
  const kinds = Object.keys(weights).filter(kind => kind !== except);
  const total = kinds.reduce((sum, kind) => sum + weights[kind], 0);
  let left = rand() * total;
  for (const kind of kinds) {
    left -= weights[kind];
    if (left < 0) return kind;
  }
  return kinds[kinds.length - 1];
}

/** How long a weather stays before the next one starts to come in, in seconds. */
export function holdSeconds(rand, limits) {
  return limits.holdMinS + rand() * (limits.holdMaxS - limits.holdMinS);
}

/**
 * createWeatherRoller({ weight, holdMinS, holdMaxS }) -> { start(rand) -> kind, tick(dtS) -> kind | null }
 * The Changing weather: start() rolls the weather a flight begins in; tick() counts flying time
 * and returns the next kind when the one in force has had its time, otherwise null.
 */
export function createWeatherRoller(limits) {
  const state = { rand: Math.random, kind: null, holdS: 0 };

  function roll(except) {
    state.kind = pickWeather(limits.weight, state.rand, except);
    state.holdS = holdSeconds(state.rand, limits);
    return state.kind;
  }

  function start(rand) {
    state.rand = rand || Math.random;
    return roll(null);
  }

  function tick(dtS) {
    state.holdS -= dtS;
    return state.holdS > 0 ? null : roll(state.kind);
  }

  return { start, tick };
}
