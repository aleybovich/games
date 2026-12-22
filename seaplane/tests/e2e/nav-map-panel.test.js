// The nav map on a phone held upright (390x844), with real touches (CDP Input.dispatchTouchEvent, multi-touch), and
// its panel's size. The gestures: two fingers moved together pan at once with no pinch before, one finger moves the
// panel (from the map and from the title bar) and can never lose it off the screen, a second finger that joins soon
// makes the two pan and zoom, a lifted finger makes no jump, a tap stays a tap, and nothing turns the camera or moves
// the stick. The reported fault: of two fingers side by side one lands beside the small map; in both orders the two
// are the map's and pan it, the panel stays and the stick is not moved. The panel: the grips resize it towards the free screen inside the safe area, the map is
// redrawn sharp, the size is remembered over a reload and kept apart for upright and sideways, the title bar's
// buttons stay reachable when the screen turns, the large map and the double tap; and on a desktop the mouse.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from '../harness/game.mjs';

const ARTIFACTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'artifacts');
const UPRIGHT = { width: 390, height: 844 };
const SIDEWAYS = { width: 844, height: 390 };
const MARGIN = 6; // the panel keeps this far from the screen's edge (defaultMapPanelConfig().marginPx)

let game;
let cdp;
before(async () => {
  game = await launchGame({ size: UPRIGHT, touch: true, scale: 2, storage: { 'ff.mapr': '800', 'ff.map': 'true' } });
  cdp = await game.context.newCDPSession(game.page);
  await startFlight();
});
after(() => game && game.close());

/** A flight on the page as it is now (also after a reload): the leak counters and the tap recorder are put in. */
async function startFlight() {
  await game.startTask('free', { seed: 1 });
  await game.evaluate(() => {
    /* global tapNav */
    window.__leaks = [];
    for (const id of ['stickzone', 'thr', 'b-flaps', 'gl']) {
      document.getElementById(id).addEventListener('pointerdown', () => window.__leaks.push(id));
    }
    // every tap the gesture model hands on (the path a tap on an aircraft will take)
    window.__taps = [];
    const original = tapNav;
    window.tapNav = o => {
      window.__taps.push({ area: o.area, onButton: o.onButton, x: o.ax, y: o.ay });
      return original(o);
    };
  });
}

/* ---------- touch and page helpers ---------- */

const touchPoints = points => points.map(([x, y], id) => ({ x, y, id, radiusX: 20, radiusY: 20, force: 1 }));
const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: touchPoints(points) });
/** Lifts one finger and leaves the others down: the finger number `id` (its place in the lists given to touch()). */
const liftFinger = ([x, y], id) => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ x, y, id, radiusX: 20, radiusY: 20, force: 1 }] });

/** One finger from `from` to `to` in `steps` moves, then lifted. */
async function drag(from, to, steps = 8) {
  await touch('touchStart', [from]);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    await touch('touchMove', [[from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]]);
  }
  await touch('touchEnd', []);
}
const tap = point => drag(point, point, 1);
/** A double tap on the title bar's free part. On the default panel that is only the 10 px grip mark beside the
 *  buttons, and Chromium gives a touch as wide as a fingertip there to the button next to it (touch adjustment): a
 *  touch 1 px wide stays where it is put. */
