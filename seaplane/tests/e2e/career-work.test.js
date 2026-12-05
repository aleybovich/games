// Work mode W2 in the running game: the Work tab starts the journey at home with the starting money;
// BOARD at a berth pauses on the board; Accept loads the aircraft and sets the objective and target;
// UNLOAD at the destination's berth pays, shows the pay slip and logs the job; the journey is saved
// anywhere and resumed where it was (level in the air, at rest on the water); boards are the same after
// a reload and lose jobs on the game clock; a crash loses the job; free flight and missions leave it alone.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from '../harness/game.mjs';

const ARTIFACTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'artifacts');
const DESKTOP = { width: 1280, height: 720 };
/** Longer than the time the aircraft has to sit at a berth (BERTH_DWELL_S). */
const SETTLE_S = 2.5;
const START_MONEY_USD = 1000;
const CREW_KG = 80;
/** Game seconds per simulated second (CLOCK_RATE). */
const CLOCK_RATE = 4;

let game;
before(async () => {
  game = await launchGame({ size: DESKTOP });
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
    clock: career.clock(),
    job: career.job(),
    dock: career.dock() ? career.dock().id : null,
    action: document.getElementById('b-act').hidden ? null : text('b-act-l'),
    objective: document.getElementById('obj').hidden ? null : text('obj-t') + ' | ' + text('obj-s'),
    chip: chip && chip.isConnected ? chip.textContent : null,
    slip: slip && !slip.hidden ? slip.innerText : null,
    payload: sim.service('aircraft').payload(),
    work: saved && saved.work,
    events: window.workEvents.slice(),
  };
}

