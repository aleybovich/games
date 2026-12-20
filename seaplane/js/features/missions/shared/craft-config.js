// The missions' numbers for the aircraft that is flown. RESCUE (config.js) has them for the standard airframe; a
// bigger type has its floats further apart and longer, its door further aft and its engines elsewhere
// (sim.aircraft.shape(), js/api/airframes.js `people`). craftConfig gives RESCUE with those numbers in their place,
// the same object every time for the same airframe; for the standard airframe it is RESCUE itself. Pure.
import { RESCUE } from '../config.js';

/** The airframe RESCUE's own numbers describe. */
export const STANDARD_AIRFRAME = 'beaver';

/** RESCUE's keys by the airframe's own names for them. */
const KEYS = Object.freeze({
  floatXM: 'FLOAT_X_M', floatDeckYM: 'FLOAT_DECK_Y_M', floatForeZM: 'FLOAT_FORE_Z_M', floatAftZM: 'FLOAT_AFT_Z_M',
  doorZM: 'DOOR_Z_M', cabinXM: 'CABIN_X_M', cabinFloorUpM: 'CABIN_FLOOR_UP_M',
  cleatXM: 'LINE_CLEAT_X_M', cleatForeZM: 'LINE_CLEAT_FORE_Z_M', cleatAftZM: 'LINE_CLEAT_AFT_Z_M',
  floatHalfWidthM: 'FLOAT_HALF_WIDTH_M', spreaderForeZM: 'SPREADER_FORE_Z_M', spreaderAftZM: 'SPREADER_AFT_Z_M',
  engineZM: 'ENGINE_Z_M', fuelZM: 'FILLER_Z_M',
});

const made = new Map();

/** RESCUE for an airframe's people numbers ({ floatXM, doorZM, ... }; a number left out stays RESCUE's). */
export function configFor(people) {
  const cfg = Object.assign({}, RESCUE);
  for (const name of Object.keys(KEYS)) if (Number.isFinite(people[name])) cfg[KEYS[name]] = people[name];
  // a boat lies alongside as far outboard of the float as it does at the standard one, abeam of the door as there
  const wider = (cfg.FLOAT_X_M - RESCUE.FLOAT_X_M) + (cfg.FLOAT_HALF_WIDTH_M - RESCUE.FLOAT_HALF_WIDTH_M);
  cfg.SKIFF_DOCK_X_M = RESCUE.SKIFF_DOCK_X_M + wider;
  cfg.SKIFF_CLEAR_X_M = RESCUE.SKIFF_CLEAR_X_M + wider;
  cfg.SKIFF_DOCK_Z_M = RESCUE.SKIFF_DOCK_Z_M + (cfg.DOOR_Z_M - RESCUE.DOOR_Z_M);
  // a wider float's middle line lies that much further from a deck its side is against: a step across is as far
  // from side to boards as at the standard one
  cfg.FLOAT_WIDER_M = cfg.FLOAT_HALF_WIDTH_M - RESCUE.FLOAT_HALF_WIDTH_M;
  cfg.STEP_REACH_M = RESCUE.STEP_REACH_M + cfg.FLOAT_WIDER_M;
  return Object.freeze(cfg);
}

/**
 * The missions' numbers for an airframe. shape: sim.aircraft.shape() ({ id, people }), or nothing (a core without
 * airframes, a test's stand-in): the standard one.
 */
export function craftConfig(shape) {
  if (!shape || !shape.people || shape.id === STANDARD_AIRFRAME) return RESCUE;
  if (!made.has(shape.id)) made.set(shape.id, configFor(shape.people));
  return made.get(shape.id);
}

/** The numbers for the aircraft `sim` flies now. */
export function craftConfigOf(sim) {
  return craftConfig(sim.aircraft && typeof sim.aircraft.shape === 'function' ? sim.aircraft.shape() : null);
}
