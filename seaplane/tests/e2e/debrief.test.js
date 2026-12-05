// Crash debrief (js/features/debrief, PLAN 1.6): scripted crashes, and the crash screen says why next to
// Rewind 30 s: the figures at impact against their targets, what happened in the last seconds and how to do it
// next time. It follows a rewind and a second crash, leaves other result screens alone, and keeps the buttons in
// view on a phone while the debrief scrolls.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from '../harness/game.mjs';
import { restoreDefaults } from '../harness/flights.mjs';

const ARTIFACTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'artifacts');
/** Tap targets on the crash screen are at least this tall and wide (px). */
const MIN_TAP_PX = 32;

let game;
before(async () => {
  game = await launchGame();
  await game.evaluate(installPageHelpers);
});
after(async () => {
  if (!game) return;
  await game.evaluate(restoreDefaults);
  await game.close();
});

/**
 * Page-side: scripted crashes over the water at home (and toward the nearest hill), each a reset and a stateless
 * pilot, and a reading of the crash screen.
 */
function installPageHelpers() {
  const sim = window.SeaplaneSim;
  const D2R = Math.PI / 180;
  const FLOAT_OFFSET_M = 2.2;
  const clamp = (value, limit) => Math.max(-limit, Math.min(limit, value));
  const holdPitch = (deg, throttle, flaps) => (dt, plane) => ({ pitch: clamp((deg * D2R - plane.pitch) * 3, 0.6), roll: -plane.bank, yaw: 0, throttle, flaps });
  /** Holds one attitude down to flareM above the water, then the nose level: a fast, steep arrival with no real flare. */
  const diveThenLevel = (deg, throttle, flareM) => (dt, plane) => {
    const want = plane.pos.y - FLOAT_OFFSET_M < flareM ? 0 : deg;
    return { pitch: clamp((want * D2R - plane.pitch) * 3, 0.6), roll: -plane.bank, yaw: 0, throttle, flaps: 0 };
  };

  /** The first heading from home with open water for 500 m and then ground over 120 m within 3 km. */
  function headingToHill() {
    let best = null;
    for (let heading = 0; heading < 360; heading += 10) {
      const dx = Math.sin(heading * D2R);
      const dz = -Math.cos(heading * D2R);
      let water = true;
      for (let d = 0; d <= 500; d += 50) if (sim.world.heightAt(dx * d, dz * d) > -2) water = false;
      if (!water) continue;
      for (let d = 600; d < 3000; d += 50) {
        if (sim.world.heightAt(dx * d, dz * d) > 120) {
          if (!best || d < best.d) best = { heading, d };
          break;
        }
      }
    }
    return best ? best.heading : null;
  }

  const scenarios = {
    // full power, stick forward, from 120 m: into the water nose first
    dive: { reset: { y: FLOAT_OFFSET_M + 120, speed: 45 }, pilot: () => ({ pitch: -0.6, roll: 0, yaw: 0, throttle: 1, flaps: 0 }) },
    // flaps up, 45% power, nose 6 degrees down from 60 m and only levelled 3 m over the water: too fast and steep
    fastLanding: { reset: { y: FLOAT_OFFSET_M + 60, speed: 45 }, pilot: diveThenLevel(-6, 0.45, 3) },
    // flaps 30 from 5 m, nose held 6 degrees down: the float bows dig in
    noseDown: { reset: { y: FLOAT_OFFSET_M + 5, speed: 36 }, pilot: holdPitch(-6, 0.3, 2) },
    // power off and the nose held 20 degrees up from 40 m: it stalls and drops onto the water
    stall: { reset: { y: FLOAT_OFFSET_M + 40, speed: 32 }, pilot: holdPitch(20, 0, 1) },
    // level at 60 m, cruise power, straight at the nearest hill
    hill: {
      reset: { y: FLOAT_OFFSET_M + 60, speed: 45 },
      pilot: (dt, plane) => ({ pitch: clamp((60 - (plane.pos.y - FLOAT_OFFSET_M)) * 0.01 - plane.vs * 0.05, 0.4), roll: -plane.bank, yaw: 0, throttle: 0.6, flaps: 0 }),
    },
  };

  const box = el => {
    const rect = el.getBoundingClientRect();
    return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, width: rect.width, height: rect.height };
  };
  const texts = (root, selector) => [...root.querySelectorAll(selector)].map(node => node.textContent);

  /** The button a tap at the centre of a box reaches (null when something else is on top). */
  function tapReaches(id) {
    const button = document.getElementById(id);
    const rect = button.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return !!hit && (hit === button || button.contains(hit));
  }

  function screen() {
    const shown = id => !document.getElementById(id).hidden;
    const note = document.querySelector('#r-notes .debrief');
    const notes = document.getElementById('r-notes');
    const buttons = {};
    for (const id of ['r-rewind', 'r-retry', 'r-menu']) {
      if (shown(id)) buttons[id] = Object.assign(box(document.getElementById(id)), { reachable: tapReaches(id) });
    }
    return {
      mode: sim.mode(),
      result: shown('result'),
      title: document.getElementById('r-title').textContent,
      reason: document.getElementById('r-text').textContent,
      notes: notes.children.length,
      heading: note ? note.querySelector('.db-h').textContent : null,
      lines: note ? texts(note, '.db-line') : [],
      facts: note ? [...note.querySelectorAll('.db-fact')].map(row => ({
        id: row.dataset.fact, status: row.dataset.status, mark: row.querySelector('.db-mark').textContent,
        label: row.querySelector('.db-fl').textContent, value: row.querySelector('.db-fv').textContent,
        target: row.querySelector('.db-ft').textContent,
      })) : [],
      moments: note ? texts(note, '.db-moment') : [],
      recipeTitle: note ? note.querySelector('.db-next .db-sh').textContent : null,
      steps: note ? texts(note, '.db-step') : [],
      focus: note ? texts(note, '.db-step.db-focus') : [],
      cause: note ? note.dataset.cause : null,
      situation: note ? note.dataset.situation : null,
      noteBox: note ? box(note) : null,
      notesBox: box(notes),
      notesScroll: { scrollHeight: notes.scrollHeight, clientHeight: notes.clientHeight, overflowY: getComputedStyle(notes).overflowY },
      buttons,
      rewind: buttons['r-rewind'] || null,
      viewport: { width: innerWidth, height: innerHeight },
    };
  }

  /** Puts the aircraft in the air at home, flies the scenario until the crash screen: { crash, debrief, screen }. */
  function crash(name, headingDeg = 0) {
    const scenario = scenarios[name];
    const heading = name === 'hill' ? headingToHill() : headingDeg;
    sim.debug.reset(Object.assign({ x: 0, z: 0, headingDeg: heading }, scenario.reset));
    return flyToCrash(scenario.pilot);
  }

  /** Flies on with a pilot from where the aircraft is until the crash screen comes up. */
  function flyToCrash(pilot) {
    let event = null;
    const stop = sim.on('crash', payload => {
      event = payload;
    });
    sim.debug.setPilot(pilot);
    for (let i = 0; i < 400 && sim.mode() === 'fly'; i++) sim.debug.advance(0.25);
    stop();
    sim.debug.setPilot(null);
    return { crash: event, debrief: sim.service('debrief').last(), screen: screen() };
  }

  /** Scrolls the debrief to its end: { moved, recipeVisible } (the last step inside the scrolling box). */
  function scrollDebrief() {
    const notes = document.getElementById('r-notes');
    const before = notes.scrollTop;
    notes.scrollTop = notes.scrollHeight;
    const last = [...notes.querySelectorAll('.db-step')].pop();
    const inside = last.getBoundingClientRect().bottom <= notes.getBoundingClientRect().bottom + 1;
    const moved = notes.scrollTop - before;
    notes.scrollTop = 0;
    return { moved, recipeVisible: inside };
  }

  window.db = { crash, flyToCrash, screen, scenarios, headingToHill, scrollDebrief };
}

