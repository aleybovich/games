// Looking around the aircraft (js/core/orbit-cam-model.js): the drag's angles and clamps, the hold and the eased glide
// back, the geometry the chase camera applies, and the gesture that turns pointers (two fingers beside the touch
// stick, one finger or a mouse otherwise) into drags without taking a finger that is flying the stick.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

loadClassicScripts('js/core/orbit-cam-model.js');
const {
  defaultOrbitCamConfig, createOrbitCam, orbitCamActive, orbitCamGrab, orbitCamDrag, orbitCamRelease, orbitCamReset,
  orbitCamStep, orbitOffset, orbitCamAmount, createOrbitGesture, orbitGestureDown, orbitGestureMove, orbitGestureUp,
  orbitGestureReset,
} = globalThis;

const CFG = defaultOrbitCamConfig();
const close = (a, b, tol, label) => assert.ok(Math.abs(a - b) <= tol, `${label}: ${a} vs ${b}`);

/* ---------- angles and clamps ---------- */

test('outside, a drag goes all the way round; up and down stay between level and 80°', () => {
  const s = createOrbitCam();
  assert.equal(orbitCamActive(s), false);
  orbitCamDrag(s, CFG, 100, 0, false);
  close(s.yaw, -100 * CFG.yawPerPx, 1e-12, 'dragging right turns the camera the other way round (the scene follows the finger)');
  assert.equal(s.held, true);
  orbitCamDrag(s, CFG, -1000, 0, false);
  close(s.yaw, 900 * CFG.yawPerPx, 1e-12, 'no limit sideways: past a full turn');
  assert.ok(s.yaw > Math.PI * 2);
  orbitCamDrag(s, CFG, 0, 50, false);
  close(s.pitch, 50 * CFG.pitchPerPx, 1e-12, 'dragging down raises the camera');
  orbitCamDrag(s, CFG, 0, 10000, false);
  close(s.pitch, CFG.maxElevationRad - CFG.baseElevationRad, 1e-12, 'never over the top');
  orbitCamDrag(s, CFG, 0, -20000, false);
  close(s.pitch, CFG.minElevationRad - CFG.baseElevationRad, 1e-12, 'never under the water');
  assert.ok(CFG.maxElevationRad < Math.PI / 2 && CFG.minElevationRad > -0.1);
});

test('in the cabin the head turns the way the scene is dragged, within its reach', () => {
  const s = createOrbitCam();
  orbitCamDrag(s, CFG, 50, -30, true);
  close(s.yaw, 50 * CFG.yawPerPx, 1e-12, 'dragging right looks left');
  close(s.pitch, -30 * CFG.pitchPerPx, 1e-12, 'dragging up looks down');
  orbitCamDrag(s, CFG, 10000, 10000, true);
  assert.deepEqual([s.yaw, s.pitch], [CFG.headYawMaxRad, CFG.headPitchMaxRad]);
  orbitCamDrag(s, CFG, -20000, -20000, true);
  assert.deepEqual([s.yaw, s.pitch], [-CFG.headYawMaxRad, CFG.headPitchMinRad]);
});

/* ---------- the hold and the glide back ---------- */

test('let go: the view stays for holdS, then glides back in returnS, eased, the short way round', () => {
  const s = createOrbitCam();
  orbitCamGrab(s);
  orbitCamDrag(s, CFG, -500, 40, false); // yaw +5 rad: the short way back is through +2π
  assert.equal(orbitCamStep(s, CFG, 10), true, 'held: it never glides');
  close(s.yaw, 5, 1e-12, 'held still');
  orbitCamRelease(s, false);
  close(s.yaw, 5 - Math.PI * 2, 1e-12, 'wrapped');
  const yaw = s.yaw, pitch = s.pitch;
  assert.equal(orbitCamStep(s, CFG, CFG.holdS - 0.01), true);
  assert.deepEqual([s.yaw, s.pitch], [yaw, pitch], 'stays where it was put');
  orbitCamStep(s, CFG, 0.01 + CFG.returnS / 2);
  close(s.yaw, yaw / 2, 1e-9, 'half way at half the glide (smoothstep)');
  close(s.pitch, pitch / 2, 1e-9, 'pitch too');
  orbitCamStep(s, CFG, CFG.returnS / 4);
  close(s.yaw, yaw * (1 - (0.75 * 0.75 * (3 - 1.5))), 1e-9, 'eased');
  assert.equal(orbitCamStep(s, CFG, CFG.returnS / 4 + 1e-6), false, 'back behind the aircraft');
  assert.deepEqual([s.yaw, s.pitch], [0, 0]);
  assert.equal(orbitCamActive(s), false);
});

