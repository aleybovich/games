// Work mode, Coast Air in the running game (PLAN rows 60 and 64, ARCHITECTURE 4.18.4): the Work tab's Company view, an
// aircraft the player owns given to a captain who takes the best job on the shared boards of the docks found, the
// player's 25 % paid into the money with a note as played time goes on, nothing while paused, a rewind taking the
// pay and the clock back to its moment (paid once when played again), the aircraft taken back part way, the company kept through a reload, an old save's pilots made captains;
// the boards posting on played time; every leg with the times of its whole flight, flown in the traffic's worker
// (the same legs and money whatever the frame step and however slow the worker); and with Air traffic on, the
// captain's aircraft in the world in the player's paint and the aircraft's registration, where the flight's track
// puts it, also moored off a dock while it waits for work; a Sea Eagle given to a captain is a Sea Eagle in the world
// (its model, paint, sound, mass and speeds).
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from '../harness/game.mjs';
import { isPosted } from '../../js/features/career/posting-model.js';
import { PLANES } from '../../js/features/career/hangar-config.js';

const ARTIFACTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'artifacts');
const DESKTOP = { width: 1280, height: 720 };
const PHONE = { width: 390, height: 844 };
/** Longer than the time the aircraft has to sit at a berth (BERTH_DWELL_S). */
const SETTLE_S = 2.5;
const FOSSLI = '1,-1'; // Fossli Landing, 1.9 km north-east of home across the bay (tests/e2e/career-cabins.test.js)
const CROWBERRY = '-3,-1'; // Crowberry Narrows, 1.9 km west of home
/** The docks found before the game starts (the nearest to home, ferry-routes.json): enough for a captain to find work. */
const SITES = [CROWBERRY, FOSSLI, '2,0', '0,-4', '-2,-5', '3,2', '3,-2', '2,-4'];
const SHARE = 0.25;

/** The career's save with these cabins found (sites-model.js). */
function sitesSave(ids) {
  const sites = {};
  ids.forEach((id, i) => {
    sites[id] = { discovered: true, discoveredAt: 1000 + i };
  });
  return JSON.stringify({ v: 1, sites });
}

/** Page side: keeps the company's events (again after each reload). */
function listen() {
  window.companyEvents = [];
  for (const name of ['assigned', 'delivered', 'released']) {
    window.SeaplaneSim.on('company:' + name, payload => window.companyEvents.push({ name, payload }));
  }
}

/**
 * Page side (again after each reload): window.coastAir = { idle(), play(stepS, maxS, done) }. A captain's whole flights
 * are flown in the traffic's worker while the game goes on; a test that runs played time in one go gives the worker no
 * real time, so `play` waits for it after each step (the legs and the money are the same either way: the choices are
 * made for their own played time; only how soon they show differs).
 */
function tools() {
  const sim = window.SeaplaneSim;
  const idle = async () => {
    const service = sim.service('traffic');
    for (let i = 0; i < 800 && service.ferryStats().pending > 0; i++) await new Promise(resolve => setTimeout(resolve, 25));
  };
  const play = async (stepS, maxS, done) => {
    let s = 0;
    for (; s < maxS && !done(); s += stepS) {
      sim.debug.advance(stepS);
      await idle();
    }
    return s;
  };
  window.coastAir = { idle, play };
}

let game;
before(async () => {
  game = await launchGame({ size: DESKTOP, storage: { 'ff.career': sitesSave(SITES) } });
  await game.evaluate(listen);
  await game.evaluate(tools);
  await game.startTask('career', { seed: 7 });
  await game.advance(SETTLE_S);
  await game.evaluate(boardsKnown);
});
after(() => game && game.close());

/* ---------- page-side helpers ---------- */

/** Waits until the boards of the docks found can be drawn (their destinations are looked up in the background). */
async function boardsKnown() {
  const career = window.SeaplaneSim.service('career');
  await career.whenLoaded();
  for (const dock of career.companyDocks()) await career.board(dock.id);
}

/** Puts the aircraft at rest at the home dock's berth. */
function parkHome() {
  const sim = window.SeaplaneSim;
  const home = sim.world.home;
  sim.debug.reset({ x: home.x, z: home.z, headingDeg: home.heading * 180 / Math.PI });
}

/** Opens the Work tab on the Company view and reads it. */
function openCompany() {
  const sim = window.SeaplaneSim;
  if (sim.mode() === 'fly') sim.ui.openMenu('career');
  else sim.ui.selectMenuTab('career');
  document.querySelector('.wk-switch [data-view="company"]').click();
  const text = (node, selector) => {
    const found = node.querySelector(selector);
    return found ? found.textContent : null;
  };
  const card = document.querySelector('.co-assign-card');
  return {
    pressed: document.querySelector('.wk-switch [aria-pressed="true"]').textContent,
    heading: text(document, '.co-heading'),
    intro: text(document, '.co-intro'),
    notice: text(document, '.co-notice'),
    assign: {
      title: card.querySelector('b').textContent,
      rows: [...card.querySelectorAll('.co-free')].map(row => ({ id: row.dataset.aircraft, label: row.querySelector('.co-free-l').textContent })),
      note: text(card, '.co-assign-note'),
      off: card.classList.contains('co-off'),
    },
    captains: [...document.querySelectorAll('.co-captain')].map(row => ({
      id: row.dataset.captain,
      name: row.querySelector('b').textContent,
      aircraft: text(row, '.co-aircraft'),
      status: text(row, '.co-status'),
      pay: text(row, '.co-pay'),
      total: text(row, '.co-total'),
      back: !!row.querySelector('.co-back'),
    })),
    width: document.documentElement.scrollWidth,
  };
}

