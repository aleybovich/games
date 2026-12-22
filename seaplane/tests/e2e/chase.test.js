// The other aircraft on the nav map and the chase (PLAN row 67, ARCHITECTURE 4.9): every aircraft of the traffic is
// in the map's list, a tap on its mark picks it (a click on a desktop, a real touch on an upright phone), the blue
// marker follows it in the 3D view and the two lines under the map tell where it is; a tap on it again, or the x,
// drops it; a tap on another one moves the chase there; the yellow job marker stays as it was and both show, also as
// two arrows at the same edge of the screen; a drag or a pinch that begins on a mark is still a drag or a pinch; the
// chase ends by itself with a note when the aircraft is out of range or a wreck, and silently with the flight; a
// Coast Air captain far away is picked by its tick on the map's rim, and its chase goes on when its aircraft comes
// into the world near the player and when it leaves it again. (The
// title bar's double tap and the map's other gestures: tests/e2e/nav-map.test.js.)
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from '../harness/game.mjs';

const ARTIFACTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'artifacts');
const DESKTOP = { width: 1280, height: 720 };
const UPRIGHT_PHONE = { width: 390, height: 844 };
const PLAYER = { heightM: 350, headingDeg: 20 };

const games = [];
let desktop;
before(async () => {
  desktop = await start({ size: DESKTOP });
});
after(async () => {
  for (const game of games) await game.close();
});

/* ---------- page side ---------- */

/** The player level over home toward headingDeg, held there; the camera held behind and above, looking ahead. */
function placePlayer([heightM, headingDeg]) {
  /* global camera */
  const sim = window.SeaplaneSim;
  const D2R = Math.PI / 180;
  const home = sim.world.home;
  sim.debug.reset({ x: home.x, z: home.z, headingDeg, y: heightM + 2.2, speed: 48 });
  sim.debug.setPilot((dt, plane) => {
    const err = ((((headingDeg - plane.heading) % 360) + 540) % 360) - 180;
    const roll = Math.max(-0.5, Math.min(0.5, (Math.max(-25, Math.min(25, err * 1.5)) * D2R - plane.bank) * 1.5));
    const vsWant = Math.max(-3, Math.min(3, (heightM - (plane.pos.y - 2.2)) * 0.1));
    return { pitch: Math.max(-0.4, Math.min(0.4, (vsWant - plane.vs) * 0.12 + 0.05)), roll, yaw: 0, throttle: 0.75, flaps: 0 };
  });
  window.holdCamera = () => {
    const p = sim.plane.pos;
    const fx = Math.sin(headingDeg * D2R);
    const fz = -Math.cos(headingDeg * D2R);
    window.__camHold = true;
    camera.up.set(0, 1, 0);
    camera.position.set(p.x - fx * 30, p.y + 8, p.z - fz * 30);
    camera.lookAt(p.x + fx * 1000, p.y, p.z + fz * 1000);
    camera.updateMatrixWorld(true);
  };
}

/** A Beaver cruising straight on from `east`, `north` of the player (m) at heightM toward headingDeg; its id. */
function spawnPass([east, north, headingDeg, heightM]) {
  const sim = window.SeaplaneSim;
  const p = sim.plane.pos;
  const D2R = Math.PI / 180;
  const x = p.x + east;
  const z = p.z - north;
  return sim.service('traffic').spawn({
    kind: 'pass', place: { x, y: heightM + 2.2, z, headingDeg, speedMs: 48, onWater: false },
    route: [{ x: x + Math.sin(headingDeg * D2R) * 40000, z: z - Math.cos(headingDeg * D2R) * 40000 }], cruiseHeightM: heightM,
  }, { type: 'beaver', livery: 'harbour' });
}

