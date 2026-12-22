// The nav map on a phone held sideways: real touches (CDP Input.dispatchTouchEvent, multi-touch) and the mouse. One
// finger anywhere on the panel (the map or the title bar) moves the panel; two fingers pan and zoom the map together
// (also one finger per event, as a phone sends them, from the first gesture on a map that follows the aircraft), the
// buttons still tap, re-centre (by its button only), a cancelled touch leaves nothing behind, nothing reaches the
// flight controls or zooms the page; the navigation target with its line, bearing and distance, and the edge arrow.
// The panel's size, the grips and an upright phone: tests/e2e/nav-map-panel.test.js.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from '../harness/game.mjs';

const ARTIFACTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'artifacts');
const WIDE = { width: 1280, height: 720 };

let game;
let cdp;
before(async () => {
  game = await launchGame({ size: 'phone', touch: true, storage: { 'ff.mapr': '1600', 'ff.map': 'true' } });
  cdp = await game.context.newCDPSession(game.page);
  await game.page.addScriptTag({ content: [resetMap, drawnTarget].map(fn => fn.toString()).join('\n') });
  await game.startTask('free', { seed: 1 });
  await game.evaluate(() => {
    // count every press that reaches a flight control
    window.__leaks = [];
    for (const id of ['stickzone', 'thr', 'b-flaps']) {
      document.getElementById(id).addEventListener('pointerdown', () => window.__leaks.push(id));
    }
  });
});
after(() => game && game.close());

/* ---------- touch and page helpers ---------- */

const touchPoints = points => points.map(([x, y], id) => ({ x, y, id, radiusX: 4, radiusY: 4, force: 1 }));
const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: touchPoints(points) });

/** Fingers from `from` to `to` (arrays of [x, y], one per finger) in `steps` moves, then lifted. */
async function gesture(from, to, steps = 8) {
  await touch('touchStart', from.slice(0, 1));
  if (from.length > 1) await touch('touchStart', from);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    await touch('touchMove', from.map(([x, y], k) => [x + (to[k][0] - x) * t, y + (to[k][1] - y) * t]));
  }
  await touch('touchEnd', []);
}
const tap = ([x, y]) => gesture([[x, y]], [[x, y]], 1);

const rectOf = selector => game.evaluate(sel => {
  const r = document.querySelector(sel).getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2, right: r.right, bottom: r.bottom };
}, selector);

const mapState = () => game.evaluate(() => {
  /* global MAP, mapView, drawMap, stick */
  drawMap();
  return {
    radiusM: MAP.cam.radiusM, follow: MAP.cam.follow, cx: MAP.cam.cx, cz: MAP.cam.cz,
    plane: [mapView.planeX / mapView.unit, mapView.planeY / mapView.unit],
    recentreShown: !document.getElementById('nav-rc').hidden,
    leaks: window.__leaks.slice(), stickId: stick.id, pageScale: window.visualViewport ? window.visualViewport.scale : 1,
  };
});

/** Page side: the map follows the aircraft at the given radius again. */
function resetMap(radiusM) {
  /* global setMapRadius, recentreMapCamera */
  MAP.cam.follow = false; // so that a glide back still under way is ended too
  recentreMapCamera(MAP.cam, 0, false);
  setMapRadius(radiusM);
  drawMap();
}

function assertNoLeaks(state, label) {
  assert.deepEqual(state.leaks, [], `${label}: nothing reached the flight controls`);
  assert.equal(state.stickId, null, `${label}: the stick was not moved`);
  assert.equal(state.pageScale, 1, `${label}: the page did not zoom`);
}

/* ---------- the panel ---------- */

