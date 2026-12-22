// Work mode, a Coast Air captain's aircraft wrecked in the world (PLAN row 66, ARCHITECTURE 4.18.4, *A wreck is a
// loss*), in the running game with Air traffic on: the aircraft leaves the fleet, the captain goes and its place is
// free, the job under way is not paid and its card stays off the board, the player gets a card in the HUD that waits
// behind a menu and through a reload until it is tapped, the wreck stays in the world as any traffic wreck does, a
// rewind to a moment after the wreck keeps the loss (one to before it brings the aircraft back: PLAN row 69, also
// tests/e2e/career-rewind-world.test.js), the Company view keeps a line until it is dismissed, and a collision with the
// player's own aircraft loses the aircraft too.
//
// How a wreck is forced: a real wreck by the game's own rules. The first: a solid put on the water ahead of the
// captain's aircraft in its take-off run (sim.world.addSolid, as a feature's boat is), so it strikes it at speed. The
// second: the player's aircraft is put where the captain's is in the air, so the traffic's own collision test finds
// the two touching.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from '../harness/game.mjs';

const ARTIFACTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'artifacts');
const DESKTOP = { width: 1280, height: 720 };
const PHONE = { width: 390, height: 844 };
/** Longer than the time the aircraft has to sit at a berth (BERTH_DWELL_S). */
const SETTLE_S = 2.5;
const FOSSLI = '1,-1'; // Fossli Landing, 1.9 km north-east of home across the bay
/** A traffic wreck near the player stays this long (traffic/config.js WRECK.NEAR_S). */
const WRECK_STAYS_S = 90;

/** The career's save with these cabins found (sites-model.js). */
function sitesSave(ids) {
  const sites = {};
  ids.forEach((id, i) => {
    sites[id] = { discovered: true, discoveredAt: 1000 + i };
  });
  return JSON.stringify({ v: 1, sites });
}

// only Fossli found: a captain waits at home, then flies a job or a ferry to Fossli in sight of the player, whose
// engine is off, as the game has it at a berth
const STORAGE = { 'ff.set.traffic': '"rare"', 'ff.set.engineStart': '"off"', 'ff.career': sitesSave([FOSSLI]) };

let game;
before(async () => {
  game = await launchGame({ size: DESKTOP, storage: STORAGE });
  await begin();
});
after(() => game && game.close());

/** The work game flying at the home dock, the boards known, the company's events kept (again after a reload). */
async function begin() {
  await game.evaluate(() => {
    window.lost = [];
    window.SeaplaneSim.on('company:lost', event => window.lost.push(event));
  });
  await game.startTask('career', { seed: 7 });
  await game.advance(SETTLE_S);
  await game.evaluate(async () => {
    const career = window.SeaplaneSim.service('career');
    await career.whenLoaded();
    for (const dock of career.companyDocks()) await career.board(dock.id);
  });
}

/* ---------- page-side helpers ---------- */

/** What the game holds and shows of the company, the fleet, the money and the losses. */
function state() {
  const sim = window.SeaplaneSim;
  const career = sim.service('career');
  const card = document.querySelector('.wk-loss');
  const saved = (JSON.parse(localStorage.getItem('ff.career') || 'null') || {}).work;
  return {
    mode: sim.mode(),
    crashed: sim.plane.crashed,
    money: career.money(),
    fleet: career.hangar().fleet.map(a => a.type + ' ' + a.registration),
    flown: career.hangar().flown,
    free: career.freeAircraft().length,
    company: career.company(),
    card: card ? { title: card.querySelector('.wk-loss-k').textContent, text: card.querySelector('.wk-loss-t').textContent } : null,
    kept: sim.service('traffic').list().filter(a => a.keep).map(a => ({ tag: a.tag, crashed: a.crashed, registration: a.registration })),
    events: window.lost,
    saved: { fleet: saved.hangar.fleet.length, captains: saved.company.captains.length, losses: saved.company.losses },
  };
}

/**
 * Played time, a second at a time, until the captain's aircraft in the world is `wanted` ('takeoff': fast in its
 * take-off run; 'air': climbing or cruising well off the water), at most 1,500 s: what it is then, or null. The
 * flights are worked out in the traffic's worker while the game goes on: it gets a few real moments each second.
 */
