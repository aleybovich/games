// Looking around the aircraft (ARCHITECTURE 4.25) on a phone held upright with the touch stick: real touches (CDP
// Input.dispatchTouchEvent, one finger moved per event as a phone sends them). Two fingers on the view swing the chase
// camera round the aircraft (to the side, to the front) and up, never under the water; two fingers landing apart and
// jittering, either of them on the stick zone, never show the stick nor give it input (the owner's bug), while one
// finger on the stick still steers at once; a finger flying the stick keeps it, beside it one finger looks; the map, the throttle and the buttons start nothing; the view stays 3 s after the fingers lift and glides
// back; without the stick (tilt) one finger drags, and a mouse drags on a desktop. There is no cabin view: an old
// saved session's camera 1 comes back as the chase camera.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from '../harness/game.mjs';

const ARTIFACTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'artifacts');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

let game;
let cdp;
before(async () => {
  game = await launchGame({ size: { width: 390, height: 844 }, touch: true });
  cdp = await game.context.newCDPSession(game.page);
  await game.startTask('free', { seed: 1 });
  await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    sim.debug.reset({ x: 0, z: -2000, y: 160, speed: 50, headingDeg: 20 });
    sim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 0.55, flaps: 0 });
    sim.debug.advance(2);
    sim.debug.setControls(null);
  });
});
after(() => game && game.close());

/* ---------- touch helpers ---------- */

const send = (type, fingers) => cdp.send('Input.dispatchTouchEvent', {
  type, touchPoints: fingers.map(f => ({ x: f.x, y: f.y, id: f.id, radiusX: 4, radiusY: 4, force: 1 })),
});
/** Fingers ({ id, x, y }, changed in place) slid by (dx, dy) per step, one finger moved per event. `others` stay down. */
async function slide(fingers, dx, dy, steps, others = []) {
  for (let i = 0; i < steps; i++) {
    for (const f of fingers) {
      f.x += dx;
      f.y += dy;
      await send('touchMove', [...others, ...fingers]);
    }
  }
}
/** Two fingers put down one after the other at a and b, slid together, lifted. */
async function twoFingerSlide(a, b, dx, dy, steps) {
  await send('touchStart', [a]);
  await send('touchStart', [a, b]);
  await slide([a, b], dx, dy, steps);
  await send('touchEnd', []);
}
const settle = () => game.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));

/** The view as the next drawn frame places it, and what the controls hold. */
const view = async () => {
  await settle(); // Chrome hands pointer moves over with the next animation frame
  return game.evaluate(() => {
    /* global updateCamera, camera, RENDER_POSE, ORBIT_CAM, ORBIT_GESTURE, stick, input, waveHeight */
    updateCamera(0);
    const p = RENDER_POSE.pos, c = camera.position;
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(RENDER_POSE.q);
    const ox = c.x - p.x, oz = c.z - p.z;
    return {
      yaw: ORBIT_CAM.yaw, pitch: ORBIT_CAM.pitch, held: ORBIT_CAM.held, gesture: ORBIT_GESTURE.mode,
      // where the camera is round the aircraft: 0 behind, ±180 in front (degrees, signed)
      aroundDeg: Math.atan2(-fwd.x * oz + fwd.z * ox, -fwd.x * ox - fwd.z * oz) * 180 / Math.PI,
      elevationDeg: Math.atan2(c.y - p.y, Math.hypot(ox, oz)) * 180 / Math.PI,
      distM: c.distanceTo(p), aboveWaterM: c.y - waveHeight(c.x, c.z, RENDER_POSE.time),
      stickId: stick.id, stickX: stick.x, stickY: stick.y,
    };
  });
};
const backBehind = () => game.evaluate(() => {
  /* global orbitCamReset, orbitGestureReset, camMode */
  orbitGestureReset(ORBIT_GESTURE);
  orbitCamReset(ORBIT_CAM);
  ORBIT_CAM.held = false;
  camMode = 0;
});

/** Page side: from now on, whether #stick was ever shown and the largest stick input, sampled after every pointer
    event (the game's own handlers ran first) and every change to #stick; and when each pointer went down. */