/** The company as the service tells it, the money, the toast, the events, the save. */
function state() {
  const sim = window.SeaplaneSim;
  const career = sim.service('career');
  const toast = document.getElementById('toast');
  return {
    mode: sim.mode(),
    company: career.company(),
    free: career.freeAircraft(),
    money: career.money(),
    jobsDone: career.jobsDone(),
    toast: toast.classList.contains('on') ? { text: toast.textContent, kind: toast.dataset.kind } : null,
    events: (window.companyEvents || []).map(event => event.name),
    saved: (JSON.parse(localStorage.getItem('ff.career') || 'null') || {}).work,
  };
}

/** Played time in steps of `stepS` until the company has done `jobs` jobs (at most `maxS`): the seconds it took. */
function playUntilJobs([jobs, stepS, maxS]) {
  const career = window.SeaplaneSim.service('career');
  return window.coastAir.play(stepS, maxS, () => career.company().jobs >= jobs);
}

/** Played time, a second at a time, until the first captain has a leg under way (its flight flown in the worker). */
function playUntilLeg() {
  const career = window.SeaplaneSim.service('career');
  return window.coastAir.play(1, 30, () => !!career.company().captains[0].leg);
}

async function screenshotBoth(name) {
  await game.screenshot(path.join(ARTIFACTS, `${name}-desktop.png`));
  await game.setSize(PHONE);
  const phone = await game.evaluate(() => document.documentElement.scrollWidth);
  await game.screenshot(path.join(ARTIFACTS, `${name}-phone.png`));
  await game.setSize(DESKTOP);
  return phone;
}

/* ---------- the tests ---------- */

test('the Company view: with only the aircraft flown, none to give; one bought, the other is free to assign', async () => {
  const view = await game.evaluate(openCompany);
  assert.equal(view.pressed, 'Company');
  assert.equal(view.heading, 'Coast Air');
  assert.match(view.intro, /never while the game is closed, paused or in a menu/);
  assert.equal(view.notice, null);
  assert.deepEqual(view.captains, []);
  assert.equal(view.assign.title, 'Assign a captain · 0 of 3');
  assert.deepEqual(view.assign.rows, []);
  assert.equal(view.assign.note, 'No free aircraft. Buy one in the Hangar.');
  assert.equal(view.assign.off, true);
  await game.evaluate(() => window.SeaplaneSim.ui.closeMenu());

  const bought = await game.evaluate(() => {
    const career = window.SeaplaneSim.service('career');
    career.earn(30000, 'test');
    return career.buy('beaver');
  });
  assert.equal(bought, null);
  const free = await game.evaluate(openCompany);
  assert.equal(free.assign.off, false);
  assert.deepEqual(free.assign.rows, [{ id: 'a1', label: 'Beaver C-GFLT' }], 'the aircraft flown before is free: the new one is flown');
  assert.equal(free.assign.note, null);
  assert.equal(await screenshotBoth('career-company-free'), PHONE.width, 'no sideways scroll on a phone');
  await game.evaluate(() => window.SeaplaneSim.ui.closeMenu());
  game.assertNoErrors();
});

test('Assign: the captain starts at home and takes the best job on the shared board; it is gone from the player\'s', async () => {
  const before = await game.evaluate(state);
  await game.evaluate(openCompany);
  const result = await game.evaluate(() => {
    document.querySelector('.co-assign').click();
    return document.querySelectorAll('.co-captain').length;
  });
  assert.equal(result, 1, 'the view drawn again with the card');
  const assigned = await game.evaluate(state);
  assert.equal(assigned.money, before.money, 'a captain costs nothing');
  assert.deepEqual(assigned.free, []);
  assert.deepEqual(assigned.events, ['assigned']);
  const [captain] = assigned.company.captains;
  assert.equal(captain.id, 'c1');
  assert.deepEqual([captain.aircraftId, captain.type, captain.registration], ['a1', 'beaver', 'C-GFLT']);
  assert.equal(captain.dock.id, 'home');
  assert.equal(assigned.toast.text, `${captain.name} flies Beaver C-GFLT for Coast Air from Home dock`);
  assert.equal(assigned.saved.company.captains.length, 1, 'saved at once');
  await game.evaluate(() => window.SeaplaneSim.ui.closeMenu());

  // played time: the captain looks at the home dock's board and takes the job that pays best, once its whole flight
  // there is known (flown ahead in the traffic's worker); the leg began when the captain looked
  const board = await game.evaluate(async () => (await window.SeaplaneSim.service('career').board('home')).jobs);
  const assignedS = assigned.company.clockS;
  await game.evaluate(playUntilLeg);
  const working = await game.evaluate(state);
  const now = working.company.captains[0];
  assert.equal(now.now.phase, 'dock', 'loading at home');
  assert.equal(now.now.step, 'load');
  assert.equal(now.now.kind, 'job');
  assert.ok(Math.abs(now.leg.startS - assignedS) < 0.05, 'the leg began when the captain looked: ' + now.leg.startS + ' ' + assignedS);
  const { flight } = now.leg;
  assert.ok(flight.rollS > 5 && flight.rollS < flight.airS && flight.airS < flight.finalS && flight.finalS < flight.waterS
    && flight.waterS < flight.s && flight.s > 200 && flight.s < 1500, 'the marks of a whole flight: ' + JSON.stringify(flight));
  const runS = working.company.clockS - now.leg.startS;
  assert.ok(Math.abs(runS + now.now.leftS - (30 + flight.s + now.leg.tourS)) < 0.05, 'the leg takes the loading and its flight');
  assert.equal(now.now.placed, true);
  const homeDock = working.company.captains[0].leg.from;
  const offDockM = Math.hypot(now.now.x - homeDock.x, now.now.z - homeDock.z);
  assert.ok(offDockM > 15 && offDockM < 250, 'at the flight\'s mooring off the home dock: ' + offDockM);
  const job = now.leg.job;
  assert.ok(board.some(card => card.id === job.id), 'a job of the home dock\'s board');
  assert.deepEqual(working.company.claims.ids, [job.id]);
  const after = await game.evaluate(async () => (await window.SeaplaneSim.service('career').board('home')).jobs);
  assert.equal(after.some(card => card.id === job.id), false, 'gone from the player\'s board');
  assert.equal(after.length, board.length - 1);
  assert.equal(await game.evaluate(id => window.SeaplaneSim.service('career').accept(id), job.id), null, 'the player cannot take it');

  const view = await game.evaluate(openCompany);
  assert.equal(view.heading, 'Coast Air · 1 captain · your share $0');
  assert.equal(view.captains.length, 1);
  const card = view.captains[0];
  assert.equal(card.name, captain.name);
  assert.equal(card.aircraft, 'Beaver C-GFLT');
  assert.match(card.status, new RegExp(`^Loading .+ at Home dock for ${now.leg.to.name}$`));
  assert.equal(card.pay, `Job $${job.pay.toLocaleString('en-US')} · your 25 % $${Math.round(job.pay * SHARE).toLocaleString('en-US')}`);
  assert.equal(card.total, 'Your share so far $0 · 0 jobs');
  assert.equal(card.back, true);
  assert.equal(view.assign.title, 'Assign a captain · 1 of 3');
  assert.equal(view.assign.note, 'No free aircraft. Buy one in the Hangar.');
  assert.equal(await screenshotBoth('career-company-captain'), PHONE.width, 'no sideways scroll on a phone');
  await game.evaluate(() => window.SeaplaneSim.ui.closeMenu());
  game.assertNoErrors();
});

