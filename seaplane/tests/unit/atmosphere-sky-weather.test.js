import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHANGING, DEFAULT_TIME, DEFAULT_WEATHER, FOG_VEIL_COLOR, LIGHT_LEVEL_MIN, MOON, OVERCAST_LOOK, SKY_KEYS, SUN,
  TIME_HOURS, TIME_OPTIONS, VISIBILITY, WEATHER, WEATHER_KINDS, WEATHER_LABELS, WEATHER_NEWS, WEATHER_OPTIONS,
} from '../../js/features/atmosphere/config.js';
import { createSunPath } from '../../js/features/atmosphere/sun-model.js';
import {
  LOOK_COLOURS, LOOK_KEY_NUMBERS, clearSkyAt, createLook, createSky, createSkyKeys, lookOfEnv, writeLook,
} from '../../js/features/atmosphere/sky-model.js';
import {
  MIX_FIELDS, applyWeather, createWeatherBlend, createWeatherRoller, easeInOut, holdSeconds, lightLevel,
  pickWeather, resolveWeathers, seededRandom, visibilityM,
} from '../../js/features/atmosphere/weather-model.js';
import { loadClassicScripts } from './helpers/load-classic.js';

const api = loadClassicScripts('js/api/env.js');
const FAST_HAZE_PER_M = 0.00022; // the core's default haze on Fast graphics

/** Everything the feature builds at start-up, from the core's default environment. */
function build(fogDensity) {
  const env = api.createEnv();
  if (fogDensity) env.fog.density = fogDensity;
  const dayLook = lookOfEnv(env);
  const path = createSunPath(dayLook.sunDir, SUN);
  const keys = createSkyKeys(dayLook, path.sunHeight(SUN.noonH), SKY_KEYS);
  const sky = createSky({ path, keys, dayLook, moonBelowSunHeight: MOON.takesOverBelowSunHeight });
  const weathers = resolveWeathers(WEATHER, dayLook);
  const shades = {
    overcast: OVERCAST_LOOK,
    veilColor: FOG_VEIL_COLOR,
    noonHorizonColor: dayLook.horizonColor,
    lightLevelMin: LIGHT_LEVEL_MIN,
    dayFogDensity: dayLook.fogDensity,
  };
  return { env, dayLook, path, keys, sky, weathers, shades };
}

const world = build();

function lookAt(hours, kind = 'clear', from = world) {
  const look = from.sky.at(hours, createLook());
  return applyWeather(look, from.weathers[kind], from.shades);
}

function luminance(colour) {
  return 0.2126 * colour.r + 0.7152 * colour.g + 0.0722 * colour.b;
}

function copy(look) {
  return JSON.parse(JSON.stringify(look));
}

/* ---- settings ---- */

test('the defaults are the picture the game always had: Midday and Clear', () => {
  assert.equal(DEFAULT_TIME, 'midday');
  assert.equal(DEFAULT_WEATHER, 'clear');
  assert.equal(TIME_HOURS[DEFAULT_TIME], SUN.noonH);
  assert.deepEqual(TIME_OPTIONS.map(option => option.value), ['morning', 'midday', 'golden', 'dusk', 'night', 'cycle']);
  assert.deepEqual(WEATHER_OPTIONS.map(option => option.value), [...WEATHER_KINDS, 'changing']);
  for (const kind of WEATHER_KINDS) {
    assert.ok(WEATHER[kind] && WEATHER_LABELS[kind] && WEATHER_NEWS[kind] && CHANGING.weight[kind] > 0, kind);
  }
});

/* ---- the clear sky ---- */

test('a look read from an environment and written back leaves it as it was', () => {
  const env = api.createEnv();
  const target = api.createEnv();
  target.sky.cloudCover = 0;
  target.sky.zenithColor.r = 9;
  target.fog.color.b = 9;
  target.fog.density = 9;
  writeLook(lookOfEnv(env), target);
  assert.deepEqual(target.sky, env.sky);
  assert.deepEqual(target.fog, env.fog);
});