const watchStick = () => game.evaluate(() => {
  /* global stick */
  const el = document.getElementById('stick');
  const log = window.__stickLog = { shown: !el.hidden, maxStick: 0, downs: [] };
  const note = () => {
    if (window.__stickLog !== log) return;
    if (!el.hidden) log.shown = true;
    log.maxStick = Math.max(log.maxStick, Math.abs(stick.x), Math.abs(stick.y));
  };
  new MutationObserver(note).observe(el, { attributes: true });
  addEventListener('pointerdown', () => { log.downs.push(performance.now()); note(); });
  addEventListener('pointermove', note);
  addEventListener('pointerup', note);
});
const stickLog = () => game.evaluate(() => window.__stickLog);
/** One flying frame (readInput runs): what the stick gives the controls, before trim and smoothing. */
const controlsNow = () => game.evaluate(() => {
  /* global userStick */
  window.SeaplaneSim.debug.advance(1 / 60);
  return { pitch: userStick.pitch, roll: userStick.roll, stickShown: !document.getElementById('stick').hidden };
});
/** A finger landing: its contact point wanders 15 px from where it went down over about 30 ms. */
async function land(finger, others) {
  const x0 = finger.x, y0 = finger.y;
  await send('touchStart', [...others, finger]);
  for (const [dx, dy] of [[6, 4], [11, 8], [12, 9]]) { // 15 px from where it went down
    await sleep(10);
    finger.x = x0 + dx;
    finger.y = y0 + dy;
    await send('touchMove', [...others, finger]);
  }
}

/* ---------- the chase camera ---------- */

test('two fingers slid sideways swing the camera round the aircraft, to the side and to the front, without the stick', async () => {
  const where = await game.evaluate(() => [document.elementFromPoint(120, 330).id, document.elementFromPoint(220, 330).id]);
  assert.deepEqual(where, ['gl', 'stickzone'], 'one finger on the bare view, one on the stick zone');
  const start = await view();
  assert.ok(Math.abs(start.aroundDeg) < 1, `behind the aircraft: ${start.aroundDeg}`);
  const a = { id: 1, x: 120, y: 330 }, b = { id: 2, x: 220, y: 330 };
  await send('touchStart', [a]);
  await send('touchStart', [a, b]);
  await slide([a, b], -15, 0, 10); // 150 px to the left
  const side = await view();
  assert.equal(side.held, true);
  assert.ok(Math.abs(Math.abs(side.aroundDeg) - 86) < 3, `to the side: ${side.aroundDeg}`);
  assert.ok(Math.abs(side.distM - start.distM) < 0.5, `as far as before: ${start.distM} -> ${side.distM}`);
  assert.equal(side.stickId, null, 'the stick did not keep the finger on its zone');
  assert.deepEqual([side.stickX, side.stickY], [0, 0], 'no stick input');
  await game.screenshot(path.join(ARTIFACTS, 'orbit-side-phone.png'), { frames: 2 });
  await slide([a, b], -8, 0, 20); // 160 px more: in front
  const front = await view();
  assert.ok(Math.abs(front.aroundDeg) > 170, `in front: ${front.aroundDeg}`);
  await game.screenshot(path.join(ARTIFACTS, 'orbit-front-phone.png'), { frames: 2 });
  // up and down: raised, then down to about level and never under the water
  await slide([a, b], 0, 30, 10);
  const high = await view();
  assert.ok(high.elevationDeg > 75 && high.elevationDeg <= 80.5, `high above, never over the top: ${high.elevationDeg}`);
  await slide([a, b], 0, -40, 20);
  const low = await view();
  assert.ok(low.elevationDeg > -2.5 && low.elevationDeg < 2, `about level: ${low.elevationDeg}`);
  assert.ok(low.aboveWaterM >= 1.3, `above the water: ${low.aboveWaterM}`);
  await send('touchEnd', []);
  const released = await view();
  assert.equal(released.held, false);
  assert.equal(released.gesture, 'idle');
  assert.ok(Math.abs(released.yaw - front.yaw) < 1e-9 || Math.abs(Math.abs(released.yaw - front.yaw) - Math.PI * 2) < 1e-9, 'stays put');
  await backBehind();
});