function assertButtonsUsable(screen) {
  for (const id of ['r-rewind', 'r-retry', 'r-menu']) {
    const button = screen.buttons[id];
    assert.ok(button, id + ' is shown');
    assert.ok(button.top >= 0 && button.bottom <= screen.viewport.height, id + ' in view: ' + JSON.stringify(button));
    assert.ok(button.left >= 0 && button.right <= screen.viewport.width, id + ' not cut off sideways');
    assert.ok(button.height >= MIN_TAP_PX && button.width >= MIN_TAP_PX, id + ' big enough to tap: ' + button.width + 'x' + button.height);
    assert.ok(button.reachable, id + ' is not covered');
  }
}

function assertDebriefShown(flown, cause, heading) {
  assert.ok(flown.crash, 'crashed');
  assert.equal(flown.screen.mode, 'result');
  assert.equal(flown.screen.title, 'Crashed');
  assert.equal(flown.screen.reason, flown.crash.reason + '.', 'the reason line stays');
  assert.equal(flown.debrief.cause, cause, flown.debrief.heading + ' / ' + flown.crash.reason);
  assert.equal(flown.screen.heading, heading);
  assert.equal(flown.screen.cause, cause);
  assert.equal(flown.screen.notes, 1);
  assert.ok(flown.screen.lines.length >= 1 && flown.screen.lines.length <= 3, flown.screen.lines.join(' / '));
  assert.ok(flown.screen.facts.length >= 5, 'the figures at impact: ' + flown.screen.facts.length);
  assert.ok(flown.screen.moments.length >= 2 && flown.screen.moments.length <= 4, flown.screen.moments.join(' / '));
  assert.ok(flown.screen.steps.length >= 3 && flown.screen.steps.length <= 5, flown.screen.steps.join(' / '));
  assertButtonsUsable(flown.screen);
  const notes = flown.screen.notesBox;
  assert.ok(notes.top >= 0 && notes.bottom <= flown.screen.viewport.height + 1, 'the debrief box stays inside the screen');
  assert.ok(notes.right <= flown.screen.viewport.width, 'no sideways overflow');
}

