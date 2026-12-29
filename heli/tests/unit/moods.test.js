// Every mission names a weather the engine has, every weather is a full row of sane numbers, and what the engine
// makes of each through a day (env.js: setHour) stays in bounds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MISSIONS } from '../../js/model/missions.js';
import { MOODS, DEFAULT_MOOD, moodOf, blendOf } from '../../js/engine/moods.js';
import { useThreeInNode } from '../harness/three-cache.mjs';

const SHARES = ['cumulus', 'high', 'overcast', 'mist'];
const FACTORS = ['haze', 'sun', 'glow', 'stars', 'exposure', 'saturation'];
const COLOURS = ['zenith', 'horizon', 'balance'];

test('every mission is flown in a weather the engine knows, and no two of them in the same one', () => {
  const seen = new Set();
  for (const mission of MISSIONS) {
    assert.ok(Object.hasOwn(MOODS, mission.sky), `${mission.id}: no weather called ${mission.sky}`);
    assert.ok(!seen.has(mission.sky), `${mission.id}: ${mission.sky} is another mission's weather`);
    seen.add(mission.sky);
  }
});

test('every weather is a whole row: shares from 0 to 1, factors and colours that keep the picture in range', () => {
  const keys = Object.keys(MOODS[DEFAULT_MOOD]).sort();
  for (const [name, mood] of Object.entries(MOODS)) {
    assert.deepEqual(Object.keys(mood).sort(), keys, name);
    for (const key of SHARES) assert.ok(mood[key] >= 0 && mood[key] <= 1, `${name}.${key}`);
    for (const key of FACTORS) assert.ok(mood[key] >= 0 && mood[key] <= 2, `${name}.${key}`);
    for (const key of COLOURS) {
      assert.equal(mood[key].length, 3, `${name}.${key}`);
      for (const part of mood[key]) assert.ok(part >= 0.5 && part <= 1.5, `${name}.${key}`);
    }
    // the helicopter climbs to 4,500 m: the bases are where it can fly under them, and over them
    assert.ok(mood.baseM >= 800 && mood.baseM <= 3500, `${name}.baseM`);
    assert.ok(mood.exposure >= 0.7 && mood.saturation >= 0.6, name);
    // the wind over the water: from a still morning to a stiff breeze, never a gale (the helicopter feels none of it)
    assert.ok(mood.wind >= 0 && mood.wind <= 12, `${name}.wind`);
    assert.ok(mood.windFrom >= 0 && mood.windFrom < 360, `${name}.windFrom`);
  }
});

test('a name the table does not have is flown in the fair day', () => {
  assert.equal(moodOf('no-such-weather'), MOODS[DEFAULT_MOOD]);
  assert.equal(moodOf(undefined), MOODS[DEFAULT_MOOD]);
});

test('what the engine makes of every weather through a whole day keeps the picture and the phone in bounds', async () => {
  useThreeInNode();
  const { env, setMood, setHour } = await import('../../js/engine/env.js');
  const colours = ['sunColor', 'zenith', 'horizon', 'ambientSky', 'ambientGround', 'glow', 'sunDisc', 'cloudLight', 'highLight', 'balance'];
  for (const [name, mood] of Object.entries(MOODS)) {
    setMood(name);
    let shadowsAtNoon = false;
    for (let hour = 0; hour < 24; hour += 0.25) {
      setHour(hour);
      const when = `${name} at ${hour}`;
      // the eye never opens so wide or shuts so far that the picture is white or black
      assert.ok(env.exposure > 0.4 && env.exposure < 8, `${when}: exposure ${env.exposure}`);
      // one sees between about 5 and 60 km through the haze at sea level
      assert.ok(env.fogDensity > 1 / 60000 && env.fogDensity < 1 / 5000, `${when}: haze ${env.fogDensity}`);
      assert.ok(env.mistDensity >= 0 && env.mistDensity < 1 / 500, `${when}: mist ${env.mistDensity}`);
      assert.ok(env.cloudCover >= 0 && env.cloudCover <= 1 && env.cloudBaseM === mood.baseM, when);
      for (const key of colours) {
        for (const part of [env[key].r, env[key].g, env[key].b]) assert.ok(Number.isFinite(part) && part >= 0, `${when}: ${key}`);
      }
      // no light grazes the ground so low that a shader divides by nearly nothing
      assert.ok(env.sunDir.y >= 0.049 && Math.abs(env.sunDir.length() - 1) < 1e-6, `${when}: the key light`);
      assert.ok(Math.abs(env.cloudLightDir.length() - 1) < 1e-6, `${when}: the clouds' light`);
      // shadows are drawn (and paid for) only when a sun one can see throws them
      if (env.night > 0.5) assert.equal(env.sunUp, false, `${when}: shadows by night`);
      if (mood.overcast >= 0.5) assert.equal(env.sunUp, false, `${when}: shadows under a closed deck`);
      if (hour === 13) shadowsAtNoon = env.sunUp;
      assert.ok(env.moonShow >= 0 && env.moonShow <= 1 && env.starlight >= 0 && env.starlight <= 1, when);
    }
    assert.equal(shadowsAtNoon, mood.overcast < 0.5, `${name}: shadows at noon`);
  }
  setMood(DEFAULT_MOOD);
});

test('from one weather to another there is no jump, and the sun is gone before its shadows are', () => {
  const names = Object.keys(MOODS);
  for (const from of names) for (const to of names) {
    assert.deepEqual({ ...blendOf(from, to, 0), windFrom: 0 }, { ...moodOf(from), windFrom: 0 });
    assert.equal(blendOf(from, to, 0).windFrom, blendOf(from, to, 1).windFrom, 'the wind keeps its side: the waves stand where they stood');
    assert.deepEqual({ ...blendOf(from, to, 1), windFrom: 0 }, { ...moodOf(to), windFrom: 0 });
    let last = moodOf(from);
    for (let k = 1; k <= 40; k++) {
      const row = blendOf(from, to, k / 40);
      assert.equal(row, blendOf(from, to, k / 40), 'the same object until the next step');
      assert.deepEqual(Object.keys(row).sort(), Object.keys(last).sort());
      assert.ok(Math.abs(row.cumulus - last.cumulus) < 0.03 && Math.abs(row.sun - last.sun) < 0.06 && Math.abs(row.exposure - last.exposure) < 0.03, `${from} ${to} ${k}`);
      if ((row.overcast >= 0.5) !== (last.overcast >= 0.5)) assert.ok(Math.min(row.sun, last.sun) < 0.12, `${from} ${to}: shadows go at once`);
      last = row;
    }
  }
});