test('Midday and Clear reproduce the core defaults: colours and light to the bit, the sun in the same place', () => {
  const env = api.createEnv();
  const expected = api.createEnv();
  writeLook(lookAt(TIME_HOURS.midday), env);
  const length = Math.hypot(expected.sky.sunDir.x, expected.sky.sunDir.y, expected.sky.sunDir.z);
  for (const axis of ['x', 'y', 'z']) {
    assert.ok(Math.abs(env.sky.sunDir[axis] - expected.sky.sunDir[axis] / length) < 1e-12, `sun ${axis}`);
  }
  env.sky.sunDir = expected.sky.sunDir;
  assert.deepEqual(env.sky, expected.sky);
  assert.deepEqual(env.fog, expected.fog);
});

test('on Fast graphics Midday and Clear keep that quality\'s haze', () => {
  const fast = build(FAST_HAZE_PER_M);
  assert.equal(lookAt(TIME_HOURS.midday, 'clear', fast).fogDensity, FAST_HAZE_PER_M);
});

test('the keys go down from the day, and the sky at a key is that key', () => {
  assert.deepEqual(world.keys.map(key => key.name), ['day', 'golden', 'dusk', 'twilight', 'handover', 'night']);
  for (const key of world.keys) {
    const look = clearSkyAt(world.keys, key.sunHeight, createLook());
    for (const name of LOOK_COLOURS) assert.deepEqual(look[name], key[name], `${key.name} ${name}`);
    for (const name of LOOK_KEY_NUMBERS) assert.equal(look[name], key[name], `${key.name} ${name}`);
  }
  assert.throws(() => createSkyKeys(world.dayLook, 0.1, SKY_KEYS), RangeError);
});

test('between two keys the sky is a straight blend, beyond the ends it is the end key', () => {
  const [, golden, dusk] = world.keys;
  const middle = clearSkyAt(world.keys, (golden.sunHeight + dusk.sunHeight) / 2, createLook());
  assert.ok(Math.abs(middle.sunLightIntensity - (golden.sunLightIntensity + dusk.sunLightIntensity) / 2) < 1e-12);
  assert.ok(Math.abs(middle.zenithColor.b - (golden.zenithColor.b + dusk.zenithColor.b) / 2) < 1e-12);
  const night = world.keys[world.keys.length - 1];
  assert.deepEqual(clearSkyAt(world.keys, -0.9, createLook()).horizonColor, night.horizonColor);
  assert.deepEqual(clearSkyAt(world.keys, 0.99, createLook()).horizonColor, world.keys[0].horizonColor);
});

test('daylight falls from 1 at noon to 0 at night and never rises as the sun sinks', () => {
  let before = 1;
  for (let height = world.keys[0].sunHeight; height > -0.35; height -= 0.005) {
    const daylight = clearSkyAt(world.keys, height, createLook()).daylight;
    assert.ok(daylight <= before + 1e-12, `daylight rises at sun height ${height}`);
    before = daylight;
  }
  assert.equal(lookAt(TIME_HOURS.midday).daylight, 1);
  assert.ok(lookAt(TIME_HOURS.dusk).daylight < 0.5, 'windows and boat lights are on at dusk');
  assert.equal(lookAt(TIME_HOURS.night).daylight, 0);
});

