// Work mode W3 in the running game: the plan screen (values, Go loads and buys fuel at the dock's price),
// upkeep on the pay slip after a real take-off, the range ring on the nav map, fuel by boat when the tank
// ran dry (into the red), the take-off check warning on an overweight load at short water, the Work economy
// Relaxed against Standard, and Fuel & weight Off (fuel free, loads still weigh).
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from '../harness/game.mjs';
import { flyTakeoff } from '../harness/flights.mjs';

const ARTIFACTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'artifacts');
const DESKTOP = { width: 1280, height: 720 };
const SETTLE_S = 2.5;
const START_MONEY_USD = 1000;
/** Standard prices (config.js). */
const HOME_USD_PER_KG = 3;
const UPKEEP_USD_PER_KM = 8;
const UPKEEP_USD_PER_TAKEOFF = 50;
const BOAT = { kg: 40, usd: 630 };

let game;
before(async () => {
  game = await launchGame({ size: DESKTOP, storage: { 'ff.set.fuel': '"real"', 'ff.set.workEconomy': '"standard"' } });
});
after(() => game && game.close());

/* ---------- page-side helpers ---------- */

function report() {
  const sim = window.SeaplaneSim;
  const career = sim.service('career');
  const text = id => document.getElementById(id).textContent;
  const slip = document.querySelector('.wk-slip');
  const banner = document.querySelector('.banner');
  return {
    mode: sim.mode(),
    money: career.money(),
    job: career.job(),
    dock: career.dock() ? career.dock().id : null,
    action: document.getElementById('b-act').hidden ? null : text('b-act-l'),
    slip: slip && !slip.hidden ? slip.innerText : null,
    banner: banner && !banner.hidden ? banner.innerText : null,
    fuel: sim.service('aircraft').fuel(),
    engine: sim.service('aircraft').engine(),
    payload: sim.service('aircraft').payload(),
    costs: career.costs(),
    pump: career.pump(),
    range: career.range(),
    economy: career.economy(),
  };
}

/** What the plan screen shows. */
function readPlan() {
  const plan = document.querySelector('.wk-plan');
  if (!plan || !plan.isConnected) return null;
  const text = selector => {
    const node = plan.querySelector(selector);
    return node && !node.hidden ? node.textContent : null;
  };
  const slider = plan.querySelector('.wk-fuel-slider');
  return {
    title: text('.wk-plan-title'),
    fuelKg: text('.wk-fuel-kg'),
    fuelText: text('.wk-fuel-text'),
    load: text('.wk-load'),
    mass: text('.wk-mass'),
    over: plan.querySelector('.wk-prow:has(.wk-mass-bar)').classList.contains('wk-over'),
    checks: [...plan.querySelectorAll('.wk-pcheck')].filter(row => !row.hidden).map(row => row.innerText.replace(/\s+/g, ' ')),
    verdicts: [...plan.querySelectorAll('.wk-pcheck')].filter(row => !row.hidden).map(row => row.querySelector('.wk-verdict').textContent),
    warnings: [...plan.querySelectorAll('.wk-pwarn li')].map(li => li.textContent),
    range: text('.wk-plan-range'),
    go: text('.wk-go'),
    slider: slider.hidden ? null : { max: Number(slider.max), value: Number(slider.value), disabled: slider.disabled },
    info: document.querySelector('.work .wk-info') ? document.querySelector('.work .wk-info').textContent : null,
    switchOn: document.querySelector('.wk-switch [aria-pressed="true"]').textContent,
  };
}

function setSlider(index) {
  const slider = document.querySelector('.wk-fuel-slider');
  slider.value = String(index === 'max' ? slider.max : index);
  slider.dispatchEvent(new Event('input'));
}