function fact(screen, id) {
  const row = screen.facts.find(item => item.id === id);
  assert.ok(row, 'a fact row ' + id + ' in ' + screen.facts.map(item => item.id).join(','));
  return row;
}

test('a fast, steep landing: speed, nose and sink against their targets, and how to land', async () => {
  await game.startTask('free', { seed: 3 });
  const flown = await game.evaluate(() => window.db.crash('fastLanding'));
  assert.match(flown.crash.reason, /^Hard landing/);
  assertDebriefShown(flown, 'hard-landing', 'Why: too fast and steep on final');
  assert.equal(flown.screen.situation, 'landing');
  // the main cause with its numbers: sink, and the speed and angle with it
  assert.match(flown.screen.lines[0], /^Sink [\d,]+ ft\/min at \d+ kt, nose \d+° (down|up) — keep it under 300/);
  assert.ok(flown.screen.lines.some(line => /^Airspeed \d+ kt with flaps up/.test(line)), flown.screen.lines.join(' / '));
  // at impact: value, target, status and a symbol for it
  const speed = fact(flown.screen, 'speed');
  assert.match(speed.value, /^\d+ kt$/);
  assert.equal(speed.target, '55–65 kt, flaps 30');
  assert.equal(speed.status, 'bad');
  assert.equal(speed.mark, '✗');
  const sink = fact(flown.screen, 'sink');
  assert.equal(sink.target, 'under 300');
  assert.equal(sink.status, 'bad');
  const nose = fact(flown.screen, 'nose');
  assert.match(nose.value, /^(\d+° (down|up)|level)$/);
  assert.equal(nose.target, '5° up (2–11°)');
  assert.notEqual(nose.status, 'ok');
  assert.equal(fact(flown.screen, 'flaps').status, 'bad');
  assert.equal(fact(flown.screen, 'bank').status, 'ok');
  assert.equal(fact(flown.screen, 'bank').mark, '✓');
  // what happened: from the start of the window to the impact
  assert.match(flown.screen.moments[0], /^−1\d s\d+ kt, [\d,]+ ft up/);
  assert.match(flown.screen.moments[flown.screen.moments.length - 1], /^impact\d+ kt, sink [\d,]+ ft\/min, nose/);
  // how to land, with this flight's numbers; the step for "too fast" stressed
  assert.equal(flown.screen.recipeTitle, 'Next time: How to land');
  assert.match(flown.screen.steps[0], /slow to 63 kt/);
  assert.match(flown.screen.steps[0], /Auto trim/);
  assert.match(flown.screen.steps.join(' '), /At 20 ft: power to idle, ease the nose up to about 5°/);
  assert.equal(flown.screen.focus.length, 1);
  assert.equal(flown.screen.focus[0], flown.screen.steps[0]);
  await game.screenshot(path.join(ARTIFACTS, 'debrief-fast-landing-desktop.png'));
});

