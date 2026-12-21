// Work mode, the hangar in the running game: the Work tab's Board | Hangar switch; upgrades are bought at
// a dock with the money earned and change the aircraft at once (through aircraft.fit) and the boards; the fleet of
// aircraft owned (more than one of a type, each with its registration, five at most); the hangar is saved and fitted
// again on Continue, an older save's aircraft become the fleet; the lessons fly the standard aircraft.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from '../harness/game.mjs';

const ARTIFACTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'artifacts');
const DESKTOP = { width: 1280, height: 720 };
/** Longer than the time the aircraft has to sit at a berth (BERTH_DWELL_S). */
const SETTLE_S = 2.5;
const START_MONEY_USD = 300;
const UPGRADE_IDS = ['radio', 'pod', 'fairings', 'prop', 'stol'];
const UPGRADES_USD = 1200 + 1500 + 2000 + 2500 + 3500;

let game;
before(async () => {
  game = await launchGame({ size: DESKTOP });
  await game.evaluate(() => window.SeaplaneSim.debug.setTaskSeed(7));
  await game.evaluate(() => window.SeaplaneSim.startTask('career'));
  await game.advance(SETTLE_S);
});
after(() => game && game.close());

/* ---------- page-side helpers ---------- */

/** The aircraft as the physics and the service see it, and the career's hangar. */
function aircraftNow() {
  const sim = window.SeaplaneSim;
  const payload = sim.service('aircraft').payload();
  return {
    emptyMassKg: sim.aircraft.emptyMassKg,
    power: sim.aircraft.engine.powerScale,
    lift: sim.aircraft.liftScale,
    drag: sim.aircraft.dragScale,
    maxTakeoffMassKg: payload.maxTakeoffMassKg,
    maxCargoKg: payload.maxCargoKg,
    crewKg: payload.crewKg,
    cargoKg: payload.kg,
    money: sim.service('career').money(),
    hangar: sim.service('career').hangar(),
  };
}

/** Opens the Work tab on the hangar and reads its rows. */
function openHangar() {
  const sim = window.SeaplaneSim;
  if (sim.mode() === 'fly') sim.ui.openMenu('career');
  else sim.ui.selectMenuTab('career');
  document.querySelector('.wk-switch [data-view="hangar"]').click();
  return {
    pressed: document.querySelector('.wk-switch [aria-pressed="true"]').textContent,
    meta: document.querySelector('.wk-meta').textContent,
    aircraft: document.querySelector('.wk-aircraft').textContent,
    note: document.querySelector('.wk-hangar-note') ? document.querySelector('.wk-hangar-note').textContent : null,
    full: document.querySelector('.wk-hangar-full') ? document.querySelector('.wk-hangar-full').textContent : null,
    titles: [...document.querySelectorAll('.work .wk-list-title')].map(node => node.textContent),
    rows: [...document.querySelectorAll('.wk-card')].map(row => ({
      id: row.dataset.item, text: row.innerText.replace(/\s+/g, ' '), button: row.querySelector('.wk-buy') ? row.querySelector('.wk-buy').textContent : null,
    })),
  };
}

/** What the menu shows behind it: the aircraft drawn (`plane` is the core's), its airframe and look, and the task behind it. */
function menuAircraft() {
  /* global plane */
  const sim = window.SeaplaneSim;
  const look = sim.aircraft.look();
  return { mode: sim.mode(), task: sim.activeTaskId(), airframe: sim.aircraft.airframe, model: look.model, drawn: plane.id, paint: look.paint };
}

async function screenshotBoth(name) {
  await game.screenshot(path.join(ARTIFACTS, `${name}-desktop.png`));
  await game.setSize('phone');
  await game.screenshot(path.join(ARTIFACTS, `${name}-phone.png`));
  await game.setSize(DESKTOP);
}

/* ---------- the tests ---------- */

