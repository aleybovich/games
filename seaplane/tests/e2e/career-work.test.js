// Work mode in the running game: the Work tab starts the journey at home; BOARD at a berth pauses on the
// board; Take loads the aircraft and sets the objective and target; UNLOAD at the destination's berth pays
// and shows the pay slip (a tip for a smooth landing, the streak, the fuel put in); the journey is saved
// anywhere and resumed where it was; boards are the same after a reload and post on played time, whoever delivers;
// a crash rewound keeps the job taken before the moment gone back to (its card stays taken; the clock goes back with
// the flight), given up it costs a repair and the job (back on its board); a tow; free flight and missions leave it alone.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { layAlongside, unloadAll } from '../harness/alongside.mjs';
import { launchGame } from '../harness/game.mjs';
import { isPosted } from '../../js/features/career/posting-model.js';

const ARTIFACTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'artifacts');
const DESKTOP = { width: 1280, height: 720 };
/** Longer than the time the aircraft has to sit at a berth (BERTH_DWELL_S). */
const SETTLE_S = 2.5;
const START_MONEY_USD = 300;
const CREW_KG = 80;
const TANK_KG = 260;
const FUEL_USD_PER_KG = 2;
/** At Easy, the default: half of REPAIR_USD. */
const REPAIR_EASY_USD = 150;
const TOW_USD = 50;
const EASY_PAY_FACTOR = 1.3;
/** Brought to a dock (a tow, a repair) the Beaver lies 2.9 m ahead of the berth point, clear of the dock (sim.world.berthPose), and idles on a little. */
const PARKED_WITHIN_M = 4.5;

let game;
before(async () => {
  game = await launchGame({ size: DESKTOP, storage: { 'ff.set.fuel': '"real"' } });
  await game.evaluate(listen);
});
after(() => game && game.close());

/* ---------- page-side helpers ---------- */

/** Records the work events (again after a reload). */
function listen() {
  window.workEvents = [];
  for (const name of ['job:accepted', 'job:done', 'job:lost']) {
    window.SeaplaneSim.on(name, payload => window.workEvents.push({ name, id: payload.job.id, reason: payload.reason }));
  }
}

/** What the work mode shows and holds now. */
function report() {
  const sim = window.SeaplaneSim;
  const career = sim.service('career');
  const text = id => document.getElementById(id).textContent;
  const slip = document.querySelector('.wk-slip');
  const chip = document.querySelector('.wk-chip-v');
  const saved = JSON.parse(localStorage.getItem('ff.career') || 'null');
  return {
    mode: sim.mode(),
    task: sim.activeTaskId(),
    money: career.money(),
    job: career.job(),
    streak: career.streak(),
    dock: career.dock() ? career.dock().id : null,
    target: sim.map.target(),
    action: document.getElementById('b-act').hidden ? null : text('b-act-l'),
    objective: document.getElementById('obj').hidden ? null : text('obj-t') + ' | ' + text('obj-s'),
    chip: chip && chip.isConnected ? chip.textContent : null,
    slip: slip && !slip.hidden ? slip.innerText : null,
    payload: sim.service('aircraft').payload(),
    fuelKg: sim.service('aircraft').fuel().kg,
    work: saved && saved.work,
    clockS: career.company().clockS,
    events: window.workEvents.slice(),
  };
}

/**
 * Puts the aircraft at rest at a dock's berth ('home' or a cabin id), nose out, with `fuelKg` in the tank
 * (a debug reset gives the default aircraft: the career loads its cargo again, the test sets the fuel).
 */
async function parkAt([id, fuelKg]) {
  const sim = window.SeaplaneSim;
  let berth = { x: sim.world.home.x, z: sim.world.home.z, headingDeg: sim.world.home.heading * 180 / Math.PI };
  if (id !== 'home') {
    const [cx, cz] = id.split(',').map(Number);
    const record = await sim.world.cabinInChunk(cx, cz);
    berth = { x: record.berthX, z: record.berthZ, headingDeg: (record.approachHeadingDeg + 180) % 360 };
  }
  sim.debug.reset(berth);
  sim.service('aircraft').setFuel(fuelKg);
  return berth;
}

/** Level in the air halfway to the job's destination, heading for it, well above the ground. */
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
  return { x, z, headingDeg };
}

function pressAction() {
  return window.SeaplaneSim.ui.pressAction();
}

