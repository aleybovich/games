// A freight job's load as the dock hands carry it (js/features/career/cargo-model.js): which jobs have one, how
// many pieces of what kind, and the words to the pilot while it goes aboard or comes out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CARGO_MODE, DEFAULT_KINDS, GOODS_KINDS, PIECES_MAX, PIECES_MIN, cargoLoad, cargoWords, isFreight } from '../../js/features/career/cargo-model.js';
import { KIND_GOODS, OUTPOST_GOODS, SPECIAL_GOODS, SUPPLY_GOODS } from '../../js/features/career/config.js';
import { PIECES } from '../../js/features/missions/cargo/stack-model.js';

test('freight: a supply job with a load; not people, not a water bomber', () => {
  assert.equal(isFreight({ kind: 'supply', kg: 230 }), true);
  assert.equal(isFreight({ kind: 'supply', kg: 120, skill: { kind: 'supplyrun' } }), true);
  assert.equal(isFreight({ kind: 'supply', kg: 0, skill: { kind: 'bomber' } }), false);
  assert.equal(isFreight({ kind: 'passengers', kg: 170 }), false);
  assert.equal(isFreight(null), false);
});

test('the pieces: one for about 50 kg, between 3 and 10', () => {
  assert.equal(cargoLoad({ goods: 'Hardware', kg: 60 }).count, PIECES_MIN);
  assert.equal(cargoLoad({ goods: 'Hardware', kg: 230 }).count, 5);
  assert.equal(cargoLoad({ goods: 'Hardware', kg: 400 }).count, 8);
  assert.equal(cargoLoad({ goods: 'Hardware', kg: 950 }).count, PIECES_MAX);
});

test('every good the boards offer is packed in pieces the missions feature draws', () => {
  const goods = new Set([...SUPPLY_GOODS, ...SPECIAL_GOODS, ...OUTPOST_GOODS, ...Object.values(KIND_GOODS).flat()]);
  for (const name of goods) {
    assert.ok(GOODS_KINDS[name], name + ' has its pieces');
    for (const kind of GOODS_KINDS[name]) assert.ok(PIECES[kind], name + ': ' + kind);
  }
  assert.deepEqual(cargoLoad({ goods: 'Something new', kg: 100 }).kinds, DEFAULT_KINDS);
  assert.deepEqual(cargoLoad({ goods: 'Propane', kg: 100 }).kinds, ['bottle']);
});

const LOADING = { mode: CARGO_MODE.LOAD, started: true, done: false, moved: 2, count: 6, landing: null, alongside: true, stuck: false, near: true, dockName: 'Home dock' };

test('the words: hold still while it goes on or comes off, counted', () => {
  assert.equal(cargoWords(LOADING), 'Hold still: loading, 2 of 6 aboard');
  assert.equal(cargoWords({ ...LOADING, mode: CARGO_MODE.UNLOAD }), 'Hold still: unloading, 2 of 6 out');
});

test('the words: how far the float is from the dock; back to the dock the load waits on', () => {
  assert.equal(cargoWords({ ...LOADING, alongside: false, landing: { ok: false, gapM: 2.4 } }), 'Lay a float against the dock: 2 m to go');
  assert.equal(cargoWords({ ...LOADING, alongside: false, landing: { ok: false, gapM: 0.3 } }), 'Lay a float against the dock: 1 m to go');
  assert.match(cargoWords({ ...LOADING, alongside: false }), /lay a float against the dock: the load is waiting/);
  assert.equal(cargoWords({ ...LOADING, alongside: false, near: false }), 'Go back to Home dock: the load is still on the dock');
  assert.match(cargoWords({ ...LOADING, stuck: true }), /^Bring the float back/);
});

test('the words: nothing before the work begins, nor once it is done; nothing far from an unloading', () => {
  assert.equal(cargoWords({ ...LOADING, started: false }), '');
  assert.equal(cargoWords({ ...LOADING, done: true }), '');
  assert.equal(cargoWords({ ...LOADING, mode: CARGO_MODE.UNLOAD, alongside: false, near: false }), '');
});
