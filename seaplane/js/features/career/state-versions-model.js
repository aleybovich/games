// Versions of the work game's state for "Rewind 30 s" (ARCHITECTURE 4.6 *Rewind*, 4.18 *A rewind takes the whole
// world back*). The journey (work-model.js: money, the job, the hangar, the events, Coast Air with its captains, their
// legs, the claims and the losses) is one object of plain data that many small rules change in place, and it changes
// seldom: when a job is taken or paid, a captain ends a leg, something is bought. So the rewind history does not copy
// it twice a second. It keeps **versions**: a frozen deep copy made only when the state is no longer the same as the
// last one (a walk over the state that makes no object), and every snapshot of the history holds a reference to the
// version of its moment. The few numbers that move all the time (the played-time clock, a timer that runs down) are
// left out of the comparison (`skip`) and kept with each snapshot as plain numbers (`readPaths`, `writePaths`).
// Because the whole state is compared, no change can be missed: a rule added later goes back with a rewind without
// knowing of it.
// **An object the game has frozen is a value** (`isValue`: frozen, and so is every object in it): it can never
// change, so a version holds the very same object, the state restored from the version holds it again, and the
// comparison ends at it with one look (`a === b`). A part of the journey that is written once and read many times
// (the weather a card was drawn in) is frozen by its model for this: comparing it reads none of its numbers.
// Pure: no DOM, no sim.

function isObject(value) {
  return value !== null && typeof value === 'object';
}

function sameList(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!sameState(a[i], b[i], undefined)) return false;
  return true;
}

function countKeys(object) {
  let n = 0;
  for (const key in object) if (key !== undefined) n++;
  return n;
}

function sameFields(a, b, skip) {
  let n = 0;
  for (const key in a) {
    n++;
    if (!(key in b)) return false;
    const rule = skip ? skip[key] : undefined;
    if (rule !== true && !sameState(a[key], b[key], rule)) return false;
  }
  return n === countKeys(b);
}

/**
 * Are two states of plain data (objects, arrays, numbers, strings, booleans, null, undefined) the same, field by
 * field? skip: the fields left out, as a tree of the same shape with `true` at each ({ company: { clockS: true } });
 * a field left out must still be there on both sides. Makes no object and no array (the engine boxes a number
 * that is not a small integer as the walk reads it: 12 bytes, short-lived).
 */
export function sameState(a, b, skip) {
  if (a === b) return true;
  if (!isObject(a) || !isObject(b)) return a !== a && b !== b; // NaN is the same as NaN
  const list = Array.isArray(a);
  if (list !== Array.isArray(b)) return false;
  return list ? sameList(a, b) : sameFields(a, b, skip);
}

/** Is this a value: not an object, or an object that is frozen with only values in it (so nothing of it can change)? */
export function isValue(value) {
  if (!isObject(value)) return true;
  if (!Object.isFrozen(value)) return false;
  for (const key in value) if (!isValue(value[key])) return false;
  return true;
}

/**
 * A deep copy of a state of plain data; a field that is undefined stays a field. values (a WeakSet, or none): the
 * objects that are values of the game's own (isValue): they are not copied.
 */
export function copyState(value, values) {
  if (!isObject(value) || (values && values.has(value))) return value;
  if (Array.isArray(value)) return value.map(item => copyState(item, values));
  const out = {};
  for (const key in value) out[key] = copyState(value[key], values);
  return out;
}

/** A frozen deep copy; a value of the game's own is taken as it is, and noted in `values`. */
function frozenCopy(value, values) {
  if (!isObject(value)) return value;
  if (isValue(value)) {
    values.add(value);
    return value;
  }
  const out = Array.isArray(value) ? value.map(item => frozenCopy(item, values)) : {};
  if (!Array.isArray(value)) for (const key in value) out[key] = frozenCopy(value[key], values);
  return Object.freeze(out);
}

/** The skip tree of a list of paths ([['company', 'clockS'], ['where']] -> { company: { clockS: true }, where: true }). */
export function skipTree(paths) {
  const tree = {};
  for (const path of paths) {
    let at = tree;
    for (let i = 0; i < path.length - 1; i++) {
      if (!isObject(at[path[i]])) at[path[i]] = {};
      at = at[path[i]];
    }
    at[path[path.length - 1]] = true;
  }
  return tree;
}

function valueAt(state, path) {
  let at = state;
  for (let i = 0; i < path.length; i++) {
    if (!isObject(at)) return NaN;
    at = at[path[i]];
  }
  return typeof at === 'number' ? at : NaN;
}

/** Reads the numbers at `paths` of `state` into `out` (an array of that length); NaN where there is none now. */
export function readPaths(state, paths, out) {
  for (let i = 0; i < paths.length; i++) out[i] = valueAt(state, paths[i]);
  return out;
}

function setAt(state, path, value) {
  let at = state;
  for (let i = 0; i < path.length - 1; i++) {
    at = at[path[i]];
    if (!isObject(at)) return;
  }
  const key = path[path.length - 1];
  if (typeof at[key] === 'number') at[key] = value;
}

/** Writes the numbers read by readPaths back into `state`, each where the state has a number there now. */
export function writePaths(state, paths, values) {
  for (let i = 0; i < paths.length; i++) if (values[i] === values[i]) setAt(state, paths[i], values[i]);
}

/**
 * Makes `into` the state of `version`: every field of its own replaced by a deep copy (the object itself stays).
 * values: as copyState's.
 */
export function restoreInto(into, version, values) {
  for (const key of Object.keys(into)) if (!(key in version)) delete into[key];
  for (const key in version) into[key] = copyState(version[key], values);
  return into;
}

/**
 * createVersions(skip) -> { take(state) -> version, restore(into, version), adopt(version), forget(), made() }
 *   take(state)     the version of the state as it is now: frozen, and the same object as long as the state stays the
 *                   same but for the fields left out (skip, as sameState's)
 *   restore(into, version)  makes `into` that version again (restoreInto; the game's own values are not copied), and
 *                   the next take compares with it
 *   adopt(version)  the state was made this version again by the caller: the next take compares with it
 *   forget()        the next take makes a new version whatever the state
 *   made()          how many versions were made (a measure of how often the state changes)
 */
export function createVersions(skip) {
  let last = null;
  let made = 0;
  /** The game's own values (isValue) that a version took as they are. */
  const values = new WeakSet();

  function take(state) {
    if (last !== null && sameState(state, last, skip)) return last;
    last = frozenCopy(state, values);
    made++;
    return last;
  }

  function restore(into, version) {
    restoreInto(into, version, values);
    last = version;
    return into;
  }

  return {
    take,
    restore,
    adopt(version) {
      last = version;
    },
    forget() {
      last = null;
    },
    made: () => made,
  };
}