test('one finger dragged anywhere on the map, or on the title bar, moves the panel; it is remembered and stays on screen after a resize', async () => {
  const before = await rectOf('#nav');
  const start = await rectOf('#nav-c');
  await gesture([[start.cx, start.cy]], [[start.cx - 200, start.cy + 30]]);
  const byMap = await rectOf('#nav');
  assert.ok(Math.abs(byMap.left - (before.left - 200)) < 2 && Math.abs(byMap.top - (before.top + 30)) < 2, `a finger on the map moved the panel: ${before.left},${before.top} -> ${byMap.left},${byMap.top}`);
  const bar = await rectOf('#nav-h');
  await gesture([[bar.left + 8, bar.cy]], [[bar.left + 8 - 60, bar.cy + 10]]);
  const moved = await rectOf('#nav');
  assert.ok(Math.abs(moved.left - (before.left - 260)) < 2, `moved left: ${before.left} -> ${moved.left}`);
  assert.ok(Math.abs(moved.top - (before.top + 40)) < 2, `moved down: ${before.top} -> ${moved.top}`);
  const saved = await game.evaluate(() => JSON.parse(localStorage.getItem('ff.mappos')));
  assert.ok(saved && saved.fx >= 0 && saved.fx <= 1, 'the place is remembered');
  const state = await mapState();
  assertNoLeaks(state, 'panel drag');
  assert.equal(state.follow, true, 'a one-finger drag does not pan the map');

  // a drag that starts on a button of the title bar moves the panel too, and does not press the button
  const radius = state.radiusM;
  const plus = await rectOf('#nav-in');
  await gesture([[plus.cx, plus.cy]], [[plus.cx + 60, plus.cy]]);
  assert.ok(Math.abs((await rectOf('#nav')).left - (moved.left + 60)) < 2);
  assert.equal((await mapState()).radiusM, radius, 'the + button was not pressed');

  // rotate the phone (portrait), then back: the panel is always fully on screen
  for (const size of [{ width: 390, height: 844 }, 'phone']) {
    await game.setSize(size);
    await game.evaluate(() => window.dispatchEvent(new Event('resize')));
    const r = await rectOf('#nav');
    const view = await game.evaluate(() => [innerWidth, innerHeight]);
    assert.ok(r.left >= 0 && r.top >= 0 && r.right <= view[0] && r.bottom <= view[1], `on screen at ${view}: ${JSON.stringify(r)}`);
  }
});

test('the buttons still tap: zoom in and out, enlarge, and a double tap on the title bar puts the panel back', async () => {
  await game.evaluate(resetMap, 1600);
  const plus = await rectOf('#nav-in');
  await tap([plus.cx, plus.cy]);
  assert.equal((await mapState()).radiusM, 800, '+ halves the radius');
  const minus = await rectOf('#nav-out');
  await tap([minus.cx, minus.cy]);
  assert.equal((await mapState()).radiusM, 1600, '- doubles it');
  const normal = await rectOf('#nav');
  let big = await rectOf('#nav-big');
  await tap([big.cx, big.cy]);
  assert.equal(await game.evaluate(() => document.getElementById('nav').classList.contains('lg')), true);
  const large = await rectOf('#nav');
  assert.ok(large.width > normal.width * 2 && large.height > normal.height * 1.5,
    `the large map is really larger on a phone held sideways: ${normal.width}x${normal.height} -> ${large.width}x${large.height}`);
  big = await rectOf('#nav-big'); // the large map fills the screen: its buttons are at the top now
  await tap([big.cx, big.cy]);
  assert.equal(await game.evaluate(() => document.getElementById('nav').classList.contains('lg')), false);
  assert.deepEqual(await rectOf('#nav'), normal, 'and back to the size and place it had');
  let bar = await rectOf('#nav-h');
  await gesture([[bar.left + 8, bar.cy]], [[bar.left - 100, bar.cy + 30]]);
  assert.notEqual(await game.evaluate(() => localStorage.getItem('ff.mappos')), 'null', 'moved away');
  bar = await rectOf('#nav-h');
  await tap([bar.left + 8, bar.cy]);
  await tap([bar.left + 8, bar.cy]);
  assert.equal(await game.evaluate(() => localStorage.getItem('ff.mappos')), 'null', 'back in its corner');
  assertNoLeaks(await mapState(), 'taps');
});

/* ---------- two fingers ---------- */

test('a pinch zooms in to the closest level (150 m across) without moving the panel or the page', async () => {
  await game.evaluate(resetMap, 1600);
  const panel = await rectOf('#nav');
  const c = await rectOf('#nav-c');
  for (let i = 0; i < 4; i++) {
    await gesture([[c.cx - 12, c.cy], [c.cx + 12, c.cy]], [[c.cx - 60, c.cy], [c.cx + 60, c.cy]]);
  }
  const state = await mapState();
  assert.equal(state.radiusM, 75, 'the closest zoom');
  assert.equal(state.follow, true, 'a pinch about the centre keeps following');
  assert.deepEqual(await rectOf('#nav'), panel, 'the panel did not move');
  assertNoLeaks(state, 'pinch');
  assert.equal(await game.evaluate(() => JSON.parse(localStorage.getItem('ff.mapr'))), 75, 'the zoom is remembered');
  // and out again, to the widest
  for (let i = 0; i < 6; i++) {
    await gesture([[c.cx - 60, c.cy], [c.cx + 60, c.cy]], [[c.cx - 10, c.cy], [c.cx + 10, c.cy]]);
  }
  assert.equal((await mapState()).radiusM, 6400);
});