test('let go, the view stays about 3 s, then glides back behind in about 0.6 s; a new drag stops the glide', async () => {
  await twoFingerSlide({ id: 1, x: 100, y: 300 }, { id: 2, x: 160, y: 300 }, 10, 0, 6);
  const yaw = (await view()).yaw;
  assert.ok(Math.abs(yaw + 0.6) < 0.02, `turned: ${yaw}`);
  const steps = await game.evaluate(() => {
    /* global stepOrbitCam */
    const out = [];
    for (const dt of [2.9, 0.4]) { stepOrbitCam(dt); out.push(ORBIT_CAM.yaw); }
    return out;
  });
  assert.equal(steps[0], yaw, 'still where it was put after 2.9 s');
  assert.ok(steps[1] > yaw && steps[1] < 0, `gliding back at 3.3 s: ${steps[1]}`);
  // two fingers again mid-glide: it stops where it is and goes on from there
  const a = { id: 3, x: 100, y: 300 }, b = { id: 4, x: 160, y: 300 };
  await send('touchStart', [a]);
  await send('touchStart', [a, b]);
  const caught = await game.evaluate(() => { stepOrbitCam(2); return [ORBIT_CAM.yaw, ORBIT_CAM.held]; });
  assert.deepEqual(caught, [steps[1], true]);
  await send('touchEnd', []);
  await settle();
  const done = await game.evaluate(() => { stepOrbitCam(3.0); const a = ORBIT_CAM.yaw; stepOrbitCam(0.61); return [a, ORBIT_CAM.yaw]; });
  assert.equal(done[0], steps[1], 'held 3 s again');
  assert.equal(done[1], 0, 'back behind');
  const behind = await view();
  assert.ok(Math.abs(behind.aroundDeg) < 1, `behind: ${behind.aroundDeg}`);
});

test('two fingers landing apart and jittering, either on the stick zone: the camera turns, the stick never shows nor steers', async () => {
  await watchStick();
  const zoneAt = { x: 300, y: 600 }, viewAt = { x: 110, y: 600 }, zoneToo = { x: 250, y: 470 };
  const cases = [
    ['first on the zone', 20, zoneAt, viewAt], ['first on the zone', 120, zoneAt, viewAt],
    ['second on the zone', 120, viewAt, zoneAt], ['both on the zone', 120, zoneAt, zoneToo],
  ];
  const ids = await game.evaluate(pts => pts.map(p => document.elementFromPoint(p.x, p.y).id), [zoneAt, viewAt, zoneToo]);
  assert.deepEqual(ids, ['stickzone', 'gl', 'stickzone']);
  for (const [where, gapMs, at1, at2] of cases) {
    await backBehind();
    await watchStick();
    const label = `${where}, ${gapMs} ms apart`;
    const a = { id: 11, ...at1 }, b = { id: 12, ...at2 };
    const t0 = Date.now();
    await land(a, []);
    await sleep(Math.max(0, gapMs - (Date.now() - t0)));
    await land(b, [a]);
    const landed = await stickLog();
    const gap = landed.downs[1] - landed.downs[0];
    assert.ok(gap >= gapMs - 5 && gap < 250, `${label}: the second finger landed ${gap.toFixed(0)} ms after the first`);
    const before = await controlsNow();
    await slide([a, b], -10, 0, 4); // the orbit: 40 px to the left so far
    const mid = await controlsNow();
    if (where === 'first on the zone' && gapMs === 120) {
      await game.screenshot(path.join(ARTIFACTS, 'orbit-stick-hidden-phone.png'), { frames: 2 });
    }
    await slide([a, b], -10, 0, 4);
    const turned = await view();
    assert.ok(turned.yaw > 0.7, `${label}: the camera turned with the fingers: ${turned.yaw}`);
    assert.equal(turned.gesture, 'orbit', label);
    for (const c of [before, mid]) assert.deepEqual(c, { pitch: 0, roll: 0, stickShown: false }, `${label}: no stick input reaches the controls`);
    // one finger lifts, the other goes on sliding: it is not the stick, until every finger is up
    await send('touchEnd', [b]); // CDP lifts the points it lists
    await slide([a], 0, -12, 5);
    const left = await view();
    assert.deepEqual([left.gesture, left.stickId, left.stickX, left.stickY], ['wait', null, 0, 0], `${label}: the finger left behind`);
    assert.deepEqual(await controlsNow(), { pitch: 0, roll: 0, stickShown: false }, `${label}: after one finger lifted`);
    await send('touchEnd', []);
    const log = await stickLog();
    assert.equal(log.shown, false, `${label}: #stick stayed hidden`);
    assert.equal(log.maxStick, 0, `${label}: stick.x and stick.y stayed 0 after every pointer event`);
  }
  await backBehind();
});

