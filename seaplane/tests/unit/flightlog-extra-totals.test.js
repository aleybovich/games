// Logbook: the totals other features add (extra-totals-model.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createExtraTotals } from '../../js/features/flightlog/extra-totals-model.js';

test('a total is read when listed, in the order added', () => {
  const totals = createExtraTotals();
  let jobs = 2;
  totals.add({ id: 'jobs', label: 'Jobs', value: () => String(jobs) });
  totals.add({ id: 'earned', label: 'Earned', value: () => '$300' });
  assert.deepEqual(totals.list(), [{ id: 'jobs', label: 'Jobs', value: '2' }, { id: 'earned', label: 'Earned', value: '$300' }]);
  jobs = 3;
  assert.equal(totals.list()[0].value, '3');
});

test('a total with nothing to show is left out; a number becomes text', () => {
  const totals = createExtraTotals();
  totals.add({ id: 'none', label: 'None', value: () => null });
  totals.add({ id: 'empty', label: 'Empty', value: () => '' });
  totals.add({ id: 'zero', label: 'Zero', value: () => 0 });
  assert.deepEqual(totals.list(), [{ id: 'zero', label: 'Zero', value: '0' }]);
});

test('adding an id again replaces it; remove takes it out', () => {
  const totals = createExtraTotals();
  const first = totals.add({ id: 'jobs', label: 'Jobs', value: () => '1' });
  const second = totals.add({ id: 'jobs', label: 'Jobs flown', value: () => '2' });
  assert.deepEqual(totals.list(), [{ id: 'jobs', label: 'Jobs flown', value: '2' }]);
  first.remove(); // the replaced one is gone already: nothing happens
  assert.equal(totals.list().length, 1);
  second.remove();
  assert.deepEqual(totals.list(), []);
});

test('bad specs are refused and a provider that throws is left out', () => {
  const totals = createExtraTotals();
  assert.equal(totals.add(null), null);
  assert.equal(totals.add({ id: '', value: () => '1' }), null);
  assert.equal(totals.add({ id: 'x', label: 'X' }), null);
  totals.add({ id: 'bad', value: () => { throw new Error('no'); } });
  totals.add({ id: 'good', value: () => 'ok' });
  assert.deepEqual(totals.list(), [{ id: 'good', label: 'good', value: 'ok' }]);
});