test('a pinch off centre keeps the point between the fingers under them', async () => {
  await game.evaluate(resetMap, 1600);
  const c = await rectOf('#nav-c');
  const mid = [c.left + c.width * 0.3, c.top + c.height * 0.35];
  const anchor = await game.evaluate(([x, y]) => {
    const r = MAP.cv.getBoundingClientRect(), u = mapView.unit;
    const ax = (x - r.left) * u - mapView.width / 2, ay = (y - r.top) * u - mapView.height / 2;
    const k = mapView.scale, cs = mapView.cosH, sn = mapView.sinH;
    return [mapView.centerX + (ax * cs - ay * sn) / k, mapView.centerZ + (ax * sn + ay * cs) / k];
  }, mid);
  await gesture([[mid[0] - 15, mid[1]], [mid[0] + 15, mid[1]]], [[mid[0] - 45, mid[1]], [mid[0] + 45, mid[1]]]);
  const after = await game.evaluate(([wx, wz]) => {
    drawMap();
    const q = mapView.project(wx, wz, [0, 0]), r = MAP.cv.getBoundingClientRect();
    return { x: r.left + q[0] / mapView.unit, y: r.top + q[1] / mapView.unit, radiusM: MAP.cam.radiusM, follow: MAP.cam.follow };
  }, anchor);
  assert.ok(after.radiusM < 1600 * 0.4, `zoomed in: ${after.radiusM}`);
  assert.equal(after.follow, false, 'zooming about another point lets go of the aircraft');
  assert.ok(Math.hypot(after.x - mid[0], after.y - mid[1]) < 2, `the point stayed under the fingers: ${after.x},${after.y} vs ${mid}`);
});

test('a two-finger drag pans the map; it stays where it was put until the re-centre button glides it back', async () => {
  await game.evaluate(resetMap, 800);
  const before = await mapState();
  assert.equal(before.recentreShown, false);
  const c = await rectOf('#nav-c');
  const panel = await rectOf('#nav');
  await gesture([[c.cx - 25, c.cy - 10], [c.cx + 25, c.cy - 10]], [[c.cx + 15, c.cy + 20], [c.cx + 65, c.cy + 20]]);
  const panned = await mapState();
  assert.equal(panned.follow, false);
  assert.ok(Math.abs(panned.radiusM - 800) < 1e-6, `a two-finger drag does not zoom: ${panned.radiusM}`);
  assert.ok(Math.abs(panned.plane[0] - before.plane[0] - 40) < 2 && Math.abs(panned.plane[1] - before.plane[1] - 30) < 2,
    `the map moved with the fingers: ${before.plane} -> ${panned.plane}`);
  assert.equal(panned.recentreShown, true, 'the re-centre button shows');
  assert.deepEqual(await rectOf('#nav'), panel, 'the panel did not move');
  assertNoLeaks(panned, 'two-finger pan');
  await game.screenshot(path.join(ARTIFACTS, 'nav-map-panned-phone.png'), { frames: 2 });

  const rc = await rectOf('#nav-rc');
  await tap([rc.cx, rc.cy]);
  const back = await game.evaluate(async () => {
    await new Promise(resolve => setTimeout(resolve, 500)); // the glide back takes 0.35 s
    drawMap();
    return { follow: MAP.cam.follow, plane: [mapView.planeX, mapView.planeY], middle: [mapView.width / 2, mapView.height / 2], shown: !document.getElementById('nav-rc').hidden };
  });
  assert.equal(back.follow, true);
  assert.deepEqual(back.plane, back.middle, 'the aircraft is in the middle again');
  assert.equal(back.shown, false);

  // panned again and left alone: it stays where it was put (no timer), while the aircraft flies on
  await gesture([[c.cx - 25, c.cy], [c.cx + 25, c.cy]], [[c.cx - 25, c.cy + 40], [c.cx + 25, c.cy + 40]]);
  const put = await mapState();
  const later = await game.evaluate(async () => {
    const realNow = performance.now;
    performance.now = () => realNow.call(performance) + 3600e3; // an hour on
    try {
      await window.SeaplaneSim.debug.advance(5);
      drawMap();
      return { follow: MAP.cam.follow, cx: MAP.cam.cx, cz: MAP.cam.cz, shown: !document.getElementById('nav-rc').hidden };
    } finally {
      performance.now = realNow;
    }
  });
  assert.deepEqual(later, { follow: false, cx: put.cx, cz: put.cz, shown: true }, 'still where the pilot put it, the button still offered');
  await game.evaluate(resetMap, 800);
  assertNoLeaks(await mapState(), 'after re-centre');
});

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

