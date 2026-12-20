// The missions' numbers for the aircraft flown (js/features/missions/shared/craft-config.js): RESCUE for the Beaver,
// RESCUE with the airframe's own floats, door and engines for another type.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RESCUE } from '../../js/features/missions/config.js';
import { STANDARD_AIRFRAME, configFor, craftConfig, craftConfigOf } from '../../js/features/missions/shared/craft-config.js';
import { DRAW_IN, drawnInGapM } from '../../js/features/missions/shared/draw-in-model.js';
import { loadClassicScripts } from './helpers/load-classic.js';

const api = loadClassicScripts('js/api/airframes.js');
const { beaver, seaeagle } = api.AIRFRAMES;

test('the standard airframe, or none at all, is RESCUE itself', () => {
  assert.equal(STANDARD_AIRFRAME, api.DEFAULT_AIRFRAME);
  assert.equal(craftConfig(beaver), RESCUE);
  assert.equal(craftConfig(null), RESCUE);
  assert.equal(craftConfig({ id: 'x' }), RESCUE);
  assert.equal(craftConfigOf({ aircraft: {} }), RESCUE, 'a stand-in for sim without airframes');
  assert.equal(craftConfigOf({ aircraft: { shape: () => seaeagle } }), craftConfig(seaeagle));
});

test('the Beaver\'s own people numbers are RESCUE\'s: the two say the same', () => {
  const made = configFor(beaver.people);
  for (const key of Object.keys(RESCUE)) assert.deepEqual(made[key], RESCUE[key], key);
});

test('the Sea Eagle: its floats, door and engines; everything else RESCUE\'s; the same frozen object every time', () => {
  const cfg = craftConfig(seaeagle);
  assert.equal(craftConfig(seaeagle), cfg);
  assert.ok(Object.isFrozen(cfg));
  assert.equal(cfg.FLOAT_X_M, seaeagle.people.floatXM);
  assert.equal(cfg.DOOR_Z_M, seaeagle.people.doorZM);
  assert.equal(cfg.ENGINE_Z_M, seaeagle.people.engineZM);
  assert.equal(cfg.FILLER_Z_M, seaeagle.people.fuelZM);
  assert.equal(cfg.PEOPLE_SCALE, RESCUE.PEOPLE_SCALE);
  assert.deepEqual(Object.keys(cfg).sort(), Object.keys(RESCUE).sort());
  // the people stand on the float: its middle line is the float's, the door within its length
  assert.equal(cfg.FLOAT_X_M, seaeagle.floatTrackM);
  assert.ok(cfg.DOOR_Z_M > cfg.FLOAT_FORE_Z_M && cfg.DOOR_Z_M < cfg.FLOAT_AFT_Z_M);
  assert.ok(cfg.ENGINE_Z_M > cfg.FLOAT_FORE_Z_M && cfg.FILLER_Z_M < cfg.FLOAT_AFT_Z_M);
  assert.ok(cfg.LINE_CLEAT_X_M <= seaeagle.floatOuterM + 0.05 && cfg.LINE_CLEAT_X_M > cfg.FLOAT_X_M);
});

test('a wider float: its middle line lies further off a deck, so the step across and the line\'s pull-in reach further', () => {
  const cfg = craftConfig(seaeagle);
  assert.equal(RESCUE.FLOAT_WIDER_M, 0);
  assert.ok(Math.abs(cfg.FLOAT_WIDER_M - (seaeagle.people.floatHalfWidthM - beaver.people.floatHalfWidthM)) < 1e-12);
  assert.ok(cfg.FLOAT_WIDER_M > 0.1 && cfg.FLOAT_WIDER_M < 0.25);
  assert.ok(Math.abs(cfg.STEP_REACH_M - cfg.FLOAT_HALF_WIDTH_M - (RESCUE.STEP_REACH_M - RESCUE.FLOAT_HALF_WIDTH_M)) < 1e-12, 'the same step from side to boards');
  assert.equal(drawnInGapM(RESCUE), DRAW_IN.TO_GAP_M);
  assert.equal(drawnInGapM(), DRAW_IN.TO_GAP_M);
  assert.ok(Math.abs(drawnInGapM(cfg) - DRAW_IN.TO_GAP_M - cfg.FLOAT_WIDER_M) < 1e-12);
  assert.ok(drawnInGapM(cfg) > cfg.FLOAT_HALF_WIDTH_M + 0.2, 'drawn in, the float is clear of the boards by its fenders');
  assert.ok(drawnInGapM(cfg) <= cfg.STEP_REACH_M, 'and within a step');
});

test('a boat lies as far off the wider float as off the standard one, abeam of the door', () => {
  const cfg = craftConfig(seaeagle);
  const off = c => c.SKIFF_DOCK_X_M - c.FLOAT_X_M - c.FLOAT_HALF_WIDTH_M;
  assert.ok(Math.abs(off(cfg) - off(RESCUE)) < 1e-9);
  assert.ok(Math.abs((cfg.SKIFF_CLEAR_X_M - cfg.SKIFF_DOCK_X_M) - (RESCUE.SKIFF_CLEAR_X_M - RESCUE.SKIFF_DOCK_X_M)) < 1e-9);
  assert.ok(Math.abs((cfg.SKIFF_DOCK_Z_M - cfg.DOOR_Z_M) - (RESCUE.SKIFF_DOCK_Z_M - RESCUE.DOOR_Z_M)) < 1e-9);
});
