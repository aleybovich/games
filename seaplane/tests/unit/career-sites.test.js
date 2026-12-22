// Work mode: the saved discoveries (js/features/career/sites-model.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { SAVE_VERSION } from '../../js/features/career/config.js';
import {
  createSites, discoveredCount, discoveredIds, isDiscovered, markDiscovered, restoreSites, serializeSites,
} from '../../js/features/career/sites-model.js';

test('a fresh state has nothing discovered', () => {
  const state = createSites();
  assert.equal(state.v, SAVE_VERSION);
  assert.deepEqual(discoveredIds(state), []);
  assert.equal(isDiscovered(state, '1,-1'), false);
});

test('a cabin is discovered once; the order found is kept', () => {
  const state = createSites();
  assert.equal(markDiscovered(state, '2,0', 2000), true);
  assert.equal(markDiscovered(state, '1,-1', 1000), true);
  assert.equal(markDiscovered(state, '2,0', 3000), false, 'not twice');
  assert.equal(markDiscovered(state, 'not an id', 4000), false);
  assert.equal(state.sites['2,0'].discoveredAt, 2000, 'the first time counts');
  assert.deepEqual(discoveredIds(state), ['1,-1', '2,0'], 'oldest first');
  assert.equal(discoveredCount(state), 2);
  assert.equal(isDiscovered(state, '2,0'), true);
});

test('saving and restoring keeps the discoveries (JSON round trip)', () => {
  const state = createSites();
  markDiscovered(state, '1,-1', 1000);
  markDiscovered(state, '-3,-1', 1500);
  const saved = JSON.parse(JSON.stringify(serializeSites(state)));
  const back = restoreSites(saved);
  assert.deepEqual(back, state);
  saved.sites['1,-1'].discoveredAt = 0;
  assert.equal(state.sites['1,-1'].discoveredAt, 1000, 'the saved copy is not the live state');
});

test('missing, damaged or foreign data restores as far as it can', () => {
  for (const bad of [null, undefined, 'text', 42, [], { v: 1, sites: 'x' }, { v: 1, sites: [] }]) {
    assert.deepEqual(discoveredIds(restoreSites(bad)), [], JSON.stringify(bad));
  }
  const state = restoreSites({
    v: 1,
    sites: {
      '1,-1': { discovered: true, discoveredAt: 5 },
      '2,0': { discovered: true },
      '3,3': { discovered: false },
      'nonsense': { discovered: true, discoveredAt: 1 },
      '4,4': 'yes',
    },
  });
  assert.deepEqual(discoveredIds(state), ['2,0', '1,-1'], 'a missing time reads as 0');
  assert.equal(state.sites['2,0'].discoveredAt, 0);
  assert.deepEqual(Object.keys(state.sites).sort(), ['1,-1', '2,0', '3,3'], 'a site not yet discovered is kept, junk is not');
  assert.equal(isDiscovered(state, '3,3'), false);
  assert.equal(markDiscovered(state, '3,3', 7), true, 'and can be discovered later');
});

test('what later pieces saved is kept: unknown fields of the object and of a site', () => {
  const state = restoreSites({
    v: 3,
    company: { money: 1200 },
    sites: { '1,-1': { discovered: true, discoveredAt: 9, tier: 2, prosperity: 14 } },
  });
  assert.equal(state.v, SAVE_VERSION);
  assert.deepEqual(state.company, { money: 1200 });
  assert.equal(state.sites['1,-1'].tier, 2);
  assert.equal(serializeSites(state).sites['1,-1'].prosperity, 14);
});

test('a discovery is taken back (a rewind to before it): not discovered, and it can be discovered again', async () => {
  const { createSites, isDiscovered, markDiscovered, undiscover } = await import('../../js/features/career/sites-model.js');
  const state = createSites();
  assert.equal(markDiscovered(state, '2,0', 1000), true);
  assert.equal(markDiscovered(state, '1,-1', 2000), true);
  assert.equal(undiscover(state, '1,-1'), true);
  assert.deepEqual([isDiscovered(state, '1,-1'), isDiscovered(state, '2,0'), Object.keys(state.sites)], [false, true, ['2,0']]);
  assert.equal(undiscover(state, '1,-1'), false, 'not discovered: nothing to take back');
  assert.equal(markDiscovered(state, '1,-1', 3000), true, 'discovered again');
});