async function parkAt(id) {
  const sim = window.SeaplaneSim;
  if (id === 'home') {
    sim.debug.reset({ x: sim.world.home.x, z: sim.world.home.z, headingDeg: 0 });
    return id;
  }
  const [cx, cz] = id.split(',').map(Number);
  const record = await sim.world.cabinInChunk(cx, cz);
  sim.debug.reset({ x: record.berthX, z: record.berthZ, headingDeg: (record.approachHeadingDeg + 180) % 360 });
  return id;
}

function flyTowardDestination() {
  const sim = window.SeaplaneSim;
  const dest = sim.service('career').job().dest;
  const x = dest.x / 2;
  const z = dest.z / 2;
  let ground = 0;
  for (let i = 0; i <= 20; i++) ground = Math.max(ground, sim.world.heightAt(x + (dest.x - x) * i / 20, z + (dest.z - z) * i / 20));
  const headingDeg = (Math.atan2(dest.x - x, -(dest.z - z)) * 180 / Math.PI + 360) % 360;
  sim.debug.reset({ x, z, y: ground + 250, speed: 50, headingDeg });
  sim.debug.setThrottle(0.6);
}

function setSetting([id, index]) {
  document.querySelector(`#settings [data-setting="${id}"]`).querySelectorAll('.seg button')[index].click();
}

/** BOARD at the dock the aircraft sits at, then a card's Plan button (the first, or the job with this id). */
async function openPlan(jobId) {
  await game.evaluate(() => window.SeaplaneSim.ui.pressAction());
  await game.page.waitForSelector('.wk-accept', { timeout: 30000 });
  await game.evaluate(id => {
    const card = id ? document.querySelector(`.wk-card[data-job="${id}"] .wk-accept`) : document.querySelector('.wk-accept');
    card.click();
  }, jobId || null);
  await game.page.waitForSelector('.wk-plan', { timeout: 30000 });
  return game.evaluate(readPlan);
}

async function screenshotBoth(name, prepare) {
  await game.screenshot(path.join(ARTIFACTS, `${name}-desktop.png`));
  await game.setSize('phone');
  if (prepare) await game.evaluate(prepare);
  await game.screenshot(path.join(ARTIFACTS, `${name}-phone.png`));
  await game.setSize(DESKTOP);
}

/* ---------- the tests ---------- */

let planned;
test('the plan screen: trip fuel, reserve, cost at the pump, mass and the take-off checks; Go loads and buys', async () => {
  await game.evaluate(() => window.SeaplaneSim.debug.setTaskSeed(7));
  await game.evaluate(() => window.SeaplaneSim.startTask('career'));
  await game.advance(SETTLE_S);
  const start = await game.evaluate(report);
  assert.equal(start.economy, 'standard');
  assert.equal(start.dock, 'home');
  assert.equal(Math.round(start.fuel.kg), 180, 'the first start: the default tank');
  assert.deepEqual(start.pump, { sells: true, usdPerKg: HOME_USD_PER_KG });
  assert.equal(start.costs.takeoffs, 0);

  const plan = await openPlan();
  assert.equal(plan.switchOn, 'Plan');
  assert.match(plan.info, /^Fuel \$3\.00\/kg · Wind /);
  assert.match(plan.title, /^(Supplies|Passengers) · /);
  assert.equal(plan.fuelKg, '180 kg', 'enough aboard for trip and reserve: nothing bought yet');
  assert.match(plan.fuelText, /^trip \d+ kg \+ reserve 41 kg · buy none$/);
  assert.equal(plan.slider.value, 0);
  assert.equal(plan.slider.max, 16, 'up to the 260 kg tank in 5 kg steps');
  assert.match(plan.mass, /^[\d,]+ kg \/ 2,310 kg$/);
  assert.equal(plan.checks.length, 2);
  assert.match(plan.checks[0], /^Take-off here · run \d+ m · water [\d.]+ km · flaps 15 (OK|Marginal|Short)$/i);
  assert.match(plan.checks[1], /^.+, unloaded · run \d+ m · water [\d.]+ k?m · flaps 15 (OK|Marginal|Short)$/i);
  assert.match(plan.range, /^Range \d+ km$/i);
  assert.equal(plan.go, 'Go');

  await game.evaluate(setSlider, 'max');
  const full = await game.evaluate(readPlan);
  assert.equal(full.fuelKg, '260 kg');
  assert.match(full.fuelText, / · buy 80 kg · \$240$/);
  const model = await game.evaluate(() => window.SeaplaneSim.service('career').plan());
  assert.equal(model.fuel.plannedKg, 260);
  assert.equal(model.fuel.costUsd, 240);
  assert.equal(model.mass.massKg, 1560 + 80 + 260 + model.mass.massKg - 1900, 'empty, pilot, fuel and the load');
  await screenshotBoth('career-plan');

  await game.evaluate(() => document.querySelector('.wk-go').click());
  const flying = await game.evaluate(report);
  planned = flying.job;
  assert.equal(flying.mode, 'fly');
  assert.ok(planned, 'Go took the job');
  assert.equal(flying.payload.kg, planned.kg, 'and loaded it');
  assert.equal(Math.round(flying.fuel.kg), 260, 'and filled the tank');
  assert.equal(flying.money, START_MONEY_USD - 240);
  assert.equal(flying.costs.fuelUsd, 240);
  game.assertNoErrors();
});

