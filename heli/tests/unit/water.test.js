// The water's look (engine/water.js): what the wind makes of it, the wave picture, how far each cell lies from the
// open sea on the real map, and the rules its piece of shader must keep on a phone's graphics chip.
import test from 'node:test';
import assert from 'node:assert/strict';
import { useThreeInNode } from '../harness/three-cache.mjs';
import { realMap } from './real-map.mjs';
import { MOODS } from '../../js/engine/moods.js';
import { GRID_W, GRID_H, place } from '../../js/model/geo.js';
import { COVER } from '../../js/model/mapdata.js';

useThreeInNode();
const water = await import('../../js/engine/water.js');

test('more wind makes steeper waves, more swell, less glassy water, a duller mirror and more whitecaps; a still morning has none', () => {
  let before = water.seaState(0);
  assert.ok(before.whitecaps > 1, 'no crest breaks in a calm');
  for (let wind = 0.5; wind <= 12; wind += 0.5) {
    const now = water.seaState(wind);
    assert.ok(now.slope > before.slope && now.swell >= before.swell && now.glassy <= before.glassy && now.whitecaps <= before.whitecaps, `at ${wind} m/s`);
    assert.ok(now.mirror >= before.mirror && now.mirror > 0 && now.mirror < 1, `the mirror at ${wind} m/s`);
    assert.ok(now.slope > 0.2 && now.slope < 2 && now.swell > 0 && now.swell <= 1, `at ${wind} m/s`);
    before = now;
  }
  // every weather's wind gives a sea the shader can draw, and the windiest of them has whitecaps
  const states = Object.values(MOODS).map(mood => water.seaState(mood.wind));
  assert.ok(states.every(state => Number.isFinite(state.slope + state.swell + state.glassy + state.whitecaps)));
  assert.ok(states.some(state => state.whitecaps < 1) && states.some(state => state.whitecaps > 1));
});

test('the wave picture repeats, is centred, and its slopes are the slopes of its height', () => {
  const bytes = water.waveBytes(), N = Math.sqrt(bytes.length / 4);
  assert.equal(N, 256);
  const mean = [0, 0, 0, 0];
  for (let i = 0; i < N * N; i++) for (let c = 0; c < 4; c++) mean[c] += bytes[i * 4 + c] / (N * N);
  for (let c = 0; c < 4; c++) assert.ok(Math.abs(mean[c] - 127.5) < 6, `channel ${c} averages ${mean[c]}`);
  // where the height climbs along +u the stored slope along the wind is positive, across +v the other one: the two
  // agree in sign on most texels, across the picture's edge too (it repeats)
  let alongAgrees = 0, acrossAgrees = 0, counted = 0, clipped = 0;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = (y * N + x) * 4, east = (y * N + (x + 1) % N) * 4, west = (y * N + (x + N - 1) % N) * 4;
      const south = (((y + 1) % N) * N + x) * 4, north = (((y + N - 1) % N) * N + x) * 4;
      const du = bytes[east] - bytes[west], dv = bytes[south] - bytes[north];
      if (bytes[i + 1] === 0 || bytes[i + 1] === 255) clipped++;
      if (Math.abs(du) < 3 || Math.abs(dv) < 3) continue;
      counted++;
      if (Math.sign(du) === Math.sign(bytes[i + 1] - 127.5)) alongAgrees++;
      if (Math.sign(dv) === Math.sign(bytes[i + 2] - 127.5)) acrossAgrees++;
    }
  }
  assert.ok(counted > 3000, `${counted} texels counted`);
  assert.ok(alongAgrees / counted > 0.8 && acrossAgrees / counted > 0.8, `${alongAgrees} and ${acrossAgrees} of ${counted}`);
  assert.ok(clipped / (N * N) < 0.01, 'hardly a slope is too steep for its byte');
  // the waves run with the wind: steeper along it than across it
  let along = 0, across = 0;
  for (let i = 0; i < N * N; i++) { along += (bytes[i * 4 + 1] - 127.5) ** 2; across += (bytes[i * 4 + 2] - 127.5) ** 2; }
  assert.ok(along > across * 2, 'the crests lie across the wind');
});