test('the Work tab has a Board | Hangar switch; the hangar lists the upgrades with what they do and cost', async () => {
  const hangar = await game.evaluate(openHangar);
  assert.equal(hangar.pressed, 'Hangar');
  assert.equal(hangar.meta, '$300');
  assert.equal(hangar.aircraft, 'Beaver C-GFLT · 400 kg or 4 seats · 3 jobs a board');
  assert.equal(hangar.note, null, 'at the home dock');
  const upgrades = hangar.rows.filter(row => UPGRADE_IDS.includes(row.id));
  assert.deepEqual(upgrades.map(row => row.id), UPGRADE_IDS);
  for (const row of upgrades) {
    assert.match(row.text, /\$[\d,]+ .+\.$/, row.text);
    assert.equal(row.button, null, 'too dear for the starting money: no Buy button');
  }
  assert.match(hangar.rows.find(row => row.id === 'a1').text, /^Beaver C-GFLT FLYING/i);
  assert.match(hangar.rows.find(row => row.id === 'beaver').text, /^Beaver \$4,000 /i, 'one more Beaver can be bought');
  assert.deepEqual(hangar.titles, ['Your aircraft · 1 of 5', 'Buy an aircraft', 'Upgrades', 'Paint']);
  await screenshotBoth('career-hangar-start');
  await game.evaluate(() => window.SeaplaneSim.ui.closeMenu());
  game.assertNoErrors();
});

test('Buy fits an upgrade at once: the money goes, the aircraft and the boards change', async () => {
  const before = await game.evaluate(aircraftNow);
  assert.deepEqual([before.power, before.lift, before.drag, before.maxTakeoffMassKg], [1, 1, 1, 2310], 'the standard aircraft');
  await game.evaluate(() => {
    window.bought = [];
    window.SeaplaneSim.on('career:bought', payload => window.bought.push(payload.id));
    window.SeaplaneSim.service('career').earn(20000, 'test');
  });

  const hangar = await game.evaluate(openHangar);
  assert.ok(hangar.rows.filter(row => UPGRADE_IDS.includes(row.id)).every(row => row.button === 'Buy'));
  await game.evaluate(() => document.querySelector('.wk-card[data-item="radio"] .wk-buy').click());
  const after = await game.evaluate(() => ({
    row: document.querySelector('.wk-card[data-item="radio"]').innerText.replace(/\s+/g, ' '),
    aircraft: document.querySelector('.wk-aircraft').textContent,
    meta: document.querySelector('.wk-meta').textContent,
    bought: window.bought.slice(),
  }));
  assert.match(after.row, /^Dispatch radio FITTED/i);
  assert.equal(after.aircraft, 'Beaver C-GFLT · 400 kg or 4 seats · 5 jobs a board');
  assert.equal(after.meta, '$19,100');
  assert.deepEqual(after.bought, ['radio']);
  await game.evaluate(() => window.SeaplaneSim.ui.closeMenu());
  const jobs = await game.evaluate(async () => (await window.SeaplaneSim.service('career').board()).jobs.length);
  assert.equal(jobs, 5, 'two more jobs on the board');

  const results = await game.evaluate(ids => ids.map(id => window.SeaplaneSim.service('career').buy(id)), UPGRADE_IDS.slice(1));
  assert.deepEqual(results, [null, null, null, null], 'the service buys the rest');
  assert.equal(await game.evaluate(() => window.SeaplaneSim.service('career').buy('stol')), 'owned');
  const fitted = await game.evaluate(aircraftNow);
  assert.equal(fitted.money, START_MONEY_USD + 20000 - UPGRADES_USD);
  assert.deepEqual(fitted.hangar.upgrades, UPGRADE_IDS);
  assert.deepEqual(fitted.hangar.capacity, { cargoKg: 550, seats: 4, boardJobs: 5 });
  assert.deepEqual([fitted.power, fitted.lift, fitted.drag], [1.12, 1.15, 0.85], 'the physics flies the upgrades');
  assert.equal(fitted.maxTakeoffMassKg, 2460);
  assert.equal(fitted.maxCargoKg, 750);
  assert.equal(fitted.crewKg, 80);

  await game.evaluate(openHangar);
  await screenshotBoth('career-hangar');
  await game.evaluate(() => window.SeaplaneSim.ui.closeMenu());
  game.assertNoErrors();
});

