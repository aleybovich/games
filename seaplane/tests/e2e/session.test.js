// Picking up where the player left off (ARCHITECTURE 4.22): a free flight comes back after a reload with its place,
// heading, speed, height, power, flaps, trim and fuel, and with the camera and the map panel; the work mode opens on
// its tab; a mission starts again from its beginning; a crashed flight is not continued. Reset saved data and Reset
// settings ask first, then clear and start again.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from '../harness/game.mjs';

const ARTIFACTS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'artifacts');

const startLabel = game => game.evaluate(() => document.getElementById('b-go').textContent);
const clickSetting = (game, id, index) => game.evaluate(([setting, i]) => {
  document.querySelector(`#settings [data-setting="${setting}"]`).querySelectorAll('.seg button')[i].click();
}, [id, index]);

/** Page side: a reload the page does by itself (a reset) is waited for like the harness's own. */
async function afterPageReload(game, action) {
  await Promise.all([game.page.waitForEvent('load', { timeout: 180000 }), game.evaluate(action)]);
  await game.waitForMenu();
  await game.freeze(true);
}

test('free flight: the aircraft, the camera and the map panel come back after a reload', async () => {
  const game = await launchGame();
  try {
    await clickSetting(game, 'fuel', 1); // Fuel & weight Real: the fuel aboard is part of the flight
    await game.startTask('free', { seed: 4 });
    const saved = await game.evaluate(() => {
      const sim = window.SeaplaneSim;
      sim.debug.reset({ x: 1500, z: -4200, y: 520, speed: 55, headingDeg: 45 });
      sim.debug.setThrottle(0.65);
      sim.debug.setFlaps(1);
      sim.debug.setTrim(0.3);
      sim.service('aircraft').setFuel(123);
      sim.debug.advance(1);
      document.getElementById('b-cam').click(); // the wide view
      document.getElementById('nav-big').click(); // the large map
      document.getElementById('nav-in').click(); // zoomed in
      sim.debug.advance(0.5);
      const s = sim.debug.snapshot();
      const before = { pos: s.pos, heading: s.heading, ias: s.ias, throttle: s.throttle, flaps: s.flaps, trim: s.trim,
        fuel: sim.service('aircraft').fuel().kg, radius: MAP.cam.radiusM };
      sim.ui.openMenu(); // pausing saves
      return { before, record: sim.store.get('session') };
    });
    assert.equal(saved.record.task, 'free');
    assert.equal(saved.record.camera, 2);
    assert.equal(saved.record.mapBig, true);
    assert.equal(saved.record.flight.kind, 'air');

    await game.reload();
    assert.equal(await startLabel(game), 'Continue flight');
    const back = await game.evaluate(async () => {
      const sim = window.SeaplaneSim;
      await sim.startTask('free'); // what the Start button runs
      const s = sim.debug.snapshot();
      return { pos: s.pos, heading: s.heading, ias: s.ias, throttle: s.throttle, flaps: s.flaps, trim: s.trim,
        fuel: sim.service('aircraft').fuel().kg, camera: camMode, mapBig: document.getElementById('nav').classList.contains('lg'),
        radius: MAP.cam.radiusM, objective: document.getElementById('obj-s').textContent, onWater: s.onWater };
    });
    const b = saved.before;
    assert.ok(Math.hypot(back.pos[0] - b.pos[0], back.pos[2] - b.pos[2]) < 1, `the same place: ${back.pos} vs ${b.pos}`);
    assert.ok(Math.abs(back.pos[1] - b.pos[1]) < 1, 'the same height');
    assert.ok(Math.abs(back.heading - b.heading) < 0.5, `the same heading: ${back.heading} vs ${b.heading}`);
    assert.ok(Math.abs(back.ias - b.ias) < 2, `the same airspeed: ${back.ias} vs ${b.ias}`);
    assert.equal(back.onWater, false);
    assert.equal(back.throttle, b.throttle);
    assert.equal(back.flaps, 1);
    assert.equal(back.trim, b.trim);
    assert.ok(Math.abs(back.fuel - b.fuel) < 0.01, `the fuel: ${back.fuel} vs ${b.fuel}`);
    assert.equal(back.camera, 2);
    assert.equal(back.mapBig, true);
    assert.equal(back.radius, b.radius);
    assert.match(back.objective, /left off/);

    // only the first free flight of a visit continues: the next one starts at home
    const again = await game.evaluate(async () => {
      const sim = window.SeaplaneSim;
      await sim.startTask('free');
      return { ...sim.debug.snapshot(), home: sim.world.home };
    });
    assert.ok(Math.hypot(again.pos[0] - again.home.x, again.pos[2] - again.home.z) < 1 && again.onWater, 'at home on the water');
    game.assertNoErrors();
  } finally {
    await game.close();
  }
});