test('played time: the job delivered pays the player 25 % with a note; the captain goes on from there', async () => {
  const before = await game.evaluate(state);
  const captain = before.company.captains[0];
  const job = captain.leg.job;
  const to = captain.leg.to;
  const leftS = captain.now.leftS;
  await game.advance(leftS - 5);
  const almost = await game.evaluate(state);
  assert.equal(almost.mode, 'fly');
  assert.equal(almost.company.jobs, 0);
  assert.equal(almost.company.captains[0].now.phase, 'arrive');
  assert.equal(almost.company.captains[0].now.step, 'taxi-in', 'the last of its flight: the taxi to the mooring');
  const moorM = Math.hypot(almost.company.captains[0].now.x - to.x, almost.company.captains[0].now.z - to.z);
  assert.ok(moorM < 300, 'where its flight is: off ' + to.name + ': ' + moorM);
  // frame by frame to the payment: the money chip shows it on the next frame
  const chip = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const career = sim.service('career');
    for (let i = 0; i < 60 * 10; i++) {
      sim.debug.frame(1 / 60);
      if (career.company().jobs > 0) {
        sim.debug.frame(1 / 60);
        return { text: document.querySelector('.wk-chip-v').textContent, money: career.money() };
      }
    }
    return null;
  });
  assert.ok(chip, 'paid within ten seconds');
  assert.ok(chip.text.startsWith('$' + chip.money.toLocaleString('en-US')), 'the chip shows the pay at once: ' + JSON.stringify(chip));
  const paid = await game.evaluate(state);
  const share = Math.round(job.pay * SHARE);
  assert.equal(paid.company.jobs, 1);
  assert.equal(paid.company.earnedUsd, share);
  assert.equal(paid.money, before.money + share);
  assert.match(paid.toast.text, new RegExp(`^Coast Air: ${captain.name} delivered .+ to ${to.name} · your share \\+\\$${share}$`));
  assert.equal(paid.toast.kind, 'good');
  assert.deepEqual(paid.events, ['assigned', 'delivered']);
  assert.equal(paid.company.captains[0].now.phase, 'unload', 'the load goes ashore');
  await game.advance(65);
  assert.equal((await game.evaluate(state)).company.captains[0].dock.id, to.id, 'then at the dock it flew to');
  assert.equal(paid.company.captains[0].jobs, 1);
  assert.equal(paid.saved.company.earnedUsd, share, 'saved with the journey');
  assert.equal(paid.saved.money, paid.money);
  assert.equal(paid.jobsDone, before.jobsDone, 'the player\'s own count is the player\'s');
  game.assertNoErrors();
});

test('paused, nothing goes on: no played time, no pay', async () => {
  const before = await game.evaluate(state);
  await game.evaluate(() => window.SeaplaneSim.ui.openMenu());
  assert.equal((await game.evaluate(state)).mode, 'menu');
  // real frames of the main loop with the pause menu up (sim.debug.advance moves only a flight): ten minutes of them
  const frames = await game.evaluate(() => {
    let n = 0;
    for (let i = 0; i < 600; i++) n += window.SeaplaneSim.debug.frame(1).frames;
    return n;
  });
  assert.equal(frames, 600);
  const paused = await game.evaluate(state);
  assert.equal(paused.company.clockS, before.company.clockS);
  assert.equal(paused.company.jobs, before.company.jobs);
  assert.equal(paused.money, before.money);
  await game.evaluate(() => window.SeaplaneSim.ui.closeMenu());
  await game.advance(5);
  const going = await game.evaluate(state);
  assert.ok(Math.abs(going.company.clockS - (before.company.clockS + 5)) < 0.05, 'and on again once the flight goes on');
  game.assertNoErrors();
});

test('Turbo runs the played time as fast as the world: no cap', async () => {
  const result = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    // high and far from any dock (the navigation target): nothing stops Turbo
    sim.debug.reset({ x: 6000, z: -9000, y: 1600, speed: 50, headingDeg: 0 });
    const set = sim.turbo.set(4);
    const clock = () => sim.service('career').company().clockS;
    const before = clock();
    for (let i = 0; i < 60; i++) sim.debug.frame(1 / 60); // one real second
    const out = { set, rate: sim.turbo.rate(), playedS: clock() - before };
    sim.turbo.set(1);
    return out;
  });
  assert.equal(result.set, null, 'Turbo engaged');
  assert.equal(result.rate, 4);
  assert.ok(Math.abs(result.playedS - 4) < 0.05, 'four seconds of played time in one real second: ' + result.playedS);
  await game.evaluate(parkHome);
  await game.advance(SETTLE_S);
  game.assertNoErrors();
});