test('the Sea Eagle: bought with no job aboard, a heavier and stronger airframe that flies a job; Fly changes back', async () => {
  await game.evaluate(() => window.SeaplaneSim.service('career').earn(20000, 'test'));
  const jobId = await game.evaluate(async () => (await window.SeaplaneSim.service('career').board()).jobs[0].id);
  await game.evaluate(id => window.SeaplaneSim.service('career').accept(id), jobId);
  assert.equal(await game.evaluate(() => window.SeaplaneSim.service('career').buy('seaeagle')), 'loaded', 'not with a job aboard');
  await game.evaluate(() => window.SeaplaneSim.service('career').dropJob());

  const hangar = await game.evaluate(openHangar);
  assert.match(hangar.rows.find(row => row.id === 'seaeagle').text, /^Sea Eagle \$10,000 Twin turboprop: 800 kg or 8 seats/i);
  await game.evaluate(() => document.querySelector('.wk-card[data-item="seaeagle"] .wk-buy').click());
  const shown = await game.evaluate(() => ({
    aircraft: document.querySelector('.wk-aircraft').textContent,
    seaEagle: document.querySelector('.wk-fleet[data-item="a2"]').innerText.replace(/\s+/g, ' '),
    beaver: document.querySelector('.wk-fleet[data-item="a1"] .wk-buy').textContent,
  }));
  assert.equal(shown.aircraft, 'Sea Eagle C-GFLA · 950 kg or 8 seats · 5 jobs a board');
  assert.match(shown.seaEagle, /^Sea Eagle C-GFLA FLYING/i);
  assert.equal(shown.beaver, 'Fly');
  await screenshotBoth('career-hangar-sea-eagle');
  await game.evaluate(() => window.SeaplaneSim.ui.closeMenu());
  const seaEagle = await game.evaluate(aircraftNow);
  assert.equal(seaEagle.money, START_MONEY_USD + 40000 - UPGRADES_USD - 10000);
  assert.equal(seaEagle.hangar.plane, 'seaeagle');
  assert.deepEqual([seaEagle.emptyMassKg, seaEagle.maxTakeoffMassKg, seaEagle.maxCargoKg, seaEagle.lift], [2000, 3300, 1150, 1.1 * 1.15]);
  assert.ok(Math.abs(seaEagle.power - 1.36 * 1.12) < 1e-9 && Math.abs(seaEagle.drag - 0.85 * 0.85) < 1e-9);

  // a job aboard: the Sea Eagle gets off the water and climbs away
  const flown = await game.evaluate(async () => {
    const sim = window.SeaplaneSim;
    const service = sim.service('career');
    const jobs = (await service.board()).jobs;
    service.accept(jobs[0].id);
    // freight or passengers come aboard first (the hands start a moment after the job is taken): the engine is held until the last is in (cargo/passengers wiring)
    const engine = sim.aircraft.engine;
    for (let s = 0; s < 240 && (s < 5 || !engine.running || engine.idleHold); s += 1) sim.debug.advance(1);
    const rotateKt = 55 * Math.sqrt(sim.aircraft.totalMassKg() / 1900 / sim.aircraft.liftScale);
    let lifted = false;
    const stop = sim.on('takeoff', () => { lifted = true; });
    let rotated = false;
    sim.debug.setPilot((dt, plane) => {
      if (plane.kt > rotateKt) rotated = true;
      const pitch = rotated ? Math.max(-0.5, Math.min(0.5, (8 * Math.PI / 180 - plane.pitch) * 3)) : 0;
      return { pitch, roll: 0, yaw: 0, throttle: 1, flaps: 1 };
    });
    sim.debug.advance(50);
    sim.debug.setPilot(null);
    stop();
    return { lifted, crashed: sim.plane.crashed, cargoKg: sim.service('aircraft').payload().kg, job: !!service.job() };
  });
  assert.deepEqual(flown, { lifted: true, crashed: false, cargoKg: flown.cargoKg, job: true });
  assert.ok(flown.cargoKg > 0);

  // back at the home dock: hand the job back, change to the Beaver; the upgrades stay
  await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    sim.debug.reset({ x: sim.world.home.x, z: sim.world.home.z, headingDeg: sim.world.home.heading * 180 / Math.PI });
  });
  await game.advance(SETTLE_S);
  assert.equal(await game.evaluate(() => window.SeaplaneSim.service('career').fly('beaver')), 'loaded');
  await game.evaluate(() => window.SeaplaneSim.service('career').dropJob());
  await game.evaluate(openHangar);
  await game.evaluate(() => document.querySelector('.wk-fleet[data-item="a1"] .wk-buy').click());
  await game.evaluate(() => window.SeaplaneSim.ui.closeMenu());
  const beaver = await game.evaluate(aircraftNow);
  assert.deepEqual(beaver.hangar.fleet.map(aircraft => aircraft.type), ['beaver', 'seaeagle']);
  assert.deepEqual([beaver.hangar.flown, beaver.hangar.plane, beaver.hangar.registration], ['a1', 'beaver', 'C-GFLT']);
  assert.deepEqual([beaver.emptyMassKg, beaver.power, beaver.lift, beaver.drag, beaver.maxTakeoffMassKg], [1560, 1.12, 1.15, 0.85, 2460]);
  assert.equal(beaver.money, seaEagle.money, 'changing aircraft is free');
  game.assertNoErrors();
});

