// Looking around the aircraft (ARCHITECTURE 4.25) on a phone held upright with the touch stick: real touches (CDP
// Input.dispatchTouchEvent, one finger moved per event as a phone sends them). Two fingers on the view swing the chase
// camera round the aircraft (to the side, to the front) and up, never under the water; a finger flying the stick
// keeps it; the map, the throttle and the buttons start nothing; the view stays 3 s after the fingers lift and glides
// back; the cabin view turns the head; without the stick (tilt) one finger drags, and a mouse drags on a desktop.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from '../harness/game.mjs';

const ARTIFACTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'artifacts');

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
    const look = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    return {
      yaw: ORBIT_CAM.yaw, pitch: ORBIT_CAM.pitch, held: ORBIT_CAM.held, gesture: ORBIT_GESTURE.mode,
      // where the camera is round the aircraft: 0 behind, ±180 in front (degrees, signed)
      aroundDeg: Math.atan2(-fwd.x * oz + fwd.z * ox, -fwd.x * ox - fwd.z * oz) * 180 / Math.PI,
      elevationDeg: Math.atan2(c.y - p.y, Math.hypot(ox, oz)) * 180 / Math.PI,
      distM: c.distanceTo(p), aboveWaterM: c.y - waveHeight(c.x, c.z, RENDER_POSE.time),
      // which way the camera looks, against the aircraft's heading (degrees, + to the left)
      lookDeg: Math.atan2(fwd.z * look.x - fwd.x * look.z, look.x * fwd.x + look.z * fwd.z) * 180 / Math.PI,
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

test('a finger flying the stick keeps it while two other fingers orbit; a fresh one is taken back', async () => {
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
  await send('touchMove', [s]); // the two orbit fingers lift
  assert.equal((await view()).held, false);
  await send('touchEnd', []);
  assert.equal((await view()).stickId, null);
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

/* ---------- the cabin, tilt, the mouse ---------- */

test('in the cabin the same gesture turns the head', async () => {
  await game.evaluate(() => { camMode = 1; });
  await view();
  await twoFingerSlide({ id: 1, x: 100, y: 400 }, { id: 2, x: 180, y: 400 }, 15, 0, 8);
  const left = await view();
  assert.ok(Math.abs(left.lookDeg - 69) < 3, `looking left: ${left.lookDeg}`);
  await game.screenshot(path.join(ARTIFACTS, 'orbit-cabin-left-phone.png'), { frames: 2 });
  await twoFingerSlide({ id: 1, x: 100, y: 400 }, { id: 2, x: 180, y: 400 }, -40, 0, 10);
  const right = await view();
  assert.ok(Math.abs(right.lookDeg + 137.5) < 2, `as far right as a head turns: ${right.lookDeg}`);
  await game.evaluate(() => { camMode = 0; });
  assert.equal((await view()).yaw, 0, 'another view starts from behind');
  await backBehind();
});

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
