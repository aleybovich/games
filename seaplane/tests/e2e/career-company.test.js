// Work mode, Coast Air in the running game (PLAN row 55, ARCHITECTURE 4.18.4): the Work tab's Company view, hiring a
// pilot on a route between two docks found, the runs paid into the money with a note as played time goes on, nothing
// while paused, nothing taken back by a rewind, the company kept through a reload; and with Air traffic on, the
// company's aircraft in the world in the player's paint and registration family.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from '../harness/game.mjs';

const ARTIFACTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'artifacts');
const DESKTOP = { width: 1280, height: 720 };
/** Longer than the time the aircraft has to sit at a berth (BERTH_DWELL_S). */
const SETTLE_S = 2.5;
const FOSSLI = '1,-1'; // Fossli Landing, 1.9 km north-east of home across the bay (tests/e2e/career-cabins.test.js)
const PRICE_USD = 12000;

let game;
before(async () => {
  game = await launchGame({ size: DESKTOP });
  await game.evaluate(() => {
    window.companyEvents = [];
    window.SeaplaneSim.on('company:hired', payload => window.companyEvents.push({ name: 'hired', payload }));
    window.SeaplaneSim.on('company:delivered', payload => window.companyEvents.push({ name: 'delivered', payload }));
  });
  await game.startTask('career', { seed: 7 });
  await game.advance(SETTLE_S);
});
after(() => game && game.close());

/* ---------- page-side helpers ---------- */

/** Puts the aircraft at rest at a cabin's berth, nose out to open water (it is found there). */
async function parkAt(id) {
  const sim = window.SeaplaneSim;
  const [cx, cz] = id.split(',').map(Number);
  const record = await sim.world.cabinInChunk(cx, cz);
  sim.debug.reset({ x: record.berthX, z: record.berthZ, headingDeg: (record.approachHeadingDeg + 180) % 360 });
}

/** Waits until the traffic's worker has worked out every ferry asked of it (they come in the background). */
async function plansDone() {
  const traffic = window.SeaplaneSim.service('traffic');
  for (let i = 0; i < 600 && traffic.ferryStats().pending > 0; i++) await new Promise(resolve => setTimeout(resolve, 50));
  return traffic.ferryStats();
}

/** Opens the Work tab on the Company view, waits for the routes to be checked (a ferry each way), and reads it. */
async function openCompany() {
  const sim = window.SeaplaneSim;
  if (sim.mode() === 'fly') sim.ui.openMenu('career');
  else sim.ui.selectMenuTab('career');
  document.querySelector('.wk-switch [data-view="company"]').click();
  const text = selector => (document.querySelector(selector) ? document.querySelector(selector).textContent : null);
  const checking = () => !!document.querySelector('.co-checking') || /^Checking/.test(text('.co-hire .co-estimate') || '');
  for (let i = 0; i < 600 && checking(); i++) await new Promise(resolve => setTimeout(resolve, 50));
  const hire = document.querySelector('.co-hire');
  return {
    pressed: document.querySelector('.wk-switch [aria-pressed="true"]').textContent,
    heading: text('.co-heading'),
    intro: text('.co-intro'),
    note: text('.co-note'),
    hire: hire ? {
      title: hire.querySelector('b').textContent,
      price: hire.querySelector('.wk-price').textContent,
      from: [...hire.querySelectorAll('select[data-field="a"] option')].map(o => ({ id: o.value, label: o.textContent, selected: o.selected })),
      to: [...hire.querySelectorAll('select[data-field="b"] option')].map(o => ({ id: o.value, label: o.textContent, selected: o.selected })),
      estimate: text('.co-hire .co-estimate'),
      note: text('.co-hire-note'),
      enabled: !hire.querySelector('.co-hire-go').disabled,
    } : null,
    pilots: [...document.querySelectorAll('.co-pilot')].map(row => ({
      id: row.dataset.pilot,
      title: row.querySelector('b').textContent,
      earned: row.querySelector('.co-earned').textContent,
      route: row.querySelector('.co-route').textContent,
      status: row.querySelector('.co-status').textContent,
      canEdit: !!row.querySelector('.co-edit'),
    })),
  };
}