test('one finger on the stick: nothing for 300 ms (a second finger may come), then the stick with all of its move', async () => {
  await watchStick();
  const f = { id: 21, x: 300, y: 650 };
  await send('touchStart', [f]);
  f.x += 30;
  await send('touchMove', [f]);
  const early = await controlsNow();
  assert.equal(early.stickShown, false, 'moved 30 px at once: not yet the stick');
  assert.equal((await view()).stickId, null);
  await sleep(400);
  const moved = await view();
  assert.ok(moved.stickId !== null, 'the stick\'s after 300 ms, though no move came since');
  assert.ok(Math.abs(moved.stickX - 30 / 55) < 1e-9 && moved.stickY === 0, `all of the move: ${moved.stickX}`);
  const c = await controlsNow();
  assert.equal(c.stickShown, true);
  assert.ok(c.roll > 0.15, `the controls get it: ${c.roll}`);
  assert.deepEqual([moved.yaw, moved.pitch], [0, 0], 'no orbit');
  await send('touchEnd', []);
  const off = await controlsNow();
  assert.deepEqual(off, { pitch: 0, roll: 0, stickShown: false }, 'let go');
  // held still: the stick's after 300 ms with no second finger, shown where it went down
  const g = { id: 22, x: 320, y: 600 };
  await send('touchStart', [g]);
  assert.equal((await controlsNow()).stickShown, false, 'not yet: a second finger may come');
  await sleep(400);
  const held = await view();
  assert.ok(held.stickId !== null, 'the stick\'s after 300 ms');
  assert.equal((await controlsNow()).stickShown, true);
  g.y -= 10;
  await send('touchMove', [g]);
  assert.ok(Math.abs((await view()).stickY + 10 / 55) < 1e-9, 'it steers from there');
  await send('touchEnd', []);
  await backBehind();
});

test('a finger whose up never came (iOS can drop a pointerup) does not block the stick', async () => {
  // a finger on the view the gesture still follows, though it is off the screen: it would wait for a partner and pair
  // the next stick finger into an orbit for ever
  await game.evaluate(() => {
    /* global orbitGestureDown, ORBIT_GESTURE */
    orbitGestureDown(ORBIT_GESTURE, 999, 100, 400, performance.now(), 2, false);
  });
  assert.equal(await game.evaluate(() => ORBIT_GESTURE.count), 1, 'a stale finger is followed');
  const f = { id: 31, x: 300, y: 650 };
  await send('touchStart', [f]);
  await sleep(400);
  f.x += 20;
  await send('touchMove', [f]);
  const v = await view();
  assert.ok(v.stickId !== null && v.stickX > 0.3, `the stick shows and steers: ${v.stickId} ${v.stickX}`);
  assert.equal((await controlsNow()).stickShown, true);
  assert.deepEqual([v.yaw, v.pitch], [0, 0], 'no orbit with the stale finger');
  await send('touchEnd', []);
  await backBehind();
});