test('on the real map the open sea is 0, the limans between, the rivers and closed waters far inland', async () => {
  const map = await realMap();
  const bytes = water.inlandBytes(map.layers[COVER.water], map.shoreDepth);
  const at = (lat, lon) => {
    const p = place(lat, lon);
    return bytes[Math.floor((p.z / 138956 + 0.5) * GRID_H) * GRID_W + Math.floor((p.x / 252289 + 0.5) * GRID_W)];
  };
  assert.equal(at(46.25, 31.3), 0, 'the open sea');
  assert.ok(at(46.5, 30.8) < 40, 'the bay off Odesa');
  const strait = at(46.58, 31.5), liman = at(46.6, 31.9);
  assert.ok(strait > 5 && strait < 80 && liman > strait + 40 && liman < 220, `the strait ${strait}, the liman ${liman}`);
  assert.equal(at(46.972, 31.955), 255, 'the Bug at Mykolaiv');
  assert.equal(at(46.62, 32.61), 255, 'the Dnipro at Kherson');
  assert.equal(at(46.75, 31.15), 255, 'a closed liman');
  // no cell of land beside water is left at nothing while its water has a value: the shore blends evenly
  const wet = map.layers[COVER.water];
  let bare = 0, shores = 0;
  for (let z = 1; z < GRID_H - 1; z++) {
    for (let x = 1; x < GRID_W - 1; x++) {
      const i = z * GRID_W + x;
      if (wet[i] > 127) continue;
      const beside = Math.max(wet[i - 1] > 127 ? bytes[i - 1] : 0, wet[i + 1] > 127 ? bytes[i + 1] : 0, wet[i - GRID_W] > 127 ? bytes[i - GRID_W] : 0, wet[i + GRID_W] > 127 ? bytes[i + GRID_W] : 0);
      if (beside === 0) continue;
      shores++;
      if (bytes[i] === 0) bare++;
    }
  }
  assert.ok(shores > 10000 && bare === 0, `${bare} of ${shores} shore cells`);
});

test('the water\'s shader keeps the rules of a phone\'s graphics chip', () => {
  const glsl = water.WATER_GLSL.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
  // it runs inside a branch of the ground's shader: every look at a picture names the copy it reads
  assert.ok(!/texture2D\s*\(|texture\s*\(/.test(glsl), 'no look that leaves the copy to the chip');
  assert.ok((glsl.match(/textureLod\s*\(/g) || []).length >= 6);
  assert.ok(!/dFdx|dFdy|fwidth/.test(glsl), 'no derivative taken inside the branch');
  // no power of a base that can be negative (the fifth powers are written out), no hash made of a sine
  assert.ok(!/\bpow\s*\(/.test(glsl), 'no pow');
  assert.ok(!/fract\s*\(\s*sin/.test(glsl), 'no sine hash');
  // world metres never meet the clock in the shader: the patterns come from offsets worked out outside it
  assert.ok(!/\bTIME\b/.test(glsl), 'no raw time');
  for (const word of ['half', 'input', 'output', 'sample', 'filter', 'active', 'common', 'fixed', 'packed', 'smooth', 'flat', 'patch', 'cast', 'inline', 'union', 'using', 'long', 'short', 'double', 'public', 'static', 'extern', 'external', 'interface', 'this', 'class', 'template', 'partition', 'resource', 'goto', 'enum', 'typedef', 'namespace', 'sizeof', 'superp', 'unsigned', 'volatile', 'asm', 'noinline']) {
    assert.ok(!new RegExp(`(float|vec[234]|int|bool|,)\\s*${word}\\b`).test(glsl), word);
  }
  // the lever is a uniform with real branches
  assert.ok(/uWaterSet\.x>0\.5/.test(glsl) && (glsl.match(/if\(rich\)/g) || []).length >= 3);
});

test('the lever, the wash and the frame\'s numbers', () => {
  const uniforms = water.waterUniforms;
  water.setWaterDetail(0);
  assert.equal(uniforms.uWaterSet.value[0], 0);
  water.setWaterDetail(1);
  assert.equal(uniforms.uWaterSet.value[0], 1);
  water.setWaterWash(3);
  // 100 km from the map's middle, an hour into a flight: every offset the shader adds is a small number
  water.updateWater({ x: 101234.5, y: 40, z: -65432.1 });
  assert.equal(uniforms.uWaterWind.value[3], 1, 'the wash is a share');
  for (const value of uniforms.uWaveOff.value) assert.ok(value >= 0 && value < 1);
  for (let i = 0; i < 3; i++) assert.ok(uniforms.uSwell.value[i * 4 + 2] >= 0 && uniforms.uSwell.value[i * 4 + 2] < 6.2832);
  const from = uniforms.uWaveFrom.value;
  assert.ok(Number.isInteger(from[0]) && Number.isInteger(from[1]) && Math.abs(from[0] - 101234.5) <= 1024 && Math.abs(from[1] + 65432.1) <= 1024);
  const windLength = Math.hypot(uniforms.uWaterWind.value[0], uniforms.uWaterWind.value[1]);
  assert.ok(Math.abs(windLength - 1) < 1e-6);
  assert.ok(Number.isFinite(uniforms.uWaterClock.value[3]));
});
