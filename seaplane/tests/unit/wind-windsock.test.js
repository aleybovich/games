// How a windsock stands in the wind (js/features/wind/windsock-model.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { WINDSOCK } from '../../js/features/wind/config.js';
import {
  bandDroopRad, bandFill, compassOfYaw, easeAngle, flutterRad, placeBeside, speedKtOf, yawDownwind,
} from '../../js/features/wind/windsock-model.js';

const DEG = Math.PI / 180;
const FULL_KT = WINDSOCK.ktPerSegment * WINDSOCK.segments;
const near = (actual, expected, tolerance = 1e-9) => Math.abs(actual - expected) <= tolerance;

/** The sock as a whole: how far its tip is out from the post and how far below the hoop, in band lengths. */
function tipOf(speedKt) {
  let out = 0;
  let down = 0;
  for (let i = 0; i < WINDSOCK.segments; i++) {
    const droop = bandDroopRad(i, speedKt);
    out += Math.cos(droop);
    down += Math.sin(droop);
  }
  return { out, down };
}

test('speedKtOf turns an air velocity into knots', () => {
  assert.ok(near(speedKtOf(3, 4), 5 * 1.944));
  assert.equal(speedKtOf(0, 0), 0);
});

test('the bands fill one after the other, from the post outward', () => {
  assert.equal(bandFill(0, 0), 0);
  assert.equal(bandFill(0, WINDSOCK.ktPerSegment), 1);
  assert.equal(bandFill(1, WINDSOCK.ktPerSegment), 0);
  assert.equal(bandFill(WINDSOCK.segments - 1, FULL_KT), 1);
  for (let kt = 0; kt <= FULL_KT + 5; kt += 0.5) {
    for (let i = 1; i < WINDSOCK.segments; i++) {
      assert.ok(bandFill(i, kt) <= bandFill(i - 1, kt), `band ${i} is never fuller than band ${i - 1} at ${kt} kt`);
    }
  }
});

test('a band fills smoothly and never beyond full', () => {
  let last = 0;
  for (let kt = 0; kt <= 40; kt += 0.25) {
    const fill = bandFill(2, kt);
    assert.ok(fill >= last && fill <= 1, `fill ${fill} at ${kt} kt`);
    assert.ok(fill - last < 0.2, 'no jump');
    last = fill;
  }
  assert.equal(last, 1);
});

test('in still air the sock hangs down, held open at the hoop', () => {
  assert.ok(near(bandDroopRad(0, 0), WINDSOCK.heldOpenDroopDeg * DEG));
  assert.ok(near(bandDroopRad(1, 0), WINDSOCK.limpDroopDeg * DEG));
  const tip = tipOf(0);
  assert.ok(tip.down > tip.out * 2, `hangs: ${tip.down} down, ${tip.out} out`);
});

test('the sock stands out further with every knot and straight out when full', () => {
  let last = tipOf(0);
  for (let kt = 1; kt <= FULL_KT; kt++) {
    const tip = tipOf(kt);
    assert.ok(tip.out > last.out, `further out at ${kt} kt`);
    assert.ok(tip.down < last.down, `less down at ${kt} kt`);
    last = tip;
  }
  assert.ok(near(last.out, WINDSOCK.segments));
  assert.ok(near(last.down, 0));
  assert.deepEqual(tipOf(FULL_KT + 10), last, 'more wind changes nothing');
});

test('half a sock: at half the full wind the inner bands stand out and the outer ones hang', () => {
  const halfKt = FULL_KT / 2;
  assert.equal(bandDroopRad(0, halfKt), 0);
  assert.ok(near(bandDroopRad(WINDSOCK.segments - 1, halfKt), WINDSOCK.limpDroopDeg * DEG));
});

test('yawDownwind points the sock where the air goes', () => {
  // THREE's rotation.y turns local +x to (cos, -sin) in (x, z)
  const cases = [[5, 0], [0, 5], [-5, 0], [0, -5], [3, -4]];
  for (const [x, z] of cases) {
    const yaw = yawDownwind(x, z);
    const length = Math.hypot(x, z);
    assert.ok(near(Math.cos(yaw), x / length), `x of (${x}, ${z})`);
    assert.ok(near(-Math.sin(yaw), z / length), `z of (${x}, ${z})`);
  }
});

test('compassOfYaw names the direction the sock points to', () => {
  assert.ok(near(compassOfYaw(yawDownwind(0, -5)), 0), 'air going north');
  assert.ok(near(compassOfYaw(yawDownwind(5, 0)), 90), 'east');
  assert.ok(near(compassOfYaw(yawDownwind(0, 5)), 180), 'south');
  assert.ok(near(compassOfYaw(yawDownwind(-5, 0)), 270), 'west');
  const wrapped = compassOfYaw(yawDownwind(5, 0) + 4 * Math.PI);
  assert.ok(near(wrapped, 90, 1e-6), 'whole turns do not matter');
});

test('easeAngle goes the short way round and arrives', () => {
  assert.ok(near(easeAngle(0, 1, 0.5), 0.5));
  assert.ok(near(easeAngle(170 * DEG, -170 * DEG, 0.5), 180 * DEG), 'across the back, not through zero');
  assert.ok(near(easeAngle(-170 * DEG, 170 * DEG, 0.5), -180 * DEG));
  assert.ok(near(easeAngle(0.3, 2, 1), 2));
  assert.equal(easeAngle(0.3, 2, 0), 0.3);
  assert.ok(near(easeAngle(0.3, 2, 5), 2), 'a share above one does not overshoot');
  let angle = 3;
  for (let i = 0; i < 200; i++) angle = easeAngle(angle, -3, 0.1);
  assert.ok(near(Math.cos(angle), Math.cos(-3), 1e-6) && near(Math.sin(angle), Math.sin(-3), 1e-6));
});

test('a limp sock does not wag; a full one wags by flutterDeg at most', () => {
  let widest = 0;
  for (let t = 0; t < 5; t += 0.01) {
    assert.ok(near(flutterRad(0, t), 0));
    widest = Math.max(widest, Math.abs(flutterRad(FULL_KT + 5, t)));
    assert.ok(Math.abs(flutterRad(FULL_KT / 2, t)) < WINDSOCK.flutterDeg * DEG * 0.5);
  }
  assert.ok(widest > WINDSOCK.flutterDeg * DEG * 0.95 && widest <= WINDSOCK.flutterDeg * DEG + 1e-12, `widest ${widest}`);
});

test('placeBeside: ahead is where the heading points, right is to its right', () => {
  const north = placeBeside({ x: 10, z: 20, heading: 0 }, 60, 26);
  assert.ok(near(north.x, 36) && near(north.z, -40), 'heading north: ahead is -z, right is +x');
  const east = placeBeside({ x: 0, z: 0, heading: Math.PI / 2 }, 60, 26);
  assert.ok(near(east.x, 60) && near(east.z, 26), 'heading east: ahead is +x, right is +z');
  const south = placeBeside({ x: 0, z: 0, heading: Math.PI }, 60, 26);
  assert.ok(near(south.x, -26) && near(south.z, 60));
});
