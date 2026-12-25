// Every mission names a weather the engine has, and every weather is a full row of sane numbers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MISSIONS } from '../../js/model/missions.js';
import { MOODS, DEFAULT_MOOD, moodOf } from '../../js/engine/moods.js';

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
  }
});

test('a name the table does not have is flown in the fair day', () => {
  assert.equal(moodOf('no-such-weather'), MOODS[DEFAULT_MOOD]);
  assert.equal(moodOf(undefined), MOODS[DEFAULT_MOOD]);
});
