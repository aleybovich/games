// The clear sky of an hour: sun or moon direction, light and sky colours, blended between keys
// by the sun's height. Pure: no DOM, no BABYLON, no sim. Nothing here allocates after set-up.
//
// A "look" is everything the feature writes to sim.env.sky and sim.env.fog, as one flat object:
// the fields of sim.env.sky, plus fogColor, fogDensity and fogHeightFalloff.

/** Colour fields of a look ({ r, g, b }). All but fogColor have the same name in sim.env.sky. */
export const LOOK_COLOURS = [
  'sunColor', 'sunLightColor', 'zenithColor', 'midColor', 'horizonColor', 'sunHazeColor',
  'cloudLitColor', 'cloudShadeColor', 'ambientSkyColor', 'ambientGroundColor', 'fogColor',
];
/** Number fields that are blended between sky keys. */
export const LOOK_KEY_NUMBERS = ['sunLightIntensity', 'horizonGlow', 'ambient', 'daylight'];
/** Number fields that the weather sets. */
const LOOK_WEATHER_NUMBERS = ['cloudCover', 'fogDensity', 'fogHeightFalloff'];
const FOG_COLOUR = 'fogColor';

export function createLook() {
  const look = { sunDir: { x: 0, y: 1, z: 0 } };
  for (const name of LOOK_COLOURS) look[name] = { r: 0, g: 0, b: 0 };
  for (const name of LOOK_KEY_NUMBERS) look[name] = 0;
  for (const name of LOOK_WEATHER_NUMBERS) look[name] = 0;
  return look;
}

function copyColour(from, to) {
  to.r = from.r;
  to.g = from.g;
  to.b = from.b;
}

/** The look that an environment (sim.env, or createEnv()) shows now: the day the core starts with. */
export function lookOfEnv(env) {
  const look = createLook();
  look.sunDir.x = env.sky.sunDir.x;
  look.sunDir.y = env.sky.sunDir.y;
  look.sunDir.z = env.sky.sunDir.z;
  for (const name of LOOK_COLOURS) copyColour(name === FOG_COLOUR ? env.fog.color : env.sky[name], look[name]);
  for (const name of LOOK_KEY_NUMBERS) look[name] = env.sky[name];
  look.cloudCover = env.sky.cloudCover;
  look.fogDensity = env.fog.density;
  look.fogHeightFalloff = env.fog.heightFalloff;
  return look;
}

/** Writes a look into an environment, in place (the renderer picks it up on the next frame). */
export function writeLook(look, env) {
  const sky = env.sky;
  sky.sunDir.x = look.sunDir.x;
  sky.sunDir.y = look.sunDir.y;
  sky.sunDir.z = look.sunDir.z;
  for (let i = 0; i < LOOK_COLOURS.length; i++) {
    const name = LOOK_COLOURS[i];
    copyColour(look[name], name === FOG_COLOUR ? env.fog.color : sky[name]);
  }
  for (let i = 0; i < LOOK_KEY_NUMBERS.length; i++) sky[LOOK_KEY_NUMBERS[i]] = look[LOOK_KEY_NUMBERS[i]];
  sky.cloudCover = look.cloudCover;
  env.fog.density = look.fogDensity;
  env.fog.heightFalloff = look.fogHeightFalloff;
}

/**
 * The keys of the clear sky from the highest sun down: the day look at `noonSunHeight`, then
 * the configured keys (each with every colour and number of a key, and its sunHeight).
 */
export function createSkyKeys(dayLook, noonSunHeight, lowerKeys) {
  const keys = [Object.assign({}, dayLook, { name: 'day', sunHeight: noonSunHeight })];
  for (const key of lowerKeys) keys.push(key);
  for (let i = 1; i < keys.length; i++) {
    if (!(keys[i].sunHeight < keys[i - 1].sunHeight)) throw new RangeError(`sky key "${keys[i].name}" is not below the one before it`);
  }
  return keys;
}

function blendColour(a, b, t, out) {
  out.r = a.r + (b.r - a.r) * t;
  out.g = a.g + (b.g - a.g) * t;
  out.b = a.b + (b.b - a.b) * t;
}

function blendKeys(upper, lower, t, out) {
  for (let i = 0; i < LOOK_COLOURS.length; i++) {
    const name = LOOK_COLOURS[i];
    blendColour(upper[name], lower[name], t, out[name]);
  }
  for (let i = 0; i < LOOK_KEY_NUMBERS.length; i++) {
    const name = LOOK_KEY_NUMBERS[i];
    out[name] = upper[name] + (lower[name] - upper[name]) * t;
  }
}

/**
 * Colours and light of the clear sky for a sun height, written to `out` (a look). Above the
 * first key and below the last the sky is that key; t = 0 gives the upper key exactly, so the
 * noon sky is the day look to the last bit.
 */
export function clearSkyAt(keys, sunHeight, out) {
  const last = keys.length - 1;
  if (sunHeight >= keys[0].sunHeight) {
    blendKeys(keys[0], keys[0], 0, out);
    return out;
  }
  for (let i = 0; i < last; i++) {
    const upper = keys[i];
    const lower = keys[i + 1];
    if (sunHeight > lower.sunHeight) {
      blendKeys(upper, lower, (upper.sunHeight - sunHeight) / (upper.sunHeight - lower.sunHeight), out);
      return out;
    }
  }
  blendKeys(keys[last], keys[last], 0, out);
  return out;
}

/**
 * createSky({ path, keys, dayLook, moonBelowSunHeight }) -> { at(hours, out) }
 * at() writes the whole clear-weather look of that hour: the direction of the sun, or of the
 * moon once the sun is lower than moonBelowSunHeight (the 'handover' key, where nothing that
 * follows the direction is lit), the blended colours, and the day's cloud cover and haze.
 */
export function createSky(parts) {
  const { path, keys, dayLook, moonBelowSunHeight } = parts;

  function at(hours, out) {
    const sunHeight = path.sunHeight(hours);
    if (sunHeight < moonBelowSunHeight) path.moonAt(hours, out.sunDir);
    else path.sunAt(hours, out.sunDir);
    clearSkyAt(keys, sunHeight, out);
    out.cloudCover = dayLook.cloudCover;
    out.fogDensity = dayLook.fogDensity;
    out.fogHeightFalloff = dayLook.fogHeightFalloff;
    return out;
  }

  return { at };
}