test('away from a dock nothing is sold; with too little money neither', async () => {
  await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    sim.debug.reset({ x: 400, z: -900, headingDeg: 45 });
  });
  await game.advance(1);
  const away = await game.evaluate(openHangar);
  assert.equal(away.note, 'Taxi up to a dock to buy or change aircraft.');
  await game.evaluate(() => window.SeaplaneSim.ui.closeMenu());
  const kept = await game.evaluate(aircraftNow);
  assert.deepEqual([kept.power, kept.lift, kept.drag], [1.12, 1.15, 0.85], 'a reset in work keeps the fit');
  game.assertNoErrors();
});

test('the hangar is saved: after a reload Continue flies the fitted aircraft; a lesson the standard one', async () => {
  await game.evaluate(() => document.getElementById('b-menu').click()); // pause: that saves
  await game.reload();
  const menu = await game.evaluate(aircraftNow);
  assert.deepEqual(menu.hangar.upgrades, UPGRADE_IDS);
  assert.deepEqual([menu.power, menu.lift, menu.drag], [1.12, 1.15, 0.85], 'the menu shows the aircraft the pilot flies, fitted');
  assert.deepEqual(await game.evaluate(menuAircraft), { mode: 'menu', task: null, airframe: 'beaver', model: 'beaver', drawn: 'beaver', paint: null });

  await game.evaluate(() => window.SeaplaneSim.startTask('career'));
  const working = await game.evaluate(aircraftNow);
  assert.deepEqual([working.power, working.lift, working.drag, working.maxTakeoffMassKg], [1.12, 1.15, 0.85, 2460]);

  await game.evaluate(() => window.SeaplaneSim.startTask('free'));
  const free = await game.evaluate(aircraftNow);
  assert.deepEqual([free.power, free.lift, free.drag, free.maxTakeoffMassKg, free.crewKg], [1, 1, 1, 2310, 160], 'free flight flies the standard aircraft');
  assert.equal(free.money, working.money);
  game.assertNoErrors();
});

test('an older save that was flying the Otter: after a reload it owns and flies the Sea Eagle, and saves it as a fleet', async () => {
  // the save as the game before the Sea Eagle (and the fleet) wrote it, the pilot in the Otter at the moment of saving
  await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    sim.startTask('career');
    const career = sim.service('career');
    const home = sim.world.home;
    sim.debug.reset({ x: home.x, z: home.z, headingDeg: home.heading * 180 / Math.PI });
    sim.debug.advance(2.5);
    if (career.fly('seaeagle') !== null) throw new Error('could not change to the Sea Eagle');
    document.getElementById('b-menu').click();
    sim.store.lock();
    const saved = JSON.parse(localStorage.getItem('ff.career'));
    const hangar = saved.work.hangar;
    saved.work.hangar = { plane: 'otter', planes: ['beaver', 'otter'], upgrades: hangar.upgrades, paint: hangar.paint, paints: hangar.paints };
    localStorage.setItem('ff.career', JSON.stringify(saved));
  });
  const old = JSON.parse(await game.evaluate(() => localStorage.getItem('ff.career'))).work.hangar;
  assert.deepEqual([old.plane, old.planes], ['otter', ['beaver', 'otter']]);
  await game.reload();
  await game.evaluate(() => window.SeaplaneSim.service('career').whenLoaded());
  assert.deepEqual(await game.evaluate(menuAircraft), { mode: 'menu', task: null, airframe: 'seaeagle', model: 'seaeagle', drawn: 'seaeagle', paint: null },
    'the menu shows the Sea Eagle the pilot flies');

  const menu = await game.evaluate(openHangar);
  assert.equal(menu.aircraft, 'Sea Eagle C-GFLT · 950 kg or 8 seats · 5 jobs a board', 'the aircraft flown keeps C-GFLT');
  assert.match(menu.rows.find(row => row.id === 'a2').text, /^Sea Eagle C-GFLT FLYING/i);
  assert.match(menu.rows.find(row => row.id === 'a1').text, /^Beaver C-GFLA 400 kg/i);
  assert.equal(menu.rows.some(row => /otter/i.test(row.text)), false, 'no Otter anywhere in the hangar');

  await game.evaluate(() => window.SeaplaneSim.startTask('career'));
  await game.advance(SETTLE_S);
  const flown = await game.evaluate(() => {
    /* global plane */
    const sim = window.SeaplaneSim;
    return { ...sim.service('career').hangar(), airframe: sim.aircraft.airframe, model: sim.aircraft.look().model, drawn: plane.id, crashed: sim.plane.crashed };
  });
  assert.deepEqual([flown.plane, flown.fleet.map(aircraft => aircraft.type), flown.upgrades], ['seaeagle', ['beaver', 'seaeagle'], UPGRADE_IDS]);
  assert.deepEqual([flown.airframe, flown.model, flown.drawn, flown.crashed], ['seaeagle', 'seaeagle', 'seaeagle', false]);
  const fitted = await game.evaluate(aircraftNow);
  assert.deepEqual([fitted.emptyMassKg, fitted.maxTakeoffMassKg, fitted.maxCargoKg], [2000, 3300, 1150], 'the Otter\'s numbers are the Sea Eagle\'s');
  await screenshotBoth('career-hangar-otter-save-as-sea-eagle');

  await game.evaluate(() => document.getElementById('b-menu').click()); // pause: that saves
  const again = JSON.parse(await game.evaluate(() => localStorage.getItem('ff.career'))).work.hangar;
  assert.deepEqual([again.v, again.fleet, again.flown, again.plane, again.planes], [2, [
    { id: 'a1', type: 'beaver', registration: 'C-GFLA' }, { id: 'a2', type: 'seaeagle', registration: 'C-GFLT' },
  ], 'a2', undefined, undefined], 'saved as a fleet, under the new name');
  game.assertNoErrors();
});