async function doubleTapBar() {
  const mark = await rectOf('#nav-h .lbl');
  const point = { x: mark.cx, y: mark.cy, id: 0, radiusX: 1, radiusY: 1, force: 1 };
  for (let i = 0; i < 2; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
}

/** Fingers [x, y] (changed in place) sliding by (dx, dy) per step, one finger moved per event as a phone sends them. */
async function slideOneAtATime(fingers, dx, dy, steps) {
  for (let i = 0; i < steps; i++) {
    for (const f of fingers) {
      f[0] += dx;
      f[1] += dy;
      await touch('touchMove', fingers);
    }
  }
}

const rectOf = selector => game.evaluate(sel => {
  const r = document.querySelector(sel).getBoundingClientRect();
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
}, selector);

const mapState = () => game.evaluate(() => {
  /* global MAP, MAP_GESTURE, mapView, drawMap, stick, ORBIT_CAM, ORBIT_GESTURE */
  drawMap();
  return {
    radiusM: MAP.cam.radiusM, follow: MAP.cam.follow, cx: MAP.cam.cx, cz: MAP.cam.cz, mode: MAP_GESTURE.mode,
    plane: [mapView.planeX / mapView.unit, mapView.planeY / mapView.unit],
    recentreShown: !document.getElementById('nav-rc').hidden,
    leaks: window.__leaks.slice(), stickId: stick.id, stickXY: [stick.x, stick.y], stickOff: stick.off,
    view: [ORBIT_CAM.yaw, ORBIT_CAM.pitch], viewFingers: ORBIT_GESTURE.count,
    pageScale: window.visualViewport ? window.visualViewport.scale : 1,
  };
});

/** No finger on the screen, and the map follows the aircraft at the given radius again. */
async function resetMap(radiusM) {
  await touch('touchEnd', []).catch(() => {}); // (an error when no finger was down)
  await resetMapOnPage(radiusM);
}
const resetMapOnPage = radiusM => game.evaluate(r => {
  /* global setMapRadius, recentreMapCamera */
  MAP.cam.follow = false;
  recentreMapCamera(MAP.cam, 0, false);
  setMapRadius(r);
  drawMap();
  window.__leaks.length = 0;
  window.__taps.length = 0;
}, radiusM);

/** The panel, the map and its canvas as they are now. */
const panelState = () => game.evaluate(() => {
  drawMap();
  const box = el => {
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
  };
  const cv = MAP.cv;
  return {
    nav: box(document.getElementById('nav')), map: box(cv), canvas: [cv.width, cv.height], unit: mapView.unit,
    view: [mapView.width, mapView.height], pos: MAP.pos, sizes: MAP.sizes, big: MAP.big,
    lg: document.getElementById('nav').classList.contains('lg'),
    stored: JSON.parse(localStorage.getItem('ff.mapsize')), screen: [innerWidth, innerHeight],
  };
});

/** Is every button of the title bar wholly on screen, and does a touch at its middle reach it? */
const titleButtons = () => game.evaluate(() => ['nav-out', 'nav-in', 'nav-big', 'nav-x'].map(id => {
  const el = document.getElementById(id), r = el.getBoundingClientRect();
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return { id, onScreen: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, reached: !!hit && (hit === el || el.contains(hit)) };
}));

async function assertButtonsReachable(label) {
  for (const b of await titleButtons()) {
    assert.ok(b.onScreen, `${label}: ${b.id} is on the screen`);
    assert.ok(b.reached, `${label}: a touch reaches ${b.id}`);
  }
}

function assertOnScreen(p, label) {
  const [w, h] = p.screen;
  assert.ok(p.nav.left >= 0 && p.nav.top >= 0 && p.nav.right <= w && p.nav.bottom <= h, `${label}: the panel is on the ${w}x${h} screen: ${JSON.stringify(p.nav)}`);
}

/** The canvas holds the map at the screen's pixel ratio: sharp, not stretched. */
function assertSharp(p, label) {
  assert.equal(p.unit, 2, `${label}: two canvas pixels per CSS pixel on this screen`);
  assert.deepEqual(p.canvas, [Math.round(p.map.width * 2), Math.round(p.map.height * 2)], `${label}: the canvas is as large as the map on screen`);
  assert.deepEqual(p.view, p.canvas, `${label}: the layers are told the canvas' real width and height`);
}

function assertUntouched(state, label) {
  assert.deepEqual(state.leaks, [], `${label}: nothing reached the flight controls or the view`);
  assert.equal(state.stickId, null, `${label}: the stick was not moved`);
  assert.deepEqual(state.view, [0, 0], `${label}: the camera did not turn`);
  assert.equal(state.viewFingers, 0, `${label}: the camera's gesture saw no finger`);
  assert.equal(state.pageScale, 1, `${label}: the page did not zoom`);
}

async function turnTo(size) {
  await game.setSize(size);
  await game.evaluate(() => window.dispatchEvent(new Event('resize')));
}

/* ---------- moving the map with fingers ---------- */

test('upright phone: two fingers moved together, with no pinch before, pan the map at once', async () => {
  await resetMap(800);
  const before = await mapState();
  assert.equal(before.follow, true, 'the map follows the aircraft: nothing was zoomed or panned before');
  const c = await rectOf('#nav-c');
  const panel = await rectOf('#nav');
  assert.ok(c.width < 160 && c.height <= 120, `the default map is small: ${c.width}x${c.height}`);
  // two fingertips 70 px apart, both on the map; they land one after the other and slide down together
  const a = [c.cx - 35, c.cy - 20], b = [c.cx + 35, c.cy - 20];
  await touch('touchStart', [a]);
  await touch('touchStart', [a, b]);
  await slideOneAtATime([a, b], 0, 4, 3);
  const early = await mapState();
  assert.equal(early.follow, false, 'panning after 12 px, with the fingers still down');
  assert.ok(Math.abs(early.plane[1] - before.plane[1] - 12) < 2, `the map is where the fingers are: ${before.plane} -> ${early.plane}`);
  await slideOneAtATime([a, b], 0, 4, 7);
  await touch('touchEnd', []);
  const panned = await mapState();
  assert.ok(Math.abs(panned.plane[0] - before.plane[0]) < 2 && Math.abs(panned.plane[1] - before.plane[1] - 40) < 2,
    `the map moved with the fingers: ${before.plane} -> ${panned.plane}`);
  assert.ok(Math.abs(panned.radiusM - 800) < 1e-6, `no zoom: ${panned.radiusM}`);
  assert.deepEqual(await rectOf('#nav'), panel, 'the panel did not move');
  assert.equal(panned.recentreShown, true, 'the re-centre button shows');
  assertUntouched(panned, 'two-finger pan');
  await game.screenshot(path.join(ARTIFACTS, 'nav-map-panned-upright.png'), { frames: 2 });
});

test('one finger on the map moves the panel, as the title bar does; it never pans the map', async () => {
  await resetMap(800);
  const before = await mapState();
  const c = await rectOf('#nav-c');
  const panel = await rectOf('#nav');
  await drag([c.cx - 30, c.cy - 30], [c.cx - 90, c.cy + 10]);
  const moved = await rectOf('#nav');
  assert.ok(Math.abs(moved.left - (panel.left - 60)) < 1 && Math.abs(moved.top - (panel.top + 40)) < 1, `the panel went with the finger: ${JSON.stringify(panel)} -> ${JSON.stringify(moved)}`);
  let state = await mapState();
  assert.deepEqual([state.follow, state.cx, state.cz, state.radiusM], [true, before.cx, before.cz, 800], 'the map did not pan or zoom');
  assert.notEqual(await game.evaluate(() => localStorage.getItem('ff.mappos')), 'null', 'the place is remembered');
  const bar = await rectOf('#nav-h');
  await drag([bar.left + 8, bar.cy], [bar.left + 8 + 60, bar.cy - 40]);
  const back = await rectOf('#nav');
  assert.ok(Math.abs(back.left - panel.left) < 1 && Math.abs(back.top - panel.top) < 1, 'the title bar moves it too');
  state = await mapState();
  assert.equal(state.follow, true);
  assert.equal(await game.evaluate(() => window.__taps.length), 0, 'no drag was a tap');
  assertUntouched(state, 'panel moves');
  await doubleTapBar();
  assert.equal(await game.evaluate(() => localStorage.getItem('ff.mappos')), 'null', 'a double tap on the title bar: back in its corner');
  assert.deepEqual(await rectOf('#nav'), panel);
});

test('the panel can never be lost: dragged by one finger toward every edge it stays on the screen with its buttons', async () => {
  await resetMap(800);
  for (const [name, dx, dy] of [['left', -700, 0], ['down', 0, 1500], ['right', 700, 0], ['up', 0, -1500], ['the lower left corner', -700, 1500], ['the upper right corner', 700, -1500]]) {
    const c = await rectOf('#nav-c');
    await drag([c.cx, c.cy], [c.cx + dx, c.cy + dy], 10);
    const p = await panelState();
    assertOnScreen(p, `dragged ${name}`);
    assert.ok(p.nav.left >= MARGIN - 0.5 && p.nav.top >= MARGIN - 0.5 && p.nav.right <= UPRIGHT.width - MARGIN + 0.5 && p.nav.bottom <= UPRIGHT.height - MARGIN + 0.5, `dragged ${name}: inside the margin: ${JSON.stringify(p.nav)}`);
    await assertButtonsReachable(`dragged ${name}`);
  }
  // and from where it ends up it is dragged back by the map again (the title bar is not needed)
  const c = await rectOf('#nav-c');
  await drag([c.cx, c.cy], [c.cx - 100, c.cy + 200]);
  const p = await panelState();
  assert.ok(p.nav.right < UPRIGHT.width - 80 && p.nav.top > 150, `it came away from the corner: ${JSON.stringify(p.nav)}`);
  await doubleTapBar();
  assert.equal(await game.evaluate(() => localStorage.getItem('ff.mappos')), 'null');
  assertUntouched(await mapState(), 'panel drags to the edges');
});

test('a second finger that joins a finger on the map soon undoes its panel move: the two pan and zoom about their midpoint; a lifted finger makes no jump', async () => {
  await resetMap(800);
  const before = await mapState();
  const c = await rectOf('#nav-c');
  const panel = await rectOf('#nav');
  const a = [c.cx - 30, c.cy - 30];
  await touch('touchStart', [a]);
  a[1] += 12;
  await touch('touchMove', [a]);
  assert.equal((await mapState()).mode, 'panel', 'the first finger began to move the panel');
  assert.ok(Math.abs((await rectOf('#nav')).top - (panel.top + 12)) < 1);
  // the second finger lands at once: the panel goes back, and the two fingers are a map gesture
  const b = [a[0] + 60, a[1]];
  await touch('touchStart', [a, b]);
  const landed = await mapState();
  assert.equal(landed.mode, 'two');
  assert.deepEqual(await rectOf('#nav'), panel, 'the panel is back where it was');
  assert.deepEqual([landed.cx, landed.cz, landed.radiusM], [before.cx, before.cz, before.radiusM], 'landing the second finger moved nothing on the map');
  // they slide down together: the map pans at once (no dead zone: the first finger was moving already)
  await slideOneAtATime([a, b], 0, 3, 5);
  const panned = await mapState();
  assert.ok(Math.abs(panned.plane[1] - before.plane[1] - 15) < 2, `the map pans with the two: ${before.plane} -> ${panned.plane}`);
  // then they spread from 60 to 120 px apart about their midpoint
  const mid = [(a[0] + b[0]) / 2, a[1]];
  const under = await game.evaluate(([x, y]) => {
    const r = MAP.cv.getBoundingClientRect(), u = mapView.unit;
    const ax = (x - r.left) * u - mapView.width / 2, ay = (y - r.top) * u - mapView.height / 2;
    const k = mapView.scale, cs = mapView.cosH, sn = mapView.sinH;
    return [mapView.centerX + (ax * cs - ay * sn) / k, mapView.centerZ + (ax * sn + ay * cs) / k];
  }, mid);
  for (let i = 0; i < 6; i++) {
    a[0] -= 5;
    await touch('touchMove', [a, b]);
    b[0] += 5;
    await touch('touchMove', [a, b]);
  }
  const pinched = await game.evaluate(([wx, wz]) => {
    drawMap();
    const q = mapView.project(wx, wz, [0, 0]), r = MAP.cv.getBoundingClientRect();
    return { x: r.left + q[0] / mapView.unit, y: r.top + q[1] / mapView.unit, radiusM: MAP.cam.radiusM };
  }, under);
  assert.ok(pinched.radiusM < 800 * 0.55 && pinched.radiusM > 800 * 0.45, `twice as far apart: about twice as close: ${pinched.radiusM}`);
  assert.ok(Math.hypot(pinched.x - mid[0], pinched.y - mid[1]) < 2, `the point between the fingers stayed under them: ${pinched.x},${pinched.y} vs ${mid}`);

  // the second finger lifts: no jump; the finger left does nothing, neither to the map nor to the panel
  await liftFinger(b, 1);
  const lifted = await mapState();
  assert.equal(lifted.mode, 'done', 'one finger is left: it waits');
  a[0] += 10;
  a[1] += 25;
  await touch('touchMove', [a]);
  const on = await mapState();
  assert.deepEqual([on.cx, on.cz, on.radiusM], [lifted.cx, lifted.cz, lifted.radiusM], 'the map stays where the two fingers left it');
  assert.deepEqual(await rectOf('#nav'), panel, 'and the panel does not move');
  await touch('touchEnd', []);
  const done = await mapState();
  assert.equal(done.mode, 'idle');
  assert.equal(await game.evaluate(() => window.__taps.length), 0, 'none of this was a tap');
  assert.equal(await game.evaluate(() => JSON.parse(localStorage.getItem('ff.mapr'))), Math.round(done.radiusM * 10) / 10, 'the zoom is remembered');
  assert.equal(await game.evaluate(() => localStorage.getItem('ff.mappos')), 'null', 'the undone panel move is not remembered');
  assertUntouched(done, 'join, pan, pinch, lift');
});

test('a tap on the map stays a tap: it reaches the tap path with its place, and moves nothing', async () => {
  await resetMap(800);
  const c = await rectOf('#nav-c');
  const before = await mapState();
  // a finger that wobbles 5 px while it is down (the tap slop is 8 px)
  const at = [c.cx + 20, c.cy - 10];
  await touch('touchStart', [at]);
  await touch('touchMove', [[at[0] + 4, at[1] + 3]]);
  await touch('touchEnd', []);
  const taps = await game.evaluate(() => window.__taps.slice());
  assert.deepEqual(taps, [{ area: 'map', onButton: false, x: at[0] + 4, y: at[1] + 3 }], 'one tap, on the map, where the finger was');
  const after = await mapState();
  assert.deepEqual([after.follow, after.cx, after.cz, after.radiusM], [true, before.cx, before.cz, 800], 'the map did not move and still follows');
  // a finger that moves farther moves the panel, and is no tap
  const panel = await rectOf('#nav');
  await drag([c.cx, c.cy], [c.cx - 12, c.cy]);
  assert.equal(await game.evaluate(() => window.__taps.length), 1, 'a 12 px drag is not a tap');
  assert.ok(Math.abs((await rectOf('#nav')).left - (panel.left - 12)) < 1, 'it moved the panel');
  await drag([c.cx - 12, c.cy], [c.cx, c.cy]);
  // a tap on a button is the button's click, and is told apart
  await resetMap(800);
  const plus = await rectOf('#nav-in');
  await tap([plus.cx, plus.cy]);
  assert.deepEqual(await game.evaluate(() => window.__taps.map(t => [t.area, t.onButton])), [['bar', true]]);
  assert.equal((await mapState()).radiusM, 400, '+ was pressed');
  assertUntouched(await mapState(), 'taps');
});

/* The reported fault ("i can't move around with two fingers on the map unless i zoom in out first"): the default map
   is 152 px wide (about 25 mm), two fingertips side by side are 15 to 30 mm apart (95 to 190 px here), so one of them
   lands beside the panel, on the stick zone or the view. */

/** Two fingers side by side, `a` on the map and `b` beside the panel, put down in the order asked and slid 40 px. */
async function pairBesideMap(a, b, mapFirst, dx, dy) {
  // (the place of a finger in the list is its id: the finger on the map is finger 0)
  if (mapFirst) await touch('touchStart', [a]);
  else await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b[0], y: b[1], id: 1, radiusX: 20, radiusY: 20, force: 1 }] });
  await touch('touchStart', [a, b]);
  const landed = await mapState();
  await slideOneAtATime([a, b], dx / 10, dy / 10, 10);
  const during = await mapState();
  await touch('touchEnd', []);
  return { landed, during, after: await mapState() };
}

