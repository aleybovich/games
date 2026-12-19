// What may happen on a work flight (ARCHITECTURE 4.18): a distress call heard in flight (a radio card; taken, a red
// second marker; voluntary: no pay, a logbook entry), survivors who step from a dock onto the float and get out at
// another dock, and a fuel leak that a mechanic mends (CALL MECHANIC on open water, REPAIR at a dock). The states
// are staged in the saved journey ('ff.career'): the rolls themselves are tests/unit/career-events.test.js.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';

const SEED = 381;
const HOME = { id: 'home', name: 'Home dock', x: -526, z: 82, headingDeg: 25, deck: { shape: 'home', x: -526, z: 82, heading: 0.4363323129985824 } };
/** A cabin dock near home, as the journey records one (the world is the same for every player). */
const DOCK = { id: '1,-1', name: 'Fossli Landing', x: 1199.862470047123, z: -744.9362224087245, headingDeg: 180.56285804286392,
  deck: { shape: 'cabin', dockX: 1199.9214114554989, dockZ: -750.9359328942711, waterAngle: 1.5806200528642034, deckY: 1.1, dockLengthM: 15.1 } };
const OPEN_WATER = { x: 47.9, z: -475.4 };
const REPAIR_LEAK_USD = 60;
const CALL_MECHANIC_USD = 140;

let game;
/** What the fuel cost when the mechanic came out, for the repair at the dock to match (dollars a kg). */
let openWater = null;
before(async () => {
  game = await launchGame({ size: 'phone', storage: { 'ff.set.fuel': '"real"' } });
});
after(async () => {
  if (game) await game.close();
});

/** Lets `change(work)` edit the saved journey, then loads the game again and goes on with the journey. */
async function restage(change) {
  const saved = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    if (sim.activeTaskId() === 'career') sim.ui.openMenu(); // pausing saves
    sim.store.lock(); // the page must not save over the staged journey as it unloads
    return localStorage.getItem('ff.career');
  });
  const career = saved ? JSON.parse(saved) : { v: 1, sites: {} };
  career.work = career.work || {};
  change(career.work);
  await game.evaluate(text => localStorage.setItem('ff.career', text), JSON.stringify(career));
  await game.reload();
  await game.evaluate(() => window.SeaplaneSim.service('career').whenLoaded());
  return game.startTask('career', { seed: SEED });
}

/** Page side: what the work game shows and holds. */
function report() {
  const sim = window.SeaplaneSim;
  const career = sim.service('career');
  const text = selector => {
    const element = document.querySelector(selector);
    return element && !element.hidden ? element.textContent : null;
  };
  return {
    money: career.money(),
    call: career.call(),
    radio: text('.wk-radio'),
    objective: text('#obj-s'),
    action: text('#b-act-l'),
    mark: sim.map.mark(),
    trouble: sim.service('aircraft').trouble(),
    fuelKg: sim.service('aircraft').fuel().kg,
    log: sim.service('flightlog').entries().map(entry => ({ type: entry.type, title: entry.title, detail: entry.detail })),
  };
}

/** Page side: the aircraft at rest on the water at a place, the engine stopped. */
function parkAt([x, z, headingDeg]) {
  const sim = window.SeaplaneSim;
  sim.debug.reset({ x, z, headingDeg });
  sim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 0, flaps: 0 });
  sim.debug.advance(0.5);
  sim.service('aircraft').stopEngine();
}

/**
 * Advances `stepS` at a time (default a second) until `done(report)` or `maxS` have passed; returns the last report.
 * waitMs: the real time given after each step to what the game asks of the world (docks, depths), which answers in
 * real time, not in simulated time.
 */
async function until(done, maxS, { stepS = 1, waitMs = 50 } = {}) {
  let seen = await game.evaluate(report);
  for (let s = 0; s < maxS && !done(seen); s += stepS) {
    await game.advance(stepS);
    await game.page.waitForTimeout(waitMs);
    seen = await game.evaluate(report);
  }
  return seen;
}