test('the direction changes hands from the sun to the moon while everything that follows it is dark', () => {
  const handover = SKY_KEYS.find(key => key.name === 'handover');
  assert.equal(handover.sunHeight, MOON.takesOverBelowSunHeight);
  assert.deepEqual(handover.sunColor, { r: 0, g: 0, b: 0 });
  assert.equal(handover.sunLightIntensity, 0);
  assert.equal(handover.horizonGlow, 0);
  assert.deepEqual(handover.sunHazeColor, handover.horizonColor, 'no brighter sky toward the sun');
  const evening = world.path.hourOfSunHeight(MOON.takesOverBelowSunHeight, true);
  const justBefore = lookAt(evening - 0.001);
  const justAfter = lookAt(evening + 0.001);
  assert.ok(justBefore.sunDir.y < 0 && justAfter.sunDir.y > 0.15, 'from the sun under the horizon to the moon above it');
  for (const look of [justBefore, justAfter]) {
    assert.ok(look.sunLightIntensity < 0.02 && luminance(look.sunColor) < 0.02 && look.horizonGlow < 0.02);
  }
});

test('the sky never pops: no colour or light moves more than a little in a game minute, all day', () => {
  let before = lookAt(0);
  for (let minute = 1; minute <= 24 * 60; minute++) {
    const now = lookAt(minute / 60);
    for (const name of LOOK_COLOURS) {
      for (const channel of ['r', 'g', 'b']) {
        assert.ok(Math.abs(now[name][channel] - before[name][channel]) < 0.03, `${name}.${channel} jumps at minute ${minute}`);
      }
    }
    for (const name of LOOK_KEY_NUMBERS) {
      assert.ok(Math.abs(now[name] - before[name]) < 0.06, `${name} jumps at minute ${minute}`);
    }
    before = now;
  }
});

test('night is dark but never black: moonlight, a fill light and a sky brighter than nothing', () => {
  for (const hours of [21, 22, 0, 3]) {
    const night = lookAt(hours);
    assert.ok(night.sunDir.y > 0.15, 'the moon is up');
    assert.ok(night.sunLightIntensity > 0.4 && night.sunLightIntensity < 1.2, 'moonlight, far weaker than the sun');
    assert.ok(night.ambient >= 0.18, 'fill light');
    assert.ok(luminance(night.horizonColor) > 0.05 && luminance(night.horizonColor) < 0.2, 'a dark sky, not a black one');
    assert.ok(night.sunColor.b > night.sunColor.r, 'a cool moon');
  }
});

test('the sun is dimmed toward dusk to keep the bloom in check', () => {
  assert.ok(luminance(lookAt(TIME_HOURS.dusk).sunColor) < luminance(lookAt(TIME_HOURS.golden).sunColor));
  assert.ok(luminance(lookAt(TIME_HOURS.golden).sunColor) < luminance(lookAt(TIME_HOURS.midday).sunColor));
});

/* ---- weather ---- */

test('clear weather leaves the sky of every hour untouched, to the bit', () => {
  for (const hours of [0, 5.5, 8.5, 12, 17, 18.5, 20, 22]) {
    const clear = world.sky.at(hours, createLook());
    const expected = copy(clear);
    applyWeather(clear, world.weathers.clear, world.shades);
    assert.deepEqual(copy(clear), expected, `at ${hours} h`);
  }
});

test('overcast closes the sky, flattens the light and brings the lamps on earlier', () => {
  const clear = lookAt(12);
  const overcast = lookAt(12, 'overcast');
  assert.ok(overcast.cloudCover > 0.9);
  assert.ok(overcast.sunLightIntensity < clear.sunLightIntensity * 0.5);
  assert.ok(overcast.ambient > clear.ambient);
  assert.ok(overcast.daylight < clear.daylight);
  assert.deepEqual(overcast.zenithColor, OVERCAST_LOOK.zenithColor, 'at noon the grey is the configured grey');
  assert.ok(overcast.fogDensity > clear.fogDensity);
});