/** The company as the service tells it, the money, the toast. */
function state() {
  const sim = window.SeaplaneSim;
  const career = sim.service('career');
  const toast = document.getElementById('toast');
  return {
    mode: sim.mode(),
    company: career.company(),
    money: career.money(),
    toast: toast.classList.contains('on') ? { text: toast.textContent, kind: toast.dataset.kind } : null,
    events: (window.companyEvents || []).map(event => event.name),
    saved: (JSON.parse(localStorage.getItem('ff.career') || 'null') || {}).work,
  };
}

async function screenshotBoth(name) {
  await game.screenshot(path.join(ARTIFACTS, `${name}-desktop.png`));
  await game.setSize('phone');
  await game.screenshot(path.join(ARTIFACTS, `${name}-phone.png`));
  await game.setSize(DESKTOP);
}

/* ---------- the tests ---------- */

test('the Work tab has a Company view: with only home found, no route yet', async () => {
  await game.evaluate(() => window.SeaplaneSim.service('career').earn(20000, 'test'));
  const view = await game.evaluate(openCompany);
  assert.equal(view.pressed, 'Company');
  assert.equal(view.heading, 'Coast Air');
  assert.match(view.intro, /never while the game is closed, paused or in a menu/);
  assert.equal(view.note, null, 'at the home dock');
  assert.equal(view.hire.title, 'Hire pilot 1 of 3');
  assert.equal(view.hire.price, '$12,000');
  assert.deepEqual(view.hire.from.map(o => o.id), ['home']);
  assert.deepEqual(view.hire.to, []);
  assert.match(view.hire.estimate, /^Find another dock first/);
  assert.equal(view.hire.note, null, 'said once, on the picker\'s line');
  assert.equal(view.hire.enabled, false);
  assert.deepEqual(view.pilots, []);
  await game.evaluate(() => window.SeaplaneSim.ui.closeMenu());
  game.assertNoErrors();
});

test('at a second dock found the route is there: Hire takes the money and the pilot starts flying', async () => {
  await game.evaluate(parkAt, FOSSLI);
  await game.advance(SETTLE_S);
  const view = await game.evaluate(openCompany);
  assert.deepEqual(view.hire.from.find(o => o.selected), { id: FOSSLI, label: 'Fossli Landing', selected: true }, 'from where the aircraft is');
  assert.deepEqual(view.hire.to.map(o => o.id), ['home']);
  assert.match(view.hire.to[0].label, /^Home dock · 1\.\d km$/);
  assert.match(view.hire.estimate, /^About \$\d+ a run, one every \d+ min · \$[\d,]+ an hour$/);
  assert.equal(view.hire.enabled, true);
  await screenshotBoth('career-company-hire');

  const before = await game.evaluate(state);
  await game.evaluate(() => document.querySelector('.co-hire-go').click());
  const hired = await game.evaluate(openCompany);
  const after = await game.evaluate(state);
  assert.equal(after.money, before.money - PRICE_USD);
  assert.equal(after.company.pilots.length, 1);
  const pilot = after.company.pilots[0];
  assert.equal(pilot.registration, 'C-GFLA', 'the player\'s registration family (C-GFLT)');
  assert.deepEqual([pilot.route.a.id, pilot.route.b.id], [FOSSLI, 'home']);
  assert.equal(pilot.now.phase, 'dock');
  assert.equal(after.toast.text, `${pilot.name} joins Coast Air in C-GFLA`);
  assert.deepEqual(after.events, ['hired']);
  assert.equal(after.saved.company.pilots.length, 1, 'saved at once');
  assert.equal(hired.heading, 'Coast Air · 1 pilot · $0 earned');
  assert.equal(hired.pilots.length, 1);
  const row = hired.pilots[0];
  assert.equal(row.title, `${pilot.name} · C-GFLA`);
  assert.match(row.earned, /^\$0 · 0 runs · \$\d+ a run$/);
  assert.match(row.route, /^Fossli Landing ⇄ Home dock · 1\.\d km$/);
  assert.equal(row.status, 'Loading at Fossli Landing');
  assert.equal(row.canEdit, true, 'the route can be changed at a dock');
  assert.equal(hired.hire.title, 'Hire pilot 2 of 3');
  assert.equal(hired.hire.price, '$18,000');
  assert.equal(hired.hire.enabled, false, 'not enough money left');
  await screenshotBoth('career-company-hired');
  await game.evaluate(() => window.SeaplaneSim.ui.closeMenu());
  game.assertNoErrors();
});

