// "Navigate here" (PLAN 73, ARCHITECTURE 4.9 and 4.18): with no job aboard a dock tapped on the nav map shows its name,
// how far and which way, and a button; pressed, the green mark (on the HUD and on the map) leads there instead of the
// yellow one to the nearest dock; a tap on the dock again offers to stop. It ends at that dock's berth and when a job is
// taken; with a job aboard the lines say why there is no button. It is saved with the journey. On a desktop with the
// mouse, on a phone with real touches: the large map closes when the button is pressed, and the panel with a dock's
// lines stays off the flaps.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';

const GREEN = '#4dff6e';
const SETTLE_S = 2.5;
const ALT_M = 250;
let desktop;
let phone;
before(async () => {
  const storage = { 'ff.mapr': '3200', 'ff.map': 'true' };
  desktop = await launchGame({ size: 'hd', storage });
  phone = await launchGame({ size: { width: 390, height: 844 }, touch: true, storage });
  for (const game of [desktop, phone]) {
    await game.startTask('career', { seed: 3 });
    await game.advance(1);
  }
});
after(async () => {
  for (const game of [desktop, phone]) if (game) await game.close();
});

/** Page side: level over home, held there by a pilot. */
function fly(heightM) {
  const sim = window.SeaplaneSim;
  const home = sim.world.home;
  sim.debug.reset({ x: home.x, z: home.z, headingDeg: 25, y: heightM, speed: 48 });
  sim.debug.setPilot((dt, plane) => ({
    pitch: Math.max(-0.4, Math.min(0.4, ((heightM - plane.pos.y) * 0.1 - plane.vs) * 0.12 + 0.05)), roll: -plane.bank * 1.5, yaw: 0, throttle: 0.7, flaps: 0,
  }));
}

/** Page side: the map drawn afresh, and where dock `id` is on it (client px). */
function dockOnMap(id) {
  /* global MAP, mapView, drawMap, recentreMapCamera */
  MAP.cam.follow = false;
  recentreMapCamera(MAP.cam, 0, false);
  drawMap();
  const place = window.SeaplaneSim.map.readPlaces().find(p => p.id === id);
  const r = MAP.cv.getBoundingClientRect();
  const q = mapView.project(place.x, place.z);
  return { x: r.left + q[0] / mapView.unit, y: r.top + q[1] / mapView.unit, name: place.name, inside: mapView.inside(q, 0) };
}

/** Page side: a dock on the map now, more than a kilometre away and apart from every other (its id). */
function pickable() {
  drawMap();
  const sim = window.SeaplaneSim;
  const P = sim.plane.pos;
  const at = p => mapView.project(p.x, p.z).map(v => v / mapView.unit);
  const all = sim.map.readPlaces();
  const good = all.filter(p => mapView.inside(mapView.project(p.x, p.z), 12 * mapView.unit) && Math.hypot(p.x - P.x, p.z - P.z) > 1000
    && all.every(o => o === p || Math.hypot(at(o)[0] - at(p)[0], at(o)[1] - at(p)[1]) > 24));
  return good.length ? good[0].id : null;
}

/** Page side: what the pilot sees. */
function seen() {
  const sim = window.SeaplaneSim;
  const el = id => document.getElementById(id);
  const box = id => (r => ({ l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }))(el(id).getBoundingClientRect());
  const shown = id => !!el(id).getClientRects().length;
  return {
    row: shown('nav-pl') ? { name: el('nav-pl-n').textContent, where: el('nav-pl-w').textContent, note: shown('nav-pl-s') ? el('nav-pl-s').textContent : null,
      button: shown('nav-pl-a') ? el('nav-pl-a').textContent : null } : null,
    target: sim.map.target(), objective: el('obj-t').textContent + ' | ' + el('obj-s').textContent,
    color: getComputedStyle(el('mk')).getPropertyValue('--nav').trim(), marker: shown('mk'),
    course: sim.service('career').course(), big: MAP.big, nav: box('nav'), flaps: box('b-flaps'), button: box('nav-pl-a'), map: box('nav-c'),
    action: el('b-act').hidden ? null : el('b-act-l').textContent, saved: JSON.parse(localStorage.getItem('ff.career')).work.course,
  };
}

const look = async game => {
  await game.evaluate(() => window.SeaplaneSim.debug.renderFrames(2));
  return game.evaluate(seen);
};
const clickDock = async id => {
  const at = await desktop.evaluate(dockOnMap, id);
  await desktop.page.mouse.click(at.x, at.y);
  return at;
};

let dockId;

test('desktop: a click on a dock shows its lines; Navigate here puts the green mark on it', async () => {
  await desktop.evaluate(fly, ALT_M);
  await desktop.advance(3);
  let s = await look(desktop);
  assert.equal(s.row, null);
  assert.equal(s.target.label, 'Home dock', 'the yellow mark to the nearest dock known');
  dockId = await desktop.evaluate(pickable);
  const at = await clickDock(dockId);
  s = await look(desktop);
  assert.equal(s.row.name, at.name);
  assert.match(s.row.where, /^\d\.\d km · \d{3}°$/);
  assert.equal(s.row.button, 'Navigate here');
  assert.equal(s.course, null, 'picking a dock is only a look at it');
  await desktop.page.click('#nav-pl-a');
  await desktop.advance(0.5);
  s = await look(desktop);
  assert.equal(s.row, null);
  assert.equal(s.target.label, at.name);
  assert.equal(s.target.kind, 'picked');
  assert.ok(s.marker);
  assert.equal(s.color, GREEN);
  assert.equal(s.objective.split(' | ')[0], at.name);
  assert.match(s.objective, /green mark/);
  assert.equal(s.saved.id, dockId);
});

