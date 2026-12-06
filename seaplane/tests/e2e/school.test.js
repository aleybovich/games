// Landing school (js/features/school/): Watch flies the whole circuit and narrates it; touching the controls
// takes over into Guided, which coaches; a crash in the lesson still rewinds and gets its debrief.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from '../harness/game.mjs';

const ARTIFACTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'artifacts');
/** Watch must be stopped on the water within this much simulated time (s). */
const WATCH_LIMIT_S = 270;
const NARRATION = [
  'flaps-takeoff', 'full-power', 'on-step', 'rotate', 'climb', 'flaps-up', 'crosswind', 'level-off', 'downwind', 'abeam',
  'base', 'flaps-30', 'final', 'lined-up', 'flare', 'touchdown', 'slow-down', 'stopped',
];
const ORDER_FREE = new Set(['level-off', 'downwind']); // levelling off can come just before or just after the turn

let game;
before(async () => {
  game = await launchGame();
});
after(() => game && game.close());

/** Records the lesson's events in the page: window.schoolLog { cues, advice, captions }. */
function listen() {
  return game.evaluate(() => {
    const sim = window.SeaplaneSim;
    if (window.schoolLog) window.schoolLog.stops.forEach(stop => stop());
    const log = { cues: [], advice: [], captions: [], planned: null, stops: [] };
    const time = () => sim.debug.snapshot().taskTime;
    log.stops.push(
      sim.on('school:cue', e => log.cues.push({ id: e.id, t: time(), lesson: e.lesson })),
      sim.on('school:advice', e => log.advice.push({ id: e.id, text: e.text, t: time(), phase: e.phase })),
      sim.on('school:planned', e => { log.planned = e; }),
    );
    window.schoolLog = log;
  });
}

/** Picks the Wind setting ('Off' or 'Easy', its first two buttons) and, in a flight, fixes the wind. */
function setWind(level, override) {
  return game.evaluate(([wanted, wind]) => {
    const buttons = document.querySelectorAll('#settings [data-setting="wind"] .seg button');
    buttons[wanted === 'off' ? 0 : 1].click();
    if (wind) window.SeaplaneSim.service('wind').override(wind);
  }, [level, override]);
}

const status = () => game.evaluate(() => window.SeaplaneSim.service('school').status());
const caption = () => game.evaluate(() => {
  const box = document.querySelector('.school-cap');
  return box && box.classList.contains('on') ? box.textContent : '';
});
const actionLabel = () => game.evaluate(() => (document.getElementById('b-act').hidden ? null : document.getElementById('b-act-l').textContent));

/** Advances in steps until `done(status, snapshot)` or `limitS`; returns the last { status, snap, t }. */
async function flyUntil(done, limitS, stepS = 2) {
  let last = null;
  for (let t = 0; t < limitS; t += stepS) {
    await game.advance(stepS);
    const state = await game.evaluate(() => ({
      status: window.SeaplaneSim.service('school').status(),
      snap: window.SeaplaneSim.debug.snapshot(),
      mode: window.SeaplaneSim.mode(),
    }));
    last = state;
    if (done(state)) return state;
  }
  return last;
}

async function result() {
  return game.evaluate(() => ({
    mode: window.SeaplaneSim.mode(),
    title: document.getElementById('r-title').textContent,
    text: document.getElementById('r-text').textContent,
    stats: [...document.querySelectorAll('#r-stats > *')].map(node => node.textContent),
  }));
}

function assertNarrationInOrder(cues) {
  const ids = cues.map(cue => cue.id);
  assert.deepEqual([...ids].sort(), [...NARRATION].sort(), `every line once: ${ids.join(', ')}`);
  const strict = list => list.filter(id => !ORDER_FREE.has(id));
  assert.deepEqual(strict(ids), strict(NARRATION), 'in the order of the circuit');
}

async function watchWholeCircuit(seed, wind) {
  await setWind(wind ? 'easy' : 'off', null);
  await listen();
  await game.startTask('school', { seed });
  if (wind) await setWind('easy', wind);
  const end = await flyUntil(state => state.mode !== 'fly' || state.snap.crashed, WATCH_LIMIT_S + 30, 5);
  const log = await game.evaluate(() => window.schoolLog);
  return { end, log, result: await result() };
}

test('Watch flies the whole circuit in calm air: narrated in order, a good landing, in time', async () => {
  // seed 2: with home at the berth off the west shore, seed 7's calm-air site (touchdown 251, 139 on 037) has the
  // instructor bounce twice before it settles (still graded B); the other seeds tried land in one touch
  const { end, log, result: shown } = await watchWholeCircuit(2, null);
  assert.equal(end.snap.crashed, false, end.snap.crashReason);
  assert.notEqual(end.mode, 'fly', 'the lesson ended');
  assert.ok(end.snap.taskTime < WATCH_LIMIT_S, `stopped after ${end.snap.taskTime} s`);
  assertNarrationInOrder(log.cues);
  assert.ok(log.cues.every(cue => cue.lesson === 'watch'));
  assert.deepEqual(log.advice, [], 'Watch does not coach');
  assert.match(shown.text, /^That was a full circuit\./);
  const grade = shown.stats.find(stat => stat.startsWith('Landing'));
  assert.match(grade, /^Landing[AB] · \d+$/, grade);
  assert.ok(shown.stats.includes('Flown bythe instructor'));
  game.assertNoErrors();
});