test('two fingers sliding in parallel, one finger per event, pan a following map from the very first gesture', async () => {
  await game.evaluate(resetMap, 800);
  const before = await mapState();
  assert.equal(before.follow, true, 'the map follows the aircraft');
  const c = await rectOf('#nav-c');
  const panel = await rectOf('#nav');
  // the fingers land one after the other, side by side, the first one moving a little on its own before the second
  const a = [c.cx - 30, c.cy - 20], b = [c.cx + 30, c.cy - 20];
  await touch('touchStart', [a]);
  a[1] += 3;
  await touch('touchMove', [a]);
  await touch('touchStart', [a, b]);
  await slideOneAtATime([a, b], 0, 4, 5);
  const halfway = await mapState();
  assert.equal(halfway.follow, false, 'panning during the slide');
  assert.ok(Math.abs(halfway.plane[1] - before.plane[1] - 20) < 2, `half way: ${before.plane} -> ${halfway.plane}`);
  await slideOneAtATime([a, b], 0, 4, 5);
  await touch('touchEnd', []);
  const panned = await mapState();
  assert.ok(Math.abs(panned.plane[0] - before.plane[0]) < 2 && Math.abs(panned.plane[1] - before.plane[1] - 40) < 2,
    `the map moved with the fingers: ${before.plane} -> ${panned.plane}`);
  assert.ok(Math.abs(panned.radiusM - 800) < 1e-6, `no zoom: ${panned.radiusM}`);
  assert.deepEqual(await rectOf('#nav'), panel, 'the panel did not move');
  assertNoLeaks(panned, 'parallel slide');

  // one finger above the other, sliding along the line between them: their distance swings at every event
  await game.evaluate(resetMap, 800);
  const start = await mapState();
  const top = [c.cx, c.cy - 30], bottom = [c.cx, c.cy + 20];
  await touch('touchStart', [top]);
  await touch('touchStart', [top, bottom]);
  await slideOneAtATime([top, bottom], 0, 6, 6); // (the order of the touch points is their id: kept)
  await touch('touchEnd', []);
  const along = await mapState();
  assert.ok(Math.abs(along.plane[1] - start.plane[1] - 36) < 2 && Math.abs(along.plane[0] - start.plane[0]) < 2,
    `the map moved with the fingers: ${start.plane} -> ${along.plane}`);
  assert.ok(Math.abs(along.radiusM - 800) < 0.5, `the wobble of the distance zoomed nothing in the end: ${along.radiusM}`);
  assertNoLeaks(along, 'slide along');
});

test('a touch iOS cancels mid-gesture leaves the map where it was put and nothing stuck', async () => {
  await game.evaluate(resetMap, 800);
  const before = await mapState();
  const c = await rectOf('#nav-c');
  const a = [c.cx - 25, c.cy], b = [c.cx + 25, c.cy];
  await touch('touchStart', [a]);
  await touch('touchStart', [a, b]);
  await slideOneAtATime([a, b], 5, 0, 4);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  const cancelled = await mapState();
  assert.ok(Math.abs(cancelled.plane[0] - before.plane[0] - 20) < 2, `kept the pan: ${before.plane} -> ${cancelled.plane}`);
  assert.equal(await game.evaluate(() => MAP_GESTURE.mode), 'idle', 'nothing tracked any more');
  // the next one-finger drag moves the panel as usual
  const panel = await rectOf('#nav');
  await gesture([[c.cx, c.cy]], [[c.cx - 40, c.cy + 10]]);
  const moved = await rectOf('#nav');
  assert.ok(Math.abs(moved.left - (panel.left - 40)) < 2, `the panel moved: ${panel.left} -> ${moved.left}`);
  assertNoLeaks(await mapState(), 'cancel');
  await game.evaluate(() => {
    MAP.pos = null;
    localStorage.setItem('ff.mappos', 'null');
    placeNav();
  });
});

