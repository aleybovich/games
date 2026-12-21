// Weather and wind bonuses on the work mode's cards (PLAN 1.2, row WG; ARCHITECTURE 4.18.2). The wind and the weather
// are set through their services: in a calm, clear midday a board has no bonus; in fog and a gusty wind every card
// on the next board drawn shows one reason and the pay with it. A card keeps the conditions it was drawn in (clear
// skies again, a reload), and its bonus is a line of its own on the pay slip. Phone screenshots (844x390, text size
// Small and Medium) go to tests/artifacts/bonus/.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { layAlongside, unloadAll } from '../harness/alongside.mjs';
import { launchGame } from '../harness/game.mjs';

const ARTIFACTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'artifacts', 'bonus');
/** Longer than the time the aircraft has to sit at a berth (BERTH_DWELL_S). */
const SETTLE_S = 2.5;
const SCREENSHOT_FRAMES = 6;
const NBSP = ' ';

let game;
before(async () => {
  game = await launchGame({ size: 'phone', touch: true, storage: { 'ff.set.wind': '"real"' } });
  await game.evaluate(() => window.SeaplaneSim.debug.setTaskSeed(11));
  await game.evaluate(() => window.SeaplaneSim.startTask('career'));
  await game.advance(SETTLE_S);
});
after(() => game && game.close());

/* ---------- page-side helpers ---------- */

/** The cards of a dock's board as the service gives them: [{ id, dest, pay, bonus, skill }]. */
async function boardOf(dockId) {
  const board = await window.SeaplaneSim.service('career').board(dockId);
  return board.jobs.map(job => ({ id: job.id, dest: job.dest.id, pay: job.pay, bonus: job.bonus || null, skill: !!job.skill }));
}

/** The nearest cabin to home: its id. */
async function nearCabin() {
  const records = await window.SeaplaneSim.world.cabinsWithin(0, 0, 7000);
  return records[0].id;
}

/** At rest at a dock's berth ('home' or a cabin id), nose out. */
async function parkAt(id) {
  const sim = window.SeaplaneSim;
  let berth = { x: sim.world.home.x, z: sim.world.home.z, headingDeg: sim.world.home.heading * 180 / Math.PI };
  if (id !== 'home') {
    const [cx, cz] = id.split(',').map(Number);
    const record = await sim.world.cabinInChunk(cx, cz);
    berth = { x: record.berthX, z: record.berthZ, headingDeg: (record.approachHeadingDeg + 180) % 360 };
  }
  sim.debug.reset(berth);
  return berth;
}

/** The Work tab's cards as drawn: their job id, the bonus line and the pay. */
function shownCards() {
  return [...document.querySelectorAll('.wk-card')].map(card => ({
    id: card.dataset.job,
    bonus: card.querySelector('.wk-bonus') ? card.querySelector('.wk-bonus').textContent : null,
    pay: card.querySelector('.wk-pay').textContent,
    text: card.innerText.replace(/\s+/g, ' '),
  }));
}

function money(usd) {
  return '$' + String(Math.round(usd)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** Screenshots at the phone size with Small and Medium text. */
async function shootBoth(name) {
  for (const size of ['small', 'medium']) {
    await game.evaluate(value => window.SeaplaneSim.ui.setTextSize(value), size);
    // the view has settled for the first picture; the second only changes the text size (two frames for the HUD)
    await game.screenshot(path.join(ARTIFACTS, `${name}-${size}.png`), { frames: size === 'small' ? SCREENSHOT_FRAMES : 2 });
  }
  await game.evaluate(() => window.SeaplaneSim.ui.setTextSize('small'));
}

/* ---------- the tests ---------- */

let cabinId;
let cabinBoard;
test('a calm, clear midday: no card has a bonus, the pay is the pay', async () => {
  const calm = await game.evaluate(() => window.SeaplaneSim.service('wind').override({ speedKt: 0, fromDeg: 0 }));
  assert.equal(calm, true, 'Wind Real takes an override');
  const sky = await game.evaluate(() => {
    const atmosphere = window.SeaplaneSim.service('atmosphere');
    return { weather: atmosphere.weather(), phase: atmosphere.phase(), dark: atmosphere.minutesToDark() };
  });
  assert.deepEqual(sky, { weather: 'clear', phase: 'day', dark: Infinity }, 'Clear and Midday, the clock standing');
  cabinId = await game.evaluate(nearCabin);
  cabinBoard = await game.evaluate(boardOf, cabinId);
  assert.ok(cabinBoard.length >= 3);
  for (const card of cabinBoard) assert.equal(card.bonus, null, card.id);
  game.assertNoErrors();
});

let homeBoard;
test('fog and a gusty wind: every card of the next board shows one reason and the pay with it', async () => {
  await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    sim.service('wind').override({ speedKt: 20, fromDeg: 250, gustKt: 27 });
    sim.service('atmosphere').setWeather('fog', { seconds: 0 });
  });
  await game.advance(0.5);
  await game.evaluate(parkAt, 'home');
  await game.advance(SETTLE_S);
  assert.equal(await game.evaluate(() => window.SeaplaneSim.ui.pressAction()), true, 'BOARD');
  await game.page.waitForSelector('.wk-card .wk-bonus', { timeout: 30000 });
  homeBoard = await game.evaluate(boardOf, 'home');
  const shown = await game.evaluate(shownCards);
  assert.equal(shown.length, homeBoard.length);
  for (const card of homeBoard) {
    assert.ok(card.bonus, 'a bonus on ' + card.id);
    assert.ok(card.bonus.reasons.includes('fog'), card.bonus.reasons.join());
    assert.ok(card.bonus.share >= 0.2 && card.bonus.share <= 0.3);
    assert.equal(card.bonus.usd, Math.round(card.pay * card.bonus.share));
    const drawn = shown.find(item => item.id === card.id);
    assert.equal(drawn.bonus, card.bonus.text);
    assert.match(drawn.bonus, new RegExp('^fog.*: \\+(20|25|30)' + NBSP + '%$'));
    assert.equal(drawn.pay, money(card.pay + card.bonus.usd), 'the pay shown includes the bonus');
  }
  assert.deepEqual(await game.evaluate(boardOf, cabinId), cabinBoard, 'a board drawn in the calm keeps its cards');
  await shootBoth('board');
  await game.evaluate(() => window.SeaplaneSim.ui.closeMenu());
  game.assertNoErrors();
});