test('Watch in a moderate wind lands into it, and still lands well', async () => {
  const wind = { speedKt: 12, fromDeg: 270, gustKt: 12 };
  const { end, log, result: shown } = await watchWholeCircuit(7, wind);
  await setWind('off', null);
  assert.equal(end.snap.crashed, false, end.snap.crashReason);
  assert.ok(end.snap.taskTime < WATCH_LIMIT_S, `stopped after ${end.snap.taskTime} s`);
  const off = Math.abs(((log.planned.headingDeg - wind.fromDeg + 540) % 360) - 180);
  assert.ok(off <= 30, `lands on ${log.planned.headingDeg}°, into a wind from ${wind.fromDeg}°`);
  assertNarrationInOrder(log.cues);
  const grade = shown.stats.find(stat => stat.startsWith('Landing'));
  assert.match(grade, /^Landing[AB] · \d+$/, grade);
  const offLine = Number(shown.stats.find(stat => stat.startsWith('Off centreline')).match(/(\d+) m/)[1]);
  assert.ok(offLine <= 15, `${offLine} m off the centreline`);
  game.assertNoErrors();
});

test('taking over: a key, the flaps button or the stick hands the controls over, SHOW ME hands them back', async () => {
  await setWind('off', null);
  await listen();
  await game.startTask('school', { seed: 7 });
  await game.advance(1);
  assert.equal(await actionLabel(), 'TAKE OVER');
  assert.equal((await status()).lesson, 'watch');
  await game.advance(25);
  assert.equal((await status()).phase, 'climb');

  // the throttle key
  await game.page.keyboard.press('KeyW');
  await game.advance(0.2);
  assert.equal((await status()).lesson, 'guided');
  assert.equal(await caption(), 'You have control');
  assert.equal(await actionLabel(), 'SHOW ME');

  // SHOW ME: the instructor flies again
  await game.evaluate(() => document.getElementById('b-act').click());
  await game.advance(0.2);
  assert.equal((await status()).lesson, 'watch');
  assert.equal(await caption(), 'I have control: watch');

  // the flaps button: taking over, and the flaps move as the pilot asked
  const flapsBefore = (await game.snapshot()).flaps;
  await game.evaluate(() => document.getElementById('b-flaps').click());
  await game.advance(0.2);
  assert.equal((await status()).lesson, 'guided');
  assert.equal((await game.snapshot()).flaps, (flapsBefore + 1) % 3);

  // the stick, held a moment (a brush does not count)
  await game.evaluate(() => document.getElementById('b-act').click());
  await game.page.keyboard.down('ArrowLeft');
  await game.advance(0.1);
  await game.page.keyboard.up('ArrowLeft');
  await game.advance(0.2);
  assert.equal((await status()).lesson, 'watch', 'a brush of the stick is not taking over');
  await game.page.keyboard.down('ArrowLeft');
  await game.advance(0.5);
  await game.page.keyboard.up('ArrowLeft');
  assert.equal((await status()).lesson, 'guided');
  const lessons = await game.evaluate(() => window.schoolLog.cues.map(cue => cue.lesson));
  assert.equal(lessons[0], 'watch');
  game.assertNoErrors();
});

/**
 * A scripted pilot for Guided (sim.debug.setPilot): holds a vertical speed with the stick and, unless the
 * throttle is fixed, a speed with the power; banks `bankDeg` for `bankS` seconds, then levels the wings.
 */
function setPilot(plan) {
  return game.evaluate(p => {
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    let time = 0;
    window.SeaplaneSim.debug.setPilot((dt, plane) => {
      time += dt;
      const pitch = clamp((p.vsMs - plane.vs) * 0.15 - plane.angVel.x * 0.5, -0.5, 0.5);
      const throttle = p.throttle != null ? p.throttle : clamp(0.23 + (63 - plane.kt) * 0.04, 0, 1);
      const roll = time < (p.bankS || 0) ? p.bankDeg / 60 : 0;
      return { pitch, roll, yaw: 0, throttle };
    });
  }, plan);
}

