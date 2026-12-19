// A freight job's load as the dock hands carry it (the missions service's showCargo): which jobs have one, how many
// pieces and of what kind, and what the pilot is asked to do while it goes aboard or comes out. Pure.
import { DOCK_LINE, floatWords } from './float-words-model.js';

/** A load is shown as this many kilograms a piece, never fewer than PIECES_MIN pieces nor more than PIECES_MAX. */
export const CARGO_KG_PER_PIECE = 50;
export const PIECES_MIN = 3;
export const PIECES_MAX = 10;

/** The kinds of piece each good is packed in (the missions feature's: crate, carton, sack, keg, bottle, case, cooler, bundle). */
export const GOODS_KINDS = Object.freeze({
  'Groceries': ['carton', 'crate'],
  'Propane': ['bottle'],
  'Timber': ['bundle'],
  'Hardware': ['crate'],
  'Paint and tools': ['carton', 'case'],
  'Feed and seed': ['sack'],
  'Mail and parcels': ['carton'],
  'Ice and bait': ['cooler'],
  'Fishing gear': ['crate', 'case'],
  'Engine parts': ['crate'],
  'School books': ['carton'],
  'Lamp parts': ['crate', 'case'],
  'Fuel drums': ['keg'],
  'Diesel': ['keg'],
  'Chainsaw parts': ['case'],
  'Wire rope': ['crate'],
  'Instruments': ['case'],
  'Sample cases': ['case'],
  'Survey gear': ['case'],
  'Film equipment': ['case'],
  'Batteries': ['crate'],
  'Radio batteries': ['crate'],
  'Radio parts': ['case', 'carton'],
  'Net floats': ['sack'],
  'Medicine': ['cooler'],
  'A wedding cake': ['carton'],
  'A generator part': ['crate'],
  'Pump spares': ['crate'],
  'Winter stores': ['sack', 'carton'],
  'Provisions': ['sack', 'carton'],
  'Fresh water': ['keg'],
  'Coffee and flour': ['sack', 'carton'],
  'Tinned food': ['carton', 'crate'],
  'Cement': ['sack'],
  'Roofing felt': ['bundle'],
  'Window glass': ['crate'],
});
export const DEFAULT_KINDS = Object.freeze(['crate', 'carton']);

/** The two ways a load goes: on at the job's dock, off at its destination. */
export const CARGO_MODE = Object.freeze({ LOAD: 'load', UNLOAD: 'unload' });

/** Is this a job with freight to carry on and off (a supply job with a load: not a water bomber, not people)? */
export function isFreight(job) {
  return !!job && job.kind === 'supply' && job.kg > 0;
}

/** -> { count, kinds } of the job's load. */
export function cargoLoad(job) {
  const count = Math.min(PIECES_MAX, Math.max(PIECES_MIN, Math.round(job.kg / CARGO_KG_PER_PIECE)));
  const kinds = GOODS_KINDS[job.goods] || DEFAULT_KINDS;
  return { count, kinds: kinds.slice() };
}

/**
 * What the pilot is asked to do about the load now ('' when nothing). facts: { mode, started (the hands may
 * work), done, moved (pieces carried), count, landing ({ ok, gapM } of a float near the deck, or null), alongside,
 * stuck (a hand waits on the float, the deck out of reach), near (the aircraft is by the dock), dockName, line (a line
 * from the dock: float-words-model.js DOCK_LINE, or left out) }.
 */
export function cargoWords(facts) {
  if (!facts.started || facts.done) return '';
  const loading = facts.mode === CARGO_MODE.LOAD;
  const near = facts.near;
  const asked = near ? floatWords(facts, { pulling: 'The dock hands are pulling you in with a line' }) : '';
  if (asked && facts.line && facts.line !== DOCK_LINE.NONE) return asked;
  if (facts.stuck) return 'Bring the float back against the dock: a dock hand is on it';
  if (!near) return loading ? 'Go back to ' + facts.dockName + ': the load is still on the dock' : '';
  if (!facts.alongside) {
    if (asked) return asked;
    return loading ? 'Taxi up and lay a float against the dock: the load is waiting' : 'Lay a float against the dock';
  }
  return loading
    ? 'Hold still: loading, ' + facts.moved + ' of ' + facts.count + ' aboard'
    : 'Hold still: unloading, ' + facts.moved + ' of ' + facts.count + ' out';
}