test('grey skies and fog are dimmed with the hour', () => {
  assert.equal(lightLevel(world.dayLook.horizonColor, world.dayLook.horizonColor, LIGHT_LEVEL_MIN), 1);
  assert.equal(lightLevel({ r: 0, g: 0, b: 0 }, world.dayLook.horizonColor, LIGHT_LEVEL_MIN), LIGHT_LEVEL_MIN);
  for (const kind of ['overcast', 'fog']) {
    const noon = luminance(lookAt(12, kind).fogColor);
    const dusk = luminance(lookAt(TIME_HOURS.dusk, kind).fogColor);
    const night = luminance(lookAt(TIME_HOURS.night, kind).fogColor);
    assert.ok(noon > dusk && dusk > night && night > 0.02, `${kind}: ${noon} > ${dusk} > ${night}`);
  }
  assert.ok(lookAt(TIME_HOURS.dusk, 'overcast').horizonGlow < lookAt(TIME_HOURS.dusk).horizonGlow * 0.3, 'a deck hides the afterglow');
});

test('fog is a low bank: a few hundred metres of sight on the water, clear air above the ridges', () => {
  const fog = lookAt(12, 'fog');
  const clear = lookAt(12);
  const onTheWater = visibilityM(fog.fogDensity, fog.fogHeightFalloff, 0, VISIBILITY);
  assert.ok(onTheWater > 400 && onTheWater < 900, `sight on the water ${onTheWater.toFixed(0)} m: thick, but one can land in it`);
  assert.ok(visibilityM(fog.fogDensity, fog.fogHeightFalloff, 60, VISIBILITY) > onTheWater * 2.5, 'thinner at mast height');
  assert.ok(visibilityM(fog.fogDensity, fog.fogHeightFalloff, 300, VISIBILITY) > 20000, 'above the bank it is clear');
  assert.ok(visibilityM(clear.fogDensity, clear.fogHeightFalloff, 0, VISIBILITY) > 15000, 'a clear day');
  assert.equal(visibilityM(0, 0.001, 0, VISIBILITY), VISIBILITY.maxM);
});

test('haze cuts the distance without closing in, and sight orders the weathers', () => {
  const sight = kind => {
    const look = lookAt(12, kind);
    return visibilityM(look.fogDensity, look.fogHeightFalloff, 0, VISIBILITY);
  };
  assert.ok(sight('haze') > 3000 && sight('haze') < 9000, `haze ${sight('haze').toFixed(0)} m`);
  assert.ok(sight('clear') > sight('overcast') && sight('overcast') > sight('haze') && sight('haze') > sight('fog'));
});

test('weather scales the haze of the graphics quality instead of replacing it', () => {
  const fast = build(FAST_HAZE_PER_M);
  assert.ok(lookAt(12, 'haze', fast).fogDensity > lookAt(12, 'haze').fogDensity);
  assert.equal(lookAt(12, 'haze', fast).fogDensity, FAST_HAZE_PER_M * WEATHER.haze.densityScale);
});

test('every weather at every time of the menu is a usable picture: finite, lit, never black', () => {
  for (const time of Object.keys(TIME_HOURS)) {
    for (const kind of WEATHER_KINDS) {
      const look = lookAt(TIME_HOURS[time], kind);
      for (const name of LOOK_COLOURS) {
        for (const channel of ['r', 'g', 'b']) assert.ok(Number.isFinite(look[name][channel]) && look[name][channel] >= 0, `${time} ${kind} ${name}`);
      }
      assert.ok(look.ambient * luminance(look.ambientSkyColor) > 0.06, `${time} ${kind}: fill light`);
      assert.ok(look.fogDensity > 0 && look.fogHeightFalloff > 1e-5 && look.cloudCover >= 0 && look.cloudCover <= 1);
      assert.ok(look.daylight >= 0 && look.daylight <= 1);
    }
  }
});

/* ---- blending ---- */