/** The map shown at radiusM and drawn; the camera held; a few frames. */
async function look(radiusM) {
  /* global setMap, setMapRadius, drawMap, MAP, recentreMapCamera */
  const sim = window.SeaplaneSim;
  setMap(true);
  MAP.cam.follow = false;
  recentreMapCamera(MAP.cam, 0, false);
  if (radiusM) setMapRadius(radiusM);
  window.holdCamera();
  await sim.debug.renderFrames(2);
  drawMap();
}

/** What the pilot sees of the chase: the map's marks, the lines under the map, the markers, the toast. */
function seen() {
  /* global CHASE */
  const sim = window.SeaplaneSim;
  const canvas = document.getElementById('nav-c').getBoundingClientRect();
  const box = id => {
    const el = document.getElementById(id);
    if (el.hidden) return null;
    const r = el.getBoundingClientRect();
    return { l: r.left, t: r.top, r: r.right, b: r.bottom, edge: el.classList.contains('edge') };
  };
  const marks = {};
  for (let i = 0; i < CHASE.n; i++) {
    if (CHASE.ids[i] != null) marks[CHASE.ids[i]] = { x: canvas.left + CHASE.spots[4 * i], y: canvas.top + CHASE.spots[4 * i + 1], rim: !!CHASE.spots[4 * i + 2] };
  }
  const toast = document.getElementById('toast');
  const row = document.getElementById('nav-ch');
  const where = id => {
    const a = sim.service('traffic').list().find(x => x.id === id);
    if (!a) return null;
    const v = new window.THREE.Vector3(a.x, a.y, a.z).project(camera);
    return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight, registration: a.registration, distanceM: a.distanceM };
  };
  const chased = sim.map.chasedId();
  return {
    chased, marks, mk: box('mk'), mk3: box('mk3'), target: sim.map.target(),
    row: row.hidden ? null : ['nav-ch-n', 'nav-ch-w', 'nav-ch-f'].map(id => document.getElementById(id).textContent),
    rowBox: row.hidden ? null : (r => ({ l: r.left, t: r.top, r: r.right, b: r.bottom }))(row.getBoundingClientRect()),
    nav: (r => ({ l: r.left, t: r.top, r: r.right, b: r.bottom }))(document.getElementById('nav').getBoundingClientRect()),
    aircraft: chased ? where(chased) : null,
    toast: toast.classList.contains('on') ? toast.textContent : null,
    color: getComputedStyle(document.getElementById('mk3')).getPropertyValue('--nav').trim(),
    list: sim.map.readAircraft().map(a => ({ id: a.id, type: a.type, registration: a.registration, live: a.live, onWater: a.onWater })),
    view: [innerWidth, innerHeight],
  };
}

/* ---------- node side ---------- */

const apart = (a, b) => a.r <= b.l || b.r <= a.l || a.b <= b.t || b.b <= a.t;

async function start(options) {
  const game = await launchGame(Object.assign({ storage: { 'ff.mapr': '1600', 'ff.map': 'true' } }, options));
  games.push(game);
  await game.page.addScriptTag({ content: 'window.look=' + look.toString() });
  await game.evaluate(() => {
    // every end of a chase, with the note shown for it (a note stays three seconds of real time: read at once)
    window.chaseEnds = [];
    window.SeaplaneSim.on('map:chase', e => {
      const toast = document.getElementById('toast');
      if (e.id == null) window.chaseEnds.push({ reason: e.reason, note: toast.classList.contains('on') ? toast.textContent : null });
    });
  });
  await game.startTask('free', { seed: 7 });
  await game.evaluate(placePlayer, [PLAYER.heightM, PLAYER.headingDeg]);
  return game;
}

const view = async (game, radiusM) => {
  await game.evaluate(r => window.look(r), radiusM || 0);
  return game.evaluate(seen);
};