test('the mouse: the wheel zooms about the cursor, a right-drag pans, a plain drag moves the panel', async () => {
  await game.evaluate(resetMap, 1600);
  const c = await rectOf('#nav-c');
  await game.page.mouse.move(c.cx, c.cy);
  await game.page.mouse.wheel(0, -300);
  const zoomed = await mapState();
  assert.ok(zoomed.radiusM < 1600 && zoomed.radiusM > 400, `wheel up zooms in: ${zoomed.radiusM}`);
  assert.equal(zoomed.follow, true, 'about the centre: still following');
  await game.page.mouse.down({ button: 'right' });
  await game.page.mouse.move(c.cx + 30, c.cy + 10, { steps: 4 });
  await game.page.mouse.up({ button: 'right' });
  assert.equal((await mapState()).follow, false, 'right-drag pans');
  const panel = await rectOf('#nav');
  await game.page.mouse.move(c.cx, c.cy);
  await game.page.mouse.down();
  await game.page.mouse.move(c.cx - 50, c.cy + 20, { steps: 4 });
  await game.page.mouse.up();
  const moved = await rectOf('#nav');
  assert.ok(Math.abs(moved.left - (panel.left - 50)) < 2 && Math.abs(moved.top - (panel.top + 20)) < 2, 'a plain drag on the map moves the panel');
  const bar = await rectOf('#nav-h');
  await game.page.mouse.move(bar.left + 8, bar.cy);
  await game.page.mouse.down();
  await game.page.mouse.move(bar.left + 8 + 30, bar.cy + 12, { steps: 4 });
  await game.page.mouse.up();
  const byBar = await rectOf('#nav');
  assert.ok(Math.abs(byBar.left - (moved.left + 30)) < 2 && Math.abs(byBar.top - (moved.top + 12)) < 2, 'and so does a drag of the title bar');
  assertNoLeaks(await mapState(), 'mouse');
  await game.evaluate(() => {
    MAP.pos = null;
    localStorage.setItem('ff.mappos', 'null');
    /* global placeNav */
    placeNav();
  });
});

/* ---------- the target ---------- */

/** Page side: draws the map and reports what the target drawing did. */
function drawnTarget() {
  /* global drawMapTargetDiamond, drawMapEdgeArrow, drawMapCourse, MAP_INFO, MAP_TARGET_COLOR */
  const seen = { diamond: 0, arrow: 0, course: 0 };
  const originals = { drawMapTargetDiamond, drawMapEdgeArrow, drawMapCourse };
  window.drawMapTargetDiamond = (...a) => { seen.diamond++; return originals.drawMapTargetDiamond(...a); };
  window.drawMapEdgeArrow = (...a) => { if (a[5] === MAP_TARGET_COLOR) seen.arrow++; return originals.drawMapEdgeArrow(...a); };
  window.drawMapCourse = (...a) => { seen.course++; return originals.drawMapCourse(...a); };
  try {
    drawMap();
  } finally {
    Object.assign(window, originals);
  }
  return { ...seen, line: MAP_INFO.line, label: MAP_INFO.label, target: window.SeaplaneSim.map.target() };
}

test('a target set through sim.map.setTarget: marker, course line, bearing and distance; an edge arrow off the map', async () => {
  await game.evaluate(resetMap, 1600);
  const on = await game.evaluate(() => {
    const sim = window.SeaplaneSim, p = sim.plane.pos;
    sim.map.setTarget({ x: p.x + 600, z: p.z - 600, label: 'Test cove' }, 'test');
    return drawnTarget();
  });
  assert.deepEqual([on.diamond, on.arrow, on.course], [1, 0, 1], 'on the map: a diamond at the end of the line');
  assert.equal(on.label, 'Test cove');
  assert.equal(on.line, '045°  850 m');
  assert.deepEqual(on.target, { x: on.target.x, y: 0, z: on.target.z, label: 'Test cove', owner: 'test' });
  const hud = await game.evaluate(async () => {
    await window.SeaplaneSim.debug.renderFrames(2);
    return !document.getElementById('mk').hidden;
  });
  assert.equal(hud, true, 'the HUD shows its marker too');
  await game.screenshot(path.join(ARTIFACTS, 'nav-map-target-phone.png'), { frames: 2 });

  const off = await game.evaluate(() => {
    setMapRadius(200);
    return drawnTarget();
  });
  assert.deepEqual([off.diamond, off.arrow, off.course], [0, 1, 1], 'off the map: the line runs to an arrow on the edge');
  await game.screenshot(path.join(ARTIFACTS, 'nav-map-target-edge-phone.png'), { frames: 2 });

  // panned so far that the line misses the map: the arrow still points to it
  const missed = await game.evaluate(() => {
    /* global panMapCamera */
    panMapCamera(MAP.cam, 0, -400, MAP.cv.clientWidth);
    return drawnTarget();
  });
  assert.deepEqual([missed.diamond, missed.arrow, missed.course], [0, 1, 0]);

  const cleared = await game.evaluate(() => {
    window.SeaplaneSim.map.clearTarget('test');
    return drawnTarget();
  });
  assert.equal(cleared.target, null);
  assert.deepEqual([cleared.diamond, cleared.arrow, cleared.course], [0, 0, 0]);
});

