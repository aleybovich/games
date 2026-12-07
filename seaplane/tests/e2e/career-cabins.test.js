// Work mode in the running game: taxiing up to a cabin's berth discovers it (banner, store,
// logbook, the 'career' service and the cabin:discovered event), missions are left alone, a reload
// keeps what was found, and the nav map names the cabins found and marks the others nearby.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from '../harness/game.mjs';

const ARTIFACTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'artifacts');
const DESKTOP = { width: 1280, height: 720 };
const NEAREST = '-3,-1'; // the place nearest to home (1.9 km north-west, over the hills): a lighthouse station
const SECOND = '1,-1'; // the next one (1.9 km north-east, across the bay)
const THIRD = '2,0'; // a fishing village
/** Longer than the time the aircraft has to sit at the berth (BERTH_DWELL_S). */
const SETTLE_S = 2.5;

let game;
before(async () => {
  game = await launchGame({ size: DESKTOP });
  await game.evaluate(() => {
    window.discoveredEvents = [];
    window.SeaplaneSim.on('cabin:discovered', cabin => window.discoveredEvents.push(cabin));
  });
});
after(() => game && game.close());

/** Page side: puts the aircraft at rest at a cabin's berth, nose out to open water. Returns the record. */
async function parkAtBerth(id) {
  const sim = window.SeaplaneSim;
  const [cx, cz] = id.split(',').map(Number);
  const record = await sim.world.cabinInChunk(cx, cz);
  sim.debug.reset({ x: record.berthX, z: record.berthZ, headingDeg: (record.approachHeadingDeg + 180) % 360 });
  return record;
}

/** Page side: what the career, the banner, the store and the logbook say now. */
function report() {
  const sim = window.SeaplaneSim;
  const career = sim.service('career');
  const banner = document.getElementById('banner');
  const saved = JSON.parse(localStorage.getItem('ff.career') || 'null');
  const lastLog = sim.service('flightlog').entries(1)[0] || null;
  return {
    cabins: career.cabins().map(c => ({ id: c.id, name: c.name, discovered: c.discovered, berthX: c.berthX })),
    berthed: career.berthed() ? career.berthed().id : null,
    banner: banner.hidden ? null : { title: document.getElementById('banner-t').textContent, text: document.getElementById('banner-s').textContent },
    saved,
    lastLog,
    events: window.discoveredEvents.map(c => c.id),
  };
}

test('taxiing up to a berth in free flight discovers the cabin', async () => {
  await game.startTask('free', { seed: 1 });
  const record = await game.evaluate(parkAtBerth, NEAREST);
  await game.evaluate(() => window.SeaplaneSim.debug.renderFrames(4)); // the view for the screenshot below
  await game.advance(0.5);
  const early = await game.evaluate(report);
  assert.deepEqual(early.cabins, [], 'not before the aircraft has sat there a moment');

  await game.advance(SETTLE_S);
  const found = await game.evaluate(report);
  const name = await game.evaluate(id => window.SeaplaneSim.service('career').cabinName(id), NEAREST);
  assert.match(name, /^[A-Z][a-z]+ Light$/, name);
  assert.equal(record.kind, 'lighthouse');
  assert.deepEqual(found.cabins, [{ id: NEAREST, name, discovered: true, berthX: record.berthX }]);
  assert.equal(found.berthed, NEAREST, 'the service knows the aircraft is at this berth');
  assert.deepEqual(found.banner, { title: name, text: 'Lighthouse station found · the 1st place on your map' });
  assert.equal(found.saved.v, 1);
  assert.equal(found.saved.sites[NEAREST].discovered, true);
  assert.ok(found.saved.sites[NEAREST].discoveredAt > 0);
  assert.equal(found.lastLog.type, 'cabin');
  assert.equal(found.lastLog.title, 'Lighthouse station found · ' + name);
  assert.equal(found.lastLog.detail, '1.9 km NW of home · the 1st place found');
  assert.deepEqual(found.lastLog.data, { id: NEAREST, name, x: record.x, z: record.z });
  assert.deepEqual(found.events, [NEAREST], 'cabin:discovered once');
  // the banner closes after a few real seconds, longer than software GL takes to draw a frame: show
  // the frame drawn before, with the map redrawn (2D, at once) and the banner over it
  await game.evaluate(() => {
    /* global setMap, drawMap */
    setMap(true);
    drawMap();
  });
  await game.page.screenshot({ path: path.join(ARTIFACTS, 'career-found-desktop.png') });

  await game.advance(5);
  assert.deepEqual((await game.evaluate(report)).events, [NEAREST], 'sitting on does not discover it again');
});

