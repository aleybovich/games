import test from 'node:test';
import assert from 'node:assert/strict';
import { gradeForScore, gradeLanding, landingDeductions, penalty } from '../../js/features/flightlog/grading-model.js';

/** A textbook touchdown: settles at 100 ft/min, 5 degrees nose-up, wings level, 55 kt. */
function gentle(overrides) {
  return {
    sinkFpm: 100, pitchDeg: 5, bankDeg: 0, speedKt: 55, driftKt: 0, crosswindKt: 0, bounces: 0,
    crashed: false, crashReason: '', touchAndGo: false, ...overrides,
  };
}

test('penalty: free up to a value, linear to the worst, then capped; works downward too', () => {
  assert.equal(penalty(100, 150, 800, 45), 0);
  assert.equal(penalty(475, 150, 800, 45), 22.5);
  assert.equal(penalty(2000, 150, 800, 45), 45);
  assert.equal(penalty(-1.5, 2, -5, 30), 15);
  assert.equal(penalty(NaN, 150, 800, 45), 0);
});

test('letters by score; a crash is always an F', () => {
  assert.equal(gradeForScore(95, false), 'A');
  assert.equal(gradeForScore(80, false), 'B');
  assert.equal(gradeForScore(65, false), 'C');
  assert.equal(gradeForScore(45, false), 'D');
  assert.equal(gradeForScore(10, false), 'F');
  assert.equal(gradeForScore(100, true), 'F');
});

test('a gentle landing is an A, a greaser, with praise', () => {
  const result = gradeLanding(gentle());
  assert.equal(result.score, 100);
  assert.equal(result.grade, 'A');
  assert.equal(result.title, 'Greaser');
  assert.match(result.feedback, /^Greaser: 100 ft\/min, nose 5° up\.$/);
  assert.deepEqual(result.deductions, []);
});

test('a firm landing costs points and says what to do', () => {
  const result = gradeLanding(gentle({ sinkFpm: 520 }));
  assert.ok(result.score < 80 && result.score > 60, `${result.score}`);
  assert.equal(result.feedback, 'Firm: 520 ft/min. Hold the nose up and let it settle.');
  const hard = gradeLanding(gentle({ sinkFpm: 700 }));
  assert.match(hard.feedback, /^Hard: 700 ft\/min\. Start the flare earlier/);
});

test('flat or nose-down on floats is bad; the worst fault is the one talked about', () => {
  const flat = gradeLanding(gentle({ pitchDeg: -3 }));
  assert.ok(flat.score < 80);
  assert.match(flat.feedback, /^Nose-down touchdown \(-3°\)/);
  const level = gradeLanding(gentle({ pitchDeg: 0.5 }));
  assert.match(level.feedback, /^Flat touchdown/);
  const tail = gradeLanding(gentle({ pitchDeg: 15 }));
  assert.match(tail.feedback, /^Tail-low/);
  const both = gradeLanding(gentle({ pitchDeg: -4, sinkFpm: 200 }));
  assert.match(both.feedback, /^Nose-down/, 'pitch costs more than a slightly firm touch');
});

test('bank, speed, drift and bounces each cost points', () => {
  assert.match(gradeLanding(gentle({ bankDeg: -12 })).feedback, /^Left float first: 12°/);
  assert.match(gradeLanding(gentle({ speedKt: 90 })).feedback, /^Fast: 90 kt/);
  assert.match(gradeLanding(gentle({ driftKt: 10 })).feedback, /^Sliding right at 10 kt/);
  const bounced = gradeLanding(gentle({ bounces: 2 }));
  assert.equal(bounced.score, 80);
  assert.match(bounced.feedback, /^Bounced twice/);
});

test('a crosswind widens what bank and drift are allowed, and is praised when held', () => {
  const still = landingDeductions(gentle({ bankDeg: 6, driftKt: 5 }));
  const windy = landingDeductions(gentle({ bankDeg: 6, driftKt: 5, crosswindKt: 12 }));
  const cost = deductions => deductions.reduce((sum, deduction) => sum + deduction.points, 0);
  assert.ok(cost(windy) < cost(still));
  assert.match(gradeLanding(gentle({ crosswindKt: -9 })).feedback, /9 kt crosswind/);
});

test('a crash is an F with score 0 and advice that fits the cause', () => {
  const crash = gradeLanding(gentle({ sinkFpm: 1100, crashed: true, crashReason: 'Hard landing: the floats collapsed.' }));
  assert.equal(crash.grade, 'F');
  assert.equal(crash.score, 0);
  assert.equal(crash.title, 'Crashed');
  assert.match(crash.feedback, /^Crashed: Hard landing: the floats collapsed\. Start the flare earlier/);
  const wing = gradeLanding(gentle({ bankDeg: 30, crashed: true, crashReason: 'A wingtip hit the water.' }));
  assert.match(wing.feedback, /Level the wings/);
});

test('the note on the screen says what happened, short, without the advice (the logbook keeps that)', () => {
  assert.equal(gradeLanding(gentle()).note, '100 ft/min, nose 5° up.');
  assert.equal(gradeLanding(gentle({ sinkFpm: 520 })).note, 'Firm: 520 ft/min.');
  assert.equal(gradeLanding(gentle({ pitchDeg: -3 })).note, 'Nose-down touchdown (-3°): the float bows can dig in.');
  assert.equal(gradeLanding(gentle({ bounces: 2 })).note, 'Bounced twice.');
  // a crosswind held is praised in the logbook only
  const windy = gradeLanding(gentle({ crosswindKt: -9 }));
  assert.match(windy.feedback, /9 kt crosswind/);
  assert.equal(windy.note, '100 ft/min, nose 5° up.');
  // every note with its grade fits the compact toast: no longer than the longest toast the HUD is checked with
  for (const facts of [gentle({ pitchDeg: -3, sinkFpm: 700, bankDeg: 20 }), gentle({ driftKt: -14 }), gentle({ speedKt: 99 })]) {
    const result = gradeLanding(facts);
    const line = result.title + ' · ' + result.grade + ' ' + result.score + ' · ' + result.note;
    assert.ok(line.length <= 80, line);
  }
});

test('the result keeps the facts it was given', () => {
  const result = gradeLanding(gentle({ x: 10, z: -20 }));
  assert.equal(result.x, 10);
  assert.equal(result.sinkFpm, 100);
});
