// A mark laid on the ground (js/core/ground-decal-model.js): it lies exactly on the terrain as drawn (a grid cut into
// triangles), on steep and rough slopes too, so it neither floats nor sinks into the slope; it covers its ellipse and
// stays off the lake.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

loadClassicScripts('js/core/ground-decal-model.js');
const { drawnGroundHeight, planGroundDecal } = globalThis;

// rough, steep made-up ground: a 35-degree slope with bumps of a few metres
const ROUGH = (x, z) => 0.7 * x + 4 * Math.sin(x * 0.21) * Math.cos(z * 0.17) + 2.5 * Math.sin(z * 0.43 + 1) + 120;
const STEP = 1000 / 128;

test('the drawn ground: the terrain\'s height at the grid\'s vertices, flat across each triangle', () => {
  for (const [x, z] of [[0, 0], [STEP * 3, -STEP * 7]]) near(drawnGroundHeight(ROUGH, x, z, STEP), ROUGH(x, z), 1e-9);
  // flat across a triangle: the middle of an edge is the mean of its ends
  const x0 = STEP * 5;
  const z0 = STEP * 2;
  near(drawnGroundHeight(ROUGH, x0 + STEP / 2, z0, STEP), (ROUGH(x0, z0) + ROUGH(x0 + STEP, z0)) / 2, 1e-9);
  near(drawnGroundHeight(ROUGH, x0 + STEP / 2, z0 + STEP / 2, STEP), (ROUGH(x0 + STEP, z0) + ROUGH(x0, z0 + STEP)) / 2, 1e-9, 'the diagonal');
});

function near(a, b, tolerance, what) {
  assert.ok(Math.abs(a - b) <= tolerance, `${what || 'value'}: ${a} is not within ${tolerance} of ${b}`);
}

test('the mark lies on the drawn ground, lifted a few centimetres, everywhere on a rough slope', () => {
  const ax = Math.cos(0.6);
  const az = Math.sin(0.6);
  const d = planGroundDecal(ROUGH, 312.3, -87.1, ax, az, 55, 30, STEP, 0.08, 0);
  assert.ok(d && d.indices.length > 0);
  const P = d.positions;
  // inside every triangle (its middle and points along its edges) the mark is 8 cm above the ground as drawn
  for (let t = 0; t < d.indices.length; t += 3) {
    const v = [0, 1, 2].map(k => d.indices[t + k] * 3);
    for (const w of [[1 / 3, 1 / 3, 1 / 3], [0.5, 0.5, 0], [0.1, 0.2, 0.7], [0, 0.5, 0.5]]) {
      const x = w[0] * P[v[0]] + w[1] * P[v[1]] + w[2] * P[v[2]];
      const y = w[0] * P[v[0] + 1] + w[1] * P[v[1] + 1] + w[2] * P[v[2] + 1];
      const z = w[0] * P[v[0] + 2] + w[1] * P[v[1] + 2] + w[2] * P[v[2] + 2];
      near(y - drawnGroundHeight(ROUGH, x, z, STEP), 0.08, 1e-3, `triangle ${t / 3}`);
    }
  }
});

test('the mark covers its ellipse, and its texture runs over it from edge to edge', () => {
  const d = planGroundDecal(() => 10, 0, 0, 1, 0, 40, 20, STEP, 0.05, 0);
  const P = d.positions;
  let maxX = 0;
  let maxZ = 0;
  for (let t = 0; t < d.indices.length; t++) {
    const v = d.indices[t];
    maxX = Math.max(maxX, Math.abs(P[v * 3]));
    maxZ = Math.max(maxZ, Math.abs(P[v * 3 + 2]));
  }
  assert.ok(maxX >= 40 && maxX < 40 + STEP, `along: ${maxX}`);
  assert.ok(maxZ >= 20 && maxZ < 20 + STEP, `across: ${maxZ}`);
  // the uv of a vertex is its place in the ellipse's box
  for (let v = 0; v < P.length / 3; v++) {
    near(d.uvs[v * 2], 0.5 + 0.5 * P[v * 3] / 40, 1e-5);
    near(d.uvs[v * 2 + 1], 0.5 + 0.5 * P[v * 3 + 2] / 20, 1e-5);
  }
});

test('the mark stays off the lake: no cell where the ground is under water', () => {
  const shore = (x, z) => x * 0.5; // the shore runs along x = 0, the lake to the west
  const d = planGroundDecal(shore, 0, 0, 1, 0, 40, 40, STEP, 0.05, 0.3);
  for (let t = 0; t < d.indices.length; t++) assert.ok(shore(d.positions[d.indices[t] * 3], 0) >= 0.3);
  assert.equal(planGroundDecal(() => -5, 0, 0, 1, 0, 40, 40, STEP, 0.05, 0.3), null);
});