test('a finger flying the stick keeps it while other fingers look round; one just down is taken back', async () => {
  const s = { id: 5, x: 300, y: 650 };
  await send('touchStart', [s]);
  s.x += 30;
  await send('touchMove', [s]);
  await new Promise(resolve => setTimeout(resolve, 350)); // held a while: it is flying
  const flying = await view();
  assert.ok(flying.stickId !== null && flying.stickX > 0.4, `the stick is held: ${flying.stickX}`);
  const c1 = { id: 6, x: 100, y: 300 }, c2 = { id: 7, x: 240, y: 400 };
  await send('touchStart', [s, c1]);
  await send('touchStart', [s, c1, c2]);
  await slide([c1, c2], 10, 0, 4, [s]);
  const both = await view();
  assert.ok(both.yaw < -0.3, `orbiting: ${both.yaw}`);
  assert.deepEqual([both.stickId, both.stickX, both.stickY], [flying.stickId, flying.stickX, flying.stickY], 'the stick unchanged');
  await send('touchEnd', []); // CDP lifts every finger at once
  const up = await view();
  assert.deepEqual([up.held, up.stickId], [false, null]);
  await backBehind();

  // beside the stick one finger on the view is enough: steer and look round
  const t = { id: 10, x: 300, y: 650 };
  await send('touchStart', [t]);
  t.x -= 30;
  await send('touchMove', [t]);
  await new Promise(resolve => setTimeout(resolve, 350)); // 300 ms with no second finger: the stick's
  const look = { id: 13, x: 100, y: 400 };
  await send('touchStart', [t, look]);
  await slide([look], 10, 0, 5, [t]);
  const steering = await view();
  assert.ok(Math.abs(steering.yaw + 0.5) < 0.02, `one finger turned the view: ${steering.yaw}`);
  assert.ok(Math.abs(steering.stickX + 30 / 55) < 1e-9, `the stick still steers left: ${steering.stickX}`);
  await send('touchEnd', []);
  await backBehind();

  // two fingers landing together on the stick zone: the stick lets go of the first, both orbit
  await twoFingerSlide({ id: 8, x: 250, y: 500 }, { id: 9, x: 320, y: 520 }, -10, 0, 5);
  const zone = await view();
  assert.ok(Math.abs(zone.yaw - 0.5) < 0.02, `orbited: ${zone.yaw}`);
  assert.deepEqual([zone.stickId, zone.stickX, zone.stickY], [null, 0, 0]);
  await backBehind();
});

test('the map, the throttle and the buttons start no orbit', async () => {
  const rects = await game.evaluate(() => Object.fromEntries(['nav-c', 'thr', 'b-flaps'].map(id => {
    const r = document.getElementById(id).getBoundingClientRect();
    return [id, [r.left + r.width / 2, r.top + r.height / 2]];
  })));
  for (const [id, [x, y]] of Object.entries(rects)) {
    await twoFingerSlide({ id: 1, x: x - 10, y }, { id: 2, x: x + 10, y }, 0, 3, 5);
    const v = await view();
    assert.deepEqual([v.yaw, v.pitch], [0, 0], `nothing from ${id}`);
  }
  await game.evaluate(() => {
    /* global recentreMapCamera, MAP, setThrottle, st, updateFlapsUI */
    recentreMapCamera(MAP.cam, 0, false);
    setThrottle(0.55);
    st.flaps = 0;
    updateFlapsUI();
  });
});

/* ---------- tilt, the mouse ---------- */

test('without the stick (tilt) one finger drags; a mouse drags on the view', async () => {
  await game.evaluate(() => { document.getElementById('stickzone').hidden = true; });
  const f = { id: 1, x: 200, y: 400 };
  await send('touchStart', [f]);
  await slide([f], -20, 0, 5);
  await send('touchEnd', []);
  assert.ok(Math.abs((await view()).yaw - 1.0) < 0.02, 'one finger turned it');
  await game.evaluate(() => { document.getElementById('stickzone').hidden = false; });
  await backBehind();

  await game.page.mouse.move(100, 400); // the bare view, left of the stick zone
  await game.page.mouse.down();
  await game.page.mouse.move(50, 400, { steps: 5 });
  await game.page.mouse.up();
  const mouse = await view();
  assert.ok(Math.abs(mouse.yaw - 0.5) < 0.02, `the mouse turned it: ${mouse.yaw}`);
  assert.equal(mouse.held, false);
  await backBehind();
});

test('no unexpected errors were logged', () => game.assertNoErrors());