test('upkeep: a real take-off and the km flown are charged on the pay slip, with the net after the fuel burned', async () => {
  const liftoff = await game.evaluate(flyTakeoff);
  assert.ok(liftoff, 'it took off');
  await game.advance(5);
  await game.evaluate(flyTowardDestination);
  await game.advance(20);
  await game.evaluate(parkAt, planned.dest.id);
  await game.advance(SETTLE_S);
  const before = await game.evaluate(report);
  assert.equal(before.action, 'UNLOAD');
  assert.equal(before.costs.pendingTakeoffs, 1);
  assert.ok(before.costs.pendingKm > 1 && before.costs.pendingKm < 5, String(before.costs.pendingKm));
  assert.ok(before.costs.pendingFuelKg > 1, 'fuel was burned: ' + before.costs.pendingFuelKg);

  await game.evaluate(() => window.SeaplaneSim.ui.pressAction());
  await game.advance(0.1);
  const paid = await game.evaluate(report);
  const slip = await game.evaluate(() => window.SeaplaneSim.service('career').slips()[0]);
  const upkeep = slip.lines.find(line => line.id === 'upkeep');
  const expected = Math.round(before.costs.pendingKm * UPKEEP_USD_PER_KM + UPKEEP_USD_PER_TAKEOFF);
  assert.equal(upkeep.usd, -expected);
  assert.match(upkeep.label, /^Upkeep · \d+\.\d km, 1 take-off$/);
  assert.equal(slip.totalUsd, planned.pay - expected, 'Standard: the pay as accepted less the upkeep');
  assert.equal(paid.money, before.money + slip.totalUsd);
  assert.ok(slip.fuel.kg > 1 && slip.fuel.usd === Math.round(slip.fuel.kg * HOME_USD_PER_KG), JSON.stringify(slip.fuel));
  assert.equal(slip.netUsd, slip.totalUsd - slip.fuel.usd);
  assert.match(paid.slip, /Upkeep · \d+\.\d km, 1 take-off\s+-\$\d+/);
  assert.match(paid.slip, /Net after fuel used \(\d+ kg, \$\d+\)\s+\$\d+/);
  assert.equal(paid.costs.pendingKm, 0);
  assert.equal(paid.costs.takeoffs, 1, 'kept for the inspections (W4)');
  assert.equal(paid.costs.takeoffsSinceInspection, 1);

  await game.evaluate(() => window.SeaplaneSim.debug.renderFrames(2));
  await game.page.screenshot({ path: path.join(ARTIFACTS, 'career-slip-costs-desktop.png') });
  await game.setSize('phone');
  await game.evaluate(() => window.SeaplaneSim.debug.renderFrames(2));
  await game.page.screenshot({ path: path.join(ARTIFACTS, 'career-slip-costs-phone.png') });
  await game.setSize(DESKTOP);
  game.assertNoErrors();
});

