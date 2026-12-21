// The Complete note of the work game (ARCHITECTURE 4.18, "Complete"): while freight is loaded or unloaded and while
// passengers board or get out, a small note at the bottom of the screen says how far it is and its button (X on a
// keyboard) finishes the rest at once. Two games play the same journey side by side: one waits every animation out,
// the other presses Complete part of the way through; after each step the two must stand the same (the job, the load,
// the money, the pay slip, the toast, the engine, the line, what stands on the dock). The last step is back to back:
// passengers get out while the next job is already taken, and its note follows the first.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { layAlongside } from '../harness/alongside.mjs';
import { launchGame } from '../harness/game.mjs';

const SEED = 381;
/** A cabin dock near home, as the journey records one (as tests/e2e/career-events.test.js has it). */
const DOCK = { id: '1,-1', name: 'Fossli Landing', x: 1199.862470047123, z: -744.9362224087245 };
const UPRIGHT = { width: 390, height: 844 };
const MODES = ['wait', 'complete'];

const games = {};
before(async () => {
  for (const mode of MODES) games[mode] = await launchGame({ size: UPRIGHT, touch: true });
});
after(() => Promise.all(MODES.map(mode => games[mode] && games[mode].close())));

/* ---------- page side ---------- */

function report() {
  const sim = window.SeaplaneSim;
  const career = sim.service('career');
  const text = id => (document.getElementById(id).hidden ? null : document.getElementById(id).textContent);
  const part = name => {
    const node = document.querySelector('#slot-bottom .wk-xfer-' + name);
    return node && !node.hidden ? node.textContent : '';
  };
  /** The slip without the wall clock's time it was written at. */
  const slipOf = slip => slip && { jobId: slip.jobId, title: slip.title, lines: slip.lines, totalUsd: slip.totalUsd };
  let pieces = 0;
  let pallets = 0;
  let people = 0;
  scene.traverse(object => { /* global scene */
    const shown = object.visible && object.parent && object.parent.visible;
    if (object.parent && object.parent.name === 'cargo' && shown) {
      if (object.name === 'cargo-pallet') pallets++;
      else pieces++;
    }
    if (object.name === 'rescue-person' && shown) people++;
  });
  const job = career.job();
  return {
    note: part('w') ? [part('w'), part('n')].filter(Boolean).join(' · ') : null,
    job: job && { id: job.id, aboard: job.aboard !== false, dest: job.dest.name },
    money: career.money(),
    slip: slipOf(career.lastSlip()),
    jobsDone: career.jobsDone(),
    payloadKg: Math.round(sim.aircraft.payloadKg),
    action: document.getElementById('b-act').hidden ? null : text('b-act-l'),
    objective: document.getElementById('obj').hidden ? null : text('obj-s'),
    toast: document.getElementById('toast').textContent,
    target: sim.map.target() && sim.map.target().label,
    hold: sim.aircraft.engine.idleHold || null,
    moored: Boolean(sim.aircraft.moor),
    pallets,
    pieces,
    people,
  };
}

async function take(kind) {
  const career = window.SeaplaneSim.service('career');
  const board = await career.board();
  const cards = board ? board.jobs.filter(job => job.kind === kind && !job.skill && (kind === 'supply' ? job.kg > 0 : job.seats > 1)) : [];
  cards.sort((a, b) => (b.kg - a.kg) || (b.seats - a.seats));
  return cards.length ? career.accept(cards[0].id) : null;
}

/** The note's box and everything it must stay clear of. */
function measure() {
  const rect = el => {
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  };
  const shown = el => el && !el.hidden && el.getClientRects().length > 0;
  const boxes = {};
  const selectors = {
    throttle: '#thr', power: '.thr .rd', engine: '#b-eng', flaps: '#b-flaps', action: '#b-act', chip: '#slot-bottom-left', objective: '#obj',
    navMap: '#nav', buttons: '.tr', instruments: '.tl-row', leftSlot: '#slot-left', slip: '#slot-card',
  };
  for (const [name, selector] of Object.entries(selectors)) {
    const el = document.querySelector(selector);
    if (shown(el)) boxes[name] = rect(el);
  }
  const note = document.querySelector('#slot-bottom .wk-xfer');
  const button = document.querySelector('#slot-bottom .wk-xfer-b');
  return { note: shown(note) ? rect(note) : null, button: shown(button) ? rect(button) : null, boxes, view: { width: innerWidth, height: innerHeight } };
}

/* ---------- node side ---------- */

const see = game => game.evaluate(report);

/** Advances until `wanted(report)` (real time too: a dock's record comes from the world), at most maxS. */
async function until(game, wanted, maxS = 200, stepS = 0.5) {
  let seen = await see(game);
  for (let s = 0; s < maxS && !wanted(seen); s += stepS) {
    await game.advance(stepS);
    await game.page.waitForTimeout(40);
    seen = await see(game);
  }
  return seen;
}