test('a mission is left alone: no discovery, no banner', async () => {
  await game.startTask('precision', { seed: 1 });
  await game.evaluate(() => window.SeaplaneSim.ui.banner(null));
  await game.evaluate(parkAtBerth, SECOND);
  await game.advance(SETTLE_S);
  const during = await game.evaluate(report);
  assert.deepEqual(during.cabins.map(c => c.id), [NEAREST]);
  assert.equal(during.banner, null);
  assert.equal(during.berthed, null);
  assert.equal(during.saved.sites[SECOND], undefined);
});

test('the service: more cabins, nearest cabin, names of cabins not yet found', async () => {
  await game.startTask('free', { seed: 1 });
  for (const id of [SECOND, THIRD]) {
    await game.evaluate(parkAtBerth, id);
    await game.advance(SETTLE_S);
  }
  const service = await game.evaluate(([second, third]) => {
    const career = window.SeaplaneSim.service('career');
    const home = window.SeaplaneSim.world.home;
    const nearestHome = career.nearestCabin({ x: home.x, z: home.z });
    return {
      ids: career.cabins().map(c => c.id),
      nearestHere: career.nearestCabin().id,
      nearestHome: { id: nearestHome.id, distanceM: nearestHome.distanceM, name: nearestHome.name },
      second: career.isDiscovered(second),
      unknownName: career.cabinName('5,0'),
      unknownFound: career.isDiscovered('5,0'),
      lastLog: window.SeaplaneSim.service('flightlog').entries(1)[0].detail,
      third,
    };
  }, [SECOND, THIRD]);
  assert.deepEqual(service.ids, [NEAREST, SECOND, THIRD], 'in the order found');
  assert.equal(service.nearestHere, THIRD, 'nearest to the aircraft');
  assert.equal(service.nearestHome.id, NEAREST, 'nearest to home');
  assert.ok(Math.abs(service.nearestHome.distanceM - 1886) < 5, String(service.nearestHome.distanceM));
  assert.equal(service.second, true);
  assert.ok(service.unknownName.length > 3);
  assert.equal(service.unknownFound, false);
  assert.match(service.lastLog, /the 3rd place found$/);
});

test('the nav map names the cabins found and marks the others nearby with "?"', async () => {
  const drawn = await game.evaluate(async () => {
    /* global MAP, setMap, drawMap, setMapRadius */
    const sim = window.SeaplaneSim;
    sim.debug.reset({ x: 300, z: -200, headingDeg: 0 });
    await sim.debug.renderFrames(6);
    setMap(true);
    setMapRadius(3200); // 3.2 km to the edge: home, the cabins found and some still to find
    const texts = [];
    const fillText = MAP.g.fillText;
    MAP.g.fillText = function (text, x, y) {
      texts.push(String(text));
      return fillText.call(this, text, x, y);
    };
    drawMap();
    MAP.g.fillText = fillText;
    const career = sim.service('career');
    return { texts, names: career.cabins().map(c => c.name), nearest: career.nearestCabin().name };
  });
  // (the core writes the range and the compass points too)
  const labels = drawn.texts.filter(text => drawn.names.includes(text));
  assert.ok(labels.includes(drawn.nearest), `the nearest cabin found is named: ${drawn.texts}`);
  assert.ok(labels.length >= 2, `more than one name fits: ${labels}`);
  assert.equal(new Set(labels).size, labels.length, 'each name once');
  assert.ok(drawn.texts.includes('?'), 'cabins not yet found are marked');
  const screens = [['desktop', DESKTOP], ['phone', 'phone']];
  for (const [label, size] of screens) {
    await game.setSize(size);
    await game.screenshot(path.join(ARTIFACTS, `career-map-${label}.png`), { frames: 4 });
  }
  // the large map has room for every name
  await game.evaluate(() => document.getElementById('nav-big').click());
  await game.screenshot(path.join(ARTIFACTS, 'career-map-phone-large.png'), { frames: 2 });
  await game.evaluate(() => document.getElementById('nav-big').click());
  await game.setSize(DESKTOP);
});

test('a reload keeps the cabins found; their names and records come back', async () => {
  const before = await game.evaluate(() => window.SeaplaneSim.service('career').cabins());
  await game.reload();
  const afterwards = await game.evaluate(async () => {
    const career = window.SeaplaneSim.service('career');
    await career.whenLoaded();
    return career.cabins();
  });
  assert.equal(afterwards.length, 3);
  assert.deepEqual(afterwards, before);
});

test('no unexpected errors were logged', () => game.assertNoErrors());