test('a rewind takes the company back with the flight: a job paid since is not paid yet; played again it is paid once', async () => {
  const start = await game.evaluate(state);
  const tookS = await game.evaluate(playUntilJobs, [start.company.jobs + 1, 10, 5400]);
  const paid = await game.evaluate(state);
  assert.equal(paid.company.jobs, start.company.jobs + 1, 'a second job within an hour and a half: ' + tookS);
  const info = await game.evaluate(() => window.SeaplaneSim.rewind(30));
  assert.ok(info, 'rewound');
  const rewound = await game.evaluate(state);
  assert.equal(rewound.mode, 'fly');
  assert.equal(rewound.company.jobs, start.company.jobs, 'the job is not delivered yet');
  assert.equal(rewound.company.earnedUsd, start.company.earnedUsd);
  assert.equal(rewound.money, start.money, 'and not paid');
  assert.ok(Math.abs(paid.company.clockS - rewound.company.clockS - info.seconds) < 1e-6, 'the played time goes back with the flight');
  assert.deepEqual([rewound.saved.money, rewound.saved.company.jobs], [start.money, start.company.jobs], 'the save says so');
  assert.equal(rewound.toast, null, 'the note of the delivery is gone');
  const againS = await game.evaluate(playUntilJobs, [start.company.jobs + 1, 10, 60]);
  const again = await game.evaluate(state);
  assert.equal(again.company.jobs, paid.company.jobs, 'delivered again within the time gone back: ' + againS);
  assert.equal(again.company.earnedUsd, paid.company.earnedUsd, 'the same share');
  assert.equal(again.money, paid.money, 'paid once');
  game.assertNoErrors();
});

test('crashed, the clock waits; the company comes back with the journey after a reload', async () => {
  await game.evaluate(() => window.SeaplaneSim.world.crash('Hit a test pylon'));
  await game.advance(0.5);
  const crashed = await game.evaluate(state);
  await game.advance(5);
  assert.equal((await game.evaluate(state)).company.clockS, crashed.company.clockS, 'no played time on the wreck');
  await game.evaluate(() => window.SeaplaneSim.rewind(30));
  const before = await game.evaluate(state);
  await game.reload();
  await game.evaluate(listen);
  await game.evaluate(tools);
  await game.startTask('career', { seed: 7 });
  await game.advance(1);
  const after = await game.evaluate(state);
  assert.equal(after.saved.company.v, 3);
  assert.equal(after.company.captains.length, 1);
  const [was, is] = [before.company.captains[0], after.company.captains[0]];
  assert.deepEqual([is.name, is.aircraftId, is.jobs, is.legs], [was.name, was.aircraftId, was.jobs, was.legs]);
  assert.deepEqual(is.leg, was.leg, 'the leg under way goes on');
  assert.equal(after.company.earnedUsd, before.company.earnedUsd);
  assert.equal(after.company.jobs, before.company.jobs);
  assert.ok(Math.abs(after.company.clockS - before.company.clockS - 1) < 0.1, 'the clock goes on from where it was');
  game.assertNoErrors();
});

test('Take back part way: the captain stops, the player keeps 25 % of the part flown, the job is back on its board while its slot posts it', async () => {
  await game.evaluate(boardsKnown);
  // to the middle of a job's flight
  const flying = await game.evaluate(async () => {
    const career = window.SeaplaneSim.service('career');
    const inCruise = () => {
      const [c] = career.company().captains;
      return c.now.phase === 'cruise' && c.now.kind === 'job' && c.now.fraction > 0.3;
    };
    await window.coastAir.play(5, 5400, inCruise);
    return inCruise();
  });
  assert.ok(flying, 'flying a job within an hour and a half');
  const before = await game.evaluate(state);
  const captain = before.company.captains[0];
  const { job, from } = captain.leg;
  const back = await game.evaluate(id => window.SeaplaneSim.service('career').takeBack(id), captain.id);
  assert.equal(back, null);
  const after = await game.evaluate(state);
  assert.deepEqual(after.company.captains, []);
  const share = after.money - before.money;
  assert.ok(share > 0 && share < Math.round(job.pay * SHARE), `a part of the share: ${share} of ${job.pay}`);
  assert.equal(after.company.earnedUsd, before.company.earnedUsd + share);
  assert.deepEqual(after.free.map(a => a.id), [captain.aircraftId], 'free to fly or give again');
  assert.equal(after.toast.text, `${captain.name} hands back Beaver C-GFLT · your share of the part flown +$${share}`);
  assert.deepEqual(after.events.slice(-1), ['released']);
  assert.deepEqual(after.company.claims.ids.includes(job.id), false);
  const board = await game.evaluate(async id => (await window.SeaplaneSim.service('career').board(id)).jobs, from.id);
  // back on the board where it was taken while its slot still posts it; else that slot shows its next card
  const posted = isPosted(after.saved.seed, job.id, after.company.clockS);
  assert.equal(board.some(card => card.id === job.id), posted, 'the job is back on its board: ' + posted);
  const [site, , place] = job.id.split('/');
  assert.ok(board.some(card => card.id.startsWith(site + '/') && card.id.endsWith('/' + place)), 'its slot shows a card');
  game.assertNoErrors();
});