test('Events is a setting: Off, Rare and Normal, Rare by default', async () => {
  const setting = await game.evaluate(() => {
    const row = document.querySelector('#settings [data-setting="events"]');
    const buttons = [...row.querySelectorAll('.seg button')];
    return { options: buttons.map(b => b.textContent), on: buttons.filter(b => b.getAttribute('aria-pressed') === 'true' || b.classList.contains('on')).map(b => b.textContent) };
  });
  assert.deepEqual(setting.options, ['Off', 'Rare', 'Normal']);
  assert.deepEqual(setting.on, ['Rare']);
});

test('a distress call in flight: a radio card to take or pass; taken, a red second marker and no pay', async () => {
  await game.startTask('career', { seed: SEED });
  await game.advance(1);
  await game.advance(2.5);
  await game.page.waitForTimeout(500); // the dock's board is asked of the world in real time
  await game.advance(0.5);
  const job = await game.evaluate(async () => {
    const sim = window.SeaplaneSim;
    const career = sim.service('career');
    sim.ui.pressAction(); // BOARD
    const plain = (await career.board()).jobs.find(j => !j.skill);
    const taken = career.accept(plain.id);
    sim.ui.closeMenu();
    return { id: plain.id, taken };
  });
  assert.ok(job.taken !== false, 'a job from the home board is aboard');
  await game.advance(1);
  await restage(work => {
    work.where = { kind: 'air', x: OPEN_WATER.x, y: 330, z: OPEN_WATER.z, headingDeg: 40, airspeedMps: 52, throttle: 0.7 };
    work.legOpen = true;
    work.legs = 4;
    work.quietLegs = 0;
    work.event = { kind: 'call', leg: 4, atS: 0.6, flownS: 0, roll: 0.5, fired: false };
  });
  // the docks around are looked up in real time (many chunks): short steps, so that a loaded machine has the time
  const offered = await until(seen => seen.call && seen.radio, 30, { stepS: 0.25, waitMs: 250 });
  assert.equal(offered.call.state, 'offer');
  assert.match(offered.radio, /Mayday: \d people/);
  assert.match(offered.radio, /Take.*Pass/);
  assert.equal(offered.mark, null, 'no marker until the call is taken');
  const layout = await game.evaluate(() => {
    const box = selector => document.querySelector(selector).getBoundingClientRect();
    const card = box('.wk-radio');
    const clear = other => card.right <= other.left || card.left >= other.right || card.bottom <= other.top || card.top >= other.bottom;
    return { width: card.width, viewport: window.innerWidth, clearOfStick: clear(box('#stick')), clearOfThrottle: clear(box('#thr')) };
  });
  assert.ok(layout.width < layout.viewport * 0.7, `a small card: ${layout.width} of ${layout.viewport} px`);

  // a tap on the card beside its buttons hides it; the call is still offered and Y still takes it
  await game.page.click('.wk-radio-t');
  await game.advance(0.5);
  const tapped = await game.evaluate(report);
  assert.equal(tapped.radio, null, 'the card is hidden');
  assert.equal(tapped.call.state, 'offer', 'the call waits: an offer nobody answers passes after its time');
  await game.page.keyboard.press('KeyY');
  await game.advance(0.5);
  const taken = await game.evaluate(report);
  assert.equal(taken.call.state, 'taken');
  assert.ok(taken.radio, 'taken, the card shows again with the news of the survivors');
  assert.equal(taken.mark.kind, 'alert', 'the survivors are marked in red');
  assert.ok(Math.hypot(taken.mark.x - taken.call.run.at.x, taken.mark.z - taken.call.run.at.z) < 1, 'the marker is on the survivors');
  assert.equal(taken.money, offered.money, 'voluntary: nothing is paid for taking it');
  const stillJob = await game.evaluate(() => window.SeaplaneSim.service('career').job().id);
  assert.equal(stillJob, job.id, 'the job aboard goes on');
  // a button on the card works (a click on it does not hide the card): Hand on passes the call
  await game.page.click('.wk-radio-drop');
  await game.advance(0.5);
  assert.equal((await game.evaluate(report)).call, null, 'Hand on: the call is passed on');
  game.assertNoErrors();
});