test('a desktop: a click on an aircraft on the map chases it; the blue marker follows it; a click on it again drops it', async () => {
  const game = desktop;
  // ahead and to the left of the view's middle, in the clear; another one on the map to the right
  const id = await game.evaluate(spawnPass, [-140, 900, 20, 380]);
  const other = await game.evaluate(spawnPass, [900, 300, 200, 420]);
  await game.advance(0.5);
  let s = await view(game, 1600);
  assert.equal(s.chased, null);
  assert.equal(s.mk3, null, 'no marker before a chase');
  assert.equal(s.row, null);
  assert.deepEqual(s.list.map(a => [a.id, a.type, a.live]), [[id, 'Beaver', true], [other, 'Beaver', true]], 'both are in the map\'s list');
  assert.ok(s.marks[id] && !s.marks[id].rim, 'its mark is on the map');

  await game.page.mouse.click(s.marks[id].x + 6, s.marks[id].y - 7); // near it is enough: a finger's reach
  await game.advance(0.2);
  s = await view(game);
  assert.equal(s.chased, id);
  assert.ok(s.mk3 && !s.mk3.edge, 'the marker is a pin in the view');
  assert.match(s.color, /^#3d8bff$/i, 'blue');
  const foot = b => [(b.l + b.r) / 2, b.b];
  let [fx, fy] = foot(s.mk3);
  assert.ok(Math.hypot(fx - s.aircraft.x, fy - s.aircraft.y) < 3, `the pin stands on the aircraft: ${fx},${fy} vs ${s.aircraft.x},${s.aircraft.y}`);
  assert.equal(s.row[0], 'Beaver ' + s.aircraft.registration);
  assert.match(s.row[1], /^\d+ m · \d{3}°$/);
  assert.match(s.row[2], /^1,2\d0 ft · 9\d kt$/);
  assert.ok(s.rowBox.l >= s.nav.l && s.rowBox.r <= s.nav.r && s.rowBox.b <= s.nav.b, 'the lines are in the map panel');
  const before = s.aircraft;

  // it flies on, turned away by nothing: the marker goes with it
  await game.advance(6);
  s = await view(game);
  [fx, fy] = foot(s.mk3);
  assert.ok(Math.hypot(fx - s.aircraft.x, fy - s.aircraft.y) < 3, 'the pin is still on the aircraft');
  assert.ok(Math.hypot(s.aircraft.x - before.x, s.aircraft.y - before.y) > 0.5 || Math.abs(s.aircraft.distanceM - before.distanceM) > 5, 'which has moved');
  await game.screenshot(path.join(ARTIFACTS, 'chase-desktop.png'));

  // a click on the other one moves the chase there: one chase at a time
  await game.page.mouse.click(s.marks[other].x, s.marks[other].y);
  await game.advance(0.2);
  s = await view(game);
  assert.equal(s.chased, other);
  assert.equal(s.row[0], 'Beaver ' + s.aircraft.registration);

  // a click on it again drops the chase
  await game.page.mouse.click(s.marks[other].x, s.marks[other].y);
  await game.advance(0.2);
  s = await view(game);
  assert.equal(s.chased, null);
  assert.equal(s.mk3, null, 'the marker is gone');
  assert.equal(s.row, null, 'and its lines');
  assert.equal(s.toast, null, 'dropped by the pilot: no note');
  game.assertNoErrors();
});

test('the yellow job marker stays as it is: both show, in the view and as two arrows at the same edge', async () => {
  const game = desktop;
  await game.startTask('free', { seed: 7 });
  await game.evaluate(placePlayer, [PLAYER.heightM, PLAYER.headingDeg]);
  const id = await game.evaluate(spawnPass, [-140, 900, 20, 380]);
  // a job's place ahead, a little right of the aircraft in the view
  await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const p = sim.plane.pos;
    sim.map.setTarget({ x: p.x + 520, z: p.z - 1500, label: 'Kvitnes' }, 'test');
  });
  await game.advance(0.5);
  let s = await view(game, 1600);
  const target = s.target;
  const yellow = s.mk;
  assert.ok(yellow && !yellow.edge, 'the job marker is a pin in the view');
  await game.page.mouse.click(s.marks[id].x, s.marks[id].y);
  await game.advance(0.2);
  s = await view(game);
  assert.equal(s.chased, id);
  assert.deepEqual(s.target, target, 'the job\'s target is what it was');
  assert.ok(s.mk && !s.mk.edge && s.mk3 && !s.mk3.edge, 'both markers show in the view');
  assert.ok(Math.abs(s.mk.l - yellow.l) < 6 && Math.abs(s.mk.t - yellow.t) < 6, 'the job marker did not move for the chase');
  assert.ok(apart(s.mk, s.mk3), 'and they do not cover each other');
  await game.screenshot(path.join(ARTIFACTS, 'chase-with-job-desktop.png'));

  // both behind and to the right, the same way: two arrows at the same edge, not on top of each other
  await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const p = sim.plane.pos;
    sim.map.setTarget({ x: p.x + 1500, z: p.z + 2700, label: 'Kvitnes' }, 'test');
  });
  const behind = await game.evaluate(spawnPass, [520, -900, 200, 380]);
  await game.advance(0.3);
  s = await view(game, 3200);
  await game.page.mouse.click(s.marks[behind].x, s.marks[behind].y);
  await game.advance(0.3);
  s = await view(game);
  assert.equal(s.chased, behind, 'the chase moved to the one behind');
  assert.ok(s.mk && s.mk.edge && s.mk3 && s.mk3.edge, 'both are arrows at the edge');
  assert.ok(apart(s.mk, s.mk3), `the two arrows do not cover each other: ${JSON.stringify([s.mk, s.mk3])}`);
  for (const b of [s.mk, s.mk3]) assert.ok(b.l >= 0 && b.t >= 0 && b.r <= s.view[0] && b.b <= s.view[1], 'whole on the screen');
  await game.screenshot(path.join(ARTIFACTS, 'chase-two-arrows-desktop.png'));

  // a click on the same aircraft again: the blue marker hides, the yellow one stays
  await game.page.mouse.click(s.marks[behind].x, s.marks[behind].y);
  await game.advance(0.2);
  s = await view(game);
  assert.equal(s.chased, null);
  assert.equal(s.mk3, null);
  assert.ok(s.mk && s.mk.edge, 'the job marker is still there');
  game.assertNoErrors();
});