async function playUntil(wanted) {
  const sim = window.SeaplaneSim;
  const service = sim.service('traffic');
  const career = sim.service('career');
  const ready = {
    takeoff: a => a.kind === 'ferry' && a.phase === 'takeoff' && a.speedKt > 25,
    air: a => a.kind === 'ferry' && ['climb', 'cruise'].includes(a.phase) && !a.onWater && a.heightM > 40,
  }[wanted];
  for (let i = 0; i < 1500; i++) {
    sim.debug.advance(1);
    await new Promise(resolve => setTimeout(resolve, 10));
    for (let j = 0; j < 200 && service.ferryStats().pending > 0; j++) await new Promise(resolve => setTimeout(resolve, 30));
    const [a] = service.list().filter(x => x.keep && !x.crashed);
    if (!a || !ready(a)) continue;
    const [captain] = career.company().captains;
    return { id: a.id, x: a.x, y: a.y, z: a.z, headingDeg: a.headingDeg, leg: captain.leg, name: captain.name, money: career.money() };
  }
  return null;
}

/** A solid on the water 45 m ahead of the aircraft at { x, z, headingDeg }; played time until something is lost. */
function wreckOnTheWater(at) {
  const sim = window.SeaplaneSim;
  const heading = at.headingDeg * Math.PI / 180;
  const group = new window.THREE.Group();
  group.position.set(at.x + Math.sin(heading) * 45, 0, at.z - Math.cos(heading) * 45);
  sim.world.add(group);
  const wall = sim.world.addSolid(group, [{ x0: -15, x1: 15, y0: -2, y1: 8, z0: -15, z1: 15 }], { what: 'a test wall' });
  let reason = null;
  const stop = sim.on('traffic:crash', event => { reason = event.reason; });
  for (let i = 0; i < 80 && !window.lost.length; i++) sim.debug.advance(0.25);
  stop();
  wall.remove();
  group.parent.remove(group);
  return reason;
}

/** The player's aircraft put where the traffic's aircraft `id` is, a frame at a time, until the two have touched. */
function collideWith(id) {
  const sim = window.SeaplaneSim;
  const service = sim.service('traffic');
  let reason = null;
  const stop = sim.on('crash', event => { reason = event.reason; });
  for (let i = 0; i < 30 && !reason; i++) {
    const a = service.list().find(x => x.id === id);
    sim.plane.pos.set(a.x, a.y, a.z);
    sim.debug.advance(1 / 60);
  }
  stop();
  return reason;
}

/** The Work tab's Company view: its heading, the lines of the aircraft lost, the captains, the assign card. */
function openCompany() {
  const sim = window.SeaplaneSim;
  if (sim.mode() === 'fly') sim.ui.openMenu('career');
  else sim.ui.selectMenuTab('career');
  document.querySelector('.wk-switch [data-view="company"]').click();
  const card = document.querySelector('.co-assign-card');
  const note = card.querySelector('.co-assign-note');
  return {
    heading: document.querySelector('.co-heading').textContent,
    intro: document.querySelector('.co-intro') ? document.querySelector('.co-intro').textContent : null,
    lost: [...document.querySelectorAll('.co-lost')].map(row => ({
      text: row.querySelector('.co-lost-t').textContent, button: row.querySelector('.co-lost-ok').textContent,
    })),
    captains: document.querySelectorAll('.co-captain').length,
    assign: card.querySelector('b').textContent,
    note: note ? note.textContent : null,
    width: document.documentElement.scrollWidth,
  };
}