/** Page side: the engine and its switch as shown. */
function readEngine() {
  const sim = window.SeaplaneSim;
  return { running: sim.aircraft.engine.running, reason: sim.service('aircraft').engine().reason,
    label: document.getElementById('h-eng').textContent, throttle: sim.debug.snapshot().throttle };
}

/** Page side: a free flight in the air, saved by pausing; stopEngine: the pilot switched the engine off first. */
function saveAirborneFlight(stopEngine) {
  const sim = window.SeaplaneSim;
  sim.debug.reset({ x: 1500, z: -4200, y: 520, speed: 55, headingDeg: 45 });
  sim.debug.setThrottle(0.6);
  if (stopEngine) sim.service('aircraft').stopEngine();
  sim.debug.advance(1);
  sim.ui.openMenu(); // pausing saves
  return sim.store.get('session').flight;
}

test('Engine at start Off: a flight continued in the air comes back with the engine as the pilot left it', async () => {
  const game = await launchGame({ storage: { 'ff.set.engineStart': '"off"' } });
  try {
    await game.startTask('free', { seed: 4 });
    await game.evaluate(() => document.getElementById('b-eng').click()); // the pilot starts it
    await game.advance(0.5);
    const running = await game.evaluate(saveAirborneFlight, false);
    assert.equal(running.engineOn, true);
    assert.equal(running.throttle, 0.6);

    await game.reload();
    await game.evaluate(() => window.SeaplaneSim.startTask('free')); // Continue flight
    await game.advance(0.5);
    const back = await game.evaluate(readEngine);
    assert.equal(back.running, true, 'the engine is running in the air');
    assert.equal(back.label, 'STOP', 'and the switch says so');
    assert.equal(back.throttle, 0.6, 'with the power the pilot had');

    // switched off in the air: it comes back off, the switch offering START
    const stopped = await game.evaluate(saveAirborneFlight, true);
    assert.equal(stopped.engineOn, false);
    await game.reload();
    await game.evaluate(() => window.SeaplaneSim.startTask('free'));
    await game.advance(0.5);
    const off = await game.evaluate(readEngine);
    assert.equal(off.running, false);
    assert.equal(off.reason, 'pilot');
    assert.equal(off.label, 'START');
    assert.equal(off.throttle, 0, 'the lever held at idle until START');
    game.assertNoErrors();
  } finally {
    await game.close();
  }
});

