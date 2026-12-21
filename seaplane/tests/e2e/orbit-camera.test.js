// Looking around the aircraft (ARCHITECTURE 4.25) on a phone held upright with the touch stick: real touches (CDP
// Input.dispatchTouchEvent, one finger moved per event as a phone sends them). Two fingers on the view swing the chase
// camera round the aircraft (to the side, to the front) and up, never under the water; a finger flying the stick
// keeps it; the map, the throttle and the buttons start nothing; without the stick (tilt) one finger drags, and a
// mouse drags on a desktop. The view stays where it was put: no timer brings it back, the CAM button and a reset of
// the flight keep it, and only the Reset view button (shown while the view is turned, clear of the HUD's boxes and
// the stick zone) eases it back behind; its tap moves no stick and starts no orbit. A new load of the page starts
// behind the aircraft. There is no cabin view: an old saved session's camera 1 comes back as the chase camera.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from '../harness/game.mjs';

const ARTIFACTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'artifacts');

let game;
let cdp;
/** Page side: the aircraft in level flight over the fjord (a reset of the flight, as a task start or a retry makes). */
function placeInFlight() {
  const sim = window.SeaplaneSim;
  sim.debug.reset({ x: 0, z: -2000, y: 160, speed: 50, headingDeg: 20 });
  sim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 0.55, flaps: 0 });
  sim.debug.advance(2);
  sim.debug.setControls(null);
}
before(async () => {
  game = await launchGame({ size: { width: 390, height: 844 }, touch: true });
  cdp = await game.context.newCDPSession(game.page);
  await game.startTask('free', { seed: 1 });
  await game.evaluate(placeInFlight);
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
  /* global orbitCamReset, orbitGestureReset, syncOrbitResetButton, camMode */
  orbitGestureReset(ORBIT_GESTURE);
  orbitCamReset(ORBIT_CAM);
  ORBIT_CAM.held = false;
  syncOrbitResetButton();
  camMode = 0;
});

/* ---------- the Reset view button ---------- */

/** Page side: the button, where to tap it, and the HUD boxes (and the stick zone) it lies on: none, when it is placed well. */
function resetButtonState() {
  const el = document.getElementById('b-view-reset');
  const r = el.getBoundingClientRect();
  const shown = !el.hidden && el.getClientRects().length > 0;
  const boxes = '.tl .inst,#slot-left>*,#slot-top-center>*,#obj,.tr .btn,#nav,.toast.on,#slot-card>*,#coach,.thr-col,.thr .rd,'
    + '.br .btn,#slot-bottom-left>*,#slot-bottom>*,#stickzone';
  const on = [];
  if (shown) {
    for (const box of document.querySelectorAll(boxes)) {
      const q = box.getBoundingClientRect();
      if (q.width && q.height && q.left < r.right && q.right > r.left && q.top < r.bottom && q.bottom > r.top) on.push(box.id || box.className);
    }
  }
  const top = shown ? document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) : null;
  return {
    shown, x: r.left + r.width / 2, y: r.top + r.height / 2, width: r.width, height: r.height, on,
    takesTheTap: !!top && top.closest('#b-view-reset') === el, inView: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
  };
}
const resetButton = () => game.evaluate(resetButtonState);
/** One finger taps (x, y) with no other finger on the screen. */
async function tap(x, y) {
  await send('touchStart', [{ id: 30, x, y }]);
  await send('touchEnd', []);
  await settle();
}
/** The ease back as drawn frames step it, dt real seconds each: the yaw after each. */
const stepFrames = dts => game.evaluate(list => list.map(dt => {
  /* global stepOrbitCam */
  stepOrbitCam(dt);
  return ORBIT_CAM.yaw;
}), dts);
const resetS = () => game.evaluate(() => /* global ORBIT_CAM_CFG */ ORBIT_CAM_CFG.resetS);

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