test('the reported fault: two fingers side by side, one on the small map and one beside it, in both orders: the map pans, the panel stays, the stick is not moved', async () => {
  const c = await rectOf('#nav-c');
  const panel = await rectOf('#nav');
  assert.ok(c.width < 160, 'the default, small map');
  const zoneLeft = (await rectOf('#stickzone')).left;
  // side by side at 95, 140 and 190 px (15, 22 and 30 mm), and one under the other
  const pairs = [95, 140, 190].map(apart => ({ name: `${apart} px to the left`, a: [c.left + 20, c.cy], b: [c.left + 20 - apart, c.cy] }));
  pairs.push({ name: '120 px below', a: [c.cx, c.bottom - 20], b: [c.cx, c.bottom + 100] });
  for (const pair of pairs) {
    assert.ok(pair.b[0] < panel.left || pair.b[1] > panel.bottom, `${pair.name}: the second finger is beside the panel`);
    for (const mapFirst of [true, false]) {
      const label = `${pair.name}, ${mapFirst ? 'the finger on the map first' : 'the finger beside the map first'} (it lands on the ${pair.b[0] >= zoneLeft ? 'stick zone' : 'view'})`;
      await resetMap(800);
      const before = await mapState();
      const run = await pairBesideMap(pair.a.slice(), pair.b.slice(), mapFirst, 0, 40);
      assert.equal(run.landed.mode, 'two', `${label}: the two fingers are one gesture on the map`);
      assert.deepEqual([run.landed.stickId, run.landed.stickXY, run.landed.viewFingers], [null, [0, 0], 0], `${label}: the stick and the camera have no finger`);
      assert.deepEqual([run.during.stickId, run.during.stickXY, run.during.stickOff, run.during.view, run.during.viewFingers], [null, [0, 0], false, [0, 0], 0],
        `${label}: while they slide, the stick is not deflected and the camera does not turn`);
      assert.ok(Math.abs(run.after.plane[1] - before.plane[1] - 40) < 2 && Math.abs(run.after.plane[0] - before.plane[0]) < 2, `${label}: the map panned with the fingers: ${before.plane} -> ${run.after.plane}`);
      assert.ok(Math.abs(run.after.radiusM - 800) < 1e-6, `${label}: no zoom`);
      assert.deepEqual(await rectOf('#nav'), panel, `${label}: the panel did not move`);
      assert.deepEqual([run.after.mode, run.after.stickId, run.after.stickXY, run.after.view], ['idle', null, [0, 0], [0, 0]], `${label}: nothing is left behind`);
      assert.equal(run.after.pageScale, 1);
      if (mapFirst) assert.deepEqual(run.after.leaks, [], `${label}: the finger beside the map never reached the flight controls`);
      assert.equal(await game.evaluate(() => window.__taps.length), 0, `${label}: no tap`);
    }
  }
  // the same with tilt steering (no stick zone: one finger on the view turns the camera)
  await game.evaluate(() => { document.getElementById('stickzone').hidden = true; });
  for (const mapFirst of [true, false]) {
    await resetMap(800);
    const before = await mapState();
    const run = await pairBesideMap([c.left + 20, c.cy], [c.left - 120, c.cy], mapFirst, 30, 30);
    assert.ok(Math.abs(run.after.plane[0] - before.plane[0] - 30) < 2 && Math.abs(run.after.plane[1] - before.plane[1] - 30) < 2, `tilt steering, map first ${mapFirst}: the map panned`);
    assert.deepEqual([run.during.view, run.during.viewFingers, run.after.view], [[0, 0], 0, [0, 0]], `tilt steering, map first ${mapFirst}: the camera did not turn`);
    assert.deepEqual(await rectOf('#nav'), panel);
  }
  await game.evaluate(() => { document.getElementById('stickzone').hidden = false; });
  // a browser in which the panel cannot capture the finger beside it: its events stay on the stick zone or the view,
  // and the map takes them from there (the stick and the camera still get none)
  await game.evaluate(() => { NAV_EL.setPointerCapture = () => { throw new Error('no capture'); }; });
  try {
    for (const pair of [pairs[1], pairs[3]]) {
      for (const mapFirst of [true, false]) {
        const label = `no pointer capture, ${pair.name}, map first ${mapFirst}`;
        await resetMap(800);
        const before = await mapState();
        const run = await pairBesideMap(pair.a.slice(), pair.b.slice(), mapFirst, 0, 40);
        assert.ok(Math.abs(run.after.plane[1] - before.plane[1] - 40) < 2 && Math.abs(run.after.plane[0] - before.plane[0]) < 2, `${label}: the map panned: ${before.plane} -> ${run.after.plane}`);
        assert.deepEqual([run.during.stickId, run.during.stickXY, run.during.view, run.during.viewFingers], [null, [0, 0], [0, 0], 0], `${label}: the stick and the camera got nothing`);
        assert.deepEqual([run.after.mode, run.after.stickId, run.after.view], ['idle', null, [0, 0]], `${label}: nothing is left behind`);
        assert.deepEqual(await rectOf('#nav'), panel, `${label}: the panel did not move`);
      }
    }
  } finally {
    await game.evaluate(() => { delete NAV_EL.setPointerCapture; });
  }
  await game.screenshot(path.join(ARTIFACTS, 'nav-map-pair-beside-upright.png'), { frames: 2 });
});

