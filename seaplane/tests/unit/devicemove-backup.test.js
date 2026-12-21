// Moving the progress to another device (ARCHITECTURE 4.27): replacing the progress with a backup, and Undo
// (backup-model.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { BACKUP_KEY, BACKUP_VERSION } from '../../js/features/devicemove/config.js';
import {
  backupRecord, importKeys, presentKeys, readBackup, replaceKeys, storedBackup, undoImport,
} from '../../js/features/devicemove/backup-model.js';
import { movedKeys } from '../../js/features/devicemove/payload-model.js';
import { loadClassicScripts } from './helpers/load-classic.js';
import { heavySave, lightSave } from './helpers/heavy-save.js';

const { createStore } = loadClassicScripts('js/api/store.js');
const MOVED = movedKeys();
const AT = Date.UTC(2026, 11, 21, 9);

/** A store on a fake localStorage. failOn(key) -> true makes the write of that key fail (a full or blocked storage). */
function fakeStore(initial = {}, failOn = () => false) {
  const data = new Map(Object.entries(initial).map(([key, value]) => ['ff.' + key, JSON.stringify(value)]));
  const storage = {
    getItem: key => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => {
      if (failOn(key.slice(3))) throw new Error('QuotaExceededError');
      data.set(key, String(value));
    },
    removeItem: key => data.delete(key),
  };
  const store = createStore(() => storage);
  store.all = () => Object.fromEntries([...data].map(([key, value]) => [key.slice(3), JSON.parse(value)]));
  return store;
}

const DEVICE = { q: 'low', ctl: 'tilt', snd: false, 'set.textSize': 'medium', session: { v: 1, camera: 2, mapBig: true }, mapr: 1200 };

test('an import replaces the moved keys, keeps what was there as the backup, and leaves the device its own', () => {
  const here = Object.assign({}, lightSave(), { 'set.wind': 'easy', 'set.trim': 'manual' }, DEVICE);
  const incoming = heavySave();
  const store = fakeStore(here);
  assert.deepEqual(importKeys(store, MOVED, incoming, AT), { ok: true, backupAt: AT });
  const after = store.all();
  for (const key of Object.keys(incoming)) assert.deepEqual(after[key], incoming[key], key);
  assert.ok(!('set.trim' in after), 'a moved key the import does not hold is removed: replaced, not merged');
  for (const key of Object.keys(DEVICE)) assert.deepEqual(after[key], DEVICE[key], `${key} is the device's`);
  assert.deepEqual(after[BACKUP_KEY], {
    v: BACKUP_VERSION, at: AT, keys: Object.assign({}, lightSave(), { 'set.wind': 'easy', 'set.trim': 'manual' }),
  });
  assert.deepEqual(storedBackup(store).at, AT);
});

test('undo puts back exactly what was there, removes the backup, and leaves the device its own', () => {
  const here = Object.assign({}, lightSave(), { 'set.wind': 'easy' }, DEVICE);
  const store = fakeStore(here);
  importKeys(store, MOVED, heavySave(), AT);
  assert.deepEqual(undoImport(store, MOVED), { ok: true });
  assert.deepEqual(store.all(), here);
  assert.equal(storedBackup(store), null);
  assert.deepEqual(undoImport(store, MOVED), { ok: false, reason: 'none' }, 'once only');
});

test('an import onto a device with nothing saved, and its undo back to nothing', () => {
  const store = fakeStore(DEVICE);
  assert.equal(importKeys(store, MOVED, lightSave(), AT).ok, true);
  assert.deepEqual(store.all()[BACKUP_KEY], { v: BACKUP_VERSION, at: AT, keys: {} });
  assert.equal(undoImport(store, MOVED).ok, true);
  assert.deepEqual(store.all(), DEVICE);
});

test('when the backup cannot be saved the import stops and nothing changes', () => {
  const here = Object.assign({}, lightSave(), DEVICE);
  const store = fakeStore(here, key => key === BACKUP_KEY);
  assert.deepEqual(importKeys(store, MOVED, heavySave(), AT), { ok: false, reason: 'backup' });
  assert.deepEqual(store.all(), here);
});

test('when a key cannot be saved part way everything is put back, the earlier backup too', () => {
  const earlier = backupRecord({ career: { v: 1, sites: {} } }, AT - 5000);
  const here = Object.assign({}, lightSave(), { 'set.wind': 'easy', [BACKUP_KEY]: earlier }, DEVICE);
  let armed = true;
  const store = fakeStore(here, key => armed && key === 'landmarks');
  assert.deepEqual(importKeys(store, MOVED, heavySave(), AT), { ok: false, reason: 'write' });
  armed = false;
  assert.deepEqual(store.all(), here, 'as before, with the backup of the import before this one');
  // with no earlier backup none is left behind
  let armedAgain = true;
  const fresh = fakeStore(lightSave(), key => armedAgain && key === 'landmarks');
  assert.equal(importKeys(fresh, MOVED, heavySave(), AT).ok, false);
  armedAgain = false;
  assert.deepEqual(fresh.all(), lightSave());
});

test('an undo that cannot be saved keeps the imported progress and the backup', () => {
  const here = Object.assign({}, heavySave(), DEVICE);
  let armed = false;
  const store = fakeStore(here, key => armed && key === 'flightlog');
  importKeys(store, MOVED, lightSave(), AT);
  const imported = store.all();
  armed = true;
  assert.deepEqual(undoImport(store, MOVED), { ok: false, reason: 'write' });
  armed = false;
  assert.deepEqual(store.all(), imported);
  assert.equal(undoImport(store, MOVED).ok, true, 'and works once the storage takes writes again');
  assert.deepEqual(store.all(), here);
});

test('a second import keeps the backup of the progress it replaced: one level', () => {
  const store = fakeStore(lightSave());
  importKeys(store, MOVED, heavySave(), AT);
  importKeys(store, MOVED, lightSave(), AT + 1000);
  assert.equal(storedBackup(store).at, AT + 1000);
  assert.deepEqual(storedBackup(store).keys, heavySave());
});

test('a locked store (a reload is on its way) saves nothing: the import says so', () => {
  const store = fakeStore(lightSave());
  store.lock();
  assert.deepEqual(importKeys(store, MOVED, heavySave(), AT), { ok: false, reason: 'backup' });
  assert.deepEqual(store.all(), lightSave());
});

test('the small parts: what is present, a backup read back, keys replaced', () => {
  const store = fakeStore({ career: { v: 1 }, 'best.rings': 70, q: 'low', 'set.wind': null });
  assert.deepEqual(presentKeys(store, MOVED), { career: { v: 1 }, 'best.rings': 70, 'set.wind': null }, 'whatever is saved, as it is');
  assert.deepEqual(readBackup(backupRecord({ career: { v: 1 } }, AT)), { at: AT, keys: { career: { v: 1 } } });
  for (const bad of [null, undefined, 'x', [], {}, { v: BACKUP_VERSION }, { v: BACKUP_VERSION + 1, at: AT, keys: {} }, { v: BACKUP_VERSION, keys: [] }]) {
    assert.equal(readBackup(bad), null, JSON.stringify(bad));
  }
  assert.equal(readBackup({ v: BACKUP_VERSION, at: 'x', keys: {} }).at, 0);
  assert.equal(replaceKeys(store, MOVED, { landmarks: { v: 1, found: {} } }), true);
  assert.deepEqual(store.all(), { landmarks: { v: 1, found: {} }, q: 'low' });
});