test('played time: each run is paid into the money with a note when it ends', async () => {
  const before = await game.evaluate(state);
  const pilot = before.company.pilots[0];
  const runS = pilot.now.leftS;
  const ran = await game.advance(runS - 5);
  const almost = await game.evaluate(state);
  assert.equal(ran.mode, 'fly', JSON.stringify([ran, runS, before.mode]));
  assert.equal(almost.company.runs, 0);
  assert.ok(Math.abs(almost.company.clockS - (before.company.clockS + runS - 5)) < 0.05, 'the clock went on with the flight');
  // frame by frame to the payment: the money chip shows it on the next frame
  const chip = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const career = sim.service('career');
    for (let i = 0; i < 60 * 10; i++) {
      sim.debug.frame(1 / 60);
      if (career.company().runs > 0) {
        sim.debug.frame(1 / 60);
        return { text: document.querySelector('.wk-chip-v').textContent, money: career.money() };
      }
    }
    return null;
  });
  assert.ok(chip, 'paid within ten seconds');
  assert.ok(chip.text.startsWith('$' + chip.money.toLocaleString('en-US')), 'the chip shows the pay at once: ' + JSON.stringify(chip));
  await game.advance(1);
  const paid = await game.evaluate(state);
  assert.equal(paid.company.runs, 1);
  const usd = paid.company.earnedUsd;
  assert.ok(usd > 300 && usd < 700, String(usd));
  assert.equal(paid.money, before.money + usd);
  assert.equal(paid.toast.text, `Coast Air: ${pilot.name} delivered to Home dock +$${usd}`);
  assert.equal(paid.toast.kind, 'good');
  assert.deepEqual(paid.events, ['hired', 'delivered']);
  assert.equal(paid.company.pilots[0].now.from, 'home', 'turned round: the next run starts at home');
  assert.equal(paid.saved.company.earnedUsd, usd, 'saved with the journey');
  assert.equal(paid.saved.money, paid.money);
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
  assert.equal(paused.company.runs, before.company.runs);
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
  await game.evaluate(parkAt, FOSSLI);
  await game.advance(SETTLE_S);
  game.assertNoErrors();
});

test('a rewind does not take the company\'s money or time back', async () => {
  const start = await game.evaluate(state);
  await game.advance(start.company.pilots[0].now.leftS + 1);
  const paid = await game.evaluate(state);
  assert.equal(paid.company.runs, start.company.runs + 1);
  const info = await game.evaluate(() => window.SeaplaneSim.rewind(30));
  assert.ok(info, 'rewound');
  const rewound = await game.evaluate(state);
  assert.equal(rewound.mode, 'fly');
  assert.equal(rewound.company.runs, paid.company.runs);
  assert.equal(rewound.company.earnedUsd, paid.company.earnedUsd);
  assert.equal(rewound.company.clockS, paid.company.clockS, 'the played time stays');
  assert.equal(rewound.money, paid.money);
  await game.advance(2);
  assert.ok((await game.evaluate(state)).company.clockS > paid.company.clockS);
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
  await game.startTask('career', { seed: 7 });
  await game.advance(1);
  const after = await game.evaluate(state);
  assert.equal(after.company.pilots.length, 1);
  assert.equal(after.company.pilots[0].name, before.company.pilots[0].name);
  assert.equal(after.company.earnedUsd, before.company.earnedUsd);
  assert.equal(after.company.runs, before.company.runs);
  assert.ok(Math.abs(after.company.clockS - before.company.clockS - 1) < 0.1, 'the clock goes on from where it was');
  game.assertNoErrors();
});