test('a finger beside the panel that is no pair with the one on the map stays the flight controls\': far away, late, or flying the stick already', async () => {
  const c = await rectOf('#nav-c');
  const panel = await rectOf('#nav');
  const zone = await rectOf('#stickzone');
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const settle = async () => {
    await touch('touchEnd', []);
    await doubleTapBar();
    await resetMap(800);
  };
  // far from the finger on the map (more than 200 px): the stick's, at once; the finger on the map moves the panel
  await resetMap(800);
  let a = [c.cx, c.cy], b = [zone.left + 40, c.cy + 320];
  await touch('touchStart', [a]);
  await touch('touchStart', [a, b]);
  let state = await mapState();
  assert.notEqual(state.stickId, null, 'far away: the stick has it');
  assert.equal(state.mode, 'press');
  await slideOneAtATime([a, b], 0, 3, 10);
  state = await mapState();
  assert.ok(state.stickXY[1] > 0.4, `and it steers: ${state.stickXY}`);
  assert.equal(state.follow, true, 'the map did not pan');
  assert.ok(Math.abs((await rectOf('#nav')).top - (panel.top + 30)) < 1, 'the one finger on the map moved the panel');
  await settle();

  // late: the finger on the map has been moving the panel for longer than the grace: a finger beside it is the stick's
  a = [c.cx, c.cy];
  b = [c.cx, c.bottom + 130];
  await touch('touchStart', [a]);
  a[1] += 20;
  await touch('touchMove', [a]);
  await wait(400);
  await touch('touchStart', [a, b]);
  state = await mapState();
  assert.notEqual(state.stickId, null, 'late: the stick has it');
  assert.equal(state.mode, 'panel', 'and the panel move goes on');
  await settle();

  // a finger that rested on the map for more than a second: one put beside it then is the stick's
  a = [c.cx, c.cy];
  b = [c.cx, c.bottom + 100];
  await touch('touchStart', [a]);
  await wait(1100);
  await touch('touchStart', [a, b]);
  state = await mapState();
  assert.notEqual(state.stickId, null, 'after a long rest: the stick has it');
  await settle();

  // the other order: a finger that flies the stick already (it has moved) keeps the stick when another touches the map
  a = [c.cx, c.bottom - 20];
  b = [c.cx, c.bottom + 100];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b[0], y: b[1], id: 1, radiusX: 20, radiusY: 20, force: 1 }] });
  b[1] += 20;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: b[0], y: b[1], id: 1, radiusX: 20, radiusY: 20, force: 1 }] });
  await touch('touchStart', [a, b]);
  state = await mapState();
  assert.notEqual(state.stickId, null, 'the stick keeps the finger that steers');
  assert.ok(state.stickXY[1] > 0.3, `and its deflection: ${state.stickXY}`);
  assert.equal(state.mode, 'press', 'the finger on the map is alone');
  await settle();

  // ... and one that has held the stick still for longer than 0.3 s keeps it too
  b = [c.cx, c.bottom + 100];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b[0], y: b[1], id: 1, radiusX: 20, radiusY: 20, force: 1 }] });
  await wait(400);
  await touch('touchStart', [a, b]);
  state = await mapState();
  assert.notEqual(state.stickId, null, 'a finger that has had the stick for a while keeps it');
  await settle();
  const end = await mapState();
  assert.deepEqual([end.mode, end.stickId, end.view], ['idle', null, [0, 0]]);
  assert.deepEqual(await rectOf('#nav'), panel);
});

test('two fingers on the map never turn the camera or move the stick, with the touch stick and with tilt steering', async () => {
  for (const tilt of [false, true]) {
    await resetMap(800);
    await game.evaluate(hidden => { document.getElementById('stickzone').hidden = hidden; }, tilt); // tilt steering: no stick zone, one finger on the view turns the camera
    const c = await rectOf('#nav-c');
    const a = [c.cx - 30, c.cy], b = [c.cx + 30, c.cy];
    await touch('touchStart', [a]);
    await touch('touchStart', [a, b]);
    await slideOneAtATime([a, b], -5, 3, 8);
    const during = await mapState();
    assertUntouched(during, `during a two-finger gesture${tilt ? ', tilt steering' : ''}`);
    // the fingers leave the panel while they are down: still the map's
    await slideOneAtATime([a, b], -12, 0, 8);
    await touch('touchEnd', []);
    const state = await mapState();
    assert.equal(state.follow, false);
    assertUntouched(state, `after it${tilt ? ', tilt steering' : ''}`);
  }
  await game.evaluate(() => { document.getElementById('stickzone').hidden = false; });
});

/* ---------- the panel's size ---------- */

test('the grips: 44 px for a finger at the lower corners, shown quietly; the lower-left one resizes towards the free screen', async () => {
  await resetMap(800);
  const start = await panelState();
  assert.deepEqual([start.pos, start.sizes, start.stored], [null, null, null], 'the default place and size');
  for (const corner of ['bl', 'br']) {
    const grip = await rectOf(`.nav-rs.${corner}`);
    assert.ok(grip.width >= 44 && grip.height >= 44, `${corner}: a finger's size: ${grip.width}x${grip.height}`);
    const mark = await game.evaluate(sel => {
      const s = getComputedStyle(document.querySelector(sel), '::after');
      return { w: parseFloat(s.width), image: s.backgroundImage, opacity: parseFloat(s.opacity) };
    }, `.nav-rs.${corner}`);
    assert.ok(mark.w >= 10 && mark.image.includes('gradient') && mark.opacity > 0.5, `${corner}: a visible mark: ${JSON.stringify(mark)}`);
  }
  assert.equal(await game.evaluate(() => getComputedStyle(document.querySelector('.nav-rs.l')).display), 'none', 'the sides are the mouse\'s');

  // the panel is in the upper right: the free screen is to the left and below
  const grip = await rectOf('.nav-rs.bl');
  await drag([grip.cx, grip.cy], [grip.cx - 120, grip.cy + 200]);
  const wide = await panelState();
  assert.ok(Math.abs(wide.nav.left - (start.nav.left - 120)) <= 1 && Math.abs(wide.nav.bottom - (start.nav.bottom + 200)) <= 1,
    `the corner followed the finger: ${JSON.stringify(start.nav)} -> ${JSON.stringify(wide.nav)}`);
  assert.deepEqual([wide.nav.right, wide.nav.top], [start.nav.right, start.nav.top], 'the upper right corner stayed');
  assert.equal(wide.pos, null, 'still in its corner');
  assert.ok(Math.abs(wide.map.width - (start.map.width + 120)) <= 1 && Math.abs(wide.map.height - (start.map.height + 200)) <= 1, 'the map grew by as much, wider than high or higher than wide');
  assert.notEqual(Math.round(wide.map.width), Math.round(wide.map.height), 'not a square');
  assertSharp(wide, 'resized');
  assert.deepEqual(wide.stored, { p: { w: Math.round(wide.map.width), h: Math.round(wide.map.height) }, l: null }, 'remembered, for the screen held upright');
  await assertButtonsReachable('resized');
  const state = await mapState();
  assert.equal(state.follow, true, 'a resize does not pan the map');
  assert.ok(Math.abs(state.plane[0] - wide.map.width / 2) < 1 && Math.abs(state.plane[1] - wide.map.height / 2) < 1, 'the aircraft is in the middle of the larger map');
  assertUntouched(state, 'resize');
  await game.screenshot(path.join(ARTIFACTS, 'nav-map-resized-upright.png'), { frames: 2 });
});

test('a resize stops at the edge of the screen and at the size the title bar needs', async () => {
  let grip = await rectOf('.nav-rs.bl');
  await drag([grip.cx, grip.cy], [grip.cx - 900, grip.cy + 2000], 12);
  const largest = await panelState();
  assert.deepEqual([largest.nav.left, largest.nav.bottom], [MARGIN, UPRIGHT.height - MARGIN], 'as far as the screen goes');
  assertOnScreen(largest, 'dragged out');
  assertSharp(largest, 'dragged out');
  await assertButtonsReachable('dragged out');
  grip = await rectOf('.nav-rs.bl');
  await drag([grip.cx, grip.cy], [grip.cx + 900, grip.cy - 2000], 12);
  const smallest = await panelState();
  const bar = await rectOf('#nav-h');
  assert.ok(smallest.map.height >= 96 && smallest.map.height <= 97, `the smallest map is 96 px high: ${smallest.map.height}`);
  assert.ok(smallest.nav.width >= bar.width && smallest.nav.width < 200, `never narrower than its title bar: ${smallest.nav.width}`);
  assert.ok(Math.abs(smallest.map.width - (smallest.nav.width - 16)) <= 1, 'and the map fills the panel');
  await assertButtonsReachable('dragged in');
  assertSharp(smallest, 'dragged in');
});

