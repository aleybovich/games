// The buttons in the nav map's title bar that centre the map on a Coast Air captain (PLAN 71), on a phone held
// upright (390x844) with real touches (CDP Input.dispatchTouchEvent). The owner: "i see the big map now but i can't
// locate any of the two planes i have with captains". With test entries (sim.map.addAircraft with `shortcut`): no
// buttons with no captains; a row of their own under the bar on the default panel, in the bar of a wide one and of
// the large map; a tap centres the map on that captain and the map follows it, near and far, over a jump of its
// place; two fingers end it; the re-centre button and a second tap go back to the player's own aircraft; the panel's
// drag, grips, bar buttons and double tap still work; a captain off the map is a disc on the rim with its letter,
// and a tap on it chases it. And with the work game: a captain given an aircraft has a button and its mark and name
// on the map, two captains at one dock have their names one under the other.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from '../harness/game.mjs';

const ARTIFACTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'artifacts');
const UPRIGHT = { width: 390, height: 844 };
const SIDEWAYS = { width: 844, height: 390 };
const COMPANY_COLOR = '#3fe3bd';

let game;
let cdp;
before(async () => {
  game = await launchGame({ size: UPRIGHT, touch: true, scale: 2, storage: { 'ff.mapr': '1600', 'ff.map': 'true' } });
  cdp = await game.context.newCDPSession(game.page);
  await game.startTask('free', { seed: 1 });
  await game.evaluate(installCaptains, COMPANY_COLOR);
});
after(() => game && game.close());

/** Page side: test captains as the work game lists them (entries of sim.map.addAircraft with a button), none at first. */
function installCaptains(color) {
  /* global MAP, NAV_SC, CHASE, drawMap, mapView, tapNav, placeNav, toggleBigMap, recentreMapCamera, setMapRadius */
  const sim = window.SeaplaneSim, P = sim.plane.pos;
  const entry = (n, name, tag, model, dx, dz, over) => Object.assign({
    id: 'captain:c' + n, name, tag, model, type: model === 'seaeagle' ? 'Sea Eagle' : 'Beaver', registration: 'C-GFL' + 'ABC'[n - 1], color, shortcut: true,
    x: P.x + dx, z: P.z + dz, y: 0, headingDeg: 40, speedKt: 0, onWater: true, crashed: false, live: false, shown: true,
  }, over);
  window.__all = [
    entry(1, 'Jonas', 'J', 'beaver', 9000, -4000, { y: 350, speedKt: 95, onWater: false }),
    entry(2, 'Ragnhild', 'R', 'seaeagle', -5200, 2500),
    entry(3, 'Ingrid', 'I', 'beaver', 300, -250),
  ];
  window.__captains = [];
  window.setCaptains = n => { window.__captains = window.__all.slice(0, n); drawMap(); };
  sim.map.addAircraft(() => window.__captains);
  window.__leaks = [];
  for (const id of ['stickzone', 'thr', 'b-flaps', 'gl']) document.getElementById(id).addEventListener('pointerdown', () => window.__leaks.push(id));
  /** Redraws until the camera has come to rest (the glide to a captain, the glide back). */
  window.settleCamera = async () => {
    for (let i = 0; i < 80; i++) {
      drawMap();
      await new Promise(resolve => setTimeout(resolve, 40));
      const cam = MAP.cam;
      if (i > 2 && cam.offX === 0 && cam.offZ === 0 && cam.zoomTo === 0 && cam.easeStartMs < 0 && (cam.track == null || cam.trackSeen)) break;
    }
    drawMap();
  };
}

/* ---------- touch and page helpers ---------- */