test('Fly on a captain\'s aircraft takes it back first; the hangar says who flies it', async () => {
  await game.evaluate(parkHome);
  await game.advance(SETTLE_S);
  const out = await game.evaluate(() => {
    const career = window.SeaplaneSim.service('career');
    const id = career.freeAircraft()[0].id;
    const assigned = career.assign(id);
    const row = (() => {
      window.SeaplaneSim.ui.openMenu('career');
      document.querySelector('.wk-switch [data-view="hangar"]').click();
      const node = [...document.querySelectorAll('.wk-card')].find(card => /Captain .+ flies it for Coast Air/.test(card.textContent));
      return node ? node.textContent : null;
    })();
    window.SeaplaneSim.ui.closeMenu();
    const flown = career.fly(id);
    return { id, assigned, row, flown, captains: career.company().captains.length, hangar: career.hangar().flown };
  });
  assert.equal(out.assigned, null);
  assert.match(out.row || '', /Captain .+ flies it for Coast Air\. Fly takes it back\./);
  assert.equal(out.flown, null);
  assert.equal(out.captains, 0);
  assert.equal(out.hangar, out.id);
  assert.deepEqual((await game.evaluate(state)).events.slice(-1), ['released']);
  game.assertNoErrors();
});

test('the boards post on played time with no delivery; held still in a menu; a job the player takes is claimed', async () => {
  await game.evaluate(parkHome);
  await game.advance(SETTLE_S);
  const home = () => game.evaluate(async () => (await window.SeaplaneSim.service('career').board('home')).jobs.map(card => card.id));
  const before = await home();
  assert.ok(before.length > 0);
  // the menu open: no played time, the same board (ten minutes of frames)
  await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    sim.ui.openMenu('career');
    for (let i = 0; i < 600; i++) sim.debug.frame(1);
  });
  assert.deepEqual(await home(), before, 'the board stays while the menu is open');
  await game.evaluate(() => window.SeaplaneSim.ui.closeMenu());
  // played time: each slot posts its next card within BOARD_SLOT_S (300 s), with no job delivered
  const jobsDone = (await game.evaluate(state)).jobsDone;
  await game.evaluate(() => window.SeaplaneSim.debug.advance(310));
  const later = await home();
  assert.equal((await game.evaluate(state)).jobsDone, jobsDone, 'nothing delivered');
  assert.equal(later.length, before.length);
  assert.deepEqual(later.filter(id => before.includes(id)), [], 'each slot posted a new card: ' + before + ' -> ' + later);
  // the player takes one: claimed (no captain can take it); dropped, it is back on the board
  const id = later[0];
  // (the aircraft drifts off the berth in five minutes of wind: back to it to take a job)
  await game.evaluate(parkHome);
  await game.advance(SETTLE_S);
  assert.deepEqual(await home(), later, 'the same board a moment later');
  const taken = await game.evaluate(jobId => window.SeaplaneSim.service('career').accept(jobId), id);
  assert.equal(taken && taken.id, id);
  assert.ok((await game.evaluate(state)).company.claims.ids.includes(id), 'claimed');
  assert.equal((await home()).includes(id), false, 'gone from the board');
  assert.ok(await game.evaluate(() => window.SeaplaneSim.service('career').dropJob()), 'dropped');
  assert.equal((await game.evaluate(state)).company.claims.ids.includes(id), false, 'released');
  assert.ok((await home()).includes(id), 'back on the board');
  game.assertNoErrors();
});

test('an old save: each pilot\'s Beaver is the player\'s, flown by them as a captain; the refund and one note', async () => {
  const before = await game.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('ff.career'));
    const pilot = (id, name, registration) => ({ id, name, registration, route: { a: 'home', b: '1,-1' }, runs: 3, earnedUsd: 900 });
    saved.work.company = { v: 1, clockS: 400, earnedUsd: 1800, runs: 4, pilots: [pilot('p1', 'Erik', 'C-GFLX'), pilot('p2', 'Ingrid', 'C-GFLY')] };
    saved.work.hangar.fleet = saved.work.hangar.fleet.filter(a => a.id === saved.work.hangar.flown);
    localStorage.setItem('ff.career', JSON.stringify(saved));
    return { money: saved.work.money, fleet: saved.work.hangar.fleet.length };
  });
  await game.reload();
  await game.startTask('career', { seed: 7 });
  await game.advance(1);
  const after = await game.evaluate(state);
  assert.equal(after.money, before.money + 8000 + 14000, 'the hire paid back less each Beaver');
  assert.deepEqual(after.company.captains.map(c => [c.name, c.registration, c.type, c.dock.id]),
    [['Erik', 'C-GFLX', 'beaver', 'home'], ['Ingrid', 'C-GFLY', 'beaver', 'home']]);
  assert.equal(after.company.earnedUsd, 1800);
  const text = 'Coast Air has changed: your pilots\' Beavers C-GFLX and C-GFLY are now yours, flown by captains Erik and '
    + 'Ingrid. You keep 25 % of the pay of each job. Refunded: $22,000.';
  assert.equal(after.toast.text, text);
  assert.equal(after.saved.company.v, 3);
  assert.equal(after.saved.company.notice, null, 'said once');
  const view = await game.evaluate(openCompany);
  assert.equal(view.notice, text, 'and in the view for the session');
  assert.equal(view.captains.length, 2);
  assert.equal(await screenshotBoth('career-company-old-save'), PHONE.width, 'no sideways scroll on a phone');
  await game.evaluate(() => window.SeaplaneSim.ui.closeMenu());
  await game.reload();
  await game.startTask('career', { seed: 7 });
  await game.advance(1);
  const again = await game.evaluate(state);
  assert.equal(again.money, after.money, 'converted once');
  assert.notEqual(again.toast && again.toast.text, text);
  game.assertNoErrors();
});