test('the chase ends by itself with a short note: out of range, a wreck; and silently with the flight', async () => {
  const game = desktop;
  await game.startTask('free', { seed: 7 });
  await game.evaluate(placePlayer, [PLAYER.heightM, PLAYER.headingDeg]);
  // behind and flying away, 120 m short of the range at which the traffic takes an aircraft out of the world (9 km)
  const far = await game.evaluate(spawnPass, [-3037, -8344, 200, 500]);
  await game.advance(0.2);
  let s = await view(game, 6400);
  assert.ok(s.marks[far] && s.marks[far].rim, 'off the widest map: a tick on its rim');
  await game.page.mouse.click(s.marks[far].x, s.marks[far].y);
  await game.advance(0.2);
  s = await view(game);
  assert.equal(s.chased, far, 'picked by its tick');
  assert.match(s.row[1], /^8\.9 km · 200°$/);
  const registration = s.aircraft.registration;
  let gone = false;
  for (let i = 0; i < 40 && !gone; i++) {
    await game.advance(1);
    gone = await game.evaluate(id => !window.SeaplaneSim.service('traffic').list().some(a => a.id === id), far);
  }
  assert.ok(gone, 'the traffic took it out of the world');
  await game.evaluate(() => { window.chaseEnds.length = 0; });
  s = await view(game);
  assert.equal(s.chased, null);
  assert.equal(s.mk3, null);
  assert.equal(s.row, null);
  assert.deepEqual(await game.evaluate(() => window.chaseEnds), [{ reason: 'left', note: registration + ' flew out of range. Chase ended.' }]);

  // one that flies into a mountain side: put 40 m over the foot of the steepest rise within 4 km, flying at it
  const low = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const p = sim.plane.pos;
    const RUN_M = 300;
    let wall = { rise: -Infinity };
    for (let r = 800; r <= 4000; r += 100) {
      for (let k = 0; k < 48; k++) {
        const x = p.x + Math.cos(k * Math.PI / 24) * r;
        const z = p.z + Math.sin(k * Math.PI / 24) * r;
        const h = sim.world.heightAt(x, z);
        if (h < 5) continue;
        for (let d = 0; d < 12; d++) {
          const bx = x + Math.cos(d * Math.PI / 6) * RUN_M;
          const bz = z + Math.sin(d * Math.PI / 6) * RUN_M;
          const rise = sim.world.heightAt(bx, bz) - h;
          if (rise > wall.rise) wall = { rise, x, z, h, bx, bz };
        }
      }
    }
    const headingDeg = (Math.atan2(wall.bx - wall.x, -(wall.bz - wall.z)) * 180 / Math.PI + 360) % 360;
    const id = sim.service('traffic').spawn({
      kind: 'pass', place: { x: wall.x, y: wall.h + 40, z: wall.z, headingDeg, speedMs: 48, onWater: false },
      route: [{ x: wall.bx, z: wall.bz }], cruiseHeightM: wall.h + 40,
    }, { type: 'beaver', livery: 'mail' });
    sim.debug.advance(0.1);
    return { id, picked: sim.map.chase(id), riseM: wall.rise };
  });
  assert.ok(low.riseM > 150, `a mountain side: ${low.riseM} m in 300 m`);
  assert.ok(low.picked, 'chased through the API: sim.map.chase(id)');
  let wrecked = false;
  for (let i = 0; i < 40 && !wrecked; i++) {
    await game.advance(0.5);
    wrecked = await game.evaluate(id => window.SeaplaneSim.service('traffic').list().some(a => a.id === id && a.crashed), low.id);
  }
  assert.ok(wrecked, 'it met the mountain');
  await game.evaluate(() => { window.chaseEnds.length = 0; });
  s = await view(game);
  assert.equal(s.chased, null);
  const [end] = await game.evaluate(() => window.chaseEnds);
  assert.equal(end.reason, 'wrecked');
  assert.match(end.note, /^(LN-[A-Z]{3}|C-[FG][A-Z]{3}) is wrecked\. Chase ended\.$/);
  assert.equal(await game.evaluate(id => window.SeaplaneSim.map.chase(id), low.id), false, 'a wreck cannot be chased');

  // the flight ends: the chase goes with it, with no note
  const last = await game.evaluate(spawnPass, [-140, 900, 20, 380]);
  await game.advance(0.3);
  assert.equal(await game.evaluate(id => window.SeaplaneSim.map.chase(id), last), true);
  await game.evaluate(() => {
    window.SeaplaneSim.ui.toast(null);
    window.chaseEnds.length = 0;
  });
  await game.startTask('free', { seed: 8 });
  s = await game.evaluate(seen);
  assert.equal(s.chased, null);
  assert.equal(s.row, null);
  assert.deepEqual(await game.evaluate(() => window.chaseEnds), [{ reason: 'cleared', note: null }]);
  assert.deepEqual(s.list, [], 'and no aircraft of the last flight is left on the map');
  game.assertNoErrors();
});

