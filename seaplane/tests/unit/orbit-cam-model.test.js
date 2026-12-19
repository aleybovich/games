// Looking around the aircraft (js/core/orbit-cam-model.js): the drag's angles and clamps, the hold and the eased glide
// back, the geometry the chase camera applies, and the gesture that turns pointers (two fingers beside the touch
// stick, one finger or a mouse otherwise) into drags without taking a finger that is flying the stick; and the
// stick's finger, which shows and steers only once it is the stick's for sure: replayed with real timing and jitter,
// not one event of stick input from a finger that becomes half of an orbit, and the first input of a stick move.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

loadClassicScripts('js/core/orbit-cam-model.js');
const {
  defaultOrbitCamConfig, createOrbitCam, orbitCamActive, orbitCamGrab, orbitCamDrag, orbitCamRelease, orbitCamReset,
  orbitCamStep, orbitOffset, orbitCamAmount, createOrbitGesture, orbitGestureDown, orbitGestureMove, orbitGestureUp,
  orbitGestureReset, orbitGestureTick, orbitGestureStick, orbitGestureTracks, orbitGestureOut,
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

/* ---------- the hold and the glide back ---------- */

test('let go: the view stays for holdS, then glides back in returnS, eased, the short way round', () => {
  const s = createOrbitCam();
  orbitCamGrab(s);
  orbitCamDrag(s, CFG, -500, 40); // yaw +5 rad: the short way back is through +2π
  assert.equal(orbitCamStep(s, CFG, 10), true, 'held: it never glides');
  close(s.yaw, 5, 1e-12, 'held still');
  orbitCamRelease(s);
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
  orbitCamDrag(s, CFG, -100, 0);
  orbitCamRelease(s);
  orbitCamStep(s, CFG, CFG.holdS + CFG.returnS / 2);
  const mid = s.yaw;
  close(mid, 0.5, 1e-9, 'half way back');
  orbitCamGrab(s);
  orbitCamStep(s, CFG, 5);
  assert.equal(s.yaw, mid, 'caught mid-glide: stays');
  orbitCamRelease(s);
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
const down = (g, id, x, y, opts = {}) => pick(orbitGestureDown(g, id, x, y, opts.now || 0, opts.need || 2, !!opts.zone));
const move = (g, id, x, y, now = 0) => pick(orbitGestureMove(g, id, x, y, now));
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

test('a finger flying the stick stays the stick\'s; one it holds pending is claimed by a second finger', () => {
  // two fingers landing together on the stick zone: the stick held the first pending; it goes to the orbit
  const g = G();
  down(g, 1, 300, 500, { now: 1000, zone: true });
  move(g, 1, 302, 501, 1010);
  assert.equal(orbitGestureStick(g).on, false, 'pending: not shown');
  assert.deepEqual(down(g, 2, 360, 500, { now: 1000 + CFG.claimMs - 1, zone: true }), { type: 'start', dx: 0, dy: 0, claim: 1 });
  assert.equal(g.stick.id, -1, 'the stick let go of it');
  // the first on the view, the second on the zone: the stick does not take it, the orbit does
  const h = G();
  down(h, 1, 100, 500, { now: 0 });
  assert.deepEqual(down(h, 2, 300, 500, { now: 5000, zone: true }), { type: 'start', dx: 0, dy: 0, claim: -1 });
  assert.equal(h.stick.id, -1);
  // the stick held claimMs: live, the stick's; a new finger beside it drags the view alone, past the slop
  const k = G();
  down(k, 1, 300, 500, { now: 0, zone: true });
  assert.equal(down(k, 2, 100, 300, { now: CFG.claimMs }).type, 'none');
  assert.deepEqual([k.stick.id, k.stick.live, k.count, k.need], [1, true, 1, 1]);
  assert.deepEqual(move(k, 2, 120, 300, CFG.claimMs + 20), { type: 'start', dx: 20, dy: 0, claim: -1 });
  assert.deepEqual(down(k, 3, 150, 300, { now: 2000 }), { type: 'none', dx: 0, dy: 0, claim: -1 }, 'a second joins');
  assert.equal(move(k, 3, 160, 300, 2010).type, 'move');
  assert.equal(k.stick.id, 1, 'the stick keeps its finger throughout');
  // the stick's finger moved past the intent: a real stick input, never part of an orbit
  const m = G();
  down(m, 1, 300, 500, { now: 0, zone: true });
  move(m, 1, 300, 500 + CFG.stickIntentPx + 1, 40);
  assert.deepEqual([m.mode, m.stick.live], ['idle', true]);
  assert.equal(down(m, 2, 100, 300, { now: 60 }).claim, -1);
  assert.equal(down(m, 3, 150, 300, { now: 70 }).claim, -1);
  assert.equal(m.stick.id, 1);
});

/* ---------- the stick's finger, replayed with real timing and jitter ---------- */
// A phone sends a pointer event per finger per frame (16 ms). Fingers land jittering: their contact point wanders up
// to jitterPx from where it went down over the first 50 ms. The stick zone is the screen's right half (x >= 200 here).

const FRAME_MS = 16;
const ZONE_AT = { x: 280, y: 520 }, VIEW_AT = { x: 100, y: 520 }, ZONE_TOO = { x: 340, y: 600 };
// the landing jitter, as a share of jitterPx and a direction, frame by frame
const JITTER = [[0.5, 0.3], [0.9, 0.6], [1, 1.1], [0.8, 1.6], [1, 2.2]];

/** Runs timed events ({ t, kind: 'down' | 'move' | 'up', id, x, y, zone }) in order through a gesture, ticking it once
    a frame as real time passes, and reports what the stick and the camera got. */
function replay(events, endMs, cfg = CFG) {
  const g = createOrbitGesture(cfg);
  const r = { stickShown: false, maxStick: 0, started: false, turnedPx: 0, claims: [], live: [] };
  const note = (o, t) => {
    if (o.type === 'start') r.started = true;
    if (o.type === 'start' || o.type === 'move') r.turnedPx += Math.hypot(o.dx, o.dy);
    if (o.claim >= 0) r.claims.push(o.claim);
    const s = orbitGestureStick(g);
    if (s.on) { r.stickShown = true; if (!r.live.length) r.live.push(t); }
    r.maxStick = Math.max(r.maxStick, Math.abs(s.x), Math.abs(s.y));
  };
  const sorted = [...events].sort((a, b) => a.t - b.t);
  let k = 0;
  for (let t = 0; t <= endMs; t += FRAME_MS / 4) {
    for (; k < sorted.length && sorted[k].t <= t; k++) {
      const e = sorted[k];
      if (e.kind === 'down') note(orbitGestureDown(g, e.id, e.x, e.y, e.t, 2, e.zone), e.t);
      else if (e.kind === 'move') note(orbitGestureMove(g, e.id, e.x, e.y, e.t), e.t);
      else note(orbitGestureUp(g, e.id), e.t);
    }
    orbitGestureTick(g, t);
    note(orbitGestureOut(g, 'none'), t);
  }
  r.gesture = g;
  return r;
}

/** One finger landing at t0 on at (zone: on the stick zone), jittering, then sliding (dx per frame) from slideAt. */
function finger(id, at, zone, t0, jitterPx, slideAt, frames, dx = -6, liftAt = Infinity) {
  const ev = [{ t: t0, kind: 'down', id, x: at.x, y: at.y, zone }];
  let x = at.x, y = at.y;
  JITTER.forEach(([k, a], i) => {
    const t = t0 + (i + 1) * 10;
    if (t < slideAt) ev.push({ t, kind: 'move', id, x: (x = at.x + jitterPx * k * Math.cos(a)), y: (y = at.y + jitterPx * k * Math.sin(a)) });
  });
  for (let i = 0; i < frames; i++) {
    const t = slideAt + i * FRAME_MS + (id % 2) * 4;
    if (t >= liftAt) break;
    ev.push({ t, kind: 'move', id, x: (x += dx), y });
  }
  if (liftAt < Infinity) ev.push({ t: liftAt, kind: 'up', id });
  return ev;
}

/** Two fingers landing gapMs apart, jittering, then sliding together for 20 frames (the orbit). */
function twoFingers(where, gapMs, jitterPx) {
  const [a, az, b, bz] = {
    'first on the zone': [ZONE_AT, true, VIEW_AT, false],
    'second on the zone': [VIEW_AT, false, ZONE_AT, true],
    'both on the zone': [ZONE_AT, true, ZONE_TOO, true],
  }[where];
  const slideAt = gapMs + 40;
  return [...finger(1, a, az, 0, jitterPx, slideAt, 20), ...finger(2, b, bz, gapMs, jitterPx, slideAt, 20)];
}

test('two fingers landing 20, 120 or 220 ms apart, jittering 5 to 20 px, either on the zone: an orbit, the stick never shown, no stick input', () => {
  for (const where of ['first on the zone', 'second on the zone', 'both on the zone']) {
    for (const gapMs of [20, 120, 220]) {
      for (const jitterPx of [5, 15, 20]) {
        const label = `${where}, ${gapMs} ms apart, ${jitterPx} px jitter`;
        const r = replay(twoFingers(where, gapMs, jitterPx), gapMs + 500);
        assert.equal(r.started, true, `${label}: an orbit`);
        assert.ok(r.turnedPx > 100, `${label}: the camera turned by the fingers' slide: ${r.turnedPx}`);
        assert.equal(r.stickShown, false, `${label}: the stick never shown`);
        assert.equal(r.maxStick, 0, `${label}: not one event of stick input`);
        assert.deepEqual(r.claims, where === 'second on the zone' ? [] : [1], `${label}: the stick let go of its pending finger`);
      }
    }
  }
});

test('the cause: with the old 6 px and 250 ms, landing jitter made the stick\'s finger a stick input', () => {
  // Before, a zone finger was the stick's past the 6 px slop (and steered from its first move even when claimed).
  // The same replay with those numbers: 15 px of jitter before the second finger lands at 120 ms flies the stick.
  const old = { ...CFG, stickIntentPx: 6, claimMs: 250 };
  const r = replay(twoFingers('first on the zone', 120, 15), 700, old);
  assert.equal(r.stickShown, true);
  assert.ok(r.maxStick > 0.2, `the stick steered: ${r.maxStick}`);
  assert.deepEqual(r.claims, [], 'and no orbit took it');
  assert.equal(replay(twoFingers('first on the zone', 220, 3), 800, old).stickShown, false, 'still fingers were claimed');
});

test('one finger on the stick: shown and steering as soon as it moves past the intent; its first input lag measured', () => {
  // brisk and slow stick moves from rest: first input when the finger crosses stickIntentPx, with all of its move
  const lags = {};
  for (const [name, pxPerS] of [['brisk 500 px/s', 500], ['steady 300 px/s', 300]]) {
    const ev = [{ t: 0, kind: 'down', id: 1, x: 280, y: 520, zone: true }];
    for (let t = FRAME_MS; t <= 240; t += FRAME_MS) ev.push({ t, kind: 'move', id: 1, x: 280 + Math.min(50, pxPerS * t / 1000), y: 520 });
    const r = replay(ev, 260);
    lags[name] = r.live[0];
    assert.ok(r.stickShown && r.maxStick > 0.8, `${name}: steers to nearly full: ${r.maxStick}`);
  }
  // a minimum-jerk bank input to 45 px in 150 ms (how a thumb flicks a stick)
  const ev = [{ t: 0, kind: 'down', id: 1, x: 280, y: 520, zone: true }];
  for (let t = FRAME_MS; t <= 240; t += FRAME_MS) {
    const u = Math.min(1, t / 150);
    ev.push({ t, kind: 'move', id: 1, x: 280 + 45 * (10 * u ** 3 - 15 * u ** 4 + 6 * u ** 5), y: 520 });
  }
  lags['flick to 45 px in 150 ms'] = replay(ev, 260).live[0];
  assert.deepEqual(lags, { 'brisk 500 px/s': 48, 'steady 300 px/s': 80, 'flick to 45 px in 150 ms': 80 });
  // at that moment it steers with all of the move so far, measured from where the finger went down
  const g = G();
  orbitGestureDown(g, 1, 280, 520, 0, 2, true);
  orbitGestureMove(g, 1, 280 + CFG.stickIntentPx - 1, 520, 30);
  assert.deepEqual(pick2(orbitGestureStick(g)), { on: false, x: 0, y: 0 }, 'within the intent: nothing yet');
  orbitGestureMove(g, 1, 280 + 33, 520 - 11, 45);
  assert.deepEqual(pick2(orbitGestureStick(g)), { on: true, x: 33 / CFG.stickRadiusPx, y: -11 / CFG.stickRadiusPx });
  orbitGestureMove(g, 1, 280 + 200, 520, 60);
  close(orbitGestureStick(g).x, 1, 1e-12, 'within the throw');
  close(orbitGestureStick(g).dx, CFG.stickRadiusPx, 1e-9, 'the knob at the rim');
  // a finger held still: the stick's after claimMs (no second finger came), shown where it went down
  const h = G();
  orbitGestureDown(h, 1, 280, 520, 0, 2, true);
  orbitGestureMove(h, 1, 290, 520, 20);
  assert.equal(orbitGestureTick(h, CFG.claimMs - 1), false);
  assert.equal(orbitGestureTick(h, CFG.claimMs), true);
  const s = orbitGestureStick(h);
  assert.deepEqual([s.on, s.id, s.x0, s.y0, s.dx], [true, 1, 280, 520, 10]);
  assert.equal(h.count, 0, 'no longer the gesture\'s');
  // a mouse on the zone: the stick's at once (nothing can join it)
  const m = G();
  orbitGestureDown(m, 1, 280, 520, 0, 1, true);
  assert.equal(orbitGestureStick(m).on, true);
  assert.equal(m.count, 0);
});
const pick2 = s => ({ on: s.on, x: s.x, y: s.y });

test('lifting one finger of an orbit: the other never becomes the stick, until every finger lifts', () => {
  for (const where of ['first on the zone', 'both on the zone', 'second on the zone']) {
    // finger 2 lifts mid-slide; finger 1 (on the zone, or not) goes on sliding far, then down again on the zone
    const ev = [...finger(1, where === 'second on the zone' ? VIEW_AT : ZONE_AT, where !== 'second on the zone', 0, 15, 100, 30),
      ...finger(2, where === 'second on the zone' ? ZONE_AT : VIEW_AT, where !== 'first on the zone', 60, 15, 100, 30, -6, 260)];
    const r = replay(ev, 900);
    assert.equal(r.stickShown, false, `${where}: never shown`);
    assert.equal(r.maxStick, 0, `${where}: no stick input`);
    const g = r.gesture;
    assert.deepEqual([g.mode, g.count, g.stick.id], ['wait', 1, -1], `${where}: the finger left waits, the stick's it is not`);
    // a new finger then: half of a new orbit, not the stick (the one left waits for a partner)
    assert.equal(orbitGestureDown(g, 3, 300, 400, 1000, 2, true).type, 'start');
    assert.equal(orbitGestureStick(g).on, false);
    orbitGestureUp(g, 3);
    orbitGestureUp(g, 1);
    assert.deepEqual([g.mode, g.count], ['idle', 0]);
    // all lifted: a finger on the zone is the stick's again
    orbitGestureDown(g, 4, 300, 400, 2000, 2, true);
    assert.equal(orbitGestureMove(g, 4, 330, 400, 2030).type, 'none');
    assert.equal(orbitGestureStick(g).on, true);
  }
});

test('steering and looking: beside a stick that flies one finger drags the view; the stick goes on steering', () => {
  // the stick flown for a while, then a thumb on the view: it drags alone, the stick is untouched
  const ev = [
    { t: 0, kind: 'down', id: 1, x: 280, y: 520, zone: true },
    ...[1, 2, 3, 4].map(i => ({ t: i * FRAME_MS, kind: 'move', id: 1, x: 280 + 10 * i, y: 520 })),
    ...finger(2, VIEW_AT, false, 400, 5, 460, 10, 8),
  ];
  const r = replay(ev, 700);
  assert.equal(r.started, true);
  assert.ok(Math.abs(r.turnedPx - 10 * 8) < 6, `the view dragged by the thumb's slide: ${r.turnedPx}`);
  const s = orbitGestureStick(r.gesture);
  assert.deepEqual([s.on, s.x], [true, 40 / CFG.stickRadiusPx], 'the stick as the pilot left it');
  // a second finger on the zone after the stick's held still past claimMs: the stick's stays the stick's
  const late = replay(twoFingers('first on the zone', CFG.claimMs + 20, 15), 800);
  assert.equal(late.stickShown, true, 'down 320 ms alone: the stick');
  assert.deepEqual(late.claims, []);
  // a third finger during a two-finger orbit is nobody's, the stick's neither
  const g = G();
  orbitGestureDown(g, 1, 100, 300, 0, 2, false);
  orbitGestureDown(g, 2, 200, 300, 30, 2, false);
  assert.equal(orbitGestureDown(g, 3, 300, 500, 60, 2, true).type, 'none');
  orbitGestureMove(g, 3, 360, 500, 1000);
  assert.deepEqual([orbitGestureStick(g).on, orbitGestureTracks(g, 3)], [false, false]);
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

test('lost ups: a pointer down again, or no finger left on the screen, ends the drag (the stick\'s too)', () => {
  const s = G();
  orbitGestureDown(s, 7, 300, 500, 0, 2, true);
  orbitGestureMove(s, 7, 340, 500, 30);
  assert.equal(orbitGestureStick(s).on, true);
  orbitGestureReset(s);
  assert.deepEqual([orbitGestureStick(s).on, orbitGestureStick(s).x, orbitGestureTracks(s, 7)], [false, 0, false]);
  orbitGestureDown(s, 7, 300, 500, 100, 2, true);
  orbitGestureMove(s, 7, 340, 500, 130);
  assert.equal(orbitGestureDown(s, 7, 250, 500, 200, 2, true).type, 'none', 'the stick\'s finger down again: afresh');
  assert.deepEqual([orbitGestureStick(s).on, s.stick.x0], [false, 250]);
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