test('with Air traffic on, the captain\'s aircraft is in the world: kept, its registration, the player\'s paint', async () => {
  // Crowberry Narrows and Fossli found: nothing at home goes to them, so the captain ferries empty to Crowberry
  // Narrows (the nearest with work), takes a job there to a dock found and flies it in sight of the player on the bay
  const storage = { 'ff.set.traffic': '"rare"', 'ff.career': sitesSave([CROWBERRY, FOSSLI]) };
  const traffic = await launchGame({ size: DESKTOP, storage });
  try {
    await traffic.startTask('career', { seed: 7 });
    await traffic.advance(SETTLE_S);
    await traffic.evaluate(boardsKnown);
    await traffic.evaluate(() => {
      const career = window.SeaplaneSim.service('career');
      career.earn(30000, 'test');
      career.buy('beaver');
    });
    assert.equal(await traffic.evaluate(() => window.SeaplaneSim.service('career').assign('nowhere')), 'unknown');
    assert.equal(await traffic.evaluate(() => window.SeaplaneSim.service('career').assign('a1')), null);
    // the leg's ferry is worked out in the background (the traffic's worker): the aircraft shows once it is known
    const shown = async () => {
      for (let i = 0; i < 20; i++) {
        await traffic.advance(1);
        await traffic.evaluate(async () => {
          const service = window.SeaplaneSim.service('traffic');
          for (let j = 0; j < 600 && service.ferryStats().pending > 0; j++) await new Promise(resolve => setTimeout(resolve, 50));
        });
        const seen = await traffic.evaluate(() => {
          const sim = window.SeaplaneSim;
          const [captain] = sim.service('career').company().captains;
          const list = sim.service('traffic').list().filter(a => a.keep).map(a => ({
            id: a.id, registration: a.registration, tag: a.tag, kind: a.kind, phase: a.phase, paint: a.paint, type: a.type,
          }));
          return list.length && captain.leg ? { captain, list } : null;
        });
        if (seen) return seen;
      }
      return null;
    };
    const seen = await shown();
    assert.ok(seen, 'shown');
    assert.deepEqual([seen.captain.leg.kind, seen.captain.leg.to.id], ['ferry', CROWBERRY], 'empty to the nearest dock with work');
    assert.equal(seen.list.length, 1);
    const [aircraft] = seen.list;
    assert.equal(aircraft.id, seen.captain.aircraft);
    assert.equal(aircraft.registration, 'C-GFLT');
    assert.equal(aircraft.tag, 'company:c1');
    assert.equal(aircraft.type, 'beaver');
    assert.equal(aircraft.kind, 'ferry');
    assert.deepEqual(aircraft.paint, { body: 0xdcdeda, accent: 0x9e1b1d, trim: 0xd29a32, nose: 0x1a283a }, 'the Beaver\'s factory paint the player wears');

    // a reset and a rewind clear the traffic round the player: the captain's aircraft is shown again where its leg is
    await traffic.evaluate(parkHome);
    const reset = await shown();
    assert.deepEqual(reset && reset.list.map(a => a.tag), ['company:c1'], 'back after a reset');
    assert.ok(await traffic.evaluate(() => window.SeaplaneSim.rewind(1)), 'rewound');
    const rewound = await shown();
    assert.deepEqual(rewound && rewound.list.map(a => a.tag), ['company:c1'], 'back after a rewind');

    // the job's whole leg in sight: it loads moored off Crowberry Narrows, taxis out, takes off, flies to the job's dock
    // (Fossli or home, whichever the board posts then), lands and moors there, and is paid then (the player out on
    // the bay between the docks, clear of the lanes)
    await traffic.evaluate(() => window.SeaplaneSim.debug.reset({ x: 400, z: 200, headingDeg: 90 }));
    await traffic.advance(2);
    const flown = await traffic.evaluate(async () => {
      const sim = window.SeaplaneSim;
      const career = sim.service('career');
      const service = sim.service('traffic');
      const phases = [];
      let took = null;
      for (let i = 0; i < 2400 && career.company().jobs === 0; i++) {
        sim.debug.advance(1);
        // the next flight is worked out in the traffic's worker while the game goes on: a few real moments for it
        for (let j = 0; j < 100 && service.ferryStats().pending > 0; j++) await new Promise(resolve => setTimeout(resolve, 30));
        const [captain] = career.company().captains;
        if (!captain.leg || captain.leg.kind !== 'job') continue;
        took = took || { from: captain.leg.from.id, to: captain.leg.to.id };
        const [a] = sim.service('traffic').list().filter(x => x.keep);
        const phase = a ? a.kind + ':' + a.phase : 'none';
        if (phase !== phases[phases.length - 1]) phases.push(phase);
      }
      const [a] = sim.service('traffic').list().filter(x => x.keep);
      const [captain] = career.company().captains;
      return {
        jobs: career.company().jobs, phases, took, phase: captain.now.phase, legs: captain.legs,
        at: a ? { kind: a.kind, phase: a.phase, x: a.x, z: a.z } : null,
        docks: career.companyDocks(),
      };
    });
    assert.equal(flown.jobs, 1, JSON.stringify(flown));
    assert.equal(flown.took.from, CROWBERRY, 'a job off the board of the dock it flew to');
    assert.ok([FOSSLI, 'home'].includes(flown.took.to), 'the best job there that goes to a dock found: ' + flown.took.to);
    const dest = flown.docks.find(dock => dock.id === flown.took.to);
    assert.match(flown.phases[0], /:moored$/, 'moored off the dock while loading: ' + flown.phases.join(' '));
    for (const phase of ['ferry:taxi', 'ferry:takeoff', 'ferry:climb', 'arrive:final', 'arrive:moored']) {
      assert.ok(flown.phases.includes(phase), phase + ' in ' + flown.phases.join(' '));
    }
    assert.equal(flown.phases.includes('none'), false, 'never gone');
    assert.equal(flown.phase, 'unload');
    assert.deepEqual([flown.at.kind, flown.at.phase], ['arrive', 'moored']);
    const fromDestM = Math.hypot(flown.at.x - dest.x, flown.at.z - dest.z);
    assert.ok(fromDestM < 250, 'moored off ' + dest.name + ': ' + fromDestM);

    // unloaded, it chooses again with its aircraft still moored there in sight: that sight ends no further leg
    const next = await traffic.evaluate(async legsBefore => {
      const sim = window.SeaplaneSim;
      const career = sim.service('career');
      const service = sim.service('traffic');
      for (let i = 0; i < 45; i++) {
        sim.debug.advance(1);
        for (let j = 0; j < 100 && service.ferryStats().pending > 0; j++) await new Promise(resolve => setTimeout(resolve, 30));
      }
      const company = career.company();
      const [captain] = company.captains;
      return { jobs: company.jobs, legs: captain.legs - legsBefore, leg: captain.leg, dock: captain.dock.id, phase: captain.now.phase };
    }, flown.legs);
    assert.equal(next.jobs, 1, 'no job paid where the aircraft lies: ' + JSON.stringify(next));
    assert.ok(next.legs <= 1, 'at most the next leg begun: ' + next.legs);
    if (next.leg) {
      assert.equal(next.leg.from.id, dest.id, 'the next leg begins at this dock');
      assert.equal(next.leg.deliveredS, null);
      assert.ok(['dock', 'depart'].includes(next.phase), 'and is only beginning: ' + next.phase);
    } else {
      assert.equal(next.dock, dest.id, 'waiting where it unloaded');
    }
    traffic.assertNoErrors();
  } finally {
    await traffic.close();
  }
});