test("a mission's objective is the target with its name; a feature's target takes over and the task's comes back", async () => {
  await game.startTask('rings', { seed: 2 });
  await game.advance(0.1);
  const shown = await game.evaluate(() => {
    resetMap(6400);
    return drawnTarget();
  });
  assert.equal(shown.target.owner, 'task');
  assert.equal(shown.target.label, 'Ring 1', 'the target is named');
  assert.equal(shown.arrow + shown.diamond, 1, 'drawn');
  await game.screenshot(path.join(ARTIFACTS, 'nav-map-mission-phone.png'), { frames: 2 });

  const order = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    sim.map.setTarget({ x: 0, z: 0, label: 'Landing spot' }, 'school');
    sim.debug.advance(0.5); // the task sets its own target again every frame: it does not take over
    const during = sim.map.target().owner;
    sim.map.clearTarget('school');
    const afterwards = sim.map.target().owner;
    sim.map.setTarget({ x: 0, z: 0 }, 'school');
    sim.startTask('free');
    return { during, afterwards, afterTaskEnd: sim.map.target() };
  });
  assert.deepEqual(order, { during: 'school', afterwards: 'task', afterTaskEnd: null }, 'a target lasts until the task ends');
});

/* ---------- pictures ---------- */

test('pictures at 1280x720 and 844x390: normal, zoomed in on a cabin, and a target', async () => {
  const cabin = await game.evaluate(async () => {
    const sim = window.SeaplaneSim;
    await sim.startTask('free');
    const found = await sim.world.cabinsWithin(0, 0, 4000);
    const c = found[0];
    sim.debug.reset({ x: c.berthX, z: c.berthZ, headingDeg: c.berthHeadingDeg });
    sim.map.setTarget({ x: c.approachX + 900, z: c.approachZ - 1400, label: 'Next cabin' }, 'test');
    return c;
  });
  assert.ok(cabin, 'a cabin near home');
  for (const [label, size] of [['wide', WIDE], ['phone', 'phone']]) {
    await game.setSize(size);
    for (const [view, radiusM, large] of [['normal', 1600, false], ['detail', 75, false], ['detail-large', 75, true], ['target', 400, false]]) {
      await game.evaluate(async ([r, big]) => {
        /* global toggleBigMap */
        if (MAP.big !== big) toggleBigMap();
        resetMap(r);
        await window.SeaplaneSim.debug.renderFrames(1); // the terrain and the HUD in place (the screenshot draws two more)
        // the fine tiles come from the worker a few at a time
        for (let i = 0; i < 60; i++) {
          drawMap();
          await new Promise(resolve => setTimeout(resolve, 150));
          if (i > 4 && MAP.pending.size === 0) break;
        }
      }, [radiusM, large]);
      await game.screenshot(path.join(ARTIFACTS, `nav-map-${view}-${label}.png`), { frames: 2 });
    }
  }
  const detail = await game.evaluate(() => {
    if (MAP.big) toggleBigMap();
    resetMap(75);
    return { scale: mapView.scale / mapView.unit, tiles: MAP.tileCount.slice() };
  });
  assert.ok(detail.scale > 0.9, `at the closest zoom a metre is about a pixel or more: ${detail.scale}`);
  assert.ok(detail.tiles.slice(3, 5).some(n => n > 0), `fine terrain tiles were drawn: ${detail.tiles}`); // (the last count is the base's)
  await game.evaluate(() => window.SeaplaneSim.map.clearTarget('test'));
  await game.setSize('phone');
});

test('no unexpected errors were logged', () => game.assertNoErrors());