test('a new drag stops the glide where it is; another view or a reset starts from behind', () => {
  const s = createOrbitCam();
  orbitCamDrag(s, CFG, -100, 0, false);
  orbitCamRelease(s, false);
  orbitCamStep(s, CFG, CFG.holdS + CFG.returnS / 2);
  const mid = s.yaw;
  close(mid, 0.5, 1e-9, 'half way back');
  orbitCamGrab(s);
  orbitCamStep(s, CFG, 5);
  assert.equal(s.yaw, mid, 'caught mid-glide: stays');
  orbitCamRelease(s, false);
  orbitCamStep(s, CFG, CFG.holdS - 0.1);
  assert.equal(s.yaw, mid, 'held for holdS again from there');
  orbitCamReset(s);
  assert.deepEqual([s.yaw, s.pitch, orbitCamActive(s)], [0, 0, false]);
  assert.equal(orbitCamStep(s, CFG, 1), false);
});

/* ---------- geometry ---------- */

test('the camera swings round the aircraft at the same distance; the elevation clamp never pushes it further out', () => {
  const out = [0, 0, 0];
  const behind = [0, 4.2, 15.5];
  const len = Math.hypot(...behind);
  orbitOffset(...behind, 0, 0, CFG, out);
  for (let i = 0; i < 3; i++) close(out[i], behind[i], 1e-9, 'no orbit: unchanged');
  orbitOffset(...behind, Math.PI, 0, CFG, out);
  close(out[0], 0, 1e-9, 'half a turn: in front');
  close(out[2], -15.5, 1e-9, 'half a turn: in front');
  close(out[1], 4.2, 1e-9, 'same height');
  orbitOffset(...behind, Math.PI / 2, 0, CFG, out);
  close(out[0], 15.5, 1e-9, 'a quarter turn: to the side (+x)');
  orbitOffset(...behind, 0, 10, CFG, out);
  close(Math.hypot(...out), len, 1e-9, 'same distance');
  close(Math.atan2(out[1], Math.hypot(out[0], out[2])), CFG.maxElevationRad, 1e-9, 'no higher than 80°');
  orbitOffset(...behind, 0, -10, CFG, out);
  close(Math.atan2(out[1], Math.hypot(out[0], out[2])), CFG.minElevationRad, 1e-9, 'no lower than level');
  // a camera already below the aircraft (a steep climb): pitch 0 leaves it, down does not push it lower
  const low = [0, -3, 15];
  orbitOffset(...low, 0, -0.2, CFG, out);
  close(out[1], -3, 1e-9, 'not pushed lower');
  orbitOffset(...low, 0, 0.1, CFG, out);
  close(Math.atan2(out[1], Math.hypot(out[0], out[2])), Math.atan2(-3, 15) + 0.1, 1e-9, 'raised by the pitch');
});

test('the aim moves onto the aircraft as the view turns away from behind', () => {
  assert.equal(orbitCamAmount(0, 0, CFG), 0);
  assert.equal(orbitCamAmount(CFG.aimShareRad, 0, CFG), 1);
  assert.equal(orbitCamAmount(0, -CFG.aimShareRad * 2, CFG), 1);
  close(orbitCamAmount(Math.PI * 2, 0, CFG), 0, 1e-12, 'a full turn is behind again');
  close(orbitCamAmount(CFG.aimShareRad / 2, 0, CFG), 0.5, 1e-12, 'eased in between');
});

/* ---------- the gesture ---------- */

const G = () => createOrbitGesture(CFG);
const pick = o => ({ type: o.type, dx: o.dx, dy: o.dy, claim: o.claim });
const down = (g, id, x, y, opts = {}) => pick(orbitGestureDown(g, id, x, y, opts.now || 0, opts.need || 2, !!opts.stick));
const move = (g, id, x, y) => pick(orbitGestureMove(g, id, x, y));
const up = (g, id) => pick(orbitGestureUp(g, id));

