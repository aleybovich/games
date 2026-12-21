// The seeded series, the liveries, the flight snapshot, the engine sound's level and Doppler, and the twin's voices.
import test from 'node:test';
import assert from 'node:assert/strict';
import { seededRandom, trafficSeed } from '../../../js/features/traffic/rand-model.js';
import { LIVERIES, TYPES, namedLook, pickLook } from '../../../js/features/traffic/livery-model.js';
import { createFlight, readFlight } from '../../../js/features/traffic/flight-model.js';
import { TWIN_TURBINE, dopplerFactor, engineLevel, twinVoices } from '../../../js/features/traffic/sound-view.js';
import { typeBody } from '../../../js/features/traffic/type-config.js';
import { loadClassicScripts } from '../helpers/load-classic.js';
import { RANGE, UNITS } from '../../../js/features/traffic/config.js';

test('the same seed gives the same series; the traffic seed is not the task seed', () => {
  const a = seededRandom(42), b = seededRandom(42);
  for (let i = 0; i < 10; i++) {
    const v = a();
    assert.equal(v, b());
    assert.ok(v >= 0 && v < 1);
  }
  assert.notEqual(trafficSeed(42), 42);
  assert.equal(trafficSeed(42), trafficSeed(42));
});

test('a look: a type and a livery, the beaver the commoner; by name too', () => {
  const rand = seededRandom(7);
  const counts = {};
  for (let i = 0; i < 2000; i++) {
    const l = pickLook(rand);
    counts[l.type] = (counts[l.type] || 0) + 1;
    assert.ok(LIVERIES.some(x => x.id === l.livery));
    assert.ok(l.look.span > 0 && l.look.length > 0 && l.look.paint.body != null);
  }
  assert.ok(counts.beaver > counts.seaeagle * 2);
  const seaEagle = namedLook({ type: 'seaeagle', livery: 'mail' });
  assert.equal(seaEagle.type, 'seaeagle');
  assert.equal(seaEagle.look.model, 'seaeagle', 'its own model, at its own size');
  assert.deepEqual([seaEagle.look.span, seaEagle.look.length], [1, 1]);
  assert.equal(namedLook({ type: 'beaver', livery: 'mail' }).look.model, 'beaver');
  assert.equal(namedLook({ type: 'nope', livery: 'nope' }).type, TYPES[0].id);
});

test('the flight snapshot in degrees and knots, height above the water', () => {
  const s = {
    pos: { x: 1, y: 102.2, z: 3 }, vel: { x: 0, y: -1, z: -40 }, heading: 10, pitch: 0.1, bank: -0.2, w: { x: 0.05 },
    ias: 40, onWater: false, waterT: 0, airT: 5, throttle: 0.5, rpm: 0.8, wind: { x: 2, z: 0 }, crashed: false, stall: false,
  };
  const f = readFlight(s, createFlight());
  assert.ok(Math.abs(f.heightM - (102.2 - UNITS.FLOAT_DEPTH_M)) < 1e-9);
  assert.ok(Math.abs(f.trackDeg) < 1e-9 || Math.abs(f.trackDeg - 360) < 1e-9);
  assert.ok(Math.abs(f.kt - 40 * UNITS.KT_PER_MS) < 1e-9);
  assert.ok(Math.abs(f.pitchDeg - 0.1 * 180 / Math.PI) < 1e-9);
  assert.equal(f.vsMs, -1);
});

test('the engine heard: louder near, nothing beyond its range; higher closing, lower going', () => {
  assert.equal(engineLevel(0), 1);
  assert.equal(engineLevel(RANGE.soundM + 1), 0);
  assert.ok(engineLevel(200) > engineLevel(800));
  assert.ok(dopplerFactor(50) > 1);
  assert.ok(dopplerFactor(-50) < 1);
  assert.equal(dopplerFactor(0), 1);
});

test('a Sea Eagle is heard as a twin turboprop: the player\'s recipe from outside, fainter with the distance, shifted by its closing speed', () => {
  const api = loadClassicScripts('js/api/engine-sound.js');
  assert.equal(typeBody('seaeagle').sound, TWIN_TURBINE);
  assert.notEqual(typeBody('beaver').sound, TWIN_TURBINE);
  const recipe = api.twinTurbineSound;
  const away = recipe(0.8, { away: true });
  const near = twinVoices(recipe, 0.8, 1, 0);
  const far = twinVoices(recipe, 0.8, 0.25, 0);
  assert.equal(near.humHz, away.humHz);
  assert.equal(near.whineHz, away.whineHz);
  assert.ok(near.humGain > 0 && near.whineGain > 0 && near.hissGain > 0);
  assert.ok(far.humGain < near.humGain && far.whineGain < near.whineGain && far.hissGain < near.hissGain);
  assert.ok(far.whineGain / near.whineGain < far.humGain / near.humGain, 'the whine and the hiss fade sooner than the hum');
  assert.ok(far.lowpassHz < near.lowpassHz, 'the far hum is duller');
  const silent = twinVoices(recipe, 0.8, 0, 0);
  assert.deepEqual([silent.humGain, silent.whineGain, silent.hissGain], [0, 0, 0]);
  const closing = twinVoices(recipe, 0.8, 1, 50);
  const going = twinVoices(recipe, 0.8, 1, -50);
  assert.ok(closing.humHz > near.humHz && closing.whineHz > near.whineHz);
  assert.ok(going.humHz < near.humHz && going.whine2Hz < near.whine2Hz);
  assert.ok(twinVoices(recipe, 1, 1, 0).humHz > twinVoices(recipe, 0.3, 1, 0).humHz, 'higher with the engine speed');
});