/** Each game in turn (the same steps in the same order, so both journeys draw the same cards). */
async function both(fn) {
  const out = {};
  for (const mode of MODES) out[mode] = await fn(games[mode], mode);
  return out;
}

async function restage(game, change) {
  const saved = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    if (sim.activeTaskId() === 'career') sim.ui.openMenu();
    sim.store.lock();
    return localStorage.getItem('ff.career');
  });
  const career = JSON.parse(saved);
  change(career.work);
  await game.evaluate(text => localStorage.setItem('ff.career', text), JSON.stringify(career));
  await game.reload();
  await game.evaluate(() => window.SeaplaneSim.service('career').whenLoaded());
  await game.startTask('career', { seed: SEED });
}

const toDock = extra => work => {
  work.job = Object.assign(work.job, { dest: { id: DOCK.id, name: DOCK.name, x: DOCK.x, z: DOCK.z }, aboard: true }, extra);
  work.where = null;
};

const settled = seen => !seen.note && !seen.hold && !seen.moored;

/** Presses the note's own button, as a finger or the mouse would. */
function pressButton(game) {
  return game.evaluate(() => document.querySelector('#slot-bottom .wk-xfer-b').click());
}

/**
 * The step's end. Waiting: until nothing is under way any more. Completing: until the note reads `at`, then Complete
 * (press(game)), and one tenth of a second later it must all be over.
 */
async function finish(game, mode, words, at, press = pressButton) {
  const up = await until(game, seen => Boolean(seen.note) && seen.note.startsWith(words));
  assert.ok(up.note && up.note.startsWith(words), `${mode}: the note "${words}" is up (${up.note}; ${up.objective})`);
  if (mode === 'wait') return until(game, settled);
  const part = await until(game, seen => !seen.note || seen.note === words + ' · ' + at, 200, 0.25);
  assert.equal(part.note, words + ' · ' + at, 'part of the way through');
  await press(game);
  await game.advance(0.1);
  const done = await see(game);
  assert.equal(done.note === null || !done.note.startsWith(words), true, 'the note is gone at once: ' + done.note);
  return until(game, settled, 3, 0.1);
}

/** What must be the same however the step ended. */
function same(ends, label) {
  assert.deepEqual(ends.complete, ends.wait, label + ': Complete ends where the animation ends');
}

function overlaps(a, b) {
  return a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
}

function assertNoteClear(layout, label) {
  assert.ok(layout.note, label + ': the note is on the screen');
  const { note, button, view } = layout;
  assert.ok(note.left >= 0 && note.top >= 0 && note.right <= view.width && note.bottom <= view.height, label + ': inside the screen');
  assert.ok(note.top > view.height * 0.6, `${label}: at the bottom (top ${note.top} of ${view.height})`);
  assert.ok(note.bottom - note.top <= 48, `${label}: small (${note.bottom - note.top} px high)`);
  assert.ok(button.bottom - button.top >= 32 && button.right - button.left >= 60, label + ': a button a finger can press');
  for (const [name, box] of Object.entries(layout.boxes)) assert.ok(!overlaps(note, box), `${label}: the note overlaps ${name}`);
}

/* ---------- the journey ---------- */

test('freight loading: a note with Complete, clear of every control; pressed, the load is aboard as if carried', async () => {
  const ends = await both(async (game, mode) => {
    await game.startTask('career', { seed: SEED });
    await game.advance(3);
    await game.page.waitForTimeout(500); // the dock's board is asked of the world in real time
    assert.equal((await see(game)).note, null, mode + ': no note with nothing under way');
    const job = await game.evaluate(take, 'supply');
    assert.ok(job, 'a freight job on the home board');
    if (mode === 'complete') {
      const up = await until(game, seen => Boolean(seen.note));
      assert.match(up.note, /^Loading freight · \d of \d+$/);
      assert.ok(up.hold && up.moored, 'the engine held and the aircraft moored while they load');
      for (const [label, size, textSize] of [['upright', UPRIGHT, 'small'], ['upright, Medium text', UPRIGHT, 'medium'],
        ['sideways', { width: 844, height: 390 }, 'small'], ['sideways, Medium text', { width: 844, height: 390 }, 'medium'],
        ['desktop', { width: 1280, height: 720 }, 'small']]) {
        await game.setSize(size);
        await game.evaluate(value => window.SeaplaneSim.ui.setTextSize(value), textSize);
        await game.page.waitForTimeout(50);
        assertNoteClear(await game.evaluate(measure), label);
      }
      await game.evaluate(() => window.SeaplaneSim.ui.setTextSize('small'));
      await game.setSize(UPRIGHT);
    }
    const end = await finish(game, mode, 'Loading freight', '1 of 3');
    game.assertNoErrors();
    return end;
  });
  same(ends, 'loading');
  assert.equal(ends.complete.pieces, 0, 'nothing left on the pallet');
  assert.equal(ends.complete.target, ends.complete.job.dest, 'on to the destination');
  assert.doesNotMatch(ends.complete.objective, /loading/);
});

