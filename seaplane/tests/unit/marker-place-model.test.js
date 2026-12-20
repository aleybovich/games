// Where a HUD marker of a place in the world goes (js/core/marker-place-model.js): a pin in view, an arrow at the
// screen's edge out of view or behind, never on the HUD's boxes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

loadClassicScripts('js/core/marker-place-model.js');
const { defaultMarkerPlaceConfig, markerScreenOffset, markerInView, markerClearHeight, clearAlongRay, placeEdgeArrow, placeMarker } = globalThis;

const CFG = defaultMarkerPlaceConfig();
const PHONE = { W: 390, H: 844 };
const DESKTOP = { W: 1100, H: 620 };
const MARK = { w: 62, h: 35 };
const NONE = new Float32Array(0);

/** A flat box array from [left, top, right, bottom] boxes. */
const boxes = (...list) => Float32Array.from(list.flat());
const offset = (xc, yc, w, screen) => markerScreenOffset(xc, yc, w, screen.W, screen.H, {});
const place = (off, screen, list = NONE, size = MARK) =>
  placeMarker(off, screen.W, screen.H, size.w, size.h, list, list.length / 4, CFG, {});

/** Clip coordinates of a point in the camera's frame (x right, y up, -z ahead) for a 60 degree vertical view. */
function clip(x, y, z, aspect) {
  const f = 1 / Math.tan(30 * Math.PI / 180);
  return [f / aspect * x, f * y, -z];
}
const inside = (at, screen, size = MARK) =>
  at.x - size.w / 2 >= 0 && at.x + size.w / 2 <= screen.W && at.y - size.h / 2 >= 0 && at.y + size.h / 2 <= screen.H;
const covers = (at, list, size = MARK) => {
  for (let i = 0; i < list.length; i += 4) {
    const l = at.x - size.w / 2, r = at.x + size.w / 2, t = at.y - size.h / 2, b = at.y + size.h / 2;
    if (l < list[i + 2] && r > list[i] && t < list[i + 3] && b > list[i + 1]) return true;
  }
  return false;
};

test('a point ahead is projected; ahead and inside the edge band is in view', () => {
  const o = offset(0.5, -0.25, 1, PHONE);
  assert.deepEqual(o, { dx: 0.5 * 195, dy: 0.25 * 422, ahead: true });
  assert.equal(markerInView(o, PHONE.W, PHONE.H, CFG), true);
  assert.equal(markerInView(offset(0.9, 0, 1, PHONE), PHONE.W, PHONE.H, CFG), false, 'within 60 px of the edge');
});

test('a point behind the camera is not mirrored: behind and to the left points left, behind and below points down', () => {
  const left = offset(...clip(-10, 0, 50, PHONE.W / PHONE.H), PHONE);
  assert.equal(left.ahead, false);
  assert.ok(left.dx < 0 && Math.abs(left.dy) < 1e-6, JSON.stringify(left));
  assert.ok(Math.hypot(left.dx, left.dy) > PHONE.W, 'far outside the screen');
  const below = offset(...clip(0, -30, 20, PHONE.W / PHONE.H), PHONE);
  assert.ok(below.dy > 0 && Math.abs(below.dx) < 1e-6);
  const straight = offset(0, 0, -5, PHONE);
  assert.ok(straight.dy > 0 && straight.dx === 0, 'straight behind: down');
  assert.equal(markerInView(left, PHONE.W, PHONE.H, CFG), false);
});

test('the owner\'s case: a dock 400 m away and 475 m below is out of view; its arrow is at the foot, pointing down', () => {
  // level camera, the dock ahead and 50 degrees down: under a 60 degree view (30 down at most)
  const off = offset(...clip(0, -475, -400, PHONE.W / PHONE.H), PHONE);
  assert.equal(off.ahead, true);
  assert.equal(markerInView(off, PHONE.W, PHONE.H, CFG), false);
  const at = place(off, PHONE);
  assert.equal(at.edge, true);
  assert.equal(at.clear, true);
  assert.equal(at.x, PHONE.W / 2);
  assert.equal(at.y, PHONE.H - CFG.edgePx);
  assert.equal(at.angleDeg, 180, 'an arrow drawn pointing up turned to point down');
});

