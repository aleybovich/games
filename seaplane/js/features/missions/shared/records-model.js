// Personal bests of the missions, as saved in sim.store: { v, best: { <mission id>: number } }.
// Pure: the caller reads and writes the store. Missing, older or damaged data reads as no bests.
import { COMMON } from '../config.js';

/** A clean records object from whatever the store held. */
export function readRecords(raw, cfg = COMMON) {
  const records = { v: cfg.STORE_VERSION, best: {} };
  const best = raw && typeof raw === 'object' ? raw.best : null;
  if (!best || typeof best !== 'object') return records;
  for (const id of Object.keys(best)) {
    if (Number.isFinite(best[id])) records.best[id] = best[id];
  }
  return records;
}

/** Is `value` a new best over `previous` (undefined: no best yet)? */
export function beats(value, previous, higherIsBetter) {
  if (!Number.isFinite(value)) return false;
  if (!Number.isFinite(previous)) return true;
  return higherIsBetter ? value > previous : value < previous;
}

/**
 * Offers a result to the records. Returns { records, isNew, best }: the records to save (the
 * same object when nothing changed), whether it was a new best and the best afterwards.
 */
export function offerRecord(records, id, value, higherIsBetter) {
  const previous = records.best[id];
  if (!beats(value, previous, higherIsBetter)) return { records, isNew: false, best: previous };
  const best = Object.assign({}, records.best, { [id]: value });
  return { records: { v: records.v, best }, isNew: true, best: value };
}
