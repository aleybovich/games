import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

const api = loadClassicScripts('js/api/env.js', 'js/api/airframes.js', 'js/api/aircraft.js', 'js/api/map-layers.js');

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

test('the shelter rule has the documented constants and cannot be changed', () => {
  const rule = api.createEnv().shelterRule;
  assert.deepEqual([...rule.distancesM], [60, 150, 350, 700, 1200]);
  assert.equal(rule.heightCapM, 8);
  assert.equal(rule.ratioOpen, 0.002);
  assert.equal(rule.ratioCalm, 0.025);
  assert.ok(Object.isFrozen(rule) && Object.isFrozen(rule.distancesM));
  assert.equal(api.createEnv().shelterRule, rule, 'one shared rule');
});

test('shelter: open water gives 0, land close upwind gives 1, and only upwind land counts', () => {
  const island = (x, z) => (Math.hypot(x, z) < 100 ? 50 : -30); // a 50 m high island of radius 100 m at the origin
  const sea = () => -30;
  // wind blowing toward +x: the lee is on the +x side of the island
  assert.equal(api.shelterFactor(sea, 0, 0, 1, 0), 0);
  assert.equal(api.shelterFactor(island, 200, 0, 1, 0), 1, '150 m probe hits the island: 8 / 150 is above ratioCalm');
  assert.equal(api.shelterFactor(island, -200, 0, 1, 0), 0, 'the windward side is exposed');
  assert.equal(api.shelterFactor(island, 0, 200, 1, 0), 0, 'beside the island is exposed');
  assert.equal(api.shelterFactor(island, 200, 0, 0, 0), 0, 'no wind, no shelter');
  assert.equal(api.shelterFactor(island, 200, 0, 25, 0), 1, 'the wind vector may have any length');
});

test('shelter fades with distance from the land and with low land, following the documented formula', () => {
  const smoothstep = (a, b, x) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const island = (x, z) => (Math.hypot(x, z) < 100 ? 50 : -30);
  // 700 m downwind only the 700 m probe (and no nearer one) lands on the island: ratio 8 / 700
  const far = api.shelterFactor(island, 700, 0, 1, 0);
  assert.ok(Math.abs(far - smoothstep(0.002, 0.025, 8 / 700)) < 1e-12);
  assert.ok(far > 0.2 && far < 0.5);
  assert.equal(api.shelterFactor(island, 2000, 0, 1, 0), 0, 'beyond the last probe');
  // a 2 m skerry counts with its own height, not the cap
  const skerry = (x, z) => (Math.hypot(x, z) < 100 ? 2 : -30);
  const low = api.shelterFactor(skerry, 200, 0, 1, 0);
  assert.ok(Math.abs(low - smoothstep(0.002, 0.025, 2 / 150)) < 1e-12);
  // a diagonal wind looks diagonally upwind
  const d = 150 / Math.SQRT2;
  assert.equal(api.shelterFactor(island, d, d, 1, 1), 1);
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


test('the default look is the original aircraft: the Beaver, scale 1, no paint', () => {
  const STANDARD = { model: 'beaver', span: 1, length: 1, paint: null };
  assert.deepEqual(api.aircraftLook(null), STANDARD);
  assert.deepEqual(api.aircraftLook({}), STANDARD);
  assert.deepEqual(api.aircraftLook('seaeagle'), STANDARD);
});

test('a look names its model: a known one, or the Beaver', () => {
  assert.deepEqual(api.aircraftLook({ model: 'seaeagle' }), { model: 'seaeagle', span: 1, length: 1, paint: null });
  assert.equal(api.aircraftLook({ model: 'otter' }).model, 'beaver');
  assert.equal(api.aircraftLook({ model: 7 }).model, 'beaver');
  assert.equal(api.aircraftLook({ model: 'constructor' }).model, 'beaver');
});

test('a look keeps sane proportions and whole colours; anything else reads as the original', () => {
  assert.deepEqual(api.aircraftLook({ span: 1.16, length: 1.3 }), { model: 'beaver', span: 1.16, length: 1.3, paint: null });
  assert.deepEqual(api.aircraftLook({ span: 0, length: NaN }), { model: 'beaver', span: 1, length: 1, paint: null });
  assert.deepEqual(api.aircraftLook({ span: 9, length: -2 }), { model: 'beaver', span: 1, length: 1, paint: null });
  const look = api.aircraftLook({ paint: { body: 0xe2b02a, accent: 0x1b1c1f, trim: '#fff', nose: 0x1000000, wheels: 0x00ff00 } });
  assert.deepEqual(look.paint, { body: 0xe2b02a, accent: 0x1b1c1f }, 'bad and unknown parts are left out');
  assert.equal(api.aircraftLook({ paint: { body: 1.5 } }).paint, null);
  assert.equal(api.aircraftLook({ paint: {} }).paint, null);
});

test('the map shows an aircraft by its model: a closed outline, the same either side; a Sea Eagle larger, with its engines', () => {
  const layers = api.createMapLayers();
  const beaver = layers.aircraftOutline('beaver');
  const eagle = layers.aircraftOutline('seaeagle');
  assert.equal(layers.aircraftOutline('otter'), beaver, 'a model not known is shown as the Beaver');
  assert.equal(layers.aircraftOutline(undefined), beaver);
  assert.equal(api.mapAircraftOutline('seaeagle'), eagle);
  assert.equal(beaver.size, 1);
  assert.ok(eagle.size > 1.2 && eagle.size < 1.5);
  for (const outline of [beaver, eagle]) {
    const keys = new Set(outline.points.map(p => p.join(',')));
    assert.equal(keys.size, outline.points.length, 'no point twice');
    for (const [x, y] of outline.points) {
      assert.ok(Math.abs(x) <= 0.5 && Math.abs(y) <= 0.5);
      assert.ok(keys.has((x === 0 ? 0 : -x) + ',' + y), `mirrored: ${x},${y}`);
    }
    assert.deepEqual(outline.points[0], [0, -0.5], 'from the nose');
    assert.ok(outline.points.some(([x]) => x === 0.5) && outline.points.some(([x]) => x === -0.5), 'the wing tips');
    assert.ok(Object.isFrozen(outline) && Object.isFrozen(outline.points));
  }
  // the Beaver's is the shape the traffic and the company always drew
  assert.deepEqual(beaver.points.slice(0, 4), [[0, -0.5], [0.07, -0.35], [0.07, -0.12], [0.5, -0.06]]);
  assert.equal(beaver.points.length, 18);
  const ahead = eagle.points.filter(([x, y]) => Math.abs(x) > 0.1 && Math.abs(x) < 0.3 && y < -0.2);
  assert.equal(ahead.length, 4, 'two engines ahead of the wing');
});