/** Page side: in work at the home berth, changes to the aircraft `id` and puts on the paint `paintId` (bought when not owned), then pauses. */
async function changeAircraft([id, paintId]) {
  const sim = window.SeaplaneSim;
  await sim.startTask('career');
  const career = sim.service('career');
  const home = sim.world.home;
  sim.debug.reset({ x: home.x, z: home.z, headingDeg: home.heading * 180 / Math.PI });
  sim.debug.advance(2.5);
  if (career.hangar().plane !== id && career.fly(id) !== null) throw new Error('could not change to ' + id);
  if (career.hangar().paint !== paintId) {
    career.earn(5000, 'test');
    if (career.buy(paintId) !== null && career.paint(paintId) !== null) throw new Error('could not put on ' + paintId);
  }
  document.getElementById('b-menu').click(); // pause: that saves
}

test('the menu shows the aircraft flown in its paint: changed at the hangar, behind the pause menu and after a reload', async () => {
  await game.evaluate(changeAircraft, ['beaver', 'classic']);
  assert.deepEqual(await game.evaluate(menuAircraft), { mode: 'menu', task: 'career', airframe: 'beaver', model: 'beaver', drawn: 'beaver', paint: null });
  await game.reload();
  assert.deepEqual(await game.evaluate(menuAircraft), { mode: 'menu', task: null, airframe: 'beaver', model: 'beaver', drawn: 'beaver', paint: null },
    'a Beaver save shows the Beaver');

  await game.evaluate(changeAircraft, ['seaeagle', 'ocean']);
  const ocean = await game.evaluate(() => window.SeaplaneSim.aircraft.look().paint);
  assert.ok(ocean && ocean.accent === 0x1d5a8c, 'the ocean paint is on');
  assert.deepEqual(await game.evaluate(menuAircraft), { mode: 'menu', task: 'career', airframe: 'seaeagle', model: 'seaeagle', drawn: 'seaeagle', paint: ocean });
  await game.reload();
  assert.deepEqual(await game.evaluate(menuAircraft), { mode: 'menu', task: null, airframe: 'seaeagle', model: 'seaeagle', drawn: 'seaeagle', paint: ocean },
    'after a reload the menu shows the Sea Eagle in its paint');
  await screenshotBoth('career-hangar-menu-sea-eagle');

  // a lesson flies the standard aircraft, and paused it shows itself behind the menu
  await game.evaluate(() => window.SeaplaneSim.startTask('free'));
  await game.evaluate(() => window.SeaplaneSim.ui.openMenu());
  assert.deepEqual(await game.evaluate(menuAircraft), { mode: 'menu', task: 'free', airframe: 'beaver', model: 'beaver', drawn: 'beaver', paint: null },
    'a flight paused behind the menu shows itself');
  game.assertNoErrors();
});

