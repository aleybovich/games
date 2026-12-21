// Looking around the aircraft (js/core/orbit-cam-model.js): the drag's angles and clamps, the view that stays where
// it was put (no timer), the Reset view button's eased way back, the geometry the chase camera applies, and the
// gesture that turns pointers (two fingers beside the touch stick, one finger or a mouse otherwise) into drags.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

loadClassicScripts('js/core/orbit-cam-model.js');
const {
  defaultOrbitCamConfig, createOrbitCam, orbitCamActive, orbitCamResetOffered, orbitCamGrab, orbitCamDrag,
  orbitCamRelease, orbitCamEaseBack, orbitCamReset, orbitCamStep, orbitPointInBox, orbitOffset, orbitCamAmount, createOrbitGesture, orbitGestureDown, orbitGestureMove, orbitGestureUp,
  orbitGestureReset,
} = globalThis;

const CFG = defaultOrbitCamConfig();
const close = (a, b, tol, label) => assert.ok(Math.abs(a - b) <= tol, `${label}: ${a} vs ${b}`);

/* ---------- angles and clamps ---------- */

test('a drag goes all the way round; up and down stay between level and 80°', () => {
  const s = createOrbitCam();
  assert.equal(orbitCamActive(s), false);
  orbitCamDrag(s, CFG, 100, 0);
  close(s.yaw, -100 * CFG.yawPerPx, 1e-12, 'dragging right turns the camera the other way round (the scene follows the finger)');
  assert.equal(s.held, true);
  orbitCamDrag(s, CFG, -1000, 0);
  close(s.yaw, 900 * CFG.yawPerPx, 1e-12, 'no limit sideways: past a full turn');
  assert.ok(s.yaw > Math.PI * 2);
  orbitCamDrag(s, CFG, 0, 50);
  close(s.pitch, 50 * CFG.pitchPerPx, 1e-12, 'dragging down raises the camera');
  orbitCamDrag(s, CFG, 0, 10000);
  close(s.pitch, CFG.maxElevationRad - CFG.baseElevationRad, 1e-12, 'never over the top');
  orbitCamDrag(s, CFG, 0, -20000);
  close(s.pitch, CFG.minElevationRad - CFG.baseElevationRad, 1e-12, 'never under the water');
  assert.ok(CFG.maxElevationRad < Math.PI / 2 && CFG.minElevationRad > -0.1);
});

/* ---------- the view stays; only Reset view brings it back ---------- */

test('let go: the view stays where it was put, however long; no timer brings it back', () => {
  const s = createOrbitCam();
  assert.equal(orbitCamResetOffered(s), false, 'behind the aircraft: no Reset view button');
  orbitCamGrab(s);
  orbitCamDrag(s, CFG, -500, 40); // yaw +5 rad
  assert.equal(orbitCamResetOffered(s), true, 'the button shows from the first move of the drag');
  assert.equal(orbitCamStep(s, CFG, 10), true, 'held');
  close(s.yaw, 5, 1e-12, 'held still');
  orbitCamRelease(s);
  assert.equal(s.held, false);
  close(s.yaw, 5 - Math.PI * 2, 1e-12, 'the same view, the yaw wrapped');
  const yaw = s.yaw, pitch = s.pitch;
  for (const dt of [0.016, 2.9, 0.7, 60, 3600]) assert.equal(orbitCamStep(s, CFG, dt), true, `still turned ${dt} s on`);
  assert.deepEqual([s.yaw, s.pitch], [yaw, pitch], 'an hour later: exactly where it was put');
  assert.equal(orbitCamResetOffered(s), true, 'the button stays while the view is turned');
  assert.equal('holdS' in CFG || 'returnS' in CFG, false, 'the timed return has no constants left');
});

test('Reset view: the view eases back in resetS, smoothstep, the short way round, and the button goes at once', () => {
  const s = createOrbitCam();
  orbitCamDrag(s, CFG, -500, 40); // yaw +5 rad: the short way back is on through +2π
  orbitCamRelease(s);
  orbitCamStep(s, CFG, 30);
  const yaw = s.yaw, pitch = s.pitch;
  orbitCamEaseBack(s);
  assert.equal(s.easing, true);
  assert.equal(orbitCamResetOffered(s), false, 'pressed: the button hides while the view is on its way back');
  assert.deepEqual([s.yaw, s.pitch], [yaw, pitch], 'it starts from where the view is');
  assert.equal(orbitCamStep(s, CFG, CFG.resetS / 2), true);
  close(s.yaw, yaw / 2, 1e-9, 'half way at half the time (smoothstep)');
  close(s.pitch, pitch / 2, 1e-9, 'the pitch too');
  assert.ok(Math.abs(s.yaw) < Math.abs(yaw) && Math.sign(s.yaw) === Math.sign(yaw), 'toward behind, never the long way round');
  orbitCamStep(s, CFG, CFG.resetS / 4);
  close(s.yaw, yaw * (1 - (0.75 * 0.75 * (3 - 1.5))), 1e-9, 'eased');
  assert.equal(orbitCamStep(s, CFG, CFG.resetS / 4 + 1e-6), false, 'back behind the aircraft');
  assert.deepEqual([s.yaw, s.pitch, s.easing], [0, 0, false]);
  assert.equal(orbitCamActive(s), false);
  assert.equal(orbitCamResetOffered(s), false);
  assert.ok(CFG.resetS > 0.2 && CFG.resetS <= 0.8, 'short, and long enough to be seen');
  // pressed again on its way back (a click after the touch that did it): the ease goes on, it does not start again
  const twice = createOrbitCam();
  orbitCamDrag(twice, CFG, -100, 0);
  orbitCamEaseBack(twice);
  orbitCamStep(twice, CFG, CFG.resetS / 2);
  orbitCamEaseBack(twice);
  assert.equal(twice.easeS, CFG.resetS / 2);
  assert.equal(orbitCamStep(twice, CFG, CFG.resetS / 2), false, 'done in resetS all the same');
  // a turn the other way round comes back the other way
  const left = createOrbitCam();
  orbitCamDrag(left, CFG, 400, 0); // yaw -4 rad, wrapped to about +2.28
  orbitCamEaseBack(left);
  close(left.yaw, Math.PI * 2 - 4, 1e-12, 'wrapped by the reset itself, a drag still on or not');
  orbitCamStep(left, CFG, CFG.resetS / 2);
  close(left.yaw, (Math.PI * 2 - 4) / 2, 1e-9, 'the short way');
});