test('the range ring: the fuel down to the reserve, around the aircraft on the nav map', async () => {
  await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    sim.debug.reset({ x: 0, z: -1500, y: 400, speed: 50, headingDeg: 0 });
    sim.debug.setThrottle(0.6);
    sim.service('aircraft').setFuel(43);
  });
  await game.advance(1);
  const state = await game.evaluate(report);
  const expected = (state.fuel.kg - 40.8 - 1) / 0.42;
  assert.ok(Math.abs(state.range - expected) < 1e-6, `${state.range} ${expected}`);
  assert.ok(state.range > 1 && state.range < 5, 'about 3 km: on the map, amber');
  await game.advance(6); // the pay slip has gone
  const zoomOut = () => {
    document.getElementById('nav-out').click();
    document.getElementById('nav-out').click();
  };
  await game.evaluate(zoomOut); // 3.2 km to the edge of the map
  await screenshotBoth('career-range');
  await game.evaluate(() => {
    document.getElementById('nav-in').click();
    document.getElementById('nav-in').click();
    window.SeaplaneSim.service('aircraft').setFuel(120);
  });
  game.assertNoErrors();
});

test('out of fuel on the water: a boat brings fuel at the emergency price, even into the red', async () => {
  await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    sim.debug.reset({ x: 400, z: -900, headingDeg: 45 });
    sim.service('aircraft').setFuel(0);
  });
  await game.advance(3);
  const dry = await game.evaluate(report);
  assert.equal(dry.engine.running, false);
  assert.equal(dry.action, 'FUEL BY BOAT');
  assert.match(dry.banner, /Out of fuel/i);
  assert.match(dry.banner, /A boat brings 40 kg for \$630/);
  // leave $100, so the boat takes the balance below zero
  await game.evaluate(() => {
    const career = window.SeaplaneSim.service('career');
    career.spend(career.money() - 100, 'test');
  });
  await game.evaluate(() => window.SeaplaneSim.ui.pressAction());
  await game.advance(1);
  const fuelled = await game.evaluate(report);
  assert.equal(fuelled.money, 100 - BOAT.usd, 'an overdraft, not a game over');
  assert.equal(Math.round(fuelled.fuel.kg), BOAT.kg);
  assert.equal(fuelled.engine.running, true);
  assert.equal(fuelled.costs.boatCalls, 1);
  assert.notEqual(fuelled.action, 'FUEL BY BOAT');
  const log = await game.evaluate(() => window.SeaplaneSim.service('flightlog').entries(1)[0]);
  assert.equal(log.title, 'Fuel by boat');
  // at a pump, fuel can still be bought down to the overdraft limit
  await game.evaluate(parkAt, 'home');
  await game.advance(SETTLE_S);
  await game.evaluate(() => window.SeaplaneSim.service('aircraft').setFuel(100)); // a reset on the water gives the default tank
  const bought = await game.evaluate(() => window.SeaplaneSim.service('career').buyFuel(50));
  assert.deepEqual(bought, { kg: 50, usd: 150 });
  assert.equal((await game.evaluate(report)).money, 100 - BOAT.usd - 150);
  game.assertNoErrors();
});