test('beside the stick it takes two fingers; the drag is the move of their midpoint', () => {
  const g = G();
  assert.equal(down(g, 1, 100, 300).type, 'none');
  assert.equal(move(g, 1, 160, 300).type, 'none', 'one finger never drags');
  assert.deepEqual(down(g, 2, 200, 300), { type: 'start', dx: 0, dy: 0, claim: -1 });
  assert.deepEqual(move(g, 1, 170, 310), { type: 'move', dx: 5, dy: 5, claim: -1 }, 'one finger per event: half its move');
  assert.deepEqual(move(g, 2, 210, 310), { type: 'move', dx: 5, dy: 5, claim: -1 });
  assert.equal(down(g, 3, 0, 0).type, 'none', 'a third finger is ignored');
  assert.equal(move(g, 3, 50, 50).type, 'none');
  assert.equal(up(g, 2).type, 'release');
  assert.equal(move(g, 1, 300, 300).type, 'none', 'the finger left behind waits');
  assert.equal(down(g, 4, 400, 300).type, 'start', 'with a new partner it drags again');
  assert.equal(up(g, 1).type, 'release');
  assert.equal(up(g, 4).type, 'none');
  assert.equal(g.mode, 'idle');
});

test('a finger flying the stick stays the stick\'s; one it only just took is claimed by a second finger', () => {
  // two fingers landing together on the stick zone: the stick took the first; it goes back to the orbit
  const g = G();
  down(g, 1, 300, 500, { now: 1000, stick: true });
  move(g, 1, 302, 501);
  assert.deepEqual(down(g, 2, 360, 500, { now: 1000 + CFG.claimMs }), { type: 'start', dx: 0, dy: 0, claim: 1 });
  // the first on the view, the second taken by the stick (it was free): claimed as well
  const h = G();
  down(h, 1, 100, 500, { now: 0 });
  assert.equal(down(h, 2, 300, 500, { now: 5000, stick: true }).claim, 2);
  // the stick held for a while: the new finger is not its partner, it waits for one of its own
  const k = G();
  down(k, 1, 300, 500, { now: 0, stick: true });
  assert.equal(down(k, 2, 100, 300, { now: CFG.claimMs + 1 }).type, 'none');
  assert.deepEqual(down(k, 3, 150, 300, { now: 2000 }), { type: 'start', dx: 0, dy: 0, claim: -1 }, 'the stick keeps its finger');
  // the stick's finger moved: a real stick input, never part of an orbit
  const m = G();
  down(m, 1, 300, 500, { now: 0, stick: true });
  move(m, 1, 300, 500 + CFG.slopPx + 1);
  assert.equal(m.mode, 'idle');
  assert.equal(down(m, 2, 100, 300, { now: 10 }).type, 'none');
  assert.equal(down(m, 3, 150, 300, { now: 20 }).claim, -1);
});

test('without the stick (tilt) or with a mouse one pointer drags, once past the slop, by all of its move', () => {
  const g = G();
  down(g, 1, 100, 100, { need: 1 });
  assert.equal(move(g, 1, 103, 102).type, 'none', 'within the slop');
  assert.equal(up(g, 1).type, 'none', 'a tap turns nothing');
  down(g, 1, 100, 100, { need: 1 });
  assert.deepEqual(move(g, 1, 110, 96), { type: 'start', dx: 10, dy: -4, claim: -1 });
  assert.deepEqual(move(g, 1, 115, 96), { type: 'move', dx: 5, dy: 0, claim: -1 });
  // a second finger joins: the midpoint drags from there, with no jump
  assert.equal(down(g, 2, 215, 96).type, 'none');
  assert.deepEqual(move(g, 2, 225, 96), { type: 'move', dx: 5, dy: 0, claim: -1 });
  assert.equal(up(g, 2).type, 'release');
  assert.deepEqual(move(g, 1, 118, 96).type, 'none', 'the finger left behind: within the slop from where it is now');
  assert.equal(move(g, 1, 130, 96).type, 'start');
  assert.equal(up(g, 1).type, 'release');
});

test('lost ups: a pointer down again, or no finger left on the screen, ends the drag', () => {
  const g = G();
  down(g, 1, 0, 0);
  down(g, 2, 100, 0);
  assert.equal(pick(orbitGestureReset(g)).type, 'release');
  assert.equal(g.mode, 'idle');
  assert.equal(pick(orbitGestureReset(g)).type, 'none');
  down(g, 1, 0, 0);
  down(g, 2, 100, 0);
  assert.equal(down(g, 1, 50, 50).type, 'release', 'the same pointer again: what was tracked is over');
  assert.equal(g.count, 1);
  assert.equal(move(g, 9, 1, 1).type, 'none', 'pointers never down are ignored');
  assert.equal(up(g, 9).type, 'none');
});

test('the output object is reused (no allocation per event)', () => {
  const g = G();
  assert.equal(orbitGestureDown(g, 1, 0, 0, 0, 2, false), orbitGestureMove(g, 1, 5, 5));
});