test('the fleet: a second Beaver and more Sea Eagles, each with its own registration, five at most; saved and read back', async () => {
  await game.evaluate(async () => {
    const sim = window.SeaplaneSim;
    await sim.startTask('career');
    const home = sim.world.home;
    sim.debug.reset({ x: home.x, z: home.z, headingDeg: home.heading * 180 / Math.PI });
    sim.debug.advance(2.5);
    sim.service('career').earn(40000, 'test');
  });
  const before = await game.evaluate(openHangar);
  assert.deepEqual(before.titles.slice(0, 2), ['Your aircraft · 2 of 5', 'Buy an aircraft']);
  assert.equal(before.rows.find(row => row.id === 'beaver').button, 'Buy');
  const money = (await game.evaluate(aircraftNow)).money;

  // (the fleet is the Otter save's, converted: the Beaver C-GFLA, the Sea Eagle C-GFLT)
  // a second Beaver from the Buy row: owned and flown at once, with the next registration of the family
  await game.evaluate(() => document.querySelector('.wk-card[data-item="beaver"] .wk-buy').click());
  const second = await game.evaluate(openHangar);
  assert.equal(second.aircraft, 'Beaver C-GFLB · 550 kg or 4 seats · 5 jobs a board');
  assert.deepEqual(second.rows.filter(row => /^a\d$/.test(row.id)).map(row => [row.id, row.text.split(' ').slice(0, 3).join(' ').toUpperCase(), row.button]), [
    ['a1', 'BEAVER C-GFLA 400', 'Fly'], ['a2', 'SEA EAGLE C-GFLT', 'Fly'], ['a3', 'BEAVER C-GFLB FLYING', null],
  ]);
  await game.evaluate(() => window.SeaplaneSim.ui.closeMenu());
  const flown = await game.evaluate(aircraftNow);
  assert.equal(flown.money, money - 4000);
  assert.deepEqual([flown.hangar.flown, flown.hangar.registration, flown.emptyMassKg], ['a3', 'C-GFLB', 1560], 'the Beaver\'s airframe');

  // two Sea Eagles more: five, the hangar full
  assert.deepEqual(await game.evaluate(() => ['seaeagle', 'seaeagle', 'beaver'].map(id => window.SeaplaneSim.service('career').buy(id))), [null, null, 'full']);
  const full = await game.evaluate(openHangar);
  assert.equal(full.titles[0], 'Your aircraft · 5 of 5');
  assert.equal(full.full, 'The hangar is full: 5 aircraft.');
  assert.equal(full.rows.some(row => row.id === 'beaver' || row.id === 'seaeagle'), false, 'no aircraft to buy');
  assert.deepEqual((await game.evaluate(aircraftNow)).hangar.fleet.map(aircraft => aircraft.registration), ['C-GFLA', 'C-GFLT', 'C-GFLB', 'C-GFLC', 'C-GFLD']);
  assert.deepEqual(await game.evaluate(() => window.SeaplaneSim.service('career').freeAircraft().map(aircraft => aircraft.id)), ['a1', 'a2', 'a3', 'a4']);

  // Fly on another aircraft's row: the Sea Eagle C-GFLT
  await game.evaluate(() => document.querySelector('.wk-fleet[data-item="a2"] .wk-buy').click());
  await screenshotBoth('career-hangar-fleet-full');
  await game.evaluate(() => window.SeaplaneSim.ui.closeMenu());
  const seaEagle = await game.evaluate(aircraftNow);
  assert.deepEqual([seaEagle.hangar.flown, seaEagle.hangar.plane, seaEagle.emptyMassKg], ['a2', 'seaeagle', 2000]);

  await game.evaluate(() => document.getElementById('b-menu').click()); // pause: that saves
  await game.reload();
  const back = await game.evaluate(aircraftNow);
  assert.deepEqual([back.hangar.fleet, back.hangar.flown], [seaEagle.hangar.fleet, 'a2']);
  assert.equal((await game.evaluate(menuAircraft)).model, 'seaeagle', 'the menu shows the aircraft flown');
  game.assertNoErrors();
});