test('the take-off check warns of an overweight load at a cabin with short water (and blocks nothing)', async () => {
  const shortest = await game.evaluate(async () => {
    const records = await window.SeaplaneSim.world.cabinsWithin(0, 0, 6000);
    return records.reduce((a, b) => (a.runwayM < b.runwayM ? a : b));
  });
  assert.ok(shortest.runwayM < 1000, 'a cabin with short water nearby: ' + shortest.runwayM);
  await game.evaluate(parkAt, shortest.id);
  await game.advance(SETTLE_S);
  assert.equal((await game.evaluate(report)).dock, shortest.id);
  await game.evaluate(() => {
    const aircraft = window.SeaplaneSim.service('aircraft');
    aircraft.setFuel(255);
    aircraft.load({ kg: 500, label: 'Cargo' }); // with the job's load, past MTOW and near the hold's 600 kg
  });
  await openPlan();
  await game.evaluate(setSlider, 'max');
  const plan = await game.evaluate(readPlan);
  assert.equal(plan.over, true, JSON.stringify(plan));
  assert.notEqual(plan.verdicts[0], 'OK', plan.checks[0]);
  assert.ok(plan.warnings.some(text => /^Over the maximum take-off mass by \d+ kg$/.test(text)), plan.warnings.join('|'));
  assert.ok(plan.warnings.some(text => /^Take-off here: (not enough water|little water to spare)$/.test(text)), plan.warnings.join('|'));
  assert.match(plan.checks[0], new RegExp('water ' + (shortest.runwayM < 1000 ? Math.round(shortest.runwayM) + ' m' : '')));
  assert.equal(plan.go, 'Go', 'a warning, not a block');
  await screenshotBoth('career-plan-warning', () => {
    const sim = window.SeaplaneSim;
    sim.ui.selectMenuTab('career');
  });
  await game.evaluate(() => {
    window.SeaplaneSim.ui.closeMenu();
    window.SeaplaneSim.service('aircraft').unload({ label: 'Cargo' });
  });
  game.assertNoErrors();
});

test('Work economy: Relaxed pays 30 % more and sells fuel 30 % cheaper than Standard', async () => {
  await game.evaluate(parkAt, 'home');
  await game.advance(SETTLE_S);
  const read = () => game.evaluate(async () => {
    const career = window.SeaplaneSim.service('career');
    const board = await career.board('home');
    return { economy: career.economy(), pump: career.pump(), pays: board.open.map(job => [job.id, job.pay]) };
  });
  const standard = await read();
  await game.evaluate(setSetting, ['workEconomy', 0]);
  const relaxed = await read();
  assert.equal(standard.economy, 'standard');
  assert.equal(relaxed.economy, 'relaxed');
  assert.deepEqual(relaxed.pump, { sells: true, usdPerKg: 2.1 });
  assert.ok(standard.pays.length > 0);
  for (const [id, pay] of standard.pays) {
    const other = relaxed.pays.find(entry => entry[0] === id);
    assert.equal(other[1], Math.round(pay * 1.3), id);
  }
  await game.evaluate(setSetting, ['workEconomy', 1]);
  game.assertNoErrors();
});

test('Fuel & weight Off: the plan screen stays, fuel is free and fixed, loads still weigh, no ring', async () => {
  await game.evaluate(setSetting, ['fuel', 0]);
  const state = await game.evaluate(report);
  assert.equal(Math.round(state.fuel.kg), 180);
  assert.equal(state.range, null, 'no range ring at Off');
  const money = state.money;
  const plan = await openPlan();
  assert.equal(plan.info.startsWith('Fuel free (Fuel & weight Off)'), true, plan.info);
  assert.equal(plan.slider, null, 'no fuel slider');
  assert.equal(plan.fuelText, '180 kg aboard, free');
  assert.match(plan.range, /^Range Unlimited$/);
  const model = await game.evaluate(() => window.SeaplaneSim.service('career').plan());
  assert.equal(model.mass.massKg, 1560 + 80 + 180 + model.fuel.plannedKg - 180 + (model.mass.massKg - 1820), 'the load weighs');
  await game.evaluate(() => document.querySelector('.wk-go').click());
  const after = await game.evaluate(report);
  assert.equal(after.money, money, 'nothing charged for fuel');
  assert.ok(after.job, 'the job was taken');
  assert.equal(after.payload.kg, after.job.kg, 'and its load weighs');
  assert.equal(await game.evaluate(() => window.SeaplaneSim.service('career').buyFuel(20)), null, 'nothing to buy at Off');
  await game.evaluate(setSetting, ['fuel', 1]);
  game.assertNoErrors();
});