test('with Air traffic on, a captain waiting for work is moored off the dock near the player, off the player\'s berth', async () => {
  // only Fossli found: the captain waits at home for a job or a ferry to it, moored off the home dock in sight
  const storage = { 'ff.set.traffic': '"rare"', 'ff.career': sitesSave([FOSSLI]) };
  const traffic = await launchGame({ size: DESKTOP, storage });
  try {
    await traffic.startTask('career', { seed: 7 });
    await traffic.advance(SETTLE_S);
    await traffic.evaluate(boardsKnown);
    await traffic.evaluate(() => {
      const career = window.SeaplaneSim.service('career');
      career.earn(30000, 'test');
      career.buy('beaver');
    });
    assert.equal(await traffic.evaluate(() => window.SeaplaneSim.service('career').assign('a1')), null);
    let seen = null;
    for (let i = 0; i < 20 && !seen; i++) {
      await traffic.advance(1);
      seen = await traffic.evaluate(async () => {
        const sim = window.SeaplaneSim;
        const service = sim.service('traffic');
        for (let j = 0; j < 600 && service.ferryStats().pending > 0; j++) await new Promise(resolve => setTimeout(resolve, 50));
        const [a] = service.list().filter(x => x.keep);
        const [captain] = sim.service('career').company().captains;
        const home = sim.world.home;
        return a ? {
          now: captain.now, id: a.id, tag: a.tag, kind: a.kind, phase: a.phase,
          fromBerthM: Math.hypot(a.x - home.x, a.z - home.z),
          playerFromBerthM: Math.hypot(sim.plane.pos.x - home.x, sim.plane.pos.z - home.z),
        } : null;
      });
    }
    assert.ok(seen, 'shown');
    assert.equal(seen.now.phase, 'idle', 'waiting for work at home');
    assert.deepEqual([seen.tag, seen.kind, seen.phase], ['company:c1', 'ferry', 'moored']);
    assert.ok(seen.fromBerthM > 15 && seen.fromBerthM < 250, 'moored off the home dock, not at its berth: ' + seen.fromBerthM);
    assert.ok(seen.playerFromBerthM < 10, 'the player keeps the berth: ' + seen.playerFromBerthM);

    // played time until it has work: the same aircraft leaves from that mooring (never gone, never put somewhere else)
    const left = await traffic.evaluate(async () => {
      const sim = window.SeaplaneSim;
      const career = sim.service('career');
      const service = sim.service('traffic');
      const phases = [];
      const ids = new Set();
      let leg = null;
      for (let i = 0; i < 3600; i++) {
        sim.debug.advance(1);
        for (let j = 0; j < 100 && service.ferryStats().pending > 0; j++) await new Promise(resolve => setTimeout(resolve, 30));
        const [captain] = career.company().captains;
        const [a] = service.list().filter(x => x.keep);
        if (a) ids.add(a.id);
        const phase = a ? a.kind + ':' + a.phase : 'none';
        if (phase !== phases[phases.length - 1]) phases.push(phase);
        if (captain.leg) leg = leg || { kind: captain.leg.kind, from: captain.leg.from.id, to: captain.leg.to.id, atS: i };
        if (leg && a && a.phase !== 'moored') break;
      }
      return { leg, phases, ids: [...ids] };
    });
    assert.ok(left.leg, 'work within an hour of played time');
    assert.deepEqual([left.leg.from, left.leg.to], ['home', FOSSLI], JSON.stringify(left));
    assert.deepEqual(left.ids, [seen.id], 'the same aircraft: ' + JSON.stringify(left));
    assert.equal(left.phases.includes('none'), false, 'never gone: ' + left.phases.join(' '));
    assert.match(left.phases[left.phases.length - 1], /^ferry:taxi$/, 'it taxis out from the mooring: ' + left.phases.join(' '));
    traffic.assertNoErrors();
  } finally {
    await traffic.close();
  }
});