test('the size survives a reload', async () => {
  const grip = await rectOf('.nav-rs.bl');
  await drag([grip.cx, grip.cy], [grip.cx - 150, grip.cy + 260]);
  const set = await panelState();
  assert.ok(set.map.width > 300 && set.map.height > 340, `a large map: ${set.map.width}x${set.map.height}`);
  await game.reload();
  await startFlight();
  await game.evaluate(() => window.SeaplaneSim.debug.renderFrames(1));
  const back = await panelState();
  assert.deepEqual(back.nav, set.nav, 'the same panel after a reload');
  assert.deepEqual(back.stored, set.stored);
  assertSharp(back, 'after a reload');
});

test('turning the screen: each way of holding it has its own size, the panel stays on screen and its buttons reachable', async () => {
  const upright = await panelState();
  await turnTo(SIDEWAYS);
  const sideways = await panelState();
  assertOnScreen(sideways, 'turned sideways');
  await assertButtonsReachable('turned sideways');
  assert.ok(sideways.map.height <= 150 && sideways.map.width < 160, `sideways has its own size, the default: ${sideways.map.width}x${sideways.map.height}`);
  assertSharp(sideways, 'turned sideways');
  // sideways, the map is made wide
  const grip = await rectOf('.nav-rs.bl');
  await drag([grip.cx, grip.cy], [grip.cx - 400, grip.cy + 60]);
  const wide = await panelState();
  assert.ok(wide.map.width > wide.map.height * 2, `a wide map: ${wide.map.width}x${wide.map.height}`);
  assert.equal(wide.stored.l.w, Math.round(wide.map.width));
  assert.deepEqual(wide.stored.p, upright.stored.p, 'the upright size is kept beside it');
  await assertButtonsReachable('wide, sideways');
  await game.screenshot(path.join(ARTIFACTS, 'nav-map-resized-sideways.png'), { frames: 2 });
  await turnTo(UPRIGHT);
  const again = await panelState();
  assert.deepEqual(again.nav, upright.nav, 'upright again: the upright size is back');
  await assertButtonsReachable('upright again');

  // a panel dragged away from its corner, with a size too large for the other way of holding the screen
  const bar = await rectOf('#nav-h');
  await drag([bar.left + 8, bar.cy], [bar.left + 8 - 30, bar.cy + 300]);
  const moved = await panelState();
  assert.notEqual(moved.pos, null);
  await game.evaluate(() => {
    /* global placeNav */
    MAP.sizes = { p: MAP.sizes.p, l: { w: 3000, h: 3000 } };
    placeNav();
  });
  for (const size of [SIDEWAYS, UPRIGHT, SIDEWAYS]) {
    await turnTo(size);
    const p = await panelState();
    assertOnScreen(p, `moved, ${size.width}x${size.height}`);
    await assertButtonsReachable(`moved, ${size.width}x${size.height}`);
    assertSharp(p, `moved, ${size.width}x${size.height}`);
  }
  const cut = await panelState();
  assert.deepEqual([cut.nav.left, cut.nav.top, cut.nav.right, cut.nav.bottom], [MARGIN, MARGIN, SIDEWAYS.width - MARGIN, SIDEWAYS.height - MARGIN], 'a size too large is cut down to the screen');
  await turnTo(UPRIGHT);
});

test('the large map fills the screen and is really larger, also sideways; pressed again, the pilot\'s own size is back', async () => {
  for (const size of [UPRIGHT, SIDEWAYS]) {
    await turnTo(size);
    await game.evaluate(() => {
      MAP.sizes = null;
      MAP.pos = null;
      placeNav();
    });
    const normal = await panelState();
    let big = await rectOf('#nav-big');
    await tap([big.cx, big.cy]);
    const large = await panelState();
    assert.deepEqual([large.big, large.lg], [true, true]);
    assert.deepEqual([large.nav.left, large.nav.top, large.nav.right, large.nav.bottom], [MARGIN, MARGIN, size.width - MARGIN, size.height - MARGIN], 'the screen less its margin');
    assert.ok(large.map.width * large.map.height > 4 * normal.map.width * normal.map.height,
      `${size.width}x${size.height}: the large map is much larger: ${normal.map.width}x${normal.map.height} -> ${large.map.width}x${large.map.height}`);
    assertSharp(large, 'large');
    await assertButtonsReachable('large');
    await game.screenshot(path.join(ARTIFACTS, `nav-map-large-${size.width}.png`), { frames: 2 });
    big = await rectOf('#nav-big');
    await tap([big.cx, big.cy]);
    const back = await panelState();
    assert.deepEqual([back.big, back.nav], [false, normal.nav], 'back as it was');
  }
  await turnTo(UPRIGHT);

  // with a size of the pilot's own: the button switches between that size and the largest
  let grip = await rectOf('.nav-rs.bl');
  await drag([grip.cx, grip.cy], [grip.cx - 60, grip.cy + 90]);
  const own = await panelState();
  let big = await rectOf('#nav-big');
  await tap([big.cx, big.cy]);
  assert.equal((await panelState()).nav.width, UPRIGHT.width - 2 * MARGIN);
  assert.deepEqual((await panelState()).stored, own.stored, 'the large map does not replace the size that is remembered');
  big = await rectOf('#nav-big');
  await tap([big.cx, big.cy]);
  assert.deepEqual((await panelState()).nav, own.nav, 'the own size again');

  // a large map that is resized by a grip is the pilot's own size from then on
  big = await rectOf('#nav-big');
  await tap([big.cx, big.cy]);
  grip = await rectOf('.nav-rs.br');
  await drag([grip.cx, grip.cy], [grip.cx - 80, grip.cy - 300]);
  const cut = await panelState();
  assert.deepEqual([cut.big, cut.lg], [false, false]);
  assert.ok(Math.abs(cut.nav.right - (UPRIGHT.width - MARGIN - 80)) <= 1 && Math.abs(cut.nav.bottom - (UPRIGHT.height - MARGIN - 300)) <= 1 && cut.nav.left === MARGIN && cut.nav.top === MARGIN,
    `the lower right corner followed the finger: ${JSON.stringify(cut.nav)}`);
  assert.equal(cut.stored.p.w, Math.round(cut.map.width));
});

test('a double tap on the title bar puts the panel back at its default place and size', async () => {
  const bar = await rectOf('#nav-h');
  await tap([bar.left + 8, bar.cy]);
  await tap([bar.left + 8, bar.cy]);
  const p = await panelState();
  assert.deepEqual([p.pos, p.sizes, p.stored, p.big], [null, null, null, false]);
  assert.ok(p.map.width < 160 && Math.round(p.map.height) === 120, `the default map: ${p.map.width}x${p.map.height}`);
  assert.equal(await game.evaluate(() => localStorage.getItem('ff.mappos')), 'null');
  assert.ok(p.nav.right <= UPRIGHT.width - 12 && p.nav.right > UPRIGHT.width - 14, 'in its corner');
});

/* ---------- drawing at any size ---------- */

test('a wide and a high map: the target\'s arrow, its box and the aircraft use the real width and height', async () => {
  for (const [label, size, dx, dy] of [['high', UPRIGHT, -40, 420], ['wide', SIDEWAYS, -500, 40]]) {
    await turnTo(size);
    await game.evaluate(() => {
      MAP.sizes = null;
      MAP.pos = null;
      placeNav();
    });
    await resetMap(800);
    const grip = await rectOf('.nav-rs.bl');
    await drag([grip.cx, grip.cy], [grip.cx + dx, grip.cy + dy]);
    const drawn = await game.evaluate(() => {
      /* global drawMapEdgeArrow, MAP_TARGET_COLOR */
      const sim = window.SeaplaneSim, p = sim.plane.pos, arrows = [];
      const original = drawMapEdgeArrow;
      window.drawMapEdgeArrow = (...a) => { if (a[5] === MAP_TARGET_COLOR) arrows.push([a[1], a[2]]); return original(...a); };
      try {
        // far away to the east (the map is heading-up: the aircraft's heading decides where that is on screen)
        const h = mapView.headingRad;
        sim.map.setTarget({ x: p.x + Math.cos(h) * 50000, z: p.z + Math.sin(h) * 50000, label: 'Far to the right' }, 'test');
        drawMap();
        const right = arrows.slice();
        arrows.length = 0;
        sim.map.setTarget({ x: p.x + Math.sin(h) * 50000, z: p.z - Math.cos(h) * 50000, label: 'Far ahead' }, 'test');
        drawMap();
        return { right, ahead: arrows.slice(), view: [mapView.width, mapView.height], unit: mapView.unit, plane: [mapView.planeX, mapView.planeY], radiusM: mapView.radiusM, scale: mapView.scale };
      } finally {
        window.drawMapEdgeArrow = original;
      }
    });
    const [w, h] = drawn.view, mg = 10 * drawn.unit;
    assert.notEqual(w, h, `${label}: not a square: ${w}x${h}`);
    assert.deepEqual(drawn.plane, [w / 2, h / 2], `${label}: the aircraft is in the middle`);
    assert.ok(Math.abs(drawn.scale - Math.min(w, h) / (2 * drawn.radiusM)) < 1e-9, `${label}: the radius is measured along the shorter side`);
    assert.equal(drawn.right.length, 1, `${label}: one arrow`);
    assert.ok(Math.abs(drawn.right[0][0] - (w - mg)) < 1 && Math.abs(drawn.right[0][1] - h / 2) < 1, `${label}: the arrow to the right is on the right edge: ${drawn.right[0]} of ${w}x${h}`);
    assert.ok(Math.abs(drawn.ahead[0][1] - mg) < 1 && Math.abs(drawn.ahead[0][0] - w / 2) < 1, `${label}: the arrow ahead is on the top edge: ${drawn.ahead[0]}`);
    await game.screenshot(path.join(ARTIFACTS, `nav-map-target-${label}.png`), { frames: 2 });
    await game.evaluate(() => window.SeaplaneSim.map.clearTarget('test'));
  }
  await turnTo(UPRIGHT);
});

