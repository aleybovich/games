// How a windsock's cloth lies in the wind (js/features/wind/windsock-cloth-model.js): one continuous tube from the
// hoop to the tail, straight out in a full wind, bending down smoothly in a lighter one, hanging from the hoop's top
// rim in still air.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WINDSOCK } from '../../js/features/wind/config.js';
import {
  clothRingCount, createClothRings, fillAt, poseCloth, radiusAt, ringPoint, swayAt,
} from '../../js/features/wind/windsock-cloth-model.js';

const DEG = Math.PI / 180;
const FULL_KT = WINDSOCK.ktPerSegment * WINDSOCK.segments;
const R0 = WINDSOCK.mouthRadiusM;
const STEP_M = WINDSOCK.lengthM / (clothRingCount() - 1);
const POST_CLEAR_M = 0.12; // the post's radius at its top (windsock-view.js) and a little air
const SIDES = 24;
const SPEEDS = [];
for (let kt = 0; kt <= 25; kt += 0.25) SPEEDS.push(kt);
const near = (actual, expected, tolerance = 1e-9) => Math.abs(actual - expected) <= tolerance;

const pose = (kt, timeS = 0) => poseCloth(kt, timeS, createClothRings());
/** The point where the cloth leaves ring's upper side (the upper seam) and its lower side (the lower seam). */
const upperSeam = ring => ringPoint(ring, 0, {});
const lowerSeam = ring => ringPoint(ring, Math.PI, {});
const angleBetween = (ax, ay, bx, by) => Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by) / Math.hypot(ax, ay) / Math.hypot(bx, by))));
const tipOf = rings => rings[rings.length - 1];

test('the first ring is the hoop: round, upright, at the origin, in every wind', () => {
  for (const kt of [0, 3, 8, 15, 30]) {
    const hoop = pose(kt)[0];
    assert.deepEqual([hoop.cx, hoop.cy, hoop.cz, hoop.a, hoop.b], [0, 0, 0, R0, R0], `at ${kt} kt`);
    assert.ok(near(hoop.tx, 1) && near(hoop.ny, 1), 'its plane faces downwind');
    for (let q = 0; q < SIDES; q++) {
      const p = ringPoint(hoop, (q / SIDES) * 2 * Math.PI, {});
      assert.ok(near(p.x, 0) && near(Math.hypot(p.y, p.z), R0, 1e-9), 'its points lie on the hoop');
    }
  }
});

/** The largest turn (radians) between neighbouring steps of a line of points. */
function sharpestTurn(points) {
  let sharpest = 0;
  for (let i = 2; i < points.length; i++) {
    const a = points[i - 2];
    const b = points[i - 1];
    const c = points[i];
    const ab = [b.x - a.x, b.y - a.y, b.z - a.z];
    const bc = [c.x - b.x, c.y - b.y, c.z - b.z];
    const cos = (ab[0] * bc[0] + ab[1] * bc[1] + ab[2] * bc[2]) / Math.hypot(...ab) / Math.hypot(...bc);
    sharpest = Math.max(sharpest, Math.acos(Math.min(1, cos)));
  }
  return sharpest;
}

test('the cloth is continuous: no gaps between rings and no sharp turn anywhere', () => {
  for (const kt of SPEEDS) {
    for (const timeS of [0, 0.7, 1.9]) {
      const rings = pose(kt, timeS);
      const where = `at ${kt} kt, ${timeS} s`;
      for (let i = 1; i < rings.length; i++) {
        const a = rings[i - 1];
        const b = rings[i];
        const gap = Math.hypot(b.cx - a.cx, b.cy - a.cy, b.cz - a.cz);
        assert.ok(gap > 0.2 * STEP_M && gap < 1.25 * STEP_M, `ring ${i} ${where}: the centre moves ${gap} m`);
        const up = upperSeam(b);
        const upBefore = upperSeam(a);
        const seam = Math.hypot(up.x - upBefore.x, up.y - upBefore.y);
        assert.ok(seam < 1.5 * STEP_M, `ring ${i} ${where}: the upper seam moves ${seam} m (the cloth does not stretch)`);
        const turn = angleBetween(a.tx, a.ty, b.tx, b.ty);
        assert.ok(turn < 10 * DEG, `ring ${i} ${where}: the cloth turns ${turn / DEG} degrees from one ring to the next`);
      }
      const centre = rings.map(ring => ({ x: ring.cx, y: ring.cy, z: ring.cz }));
      assert.ok(sharpestTurn(centre) < 15 * DEG, `${where}: the centre line bends ${sharpestTurn(centre) / DEG} degrees`);
      // the cloth itself, along its top and its sides (the lower seam bunches up at the hoop in a calm)
      for (const angle of [0, Math.PI / 2, -Math.PI / 2, Math.PI / 4]) {
        const line = rings.map(ring => ringPoint(ring, angle, {}));
        assert.ok(sharpestTurn(line) < 15 * DEG, `${where}: the cloth at ${angle} bends ${sharpestTurn(line) / DEG} degrees`);
      }
    }
  }
});

test('the cloth never folds through itself: the lower seam never runs backward', () => {
  for (const kt of SPEEDS) {
    const rings = pose(kt);
    for (let i = 1; i < rings.length; i++) {
      const a = lowerSeam(rings[i - 1]);
      const b = lowerSeam(rings[i]);
      const tx = rings[i - 1].tx + rings[i].tx;
      const ty = rings[i - 1].ty + rings[i].ty;
      assert.ok((b.x - a.x) * tx + (b.y - a.y) * ty > 0, `ring ${i} at ${kt} kt`);
    }
  }
});