test('desktop: the dock again offers to stop; a click on open water and the x only close the lines', async () => {
  await clickDock(dockId);
  assert.equal((await look(desktop)).row.button, 'Stop navigating');
  await desktop.page.click('#nav-pl-x');
  let s = await look(desktop);
  assert.equal(s.row, null);
  assert.equal(s.course.id, dockId);
  await clickDock(dockId);
  await clickDock(dockId);
  assert.equal((await look(desktop)).row, null, 'the same dock again closes them');
  await clickDock(dockId);
  await desktop.page.click('#nav-pl-a');
  await desktop.advance(0.5);
  s = await look(desktop);
  assert.equal(s.course, null);
  assert.equal(s.target.label, 'Home dock');
  assert.notEqual(s.color, GREEN);
});

test('desktop: it is there after a reload, and ends at its berth', async () => {
  await desktop.evaluate(id => window.SeaplaneSim.map.pickPlace(id), dockId);
  await desktop.page.click('#nav-pl-a');
  await desktop.reload();
  await desktop.startTask('career', { seed: 3 });
  await desktop.advance(0.5);
  assert.equal((await look(desktop)).target.kind, 'picked');
  await desktop.evaluate(async id => {
    const sim = window.SeaplaneSim;
    const [cx, cz] = id.split(',').map(Number);
    const cabin = await sim.world.cabinInChunk(cx, cz);
    sim.debug.setPilot(null);
    sim.debug.reset({ x: cabin.berthX, z: cabin.berthZ, headingDeg: (cabin.approachHeadingDeg + 180) % 360 });
  }, dockId);
  await desktop.advance(SETTLE_S);
  const s = await look(desktop);
  assert.equal(s.course, null);
  assert.equal(s.target, null);
  assert.equal(s.action, 'BOARD');
  await desktop.evaluate(id => window.SeaplaneSim.map.pickPlace(id), dockId);
  const here = await look(desktop);
  assert.match(here.row.note, /here/);
  assert.equal(here.row.button, null);
});

test('desktop: a job taken ends it, and with a job aboard the lines say why there is no button', async () => {
  await desktop.evaluate(() => window.SeaplaneSim.map.pickPlace('home'));
  await desktop.page.click('#nav-pl-a');
  assert.equal((await look(desktop)).course.id, 'home');
  const job = await desktop.evaluate(async () => {
    const career = window.SeaplaneSim.service('career');
    const board = await career.board();
    return career.accept(board.jobs[0].id);
  });
  await desktop.advance(0.5);
  let s = await look(desktop);
  assert.equal(s.course, null);
  assert.ok(!s.target || !s.target.kind, job.id + ': the job has the yellow mark');
  await desktop.evaluate(() => window.SeaplaneSim.map.pickPlace('home'));
  s = await look(desktop);
  assert.match(s.row.note, /job/);
  assert.equal(s.row.button, null);
  desktop.assertNoErrors();
});

test('a phone: a tap on the large map, Navigate here, and the view is free again', async () => {
  await phone.evaluate(fly, ALT_M);
  await phone.advance(3);
  await phone.page.tap('#nav-big');
  await look(phone);
  const id = await phone.evaluate(pickable);
  const at = await phone.evaluate(dockOnMap, id);
  await phone.page.touchscreen.tap(at.x, at.y);
  let s = await look(phone);
  assert.equal(s.row.name, at.name);
  assert.ok(s.button.h >= 36 && s.nav.b <= 844, 'a button for a finger, on the screen');
  await phone.page.tap('#nav-pl-a');
  await phone.advance(0.5);
  s = await look(phone);
  assert.equal(s.big, false, 'the large map has gone back to its size');
  assert.equal(s.target.label, at.name);
  assert.ok(s.marker);
});

test('a phone: the small map with a dock\'s lines stays on the screen and off the flaps, either way up', async () => {
  for (const size of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
    await phone.setSize(size);
    await look(phone);
    await phone.evaluate(() => window.SeaplaneSim.map.pickPlace('home'));
    const s = await look(phone);
    assert.equal(s.row.button, 'Navigate here');
    assert.ok(s.map.h >= 90, 'the map keeps its least height: ' + s.map.h);
    assert.ok(s.nav.l >= 0 && s.nav.r <= size.width, JSON.stringify(s.nav));
    assert.ok(s.nav.b <= s.flaps.t, JSON.stringify([s.nav, s.flaps]));
    await phone.evaluate(() => window.SeaplaneSim.map.pickPlace(null));
  }
  phone.assertNoErrors();
});
