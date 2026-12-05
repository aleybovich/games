// Work mode, the hangar in the running game: the Work tab's Board | Hangar switch; upgrades are bought at
// a dock with the money earned and change the aircraft at once (through aircraft.fit) and the boards; the
// hangar is saved and fitted again on Continue work; free flight and the missions fly the standard aircraft.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from '../harness/game.mjs';

const ARTIFACTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'artifacts');
const DESKTOP = { width: 1280, height: 720 };
/** Longer than the time the aircraft has to sit at a berth (BERTH_DWELL_S). */
const SETTLE_S = 2.5;
const START_MONEY_USD = 500;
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
    rows: [...document.querySelectorAll('.wk-card')].map(row => ({
      id: row.dataset.item, text: row.innerText.replace(/\s+/g, ' '), button: row.querySelector('.wk-buy') ? row.querySelector('.wk-buy').textContent : null,
    })),
  };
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
  assert.equal(hangar.meta, '$500');
  assert.equal(hangar.aircraft, 'Beaver · 400 kg or 4 seats · 3 jobs a board');
  assert.equal(hangar.note, null, 'at the home dock');
  const upgrades = hangar.rows.filter(row => UPGRADE_IDS.includes(row.id));
  assert.deepEqual(upgrades.map(row => row.id), UPGRADE_IDS);
  for (const row of upgrades) {
    assert.match(row.text, /\$[\d,]+ .+\.$/, row.text);
    assert.equal(row.button, null, 'too dear for the starting money: no Buy button');
  }
  assert.match(hangar.rows.find(row => row.id === 'beaver').text, /^Beaver FLYING/i);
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
  assert.equal(after.aircraft, 'Beaver · 400 kg or 4 seats · 5 jobs a board');
  assert.equal(after.meta, '$19,300');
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

test('the hangar is saved: after a reload Continue work flies the fitted aircraft; free flight the standard one', async () => {
  await game.evaluate(() => document.getElementById('b-menu').click()); // pause: that saves
  await game.reload();
  const menu = await game.evaluate(aircraftNow);
  assert.deepEqual(menu.hangar.upgrades, UPGRADE_IDS);
  assert.deepEqual([menu.power, menu.lift, menu.drag], [1, 1, 1], 'not fitted before work is continued');

  await game.evaluate(() => window.SeaplaneSim.startTask('career'));
  const working = await game.evaluate(aircraftNow);
  assert.deepEqual([working.power, working.lift, working.drag, working.maxTakeoffMassKg], [1.12, 1.15, 0.85, 2460]);

  await game.evaluate(() => window.SeaplaneSim.startTask('free'));
  const free = await game.evaluate(aircraftNow);
  assert.deepEqual([free.power, free.lift, free.drag, free.maxTakeoffMassKg, free.crewKg], [1, 1, 1, 2310, 160], 'free flight flies the standard aircraft');
  assert.equal(free.money, working.money);
  game.assertNoErrors();
});