const touchPoints = points => points.map(([x, y], id) => ({ x, y, id, radiusX: 12, radiusY: 12, force: 1 }));
const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: touchPoints(points) });
async function drag(from, to, steps = 8) {
  await touch('touchStart', [from]);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    await touch('touchMove', [[from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]]);
  }
  await touch('touchEnd', []);
}
const tap = point => drag(point, point, 1);
/** A touch 1 px wide: it stays where it is put (Chromium gives a wide touch near a button to the button). */
async function tapExact([x, y], times = 1) {
  const point = { x, y, id: 0, radiusX: 1, radiusY: 1, force: 1 };
  for (let i = 0; i < times; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
}

const rectOf = selector => game.evaluate(sel => {
  const r = document.querySelector(sel).getBoundingClientRect();
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
}, selector);
const middle = r => [r.cx, r.cy];
const setCaptains = n => game.evaluate(n => window.setCaptains(n), n);
const settle = () => game.evaluate(() => window.settleCamera());

/** The buttons, the panel and the camera as they are now. */
const state = () => game.evaluate(() => {
  drawMap();
  const box = el => {
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
  };
  const sim = window.SeaplaneSim, cam = MAP.cam, el = NAV_SC.el;
  const shown = text => !!text && getComputedStyle(text).display !== 'none';
  return {
    hidden: el.hidden, row: NAV_SC.row, full: NAV_SC.full, inBar: el.parentElement.id === 'nav-h', scr: document.getElementById('nav').classList.contains('scr'),
    buttons: [...el.querySelectorAll('.nav-sb')].map(b => ({
      id: b.dataset.id, box: box(b), pressed: b.getAttribute('aria-pressed'), label: b.getAttribute('aria-label'), chased: b.classList.contains('ch'),
      away: b.classList.contains('away'), text: shown(b.querySelector('.f')) ? b.querySelector('.f').textContent : b.querySelector('.s').textContent,
      icon: !!b.querySelector('svg path[d^="M"]'), color: getComputedStyle(b.querySelector('svg')).fill,
    })),
    nav: box(document.getElementById('nav')), bar: box(document.getElementById('nav-h')), map: box(MAP.cv),
    bars: ['nav-out', 'nav-in', 'nav-big', 'nav-x'].map(id => box(document.getElementById(id))),
    track: cam.track, follow: cam.follow, cx: cam.cx, cz: cam.cz, radiusM: cam.radiusM, rot: cam.rot,
    recentre: !document.getElementById('nav-rc').hidden, big: MAP.big, on: MAP.on,
    plane: [sim.plane.pos.x, sim.plane.pos.z], chased: sim.map.chasedId(), leaks: window.__leaks.slice(), screen: [innerWidth, innerHeight],
    captains: window.__captains.map(c => ({ id: c.id, x: c.x, z: c.z })),
  };
});
const buttonOf = (s, n) => s.buttons.find(b => b.id === 'captain:c' + n);

/** The panel at its default place and size, the map on the player's aircraft at 1600 m, no finger down, no chase. */
async function resetPanel() {
  await touch('touchEnd', []).catch(() => {});
  await game.evaluate(() => {
    if (MAP.big) toggleBigMap();
    MAP.pos = null;
    MAP.sizes = null;
    localStorage.removeItem('ff.mappos');
    localStorage.removeItem('ff.mapsize');
    MAP.cam.follow = false;
    recentreMapCamera(MAP.cam, 0, false);
    setMapRadius(1600);
    window.SeaplaneSim.map.chase(null);
    placeNav();
    drawMap();
    window.__leaks.length = 0;
  });
}

/* ---------- the buttons ---------- */

test('no captains: no buttons, and the panel is as it always was', async () => {
  await resetPanel();
  await setCaptains(0);
  const s = await state();
  assert.equal(s.hidden, true);
  assert.deepEqual(s.buttons, []);
  assert.equal(s.scr, false);
  assert.equal(s.nav.width, 168, 'the default panel of a phone held upright');
  assert.equal(s.map.height, 120);
  assert.ok(s.nav.height < 170, `no row: ${s.nav.height}`);
});

test('the default panel has no room in its bar: the buttons take a row of their own under it; the panel is no wider', async () => {
  await resetPanel();
  await setCaptains(0);
  const none = await state();
  await setCaptains(3);
  const s = await state();
  assert.equal(s.hidden, false);
  assert.deepEqual(s.buttons.map(b => [b.id, b.text]), [['captain:c1', 'J'], ['captain:c2', 'R'], ['captain:c3', 'I']], 'one button a captain, with its letter');
  assert.ok(s.buttons.every(b => b.icon), 'each with the outline of its aircraft');
  assert.ok(s.buttons.every(b => b.color === 'rgb(63, 227, 189)'), `in the company colour: ${s.buttons.map(b => b.color)}`);
  assert.deepEqual([s.row, s.inBar, s.scr], [true, false, true], 'in their row');
  assert.equal(s.nav.width, none.nav.width, 'the panel is as wide as before');
  assert.equal(s.map.height, none.map.height, 'the map is as high as before');
  const taller = s.nav.height - none.nav.height;
  assert.ok(taller >= 30 && taller <= 40, `the panel is taller by the row: ${taller}`);
  for (const b of s.buttons) {
    assert.ok(b.box.top >= s.bar.bottom && b.box.bottom <= s.map.top, 'between the bar and the map');
    assert.ok(b.box.left >= s.nav.left && b.box.right <= s.nav.right, 'inside the panel');
    assert.ok(b.box.height >= 28 && b.box.width >= 36, `a button's size: ${b.box.width}x${b.box.height}`);
  }
  assert.ok(s.nav.bottom <= s.screen[1] && s.nav.left >= 0, 'the panel is on the screen');
  // a finger: each takes a touch 40 px high
  const reach = await game.evaluate(() => [...NAV_SC.el.querySelectorAll('.nav-sb')].map(b => {
    const r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    const hit = dy => { const el = document.elementFromPoint(x, y + dy); return !!el && (el === b || b.contains(el)); };
    return { up: hit(-19.5), down: hit(19.5), farUp: hit(-24), farDown: hit(24) };
  }));
  for (const r of reach) assert.deepEqual(r, { up: true, down: true, farUp: false, farDown: false }, 'a touch target 40 px high, and no more');
  await game.screenshot(path.join(ARTIFACTS, 'nav-map-captains-default-upright.png'));
  // one captain: its whole name fits the row
  await setCaptains(1);
  const one = await state();
  assert.deepEqual(one.buttons.map(b => b.text), ['Jonas']);
  assert.equal(one.row, true);
});

test('a tap on a captain\'s button centres the map on that captain, far away, and the map follows it', async () => {
  await resetPanel();
  await setCaptains(3);
  const before = await state();
  assert.deepEqual([before.follow, before.track, before.recentre], [true, null, false]);
  await tap(middle(buttonOf(before, 2).box));
  const first = await state();
  assert.equal(first.track, 'captain:c2', 'the tap reached the button');
  await settle();
  let s = await state();
  const ragnhild = s.captains[1];
  assert.ok(Math.hypot(ragnhild.x - s.plane[0], ragnhild.z - s.plane[1]) > 5000, 'she is 5.8 km away: off the map before');
  assert.ok(Math.hypot(s.cx - ragnhild.x, s.cz - ragnhild.z) < 1, `the map is centred on her: ${s.cx}, ${s.cz}`);
  assert.deepEqual([s.follow, s.track], [false, 'captain:c2']);
  assert.deepEqual(s.buttons.map(b => b.pressed), ['false', 'true', 'false'], 'her button shows that she is followed');
  assert.match(buttonOf(s, 2).label, /^The map follows Ragnhild \(Sea Eagle C-GFLB\)\. Press to go back to your aircraft$/);
  assert.match(buttonOf(s, 1).label, /^Show Jonas \(Beaver C-GFLA\) on the map$/);
  assert.equal(s.recentre, true, 'the re-centre button shows: the way back to the own aircraft');
  assert.equal(s.radiusM, 1600, 'the zoom is the pilot\'s');
  assert.equal(s.chased, null, 'looking at a captain is no chase');
  assert.deepEqual(s.leaks, [], 'the touch did not reach the flight controls');
  // she moves: the map goes with her
  await game.evaluate(() => { window.__captains[1].x += 30; window.__captains[1].z -= 12; });
  s = await state();
  assert.ok(Math.hypot(s.cx - (ragnhild.x + 30), s.cz - (ragnhild.z - 12)) < 1e-6, 'the map follows her');
  // her aircraft comes into the world 2 km from where its track had it: the map glides there, it does not jump
  await game.evaluate(() => { window.__captains[1].x += 1500; window.__captains[1].z += 1400; window.__captains[1].live = true; });
  const jumped = await state();
  assert.ok(Math.hypot(jumped.cx - s.cx, jumped.cz - s.cz) < 1500, `no jump of 2 km in one redraw: ${Math.hypot(jumped.cx - s.cx, jumped.cz - s.cz)}`);
  await settle();
  s = await state();
  assert.ok(Math.hypot(s.cx - (ragnhild.x + 1530), s.cz - (ragnhild.z + 1388)) < 1, 'and is on her again');
  await game.screenshot(path.join(ARTIFACTS, 'nav-map-captains-followed-upright.png'));
  // another captain's button moves the map there
  await tap(middle(buttonOf(s, 1).box));
  await settle();
  s = await state();
  assert.equal(s.track, 'captain:c1');
  assert.ok(Math.hypot(s.cx - s.captains[0].x, s.cz - s.captains[0].z) < 1);
  assert.deepEqual(s.buttons.map(b => b.pressed), ['true', 'false', 'false']);
});

test('two fingers on the map end the following: the map stays where they put it', async () => {
  await resetPanel();
  await setCaptains(3);
  let s = await state();
  await tap(middle(buttonOf(s, 2).box));
  await settle();
  s = await state();
  assert.equal(s.track, 'captain:c2');
  const a = [s.map.cx - 30, s.map.cy - 10], b = [s.map.cx + 30, s.map.cy - 10];
  await touch('touchStart', [a]);
  await touch('touchStart', [a, b]);
  for (let i = 1; i <= 6; i++) await touch('touchMove', [[a[0], a[1] + 5 * i], [b[0], b[1] + 5 * i]]);
  await touch('touchEnd', []);
  const panned = await state();
  assert.deepEqual([panned.track, panned.follow], [null, false], 'neither the captain nor the own aircraft: where the fingers put it');
  assert.ok(Math.hypot(panned.cx - s.cx, panned.cz - s.cz) > 200, 'the map moved with the fingers');
  assert.deepEqual(panned.buttons.map(b => b.pressed), ['false', 'false', 'false']);
  assert.equal(panned.recentre, true);
  // the captain moves on: the map stays
  await game.evaluate(() => { window.__captains[1].x += 400; });
  const later = await state();
  assert.deepEqual([later.cx, later.cz], [panned.cx, panned.cz]);
  assert.deepEqual(later.leaks, []);
});

test('the re-centre button goes back to the player\'s own aircraft; so does a second tap on the button of the captain followed', async () => {
  await resetPanel();
  await setCaptains(3);
  let s = await state();
  await tap(middle(buttonOf(s, 2).box));
  await settle();
  await tap(middle(await rectOf('#nav-rc')));
  await settle();
  s = await state();
  assert.deepEqual([s.follow, s.track, s.recentre], [true, null, false], 're-centre: the own aircraft');
  assert.ok(Math.hypot(s.cx - s.plane[0], s.cz - s.plane[1]) < 1);
  assert.deepEqual(s.buttons.map(b => b.pressed), ['false', 'false', 'false']);
  // the button is a switch
  await tap(middle(buttonOf(s, 3).box));
  await settle();
  s = await state();
  assert.equal(s.track, 'captain:c3');
  await tap(middle(buttonOf(s, 3).box));
  await settle();
  s = await state();
  assert.deepEqual([s.follow, s.track], [true, null], 'a second tap: back to the own aircraft');
  assert.ok(Math.hypot(s.cx - s.plane[0], s.cz - s.plane[1]) < 1);
});

test('the zoom at the start: from the widest map it comes in, from the closest it goes out; the - and + buttons keep the following', async () => {
  await resetPanel();
  await setCaptains(3);
  await game.evaluate(() => setMapRadius(6400));
  let s = await state();
  await tap(middle(buttonOf(s, 2).box));
  await settle();
  s = await state();
  assert.equal(s.radiusM, 3200, 'from 6400 m: 3200 m');
  assert.equal(await game.evaluate(() => JSON.parse(localStorage.getItem('ff.mapr'))), 3200, 'kept like any zoom');
  await tap(middle(s.bars[1])); // +
  await tap(middle(s.bars[1]));
  s = await state();
  assert.deepEqual([s.radiusM, s.track], [800, 'captain:c2'], 'the + button zooms and the map still follows her');
  await tap(middle(s.bars[0])); // -
  s = await state();
  assert.deepEqual([s.radiusM, s.track], [1600, 'captain:c2']);
  await tap(middle(buttonOf(s, 2).box)); // back to the own aircraft
  await game.evaluate(() => setMapRadius(75));
  s = await state();
  await tap(middle(buttonOf(s, 1).box));
  await settle();
  s = await state();
  assert.deepEqual([s.radiusM, s.track], [400, 'captain:c1'], 'from 75 m: 400 m');
});

test('a captain with no place for a moment: its button is dim, the map waits and goes there when the place is known', async () => {
  await resetPanel();
  await setCaptains(3);
  await game.evaluate(() => { window.__captains[2].shown = false; });
  let s = await state();
  assert.deepEqual(s.buttons.map(b => b.away), [false, false, true]);
  await tap(middle(buttonOf(s, 3).box));
  await settle();
  s = await state();
  assert.equal(s.track, 'captain:c3');
  assert.ok(Math.hypot(s.cx - s.plane[0], s.cz - s.plane[1]) < 1, 'the map waits where it was');
  await game.evaluate(() => { window.__captains[2].shown = true; });
  await settle();
  s = await state();
  assert.ok(Math.hypot(s.cx - s.captains[2].x, s.cz - s.captains[2].z) < 1, 'and goes to the captain');
  assert.deepEqual(s.buttons.map(b => b.away), [false, false, false]);
});

test('a captain taken off while the map follows it: its button goes, and the map goes back to the player\'s aircraft', async () => {
  await resetPanel();
  await setCaptains(3);
  let s = await state();
  await tap(middle(buttonOf(s, 3).box));
  await settle();
  await setCaptains(2);
  await settle();
  s = await state();
  assert.deepEqual(s.buttons.map(b => b.id), ['captain:c1', 'captain:c2']);
  assert.deepEqual([s.follow, s.track], [true, null]);
  assert.ok(Math.hypot(s.cx - s.plane[0], s.cz - s.plane[1]) < 1);
  // the flight ends (a new one begins): the map is the own aircraft's again
  await tap(middle(buttonOf(s, 1).box));
  await settle();
  await game.evaluate(() => window.SeaplaneSim.emit('reset', {}));
  s = await state();
  assert.deepEqual([s.follow, s.track], [true, null]);
});

/* ---------- the panel still works ---------- */

test('one finger on a captain\'s button that moves is a drag of the panel and presses nothing; the row moves the panel too', async () => {
  await resetPanel();
  await setCaptains(3);
  const before = await state();
  const from = middle(buttonOf(before, 2).box);
  await drag(from, [from[0] - 60, from[1] + 90]);
  let s = await state();
  assert.equal(s.track, null, 'the button was not pressed');
  assert.ok(Math.abs(s.nav.left - (before.nav.left - 60)) < 2 && Math.abs(s.nav.top - (before.nav.top + 90)) < 2, `the panel moved with the finger: ${s.nav.left}, ${s.nav.top}`);
  assert.equal(s.nav.width, before.nav.width);
  // by the free part of the row
  const free = [s.buttons[2].box.right + 12, s.buttons[2].box.cy];
  await drag(free, [free[0] + 20, free[1] - 40]);
  const moved = await state();
  assert.ok(Math.abs(moved.nav.left - (s.nav.left + 20)) < 2 && Math.abs(moved.nav.top - (s.nav.top - 40)) < 2, 'the row moves the panel');
  assert.equal(moved.track, null);
  assert.deepEqual(moved.leaks, []);
  // a tap on the button still presses it, after the drags
  await tap(middle(buttonOf(moved, 1).box));
  s = await state();
  assert.equal(s.track, 'captain:c1');
});

test('the bar\'s four buttons, the double tap and the grips work with the captains\' buttons there', async () => {
  await resetPanel();
  await setCaptains(3);
  let s = await state();
  await tap(middle(s.bars[0])); // -
  assert.equal((await state()).radiusM, 3200, 'zoom out');
  await tap(middle(s.bars[1])); // +
  assert.equal((await state()).radiusM, 1600, 'zoom in');
  // the lower-left grip makes the panel wider: wide enough, the buttons move into the bar and the row goes
  const grip = await rectOf('.nav-rs.bl');
  await drag([grip.left + 14, grip.bottom - 14], [grip.left + 14 - 150, grip.bottom - 14 + 60]);
  s = await state();
  assert.ok(Math.abs(s.nav.width - 318) < 3, `the panel is 150 px wider: ${s.nav.width}`);
  assert.deepEqual([s.row, s.inBar, s.scr], [false, true, false], 'the buttons are in the bar now');
  for (const b of s.buttons) {
    assert.ok(b.box.top >= s.bar.top - 1 && b.box.bottom <= s.bar.bottom + 1, 'in the bar');
    assert.ok(b.box.right <= s.bars[0].left - 4, 'left of the zoom buttons');
    assert.equal(b.box.height, 28, 'as high as the bar\'s own buttons');
  }
  const reach = await game.evaluate(() => [...NAV_SC.el.querySelectorAll('.nav-sb')].map(b => {
    const r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    const hit = dy => { const el = document.elementFromPoint(x, y + dy); return !!el && (el === b || b.contains(el)); };
    return hit(-19.5) && hit(19.5);
  }));
  assert.deepEqual(reach, [true, true, true], 'in the bar a button takes a touch 40 px high too');
  await game.screenshot(path.join(ARTIFACTS, 'nav-map-captains-wide-upright.png'));
  // narrower again by the same grip: back in their row; never narrower than the bar's own parts
  const grip2 = await rectOf('.nav-rs.bl');
  await drag([grip2.left + 14, grip2.bottom - 14], [grip2.left + 14 + 300, grip2.bottom - 14]);
  s = await state();
  assert.equal(s.nav.width, 168, 'the smallest width is the bar\'s, as with no captains');
  assert.deepEqual([s.row, s.scr], [true, true]);
  // the large map: the buttons are in its bar; pressed again, the pilot's own size is back
  await tap(middle(s.bars[2]));
  s = await state();
  assert.equal(s.big, true);
  assert.deepEqual([s.row, s.inBar], [false, true], 'the large map has room in its bar');
  assert.ok(s.nav.width > 370 && s.nav.height > 800, `it fills the screen: ${s.nav.width}x${s.nav.height}`);
  assert.ok(s.buttons.every(b => b.box.bottom <= s.bar.bottom + 1 && b.box.right <= s.bars[0].left - 4));
  await tap(middle(buttonOf(s, 2).box));
  await settle();
  s = await state();
  assert.equal(s.track, 'captain:c2', 'a tap on a button in the large map\'s bar');
  await game.screenshot(path.join(ARTIFACTS, 'nav-map-captains-large-upright.png'));
  await setCaptains(2);
  s = await state();
  assert.deepEqual(s.buttons.map(b => b.text), ['Jonas', 'Ragnhild'], 'two captains: the bar has room for their names');
  assert.equal(s.row, false);
  await setCaptains(3);
  await tap(middle(s.bars[2]));
  s = await state();
  assert.equal(s.big, false);
  assert.equal(s.row, true);
  // a double tap on the bar's free part (its grip mark) puts the panel back
  const mark = await rectOf('#nav-h .lbl');
  await tapExact(middle(mark), 2);
  s = await state();
  assert.deepEqual([s.nav.width, s.map.height], [168, 120], 'the default size is back');
  assert.equal(await game.evaluate(() => localStorage.getItem('ff.mapsize')), 'null');
  // the x hides the map; MAP shows it again with the buttons
  await tap(middle(s.bars[3]));
  assert.equal((await game.evaluate(() => MAP.on)), false);
  await game.evaluate(() => document.getElementById('b-map').click());
  s = await state();
  assert.equal(s.on, true);
  assert.equal(s.buttons.length, 3);
  assert.deepEqual(s.leaks, []);
});

test('a phone held sideways: the row takes its height from the map, the panel does not grow down', async () => {
  await resetPanel();
  await setCaptains(0);
  await game.setSize(SIDEWAYS);
  await game.evaluate(() => window.dispatchEvent(new Event('resize')));
  const none = await state();
  await setCaptains(3);
  let s = await state();
  assert.equal(s.row, true, 'the default panel is narrow here too');
  assert.ok(Math.abs(s.nav.bottom - none.nav.bottom) <= 1, `the panel ends where it did: ${none.nav.bottom} -> ${s.nav.bottom}`);
  assert.ok(s.map.height >= 96 && s.map.height < none.map.height, `the map gave the row its height: ${none.map.height} -> ${s.map.height}`);
  await game.screenshot(path.join(ARTIFACTS, 'nav-map-captains-default-sideways.png'));
  await game.evaluate(() => document.getElementById('nav-big').click());
  s = await state();
  assert.deepEqual([s.row, s.inBar, s.full], [false, true, true], 'the large map sideways: in the bar, with the names');
  assert.deepEqual(s.buttons.map(b => b.text), ['Jonas', 'Ragnhild', 'Ingrid']);
  await game.screenshot(path.join(ARTIFACTS, 'nav-map-captains-large-sideways.png'));
  await game.evaluate(() => document.getElementById('nav-big').click());
  await setCaptains(0);
  s = await state();
  assert.ok(Math.abs(s.map.height - none.map.height) <= 1, 'with no captains the map has its height back');
  await game.setSize(UPRIGHT);
  await game.evaluate(() => window.dispatchEvent(new Event('resize')));
});

/* ---------- a captain off the map ---------- */

test('a captain off the map is a disc on the rim with its letter; two that lie the same way stand apart; a tap on one chases it', async () => {
  await resetPanel();
  await setCaptains(3);
  // Ingrid goes where Ragnhild is: two captains at one far dock
  await game.evaluate(() => { window.__captains[2].x = window.__captains[1].x + 5; window.__captains[2].z = window.__captains[1].z; });
  const marks = await game.evaluate(() => {
    drawMap();
    const r = MAP.cv.getBoundingClientRect(), out = {};
    for (let i = 0; i < CHASE.n; i++) out[CHASE.ids[i]] = { x: CHASE.spots[4 * i], y: CHASE.spots[4 * i + 1], rim: CHASE.spots[4 * i + 2], cx: r.left + CHASE.spots[4 * i], cy: r.top + CHASE.spots[4 * i + 1], w: r.width, h: r.height };
    return out;
  });
  for (const id of ['captain:c1', 'captain:c2', 'captain:c3']) {
    const m = marks[id];
    assert.equal(m.rim, 1, `${id} is off the map: on the rim`);
    assert.ok(m.x >= 12 && m.x <= m.w - 12 && m.y >= 12 && m.y <= m.h - 12, `${id}: the whole disc is on the map: ${m.x}, ${m.y}`);
  }
  const apart = Math.hypot(marks['captain:c2'].x - marks['captain:c3'].x, marks['captain:c2'].y - marks['captain:c3'].y);
  assert.ok(apart >= 17, `the two discs stand apart: ${apart}`);
  // the disc is drawn: dark inside, ringed in the company colour
  const pixels = await game.evaluate(([x, y]) => {
    const u = mapView.unit, read = (dx, dy) => [...MAP.g.getImageData(Math.round((x + dx) * u), Math.round((y + dy) * u), 1, 1).data];
    return { ring: [read(8.5, 0), read(-8.5, 0), read(0, 8.5), read(0, -8.5)], inside: read(-5.5, -4) };
  }, [marks['captain:c1'].x, marks['captain:c1'].y]);
  assert.ok(pixels.ring.filter(([r, g, b]) => g > 180 && b > 140 && r < 130).length >= 3, `ringed in sea green: ${JSON.stringify(pixels.ring)}`);
  assert.ok(pixels.inside[0] < 40 && pixels.inside[1] < 50, `dark inside: ${pixels.inside}`);
  // a finger on a disc picks that captain for the chase (PLAN 67), each of the two at one place its own
  await tap([marks['captain:c3'].cx, marks['captain:c3'].cy]);
  let s = await state();
  assert.equal(s.chased, 'captain:c3');
  assert.deepEqual(s.buttons.map(b => b.chased), [false, false, true], 'its button shows the chase');
  await tap([marks['captain:c2'].cx, marks['captain:c2'].cy]);
  s = await state();
  assert.equal(s.chased, 'captain:c2');
  assert.equal(s.track, null, 'a chase does not move the map');
  await game.screenshot(path.join(ARTIFACTS, 'nav-map-captains-rim-upright.png'));
  await game.evaluate(() => window.SeaplaneSim.map.chase(null));
  // the map follows Ragnhild: the re-centre button shows in the map's top left corner, and the disc of a captain
  // that lies that way stands beside the button, not under it
  s = await state();
  await tap(middle(buttonOf(s, 2).box));
  await settle();
  const corner = await game.evaluate(() => {
    const c = window.__captains;
    // up and to the left of her on the map, whatever way the map is turned
    const rot = MAP.cam.rot, cs = Math.cos(rot), sn = Math.sin(rot), far = 6000;
    c[0].x = c[1].x + (-cs + sn) * far; c[0].z = c[1].z + (-sn - cs) * far;
    drawMap(); drawMap();
    const i = CHASE.ids.indexOf('captain:c1'), map = MAP.cv.getBoundingClientRect(), b = document.getElementById('nav-rc').getBoundingClientRect();
    return { x: CHASE.spots[4 * i], y: CHASE.spots[4 * i + 1], rim: CHASE.spots[4 * i + 2], right: b.right - map.left, bottom: b.bottom - map.top, shown: !document.getElementById('nav-rc').hidden };
  });
  assert.equal(corner.shown, true);
  assert.equal(corner.rim, 1);
  assert.ok(corner.x < 70 && corner.y < 70, `the captain lies toward the corner: ${corner.x}, ${corner.y}`);
  assert.ok(corner.x >= corner.right + 10 || corner.y >= corner.bottom + 10, `its disc is clear of the button (${corner.right} x ${corner.bottom}): ${corner.x}, ${corner.y}`);
});

test('no unexpected errors were logged', () => game.assertNoErrors());

/* ---------- the work game: real captains ---------- */

test('the work game: a captain given an aircraft has a button with its letter, its mark and its name on the map; two at one dock have their names one under the other', async () => {
  const sites = JSON.stringify({ v: 1, sites: { '1,-1': { discovered: true, discoveredAt: 1000 } } });
  const work = await launchGame({ size: UPRIGHT, touch: true, scale: 2, storage: { 'ff.mapr': '400', 'ff.map': 'true', 'ff.career': sites } });
  try {
    await work.startTask('career', { seed: 7 });
    await work.advance(2.5);
    const read = () => work.evaluate(() => {
      drawMap();
      const sim = window.SeaplaneSim;
      return {
        buttons: [...NAV_SC.el.querySelectorAll('.nav-sb')].map(b => ({ id: b.dataset.id, tag: b.querySelector('.s').textContent, name: b.querySelector('.f').textContent, label: b.getAttribute('aria-label') })),
        hidden: NAV_SC.el.hidden,
        list: sim.map.aircraftShortcuts().map(a => ({ ...a })),
        captains: sim.service('career').company().captains.map(c => ({ id: c.id, name: c.name })),
      };
    });
    let s = await read();
    assert.equal(s.hidden, true, 'no captains: no buttons');
    const names = await work.evaluate(async () => {
      const sim = window.SeaplaneSim, career = sim.service('career');
      await career.whenLoaded();
      career.earn(400000, 'test');
      career.buy('beaver');
      career.buy('seaeagle');
      // the Sea Eagle bought last is flown: the first Beaver and the second are spare
      const free = career.freeAircraft().map(a => a.id);
      return free.map(id => career.assign(id));
    });
    assert.deepEqual(names, [null, null], 'two spare aircraft have captains');
    s = await read();
    assert.equal(s.captains.length, 2);
    assert.deepEqual(s.buttons.map(b => b.id), ['captain:c1', 'captain:c2']);
    assert.deepEqual(s.buttons.map(b => b.name), s.captains.map(c => c.name), 'their names');
    for (const [i, b] of s.buttons.entries()) {
      assert.ok(b.tag.length >= 1 && s.captains[i].name.startsWith(b.tag), `the letter is the name's: ${b.tag}`);
      assert.match(b.label, new RegExp('^Show ' + s.captains[i].name + ' \\(Beaver C-G[A-Z]{3}\\) on the map$'));
    }
    assert.notEqual(s.buttons[0].tag.toLowerCase(), s.buttons[1].tag.toLowerCase(), 'the letters differ');
    assert.ok(s.list.every(a => a.placed && a.model === 'beaver' && a.color === '#3fe3bd'));
    // both wait at the home dock: the map on one of them shows both names, one under the other
    await work.evaluate(() => { /* global tapMapShortcut */ tapMapShortcut('captain:c1'); });
    await work.evaluate(async () => {
      for (let i = 0; i < 60; i++) { drawMap(); await new Promise(r => setTimeout(r, 40)); if (i > 3 && MAP.cam.offX === 0 && MAP.cam.trackSeen && MAP.pending.size === 0) break; }
      drawMap();
    });
    const plates = await work.evaluate(() => {
      // the plates' bars: runs of the company colour, 2.5 px wide and a plate high, left of each name
      const u = mapView.unit, W = MAP.cv.width, H = MAP.cv.height, d = MAP.g.getImageData(0, 0, W, H).data;
      const green = (x, y) => { const k = 4 * (y * W + x); return d[k] > 40 && d[k] < 90 && d[k + 1] > 210 && d[k + 2] > 170 && d[k + 2] < 205; };
      const bars = [];
      for (let x = 0; x < W - 4; x++) {
        let run = 0;
        for (let y = 0; y <= H; y++) {
          const on = y < H && green(x, y) && green(x + 3, y);
          if (on) { run++; continue; }
          if (run >= 12 * u && run <= 22 * u && !(x > 0 && green(x - 1, y - 2))) bars.push({ x: x / u, y0: (y - run) / u, y1: y / u });
          run = 0;
        }
      }
      return { bars, cam: [MAP.cam.cx, MAP.cam.cz], track: MAP.cam.track, size: [W / u, H / u] };
    });
    assert.equal(plates.track, 'captain:c1');
    assert.equal(plates.bars.length, 2, `two name plates: ${JSON.stringify(plates.bars)}`);
    const [first, second] = plates.bars.sort((a, b) => a.y0 - b.y0);
    assert.ok(second.y0 >= first.y1 + 1, `one under the other, not over each other: ${JSON.stringify(plates.bars)}`);
    assert.ok(Math.abs(first.x - second.x) < 30, 'in one column');
    await work.screenshot(path.join(ARTIFACTS, 'nav-map-captains-two-at-dock.png'));
    // a captain taken off: its button goes
    await work.evaluate(() => { const career = window.SeaplaneSim.service('career'); career.takeBack(career.company().captains[0].id); });
    s = await read();
    assert.equal(s.buttons.length, 1);
    work.assertNoErrors();
  } finally {
    await work.close();
  }
});