test('afloat in free flight: resumed at rest on the water there; a crash is not continued', async () => {
  const game = await launchGame();
  try {
    await game.startTask('free', { seed: 4 });
    const where = await game.evaluate(() => {
      const sim = window.SeaplaneSim;
      sim.debug.reset({ x: 200, z: -600, headingDeg: 120 });
      sim.debug.advance(0.5);
      sim.ui.openMenu();
      return sim.debug.snapshot();
    });
    await game.reload();
    const back = await game.evaluate(async () => {
      await window.SeaplaneSim.startTask('free');
      return window.SeaplaneSim.debug.snapshot();
    });
    assert.ok(back.onWater);
    assert.ok(Math.hypot(back.pos[0] - where.pos[0], back.pos[2] - where.pos[2]) < 1);
    assert.ok(Math.abs(back.heading - where.heading) < 0.5);

    await game.evaluate(() => {
      const sim = window.SeaplaneSim;
      sim.debug.reset({ x: 900, z: -3000, y: 400, speed: 50 });
      sim.debug.advance(0.5);
      sim.world.crash('Flew into a test');
    });
    await game.reload();
    assert.equal(await startLabel(game), 'Start engine');
    const fresh = await game.evaluate(async () => {
      await window.SeaplaneSim.startTask('free');
      return { ...window.SeaplaneSim.debug.snapshot(), home: window.SeaplaneSim.world.home };
    });
    assert.ok(Math.hypot(fresh.pos[0] - fresh.home.x, fresh.pos[2] - fresh.home.z) < 1, 'a crashed flight starts again at home');
    game.assertNoErrors();
  } finally {
    await game.close();
  }
});

test('work mode opens on its tab with Continue work; a mission starts again from its beginning', async () => {
  const game = await launchGame();
  try {
    await game.startTask('career', { seed: 2 });
    await game.advance(1);
    await game.evaluate(() => window.SeaplaneSim.ui.openMenu());
    await game.reload();
    await game.evaluate(() => window.SeaplaneSim.service('career').whenLoaded());
    const work = await game.evaluate(() => ({ tab: window.SeaplaneSim.ui.activeMenuTab(), start: document.getElementById('b-go').textContent }));
    assert.deepEqual(work, { tab: 'career', start: 'Continue work' });

    await game.startTask('rings', { seed: 2 });
    await game.advance(2);
    await game.evaluate(() => window.SeaplaneSim.ui.openMenu());
    await game.reload();
    const mission = await game.evaluate(() => ({
      tab: window.SeaplaneSim.ui.activeMenuTab(),
      start: document.getElementById('b-go').textContent,
      selected: [...document.querySelectorAll('#missions .mis[aria-pressed="true"] .h span')].map(el => el.textContent),
    }));
    assert.deepEqual(mission, { tab: 'missions', start: 'Start engine', selected: ['Ridge run'] });
    game.assertNoErrors();
  } finally {
    await game.close();
  }
});

test('missing or damaged saved data starts the game as new', async () => {
  const game = await launchGame({ storage: { 'ff.session': '{"v":1,"task":"free","camera":"x","flight":{"kind":"air","x":"a"}}' } });
  try {
    assert.equal(await startLabel(game), 'Start engine');
    // a session saved with the removed cabin view (camera 1) comes back on the chase camera and flies
    await game.evaluate(() => {
      window.SeaplaneSim.store.lock(); // the page saves its own session as it unloads
      localStorage.setItem('ff.session', '{"v":1,"task":"free","camera":1,"mapBig":false,"flight":null}');
    });
    await game.reload();
    assert.equal(await game.evaluate(() => camMode), 0, 'an old cabin view reads as chase');
    await game.startTask('free', { seed: 1 });
    const flown = await game.evaluate(() => {
      window.SeaplaneSim.debug.advance(0.5);
      return { camera: camMode, saved: JSON.parse(localStorage.getItem('ff.session')).camera };
    });
    assert.deepEqual(flown, { camera: 0, saved: 0 }, 'saved again as chase');
    await game.evaluate(() => {
      window.SeaplaneSim.store.lock();
      localStorage.setItem('ff.session', '{not json');
    });
    await game.reload();
    assert.equal(await startLabel(game), 'Start engine');
    game.assertNoErrors();
  } finally {
    await game.close();
  }
});