test('with Air traffic on, the company aircraft is in the world: kept, its registration, the player\'s paint', async () => {
  const traffic = await launchGame({ size: DESKTOP, storage: { 'ff.set.traffic': '"rare"' } });
  try {
    await traffic.startTask('career', { seed: 7 });
    await traffic.advance(SETTLE_S);
    await traffic.evaluate(() => window.SeaplaneSim.service('career').earn(20000, 'test'));
    await traffic.evaluate(parkAt, FOSSLI);
    await traffic.advance(SETTLE_S);
    const hire = route => window.SeaplaneSim.service('career').hire(route);
    assert.equal(await traffic.evaluate(hire, { a: FOSSLI, b: 'nowhere' }), 'route', 'only docks found');
    assert.equal(await traffic.evaluate(hire, { a: FOSSLI, b: 'home' }), null);
    // the run's ferry is worked out in the background (the traffic's worker): the aircraft shows once it is known
    const stats = await traffic.evaluate(plansDone);
    assert.deepEqual([stats.worker, stats.pending], [true, 0], 'planned in the worker');
    await traffic.advance(3);
    const seen = await traffic.evaluate(() => {
      const sim = window.SeaplaneSim;
      const company = sim.service('career').company();
      return {
        aircraft: company.pilots[0].aircraft,
        list: sim.service('traffic').list().filter(a => a.keep).map(a => ({
          id: a.id, registration: a.registration, tag: a.tag, phase: a.phase, onWater: a.onWater, paint: a.paint, type: a.type,
        })),
      };
    });
    assert.equal(seen.list.length, 1);
    const [aircraft] = seen.list;
    assert.equal(aircraft.id, seen.aircraft);
    assert.equal(aircraft.registration, 'C-GFLA');
    assert.equal(aircraft.tag, 'company:p1');
    assert.equal(aircraft.type, 'beaver');
    assert.equal(aircraft.phase, 'moored', 'moored off the dock while loading');
    assert.deepEqual(aircraft.paint, { body: 0xdcdeda, accent: 0x9e1b1d, trim: 0xd29a32, nose: 0x1a283a }, 'the Beaver\'s factory paint the player wears');

    // a reset and a rewind clear the traffic round the player: the company aircraft is shown again where its run is
    const company = () => {
      const sim = window.SeaplaneSim;
      return sim.service('traffic').list().filter(a => a.keep).map(a => ({ tag: a.tag, phase: a.phase, onWater: a.onWater }));
    };
    await traffic.evaluate(parkAt, FOSSLI);
    await traffic.advance(2);
    assert.deepEqual(await traffic.evaluate(company), [{ tag: 'company:p1', phase: 'moored', onWater: true }], 'back after a reset');
    assert.ok(await traffic.evaluate(() => window.SeaplaneSim.rewind(1)), 'rewound');
    await traffic.advance(2);
    assert.deepEqual(await traffic.evaluate(company), [{ tag: 'company:p1', phase: 'moored', onWater: true }], 'back after a rewind');

    // the whole run in sight: it taxis out, takes off, flies to home, lands and moors there, and is paid then (the
    // player out on the bay between the docks, south of the way and clear of the lanes: a pilot waits for the player
    // to clear its lane)
    await traffic.evaluate(() => window.SeaplaneSim.debug.reset({ x: 400, z: 200, headingDeg: 90 }));
    await traffic.advance(2);
    const flown = await traffic.evaluate(() => {
      const sim = window.SeaplaneSim;
      const career = sim.service('career');
      const phases = [];
      for (let i = 0; i < 1200 && career.company().runs === 0; i++) {
        sim.debug.advance(1);
        const [a] = sim.service('traffic').list().filter(x => x.keep);
        const phase = a ? a.kind + ':' + a.phase : 'none';
        if (phase !== phases[phases.length - 1]) phases.push(phase);
      }
      const [a] = sim.service('traffic').list().filter(x => x.keep);
      const home = sim.world.home;
      return {
        runs: career.company().runs, phases,
        at: a ? { kind: a.kind, phase: a.phase, fromHomeM: Math.hypot(a.x - home.x, a.z - home.z) } : null,
      };
    });
    assert.equal(flown.runs, 1, JSON.stringify(flown));
    for (const phase of ['ferry:taxi', 'ferry:takeoff', 'ferry:climb', 'arrive:final', 'arrive:moored']) {
      assert.ok(flown.phases.includes(phase), phase + ' in ' + flown.phases.join(' '));
    }
    assert.equal(flown.phases.includes('none'), false, 'never gone');
    assert.deepEqual([flown.at.kind, flown.at.phase], ['arrive', 'moored']);
    assert.ok(flown.at.fromHomeM < 250, 'moored off home: ' + flown.at.fromHomeM);
    traffic.assertNoErrors();
  } finally {
    await traffic.close();
  }
});
