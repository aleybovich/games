// The nav map on a phone: real touches (CDP Input.dispatchTouchEvent, multi-touch) and the mouse. One finger anywhere
// moves the panel, two fingers pinch and pan the map, the buttons still tap, re-centre, nothing reaches the flight
// controls or zooms the page; the navigation target with its line, bearing and distance, and the edge arrow.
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

test('one finger dragged anywhere on the map moves the panel; it is remembered and stays on screen after a resize', async () => {
  const before = await rectOf('#nav');
  const start = await rectOf('#nav-c');
  await gesture([[start.cx, start.cy]], [[start.cx - 260, start.cy + 40]]);
  const moved = await rectOf('#nav');
  assert.ok(Math.abs(moved.left - (before.left - 260)) < 2, `moved left: ${before.left} -> ${moved.left}`);
  assert.ok(Math.abs(moved.top - (before.top + 40)) < 2, `moved down: ${before.top} -> ${moved.top}`);
  const saved = await game.evaluate(() => JSON.parse(localStorage.getItem('ff.mappos')));
  assert.ok(saved && saved.fx >= 0 && saved.fx <= 1, 'the place is remembered');
  const state = await mapState();
  assertNoLeaks(state, 'panel drag');
  assert.equal(state.follow, true, 'a one-finger drag does not pan the map');

  // a drag that starts on a button moves the panel too, and does not press the button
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
  const big = await rectOf('#nav-big');
  await tap([big.cx, big.cy]);
  assert.equal(await game.evaluate(() => document.getElementById('nav').classList.contains('lg')), true);
  await tap([big.cx, big.cy]);
  assert.equal(await game.evaluate(() => document.getElementById('nav').classList.contains('lg')), false);
  const bar = await rectOf('#nav-h');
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
    const ax = (x - r.left) * u - mapView.size / 2, ay = (y - r.top) * u - mapView.size / 2;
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

test('a two-finger drag pans the map; the re-centre button snaps back, and so does leaving it alone', async () => {
  await game.evaluate(resetMap, 800);
  const before = await mapState();
  assert.equal(before.recentreShown, false);
  const c = await rectOf('#nav-c');
  const panel = await rectOf('#nav');
  await gesture([[c.cx - 25, c.cy - 10], [c.cx + 25, c.cy - 10]], [[c.cx + 15, c.cy + 20], [c.cx + 65, c.cy + 20]]);
  const panned = await mapState();
  assert.equal(panned.follow, false);
  assert.equal(panned.radiusM, 800, 'a two-finger drag does not zoom');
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
    return { follow: MAP.cam.follow, plane: [mapView.planeX, mapView.planeY], size: mapView.size, shown: !document.getElementById('nav-rc').hidden };
  });
  assert.equal(back.follow, true);
  assert.deepEqual(back.plane, [back.size / 2, back.size / 2], 'the aircraft is in the middle again');
  assert.equal(back.shown, false);

  // panned again and left alone for longer than followResumeS: it follows by itself
  await gesture([[c.cx - 25, c.cy], [c.cx + 25, c.cy]], [[c.cx - 25, c.cy + 40], [c.cx + 25, c.cy + 40]]);
  const resumed = await game.evaluate(() => {
    /* global MAP_VIEW_CFG */
    const wasFollowing = MAP.cam.follow;
    MAP.cam.touchedMs = performance.now() - MAP_VIEW_CFG.followResumeS * 1000 - 1;
    drawMap();
    return { wasFollowing, follow: MAP.cam.follow };
  });
  assert.deepEqual(resumed, { wasFollowing: false, follow: true });
  assertNoLeaks(await mapState(), 'after re-centre');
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
  assert.ok(Math.abs(moved.left - (panel.left - 50)) < 2 && Math.abs(moved.top - (panel.top + 20)) < 2, 'a plain drag moves the panel');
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
    return !document.getElementById('h-brg').hidden;
  });
  assert.equal(hud, true, 'the HUD shows its bearing too');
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
  const plan = await game.evaluate(async () => {
    const sim = window.SeaplaneSim;
    let planned = null;
    const stop = sim.on('mission:planned', p => { planned = p; });
    sim.debug.setTaskSeed(2);
    await sim.startTask('shortlake');
    sim.debug.advance(0.1);
    stop();
    return planned;
  });
  const shown = await game.evaluate(() => {
    resetMap(6400);
    return drawnTarget();
  });
  assert.equal(shown.target.owner, 'task');
  assert.equal(shown.target.label, plan.name, 'the lake is named');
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
  assert.ok(detail.tiles.slice(3).some(n => n > 0), `fine terrain tiles were drawn: ${detail.tiles}`);
  await game.evaluate(() => window.SeaplaneSim.map.clearTarget('test'));
  await game.setSize('phone');
});

test('no unexpected errors were logged', () => game.assertNoErrors());