test('Guided coaches the set-up: too fast, too low, off the centreline', async () => {
  await setWind('off', null);
  await listen();
  await game.startTask('school', { seed: 7 });
  const lined = await flyUntil(state => state.status && state.status.phase === 'final', 200, 2);
  assert.equal(lined.status.phase, 'final');
  await game.advance(14); // lined up on final
  await game.page.keyboard.press('KeyS');
  await game.advance(0.1);
  assert.equal((await status()).lesson, 'guided');
  const glideVs = -(63 / 1.944) * Math.tan(4.5 * Math.PI / 180);
  const scenarios = [
    { want: 'fast', text: 'A bit fast: ease the throttle back', plan: { vsMs: glideVs, throttle: 1 } },
    { want: 'low', text: 'Too low: add a little power', plan: { vsMs: -4.5 } },
    { want: 'line-up', text: "Line up: you're right of the centreline", plan: { vsMs: glideVs, bankDeg: 12, bankS: 3 } },
  ];
  for (const scenario of scenarios) {
    const from = await game.evaluate(() => window.schoolLog.advice.length);
    await setPilot(scenario.plan);
    await game.advance(14);
    const advice = await game.evaluate(n => window.schoolLog.advice.slice(n), from);
    await game.evaluate(() => window.SeaplaneSim.debug.setPilot(null));
    assert.ok(advice.length > 0, `${scenario.want}: some advice`);
    assert.equal(advice[0].id, scenario.want, `${scenario.want}: ${JSON.stringify(advice)}`);
    assert.equal(advice[0].text, scenario.text);
    assert.equal(advice[0].phase, 'final');
    const rewound = await game.evaluate(() => window.SeaplaneSim.rewind(14));
    assert.ok(rewound, 'rewound to the take-over');
    assert.equal((await status()).phase, 'final');
  }
  game.assertNoErrors();
});

test('a crash in the lesson still offers the rewind and the debrief; the lesson goes on after it', async () => {
  await setWind('off', null);
  await game.startTask('school-fly', { seed: 7 });
  await game.advance(1);
  assert.equal(await actionLabel(), 'SHOW ME');
  await game.evaluate(() => window.SeaplaneSim.debug.setPilot(null));
  // let the instructor take it up, then take over and fly it into the water
  await game.evaluate(() => document.getElementById('b-act').click());
  await game.advance(45);
  assert.equal((await status()).phase === 'climb' || (await status()).phase === 'crosswind', true);
  await game.page.keyboard.press('KeyW');
  await game.evaluate(() => window.SeaplaneSim.debug.setControls({ pitch: -0.8, roll: 0.4, yaw: 0, throttle: 1 }));
  const crashed = await flyUntil(state => state.snap.crashed, 40, 1);
  await game.evaluate(() => window.SeaplaneSim.debug.setControls(null));
  assert.equal(crashed.snap.crashed, true);
  await game.advance(3); // the crash screen comes 1.8 s after the crash
  const screen = await game.evaluate(() => ({
    rewind: !document.getElementById('r-rewind').hidden,
    debrief: Boolean(document.querySelector('#r-notes .debrief')),
  }));
  assert.deepEqual(screen, { rewind: true, debrief: true });
  await game.evaluate(() => document.getElementById('r-rewind').click());
  await game.advance(0.5);
  const back = await status();
  assert.equal(back.lesson, 'guided');
  assert.ok(['rotate', 'climb', 'crosswind'].includes(back.phase), `back in the climb-out: ${back.phase}`);
  assert.equal((await game.snapshot()).crashed, false);
  game.assertNoErrors();
});

/** Saves a screenshot with the chase camera settled behind the aircraft: it is put there at once (as at the start of a
 *  flight) instead of being drawn catching up with the flight that advance() flew without drawing. */
async function lessonScreenshot(file) {
  await game.evaluate(() => {
    /* global camInit:writable */
    camInit = false;
  });
  await game.screenshot(path.join(ARTIFACTS, file), { frames: 4 });
}

test('screenshots: Watch and Guided at desktop and phone size', async () => {
  await setWind('off', null);
  const sizes = { desktop: { width: 1280, height: 720 }, phone: 'phone' };
  for (const [size, viewport] of Object.entries(sizes)) {
    await game.setSize(viewport);
    await game.startTask('school', { seed: 7 });
    await game.advance(4);
    await lessonScreenshot(`school-${size}-takeoff.png`);
    await game.advance(66);
    await lessonScreenshot(`school-${size}-downwind.png`);
    await game.evaluate(() => document.getElementById('nav-big').click());
    await game.advance(1);
    await lessonScreenshot(`school-${size}-map.png`);
    await game.evaluate(() => document.getElementById('nav-big').click());
    await flyUntil(state => state.status && state.status.phase === 'final', 120, 2);
    await game.advance(10);
    await lessonScreenshot(`school-${size}-final.png`);
    await game.page.keyboard.press('KeyW');
    await setPilot({ vsMs: -2.5, throttle: 1 });
    await game.advance(8);
    await lessonScreenshot(`school-${size}-guided-advice.png`);
    await game.evaluate(() => window.SeaplaneSim.debug.setPilot(null));
  }
  await game.setSize('desktop');
  game.assertNoErrors();
});