test('let go: the view stays where it was put, with no timer back, and the Reset view button shows, clear of the HUD', async () => {
  assert.equal((await resetButton()).shown, false, 'behind the aircraft: no button');
  const a = { id: 1, x: 100, y: 300 }, b = { id: 2, x: 160, y: 300 };
  await send('touchStart', [a]);
  await send('touchStart', [a, b]);
  assert.equal((await resetButton()).shown, false, 'two fingers down, nothing turned yet: no button');
  await slide([a, b], 10, 0, 1);
  await settle();
  assert.equal((await resetButton()).shown, true, 'the button shows as the view starts to turn, the fingers still down');
  await slide([a, b], 10, 0, 5);
  await send('touchEnd', []);
  const turned = await view();
  assert.ok(Math.abs(turned.yaw + 0.6) < 0.02, `turned: ${turned.yaw}`);
  assert.deepEqual([turned.stickId, turned.stickX, turned.stickY], [null, 0, 0], 'the stick did not move');
  // well past the old 3 s hold and 0.6 s glide: in real time, and in drawn frames
  await new Promise(resolve => setTimeout(resolve, 4200));
  const later = await stepFrames([2.9, 0.4, 0.4, 60, 600]);
  assert.deepEqual(later, later.map(() => turned.yaw), 'still where it was put');
  const still = await view();
  assert.ok(Math.abs(still.aroundDeg - turned.aroundDeg) < 0.5 && Math.abs(still.aroundDeg) > 25, `still a side view: ${still.aroundDeg}`);
  const button = await resetButton();
  assert.equal(button.shown, true, 'the button stays while the view is turned');
  assert.deepEqual(button.on, [], 'clear of every HUD box and outside the stick zone');
  assert.ok(button.takesTheTap && button.inView, 'on screen, nothing over it');
  assert.ok(button.height >= 26 && button.width < 150, `small, and big enough for a finger: ${button.width} x ${button.height}`);
  assert.equal(await game.evaluate(() => document.getElementById('b-view-reset').textContent), 'Reset view');
  await game.screenshot(path.join(ARTIFACTS, 'orbit-reset-button-phone.png'), { frames: 2 });
});

test('the CAM button changes the distance only, and a reset of the flight keeps the view: the turn and the button stay', async () => {
  const before = await view();
  assert.ok(Math.abs(before.yaw + 0.6) < 0.02, `turned by the test before: ${before.yaw}`);
  const cam = await game.evaluate(() => {
    const r = document.getElementById('b-cam').getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2];
  });
  await tap(...cam);
  await game.advance(3); // the camera eases out to the wide view's distance
  const wide = await view();
  assert.equal(await game.evaluate(() => camMode), 2, 'the wide view');
  assert.equal(wide.yaw, before.yaw, 'the turn is kept');
  assert.equal(wide.pitch, before.pitch);
  assert.ok(wide.distM > before.distM * 1.3, `further away: ${before.distM} -> ${wide.distM}`);
  assert.ok(Math.abs(wide.aroundDeg - before.aroundDeg) < 4, `the same side view: ${before.aroundDeg} -> ${wide.aroundDeg}`);
  assert.equal((await resetButton()).shown, true, 'the button stays');
  await game.screenshot(path.join(ARTIFACTS, 'orbit-wide-turned-phone.png'), { frames: 2 });
  await game.page.keyboard.press('c'); // and back to the chase view on the C key
  await game.advance(3);
  const chase = await view();
  assert.equal(await game.evaluate(() => camMode), 0);
  assert.equal(chase.yaw, before.yaw, 'kept again');
  assert.ok(Math.abs(chase.distM - before.distM) < 1, `the chase view's distance: ${chase.distM}`);
  // a reset of the flight (a task start, a retry, a placement): the view is the pilot's, it stays
  await game.evaluate(placeInFlight);
  const placed = await view();
  assert.equal(placed.yaw, before.yaw, 'kept over a reset of the flight');
  assert.ok(Math.abs(placed.aroundDeg - before.aroundDeg) < 4, `the same side view: ${placed.aroundDeg}`);
  assert.equal((await resetButton()).shown, true);
  // the menu hides the button with the HUD and changes nothing
  await game.evaluate(() => window.SeaplaneSim.ui.openMenu());
  assert.equal((await resetButton()).shown, false, 'hidden with the HUD behind the menu');
  await game.evaluate(() => window.SeaplaneSim.ui.closeMenu());
  assert.equal(await game.evaluate(() => /* global mode */ mode), 'fly');
  assert.equal((await resetButton()).shown, true, 'back with the HUD');
  assert.equal((await view()).yaw, before.yaw);
});