test('an upright phone: a touch on a mark picks it, the x drops it; a drag or a pinch from a mark is no pick', async () => {
  const game = await start({ size: UPRIGHT_PHONE, touch: true, scale: 2 });
  const cdp = await game.context.newCDPSession(game.page);
  const touchPoints = points => points.map(([x, y], id) => ({ x, y, id, radiusX: 4, radiusY: 4, force: 1 }));
  const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: touchPoints(points) });
  const gesture = async (from, to, steps = 6) => {
    await touch('touchStart', from.slice(0, 1));
    if (from.length > 1) await touch('touchStart', from);
    for (let i = 1; i <= steps; i++) {
      await touch('touchMove', from.map(([x, y], k) => [x + (to[k][0] - x) * i / steps, y + (to[k][1] - y) * i / steps]));
    }
    await touch('touchEnd', []);
  };
  const id = await game.evaluate(spawnPass, [-260, 760, 20, 380]);
  const moored = await game.evaluate(() => {
    // one on the water, on the bay off home
    const sim = window.SeaplaneSim;
    const p = sim.plane.pos;
    for (let r = 300; r < 1500; r += 40) {
      for (let k = 0; k < 16; k++) {
        const x = p.x + Math.cos(k * Math.PI / 8) * r;
        const z = p.z + Math.sin(k * Math.PI / 8) * r;
        if (![[0, 0], [60, 0], [-60, 0], [0, 60], [0, -60]].every(([dx, dz]) => sim.world.heightAt(x + dx, z + dz) < -4)) continue;
        return sim.service('traffic').spawn({
          kind: 'depart', place: { x, y: 0, z, headingDeg: 60, speedMs: 0, onWater: true }, taxi: [{ x, z }],
          runway: { x, z, headingDeg: 60 }, route: [{ x, z }], cruiseHeightM: 300, waitS: 1e6,
        }, { type: 'seaeagle', livery: 'mail' });
      }
    }
    return null;
  });
  assert.ok(moored, 'water found for a moored one');
  await game.advance(0.5);
  let s = await view(game, 1600);
  const mark = s.marks[id];
  assert.ok(mark && s.marks[moored], 'both marks are on the map');
  assert.deepEqual(s.list.find(a => a.id === moored), { id: moored, type: 'Sea Eagle', registration: s.list.find(a => a.id === moored).registration, live: true, onWater: true });
  const navBefore = s.nav;

  // a pinch that begins on the mark zooms the map; a one-finger drag from the mark moves the panel: neither picks
  await gesture([[mark.x, mark.y], [mark.x + 40, mark.y + 40]], [[mark.x - 15, mark.y - 15], [mark.x + 55, mark.y + 55]]);
  s = await view(game);
  assert.equal(s.chased, null, 'a pinch is no pick');
  s = await view(game, 1600);
  await gesture([[s.marks[id].x, s.marks[id].y]], [[s.marks[id].x - 40, s.marks[id].y + 30]]);
  s = await view(game);
  assert.equal(s.chased, null, 'a drag is no pick');
  assert.ok(Math.abs(s.nav.l - (navBefore.l - 40)) < 3 && Math.abs(s.nav.t - (navBefore.t + 30)) < 3, 'the drag moved the panel');

  // a touch 14 px beside the mark (a finger is not a pointer) picks it
  await gesture([[s.marks[id].x + 10, s.marks[id].y + 10]], [[s.marks[id].x + 10, s.marks[id].y + 10]], 1);
  await game.advance(0.2);
  s = await view(game);
  assert.equal(s.chased, id);
  assert.ok(s.mk3, 'the marker shows');
  assert.equal(s.row[0], 'Beaver ' + s.aircraft.registration);
  assert.ok(s.rowBox.r <= s.nav.r + 0.5 && s.nav.r <= s.view[0], 'the lines fit the panel, the panel the screen');
  await game.screenshot(path.join(ARTIFACTS, 'chase-phone.png'));

  // the moored one: "on water" stands for its height
  await gesture([[s.marks[moored].x, s.marks[moored].y]], [[s.marks[moored].x, s.marks[moored].y]], 1);
  await game.advance(0.2);
  s = await view(game);
  assert.equal(s.chased, moored);
  assert.match(s.row[0], /^Sea Eagle /);
  assert.equal(s.row[2], 'on water · 0 kt');

  // the x in its lines drops the chase
  const x = await game.evaluate(() => {
    const r = document.getElementById('nav-ch-x').getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2, r.width, r.height];
  });
  assert.ok(x[2] >= 28 && x[3] >= 28, 'a button a finger can press');
  await gesture([[x[0], x[1]]], [[x[0], x[1]]], 1);
  await game.advance(0.2);
  s = await view(game);
  assert.equal(s.chased, null);
  assert.equal(s.mk3, null);
  assert.equal(s.row, null);

  game.assertNoErrors();
});

