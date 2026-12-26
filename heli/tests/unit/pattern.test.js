// The ground pattern (model/pattern.js): every point lies in one district, a district is the same from any of
// its points, its axes turn there and back, and its numbers stay inside what the shader and the planter expect.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  districtAt, districtOf, ihash, toU, toV, toX, toZ, beltOnLowU, beltOnLowV, hashAt,
  DISTRICT_M, BLOCK_MIN_M, BLOCK_STEP_M, BLOCK_STEPS, PIVOT_MIN_M, PIVOT_STEP_M, PIVOT_STEPS,
} from '../../js/model/pattern.js';

test('ihash is a whole number of 32 bits, the same every time, and spreads its bits', () => {
  assert.equal(ihash(3, -7), ihash(3, -7));
  let ones = 0;
  for (let i = -40; i < 40; i++) {
    for (let j = -40; j < 40; j++) {
      const h = ihash(i, j);
      assert.ok(Number.isInteger(h) && h >= 0 && h <= 0xffffffff);
      ones += h & 1;
    }
  }
  assert.ok(ones > 2900 && ones < 3500, `the lowest bit is set about half the time (${ones} of 6400)`);
});

test('a district has blocks of a sensible size and a direction within a quarter turn', () => {
  const d = {};
  let pivots = 0, count = 0;
  for (let z = -60000; z <= 60000; z += 2900) {
    for (let x = -120000; x <= 120000; x += 2900) {
      districtAt(x, z, d);
      count++;
      assert.ok(Math.abs(d.cos * d.cos + d.sin * d.sin - 1) < 1e-12 && d.cos > 0 && d.sin >= 0);
      assert.ok(d.seamM >= 0 && d.seamM < DISTRICT_M);
      if (d.pivots) {
        pivots++;
        assert.equal(d.blockU, d.blockV);
        assert.ok(d.blockU >= PIVOT_MIN_M && d.blockU <= PIVOT_MIN_M + PIVOT_STEP_M * (PIVOT_STEPS - 1));
      } else {
        assert.ok(d.blockU >= BLOCK_MIN_M && d.blockU <= BLOCK_MIN_M + BLOCK_STEP_M * (BLOCK_STEPS - 1));
        assert.ok([1, 1.5, 2].includes(d.blockV / d.blockU));
      }
      assert.ok(Number.isInteger(d.saltU) && Number.isInteger(d.saltV) && d.saltU < 256 && d.saltV < 256);
    }
  }
  assert.ok(pivots > count * 0.04 && pivots < count * 0.25, `some districts are irrigated, most are not (${pivots} of ${count})`);
});

test('a district is the same seen from any point in it, and districtOf gives it back from its number', () => {
  const a = {}, b = {}, c = {};
  for (let k = 0; k < 400; k++) {
    const x = (ihash(k, 1) / 2 ** 32 - 0.5) * 240000, z = (ihash(k, 2) / 2 ** 32 - 0.5) * 130000;
    districtAt(x, z, a);
    // a step shorter than the way to the seam stays in the district
    const step = Math.min(a.seamM * 0.9, 300), angle = k * 0.7;
    districtAt(x + Math.cos(angle) * step, z + Math.sin(angle) * step, b);
    assert.equal(b.id, a.id);
    districtOf(a.ci, a.cj, c);
    for (const key of ['id', 'midX', 'midZ', 'cos', 'sin', 'blockU', 'blockV', 'saltU', 'saltV', 'pivots']) assert.equal(c[key], a[key], key);
  }
});

test('across a seam the district changes, and the seam is where the distance says', () => {
  const a = {}, b = {};
  let crossed = 0, near = 0;
  for (let k = 0; k < 2000; k++) {
    const x = (ihash(k, 5) / 2 ** 32 - 0.5) * 200000, z = (ihash(k, 6) / 2 ** 32 - 0.5) * 100000;
    districtAt(x, z, a);
    if (a.seamM > 300) continue;
    near++;
    // somewhere on a circle a little wider than the distance to the seam lies another district
    let other = false;
    for (let t = 0; t < 256 && !other; t++) {
      const angle = t / 256 * Math.PI * 2;
      other = districtAt(x + Math.cos(angle) * (a.seamM + 3), z + Math.sin(angle) * (a.seamM + 3), b).id !== a.id;
    }
    if (other) crossed++;
  }
  assert.ok(near > 100 && crossed === near, `${crossed} of ${near}`);
});

test("a district's axes turn a point there and back", () => {
  const d = districtAt(51234.5, -20987.25, {});
  const u = toU(d, 51234.5, -20987.25), v = toV(d, 51234.5, -20987.25);
  assert.ok(Math.abs(toX(d, u, v) - 51234.5) < 1e-6 && Math.abs(toZ(d, u, v) + 20987.25) < 1e-6);
});

test('a graphics chip that gets the direction a little wrong still paints a belt within a metre of its trees', () => {
  // the shader works the direction out by a division and a square root (a few parts in ten million off at
  // worst); even the error a chip is allowed in sine and cosine, some 2e-4 of a turn's radian, must stay small
  const d = {}, bent = {};
  let farthest = 0, worst = 0;
  for (let k = 0; k < 4000; k++) {
    const x = (ihash(k, 31) / 2 ** 32 - 0.5) * 250000, z = (ihash(k, 32) / 2 ** 32 - 0.5) * 137000;
    districtAt(x, z, d);
    farthest = Math.max(farthest, Math.hypot(x - d.midX, z - d.midZ));
    const angle = Math.atan2(d.sin, d.cos) + 2e-4;
    Object.assign(bent, d, { cos: Math.cos(angle), sin: Math.sin(angle) });
    // where the chip would paint this point's block edge, against where the planter stands the tree
    worst = Math.max(worst, Math.abs(toU(bent, x, z) - toU(d, x, z)), Math.abs(toV(bent, x, z) - toV(d, x, z)));
  }
  assert.ok(farthest < 3600, `no point is farther than a district's width from its middle (${farthest.toFixed(0)} m)`);
  assert.ok(worst < 1, `the belt moves ${worst.toFixed(2)} m`);
  // and far from the origin a district's own axes still turn a point there and back to the millimetre
  const far = districtAt(-120000.25, 64000.5, {});
  assert.ok(Math.abs(toX(far, toU(far, -120000.25, 64000.5), toV(far, -120000.25, 64000.5)) + 120000.25) < 1e-6);
  assert.ok(Math.abs(toU(far, far.midX, far.midZ)) < 1e-9 && Math.abs(toV(far, far.midX, far.midZ)) < 1e-9);
});

test('belts stand on some edges, never in an irrigated district, and the table says the same on every call', () => {
  const d = {};
  let dry = null, wet = null;
  for (let x = -100000; x < 100000 && !(dry && wet); x += 2000) {
    districtAt(x, 0, d);
    if (d.pivots && !wet) wet = { ...d };
    if (!d.pivots && !dry) dry = { ...d };
  }
  let lowU = 0, lowV = 0;
  for (let cv = 0; cv < 30; cv++) {
    for (let cu = 0; cu < 30; cu++) {
      lowU += beltOnLowU(dry, cu, cv) ? 1 : 0;
      lowV += beltOnLowV(dry, cu, cv) ? 1 : 0;
      assert.equal(beltOnLowU(wet, cu, cv), false);
      assert.equal(beltOnLowV(wet, cu, cv), false);
    }
  }
  assert.ok(lowU > 300 && lowU < 600 && lowV > 250 && lowV < 500, `${lowU} ${lowV}`);
  assert.equal(hashAt(-1, -1, 0), hashAt(255, 255, 0));
});