test('a new drag stops the ease back where it is, and the view stays there; Reset view behind the aircraft does nothing', () => {
  const s = createOrbitCam();
  orbitCamDrag(s, CFG, -100, 0);
  orbitCamRelease(s);
  orbitCamEaseBack(s);
  orbitCamStep(s, CFG, CFG.resetS / 2);
  const mid = s.yaw;
  close(mid, 0.5, 1e-9, 'half way back');
  orbitCamGrab(s);
  assert.equal(s.easing, false, 'caught');
  assert.equal(orbitCamResetOffered(s), true, 'the button is back: the view is still turned');
  orbitCamStep(s, CFG, 5);
  assert.equal(s.yaw, mid, 'caught mid-ease: stays');
  orbitCamDrag(s, CFG, -20, 0);
  close(s.yaw, mid + 20 * CFG.yawPerPx, 1e-12, 'and goes on from there');
  orbitCamRelease(s);
  orbitCamStep(s, CFG, 100);
  close(s.yaw, mid + 20 * CFG.yawPerPx, 1e-12, 'let go again: it stays, no ease is left over');
  // a drag's move alone (no grab first) stops an ease as well
  orbitCamEaseBack(s);
  orbitCamDrag(s, CFG, 0, 5);
  assert.equal(s.easing, false);
  // at once (the end of the ease)
  orbitCamReset(s);
  assert.deepEqual([s.yaw, s.pitch, orbitCamActive(s), s.easing], [0, 0, false, false]);
  assert.equal(orbitCamStep(s, CFG, 1), false);
  // nothing to reset: no ease starts, so a later drag is not eased away
  orbitCamEaseBack(s);
  assert.equal(s.easing, false);
  orbitCamDrag(s, CFG, -30, 0);
  orbitCamRelease(s);
  orbitCamStep(s, CFG, 10);
  close(s.yaw, 0.3, 1e-12, 'stays');
});

test('a tap is on the button when its point is on the button\'s box, edges included', () => {
  assert.equal(orbitPointInBox(50, 90, 12, 77, 131, 105), true);
  assert.equal(orbitPointInBox(12, 77, 12, 77, 131, 105), true);
  assert.equal(orbitPointInBox(131, 105, 12, 77, 131, 105), true);
  assert.equal(orbitPointInBox(132, 90, 12, 77, 131, 105), false);
  assert.equal(orbitPointInBox(50, 106, 12, 77, 131, 105), false);
  assert.equal(orbitPointInBox(11, 90, 12, 77, 131, 105), false);
  assert.equal(orbitPointInBox(50, 76, 12, 77, 131, 105), false);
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

test('any two fingers make an orbit: a finger the stick took is claimed, however long it flew', () => {
  // two fingers landing together on the stick zone: the stick took the first; it goes to the orbit
  const g = G();
  down(g, 1, 300, 500, { now: 1000, stick: true });
  move(g, 1, 302, 501);
  assert.deepEqual(down(g, 2, 360, 500, { now: 1010 }), { type: 'start', dx: 0, dy: 0, claim: 1 });
  // the first on the view, the second taken by the stick (it was free): claimed as well
  const h = G();
  down(h, 1, 100, 500, { now: 0 });
  assert.equal(down(h, 2, 300, 500, { now: 5000, stick: true }).claim, 2);
  // the stick flown a long while and far: a second finger still makes both an orbit (the stick goes off)
  const m = G();
  down(m, 1, 300, 500, { now: 0, stick: true });
  move(m, 1, 300, 560);
  assert.deepEqual(down(m, 2, 100, 300, { now: 5000 }), { type: 'start', dx: 0, dy: 0, claim: 1 });
  assert.equal(down(m, 3, 150, 300, { now: 5010 }).type, 'none', 'a third finger is ignored');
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