test('Reset view eases the view back behind and hides the button; its tap moves no stick and starts no orbit', async () => {
  const turned = await view();
  const button = await resetButton();
  assert.equal(button.shown, true);
  await tap(button.x, button.y);
  const pressed = await view();
  assert.equal((await resetButton()).shown, false, 'pressed: the button hides at once');
  assert.equal(pressed.yaw, turned.yaw, 'the ease starts from where the view was');
  assert.deepEqual([pressed.stickId, pressed.stickX, pressed.stickY], [null, 0, 0], 'the tap did not reach the stick');
  assert.deepEqual([pressed.gesture, pressed.held], ['idle', false], 'and started no orbit');
  const duration = await resetS();
  assert.ok(duration >= 0.3 && duration <= 0.8, `short: ${duration} s`);
  const [half] = await stepFrames([duration / 2]);
  assert.ok(Math.abs(half - turned.yaw / 2) < 1e-9, `half way back at half the time: ${half}`);
  // a new drag during the ease stops it where it is; the view stays there and the button is back
  const a = { id: 3, x: 100, y: 300 }, b = { id: 4, x: 160, y: 300 };
  await send('touchStart', [a]);
  await send('touchStart', [a, b]);
  await settle();
  assert.deepEqual(await stepFrames([2, 60]), [half, half], 'caught mid-ease: stays');
  await send('touchEnd', []);
  await settle();
  assert.deepEqual(await stepFrames([3, 0.61, 60]), [half, half, half], 'let go: it stays there, the ease is over');
  const again = await resetButton();
  assert.equal(again.shown, true, 'still turned: the button is back');
  // pressed again: all the way, to exactly the default view
  await tap(again.x, again.y);
  const steps = await stepFrames([duration * 0.99, duration * 0.02]);
  assert.ok(Math.abs(steps[0]) < Math.abs(half) && Math.sign(steps[0]) === Math.sign(half), `on its way, never past behind: ${steps[0]}`);
  assert.equal(steps[1], 0, 'back behind');
  const behind = await view();
  assert.deepEqual([behind.yaw, behind.pitch], [0, 0]);
  assert.ok(Math.abs(behind.aroundDeg) < 1, `behind: ${behind.aroundDeg}`);
  assert.equal((await resetButton()).shown, false, 'the default view: no button');
  assert.deepEqual(await stepFrames([10]), [0], 'and it stays the default view');
});

test('a thumb flying the stick keeps it while another finger taps Reset view', async () => {
  await twoFingerSlide({ id: 1, x: 100, y: 300 }, { id: 2, x: 160, y: 300 }, 10, 0, 6);
  const turned = await view();
  assert.ok(Math.abs(turned.yaw + 0.6) < 0.02, `turned: ${turned.yaw}`);
  const s = { id: 5, x: 300, y: 650 };
  await send('touchStart', [s]);
  s.x += 30;
  await send('touchMove', [s]);
  const flying = await view();
  assert.ok(flying.stickId !== null && flying.stickX > 0.4, `the stick steers: ${flying.stickX}`);
  const button = await resetButton();
  const t = { id: 6, x: button.x, y: button.y };
  await send('touchStart', [s, t]);
  await send('touchEnd', [t]); // the tapping finger lifts, the thumb stays
  const pressed = await view();
  assert.equal(await game.evaluate(() => ORBIT_CAM.easing), true, 'a second finger\'s tap resets the view too (it gets no click)');
  assert.equal((await resetButton()).shown, false);
  assert.deepEqual([pressed.stickId, pressed.stickX, pressed.stickY], [flying.stickId, flying.stickX, flying.stickY], 'the stick flies on, untouched');
  assert.equal(pressed.held, false, 'no orbit from the tap');
  assert.equal(await game.evaluate(() => stick.off), false, 'the stick is not switched off');
  assert.deepEqual(await stepFrames([await resetS() + 0.01]), [0], 'back behind');
  await send('touchEnd', []);
  await backBehind();
});