/* ---------- a Coast Air captain, far and near ---------- */

/** Page side: the player in a circle `south` m south of home at 900 m, the camera looking at home from behind it. */
function circleSouthOfHome(south) {
  const sim = window.SeaplaneSim;
  const home = sim.world.home;
  const D2R = Math.PI / 180;
  sim.debug.reset({ x: home.x, z: home.z + south, y: 900, headingDeg: 0, speed: 48 });
  sim.debug.setPilot((dt, plane) => {
    const vsWant = Math.max(-3, Math.min(3, (900 - plane.pos.y) * 0.1));
    return { pitch: Math.max(-0.4, Math.min(0.4, (vsWant - plane.vs) * 0.12 + 0.05)), roll: Math.max(-0.5, Math.min(0.5, (25 * D2R - plane.bank) * 1.5)), yaw: 0, throttle: 0.7, flaps: 0 };
  });
  window.holdCamera = () => {
    const p = sim.plane.pos;
    window.__camHold = true;
    camera.up.set(0, 1, 0);
    camera.position.set(p.x, p.y + 10, p.z + 30);
    camera.lookAt(home.x, 0, home.z);
    camera.updateMatrixWorld(true);
  };
}

/** Page side: played time in steps of a second (the traffic's worker given its time) until the captain's entry is
 *  live or not, as asked; at most maxS. -> the entry. */