/** Puts the aircraft at rest at a dock's berth ('home' or a cabin id), nose out. Returns the berth. */
async function parkAt(id) {
  const sim = window.SeaplaneSim;
  if (id === 'home') {
    sim.debug.reset({ x: sim.world.home.x, z: sim.world.home.z, headingDeg: 0 });
    return { x: sim.world.home.x, z: sim.world.home.z };
  }
  const [cx, cz] = id.split(',').map(Number);
  const record = await sim.world.cabinInChunk(cx, cz);
  sim.debug.reset({ x: record.berthX, z: record.berthZ, headingDeg: (record.approachHeadingDeg + 180) % 360 });
  return { x: record.berthX, z: record.berthZ };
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

/** A card's Plan button, then Go on the plan screen (W3): the job is taken and loaded. */
async function takeFirstJob() {
  await game.evaluate(() => document.querySelector('.wk-accept').click());
  await game.page.waitForSelector('.wk-plan', { timeout: 30000 });
  await game.evaluate(() => document.querySelector('.wk-go').click());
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

test('the Work tab starts the journey at home: starting money, the pilot alone, the clock at 08:00', async () => {
  const tab = await game.evaluate(() => {
    window.SeaplaneSim.ui.selectMenuTab('career');
    const go = document.getElementById('b-go');
    return { title: document.querySelector('#menu-tabs [data-tab="career"]').textContent, go: go.hidden ? null : go.textContent,
      intro: document.querySelector('.work .wk-note').textContent };
  });
  assert.equal(tab.title, 'Work');
  assert.equal(tab.go, 'Start work');
  assert.match(tab.intro, /^Fly jobs from dock to dock/);

  await game.evaluate(() => window.SeaplaneSim.debug.setTaskSeed(7));
  await game.evaluate(() => document.getElementById('b-go').click());
  await game.advance(SETTLE_S);
  const state = await game.evaluate(report);
  assert.equal(state.mode, 'fly');
  assert.equal(state.task, 'career');
  assert.equal(state.money, START_MONEY_USD);
  assert.equal(state.clock.text, '08:00');
  assert.equal(state.payload.crewKg, CREW_KG, 'work flies the pilot alone');
  assert.equal(state.dock, 'home');
  assert.equal(state.action, 'BOARD');
  assert.equal(state.objective, 'Home dock | Press BOARD for the jobs posted here.');
  assert.equal(state.chip, '$1,000');
  assert.equal(state.work.started, true);
  game.assertNoErrors();
});

test('BOARD pauses on the board: 3 to 6 jobs with destination, distance, load, pay and time left', async () => {
  assert.equal(await game.evaluate(pressAction), true);
  await game.page.waitForSelector('.wk-accept', { timeout: 30000 });
  const board = await game.evaluate(() => ({
    mode: window.SeaplaneSim.mode(),
    tab: window.SeaplaneSim.ui.activeMenuTab(),
    go: document.getElementById('b-go').hidden,
    resume: !document.getElementById('b-resume').hidden,
    title: document.querySelector('.wk-title').textContent,
    meta: document.querySelector('.wk-meta').textContent,
    cards: [...document.querySelectorAll('.wk-card:not(.wk-gone)')].map(card => card.innerText.replace(/\s+/g, ' ')),
  }));
  assert.equal(board.mode, 'menu', 'the flight waits behind the board');
  assert.equal(board.tab, 'career');
  assert.equal(board.go, true, 'no Start button while working: Resume goes back');
  assert.equal(board.resume, true);
  assert.equal(board.title, 'Home dock');
  assert.equal(board.meta, '08:00 · $1,000');
  assert.ok(board.cards.length >= 3 && board.cards.length <= 6, board.cards.join('\n'));
  for (const card of board.cards) {
    assert.match(card, /\d+\.\d km · (\d+ kg|\d seats?) · .+ · open (\d+ min|\d h( 30)?)/, card);
    assert.match(card, /\$\d+/, card);
    assert.match(card, /PLAN$/i, card);
  }
  const service = await game.evaluate(async () => (await window.SeaplaneSim.service('career').board()).open.length);
  assert.equal(service, board.cards.length, 'the service sees the same board');
  await screenshotBoth('career-board');
});

let accepted;
test('Plan and Go load the job and go back to the flight with an objective, a target and the chip', async () => {
  await takeFirstJob();
  const state = await game.evaluate(report);
  accepted = state.job;
  assert.equal(state.mode, 'fly');
  assert.ok(accepted && accepted.dest && accepted.kg > 0);
  assert.equal(accepted.origin.id, 'home');
  assert.equal(accepted.aboardKg, accepted.kg);
  assert.equal(state.payload.kg, accepted.kg, 'the load is aboard');
  assert.equal(state.payload.totalKg, CREW_KG + accepted.kg);
  assert.deepEqual(state.events.map(e => [e.name, e.id]), [['job:accepted', accepted.id]]);
  assert.equal(state.work.job.id, accepted.id, 'saved at once');
  assert.ok(state.work.taken[accepted.id] > 0);
  const board = await game.evaluate(async () => (await window.SeaplaneSim.service('career').board()).open.map(job => job.id));
  assert.equal(board.includes(accepted.id), false, 'off the board');

  await game.evaluate(flyTowardDestination);
  await game.advance(1);
  const flying = await game.evaluate(report);
  const kind = accepted.kind === 'passengers' ? 'Passengers' : 'Supplies';
  assert.match(flying.objective, new RegExp('^' + kind + ' · ' + accepted.dest.name + ' \\| \\d+\\.\\d km [NESW]{1,2} · '));
  assert.match(flying.chip, /^\$1,000 · \d+\.\d km$/);
  assert.equal(flying.action, null, 'nothing to press in the air');
  assert.equal(flying.dock, null);
  const target = await game.evaluate(() => {
    /* global targetPos */
    return targetPos ? { x: targetPos.x, z: targetPos.z } : null;
  });
  assert.deepEqual(target, { x: accepted.dest.x, z: accepted.dest.z }, 'the destination is the nav target');
  await screenshotBoth('career-objective');
  await assertClearOfControls('in flight, desktop');
  game.assertNoErrors();
});

test('UNLOAD at the destination berth pays, shows the pay slip, logs the job; BOARD is next', async () => {
  await game.evaluate(parkAt, accepted.dest.id);
  await game.advance(SETTLE_S);
  const there = await game.evaluate(report);
  assert.equal(there.dock, accepted.dest.id);
  assert.equal(there.action, 'UNLOAD');
  assert.equal(there.objective.split(' | ')[1], 'At the berth: press UNLOAD.');
  const discovered = await game.evaluate(id => window.SeaplaneSim.service('career').isDiscovered(id), accepted.dest.id);
  assert.equal(discovered, true, 'a destination not found before is discovered on arrival');

  await game.evaluate(pressAction);
  await game.advance(0.1);
  const paid = await game.evaluate(report);
  const slip = await game.evaluate(() => window.SeaplaneSim.service('career').slips()[0]);
  assert.equal(slip.totalUsd, accepted.pay + slip.lines.filter(line => line.id === 'upkeep').reduce((sum, line) => sum + line.usd, 0),
    'the pay as accepted less the upkeep (W3)');
  assert.equal(paid.money, START_MONEY_USD + slip.totalUsd);
  assert.equal(paid.job, null);
  assert.equal(paid.payload.kg, 0, 'the hold is empty');
  assert.equal(paid.action, 'BOARD', "this dock's board is next");
  assert.match(paid.slip, /PAY SLIP/i);
  assert.match(paid.slip, /Base\s+\+\$\d+/);
  assert.match(paid.slip, new RegExp('Total\\s+\\$' + slip.totalUsd));
  assert.match(paid.slip, /BALANCE \$1,\d{3}/i);
  assert.equal(paid.work.money, paid.money, 'saved at the delivery');
  assert.equal(paid.work.slips[0].jobId, accepted.id);
  assert.equal(paid.work.jobsDone, 1);
  assert.deepEqual(paid.events.slice(-1).map(e => [e.name, e.id]), [['job:done', accepted.id]]);
  const log = await game.evaluate(() => window.SeaplaneSim.service('flightlog').entries(1)[0]);
  assert.equal(log.type, 'job');
  assert.match(log.title, new RegExp(accepted.dest.name));
  assert.match(log.detail, new RegExp('from Home dock · \\d+\\.\\d km · paid \\$' + slip.totalUsd));

  await game.evaluate(() => window.SeaplaneSim.debug.renderFrames(2));
  await game.page.screenshot({ path: path.join(ARTIFACTS, 'career-slip-desktop.png') });
  await assertClearOfControls('slip, desktop');
  await game.setSize('phone');
  await game.evaluate(() => window.SeaplaneSim.debug.renderFrames(2));
  await game.page.screenshot({ path: path.join(ARTIFACTS, 'career-slip-phone.png') });
  await assertClearOfControls('slip, phone');
  await game.setSize(DESKTOP);

  await game.advance(5.5);
  assert.equal((await game.evaluate(report)).slip, null, 'the slip goes after about 5 s');
  game.assertNoErrors();
});

let resumeFrom;
test('save anywhere: a reload and Continue work put the aircraft back level in the air, job and cargo aboard', async () => {
  // the next job, from this dock's board
  await game.evaluate(pressAction);
  await game.page.waitForSelector('.wk-accept', { timeout: 30000 });
  assert.equal(await game.evaluate(() => document.querySelector('.wk-title').textContent), accepted.dest.name);
  await takeFirstJob();
  const job = (await game.evaluate(report)).job;
  assert.equal(job.origin.id, accepted.dest.id, "a job from this dock's board");

  await game.evaluate(flyTowardDestination);
  await game.advance(10.5); // past the save every 10 s of flight
  const saved = (await game.evaluate(report)).work;
  assert.equal(saved.where.kind, 'air');
  assert.ok(saved.clockH > 0);
  resumeFrom = saved;

  await game.reload();
  await game.evaluate(listen);
  const menu = await game.evaluate(() => {
    window.SeaplaneSim.ui.selectMenuTab('career');
    return { go: document.getElementById('b-go').textContent, status: document.querySelector('.work .wk-note').textContent };
  });
  assert.equal(menu.go, 'Continue work');
  assert.match(menu.status, /^Flying, \d+\.\d km [NESW]{1,2} of /);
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
  assert.equal(state.job.id, job.id);
  assert.equal(state.payload.kg, job.kg, 'the cargo is back aboard');
  assert.equal(state.payload.crewKg, CREW_KG);
  assert.equal(state.clock.hours, saved.clockH, 'the clock comes back with the pose');
  assert.equal(state.money, saved.money);
  await game.advance(3);
  assert.equal((await game.snapshot()).crashed, false, 'it flies on');
  game.assertNoErrors();
});

test('a board is the same after a reload, and the clock moves it: jobs run out and new ones are posted', async () => {
  // pause (that saves), read the home board, reload, read it again
  const before = await game.evaluate(async () => {
    const sim = window.SeaplaneSim;
    document.getElementById('b-menu').click();
    const board = await sim.service('career').board('home');
    return { clock: sim.service('career').clock().hours, open: board.open.map(job => [job.id, job.dest.id, job.kg, job.pay]) };
  });
  await game.reload();
  await game.evaluate(listen);
  const afterReload = await game.evaluate(async () => {
    const career = window.SeaplaneSim.service('career');
    const board = await career.board('home');
    return { clock: career.clock().hours, open: board.open.map(job => [job.id, job.dest.id, job.kg, job.pay]) };
  });
  assert.equal(afterReload.clock, before.clock);
  assert.deepEqual(afterReload.open, before.open, 'no reroll on a reload');

  // at home, on the water: wait for the job with the least time left to run out
  await game.evaluate(() => window.SeaplaneSim.startTask('career'));
  await game.evaluate(parkAt, 'home');
  await game.advance(SETTLE_S);
  const board = await game.evaluate(async () => (await window.SeaplaneSim.service('career').board()).open);
  const soonest = board.reduce((a, b) => (a.hoursLeft < b.hoursLeft ? a : b));
  const clock0 = (await game.evaluate(report)).clock.hours;
  const waitS = (soonest.hoursLeft * 3600) / CLOCK_RATE + 20;
  await game.advance(waitS);
  const later = await game.evaluate(async () => {
    const career = window.SeaplaneSim.service('career');
    const now = await career.board('home'); // by id: in 45 min afloat the aircraft drifts off the berth
    return { clock: career.clock().hours, open: now.open.map(job => job.id), gone: now.gone.map(job => job.id) };
  });
  assert.ok(Math.abs(later.clock - clock0 - (waitS * CLOCK_RATE) / 3600) < 1e-6, 'the clock ran with the flight');
  assert.equal(later.open.includes(soonest.id), false, 'the job left the board');
  assert.ok(later.gone.includes(soonest.id), 'taken by another operator');
  assert.ok(later.open.length >= 3, 'the board still has work');
  await game.evaluate(parkAt, 'home');
  await game.advance(SETTLE_S);
  await game.evaluate(pressAction);
  await game.page.waitForSelector('.wk-gone', { timeout: 30000 });
  const gone = await game.evaluate(() => [...document.querySelectorAll('.wk-gone')].map(card => card.innerText.replace(/\s+/g, ' ')));
  assert.ok(gone.some(text => /Taken by another operator/.test(text)), gone.join('\n'));
  await game.evaluate(() => window.SeaplaneSim.ui.closeMenu());
  game.assertNoErrors();
});

test('a crash: rewinding keeps the job; giving up loses it and the journey goes on at the last dock', async () => {
  const state0 = await game.evaluate(report);
  assert.ok(state0.job, 'the job taken before the reload is still in the slot');
  await game.evaluate(flyTowardDestination);
  await game.advance(2);
  await game.evaluate(() => window.SeaplaneSim.world.crash('Hit a test pylon'));
  await game.advance(2.5);
  const crashed = await game.evaluate(report);
  assert.equal(crashed.mode, 'result');
  assert.equal(crashed.work.crashPending, true, 'saved at once');
  assert.ok(crashed.job, 'not lost while a rewind is possible');

  await game.evaluate(() => window.SeaplaneSim.rewind(30));
  const rewound = await game.evaluate(report);
  assert.equal(rewound.mode, 'fly');
  assert.equal(rewound.job.id, state0.job.id, 'a rewind keeps the job');
  assert.equal(rewound.work.crashPending, false);

  await game.evaluate(() => window.SeaplaneSim.world.crash('Hit a test pylon'));
  await game.advance(2.5);
  await game.evaluate(() => document.getElementById('r-menu').click()); // give up: out to the menu
  const lost = await game.evaluate(report);
  assert.equal(lost.job, null);
  assert.equal(lost.work.job, null);
  assert.equal(lost.money, state0.money, 'no repair bill before W6');
  assert.deepEqual(lost.events.slice(-1).map(e => [e.name, e.id, e.reason]), [['job:lost', state0.job.id, 'crash']]);
  assert.equal(lost.work.where.kind, 'water');
  assert.equal(lost.work.lastDock.id, 'home');
  const log = await game.evaluate(() => window.SeaplaneSim.service('flightlog').entries(1)[0]);
  assert.equal(log.type, 'job');
  assert.match(log.title, /^Job lost/);

  await game.evaluate(() => window.SeaplaneSim.startTask('career'));
  const back = await game.snapshot();
  assert.equal(back.onWater, true);
  assert.ok(Math.hypot(back.pos[0] - lost.work.lastDock.x, back.pos[2] - lost.work.lastDock.z) < 0.01, 'at the last dock');
  game.assertNoErrors();
});

test('free flight and missions leave the work alone; a mission started while working keeps the work pose', async () => {
  // leave work somewhere on the water away from a dock
  await game.evaluate(() => window.SeaplaneSim.debug.reset({ x: 400, z: -900, headingDeg: 45 }));
  await game.advance(1);
  const working = await game.evaluate(report);
  const left = await game.snapshot();
  await game.evaluate(() => window.SeaplaneSim.startTask('precision'));
  const atMission = await game.evaluate(report);
  const kept = atMission.work.where;
  assert.equal(kept.kind, 'water');
  assert.ok(Math.hypot(kept.x - left.pos[0], kept.z - left.pos[2]) < 0.01 && Math.abs(kept.headingDeg - left.heading) < 0.01,
    'the work pose is kept');
  assert.equal(atMission.payload.crewKg, 160, 'a mission flies the default aircraft');
  assert.equal(atMission.chip, null, 'no work HUD in a mission');
  const clock = atMission.work.clockH;
  await game.advance(20);
  await game.evaluate(() => window.SeaplaneSim.startTask('free'));
  await game.advance(20);
  const free = await game.evaluate(report);
  assert.equal(free.work.clockH, clock, 'the clock stands still outside work');
  assert.equal(free.money, working.money);
  assert.equal(free.work.money, working.money);
  assert.deepEqual(free.work.where, atMission.work.where);
  assert.equal(free.payload.crewKg, 160);

  await game.evaluate(() => window.SeaplaneSim.startTask('career'));
  const back = await game.snapshot();
  assert.ok(Math.hypot(back.pos[0] - kept.x, back.pos[2] - kept.z) < 0.01, 'Continue work: back where the work was left');
  assert.ok(Math.abs(back.heading - kept.headingDeg) < 0.01);
  assert.equal(back.onWater, true);
  game.assertNoErrors();
});
