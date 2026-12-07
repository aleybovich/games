// The cinematic pause (js/core/cinematic-model.js): while a cinematic plays the flight gets no frame at all, so its
// state is bit-identical before and after and nothing is recorded for rewinding meanwhile; when it ends the flight
// flies the very frames it would have flown without it. Checked on a small stand-in flight driven through the same
// gate the main loop uses (stepFlightOrCinematic).
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

loadClassicScripts('js/core/cinematic-model.js');
const { defaultCinematicConfig, createCinematic, beginCinematic, endCinematic, cinematicFrame, stepFlightOrCinematic, cinematicBars } = globalThis;

const CFG = defaultCinematicConfig();

/**
 * A stand-in flight: a body with a little nonlinear motion stepped at a fixed 120 Hz with an accumulator (as the
 * core's physics), a mission clock, and a rewind recorder taking a snapshot every 0.5 s of flight time (as rewind.js).
 */
function standInFlight() {
  const flight = {
    state: { time: 0, x: 0, v: 40, theta: 0.1, w: 0, acc: 0, taskTime: 0 },
    history: [],
    fly(dt) {
      const s = flight.state;
      if (!flight.history.length || s.time - flight.history[flight.history.length - 1].time >= 0.5 - 1e-9) flight.history.push({ ...s });
      s.acc += dt;
      while (s.acc >= 1 / 120) {
        const h = 1 / 120;
        s.w += (-Math.sin(s.theta) * 9.8 / 20 - 0.1 * s.w) * h;
        s.theta += s.w * h;
        s.v += (Math.cos(s.theta) * 2 - 0.002 * s.v * s.v) * h;
        s.x += s.v * h;
        s.time += h;
        s.acc -= h;
      }
      s.taskTime += dt;
    },
  };
  return flight;
}

/** The io the main loop gives the gate, over a stand-in flight; records the cinematic's frames and its end. */
function loopIo(flight) {
  const io = { shown: [], ended: [], fly: dt => flight.fly(dt), show: (clock, dt) => io.shown.push([clock, dt]), end: reason => io.ended.push(reason) };
  return io;
}

/** Uneven real frame times, as a browser gives them. */
const frameDt = i => [1 / 60, 1 / 58, 1 / 63, 1 / 45, 1 / 60, 1 / 120][i % 6];

test('while a cinematic plays the flight gets no frame: its state and its rewind history stay bit-identical', () => {
  const flight = standInFlight();
  const io = loopIo(flight);
  const c = createCinematic();
  for (let i = 0; i < 200; i++) stepFlightOrCinematic(c, frameDt(i), io);
  const before = structuredClone(flight.state);
  const history = structuredClone(flight.history);
  beginCinematic(c, 6, CFG);
  let frames = 0;
  for (let i = 0; c.active; i++, frames++) assert.equal(stepFlightOrCinematic(c, frameDt(i), io), 'cinematic');
  assert.ok(frames >= 6 * 45 && frames <= 6 * 120, `${frames} frames of cinematic`);
  assert.deepEqual(flight.state, before, 'the flight state is exactly as before, the accumulator and the task clock included');
  assert.deepEqual(flight.history, history, 'nothing recorded for rewinding');
  assert.deepEqual(io.ended, ['done']);
  assert.equal(stepFlightOrCinematic(c, 1 / 60, io), 'fly', 'the next frame flies');
});

test('after a cinematic the flight flies the very frames it would have flown without one', () => {
  const plain = standInFlight();
  const paused = standInFlight();
  const plainIo = loopIo(plain);
  const pausedIo = loopIo(paused);
  const c = createCinematic();
  const none = createCinematic();
  let flown = 0;
  for (let i = 0; flown < 900; i++) {
    if (i === 300) beginCinematic(c, 5, CFG);
    if (i === 700) beginCinematic(c, 2, CFG);
    const dt = frameDt(flown);
    // the paused flight gets the same sequence of flying frames, with the cinematic's frames in between
    if (stepFlightOrCinematic(c, dt, pausedIo) === 'fly') {
      stepFlightOrCinematic(none, dt, plainIo);
      flown++;
    }
  }
  assert.deepEqual(paused.state, plain.state, 'bit-identical after two cinematics');
  assert.deepEqual(paused.history, plain.history);
});

test('a cinematic that begins during a flying frame takes the next frame, not the rest of this one', () => {
  const flight = standInFlight();
  const c = createCinematic();
  const io = loopIo(flight);
  io.fly = dt => {
    flight.fly(dt);
    if (flight.state.time > 1 && !c.ended && !c.active) beginCinematic(c, 3, CFG);
  };
  const results = [];
  for (let i = 0; i < 80; i++) results.push(stepFlightOrCinematic(c, 1 / 60, io));
  const first = results.indexOf('cinematic');
  assert.ok(first > 0);
  assert.equal(results[first - 1], 'fly');
  assert.ok(io.shown[0][0] > 0 && io.shown[0][0] <= 1 / 60 + 1e-12, 'its clock starts with its first own frame');
});

test('skipping ends it at once and once only; its clock runs on real time and stops at its length', () => {
  const c = createCinematic();
  const io = loopIo(standInFlight());
  beginCinematic(c, 6, CFG);
  cinematicFrame(c, 0.5, io);
  cinematicFrame(c, 0.25, io);
  assert.equal(c.clockS, 0.75);
  assert.equal(endCinematic(c, 'skip', io), true);
  assert.equal(endCinematic(c, 'skip', io), false);
  assert.equal(endCinematic(c, 'cancel', io), false);
  assert.deepEqual(io.ended, ['skip']);
  assert.equal(cinematicFrame(c, 1 / 60, io), false, 'no frame is the cinematic\'s once it ended');
  beginCinematic(c, 2, CFG);
  cinematicFrame(c, 5, io);
  assert.equal(c.clockS, 2, 'a long frame stops at its end');
  assert.equal(c.active, false);
  assert.deepEqual(io.ended, ['skip', 'done']);
  cinematicFrame(c, -1, io);
  assert.equal(beginCinematic(c, 100, CFG).durationS, CFG.maxS);
  assert.equal(beginCinematic(c, 0, CFG).durationS, CFG.minS);
  cinematicFrame(c, -1, io);
  assert.equal(c.clockS, 0, 'a negative frame time does not run the clock back');
});

test('the letterbox bars slide in at the start, stay, and slide out before the end', () => {
  const D = 6;
  assert.equal(cinematicBars(0, D, CFG), 0);
  assert.equal(cinematicBars(D, D, CFG), 0);
  assert.equal(cinematicBars(D / 2, D, CFG), 1);
  assert.equal(cinematicBars(CFG.barsInS, D, CFG), 1);
  let last = 0;
  for (let t = 0; t <= CFG.barsInS; t += 0.01) {
    const b = cinematicBars(t, D, CFG);
    assert.ok(b >= last - 1e-12);
    last = b;
  }
  last = 1;
  for (let t = D - CFG.barsOutS; t <= D; t += 0.01) {
    const b = cinematicBars(t, D, CFG);
    assert.ok(b <= last + 1e-12);
    last = b;
  }
});