/** BOARD, then Take on the first card: the job is loaded and the flight goes on. Returns the job. */
async function takeFirstJob() {
  assert.equal(await game.evaluate(pressAction), true);
  await game.page.waitForSelector('.wk-accept', { timeout: 30000 });
  await game.evaluate(() => document.querySelector('.wk-accept').click());
  return (await game.evaluate(report)).job;
}

/**
 * Lays a float against the job's destination dock with `fuelKg` aboard, waits for the berth and presses UNLOAD; a
 * load of goods is paid once the dock hands have carried it out. Returns the state and the slip.
 */
async function deliverAt(job, fuelKg) {
  await game.evaluate(layAlongside, [job.dest.id, fuelKg]);
  await game.advance(SETTLE_S);
  assert.equal((await game.evaluate(report)).action, 'UNLOAD');
  const slip = await unloadAll(game);
  assert.ok(slip, 'paid');
  return { state: await game.evaluate(report), slip };
}

function lineUsd(slip, id) {
  const line = slip.lines.find(entry => entry.id === id);
  return line ? line.usd : null;
}

/** The boxes of the work HUD and of the controls nothing may cover. */
function layout() {
  const rect = selector => {
    const el = document.querySelector(selector);
    if (!el || el.hidden || !el.isConnected) return null;
    const r = el.getBoundingClientRect();
    return r.width && r.height ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : null;
  };
  return {
    slip: rect('.wk-slip'), chip: rect('.wk-chip'),
    controls: { throttle: rect('.thr .track'), action: rect('#b-act'), flaps: rect('#b-flaps'), objective: rect('#obj'), map: rect('#nav'), menu: rect('#b-menu') },
  };
}