test('in still air the cloth hangs from the hoop\'s top rim, narrow and flat', () => {
  const rings = pose(0);
  const top = upperSeam(rings[0]);
  assert.ok(near(top.x, 0) && near(top.y, R0), 'the upper seam starts at the top rim');
  for (const ring of rings) {
    const up = upperSeam(ring);
    assert.ok(up.y <= R0 + 1e-9, 'nothing rises above the rim');
    assert.ok(up.x < 1.25 * R0, `the cloth falls close behind the hoop, not out from its centre: ${up.x} m`);
  }
  const hanging = rings.filter(ring => ring.cy < -2 * R0);
  assert.ok(hanging.length > rings.length / 2, 'most of it hangs below the hoop');
  for (const ring of hanging) {
    assert.ok(ring.cx > 0 && ring.cx < R0, `under the top rim, downwind of the post: ${ring.cx} m`);
    assert.ok(ring.ty < -Math.sin(75 * DEG), 'straight down');
    assert.ok(ring.a < 0.65 * ring.b, 'flattened: thinner in its bend than across');
    assert.ok(ring.b < 0.8 * R0, 'narrower than the hoop');
    assert.ok(ring.wrinkle > 0, 'in folds');
  }
  const tip = tipOf(rings);
  assert.ok(tip.cy < -(WINDSOCK.lengthM - 2 * R0), `the tail hangs ${-tip.cy} m below the hoop`);
});

test('from 15 kt the sock stands straight out, round and tapering', () => {
  for (const kt of [FULL_KT, 20, 40]) {
    const rings = pose(kt);
    for (const ring of rings) {
      assert.ok(near(ring.cx, ring.s, 1e-6) && near(ring.cy, 0, 1e-6), `on the axis at ${kt} kt: ${ring.cx}, ${ring.cy}`);
      assert.ok(near(ring.tx, 1) && near(ring.ty, 0), 'pointing straight downwind');
      assert.ok(near(ring.a, radiusAt(ring.s), 1e-9) && near(ring.b, radiusAt(ring.s), 1e-9), 'round');
      assert.equal(ring.wrinkle, 0);
    }
    assert.ok(near(tipOf(rings).cx, WINDSOCK.lengthM, 1e-6));
    assert.ok(near(tipOf(rings).a, WINDSOCK.tailRadiusM, 1e-9));
  }
});

test('the more wind, the further out and the less down, smoothly', () => {
  let last = tipOf(pose(0));
  for (const kt of SPEEDS.slice(1)) {
    const tip = tipOf(pose(kt));
    if (kt <= FULL_KT) {
      assert.ok(tip.cx >= last.cx - 1e-9, `no nearer at ${kt} kt: ${tip.cx} < ${last.cx}`);
      assert.ok(tip.cy >= last.cy - 1e-9, `no lower at ${kt} kt: ${tip.cy} < ${last.cy}`);
      assert.ok(Math.hypot(tip.cx - last.cx, tip.cy - last.cy) < 0.8, `no jump at ${kt} kt`);
    }
    last = tip;
  }
  const half = tipOf(pose(FULL_KT / 2));
  assert.ok(half.cx > 2 && half.cy < -1, `half a sock at half the wind: tail at ${half.cx}, ${half.cy}`);
});

test('the cloth stays clear of the post below the hoop', () => {
  for (const kt of SPEEDS) {
    for (const ring of pose(kt, 0.4)) {
      for (let q = 0; q < SIDES; q++) {
        const p = ringPoint(ring, (q / SIDES) * 2 * Math.PI, {});
        if (p.y < -R0) assert.ok(Math.hypot(p.x, p.z) > POST_CLEAR_M, `at ${kt} kt, ring s ${ring.s}: ${p.x}, ${p.z}`);
      }
    }
  }
});

test('the wind fills the cloth from the mouth outward: none in a calm, all from 15 kt', () => {
  for (let s = 0; s <= WINDSOCK.lengthM; s += 0.3) {
    assert.equal(fillAt(s, 0), 0);
    assert.equal(fillAt(s, FULL_KT), 1);
    let last = 0;
    for (const kt of SPEEDS) {
      const fill = fillAt(s, kt);
      assert.ok(fill >= last && fill <= 1, `fills with the wind at ${s} m`);
      assert.ok(fill <= fillAt(Math.max(0, s - 0.3), kt), 'never fuller than the cloth nearer the mouth');
      last = fill;
    }
  }
});

test('the sway runs down the cloth: none at the hoop, most at the tail, more in a wind', () => {
  let calm = 0;
  let windy = 0;
  for (let t = 0; t < 4; t += 0.05) {
    assert.ok(near(swayAt(0, 20, t), 0));
    calm = Math.max(calm, Math.abs(swayAt(WINDSOCK.lengthM, 0, t)));
    windy = Math.max(windy, Math.abs(swayAt(WINDSOCK.lengthM, 20, t)));
    assert.ok(Math.abs(swayAt(WINDSOCK.lengthM / 2, 20, t)) <= windy + 1e-12);
  }
  assert.ok(windy > 0.1 && windy <= WINDSOCK.cloth.swayM + 1e-12, `the tail sways ${windy} m in a wind`);
  assert.ok(calm < windy / 2, 'and hardly in a calm');
});

test('poseCloth writes into the rings it is given and makes nothing new', () => {
  const rings = createClothRings();
  const objects = rings.slice();
  assert.equal(poseCloth(7, 1.3, rings), rings);
  assert.equal(rings.length, clothRingCount());
  rings.forEach((ring, i) => assert.equal(ring, objects[i]));
  const again = createClothRings();
  poseCloth(7, 1.3, again);
  assert.deepEqual(again, rings, 'the same wind and time lay it out the same');
  assert.equal(rings[0].band, 0);
  assert.equal(tipOf(rings).band, WINDSOCK.segments - 1);
});