test('a card keeps the conditions it was drawn in: clear skies again, and a reload', async () => {
  await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    sim.service('wind').override({ speedKt: 0, fromDeg: 0 });
    sim.service('atmosphere').setWeather('clear', { seconds: 0 });
  });
  await game.advance(0.5);
  assert.deepEqual(await game.evaluate(boardOf, 'home'), homeBoard, 'the same bonuses in clear weather');
  const saved = await game.evaluate(() => JSON.parse(localStorage.getItem('ff.career')).work.outlook);
  assert.equal(saved.round, 0);
  // kept under the card's id and where it goes (outlook-model.js keptKey)
  for (const card of homeBoard) assert.equal(saved.cards[card.id + '>' + card.dest].weather, 'fog', 'kept with the journey: ' + card.id);

  await game.reload();
  assert.deepEqual(await game.evaluate(boardOf, 'home'), homeBoard, 'after a reload, before Continue');
  await game.evaluate(() => {
    window.SeaplaneSim.ui.selectMenuTab('career');
    document.getElementById('b-go').click();
  });
  await game.advance(SETTLE_S);
  assert.equal(await game.evaluate(() => window.SeaplaneSim.activeTaskId()), 'career');
  assert.deepEqual(await game.evaluate(boardOf, 'home'), homeBoard, 'and working again');
  game.assertNoErrors();
});

test('the pay slip has the bonus as a line of its own', async () => {
  const card = homeBoard.find(item => !item.skill) || homeBoard[0];
  await game.evaluate(parkAt, 'home');
  await game.advance(SETTLE_S);
  const job = await game.evaluate(id => window.SeaplaneSim.service('career').accept(id), card.id);
  assert.ok(job, 'taken');
  assert.deepEqual(job.bonus, card.bonus, 'the job carries its bonus');
  const moneyBefore = await game.evaluate(() => window.SeaplaneSim.service('career').money());

  await game.evaluate(() => window.SeaplaneSim.service('atmosphere').setWeather('fog', { seconds: 0 }));
  await game.evaluate(layAlongside, [job.dest.id]);
  await game.advance(SETTLE_S);
  assert.equal(await game.evaluate(() => document.getElementById('b-act-l').textContent), 'UNLOAD');
  const slip = await unloadAll(game); // a load of goods is carried out by the dock hands first
  assert.ok(slip, 'paid');
  const weather = slip.lines.find(line => line.id === 'weather');
  assert.deepEqual(weather, { id: 'weather', label: card.bonus.label, usd: card.bonus.usd });
  assert.equal(slip.lines[0].usd, job.pay, 'the pay line is the pay without the bonus');
  assert.equal(slip.lines[1].id, 'weather', 'right after the pay');
  assert.equal(slip.totalUsd, slip.lines.reduce((sum, line) => sum + line.usd, 0));
  const after = await game.evaluate(() => ({
    money: window.SeaplaneSim.service('career').money(),
    text: document.querySelector('.wk-slip').innerText,
  }));
  assert.equal(after.money, moneyBefore + slip.totalUsd);
  assert.ok(after.text.includes(card.bonus.label), after.text);
  assert.ok(after.text.includes('+' + money(card.bonus.usd)), after.text);
  await shootBoth('slip');
  game.assertNoErrors();
});