test('an edge arrow moves in along its line past a HUD box at the foot of an upright phone', () => {
  // the throttle column, the WORK chip and FLAPS across the foot (390 x 844, measured in the game)
  const foot = boxes([10, 570, 160, 830], [166, 786, 226, 830], [292, 745, 382, 830]);
  const down = place(offset(...clip(0, -475, -400, PHONE.W / PHONE.H), PHONE), PHONE, foot);
  assert.equal(down.edge, true);
  assert.equal(down.clear, true);
  assert.equal(down.x, PHONE.W / 2, 'still straight below the middle: it points the same way');
  assert.ok(down.y + MARK.h / 2 + CFG.gapPx <= 786 + 0.02 && down.y > 700, `just above the WORK chip: ${down.y}`);
  assert.equal(covers(down, foot), false);
  // down and to the left: in along the diagonal, above the throttle column
  const diag = place({ dx: -300, dy: 300, ahead: true }, PHONE, foot);
  assert.equal(covers(diag, foot), false);
  assert.ok(Math.abs((diag.x - PHONE.W / 2) + (diag.y - PHONE.H / 2)) < 0.05, 'on the 45 degree line');
  assert.equal(diag.angleDeg, 225, 'an arrow drawn pointing up turned to point down and left');
});

test('a target behind the aircraft has its arrow on the screen and clear of the boxes, at phone and desktop size', () => {
  const foot = boxes([10, 570, 160, 830], [166, 786, 226, 830], [292, 745, 382, 830]);
  for (const [screen, list] of [[PHONE, foot], [DESKTOP, boxes([12, 12, 300, 80], [880, 400, 1090, 610])]]) {
    for (const [x, y] of [[0, -20], [-40, -5], [60, 10], [5, -1]]) {
      const at = place(offset(...clip(x, y, 300, screen.W / screen.H), screen), screen, list);
      assert.equal(at.edge, true);
      assert.ok(inside(at, screen), `whole on the screen: ${JSON.stringify(at)}`);
      assert.equal(covers(at, list), false, `clear of the boxes: ${JSON.stringify(at)}`);
      const want = Math.atan2(-y, x) * 180 / Math.PI + 90; // screen y runs down
      const got = ((at.angleDeg - want) % 360 + 540) % 360 - 180;
      assert.ok(Math.abs(got) < 1e-6, `points the way to turn: ${at.angleDeg} for ${want}`);
    }
  }
});

test('an arrow whose label would run off the screen is kept far enough in', () => {
  const wide = { w: 160, h: 35 };
  const at = place({ dx: -5000, dy: 0, ahead: true }, PHONE, NONE, wide);
  assert.equal(at.x, wide.w / 2 + CFG.screenPx);
  assert.equal(at.y, PHONE.H / 2);
});

test('with nothing clear on its line before the middle, the arrow stays at the edge over the box', () => {
  const wall = boxes([0, 300, 390, 844]);
  const at = place({ dx: 0, dy: 2000, ahead: true }, PHONE, wall);
  assert.equal(at.clear, false);
  assert.equal(at.y, PHONE.H - CFG.edgePx);
});

test('a pin in view stays on its target when clear, and moves up or down just clear of a box', () => {
  const clear = place({ dx: 0, dy: 0, ahead: true }, PHONE);
  assert.deepEqual([clear.edge, clear.clear, clear.x, clear.y], [false, true, 195, 422]);
  const map = boxes([200, 142, 380, 310]);
  const under = place({ dx: 80, dy: -150, ahead: true }, PHONE, map);
  assert.equal(under.edge, false);
  assert.equal(under.x, 275, 'keeps its place across the screen');
  assert.equal(under.y, 310 + CFG.gapPx + MARK.h, 'its pin just below the map');
  assert.equal(markerClearHeight(map, 1, 275, 300, 62, 35, 0, 43, 836, 4), 349);
});

test('clearAlongRay settles past several boxes in a row and gives NaN before tMin', () => {
  const row = boxes([-10, 100, 10, 120], [-10, 60, 10, 90]);
  const t = clearAlongRay(0, 0, 0, 1, 115, 0, 5, 5, row, 2);
  assert.ok(Math.abs(t - 55) < 0.02, `stops before the nearer box: ${t}`);
  assert.ok(Number.isNaN(clearAlongRay(0, 0, 0, 1, 115, 60, 5, 5, row, 2)));
  const edge = placeEdgeArrow({ dx: 0, dy: -1, ahead: false }, 390, 844, 62, 35, NONE, 0, CFG, {});
  assert.deepEqual([edge.x, edge.y, edge.angleDeg], [195, 60, 0]);
});
