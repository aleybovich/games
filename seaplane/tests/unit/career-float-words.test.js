// What the pilot is told about a float and a dock where somebody waits for it (js/features/career/float-words-model.js):
// one rule for the mechanic, the passengers, the dock hands and survivors. Never "1 m to go" while a line draws the
// aircraft in, and a way out when it is too far for one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DOCK_LINE, floatWords, lineAtWork, sceneFloat } from '../../js/features/career/float-words-model.js';
import { LINE } from '../../js/features/missions/shared/draw-in-model.js';

const MECHANIC = {
  forWhom: ' for the mechanic',
  coming: 'The mechanic is coming down to throw you a line',
  pulling: 'The mechanic is pulling you in with a line',
  tooFar: 'Too far for his line: press CALL MECHANIC',
};

test('the career says the line\'s states as the missions name them', () => {
  assert.deepEqual({ ...DOCK_LINE }, { ...LINE });
});

test('a float a few metres off: how far to go, for whom', () => {
  const off = { landing: { ok: false, gapM: 2.6 }, alongside: false };
  assert.equal(floatWords(off), 'Lay a float against the dock: 3 m to go');
  assert.equal(floatWords(off, MECHANIC), 'Lay a float against the dock for the mechanic: 3 m to go');
  assert.equal(floatWords({ landing: { ok: false, gapM: 0.3 }, alongside: false }), 'Lay a float against the dock: 1 m to go');
});

test('against the deck, held there, or nothing to go by: nothing to ask', () => {
  assert.equal(floatWords({ landing: { ok: true, gapM: 0.7 }, alongside: false }), '');
  assert.equal(floatWords({ landing: { ok: false, gapM: 1.3 }, alongside: true }), '', 'alongside: riding a little off the fenders');
  assert.equal(floatWords({ landing: null }), '');
  assert.equal(floatWords(null), '');
});

test('while a line comes or draws the aircraft in the pilot is told to hold still, never how far to go', () => {
  const landing = { ok: false, gapM: 1.4 };
  assert.equal(floatWords({ landing, line: DOCK_LINE.COMING }, MECHANIC), 'The mechanic is coming down to throw you a line: hold still');
  assert.equal(floatWords({ landing, line: DOCK_LINE.DRAWING }, MECHANIC), 'The mechanic is pulling you in with a line: hold still');
  assert.match(floatWords({ landing, line: DOCK_LINE.DRAWING }), /pulling you in: hold still$/);
  assert.doesNotMatch(floatWords({ landing, line: DOCK_LINE.COMING }), /to go/);
});

test('too far for a line: the way out, never a gap the pilot cannot close', () => {
  const landing = { ok: false, gapM: 8 };
  assert.equal(floatWords({ landing, line: DOCK_LINE.TOO_FAR }, MECHANIC), MECHANIC.tooFar);
  assert.match(floatWords({ landing, line: DOCK_LINE.TOO_FAR }), /^Too far from the dock for a line: .*engine runs again$/);
});

test('a scene says its state through what it has', () => {
  assert.deepEqual(sceneFloat({}), { landing: null, alongside: false, line: DOCK_LINE.NONE });
  const landing = { ok: false, gapM: 2 };
  assert.deepEqual(
    sceneFloat({ landing: () => landing, alongside: () => true, line: () => DOCK_LINE.DRAWING }),
    { landing, alongside: true, line: DOCK_LINE.DRAWING },
  );
});

test('a line on its way or drawing the aircraft in has the people at the dock speak first', () => {
  assert.equal(lineAtWork(DOCK_LINE.COMING), true);
  assert.equal(lineAtWork(DOCK_LINE.DRAWING), true);
  assert.equal(lineAtWork(DOCK_LINE.TOO_FAR), false);
  assert.equal(lineAtWork(DOCK_LINE.NONE), false);
  assert.equal(lineAtWork(undefined), false);
});