/* ---------- the chase's lines (PLAN 67) in a panel of any size ---------- */

/** Page side: one aircraft on the map's list, 300 m ahead and to the right of the own aircraft, with a captain's long name. */
function addTestAircraft() {
  const sim = window.SeaplaneSim;
  const p = sim.plane.pos;
  const entry = { id: 'panel-test', x: p.x + 210, z: p.z - 210, y: 368, headingDeg: 90, speedKt: 95, type: 'Sea Eagle', registration: 'LN-TST', name: 'Ragnhild' };
  window.__removeTestAircraft = sim.map.addAircraft(() => [entry]);
}

/** The chase as the panel shows it: the mark (client px), the lines and their boxes, the x, the corner grips. */
const chaseState = () => game.evaluate(() => {
  /* global CHASE */
  drawMap();
  const box = el => {
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
  };
  const reached = (el, x, y) => {
    const hit = document.elementFromPoint(x, y);
    return !!hit && (hit === el || el.contains(hit));
  };
  const canvas = MAP.cv.getBoundingClientRect();
  const i = CHASE.ids.indexOf('panel-test');
  const row = document.getElementById('nav-ch'), x = document.getElementById('nav-ch-x'), xr = x.getBoundingClientRect();
  const grip = document.querySelector('.nav-rs.br'), gr = grip.getBoundingClientRect();
  return {
    chased: window.SeaplaneSim.map.chasedId(),
    mark: i < 0 || i >= CHASE.n ? null : { x: canvas.left + CHASE.spots[4 * i], y: canvas.top + CHASE.spots[4 * i + 1], rim: !!CHASE.spots[4 * i + 2] },
    row: row.hidden ? null : box(row),
    texts: row.hidden ? [] : ['nav-ch-n', 'nav-ch-w', 'nav-ch-f'].map(id => Object.assign(box(document.getElementById(id)), { text: document.getElementById(id).textContent })),
    x: row.hidden ? null : Object.assign(box(x), { reached: reached(x, xr.left + xr.width / 2, xr.top + xr.height / 2), reachedLow: reached(x, xr.left + xr.width / 2, xr.bottom - 3) }),
    gripReached: reached(grip, gr.right - 12, gr.bottom - 12),
    rowGap: parseFloat(getComputedStyle(document.getElementById('nav')).rowGap) || 0,
  };
});

/** The lines are inside the panel, under the map; every text is inside the lines and left of the x; the x is reached. */
function assertChaseFits(c, p, label) {
  assert.ok(c.row, `${label}: the lines show`);
  assert.ok(c.row.left >= p.nav.left && c.row.right <= p.nav.right + 0.5 && c.row.bottom <= p.nav.bottom + 0.5, `${label}: the lines are inside the panel: ${JSON.stringify(c.row)} in ${JSON.stringify(p.nav)}`);
  assert.ok(c.row.top >= p.map.bottom - 0.5, `${label}: under the map`);
  assert.ok(Math.abs(c.row.width - p.map.width) <= 3, `${label}: as wide as the map and its frame: ${c.row.width} against ${p.map.width}`);
  for (const t of c.texts) {
    assert.ok(t.text.length > 0 && t.left >= c.row.left - 0.5 && t.right <= c.x.left + 0.5 && t.bottom <= c.row.bottom + 0.5, `${label}: "${t.text}" is inside its lines, left of the x: ${JSON.stringify(t)} in ${JSON.stringify(c.row)}`);
  }
  assert.ok(c.x.width >= 28 && c.x.height >= 28 && c.x.right <= c.row.right + 0.5, `${label}: the x is a button a finger can press, inside the lines`);
  assert.ok(c.x.reached && c.x.reachedLow, `${label}: a touch reaches the x, also at its lower edge (the corner grip is under it)`);
  assert.ok(c.gripReached, `${label}: the corner grip is still reached at the panel's corner`);
  assertOnScreen(p, label);
}

test('an aircraft chased: a drag from its mark moves the panel and picks nothing, a tap picks it; its lines fit the panel at every size', async () => {
  await resetMap(800);
  await game.evaluate(addTestAircraft);
  const before = await panelState();
  let c = await chaseState();
  assert.ok(c.mark && !c.mark.rim && c.row === null, `the aircraft's mark is on the map, no lines yet: ${JSON.stringify(c.mark)}`);

  // one finger that goes down on the mark and moves: the panel moves, nothing is picked
  await drag([c.mark.x, c.mark.y], [c.mark.x - 30, c.mark.y + 20]);
  const dragged = await panelState();
  assert.ok(Math.abs(dragged.nav.left - (before.nav.left - 30)) < 1 && Math.abs(dragged.nav.top - (before.nav.top + 20)) < 1, 'the drag moved the panel');
  assert.equal((await chaseState()).chased, null, 'and picked nothing');
  c = await chaseState();
  await drag([c.mark.x, c.mark.y], [c.mark.x + 30, c.mark.y - 20]);
  await game.evaluate(() => { MAP.pos = null; localStorage.setItem('ff.mappos', 'null'); placeNav(); });
  await resetMap(800);

  // a tap on the mark picks it: the lines show under the map, the panel is that much taller (an upright phone)
  c = await chaseState();
  await tap([c.mark.x + 6, c.mark.y + 6]);
  c = await chaseState();
  let p = await panelState();
  assert.equal(c.chased, 'panel-test', 'the tap picked the aircraft');
  assert.match(c.texts[0].text, /^Ragnhild · Sea Eagle LN-TST$/);
  assertChaseFits(c, p, 'default size');
  assert.deepEqual([p.map.width, p.map.height, p.nav.top, p.nav.right], [before.map.width, before.map.height, before.nav.top, before.nav.right], 'the map and the panel\'s corner are as they were');
  assert.ok(Math.abs(p.nav.height - (before.nav.height + c.row.height + c.rowGap)) <= 1, 'the panel is taller by the lines');
  assertUntouched(await mapState(), 'the pick');
  await game.screenshot(path.join(ARTIFACTS, 'nav-map-chase-upright.png'), { frames: 2 });

  // the smallest panel there is: the lines wrap and stay inside
  let grip = await rectOf('.nav-rs.bl');
  await drag([grip.cx, grip.cy], [grip.cx + 900, grip.cy - 2000], 12);
  c = await chaseState();
  p = await panelState();
  assert.ok(p.map.height >= 96 && p.map.height <= 97, `the smallest map: ${p.map.height}`);
  assertChaseFits(c, p, 'smallest size');
  await assertButtonsReachable('smallest size, chasing');
  await game.screenshot(path.join(ARTIFACTS, 'nav-map-chase-smallest.png'), { frames: 2 });

  // dragged as far as the screen goes: the lines are on the screen, the map takes the rest
  grip = await rectOf('.nav-rs.bl');
  await drag([grip.cx, grip.cy], [grip.cx - 900, grip.cy + 2000], 12);
  c = await chaseState();
  p = await panelState();
  assert.deepEqual([p.nav.left, p.nav.bottom], [MARGIN, UPRIGHT.height - MARGIN], 'as far as the screen goes');
  assertChaseFits(c, p, 'dragged out');
  assertSharp(p, 'dragged out, chasing');

  // the large map, and the chase dropped there with the x: the map takes the lines' place
  const big = await rectOf('#nav-big');
  await tap([big.cx, big.cy]);
  c = await chaseState();
  p = await panelState();
  assert.equal(p.big, true);
  assert.deepEqual([p.nav.left, p.nav.top, p.nav.right, p.nav.bottom], [MARGIN, MARGIN, UPRIGHT.width - MARGIN, UPRIGHT.height - MARGIN], 'the large map with its lines fills the screen, no more');
  assertChaseFits(c, p, 'large map');
  await tap([c.x.left + c.x.width / 2, c.x.top + c.x.height / 2]);
  c = await chaseState();
  const bigAlone = await panelState();
  assert.equal(c.chased, null, 'the x dropped the chase');
  assert.deepEqual([bigAlone.nav.top, bigAlone.nav.bottom], [MARGIN, UPRIGHT.height - MARGIN]);
  assert.ok(bigAlone.map.height > p.map.height + 20, 'the map has the lines\' place');
  assertSharp(bigAlone, 'large map, chase dropped');
  const bigButton = await rectOf('#nav-big');
  await tap([bigButton.cx, bigButton.cy]);
  const bar = await rectOf('#nav-h');
  await tap([bar.left + 8, bar.cy]);
  await tap([bar.left + 8, bar.cy]);
});