async function playUntilLive([live, maxS]) {
  const sim = window.SeaplaneSim;
  const service = sim.service('traffic');
  const entry = () => sim.map.readAircraft().find(a => a.id === 'captain:c1') || null;
  for (let s = 0; s < maxS; s++) {
    sim.debug.advance(1);
    for (let i = 0; i < 400 && service.ferryStats().pending > 0; i++) await new Promise(resolve => setTimeout(resolve, 25));
    const e = entry();
    if (e && e.live === live) break;
  }
  const e = entry();
  return e && { live: e.live, onWater: e.onWater, x: e.x, z: e.z };
}

test('a captain far away is picked by its tick; the chase goes on when its aircraft comes into the world and leaves it', async () => {
  // only Fossli found: the captain waits for work moored off the home dock (tests/e2e/career-company.test.js)
  const sites = JSON.stringify({ v: 1, sites: { '1,-1': { discovered: true, discoveredAt: 1000 } } });
  const game = await launchGame({ size: DESKTOP, storage: { 'ff.mapr': '6400', 'ff.map': 'true', 'ff.set.traffic': '"rare"', 'ff.career': sites } });
  games.push(game);
  await game.page.addScriptTag({ content: 'window.look=' + look.toString() });
  await game.startTask('career', { seed: 7 });
  await game.advance(2.5);
  const assigned = await game.evaluate(async () => {
    const sim = window.SeaplaneSim;
    const career = sim.service('career');
    await career.whenLoaded();
    for (const dock of career.companyDocks()) await career.board(dock.id);
    career.earn(30000, 'test');
    career.buy('beaver');
    window.chaseEnds = [];
    sim.on('map:chase', e => {
      if (e.id == null) window.chaseEnds.push(e.reason);
    });
    return career.assign('a1');
  });
  assert.equal(assigned, null, 'the spare Beaver has a captain');

  // 8 km away: no aircraft in the world, the captain is on the map by its place alone
  await game.evaluate(circleSouthOfHome, 8000);
  let entry = await game.evaluate(playUntilLive, [false, 5]);
  assert.deepEqual([entry.live, entry.onWater], [false, true], 'far: known by its place only, at its dock');
  let s = await view(game, 6400);
  const tick = s.marks['captain:c1'];
  assert.ok(tick && tick.rim, 'off the widest map: a tick on its rim');
  await game.page.mouse.click(tick.x, tick.y);
  await game.advance(0.25);
  s = await view(game);
  assert.equal(s.chased, 'captain:c1');
  assert.match(s.row[0], /^\S+ · Beaver C-GFLT$/, 'the captain\'s name, the type, the registration');
  assert.match(s.row[1], /^[78]\.\d km · \d{3}°$/);
  assert.equal(s.row[2], 'on water · 0 kt');
  assert.ok(s.mk3 && !s.mk3.edge, 'the blue marker stands where the captain is, far ahead');
  const farFoot = [(s.mk3.l + s.mk3.r) / 2, s.mk3.b];

  // 3 km away: the traffic puts its aircraft in the world; the same chase follows that aircraft now
  await game.evaluate(circleSouthOfHome, 3000);
  entry = await game.evaluate(playUntilLive, [true, 25]);
  assert.ok(entry && entry.live, 'near: its aircraft is in the world');
  s = await view(game);
  assert.equal(s.chased, 'captain:c1', 'the chase went on');
  assert.ok(s.mk3 && !s.mk3.edge);
  const moored = await game.evaluate(() => {
    const a = window.SeaplaneSim.service('traffic').list().find(x => x.keep);
    const v = new window.THREE.Vector3(a.x, a.y, a.z).project(camera);
    const home = window.SeaplaneSim.world.home;
    return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight, fromEntryM: 0, fromHomeM: Math.hypot(a.x - home.x, a.z - home.z), tag: a.tag };
  });
  assert.equal(moored.tag, 'company:c1');
  // the work game's yellow marker stands on the home dock beside it: the blue one keeps clear of it, a little off
  const off = Math.hypot((s.mk3.l + s.mk3.r) / 2 - moored.x, s.mk3.b - moored.y);
  assert.ok(off < 90, `the marker stands at the aircraft in the world: ${off} px off, ${JSON.stringify([s.mk3, s.mk, moored])}`);
  assert.ok(!s.mk || apart(s.mk, s.mk3), 'clear of the yellow marker');
  assert.ok(Math.hypot(entry.x - (await game.evaluate(() => window.SeaplaneSim.world.home.x)), 0) < 400, 'which is moored off the home dock, where the map showed it');
  assert.match(s.row[1], /^[23]\.\d km · \d{3}°$/);
  await game.screenshot(path.join(ARTIFACTS, 'chase-captain-desktop.png'));

  // 8 km away again: the aircraft goes back to being only the captain's place; the chase still goes on
  await game.evaluate(circleSouthOfHome, 8000);
  entry = await game.evaluate(playUntilLive, [false, 25]);
  assert.equal(entry.live, false, 'far again: no aircraft in the world');
  s = await view(game, 6400);
  assert.equal(s.chased, 'captain:c1');
  assert.ok(s.mk3, 'the marker is still there');
  assert.ok(Math.abs((s.mk3.l + s.mk3.r) / 2 - farFoot[0]) < 40, 'where it was from here before');
  assert.deepEqual(await game.evaluate(() => window.chaseEnds), [], 'the chase never ended');

  // a tap on its tick again drops it
  await game.page.mouse.click(s.marks['captain:c1'].x, s.marks['captain:c1'].y);
  await game.advance(0.25);
  s = await view(game);
  assert.equal(s.chased, null);
  assert.equal(s.mk3, null);
  assert.deepEqual(await game.evaluate(() => window.chaseEnds), ['dropped']);
  game.assertNoErrors();
});