test('a blend runs smoothly from one weather to the other and arrives exactly', () => {
  const blend = createWeatherBlend(world.weathers.clear);
  assert.equal(blend.active(), false);
  assert.equal(blend.step(1), false, 'nothing to do');
  blend.start(world.weathers.fog, 10);
  let before = blend.current.densityAddPerM;
  let largestStep = 0;
  for (let i = 0; i < 100; i++) {
    assert.equal(blend.step(0.1), true);
    largestStep = Math.max(largestStep, blend.current.densityAddPerM - before);
    assert.ok(blend.current.densityAddPerM >= before, 'the fog only thickens');
    before = blend.current.densityAddPerM;
  }
  assert.ok(largestStep < WEATHER.fog.densityAddPerM * 0.02, 'no step is a pop');
  blend.step(0.1);
  assert.equal(blend.active(), false);
  for (const name of MIX_FIELDS) assert.equal(blend.current[name], world.weathers.fog[name], name);
});

test('a blend of 0 seconds arrives at once; a new target in mid-blend starts from where it is', () => {
  const blend = createWeatherBlend(world.weathers.clear);
  blend.start(world.weathers.overcast, 0);
  assert.equal(blend.active(), false);
  assert.equal(blend.current.cloudCover, world.weathers.overcast.cloudCover);
  blend.start(world.weathers.clear, 10);
  blend.step(5);
  const halfWay = blend.current.cloudCover;
  blend.start(world.weathers.fog, 10);
  assert.equal(blend.current.cloudCover, halfWay, 'no jump when the target changes');
  blend.step(0.01);
  assert.ok(Math.abs(blend.current.cloudCover - halfWay) < 0.001);
});

test('easeInOut starts and ends gently', () => {
  assert.equal(easeInOut(0), 0);
  assert.equal(easeInOut(1), 1);
  assert.equal(easeInOut(0.5), 0.5);
  assert.equal(easeInOut(-1), 0);
  assert.equal(easeInOut(2), 1);
  assert.ok(easeInOut(0.1) < 0.1 && easeInOut(0.9) > 0.9);
});

/* ---- Weather: Changing ---- */

test('the weather of a flight is drawn by weight and repeats with the seed', () => {
  const counts = { clear: 0, haze: 0, overcast: 0, fog: 0 };
  const rand = seededRandom(11);
  for (let i = 0; i < 4000; i++) counts[pickWeather(CHANGING.weight, rand, null)]++;
  for (const kind of WEATHER_KINDS) {
    assert.ok(Math.abs(counts[kind] / 4000 - CHANGING.weight[kind]) < 0.03, `${kind}: ${counts[kind]}`);
  }
  assert.ok(counts.clear > counts.fog, 'fog is the rare one');
  const first = seededRandom(5);
  const second = seededRandom(5);
  for (let i = 0; i < 20; i++) assert.equal(pickWeather(CHANGING.weight, first, null), pickWeather(CHANGING.weight, second, null));
});

test('the next weather is never the one there is, and stays for minutes', () => {
  const rand = seededRandom(3);
  for (let i = 0; i < 500; i++) {
    for (const kind of WEATHER_KINDS) assert.notEqual(pickWeather(CHANGING.weight, rand, kind), kind);
    const hold = holdSeconds(rand, CHANGING);
    assert.ok(hold >= CHANGING.holdMinS && hold <= CHANGING.holdMaxS);
  }
  assert.equal(pickWeather(CHANGING.weight, () => 0.999999, null), 'fog', 'the top of the range is the last kind');
});

test('the roller starts a flight in a weather and changes it only after its time', () => {
  const roller = createWeatherRoller(CHANGING);
  let kind = roller.start(seededRandom(9));
  assert.ok(WEATHER_KINDS.includes(kind));
  assert.equal(roller.tick(CHANGING.holdMinS - 1), null, 'not before the shortest stay');
  let changes = 0;
  for (let second = 0; second < 3600; second++) {
    const next = roller.tick(1);
    if (!next) continue;
    assert.notEqual(next, kind);
    kind = next;
    changes++;
  }
  assert.ok(changes >= 3600 / CHANGING.holdMaxS - 1 && changes <= 3600 / CHANGING.holdMinS + 1, `${changes} changes in an hour`);
});