test('a fast, steep dive into the water: the crash screen says so, with the sink and the power', async () => {
  await game.startTask('free', { seed: 3 });
  const flown = await game.evaluate(() => window.db.crash('dive'));
  assertDebriefShown(flown, 'dive', 'Why: steep dive into the water');
  assert.match(flown.screen.lines[0], /^Sink [\d,]+ ft\/min, nose \d+° down at \d+ kt — level off well above the water/);
  assert.ok(flown.screen.lines.some(line => /^Power 100% in the dive/.test(line)), flown.screen.lines.join(' / '));
  assert.equal(fact(flown.screen, 'power').status, 'bad');
  assert.equal(flown.screen.recipeTitle, 'Next time: Out of a dive');
  assert.match(flown.screen.focus[0], /power to idle/);
  await game.screenshot(path.join(ARTIFACTS, 'debrief-dive-desktop.png'));
});

test('a nose-down touchdown: the floats dug in', async () => {
  await game.startTask('free', { seed: 3 });
  const flown = await game.evaluate(() => window.db.crash('noseDown'));
  assert.match(flown.crash.reason, /nose-down touchdown/);
  assertDebriefShown(flown, 'nose-down', 'Why: nose-down touchdown: the floats dug in');
  assert.match(flown.screen.lines[0], /^Nose \d+° down at the water at \d+ kt, sink [\d,]+ ft\/min — flare to about 5° nose-up/);
  assert.equal(fact(flown.screen, 'nose').status, 'bad');
  assert.equal(fact(flown.screen, 'flaps').status, 'ok', 'flaps 30 were set');
  assert.match(flown.screen.focus[0], /^At 20 ft: power to idle, ease the nose up/);
  await game.screenshot(path.join(ARTIFACTS, 'debrief-nose-down-desktop.png'));
});

test('a stall from low height names the stall and the airspeed it fell to, and how to keep clear of it', async () => {
  await game.startTask('free', { seed: 3 });
  const flown = await game.evaluate(() => window.db.crash('stall'));
  assertDebriefShown(flown, 'stall', 'Why: stalled too low to recover');
  assert.equal(flown.screen.situation, 'stall');
  assert.match(flown.screen.lines[0], /^Airspeed fell to \d+ kt with flaps 15, nose \d+° (up|down), sink [\d,]+ ft\/min — stall is about 52 kt; keep 60 or more/);
  assert.ok(flown.screen.lines.some(line => /^Power 0% at \d+ kt/.test(line)), 'power was off');
  assert.equal(fact(flown.screen, 'power').status, 'bad');
  assert.equal(fact(flown.screen, 'speed').target, '60 kt or more');
  assert.equal(flown.screen.recipeTitle, 'Next time: Staying clear of the stall');
  assert.match(flown.screen.steps[0], /^Keep 60 kt or more: the stall is about 52 kt with flaps 15 at [\d,]+ kg/);
  assert.match(flown.screen.steps.join(' '), /At STALL: nose down, full power/);
  assert.match(flown.screen.focus[0], /lower the nose a little and add power/);
  assert.ok(flown.screen.moments.some(moment => /stall warning|slowed/.test(moment)), flown.screen.moments.join(' / '));
  await game.screenshot(path.join(ARTIFACTS, 'debrief-stall-desktop.png'));
});

test('flying level into a hillside: rising ground', async () => {
  await game.startTask('free', { seed: 3 });
  assert.notEqual(await game.evaluate(() => window.db.headingToHill()), null, 'a hill near home');
  const flown = await game.evaluate(() => window.db.crash('hill'));
  assertDebriefShown(flown, 'rising-ground', 'Why: flew into rising ground');
  assert.match(flown.screen.lines[0], /^Ground rose [\d,]+ ft in 10 s; you/);
  assert.equal(fact(flown.screen, 'height').target, '250 ft or more');
  assert.equal(flown.screen.recipeTitle, 'Next time: Clear of the ground');
  assert.match(flown.screen.focus[0], /full power early and climb at 70 kt/);
  await game.screenshot(path.join(ARTIFACTS, 'debrief-hill-desktop.png'));
});

