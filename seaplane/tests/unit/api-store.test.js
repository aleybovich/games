import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

const { createStore } = loadClassicScripts('js/api/store.js');

function fakeStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: key => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: key => data.delete(key),
  };
}

test('values round-trip as JSON under the ff. prefix', () => {
  const storage = fakeStorage();
  const store = createStore(() => storage);
  assert.equal(store.set('career', { v: 1, money: 250, cabins: ['a'] }), true);
  assert.equal(storage.data.get('ff.career'), '{"v":1,"money":250,"cabins":["a"]}');
  assert.deepEqual(store.get('career'), { v: 1, money: 250, cabins: ['a'] });
});

test('get() returns the fallback for a missing key and reads keys the old game wrote', () => {
  const store = createStore(() => fakeStorage({ 'ff.q': '"low"', 'ff.snd': 'false' }));
  assert.equal(store.get('nothing', 42), 42);
  assert.equal(store.get('nothing'), undefined);
  assert.equal(store.get('q', 'high'), 'low');
  assert.equal(store.get('snd', true), false);
});

test('get() returns the fallback when the stored text is not JSON', () => {
  const store = createStore(() => fakeStorage({ 'ff.bad': '{oops' }));
  assert.equal(store.get('bad', 'fallback'), 'fallback');
});

test('remove() deletes the entry', () => {
  const storage = fakeStorage({ 'ff.x': '1' });
  const store = createStore(() => storage);
  store.remove('x');
  assert.equal(storage.data.has('ff.x'), false);
  assert.equal(store.get('x', null), null);
});

test('a storage that throws never breaks the caller', () => {
  const store = createStore(() => {
    throw new Error('storage is blocked');
  });
  assert.equal(store.get('k', 'fallback'), 'fallback');
  assert.equal(store.set('k', 1), false);
  assert.doesNotThrow(() => store.remove('k'));
});

test('a full storage makes set() return false', () => {
  const storage = fakeStorage();
  storage.setItem = () => {
    throw new Error('QuotaExceededError');
  };
  const store = createStore(() => storage);
  assert.equal(store.set('k', 1), false);
});

test('a custom prefix is honoured', () => {
  const storage = fakeStorage();
  createStore(() => storage, 'test.').set('k', 1);
  assert.equal(storage.data.get('test.k'), '1');
});