test('a phone held sideways: the lines take their height from the map, at the default size and at the pilot\'s own', async () => {
  await turnTo(SIDEWAYS);
  await resetMapOnPage(800);
  const plain = await panelState();
  assert.deepEqual([plain.sizes, plain.pos], [null, null], 'the default size');
  let c = await chaseState();
  await tap([c.mark.x, c.mark.y]);
  c = await chaseState();
  let p = await panelState();
  assert.equal(c.chased, 'panel-test');
  assertChaseFits(c, p, 'sideways, default size');
  // (the map gives the lines their height, but is never under 96 px: a captain's long name makes four lines)
  const wanted = Math.max(96, plain.map.height - c.row.height - c.rowGap);
  assert.ok(Math.abs(p.map.height - wanted) <= 1 && p.map.height < plain.map.height - 40, `the default map is smaller while the lines show: ${plain.map.height} -> ${p.map.height}, wanted ${wanted}`);
  assert.ok(p.nav.bottom <= plain.nav.bottom + (wanted - (plain.map.height - c.row.height - c.rowGap)) + 1, `and the panel ends where it did, over the flaps (lower only by what 96 px take): ${plain.nav.bottom} -> ${p.nav.bottom}`);
  await tap([c.x.left + c.x.width / 2, c.x.top + c.x.height / 2]);

  // the pilot's own size, set with no chase
  let grip = await rectOf('.nav-rs.bl');
  await drag([grip.cx, grip.cy], [grip.cx - 110, grip.cy + 40]);
  const own = await panelState();
  assert.deepEqual(own.stored.l, { w: Math.round(own.map.width), h: Math.round(own.map.height) });
  c = await chaseState();
  assert.ok(c.mark && !c.mark.rim, 'the mark is on the wider map');
  await tap([c.mark.x, c.mark.y]);
  c = await chaseState();
  p = await panelState();
  assert.equal(c.chased, 'panel-test');
  assertChaseFits(c, p, 'sideways, own size');
  assert.ok(Math.abs(p.nav.bottom - own.nav.bottom) <= 1 && Math.abs(p.nav.left - own.nav.left) <= 1, `the panel is no taller with the lines: ${JSON.stringify(own.nav)} -> ${JSON.stringify(p.nav)}`);
  assert.ok(Math.abs(p.map.height - (own.map.height - c.row.height - c.rowGap)) <= 1, `the map gave the lines their height: ${own.map.height} -> ${p.map.height}, lines ${c.row.height}`);
  assert.deepEqual(p.stored, own.stored, 'the size remembered is not changed by a chase');
  assertSharp(p, 'sideways, own size, chasing');
  await game.screenshot(path.join(ARTIFACTS, 'nav-map-chase-sideways.png'), { frames: 2 });

  // resized while the lines show: the corner follows the finger; without the lines the map has their height again
  grip = await rectOf('.nav-rs.bl');
  await drag([grip.cx, grip.cy], [grip.cx - 30, grip.cy + 20]);
  const resized = await panelState();
  c = await chaseState();
  assert.ok(Math.abs(resized.nav.bottom - (p.nav.bottom + 20)) <= 1 && Math.abs(resized.nav.left - (p.nav.left - 30)) <= 1, 'the corner followed the finger');
  assertChaseFits(c, resized, 'sideways, resized while chasing');
  await tap([c.x.left + c.x.width / 2, c.x.top + c.x.height / 2]);
  const after = await panelState();
  assert.equal((await chaseState()).chased, null);
  assert.ok(Math.abs(after.nav.bottom - resized.nav.bottom) <= 1, 'the panel ends where it did');
  assert.ok(Math.abs(after.map.height - (resized.map.height + c.row.height + c.rowGap)) <= 1, 'the map has the lines\' height back');
  assert.deepEqual(after.stored.l, { w: Math.round(after.map.width), h: Math.round(after.map.height) }, 'and that is the size remembered');

  // back as it was for the tests that follow
  await game.evaluate(() => window.__removeTestAircraft());
  const bar = await rectOf('#nav-h');
  await tap([bar.left + 8, bar.cy]);
  await tap([bar.left + 8, bar.cy]);
  await turnTo(UPRIGHT);
  await resetMapOnPage(800);
  const p2 = await panelState();
  assert.deepEqual([p2.sizes, p2.pos, p2.big], [null, null, false]);
});

test('the widest zoom on the tall large map and on the wide one: terrain everywhere, from the base tiles at once, and it stays', async t => {
  for (const [label, size] of [['upright', UPRIGHT], ['sideways', SIDEWAYS]]) {
    await turnTo(size);
    await resetMap(800);
    const r = await game.evaluate(async () => {
      /* global toggleBigMap, drawMapTileLevel, MAP_BASE_LEVEL, worker */
      MAP.tiles.clear(); // nothing kept: the map as it is first looked at
      MAP.tileCount.fill(0);
      if (!MAP.big) toggleBigMap();
      setMapRadius(6400);
      const missing = level => { MAP.g.save(); const n = drawMapTileLevel(MAP.g, level, false); MAP.g.restore(); return n; };
      // is every part of the canvas terrain? (a tile is opaque; the map's own ground is half clear glass)
      const covered = () => {
        const W = MAP.cv.width, H = MAP.cv.height, d = MAP.g.getImageData(0, 0, W, H).data;
        let blank = 0, n = 0;
        for (let y = 2; y < H; y += 9) for (let x = 2; x < W; x += 9) { n++; if (d[4 * (y * W + x) + 3] < 250) blank++; }
        return blank / n;
      };
      let asked = 0;
      const post = worker.postMessage.bind(worker);
      worker.postMessage = (message, transfer) => { if (message && message.map) asked++; return post(message, transfer); };
      const out = { shown: 0, baseMs: -1, baseBlank: 1, allMs: -1, blank: 1, askedAfter: 0, kept: null, size: [MAP.cv.clientWidth, MAP.cv.clientHeight] };
      const t0 = performance.now();
      for (let i = 0; i < 2000 && out.allMs < 0; i++) {
        drawMap();
        if (!out.shown) out.shown = missing(0);
        if (out.baseMs < 0 && missing(MAP_BASE_LEVEL) === 0) { out.baseMs = performance.now() - t0; drawMap(); out.baseBlank = covered(); out.atBase = MAP.tileCount[0]; }
        if (missing(0) === 0) out.allMs = performance.now() - t0;
        await new Promise(resolve => setTimeout(resolve, 30));
      }
      drawMap();
      out.blank = covered();
      // it stays: many more redraws ask the worker for nothing (no tile the map shows was dropped)
      const before = asked;
      for (let i = 0; i < 40; i++) { drawMap(); await new Promise(resolve => setTimeout(resolve, 10)); }
      out.askedAfter = asked - before;
      out.kept = MAP.tileCount.slice();
      out.radiusM = MAP.cam.radiusM;
      delete worker.postMessage;
      return out;
    });
    t.diagnostic(`${label}: ${r.size.join('x')} px, ${r.shown} tiles of the coarsest level; the base covered it after ${Math.round(r.baseMs)} ms (${r.atBase} of them in by then), all in after ${Math.round(r.allMs)} ms; kept ${r.kept}`);
    assert.equal(r.radiusM, 6400, `${label}: the widest zoom`);
    assert.ok(r.shown > 200, `${label}: a map this large shows many tiles: ${r.shown}`);
    assert.ok(r.baseMs >= 0 && r.baseMs < 5000, `${label}: the base tiles are in soon: ${r.baseMs} ms`);
    assert.equal(r.baseBlank, 0, `${label}: with the base in, no part of the map is blank`);
    assert.ok(r.atBase < r.shown / 2, `${label}: (the base covered the map before the map's own tiles: ${r.atBase} of ${r.shown})`);
    assert.ok(r.allMs >= 0, `${label}: every tile came in`);
    assert.equal(r.blank, 0, `${label}: terrain everywhere`);
    assert.equal(r.askedAfter, 0, `${label}: no tile is dropped and made again`);
    await game.screenshot(path.join(ARTIFACTS, `nav-map-widest-${label}.png`));
    await game.evaluate(() => { if (MAP.big) toggleBigMap(); });
  }
  await turnTo(UPRIGHT);
  await resetMap(800);
});