test('a second finger turns the view: the stick lets go at once and stays off until the fingers lift', async () => {
  const s = { id: 5, x: 300, y: 650 };
  await send('touchStart', [s]);
  s.x += 30;
  await send('touchMove', [s]);
  const flying = await view();
  assert.ok(flying.stickId !== null && flying.stickX > 0.4, `the stick shows and steers at once: ${flying.stickX}`);
  assert.equal(await game.evaluate(() => !document.getElementById('stick').hidden), true);
  await new Promise(resolve => setTimeout(resolve, 350)); // flown a while
  const c = { id: 6, x: 100, y: 400 };
  await send('touchStart', [s, c]);
  await slide([s, c], -10, 0, 5);
  const both = await view();
  assert.ok(both.yaw > 0.3, `orbiting: ${both.yaw}`);
  assert.deepEqual([both.stickId, both.stickX, both.stickY], [null, 0, 0], 'the stick let go: no input');
  assert.equal(await game.evaluate(() => document.getElementById('stick').hidden), true, 'not shown');
  // one finger lifts: the other is still not the stick, and a new finger on the zone is not taken either
  await send('touchEnd', [c]);
  await slide([c], 0, 0, 0);
  await send('touchMove', [{ ...s, x: s.x - 20 }]);
  const third = { id: 9, x: 330, y: 700 };
  await send('touchStart', [{ ...s, x: s.x - 20 }, third]);
  await send('touchMove', [{ ...s, x: s.x - 20 }, { ...third, x: third.x + 25 }]);
  const after = await view();
  assert.deepEqual([after.stickId, after.stickX], [null, 0], 'still off until the orbit\'s fingers lift');
  await send('touchEnd', []);
  // all lifted: a finger on the zone flies the stick at once again
  const f = { id: 11, x: 300, y: 650 };
  await send('touchStart', [f]);
  f.y -= 20;
  await send('touchMove', [f]);
  const again = await view();
  assert.ok(again.stickId !== null && again.stickY < -0.3, `the stick is back: ${again.stickY}`);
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

test('a desktop: a mouse drag turns the view, it stays, and the Reset view button under the instruments brings it back', async () => {
  const desktop = await launchGame({ size: 'desktop' });
  try {
    await desktop.startTask('free', { seed: 1 });
    await desktop.evaluate(placeInFlight);
    const frame = () => desktop.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const yaw = () => desktop.evaluate(() => ORBIT_CAM.yaw);
    assert.equal((await desktop.evaluate(resetButtonState)).shown, false);
    await desktop.page.mouse.move(520, 330);
    await desktop.page.mouse.down();
    await desktop.page.mouse.move(400, 330, { steps: 6 });
    await frame();
    assert.equal((await desktop.evaluate(resetButtonState)).shown, true, 'the button shows during the drag');
    await desktop.page.mouse.up();
    await frame();
    const turned = await yaw();
    assert.ok(Math.abs(turned - 1.2) < 0.02, `the mouse turned it: ${turned}`);
    await new Promise(resolve => setTimeout(resolve, 4200));
    assert.equal(await desktop.evaluate(() => { stepOrbitCam(3.7); stepOrbitCam(60); return ORBIT_CAM.yaw; }), turned, 'it stays');
    await desktop.page.keyboard.press('c');
    assert.deepEqual(await desktop.evaluate(() => { stepOrbitCam(0.1); return [camMode, ORBIT_CAM.yaw]; }), [2, turned], 'the C key: the wide view, the turn kept');
    const button = await desktop.evaluate(resetButtonState);
    assert.equal(button.shown, true);
    assert.deepEqual(button.on, [], 'clear of every HUD box');
    assert.ok(button.takesTheTap && button.inView);
    await desktop.screenshot(path.join(ARTIFACTS, 'orbit-reset-button-desktop.png'), { frames: 2 });
    await desktop.page.mouse.click(button.x, button.y);
    await frame();
    assert.equal((await desktop.evaluate(resetButtonState)).shown, false, 'clicked: hidden');
    assert.equal(await desktop.evaluate(() => ORBIT_CAM.held), false, 'the click started no drag');
    const back = await desktop.evaluate(() => { stepOrbitCam(ORBIT_CAM_CFG.resetS / 2); const half = ORBIT_CAM.yaw; stepOrbitCam(ORBIT_CAM_CFG.resetS); return [half, ORBIT_CAM.yaw, ORBIT_CAM.pitch]; });
    assert.ok(Math.abs(back[0] - turned / 2) < 1e-9, `eased: ${back[0]}`);
    assert.deepEqual(back.slice(1), [0, 0], 'the default view');
    desktop.assertNoErrors();
  } finally {
    await desktop.close();
  }
});

test('a new load of the page starts behind the aircraft: the turn is not saved', async () => {
  await twoFingerSlide({ id: 1, x: 100, y: 300 }, { id: 2, x: 160, y: 300 }, 10, 0, 6);
  assert.ok(Math.abs((await view()).yaw + 0.6) < 0.02);
  await game.evaluate(() => window.SeaplaneSim.ui.openMenu()); // pausing saves the session
  const saved = JSON.parse(await game.evaluate(() => localStorage.getItem('ff.session')));
  assert.deepEqual(Object.keys(saved).filter(key => /yaw|pitch|orbit|turn/i.test(key)), [], `nothing of the turn in the session: ${JSON.stringify(saved)}`);
  assert.equal(saved.camera, 0, 'the view (chase or wide) is what the session keeps');
  await game.reload();
  await game.startTask('free', { seed: 1 });
  await game.evaluate(placeInFlight);
  const fresh = await view();
  assert.deepEqual([fresh.yaw, fresh.pitch], [0, 0]);
  assert.ok(Math.abs(fresh.aroundDeg) < 1, `behind: ${fresh.aroundDeg}`);
  assert.equal((await resetButton()).shown, false);
});

test('no unexpected errors were logged', () => game.assertNoErrors());