test('after a rewind the debrief is gone; a second crash brings its own', async () => {
  await game.startTask('free', { seed: 3 });
  const first = await game.evaluate(() => window.db.crash('stall'));
  assert.equal(first.debrief.cause, 'stall');
  const rewound = await game.evaluate(() => {
    document.getElementById('r-rewind').click();
    return { mode: window.SeaplaneSim.mode(), last: window.SeaplaneSim.service('debrief').last() };
  });
  assert.equal(rewound.mode, 'fly');
  assert.equal(rewound.last, null, 'the crash was undone');
  const second = await game.evaluate(() => window.db.flyToCrash(window.db.scenarios.dive.pilot));
  assert.equal(second.screen.notes, 1, 'one debrief, not two');
  assert.notEqual(second.debrief.cause, 'stall');
  assert.equal(second.screen.cause, second.debrief.cause);
  assert.equal(second.screen.heading, second.debrief.heading);
  assert.equal(second.screen.steps.length, second.debrief.recipe.steps.length, 'the recipe of the second crash');
  assertButtonsUsable(second.screen);

  // Fly again: the next flight starts clean; its crash has a debrief of its own
  await game.evaluate(() => document.getElementById('r-retry').click());
  assert.equal(await game.evaluate(() => window.SeaplaneSim.service('debrief').last()), null);
  const third = await game.evaluate(() => window.db.crash('noseDown'));
  assert.equal(third.screen.notes, 1);
  assert.equal(third.screen.cause, 'nose-down');
});

test('a result screen that is not a crash has no debrief; resultNote is cleared each time', async () => {
  const screens = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    sim.registerTask({
      id: 'debrief-done', title: 'Done at once', tag: 'Test', brief: '',
      update(ctx) {
        if (ctx.time > 0.5) ctx.complete('Done.', []);
      },
    });
    const notes = [];
    const stop = sim.on('result:show', info => {
      notes.push(info);
      sim.ui.resultNote('test', 'A note for ' + info.id);
    });
    sim.startTask('debrief-done');
    sim.debug.advance(2);
    const complete = window.db.screen();
    const testNotes = [...document.querySelectorAll('#r-notes .r-note')].map(note => note.textContent);
    const panelWidth = document.querySelector('#result .panel').getBoundingClientRect().width;
    document.getElementById('r-retry').click();
    sim.debug.advance(2);
    const again = document.querySelectorAll('#r-notes .r-note').length;
    stop();
    sim.ui.resultNote('test', null);
    return { complete, testNotes, again, notes, panelWidth };
  });
  assert.equal(screens.complete.mode, 'result');
  assert.equal(screens.complete.heading, null, 'no debrief');
  assert.ok(screens.panelWidth <= 520, 'the result panel keeps its narrow column without a debrief');
  assert.deepEqual(screens.testNotes, ['A note for debrief-done']);
  assert.equal(screens.again, 1, 'the second screen has only its own note');
  assert.deepEqual(screens.notes.map(info => [info.id, info.ok, info.crashed]), [['debrief-done', true, false], ['debrief-done', true, false]]);
});

test('on a phone the buttons stay in view and tappable; the debrief scrolls beside them', async () => {
  await game.setSize('phone');
  try {
    const scenarios = [['fastLanding', 'hard-landing', 'fast-landing'], ['noseDown', 'nose-down', 'nose-down'],
      ['stall', 'stall', 'stall'], ['hill', 'rising-ground', 'hill'], ['dive', 'dive', 'dive']];
    for (const [name, cause, file] of scenarios) {
      await game.startTask('free', { seed: 3 });
      const flown = await game.evaluate(scenario => window.db.crash(scenario), name);
      assertDebriefShown(flown, cause, flown.debrief.heading);
      const { notesBox, rewind } = flown.screen;
      assert.ok(notesBox.left >= rewind.right || notesBox.top >= rewind.bottom || notesBox.bottom <= rewind.top,
        'the debrief does not cover Rewind 30 s');
      assert.equal(flown.screen.notesScroll.overflowY, 'auto', 'the debrief scrolls when it is too long');
      const scrolled = await game.evaluate(() => window.db.scrollDebrief());
      assert.ok(scrolled.recipeVisible, 'the end of the recipe can be scrolled into view');
      await game.screenshot(path.join(ARTIFACTS, `debrief-${file}-phone.png`));
    }
  } finally {
    await game.setSize('desktop');
  }
  game.assertNoErrors();
});