test('the largest map costs in proportion: a bounded canvas, no more tiles than are kept', async t => {
  await game.evaluate(() => {
    MAP.sizes = null;
    MAP.pos = null;
    placeNav();
  });
  const measure = large => game.evaluate(async big => {
    /* global toggleBigMap, MAP_CANVAS_MAX_PX, MAP_TILE_CACHE */
    if (MAP.big !== big) toggleBigMap();
    const out = [];
    for (const radiusM of [6400, 1600, 400, 75]) {
      MAP.cam.follow = false;
      recentreMapCamera(MAP.cam, 0, false);
      setMapRadius(radiusM);
      for (let i = 0; i < 60; i++) { // the tiles come from the worker a few at a time
        drawMap();
        await new Promise(resolve => setTimeout(resolve, 100));
        if (i > 4 && MAP.pending.size === 0) break;
      }
      let tiles = 0;
      const g = MAP.g, original = g.drawImage;
      g.drawImage = function (...a) { tiles++; return original.apply(this, a); };
      drawMap();
      delete g.drawImage;
      const n = 20, t0 = performance.now();
      for (let i = 0; i < n; i++) {
        drawMap();
        g.getImageData(0, 0, 1, 1); // the drawing is done before the clock is read
      }
      /* global mapCoarseCache */
      out.push({ radiusM, ms: (performance.now() - t0) / n, tiles, pixels: MAP.cv.width * MAP.cv.height, kept: MAP.tileCount.slice(), level: MAP.level, coarseCache: mapCoarseCache() });
    }
    return { out, maxPixels: MAP_CANVAS_MAX_PX, cache: MAP_TILE_CACHE };
  }, large);
  const normal = await measure(false), largest = await measure(true);
  for (const [label, m] of [['default', normal], ['largest', largest]]) {
    for (const r of m.out) {
      t.diagnostic(`${label} map, radius ${r.radiusM} m: ${r.ms.toFixed(1)} ms a redraw, ${r.tiles} tiles drawn, ${r.pixels} canvas pixels, level ${r.level}`);
      assert.ok(r.pixels <= m.maxPixels, `${label}: the canvas is bounded: ${r.pixels}`);
      // (the coarsest level's cache is what the map shows and a reserve, 280 or more; the last count is the base's)
      assert.ok(r.coarseCache >= m.cache.coarse && r.coarseCache <= 480, `${label}, ${r.radiusM} m: the coarsest level's cache: ${r.coarseCache}`);
      assert.ok(r.tiles <= r.coarseCache + m.cache.fine * 0.8 + m.cache.base, `${label}, ${r.radiusM} m: tiles drawn: ${r.tiles}`);
      assert.ok(r.kept[0] <= r.coarseCache && r.kept.slice(1, 5).reduce((a, b) => a + b, 0) <= m.cache.fine && r.kept[5] <= m.cache.base, `${label}: tiles kept: ${r.kept}`);
    }
  }
  await game.evaluate(() => { if (MAP.big) toggleBigMap(); });
});

test('no unexpected errors were logged on the phone', () => game.assertNoErrors());

/* ---------- a desktop: the mouse ---------- */

test('a desktop: the sides and corners resize with the mouse (resize cursors); a drag on the map moves the panel, a Shift-drag pans', async () => {
  const desk = await launchGame({ size: 'hd', storage: { 'ff.mapr': '800', 'ff.map': 'true' } });
  try {
    await desk.startTask('free', { seed: 1 });
    const page = desk.page;
    const box = sel => desk.evaluate(s => {
      const r = document.querySelector(s).getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
    }, sel);
    const cursors = await desk.evaluate(() => Object.fromEntries(['l', 'r', 'b', 'bl', 'br'].map(k => [k, getComputedStyle(document.querySelector('.nav-rs.' + k)).cursor])));
    assert.deepEqual(cursors, { l: 'ew-resize', r: 'ew-resize', b: 'ns-resize', bl: 'nesw-resize', br: 'nwse-resize' });
    const mouseDrag = async (from, to) => {
      await page.mouse.move(from[0], from[1]);
      await page.mouse.down();
      await page.mouse.move(to[0], to[1], { steps: 5 });
      await page.mouse.up();
    };
    const start = await box('#nav');
    const left = await box('.nav-rs.l');
    await mouseDrag([left.cx, left.cy], [left.cx - 300, left.cy + 77]);
    const wide = await box('#nav');
    assert.ok(Math.abs(wide.left - (start.left - 300)) <= 1 && wide.right === start.right && Math.abs(wide.height - start.height) < 1, `the left side: wider only: ${JSON.stringify(start)} -> ${JSON.stringify(wide)}`);
    const bottom = await box('.nav-rs.b');
    await mouseDrag([bottom.cx, bottom.cy], [bottom.cx + 55, bottom.cy + 180]);
    const high = await box('#nav');
    assert.ok(Math.abs(high.bottom - (wide.bottom + 180)) <= 1 && high.left === wide.left && high.right === wide.right, `the lower side: higher only: ${JSON.stringify(high)}`);
    const corner = await box('.nav-rs.bl');
    await mouseDrag([corner.cx, corner.cy], [corner.cx + 100, corner.cy - 80]);
    const smaller = await box('#nav');
    assert.ok(Math.abs(smaller.left - (high.left + 100)) <= 1 && Math.abs(smaller.bottom - (high.bottom - 80)) <= 1, `the corner: both: ${JSON.stringify(smaller)}`);
    const state = await desk.evaluate(() => {
      drawMap();
      const cv = MAP.cv;
      return { canvas: [cv.width, cv.height], css: [cv.clientWidth, cv.clientHeight], stored: JSON.parse(localStorage.getItem('ff.mapsize')), follow: MAP.cam.follow };
    });
    assert.deepEqual(state.canvas, state.css, 'one canvas pixel per CSS pixel on this screen: sharp');
    assert.deepEqual(state.stored, { p: null, l: { w: state.css[0], h: state.css[1] } });
    assert.equal(state.follow, true);
    // the right side moves the right edge: the panel leaves its corner and stays where it is put
    const right = await box('.nav-rs.r');
    await mouseDrag([right.cx, right.cy], [right.cx - 60, right.cy]);
    const pulled = await box('#nav');
    assert.ok(Math.abs(pulled.right - (smaller.right - 60)) <= 1 && Math.abs(pulled.left - smaller.left) <= 1, `the right side: ${JSON.stringify(pulled)}`);
    // a plain drag on the map moves the panel and does not pan; a drag with Shift held pans and leaves the panel
    let c = await box('#nav-c');
    await mouseDrag([c.cx, c.cy], [c.cx - 40, c.cy + 25]);
    const moved = await box('#nav');
    assert.ok(Math.abs(moved.left - (pulled.left - 40)) <= 1 && Math.abs(moved.top - (pulled.top + 25)) <= 1, `a drag on the map moved the panel: ${JSON.stringify(moved)}`);
    assert.ok(Math.abs(moved.width - pulled.width) <= 1 && Math.abs(moved.height - pulled.height) <= 1, 'at the size it had');
    assert.equal(await desk.evaluate(() => MAP.cam.follow), true, 'and did not pan the map');
    c = await box('#nav-c');
    await desk.page.keyboard.down('Shift');
    await mouseDrag([c.cx, c.cy], [c.cx + 40, c.cy + 25]);
    await desk.page.keyboard.up('Shift');
    const panned = await desk.evaluate(() => {
      drawMap();
      return { follow: MAP.cam.follow, plane: [mapView.planeX - mapView.width / 2, mapView.planeY - mapView.height / 2] };
    });
    assert.equal(panned.follow, false);
    assert.ok(Math.abs(panned.plane[0] - 40) < 2 && Math.abs(panned.plane[1] - 25) < 2, `the map moved with the cursor: ${panned.plane}`);
    assert.deepEqual(await box('#nav'), moved, 'the panel did not move');
    await desk.screenshot(path.join(ARTIFACTS, 'nav-map-resized-desktop.png'), { frames: 2 });
    desk.assertNoErrors();
  } finally {
    await desk.close();
  }
});