test('with Air traffic on, a Sea Eagle given to a captain is a Sea Eagle in the world, flown with its own numbers', async () => {
  // only Fossli found: the captain waits at home, then flies a job or a ferry to Fossli in sight of the player (whose
  // engine is off, as the game has it at a berth: an aircraft left idling drifts into the taxi lane in a few minutes)
  const storage = { 'ff.set.traffic': '"rare"', 'ff.set.engineStart': '"off"', 'ff.career': sitesSave([FOSSLI]) };
  const traffic = await launchGame({ size: DESKTOP, storage });
  try {
    await traffic.startTask('career', { seed: 7 });
    await traffic.advance(SETTLE_S);
    await traffic.evaluate(boardsKnown);
    // the Sea Eagle bought is the one flown: the player takes the Beaver again and gives the Sea Eagle away
    const given = await traffic.evaluate(() => {
      const career = window.SeaplaneSim.service('career');
      career.earn(30000, 'test');
      return [career.buy('seaeagle'), career.fly('a1'), career.assign('a2')];
    });
    assert.deepEqual(given, [null, null, null]);
    let seen = null;
    for (let i = 0; i < 20 && !seen; i++) {
      await traffic.advance(1);
      seen = await traffic.evaluate(async () => {
        const sim = window.SeaplaneSim;
        const service = sim.service('traffic');
        for (let j = 0; j < 600 && service.ferryStats().pending > 0; j++) await new Promise(resolve => setTimeout(resolve, 50));
        const [a] = service.list().filter(x => x.keep);
        const [captain] = sim.service('career').company().captains;
        const home = sim.world.home;
        const numbers = service.typeNumbers('seaeagle');
        return a ? {
          captain: [captain.type, captain.registration, captain.now.phase],
          aircraft: [a.tag, a.model, a.type, a.registration, a.sound, a.kind, a.phase],
          massKg: a.massKg, paint: a.paint, fromBerthM: Math.hypot(a.x - home.x, a.z - home.z),
          numbers: [numbers.type, numbers.cruiseKt, numbers.body.airframe, service.typeNumbers('beaver').cruiseKt],
          tables: service.ferryStats().tables,
        } : null;
      });
    }
    assert.ok(seen, 'shown');
    assert.deepEqual(seen.captain, ['seaeagle', 'C-GFLA', 'idle']);
    assert.deepEqual(seen.aircraft, ['company:c1', 'seaeagle', 'seaeagle', 'C-GFLA', 'twinTurbine', 'ferry', 'moored']);
    assert.ok(seen.massKg > 2000 && seen.massKg <= 2465, 'a Sea Eagle\'s mass: ' + seen.massKg);
    assert.deepEqual(seen.paint, PLANES.seaeagle.factory.colors, 'the paint the player wears, as it lies on a Sea Eagle');
    assert.ok(seen.fromBerthM > 40 && seen.fromBerthM < 250, 'moored off the home dock, clear of the berth: ' + seen.fromBerthM);
    assert.deepEqual(seen.numbers, ['seaeagle', 108, 'seaeagle', 95]);
    assert.match(seen.tables.seaeagle, /^[0-9a-f]{12}$/, 'the Sea Eagle\'s own route table is loaded');
    assert.match(seen.tables.beaver, /^[0-9a-f]{12}$/);
    assert.notEqual(seen.tables.seaeagle, seen.tables.beaver);

    // played time until its first job is flown and unloaded: the same aircraft taxis out, takes off, cruises, lands
    // and moors, on the whole flight the worker flew for a Sea Eagle
    const flown = await traffic.evaluate(async () => {
      const sim = window.SeaplaneSim;
      const career = sim.service('career');
      const service = sim.service('traffic');
      const phases = [];
      const ids = new Set();
      let airKt = 0;
      let liftKt = 0;
      let crashed = false;
      let flight = null;
      const waiting = () => career.company().jobs === 0 || career.company().captains[0].now.phase !== 'idle';
      for (let i = 0; i < 3600 && waiting(); i++) {
        sim.debug.advance(1);
        const leg = career.company().captains[0].leg;
        if (leg && leg.kind === 'job') flight = flight || { to: leg.to.id, s: leg.flight.s };
        for (let j = 0; j < 100 && service.ferryStats().pending > 0; j++) await new Promise(resolve => setTimeout(resolve, 30));
        const [a] = service.list().filter(x => x.keep);
        if (a) ids.add(a.id);
        const phase = a ? a.phase : 'none';
        if (phase !== phases[phases.length - 1]) phases.push(phase);
        if (!a) continue;
        crashed = crashed || a.crashed;
        if (a.phase === 'climb' && !liftKt) liftKt = a.speedKt;
        if (!a.onWater) airKt = Math.max(airKt, a.speedKt);
      }
      const [captain] = career.company().captains;
      const flown = service.ferryStats().flights;
      return {
        phases, ids: [...ids], airKt, liftKt, crashed, jobs: career.company().jobs, at: captain.dock.id, legs: captain.legs, flight,
        flights: [flown.flown, flown.failed],
      };
    });
    assert.equal(flown.jobs, 1, 'a job flown within an hour of played time: ' + JSON.stringify(flown));
    assert.equal(flown.at, FOSSLI);
    assert.equal(flown.flight.to, FOSSLI);
    assert.ok(flown.flight.s > 300 && flown.flight.s < 600, 'the leg has the time of its whole flight: ' + flown.flight.s);
    assert.ok(flown.flights[0] >= 1 && flown.flights[1] === 0, 'flown in the worker, none failed: ' + flown.flights);
    assert.equal(flown.crashed, false);
    assert.equal(flown.ids.length, 1, 'the same aircraft throughout');
    assert.equal(flown.phases.includes('none'), false, 'never gone: ' + flown.phases.join(' '));
    for (const phase of ['moored', 'taxi', 'takeoff', 'climb', 'cruise', 'final', 'flare', 'rollout']) {
      assert.ok(flown.phases.includes(phase), phase + ' in ' + flown.phases.join(' '));
    }
    assert.equal(flown.phases[flown.phases.length - 1], 'moored', 'moored at Fossli: ' + flown.phases.join(' '));
    assert.ok(flown.liftKt > 60 && flown.liftKt < 90, 'off the water at a Sea Eagle\'s speed: ' + flown.liftKt);
    assert.ok(flown.airKt > 100 && flown.airKt < 120, 'up to its cruise of 108 kt, faster than a Beaver flies: ' + flown.airKt);
    traffic.assertNoErrors();
  } finally {
    await traffic.close();
  }
});
