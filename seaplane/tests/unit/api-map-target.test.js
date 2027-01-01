// The navigation target store behind sim.map.setTarget / clearTarget / target (js/api/map-target.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

const api = loadClassicScripts('js/api/map-target.js');

function recorder() {
  const changes = [];
  const store = api.createMapTarget(shown => changes.push(shown ? { ...shown } : null));
  return { store, changes };
}

test('a target set is shown with its label; clearing it shows nothing', () => {
  const { store, changes } = recorder();
  assert.equal(store.current(), null);
  store.set({ x: 100, z: -200, label: 'Kvitnes' });
  assert.deepEqual(store.copy(), { x: 100, y: 0, z: -200, label: 'Kvitnes', owner: 'feature' });
  store.clear();
  assert.equal(store.copy(), null);
  assert.equal(changes.length, 2);
  assert.equal(changes[1], null);
});

test('setting the same target again changes nothing; a move or a new label does', () => {
  const { store, changes } = recorder();
  store.set({ x: 1, y: 2, z: 3 }, 'task');
  store.set({ x: 1, y: 2, z: 3 }, 'task');
  assert.equal(changes.length, 1, 'set every frame, reported once');
  store.set({ x: 1, y: 2, z: 4 }, 'task');
  store.set({ x: 1, y: 2, z: 4, label: 'Gate 2' }, 'task');
  assert.equal(changes.length, 3);
  assert.equal(changes[2].label, 'Gate 2');
});

test('the owner that set its target most recently from nothing is shown; moving does not take over', () => {
  const { store } = recorder();
  store.set({ x: 0, z: 0, label: 'job' }, 'task');
  store.set({ x: 5, z: 5, label: 'spot' }, 'school');
  assert.equal(store.current().owner, 'school');
  store.set({ x: 1, z: 1, label: 'job' }, 'task'); // the task's target moves: the school's stays shown
  assert.equal(store.current().owner, 'school');
  store.clear('school');
  assert.equal(store.current().owner, 'task');
  assert.equal(store.current().x, 1);
  store.clear('nobody'); // clearing an owner that has nothing is harmless
  assert.equal(store.current().owner, 'task');
});

test('set(null) clears that owner; clearAll clears every owner', () => {
  const { store } = recorder();
  store.set({ x: 0, z: 0 }, 'a');
  store.set({ x: 1, z: 1 }, 'b');
  store.set(null, 'b');
  assert.equal(store.current().owner, 'a');
  store.set({ x: 1, z: 1 }, 'b');
  store.clearAll();
  assert.equal(store.current(), null);
});

test('a target needs finite x and z; y and label are optional', () => {
  const { store } = recorder();
  assert.throws(() => store.set({ x: 1 }), TypeError);
  assert.throws(() => store.set({ x: NaN, z: 1 }), TypeError);
  assert.throws(() => store.set(5), TypeError);
  store.set({ x: 1, z: 2, y: 'high', label: 7 });
  assert.deepEqual(store.copy(), { x: 1, y: 0, z: 2, label: '7', owner: 'feature' });
});

test('the target is copied: changing the object passed in later changes nothing', () => {
  const { store } = recorder();
  const point = { x: 1, z: 2 };
  store.set(point);
  point.x = 99;
  assert.equal(store.current().x, 1);
});

test('a target can be of the kind the pilot picked on the map; another kind is the plain one', () => {
  const { store, changes } = recorder();
  store.set({ x: 1, z: 1, label: 'Heron Arm' }, 'task');
  assert.equal('kind' in store.copy(), false);
  store.set({ x: 1, z: 1, label: 'Heron Arm', kind: 'picked' }, 'task');
  assert.equal(store.copy().kind, 'picked');
  assert.equal(changes.length, 2, 'the same place in another colour is a change');
  store.set({ x: 1, z: 1, label: 'Heron Arm', kind: 'nonsense' }, 'task');
  assert.equal('kind' in store.copy(), false);
});
