import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

loadClassicScripts('js/core/rewind-history.js');
const { createRewindHistory } = globalThis;

/** A history of `capacity` slots { value }, filled with pushes at the given times (value = time). */
function historyWith(capacity, times) {
  const history = createRewindHistory(capacity, () => ({ value: null }));
  for (const time of times) history.push(time).value = time;
  return history;
}

function contents(history) {
  const out = [];
  for (let i = 0; i < history.size(); i++) out.push([history.timeAt(i), history.slotAt(i).value]);
  return out;
}

test('starts empty; push hands out a slot to fill and keeps entries oldest first', () => {
  const history = historyWith(4, []);
  assert.equal(history.size(), 0);
  assert.equal(history.indexAtOrBefore(10), -1);
  history.push(0).value = 'a';
  history.push(0.5).value = 'b';
  assert.equal(history.size(), 2);
  assert.deepEqual(contents(history), [[0, 'a'], [0.5, 'b']]);
});

test('when full, a push reuses the oldest slot', () => {
  const history = historyWith(3, [0, 1, 2]);
  const first = history.slotAt(0);
  const reused = history.push(3);
  assert.equal(reused, first, 'the same object: nothing is allocated');
  reused.value = 3;
  assert.deepEqual(contents(history), [[1, 1], [2, 2], [3, 3]]);
  history.push(4).value = 4;
  history.push(5).value = 5;
  assert.deepEqual(contents(history), [[3, 3], [4, 4], [5, 5]]);
});

test('allocates only at creation: every slot comes from makeSlot once', () => {
  let made = 0;
  const history = createRewindHistory(5, () => ({ n: made++ }));
  for (let t = 0; t < 40; t++) history.push(t);
  assert.equal(made, 5);
});

test('indexAtOrBefore finds the newest entry not later than the time', () => {
  const history = historyWith(10, [0, 0.5, 1, 1.5, 2]);
  assert.equal(history.indexAtOrBefore(1.2), 2);
  assert.equal(history.indexAtOrBefore(1), 2);
  assert.equal(history.indexAtOrBefore(99), 4);
});

test('indexAtOrBefore falls back to the oldest entry when the flight is shorter', () => {
  const history = historyWith(10, [4, 4.5, 5]);
  assert.equal(history.indexAtOrBefore(-25), 0);
  assert.equal(history.indexAtOrBefore(3.9), 0);
});

test('indexAtOrBefore works across the wrap of the ring', () => {
  const history = historyWith(4, [0, 1, 2, 3, 4, 5, 6]); // holds 3..6
  assert.equal(history.timeAt(history.indexAtOrBefore(4.5)), 4);
  assert.equal(history.timeAt(history.indexAtOrBefore(0)), 3);
  assert.equal(history.timeAt(history.indexAtOrBefore(6)), 6);
});

test('dropAfter forgets the newer entries; pushing continues from there', () => {
  const history = historyWith(4, [0, 1, 2, 3, 4, 5]); // holds 2..5
  history.dropAfter(1); // keeps 2, 3
  assert.deepEqual(contents(history), [[2, 2], [3, 3]]);
  history.push(3.5).value = 'again';
  assert.deepEqual(contents(history), [[2, 2], [3, 3], [3.5, 'again']]);
  history.dropAfter(-1);
  assert.equal(history.size(), 0);
});

test('dropAfter the newest entry keeps everything', () => {
  const history = historyWith(4, [0, 1, 2]);
  history.dropAfter(2);
  assert.equal(history.size(), 3);
});

test('clear forgets everything', () => {
  const history = historyWith(4, [0, 1, 2]);
  history.clear();
  assert.equal(history.size(), 0);
  history.push(7).value = 7;
  assert.deepEqual(contents(history), [[7, 7]]);
});
