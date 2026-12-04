import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

const api = loadClassicScripts('js/api/env.js', 'js/api/aircraft.js', 'js/api/map-layers.js');

test('default aircraft weighs the original 1900 kg and has full power', () => {
  const aircraft = api.createAircraft();
  assert.equal(aircraft.emptyMassKg + aircraft.payloadKg + aircraft.fuelKg, 1900);
  assert.equal(aircraft.totalMassKg(), 1900);
  assert.equal(api.aircraftTotalMassKg(aircraft), 1900);
  assert.equal(aircraft.thrustScale(), 1);
  assert.ok(aircraft.fuelKg <= aircraft.fuelCapacityKg);
});

test('total mass follows payload and fuel, and never drops below the stability floor', () => {
  const aircraft = api.createAircraft();
  aircraft.payloadKg = 400;
  aircraft.fuelKg = 100;
  assert.equal(aircraft.totalMassKg(), 1560 + 400 + 100);
  aircraft.emptyMassKg = NaN;
  assert.equal(aircraft.totalMassKg(), api.MIN_TOTAL_MASS_KG);
  aircraft.emptyMassKg = -5000;
  assert.equal(aircraft.totalMassKg(), api.MIN_TOTAL_MASS_KG);
});

test('thrust scale is zero when the engine is off or the scale is invalid', () => {
  const aircraft = api.createAircraft();
  aircraft.engine.powerScale = 0.6;
  assert.equal(aircraft.thrustScale(), 0.6);
  aircraft.engine.running = false;
  assert.equal(aircraft.thrustScale(), 0);
  aircraft.engine.running = true;
  aircraft.engine.powerScale = NaN;
  assert.equal(aircraft.thrustScale(), 0);
  aircraft.engine.powerScale = -1;
  assert.equal(aircraft.thrustScale(), 0);
});

test('default environment is still air and the original sea', () => {
  const env = api.createEnv();
  const out = { x: 9, y: 9, z: 9 };
  assert.equal(env.wind(100, 50, -200, 12, out), out);
  assert.deepEqual(out, { x: 0, y: 0, z: 0 });
  assert.equal(env.sea.swellScale, 1);
  assert.equal(env.sea.whitecaps, 0);
  assert.equal(env.sky.daylight, 1);
  assert.ok(env.fog.density > 0);
});

test('each createEnv() call returns independent objects', () => {
  const a = api.createEnv();
  const b = api.createEnv();
  a.sea.swellScale = 3;
  a.sky.sunDir.y = -1;
  assert.equal(b.sea.swellScale, 1);
  assert.equal(b.sky.sunDir.y, 0.40);
});

function fakeContext() {
  const calls = [];
  return { calls, save: () => calls.push('save'), restore: () => calls.push('restore') };
}

test('map layers are drawn in order with canvas state saved and restored around each', () => {
  const layers = api.createMapLayers();
  const g = fakeContext();
  const view = { unit: 2 };
  layers.addLayer((ctx, v) => ctx.calls.push('a:' + v.unit));
  layers.addLayer(ctx => ctx.calls.push('b'));
  layers.drawLayers(g, view);
  assert.deepEqual(g.calls, ['save', 'a:2', 'restore', 'save', 'b', 'restore']);
});

test('a failing map layer is reported, restored and does not stop later layers', () => {
  const errors = [];
  const layers = api.createMapLayers(err => errors.push(err.message));
  const g = fakeContext();
  layers.addLayer(() => {
    throw new Error('bad layer');
  });
  layers.addLayer(ctx => ctx.calls.push('ok'));
  layers.drawLayers(g, {});
  assert.deepEqual(errors, ['bad layer']);
  assert.deepEqual(g.calls, ['save', 'restore', 'save', 'ok', 'restore']);
  layers.drawLayers(g, {});
  assert.deepEqual(errors, ['bad layer'], 'the map redraws many times a second: one report per layer');
  assert.equal(g.calls.filter(call => call === 'ok').length, 2);
});

test('addLayer() returns a function that removes the layer', () => {
  const layers = api.createMapLayers();
  const g = fakeContext();
  const remove = layers.addLayer(ctx => ctx.calls.push('x'));
  remove();
  layers.drawLayers(g, {});
  assert.deepEqual(g.calls, []);
});