test('Reset saved data asks first, then clears progress, logbook, work, discoveries and settings', async () => {
  const game = await launchGame();
  try {
    await clickSetting(game, 'wind', 2); // Wind Real
    await game.startTask('free', { seed: 4 });
    await game.evaluate(() => {
      const sim = window.SeaplaneSim;
      sim.debug.reset({ x: 900, z: -3000, y: 400, speed: 50 });
      sim.debug.advance(0.5);
      sim.store.set('career', { v: 1, sites: { '1,2': { discovered: true, discoveredAt: 1 } } });
      sim.store.set('best.rings', 61);
      sim.ui.openMenu('settings');
    });
    const keysBefore = await game.evaluate(() => window.SeaplaneSim.store.keys().sort());
    for (const key of ['set.wind', 'career', 'session', 'best.rings']) assert.ok(keysBefore.includes(key), key);

    // the question, then Cancel: nothing happens
    const asked = await game.evaluate(() => {
      const buttons = [...document.querySelectorAll('#saved-data button')];
      buttons.find(b => b.textContent === 'Reset saved data…').click();
      const ask = document.querySelector('#saved-data .sd-ask');
      return { shown: !ask.hidden, text: ask.querySelector('.sd-q').textContent, yes: ask.querySelector('.sd-yes').textContent };
    });
    assert.equal(asked.shown, true);
    assert.match(asked.text, /logbook/);
    assert.equal(asked.yes, 'Erase all');
    for (const [size, name] of [['phone', 'phone'], ['hd', 'hd']]) {
      await game.setSize(size);
      await game.evaluate(() => document.querySelector('#saved-data').scrollIntoView());
      await game.screenshot(path.join(ARTIFACTS, `session-reset-confirm-${name}.png`));
    }
    await game.setSize('desktop');
    await game.evaluate(() => [...document.querySelectorAll('#saved-data .sd-ask button')].find(b => b.textContent === 'Cancel').click());
    assert.deepEqual(await game.evaluate(() => window.SeaplaneSim.store.keys().sort()), keysBefore, 'Cancel keeps everything');

    await afterPageReload(game, () => {
      [...document.querySelectorAll('#saved-data button')].find(b => b.textContent === 'Reset saved data…').click();
      document.querySelector('#saved-data .sd-yes').click();
    });
    const after = await game.evaluate(() => ({
      keys: window.SeaplaneSim.store.keys().sort(),
      wind: window.SeaplaneSim.ui.getSetting('wind'),
      start: document.getElementById('b-go').textContent,
      session: window.SeaplaneSim.store.get('session'),
    }));
    for (const key of ['set.wind', 'career', 'best.rings', 'flightlog']) assert.ok(!after.keys.includes(key), `${key} is gone: ${after.keys}`);
    assert.equal(after.wind, 'off', 'settings back to their defaults');
    assert.equal(after.start, 'Start engine');
    assert.equal(after.session.flight, null, 'no flight to continue');
    game.assertNoErrors();
  } finally {
    await game.close();
  }
});

test('Reset settings puts every setting back and keeps the progress', async () => {
  const game = await launchGame();
  try {
    await clickSetting(game, 'wind', 2);
    await clickSetting(game, 'turbo', 1);
    await clickSetting(game, 'textSize', 1); // Medium
    const resolution = await game.evaluate(() => window.SeaplaneSim.ui.getSetting('resolution'));
    await clickSetting(game, 'resolution', resolution === 'sharp' ? 1 : 0);
    await game.evaluate(() => window.SeaplaneSim.store.set('best.rings', 61));
    await afterPageReload(game, () => {
      [...document.querySelectorAll('#saved-data button')].find(b => b.textContent === 'Reset settings…').click();
      document.querySelector('#saved-data .sd-yes').click();
    });
    const after = await game.evaluate(() => ({
      wind: window.SeaplaneSim.ui.getSetting('wind'),
      turbo: window.SeaplaneSim.ui.getSetting('turbo'),
      textSize: window.SeaplaneSim.ui.textSize(),
      textSizeOnPage: document.documentElement.dataset.textSize,
      resolution: window.SeaplaneSim.ui.getSetting('resolution'),
      best: window.SeaplaneSim.store.get('best.rings'),
    }));
    assert.deepEqual(after, { wind: 'off', turbo: 'on', textSize: 'small', textSizeOnPage: 'small', resolution, best: 61 });
    game.assertNoErrors();
  } finally {
    await game.close();
  }
});
