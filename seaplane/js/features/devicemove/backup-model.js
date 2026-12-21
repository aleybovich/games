// Replacing the progress of this device, with a backup for Undo (ARCHITECTURE 4.27). Pure: the store is passed in
// ({ get(key, fallback), set(key, value) -> saved?, remove(key) }, sim.store).
//
// An import first copies the present values of the moved keys into one record, BACKUP_KEY: { v, at, keys }. Only when
// that is saved are the keys replaced: a moved key the import does not hold is removed (the import replaces, it never
// merges). If a write fails part way, everything is put back as it was. Undo puts the backup's values back the same way.
import { BACKUP_KEY, BACKUP_VERSION } from './config.js';

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** The values the store holds under `moved`: { key: value }, keys with nothing saved left out. */
export function presentKeys(store, moved) {
  const keys = {};
  for (const key of moved) {
    const value = store.get(key, undefined);
    if (value !== undefined) keys[key] = value;
  }
  return keys;
}

/** The backup record of `keys` taken at time `at` (ms since 1970). */
export function backupRecord(keys, at) {
  return { v: BACKUP_VERSION, at, keys };
}

/** A saved backup that can be used: { at, keys }, or null (none, damaged, another version). */
export function readBackup(saved) {
  if (!isPlainObject(saved) || saved.v !== BACKUP_VERSION || !isPlainObject(saved.keys)) return null;
  return { at: Number.isFinite(saved.at) ? saved.at : 0, keys: saved.keys };
}

/** The backup the store holds, or null. */
export function storedBackup(store) {
  return readBackup(store.get(BACKUP_KEY, null));
}

/**
 * Makes the store hold exactly `keys` under `moved`: the others of `moved` are removed first (which makes room), then
 * each value is written. -> true when every write was saved.
 */
export function replaceKeys(store, moved, keys) {
  for (const key of moved) {
    if (!Object.prototype.hasOwnProperty.call(keys, key)) store.remove(key);
  }
  let saved = true;
  for (const key of moved) {
    if (Object.prototype.hasOwnProperty.call(keys, key) && !store.set(key, keys[key])) saved = false;
  }
  return saved;
}

function putBack(store, moved, before, backupBefore) {
  replaceKeys(store, moved, before);
  if (backupBefore === undefined) store.remove(BACKUP_KEY);
  else store.set(BACKUP_KEY, backupBefore);
}

/**
 * Replaces the progress with `incoming` ({ key: value } of an export), keeping what was there as the backup.
 * -> { ok: true, backupAt } or { ok: false, reason }: 'backup' (the backup could not be saved: nothing was changed),
 * 'write' (a key could not be saved: everything was put back, the earlier backup too).
 */
export function importKeys(store, moved, incoming, at) {
  const before = presentKeys(store, moved);
  const backupBefore = store.get(BACKUP_KEY, undefined);
  if (!store.set(BACKUP_KEY, backupRecord(before, at))) return { ok: false, reason: 'backup' };
  if (replaceKeys(store, moved, incoming)) return { ok: true, backupAt: at };
  putBack(store, moved, before, backupBefore);
  return { ok: false, reason: 'write' };
}

/**
 * Undoes the last import: the backup's values come back and the backup is removed.
 * -> { ok: true } or { ok: false, reason }: 'none' (no backup), 'write' (a key could not be saved: the imported
 * progress was put back and the backup is kept).
 */
export function undoImport(store, moved) {
  const backup = storedBackup(store);
  if (!backup) return { ok: false, reason: 'none' };
  const imported = presentKeys(store, moved);
  if (!replaceKeys(store, moved, backup.keys)) {
    replaceKeys(store, moved, imported);
    return { ok: false, reason: 'write' };
  }
  store.remove(BACKUP_KEY);
  return { ok: true };
}