test('freight unloading: Complete stacks the rest on the dock and the job is paid, the same slip to the dollar', async () => {
  const ends = await both(async (game, mode) => {
    const before = await see(game);
    await restage(game, toDock({ kg: 320, goods: 'Groceries' }));
    await game.evaluate(layAlongside, [DOCK.id]);
    assert.equal((await until(game, seen => seen.action === 'UNLOAD', 30)).action, 'UNLOAD');
    await game.advance(1);
    assert.equal((await see(game)).note, null, mode + ': no note before UNLOAD is pressed');
    await game.evaluate(() => window.SeaplaneSim.ui.pressAction());
    const end = await finish(game, mode, 'Unloading freight', '2 of 6');
    assert.equal(end.job, null, mode + ': delivered');
    assert.equal(end.money, before.money + end.slip.totalUsd, mode + ': paid');
    game.assertNoErrors();
    return end;
  });
  same(ends, 'unloading');
  assert.equal(ends.complete.pieces, 6, 'the whole load stands on the dock');
  assert.equal(ends.complete.jobsDone, 1);
  assert.equal(ends.complete.action, 'BOARD');
});

test('passengers boarding: Complete on the X key, and they are all in: the load, the toast, the engine back', async () => {
  const ends = await both(async (game, mode) => {
    assert.equal((await until(game, seen => seen.action === 'BOARD', 20)).action, 'BOARD');
    const job = await game.evaluate(take, 'passengers');
    assert.ok(job, 'a passenger job on the board of ' + DOCK.name);
    const up = await until(game, seen => Boolean(seen.note));
    assert.equal(up.note, 'Passengers boarding · 0 of ' + job.seats);
    assert.equal(up.job.aboard, false, 'not aboard yet');
    const end = await finish(game, mode, 'Passengers boarding', '1 of ' + job.seats, g => g.page.keyboard.press('KeyX'));
    assert.equal(end.job.aboard, true, mode + ': aboard');
    assert.match(end.toast, /^Your .* are aboard\. Now to /);
    game.assertNoErrors();
    return end;
  });
  same(ends, 'boarding');
  assert.ok(ends.complete.payloadKg > 300, 'their weight is aboard: ' + ends.complete.payloadKg);
});

test('back to back: passengers get out with the next job taken; Complete, then the next note with its own button', async () => {
  const ends = await both(async (game, mode) => {
    await restage(game, toDock({}));
    await game.evaluate(layAlongside, [DOCK.id]);
    assert.equal((await until(game, seen => seen.action === 'UNLOAD', 30)).action, 'UNLOAD');
    await game.evaluate(() => window.SeaplaneSim.ui.pressAction());
    const out = await until(game, seen => Boolean(seen.note), 30, 0.25);
    assert.match(out.note, /^Passengers getting out · 0 of \d$/);
    assert.equal(out.job, null, 'paid at once, as ever');
    const next = (await game.evaluate(take, 'passengers')) || (await game.evaluate(take, 'supply'));
    assert.ok(next, 'the next job, taken while they get out');
    const first = await until(game, seen => Boolean(seen.note) && / 1 of /.test(seen.note), 60, 0.25);
    assert.match(first.note, /^Passengers getting out · 1 of/, mode + ': still the first note, though the next job is taken');
    if (mode === 'complete') {
      await pressButton(game);
      await game.advance(0.1);
      const gone = await see(game);
      assert.ok(!gone.note || !gone.note.startsWith('Passengers getting out'), 'their note is over at once: ' + gone.note);
      // they have walked off and are gone; who stands there now is of the next job, whose scene begins at once: its
      // passengers, or the four dock hands with its freight (which it is depends on the card posted at that time)
      const theirs = next.kind === 'passengers' ? next.seats : 4;
      assert.ok(gone.people === 0 || gone.people === theirs, `gone: ${gone.people} shown, ${theirs} of the next job`);
    }
    const words = next.kind === 'passengers' ? 'Passengers boarding' : 'Loading freight';
    const second = await until(game, seen => Boolean(seen.note) && seen.note.startsWith(words), 120, 0.25);
    assert.match(second.note, new RegExp('^' + words + ' · 0 of \\d+$'), mode + ': the next note follows the first');
    const end = await finish(game, mode, words, '1 of ' + (next.kind === 'passengers' ? next.seats : second.note.split(' of ')[1]));
    assert.equal(end.job.id, next.id);
    game.assertNoErrors();
    return end;
  });
  same(ends, 'back to back');
  assert.equal(ends.complete.job.aboard, true);
});