function overlaps(a, b) {
  return !!a && !!b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

async function assertClearOfControls(label) {
  const box = await game.evaluate(layout);
  for (const [name, control] of Object.entries(box.controls)) {
    assert.ok(!overlaps(box.slip, control), `${label}: the pay slip covers ${name}`);
    assert.ok(!overlaps(box.chip, control), `${label}: the money chip covers ${name}`);
  }
}

async function screenshotBoth(name) {
  await game.screenshot(path.join(ARTIFACTS, `${name}-desktop.png`));
  await game.setSize('phone');
  await game.screenshot(path.join(ARTIFACTS, `${name}-phone.png`));
  await game.setSize(DESKTOP);
}

/* ---------- the tests ---------- */

test('the Work tab starts the journey at home: starting money, the pilot alone, a full tank', async () => {
  const tab = await game.evaluate(() => {
    window.SeaplaneSim.ui.selectMenuTab('career');
    const go = document.getElementById('b-go');
    return { title: document.querySelector('#menu-tabs [data-tab="career"]').textContent, go: go.hidden ? null : go.textContent,
      intro: document.querySelector('.work .wk-status').textContent };
  });
  assert.equal(tab.title, 'Work');
  assert.equal(tab.go, 'Start flying');
  assert.match(tab.intro, /^Pick a job from a dock/);

  await game.evaluate(() => window.SeaplaneSim.debug.setTaskSeed(7));
  await game.evaluate(() => document.getElementById('b-go').click());
  await game.advance(SETTLE_S);
  const state = await game.evaluate(report);
  assert.equal(state.mode, 'fly');
  assert.equal(state.task, 'career');
  assert.equal(state.money, START_MONEY_USD);
  assert.equal(state.payload.crewKg, CREW_KG, 'work flies the pilot alone');
  assert.ok(state.fuelKg > TANK_KG - 1, `a full tank: ${state.fuelKg}`);
  assert.equal(state.dock, 'home');
  assert.equal(state.action, 'BOARD');
  assert.equal(state.objective, 'Home dock | Press BOARD for the jobs posted here.');
  assert.equal(state.target, null, 'at the dock with the jobs: no target');
  assert.equal(state.chip, '$300');
  assert.equal(state.work.started, true);
  assert.equal(await game.evaluate(() => window.SeaplaneSim.service('career').level()), 'easy');
  game.assertNoErrors();
});

test('BOARD pauses on the board: three cards, each with where, what and the pay', async () => {
  assert.equal(await game.evaluate(pressAction), true);
  await game.page.waitForSelector('.wk-accept', { timeout: 30000 });
  const board = await game.evaluate(() => ({
    mode: window.SeaplaneSim.mode(),
    tab: window.SeaplaneSim.ui.activeMenuTab(),
    go: document.getElementById('b-go').hidden,
    resume: !document.getElementById('b-resume').hidden,
    title: document.querySelector('.wk-title').textContent,
    meta: document.querySelector('.wk-meta').textContent,
    cards: [...document.querySelectorAll('.wk-card')].map(card => card.innerText.replace(/\s+/g, ' ')),
  }));
  assert.equal(board.mode, 'menu', 'the flight waits behind the board');
  assert.equal(board.tab, 'career');
  assert.equal(board.go, true, 'no Start button while working: Resume goes back');
  assert.equal(board.resume, true);
  assert.equal(board.title, 'Home dock');
  assert.equal(board.meta, '$300');
  assert.equal(board.cards.length, 3, board.cards.join('\n'));
  for (const card of board.cards) {
    assert.match(card, /\$[\d,]+ \d+\.\d km [NESW]{1,2} · .+ TAKE$/i, card);
  }
  const jobs = await game.evaluate(async () => (await window.SeaplaneSim.service('career').board()).jobs);
  assert.equal(jobs.length, 3, 'the service sees the same board');
  assert.equal(new Set(jobs.map(job => job.dest.id)).size, 3, 'three different places');
  await screenshotBoth('career-board');
});

let first;
test('Take loads the job and goes back to the flight with an objective, a target and the chip', async () => {
  await game.evaluate(() => document.querySelector('.wk-accept').click());
  const state = await game.evaluate(report);
  first = state.job;
  assert.equal(state.mode, 'fly');
  assert.ok(first && first.dest && first.kg > 0);
  assert.equal(first.origin.id, 'home');
  assert.equal(first.newPlace, true, 'nothing is found yet: every cabin is a new place');
  assert.equal(state.payload.kg, first.kg, 'the load is aboard');
  assert.equal(state.payload.leavableKg, 0, "a job's load is delivered whole");
  assert.equal(state.payload.totalKg, CREW_KG + first.kg);
  assert.deepEqual(state.events.map(e => [e.name, e.id]), [['job:accepted', first.id]]);
  assert.equal(state.work.job.id, first.id, 'saved at once');
  const board = await game.evaluate(async () => (await window.SeaplaneSim.service('career').board('home')).jobs.map(job => job.id));
  assert.equal(board.includes(first.id), false, 'off the board');
  assert.equal(board.length, 2);

  await game.evaluate(flyTowardDestination);
  await game.advance(1);
  const flying = await game.evaluate(report);
  const kind = first.kind === 'passengers' ? 'Passengers' : 'Supplies';
  assert.match(flying.objective, new RegExp('^' + kind + ' · ' + first.dest.name + ' \\| \\d+\\.\\d km [NESW]{1,2} · '));
  assert.match(flying.chip, /^\$300 · \d+\.\d km$/);
  assert.equal(flying.action, null, 'nothing to press in the air');
  assert.equal(flying.dock, null);
  const target = await game.evaluate(() => {
    /* global targetPos */
    return targetPos ? { x: targetPos.x, z: targetPos.z } : null;
  });
  assert.deepEqual(target, { x: first.dest.x, z: first.dest.z }, 'the destination is the nav target');
  const onMap = await game.evaluate(() => {
    /* global drawMap, MAP_INFO */
    const shown = window.SeaplaneSim.map.target();
    drawMap();
    return { label: shown && shown.label, owner: shown && shown.owner, line: MAP_INFO.line };
  });
  assert.equal(onMap.label, first.dest.name, 'the nav map names the destination');
  assert.equal(onMap.owner, 'task');
  assert.match(onMap.line, /^\d{3}° {2}\d+(\.\d)? k?m$/, 'with its bearing and distance');
  await screenshotBoth('career-objective');
  await assertClearOfControls('in flight, desktop');
  game.assertNoErrors();
});

test('UNLOAD at the destination berth pays the card price, a tip for the landing, less the fuel put in', async () => {
  // a landing graded A on the way in (the flight log grades real landings; this one is handed in)
  await game.evaluate(() => window.SeaplaneSim.emit('landing:graded', { grade: 'A', crashed: false, touchAndGo: false }));
  const { state: paid, slip } = await deliverAt(first, TANK_KG - 20);
  assert.equal(paid.dock, first.dest.id);
  const discovered = await game.evaluate(id => window.SeaplaneSim.service('career').isDiscovered(id), first.dest.id);
  assert.equal(discovered, true, 'a destination not found before is discovered on arrival');

  assert.equal(lineUsd(slip, 'pay'), first.pay, 'the number on the card');
  assert.equal(lineUsd(slip, 'landing'), Math.round(first.pay * 0.2));
  assert.equal(lineUsd(slip, 'streak'), null, 'the first delivery is no streak yet');
  assert.equal(lineUsd(slip, 'fuel'), -20 * FUEL_USD_PER_KG, 'the tank was filled at the berth');
  assert.equal(slip.totalUsd, first.pay + Math.round(first.pay * 0.2) - 20 * FUEL_USD_PER_KG);
  assert.equal(paid.money, START_MONEY_USD + slip.totalUsd);
  assert.ok(paid.fuelKg > TANK_KG - 1, 'a full tank again');
  assert.equal(paid.job, null);
  assert.equal(paid.streak, 1);
  assert.equal(paid.payload.kg, 0, 'the hold is empty');
  assert.equal(paid.action, 'BOARD', "this dock's board is next");
  assert.equal(paid.target, null, 'at the dock with the next jobs: no target');
  assert.match(paid.slip, /PAY SLIP/i);
  assert.match(paid.slip, /Delivery\s+\+\$\d+/);
  assert.match(paid.slip, /Smooth landing \(A\)\s+\+\$\d+/);
  assert.match(paid.slip, /Fuel, 20 kg\s+-\$40/);
  assert.match(paid.slip, new RegExp('Total\\s+\\$' + slip.totalUsd.toLocaleString('en-US')));
  assert.match(paid.slip, /BALANCE \$[\d,]+/i);
  assert.equal(paid.work.money, paid.money, 'saved at the delivery');
  assert.equal(paid.work.lastSlip.jobId, first.id);
  assert.equal(paid.work.jobsDone, 1);
  assert.equal(paid.work.fuelDueKg, 0, 'the fuel is settled');
  assert.deepEqual(paid.events.slice(-1).map(e => [e.name, e.id]), [['job:done', first.id]]);
  const log = await game.evaluate(() => window.SeaplaneSim.service('flightlog').entries(1)[0]);
  assert.equal(log.type, 'job');
  assert.match(log.title, new RegExp(first.dest.name));
  assert.match(log.detail, /from Home dock · \d+\.\d km · paid \$[\d,]+/);

  await game.evaluate(() => window.SeaplaneSim.debug.renderFrames(2));
  await game.page.screenshot({ path: path.join(ARTIFACTS, 'career-slip-desktop.png') });
  await assertClearOfControls('slip, desktop');
  await game.setSize('phone');
  await game.evaluate(() => window.SeaplaneSim.debug.renderFrames(2));
  await game.page.screenshot({ path: path.join(ARTIFACTS, 'career-slip-phone.png') });
  await assertClearOfControls('slip, phone');
  await game.setSize(DESKTOP);

  await game.advance(6.5);
  assert.equal((await game.evaluate(report)).slip, null, 'the slip goes after about 6 s');
  game.assertNoErrors();
});

let second;
test('the next job comes from this dock; a second delivery in a row adds the streak', async () => {
  const { jobs, clockS, seed } = await game.evaluate(async () => {
    const career = window.SeaplaneSim.service('career');
    const saved = JSON.parse(localStorage.getItem('ff.career')).work;
    return { jobs: (await career.board()).jobs, clockS: career.company().clockS, seed: saved.seed };
  });
  assert.equal(jobs.length, 3);
  assert.ok(jobs.every(job => job.origin.id === first.dest.id), "this dock's board");
  // boards post on played time, not on deliveries (posting-model.js): the cards are those its slots post now
  assert.ok(jobs.every(job => isPosted(seed, job.id, clockS)), 'the cards posted at this played time: ' + jobs.map(job => job.id));
  assert.equal(new Set(jobs.map(job => job.dest.id)).size, 3, 'to three different places');
  second = await takeFirstJob();
  assert.equal(second.id, jobs[0].id);
  const { state: paid, slip } = await deliverAt(second, TANK_KG);
  assert.deepEqual(slip.lines.map(line => line.id), ['pay', 'streak'], 'no landing graded, no fuel put in');
  assert.equal(lineUsd(slip, 'streak'), Math.round(second.pay * 0.05));
  assert.match(paid.slip, /2 in a row\s+\+\$\d+/);
  assert.equal(paid.streak, 2);
  assert.equal(paid.work.jobsDone, 2);
  await game.advance(6.5);
  game.assertNoErrors();
});

let third;
test('save anywhere: a reload and Continue put the aircraft back level in the air, job and cargo aboard', async () => {
  third = await takeFirstJob();
  assert.equal(third.origin.id, second.dest.id, "a job from this dock's board");
  const homeBoard = () => window.SeaplaneSim.service('career').board('home').then(board => board.jobs.map(job => [job.id, job.dest.id, job.kg, job.pay]));
  const boardBefore = await game.evaluate(homeBoard);

  await game.evaluate(flyTowardDestination);
  await game.advance(10.5); // past the save every 10 s of flight
  const saved = (await game.evaluate(report)).work;
  assert.equal(saved.where.kind, 'air');

  await game.reload();
  await game.evaluate(listen);
  const menu = await game.evaluate(() => {
    window.SeaplaneSim.ui.selectMenuTab('career');
    return { go: document.getElementById('b-go').textContent, status: document.querySelector('.work .wk-status').textContent };
  });
  assert.equal(menu.go, 'Continue');
  assert.match(menu.status, /^Flying, \d+\.\d km [NESW]{1,2} of /);
  assert.deepEqual(await game.evaluate(homeBoard), boardBefore, 'a board is the same after a reload');

  await game.evaluate(() => document.getElementById('b-go').click());
  const back = await game.snapshot();
  const state = await game.evaluate(report);
  assert.equal(back.task, 'career');
  assert.equal(back.onWater, false);
  assert.ok(Math.abs(back.pos[0] - saved.where.x) < 0.01 && Math.abs(back.pos[2] - saved.where.z) < 0.01, 'same place');
  assert.ok(Math.abs(back.pos[1] - saved.where.y) < 0.01, 'same height');
  assert.ok(Math.abs(back.heading - saved.where.headingDeg) < 0.01, 'same heading');
  assert.ok(Math.abs(back.ias - saved.where.airspeedMps) < 0.05, `same airspeed ${back.ias} ${saved.where.airspeedMps}`);
  assert.ok(Math.abs(back.pitch) < 1e-6 && Math.abs(back.bank) < 1e-6, 'level');
  assert.ok(Math.abs(back.throttle - saved.where.throttle) < 1e-6);
  assert.equal(state.job.id, third.id);
  assert.equal(state.payload.kg, third.kg, 'the cargo is back aboard');
  assert.equal(state.payload.crewKg, CREW_KG);
  assert.ok(Math.abs(state.fuelKg - saved.fuelKg) < 0.01, 'the fuel as saved');
  assert.equal(state.money, saved.money);
  assert.equal(state.streak, 2);
  await game.advance(3);
  assert.equal((await game.snapshot()).crashed, false, 'it flies on');
  game.assertNoErrors();
});

test('a crash: rewinding keeps the job (no tip, the streak is over); giving up costs a repair and the job', async () => {
  const state0 = await game.evaluate(report);
  await game.evaluate(() => window.SeaplaneSim.world.crash('Hit a test pylon'));
  await game.advance(2.5);
  const crashed = await game.evaluate(report);
  assert.equal(crashed.mode, 'result');
  assert.equal(crashed.work.crashPending, true, 'saved at once');
  assert.ok(crashed.job, 'not lost while a rewind is possible');
  assert.equal(crashed.streak, 0, 'a crash ends the streak');
  const note = await game.evaluate(() => document.getElementById('result').innerText);
  assert.match(note, new RegExp('Work: Rewind puts everything back as it was, or be towed to ' + second.dest.name + ': repairs \\$150 and the job is lost\\.'));
  await screenshotBoth('career-crash');

  await game.evaluate(() => window.SeaplaneSim.rewind(30));
  const rewound = await game.evaluate(report);
  assert.equal(rewound.mode, 'fly');
  assert.equal(rewound.job.id, third.id, 'a rewind keeps the job');
  assert.equal(rewound.job.rewound, true, 'and costs its landing tip');
  assert.equal(rewound.work.crashPending, false);
  assert.equal(rewound.money, state0.money, 'a rewind costs no money');
  // the job was taken before the moment gone back to: it is aboard and its card stays taken, so it cannot be had
  // twice; the played-time clock the boards post on goes back with the flight (PLAN row 69)
  const originBoard = () => window.SeaplaneSim.service('career').board(window.jobOrigin).then(board => board.jobs.map(job => job.id));
  await game.evaluate(id => { window.jobOrigin = id; }, third.origin.id);
  assert.ok(!(await game.evaluate(originBoard)).includes(third.id), 'the job aboard is not on its board after the rewind');
  assert.ok(rewound.clockS < crashed.clockS, 'the played-time clock goes back with the flight');

  await game.evaluate(() => window.SeaplaneSim.world.crash('Hit a test pylon'));
  await game.advance(2.5);
  await game.evaluate(() => document.getElementById('r-menu').click()); // give up: out to the menu
  const lost = await game.evaluate(report);
  assert.equal(lost.job, null);
  assert.equal(lost.work.job, null);
  assert.equal(lost.money, state0.money - REPAIR_EASY_USD, 'the repair bill');
  assert.deepEqual(lost.events.slice(-1).map(e => [e.name, e.id, e.reason]), [['job:lost', third.id, 'crash']]);
  // lost, not gone: the card is back on its board while its slot still posts it
  assert.equal(isPosted(lost.work.seed, third.id, lost.clockS), true, 'still posted (the test is quick)');
  assert.ok((await game.evaluate(originBoard)).includes(third.id), 'the lost job is back on its board');
  assert.equal(lost.work.where.kind, 'water');
  assert.equal(lost.work.lastDock.id, second.dest.id);
  const log = await game.evaluate(() => window.SeaplaneSim.service('flightlog').entries(1)[0]);
  assert.equal(log.type, 'job');
  assert.match(log.title, /^Job lost/);

  await game.evaluate(() => window.SeaplaneSim.startTask('career'));
  await game.advance(SETTLE_S);
  const back = await game.snapshot();
  const state = await game.evaluate(report);
  assert.equal(back.onWater, true);
  assert.ok(Math.hypot(back.pos[0] - lost.work.lastDock.x, back.pos[2] - lost.work.lastDock.z) < PARKED_WITHIN_M, 'at the last dock');
  assert.ok(state.fuelKg > TANK_KG - 1, 'repaired and fuelled');
  assert.equal(state.dock, second.dest.id);
  assert.ok(state.work.fuelDueKg < 0.1, 'that tank is on the house');
  game.assertNoErrors();
});

test('stuck away from a dock: the Work tab offers a tow to the last dock, which keeps the job', async () => {
  const job = await takeFirstJob();
  await game.evaluate(() => window.SeaplaneSim.debug.reset({ x: 400, z: -900, headingDeg: 45 }));
  await game.advance(1);
  const before = await game.evaluate(report);
  assert.equal(before.dock, null);
  const label = await game.evaluate(() => {
    window.SeaplaneSim.ui.openMenu('career');
    return document.querySelector('.wk-tow').textContent;
  });
  assert.equal(label, 'Tow to ' + second.dest.name + ' · $50');
  await game.evaluate(() => document.querySelector('.wk-tow').click());
  await game.advance(SETTLE_S);
  const towed = await game.evaluate(report);
  const at = await game.snapshot();
  assert.equal(towed.mode, 'fly');
  assert.equal(towed.dock, second.dest.id, 'at the berth of the last dock');
  assert.ok(Math.hypot(at.pos[0] - towed.work.lastDock.x, at.pos[2] - towed.work.lastDock.z) < PARKED_WITHIN_M);
  assert.equal(towed.money, before.money - TOW_USD);
  assert.equal(towed.job.id, job.id, 'the job is still aboard');
  assert.equal(towed.payload.kg, job.kg);
  assert.equal(await game.evaluate(() => !!window.SeaplaneSim.service('career').dropJob()), true);
  game.assertNoErrors();
});

/** Page side: the id of the dock whose berth is at (x, z) ('home' or a cabin id). */
async function dockIdAt(at) {
  const sim = window.SeaplaneSim;
  if (Math.hypot(sim.world.home.x - at.x, sim.world.home.z - at.z) < 1) return 'home';
  const records = await sim.world.cabinsWithin(at.x, at.z, 100);
  const record = records.find(r => Math.hypot(r.berthX - at.x, r.berthZ - at.z) < 1);
  return record ? record.id : null;
}

test('no job away from a dock: the yellow target leads to the dock the objective names; at its berth it goes', async () => {
  const job = await takeFirstJob();
  await game.evaluate(() => window.SeaplaneSim.debug.reset({ x: 400, z: -900, headingDeg: 45 }));
  await game.advance(1);
  assert.equal((await game.evaluate(report)).target.label, job.dest.name, "with a job: the job's destination");
  assert.ok(await game.evaluate(() => !!window.SeaplaneSim.service('career').dropJob()), 'handed back on the water');
  await game.advance(0.1);
  const idle = await game.evaluate(report);
  assert.equal(idle.job, null);
  assert.ok(idle.target, 'a target with no job');
  assert.equal(idle.target.owner, 'task');
  assert.equal(idle.target.y, 0);
  assert.ok(idle.objective.startsWith('Work | Work is posted at docks: ' + idle.target.label + ', '), `the dock named: ${idle.objective}`);
  const hud = await game.evaluate(() => {
    /* global targetPos */
    return targetPos ? { x: targetPos.x, z: targetPos.z } : null;
  });
  assert.deepEqual(hud, { x: idle.target.x, z: idle.target.z }, 'the HUD marker points at it');
  const id = await game.evaluate(dockIdAt, { x: idle.target.x, z: idle.target.z });
  assert.ok(id, 'the target is a dock berth');
  await game.evaluate(() => window.SeaplaneSim.startTask('career')); // Continue: back where the work was left
  await game.advance(0.5);
  const resumed = await game.evaluate(report);
  assert.equal(resumed.task, 'career');
  assert.deepEqual(resumed.target, idle.target, 'a resume away from a dock points to it too');

  await game.evaluate(parkAt, [id, TANK_KG]);
  await game.advance(SETTLE_S);
  const there = await game.evaluate(report);
  assert.equal(there.dock, id);
  assert.equal(there.action, 'BOARD');
  assert.equal(there.target, null, 'arrived: the target goes');
  game.assertNoErrors();
});

test('the Work setting: Normal pays the plain rates, Easy 30 % more', async () => {
  const pays = () => window.SeaplaneSim.service('career').board('home').then(board => board.jobs.map(job => job.pay - (job.newPlace ? 50 : 0)));
  const setLevel = index => {
    window.SeaplaneSim.ui.openMenu('settings');
    document.querySelector('#settings [data-setting="workLevel"]').querySelectorAll('.seg button')[index].click();
    window.SeaplaneSim.ui.closeMenu();
    return window.SeaplaneSim.service('career').level();
  };
  const easy = await game.evaluate(pays);
  assert.equal(await game.evaluate(setLevel, 1), 'normal');
  const normal = await game.evaluate(pays);
  assert.equal(normal.length, easy.length);
  for (let i = 0; i < normal.length; i++) {
    assert.ok(Math.abs(easy[i] - normal[i] * EASY_PAY_FACTOR) <= 1, `${easy[i]} against ${normal[i]}`);
  }
  assert.equal(await game.evaluate(setLevel, 0), 'easy');
  game.assertNoErrors();
});

test('a test flight and a lesson leave the work alone; a lesson started while working keeps the work pose', async () => {
  // leave work somewhere on the water away from a dock
  await game.evaluate(() => window.SeaplaneSim.debug.reset({ x: 400, z: -900, headingDeg: 45 }));
  await game.advance(1);
  const working = await game.evaluate(report);
  const left = await game.snapshot();
  await game.evaluate(() => window.SeaplaneSim.startTask('rings'));
  const atMission = await game.evaluate(report);
  const kept = atMission.work.where;
  assert.equal(kept.kind, 'water');
  assert.ok(Math.hypot(kept.x - left.pos[0], kept.z - left.pos[2]) < 0.01 && Math.abs(kept.headingDeg - left.heading) < 0.01,
    'the work pose is kept');
  assert.equal(atMission.payload.crewKg, 160, 'a mission flies the default aircraft');
  assert.equal(atMission.chip, null, 'no work HUD in a mission');
  await game.advance(20);
  await game.evaluate(() => window.SeaplaneSim.startTask('free'));
  await game.advance(20);
  const free = await game.evaluate(report);
  assert.equal(free.money, working.money);
  assert.equal(free.work.money, working.money);
  assert.deepEqual(free.work.where, atMission.work.where);
  assert.equal(free.payload.crewKg, 160);

  await game.evaluate(() => window.SeaplaneSim.startTask('career'));
  const back = await game.snapshot();
  assert.ok(Math.hypot(back.pos[0] - kept.x, back.pos[2] - kept.z) < 0.01, 'Continue: back where the work was left');
  assert.ok(Math.abs(back.heading - kept.headingDeg) < 0.01);
  assert.equal(back.onWater, true);
  game.assertNoErrors();
});
