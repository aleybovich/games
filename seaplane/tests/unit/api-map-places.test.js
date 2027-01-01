// The places on the nav map the pilot can tap (js/api/map-places.js): sources, the pick, what it offers, its end.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

const api = loadClassicScripts('js/api/map-places.js');

function setup() {
  const changes = [];
  const errors = [];
  const store = api.createMapPlaces(change => changes.push(change.id), err => errors.push(err.message));
  const docks = { a: { id: 'a', name: 'Alder Cove', x: 10, z: 20 }, b: { id: 'b', name: 'Birch Cove', x: 500, z: 0 } };
  const offers = { a: { label: 'Navigate here', run: () => {} }, b: { note: 'You are here.' } };
  const source = { list: () => Object.values(docks), offer: place => offers[place.id] || null };
  return { store, changes, errors, docks, offers, source };
}

test('a place is picked by its id and let go; each change is told once', () => {
  const { store, changes, source, docks } = setup();
  store.add(source);
  assert.deepEqual(store.read().map(p => p.id), ['a', 'b']);
  assert.equal(store.pick('a'), true);
  assert.equal(store.pick('a'), true);
  assert.equal(store.picked(), docks.a, "the feature's own object, with its own fields");
  store.pick('b');
  store.pick(null);
  store.pick(null);
  assert.deepEqual(changes, ['a', 'b', null]);
  assert.equal(store.pick('nowhere'), false);
});

test('the offer is the feature\'s; a place with none any more is let go', () => {
  const { store, changes, source, offers } = setup();
  store.add(source);
  assert.equal(store.offer(), null, 'nothing picked');
  store.pick('a');
  assert.equal(store.offer().label, 'Navigate here');
  offers.a = null;
  assert.equal(store.offer(), null);
  assert.equal(store.picked(), null);
  assert.deepEqual(changes, ['a', null]);
});

test('a source that goes takes its pick along; clear (the end of the flight) lets go; a bad source is refused', () => {
  const { store, source } = setup();
  const remove = store.add(source);
  store.pick('b');
  remove();
  assert.equal(store.picked(), null);
  assert.equal(store.read().length, 0);
  store.add(source);
  store.pick('b');
  store.clear();
  assert.equal(store.picked(), null);
  assert.throws(() => store.add({ list: () => [] }), /addPlaces/);
});

test('a list that throws counts as empty, and a place with no position is left out', () => {
  const { store, source, errors, docks } = setup();
  store.add({ list: () => { throw new Error('no docks'); }, offer: () => null });
  store.add(source);
  docks.c = { id: 'c', x: NaN, z: 0 };
  assert.deepEqual(store.read().map(p => p.id), ['a', 'b']);
  assert.deepEqual(errors, ['no docks']);
});