test('survivors on a dock step onto the float and climb in; at the home dock they get out: unpaid, in the logbook', async () => {
  await restage(work => {
    work.where = null;
    work.event = null;
    work.legOpen = false;
    work.job = null;
    work.call = { state: 'taken', leftS: 0, text: '', run: { count: 2, aboard: false, done: false,
      at: { kind: 'deck', id: DOCK.id, name: DOCK.name, x: DOCK.x, z: DOCK.z, deck: DOCK.deck },
      drop: { id: HOME.id, name: HOME.name, x: HOME.x, z: HOME.z, deck: HOME.deck } } };
  });
  const before = await game.evaluate(report);
  const angle = DOCK.deck.waterAngle;
  await game.evaluate(parkAt, [DOCK.deck.dockX + Math.cos(angle) * 3.6, DOCK.deck.dockZ + Math.sin(angle) * 3.6, DOCK.headingDeg + 90]);
  const aboard = await until(seen => seen.call && seen.call.run.aboard, 60);
  assert.equal(aboard.call.run.aboard, true, 'they are aboard');
  const cabin = await game.evaluate(() => window.SeaplaneSim.service('aircraft').payload());
  assert.equal(cabin.label, 'Survivors');
  assert.equal(cabin.kg, 170, 'two people');
  assert.equal(aboard.mark.kind, 'alert');
  assert.ok(Math.hypot(aboard.mark.x - HOME.x, aboard.mark.z - HOME.z) < 1, 'the red marker is now where they are going');

  await game.evaluate(parkAt, [HOME.x, HOME.z, HOME.headingDeg]);
  const ashore = await until(seen => !seen.call || seen.call.run.done, 60);
  assert.ok(!ashore.call || ashore.call.run.done, `they are ashore: ${ashore.radio}`);
  assert.equal(ashore.money, before.money, 'no pay');
  const entry = ashore.log.find(e => e.title === 'Rescue · ' + HOME.name);
  assert.ok(entry, `a logbook entry: ${JSON.stringify(ashore.log)}`);
  assert.match(entry.detail, /voluntary/);
  assert.equal((await game.evaluate(() => window.SeaplaneSim.service('aircraft').payload())).kg, 0, 'the cabin is empty again');
  game.assertNoErrors();
});

test('a fuel leak on open water: CALL MECHANIC brings his launch, he mends it and the call-out is charged', async () => {
  await restage(work => {
    work.where = null;
    work.event = null;
    work.call = null;
    work.legOpen = false;
    work.money = 1000;
  });
  await game.evaluate(parkAt, [OPEN_WATER.x, OPEN_WATER.z, 40]);
  await game.evaluate(() => window.SeaplaneSim.service('aircraft').startTrouble('leak', 0.5));
  await game.advance(1);
  const leaking = await game.evaluate(report);
  assert.equal(leaking.trouble.kind, 'leak');
  assert.equal(leaking.action, 'CALL MECHANIC $' + CALL_MECHANIC_USD);
  await game.evaluate(() => window.SeaplaneSim.ui.pressAction());
  await game.advance(0.5);
  const coming = await game.evaluate(() => {
    let launch = null;
    scene.traverse(object => { /* global scene */
      if (object.name === 'mechanic-launch') launch = object;
    });
    return { launch: !!launch, mark: window.SeaplaneSim.map.mark() };
  });
  assert.equal(coming.launch, true, 'his launch is on the water');
  assert.equal(coming.mark.kind, 'help', 'and on the map, in pale blue');
  const mended = await until(seen => !seen.trouble && seen.money < 1000, 240);
  assert.equal(mended.trouble, null, `mended: ${mended.objective}`);
  const paid = 1000 - mended.money;
  assert.ok(paid >= CALL_MECHANIC_USD && paid < CALL_MECHANIC_USD + 400, `the call-out and the fuel he put in: $${paid}`);
  assert.ok(mended.fuelKg > leaking.fuelKg, 'he put fuel in');
  openWater = { usdPerKg: (paid - CALL_MECHANIC_USD) / (mended.fuelKg - leaking.fuelKg) };
  game.assertNoErrors();
});

