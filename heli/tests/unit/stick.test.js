// The stick under the thumb: how a drag becomes the push the simulation reads, and where the knob stops.
import test from 'node:test';
import assert from 'node:assert/strict';
import { STICK, stickCurve, stickPush } from '../../js/model/stick.js';

const R = STICK.REACH_PX;
/** A thumb dragged `px` from where it landed, `deg` clockwise from straight up the screen. */
const drag = (px, deg) => ({ ...stickPush(Math.sin(deg * Math.PI / 180) * px, -Math.cos(deg * Math.PI / 180) * px) });

test('dead in the middle, gentle near it, full at the rim and no further', () => {
  assert.equal(stickCurve(0.09), 0);
  assert.equal(stickCurve(1), 1);
  assert.equal(stickCurve(-1), -1);
  assert.equal(stickCurve(1.4), 1);
  assert.ok(Math.abs(stickCurve(0.5) - 0.32) < 0.005, 'half the travel is a third of the push');
  assert.deepEqual({ ...stickPush(R, 0) }, { sx: 1, sy: 0, knobX: R, knobY: 0 });
  const up = drag(R, 0);
  assert.ok(up.sy === 1 && up.sx === 0, 'up the screen is forward');
  assert.equal(drag(R, 180).sy, -1);
  assert.equal(drag(R, 270).sx, -1);
  assert.equal(drag(R * 3, 90).sx, 1);
  assert.equal(drag(R / 2, 90).sx, stickCurve(0.5));
});

test('the rim is a square: a drag that is not dead sideways is still the whole turn, and the knob stops where the push does', () => {
  for (const deg of [50, 60, 75, 90, 105, 120, 130]) assert.equal(drag(R * 1.5, deg).sx, 1, deg + ' degrees');
  const corner = drag(R * 2, 45);
  assert.ok(Math.abs(corner.sx - 1) < 1e-9 && Math.abs(corner.sy - 1) < 1e-9, 'up and sideways: both in full');
  assert.ok(Math.abs(corner.knobX - R) < 1e-9 && Math.abs(corner.knobY + R) < 1e-9, 'and the knob is in the corner, not on a circle');
  // the knob never leaves the square, and once it stands still the push has stopped growing
  for (let deg = 0; deg < 360; deg += 7) {
    const at = drag(R * 1.5, deg), further = drag(R * 4, deg);
    assert.ok(Math.abs(at.knobX) <= R + 1e-9 && Math.abs(at.knobY) <= R + 1e-9);
    assert.ok(Math.abs(Math.max(Math.abs(at.knobX), Math.abs(at.knobY)) - R) < 1e-9, 'on the rim');
    assert.ok(Math.abs(at.sx - further.sx) < 1e-9 && Math.abs(at.sy - further.sy) < 1e-9 && Math.abs(at.knobX - further.knobX) < 1e-9);
  }
  const inside = drag(R * 0.5, 30);
  assert.ok(Math.abs(inside.knobX - R * 0.25) < 1e-9, 'inside the rim the knob is under the thumb');
});

test('a hard turn dragged a little off sideways changes no speed, and a push forward does not turn', () => {
  for (const deg of [72, 80, 90, 100, 108]) assert.deepEqual([drag(R * 1.5, deg).sx, drag(R * 1.5, deg).sy], [1, 0], deg + ' degrees');
  for (const deg of [-18, -10, 0, 10, 18]) assert.deepEqual([drag(R * 1.5, deg).sx, drag(R * 1.5, deg).sy], [0, 1], deg + ' degrees');
  const sloppy = drag(R * 1.5, 60);                       // 30 degrees above sideways
  assert.ok(sloppy.sy > 0.15 && sloppy.sy < stickCurve(0.5), 'less than a round rim gave: ' + sloppy.sy);
  // and nothing jumps as the thumb goes round: neighbours a degree apart are close
  let last = drag(R * 1.5, 0);
  for (let deg = 1; deg <= 360; deg++) {
    const now = drag(R * 1.5, deg);
    assert.ok(Math.abs(now.sx - last.sx) < 0.1 && Math.abs(now.sy - last.sy) < 0.1, 'at ' + deg);
    last = now;
  }
  const under = drag(R * 2, 44.99), over = drag(R * 2, 45.01);
  assert.ok(Math.abs(under.sx - over.sx) < 0.001 && Math.abs(under.sy - over.sy) < 0.001, 'nor across the diagonal');
});
