// Personal bests in sim.store (the pure part is records-model.js).
import { COMMON } from '../config.js';
import { offerRecord, readRecords } from './records-model.js';

/** The best saved for a mission, or undefined. */
export function bestOf(sim, id) {
  return readRecords(sim.store.get(COMMON.STORE_KEY, null)).best[id];
}

/** Saves `value` when it beats the best. Returns { isNew, best }. */
export function recordResult(sim, id, value, higherIsBetter) {
  const records = readRecords(sim.store.get(COMMON.STORE_KEY, null));
  const offer = offerRecord(records, id, value, higherIsBetter);
  if (offer.isNew) sim.store.set(COMMON.STORE_KEY, offer.records);
  return { isNew: offer.isNew, best: offer.best };
}