/** The Work tab's Hangar view: the rows of the aircraft owned. */
function openHangar() {
  const sim = window.SeaplaneSim;
  if (sim.mode() === 'fly') sim.ui.openMenu('career');
  else sim.ui.selectMenuTab('career');
  document.querySelector('.wk-switch [data-view="hangar"]').click();
  return {
    rows: [...document.querySelectorAll('.wk-fleet')].map(row => row.querySelector('.wk-l1').textContent),
    text: document.querySelector('.wk-hangar-list').parentNode.textContent,
    width: document.documentElement.scrollWidth,
  };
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

test('a captain\'s aircraft wrecked in its take-off run is lost: out of the fleet, the captain gone, the job not paid, a card in the HUD', async () => {
  // the Sea Eagle bought is the one flown: the player takes the Beaver again and gives the Sea Eagle away
  const given = await game.evaluate(() => {
    const career = window.SeaplaneSim.service('career');
    career.earn(30000, 'test');
    return [career.buy('seaeagle'), career.fly('a1'), career.assign('a2')];
  });
  assert.deepEqual(given, [null, null, null]);
  const start = await game.evaluate(state);
  assert.deepEqual(start.fleet, ['beaver C-GFLT', 'seaeagle C-GFLA']);

  // a wreck that is no captain's aircraft costs nothing: only an aircraft in the world can be lost
  await game.evaluate(() => window.SeaplaneSim.emit('traffic:crash', { id: 'traffic-999', tag: 'company:c1', keep: true, kind: 'ferry', phase: 'takeoff' }));
  assert.deepEqual([(await game.evaluate(state)).fleet.length, start.company.captains.length], [2, 1]);

  const rolling = await game.evaluate(playUntil, 'takeoff');
  assert.ok(rolling, 'the captain\'s Sea Eagle in its take-off run, in sight');
  assert.equal(rolling.leg.kind, 'job', 'with a job aboard');
  const reason = await game.evaluate(wreckOnTheWater, rolling);
  assert.equal(reason, 'Struck a test wall', 'a real wreck, by the game\'s own rules');

  const after = await game.evaluate(state);
  assert.deepEqual(after.fleet, ['beaver C-GFLT'], 'the Sea Eagle is out of the fleet; the Beaver as it was');
  assert.deepEqual([after.flown, after.free], ['a1', 0]);
  assert.deepEqual(after.company.captains, [], 'the captain is gone');
  assert.equal(after.money, rolling.money, 'no pay for the leg, not even for the part flown');
  assert.deepEqual([after.company.earnedUsd, after.company.jobs], [0, 0]);
  assert.ok(after.company.claims.ids.includes(rolling.leg.job.id), 'its card stays taken');
  const board = await game.evaluate(() => window.SeaplaneSim.service('career').board('home').then(b => b.jobs.map(job => job.id)));
  assert.equal(board.includes(rolling.leg.job.id), false, 'and is not back on the board');
  const [loss] = after.company.losses;
  assert.deepEqual([loss.type, loss.registration, loss.captain, loss.cause, loss.doing, loss.place, loss.unpaid, loss.told],
    ['seaeagle', 'C-GFLA', rolling.name, 'wreck', 'takeoff', 'Home dock', true, false]);
  const text = `${rolling.name} wrecked Sea Eagle C-GFLA taking off from Home dock. The aircraft is lost and its job is not paid.`;
  assert.equal(loss.text, text);
  assert.equal(after.events.length, 1);
  assert.deepEqual([after.events[0].aircraft.id, after.events[0].job.id, after.events[0].text], ['a2', rolling.leg.job.id, text]);
  assert.deepEqual(after.card, { title: 'Coast Air · aircraft lost', text }, 'told at once, in the HUD');
  assert.deepEqual([after.saved.fleet, after.saved.captains, after.saved.losses.map(item => item.registration)], [1, 0, ['C-GFLA']],
    'saved at once');
  // nothing of it is left to take back, fly or give again
  const gone = await game.evaluate(() => {
    const career = window.SeaplaneSim.service('career');
    return [career.takeBack('c1'), career.fly('a2'), career.assign('a2')];
  });
  assert.deepEqual(gone, ['unknown', 'unknown', 'unknown']);
  // the wreck does not vanish: it lies there as any traffic wreck does
  assert.deepEqual(after.kept, [{ tag: 'company:c1', crashed: true, registration: 'C-GFLA' }]);
  assert.equal(await screenshotBoth('career-wreck-card'), PHONE.width, 'no sideways scrolling on a phone');
  game.assertNoErrors();
});

test('the wreck lies there its time and then goes; the card waits behind a menu; a rewind to after the wreck keeps the loss', async () => {
  // the wreck stays as any traffic wreck does, then it is gone, and nothing of the company comes in its place: the
  // mooring is free
  await game.advance(10);
  assert.deepEqual((await game.evaluate(state)).kept, [{ tag: 'company:c1', crashed: true, registration: 'C-GFLA' }], 'still there');
  await game.advance(WRECK_STAYS_S);
  const later = await game.evaluate(state);
  assert.deepEqual(later.kept, [], 'the wreck is gone and no aircraft came in its place');
  assert.ok(later.card, 'the card stays until it is tapped');

  await game.evaluate(() => {
    window.SeaplaneSim.ui.openMenu();
    window.SeaplaneSim.debug.frame();
  });
  assert.equal((await game.evaluate(state)).card, null, 'not over a menu');
  await game.evaluate(() => window.SeaplaneSim.ui.closeMenu());
  await game.advance(1);
  assert.ok((await game.evaluate(state)).card, 'there again when play goes on');

  assert.ok(await game.evaluate(() => window.SeaplaneSim.rewind(5)), 'rewound');
  await game.advance(1);
  const rewound = await game.evaluate(state);
  assert.deepEqual([rewound.fleet, rewound.company.captains.length, rewound.company.losses.length], [['beaver C-GFLT'], 0, 1],
    'the aircraft was lost before the moment gone back to: it stays lost');
  assert.ok(rewound.card, 'and the card stays');
  assert.deepEqual(rewound.kept, []);
  game.assertNoErrors();
});

test('after a reload the fleet is still without the aircraft and the card comes again; a tap closes it for good', async () => {
  await game.reload();
  await begin();
  const loaded = await game.evaluate(state);
  assert.deepEqual(loaded.fleet, ['beaver C-GFLT']);
  assert.deepEqual([loaded.company.captains.length, loaded.company.losses.length, loaded.company.losses[0].told], [0, 1, false]);
  assert.match(loaded.card.text, /wrecked Sea Eagle C-GFLA taking off from Home dock/);
  await game.evaluate(() => document.querySelector('.wk-loss').click());
  await game.advance(1);
  const tapped = await game.evaluate(state);
  assert.equal(tapped.card, null);
  assert.deepEqual(tapped.saved.losses.map(loss => loss.told), [true], 'saved as told');
  game.assertNoErrors();
});

test('the Hangar no longer lists the aircraft; the Company view is empty again with a line for the loss', async () => {
  const hangar = await game.evaluate(openHangar);
  assert.equal(hangar.rows.length, 1);
  assert.match(hangar.rows[0], /Beaver/);
  assert.match(hangar.text, /Your aircraft · 1 of 5/);
  assert.doesNotMatch(hangar.text, /C-GFLA/);
  await screenshotBoth('career-wreck-hangar');
  const view = await game.evaluate(openCompany);
  assert.equal(view.heading, 'Coast Air');
  assert.match(view.intro, /a captain wrecks an aircraft near you: that aircraft is lost\. A rewind to before the wreck brings it back\./);
  assert.deepEqual(view.lost, [{ text: 'Lost: Sea Eagle C-GFLA, wrecked taking off from Home dock', button: 'Dismiss' }]);
  assert.equal(view.captains, 0);
  assert.deepEqual([view.assign, view.note], ['Assign a captain · 0 of 3', 'No free aircraft. Buy one in the Hangar.']);
  assert.equal(await screenshotBoth('career-wreck-company'), PHONE.width, 'no sideways scrolling on a phone');
  await game.evaluate(() => window.SeaplaneSim.ui.closeMenu());
  game.assertNoErrors();
});

test('a collision with the player\'s aircraft loses the captain\'s aircraft too; Rewind brings both back; given up, the card comes when play goes on', async () => {
  // one more Beaver: not C-GFLA, the letters of the aircraft lost and still listed
  const given = await game.evaluate(() => {
    const career = window.SeaplaneSim.service('career');
    return [career.buy('beaver'), career.fly('a1'), career.assign('a2'), career.hangar().fleet.map(a => a.type + ' ' + a.registration)];
  });
  assert.deepEqual(given, [null, null, null, ['beaver C-GFLT', 'beaver C-GFLB']]);
  const flying = await game.evaluate(playUntil, 'air');
  assert.ok(flying, 'the captain\'s Beaver in the air, in sight');
  assert.equal(await game.evaluate(collideWith, flying.id), 'Collided with another aircraft');
  const hit = await game.evaluate(state);
  assert.equal(hit.crashed, true, 'the player is a wreck too');
  assert.deepEqual(hit.fleet, ['beaver C-GFLT'], 'lost at once');
  assert.deepEqual(hit.company.captains, []);
  assert.equal(hit.money, flying.money);
  const loss = hit.company.losses[1];
  assert.deepEqual([loss.registration, loss.cause, loss.told], ['C-GFLB', 'collision', false]);
  assert.match(loss.text, new RegExp(`^${flying.name}'s Beaver C-GFLB was wrecked in a collision with your aircraft near (Home dock|Fossli Landing)\\. The aircraft is lost`));
  assert.equal(hit.card, null, 'not on the crash screen');

  // the rewind takes the whole world back: the player's own aircraft and the captain's fly again, nothing is lost
  assert.ok(await game.evaluate(() => window.SeaplaneSim.rewind(10)), 'rewound');
  await game.advance(1);
  const rewound = await game.evaluate(state);
  assert.equal(rewound.crashed, false);
  assert.deepEqual([rewound.fleet, rewound.company.captains.length], [['beaver C-GFLT', 'beaver C-GFLB'], 1], 'the captain\'s aircraft is back');
  assert.deepEqual(rewound.company.losses.map(item => item.registration), ['C-GFLA'], 'only the loss of before that moment');
  assert.deepEqual(rewound.kept, [{ tag: 'company:c1', crashed: false, registration: 'C-GFLB' }], 'and it flies in the world again');
  assert.equal(rewound.card, null, 'no card for a loss that did not happen');
  assert.equal(rewound.saved.fleet, 2, 'saved so');

  // the same collision again, and this time the pilot gives up: the loss stands, told when play goes on. The Work
  // tab is put back on its Board first: the menu a pilot gives up to shows that tab, and the Company view (left open
  // by the test before) would tell the loss with its line, which counts as told
  await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    sim.ui.openMenu('career');
    document.querySelector('.wk-switch [data-view="board"]').click();
    sim.ui.closeMenu();
  });
  const flyingAgain = await game.evaluate(playUntil, 'air');
  assert.ok(flyingAgain, 'in the air again');
  assert.equal(await game.evaluate(collideWith, flyingAgain.id), 'Collided with another aircraft');
  const stands = (await game.evaluate(state)).company.losses[1];
  assert.match(stands.text, /'s Beaver C-GFLB was wrecked in a collision with your aircraft near (Home dock|Fossli Landing)\. The aircraft is lost/);
  await game.evaluate(() => document.getElementById('r-menu').click()); // give up: out to the menu
  await game.evaluate(() => window.SeaplaneSim.startTask('career'));
  await game.advance(SETTLE_S);
  const towed = await game.evaluate(state);
  assert.equal(towed.crashed, false);
  assert.deepEqual([towed.fleet, towed.company.captains.length], [['beaver C-GFLT'], 0], 'lost for good');
  assert.equal(towed.card.text, stands.text, 'told when play goes on');

  // the Company view lists both, and seeing it there counts as told; each line is dismissed on its own
  const view = await game.evaluate(openCompany);
  assert.deepEqual(view.lost.map(row => row.text), [
    'Lost: Sea Eagle C-GFLA, wrecked taking off from Home dock',
    stands.line,
  ]);
  assert.match(stands.line, /^Lost: Beaver C-GFLB, wrecked in a collision with your aircraft near /);
  const dismissed = await game.evaluate(() => {
    document.querySelector('.co-lost-ok').click();
    return [...document.querySelectorAll('.co-lost-t')].map(node => node.textContent);
  });
  assert.deepEqual(dismissed, [stands.line]);
  await game.evaluate(() => window.SeaplaneSim.ui.closeMenu());
  await game.advance(1);
  const told = await game.evaluate(state);
  assert.equal(told.card, null, 'seen in the Company view: no card');
  assert.deepEqual(told.saved.losses.map(item => [item.registration, item.told]), [['C-GFLB', true]]);
  game.assertNoErrors();
});