test('a fuel leak at a dock: REPAIR, and the mechanic walks down the dock for less', async () => {
  const start = await game.evaluate(report);
  await game.evaluate(parkAt, [HOME.x, HOME.z, HOME.headingDeg]);
  await game.evaluate(() => window.SeaplaneSim.service('aircraft').startTrouble('leak', 0.5));
  await game.advance(2);
  const leaking = await game.evaluate(report);
  assert.equal(leaking.action, 'REPAIR $' + REPAIR_LEAK_USD);
  await game.evaluate(() => window.SeaplaneSim.ui.pressAction());
  const mended = await until(seen => !seen.trouble && seen.money < start.money, 120);
  assert.equal(mended.trouble, null, `mended: ${mended.objective}`);
  const paid = start.money - mended.money;
  const fuelUsd = paid - REPAIR_LEAK_USD;
  const putInKg = mended.fuelKg - leaking.fuelKg;
  assert.ok(fuelUsd >= 0 && putInKg > 0, `the repair and the fuel: ${paid} dollars for ${putInKg} kg`);
  assert.ok(Math.abs(fuelUsd / putInKg - openWater.usdPerKg) < 0.15 * openWater.usdPerKg + 0.05,
    `the fuel costs the same as on open water: ${fuelUsd / putInKg} against ${openWater.usdPerKg} dollars a kg`);
  game.assertNoErrors();
});

/** Page side: the aircraft at rest across the cabin dock's head, `offM` further out than a float against it. */
function parkOffDock([deck, offM]) {
  const r = 3.6 + offM; // 3.6 m out: a float against the deck (tests/harness/alongside.mjs)
  const x = deck.dockX + Math.cos(deck.waterAngle) * r;
  const z = deck.dockZ + Math.sin(deck.waterAngle) * r;
  const sim = window.SeaplaneSim;
  sim.debug.reset({ x, z, headingDeg: (deck.waterAngle * 180 / Math.PI + 180) % 360 });
  sim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 0, flaps: 0 });
  sim.debug.advance(0.5);
  sim.service('aircraft').stopEngine();
}

test('a fuel leak with the aircraft stopped off a dock: the mechanic draws it in with a line and mends it', async () => {
  // the owner's case: the engine will not start on the water with a leak, so the pilot cannot bring it in
  await game.evaluate(parkOffDock, [DOCK.deck, 1.2]);
  await game.evaluate(() => window.SeaplaneSim.service('aircraft').startTrouble('leak', 0.5));
  // the dock's record comes from the world in real time: until then it is open water (CALL MECHANIC)
  const leaking = await until(seen => seen.action === 'REPAIR $' + REPAIR_LEAK_USD, 30, { stepS: 0.5, waitMs: 150 });
  assert.equal(leaking.action, 'REPAIR $' + REPAIR_LEAK_USD, 'at the cabin dock');
  assert.match(leaking.objective, /Fuel leak: press REPAIR/);
  await game.evaluate(() => window.SeaplaneSim.ui.pressAction());
  const said = new Set();
  const mended = await until(seen => {
    said.add(seen.objective);
    return !seen.trouble && seen.money < leaking.money;
  }, 150, { stepS: 0.5 });
  const words = [...said].join(' | ');
  assert.equal(mended.trouble, null, `mended: ${words}`);
  assert.ok(words.includes('The mechanic is pulling you in with a line'), words);
  assert.ok(!/m to go/.test(words), 'never how far to go while the pilot can do nothing: ' + words);
  game.assertNoErrors();
});

test('survivors adrift in a skiff row over to the stopped aircraft and climb in', async () => {
  const adrift = { x: OPEN_WATER.x + 300, z: OPEN_WATER.z - 200 };
  await restage(work => {
    work.where = null;
    work.event = null;
    work.legOpen = false;
    work.job = null;
    work.call = { state: 'taken', leftS: 0, text: '', run: { count: 2, aboard: false, done: false,
      at: { kind: 'boat', name: 'a skiff', x: adrift.x, z: adrift.z },
      drop: { id: HOME.id, name: HOME.name, x: HOME.x, z: HOME.z, deck: HOME.deck } } };
  });
  await game.evaluate(parkAt, [adrift.x + 14, adrift.z + 6, 40]);
  const aboard = await until(seen => seen.call && seen.call.run.aboard, 180);
  assert.equal(aboard.call.run.aboard, true, `they are aboard: ${aboard.radio}`);
  assert.equal((await game.evaluate(() => window.SeaplaneSim.service('aircraft').payload())).label, 'Survivors');
  game.assertNoErrors();
});
