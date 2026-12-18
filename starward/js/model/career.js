// The saved career: everything that survives closing the game. Pure (storage is passed in).
import { genGalaxy, pickStart } from './galaxy.js';
import { FUEL_TANK_LY, shipStats } from './equipment.js';
import { newWorld, advanceWorld } from './living.js';

export const SAVE_VERSION = 1;
export const SAVE_KEY = 'starward.save.v1';
export const SETTINGS_KEY = 'starward.settings.v1';
export const MAX_CONTRACTS = 4;
const START_CREDITS = 100;
const START_MISSILES = 3;

export function newCareer() {
  const start = pickStart(genGalaxy(0));
  return {
    v: SAVE_VERSION,
    credits: START_CREDITS,
    gal: 0, sys: start, target: null,
    fuel: FUEL_TANK_LY,
    cargo: {},                 // good id -> tonnes
    missiles: START_MISSILES,
    laser: 'pulse', lasers: { pulse: 1 },
    up: {},                    // upgrade id -> 1
    galDrives: 0, shocks: 0,
    kills: 0, legal: 0, day: 1,
    missions: [],
    hull: 100, shield: 100,
    visited: { ['0:' + start]: 1 },
    earned: 0, mined: 0, pods: 0,
    docked: true, tips: 0,
    world: newWorld(genGalaxy(0), 1),   // the living galaxy: see living.js
  };
}

/** A career read from storage, brought up to the current shape; null when there is none or it cannot be used. */
export function reviveCareer(text) {
  if (!text) return null;
  let saved;
  try { saved = JSON.parse(text); } catch (error) { return null; }
  if (!saved || saved.v !== SAVE_VERSION || typeof saved.credits !== 'number') return null;
  // fields added since the first release default to what a new career has
  const fresh = newCareer();
  for (const key of Object.keys(fresh)) if (key !== 'world' && saved[key] === undefined) saved[key] = fresh[key];
  // a save from before the galaxy came alive, or one left in another galaxy: give it the world it stands in
  if (!saved.world || saved.world.gal !== saved.gal || !Array.isArray(saved.world.owner)) saved.world = newWorld(genGalaxy(saved.gal), saved.day);
  else advanceWorld(saved.world, genGalaxy(saved.gal), saved.day);
  return saved;
}

export function loadCareer(storage) {
  try { return reviveCareer(storage.getItem(SAVE_KEY)); } catch (error) { return null; }
}
export function saveCareer(storage, career) {
  if (!career) return;
  try { storage.setItem(SAVE_KEY, JSON.stringify(career)); } catch (error) { /* private mode or full: play on unsaved */ }
}

export const DEFAULT_SETTINGS = { sound: true, music: true, quality: 'high', invert: false, mouse: true, stickRoll: false, touchSide: 'right', aimHelp: true, cockpit: true, difficulty: 'standard', steer: 'normal' };
export function loadSettings(storage) {
  let saved = {};
  try { saved = JSON.parse(storage.getItem(SETTINGS_KEY) || '{}') || {}; } catch (error) { saved = {}; }
  return { ...DEFAULT_SETTINGS, ...saved };
}
export function saveSettings(storage, settings) {
  try { storage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (error) { /* see saveCareer */ }
}

export const cargoUsed = career => Object.values(career.cargo).reduce((sum, tonnes) => sum + tonnes, 0);
export const cargoFree = career => shipStats(career.up).cap - cargoUsed(career);

/** Puts up to `tonnes` of a good in the hold; returns how much fitted. */
export function addCargo(career, goodId, tonnes) {
  const fits = Math.max(0, Math.min(tonnes, cargoFree(career)));
  if (fits > 0) career.cargo[goodId] = (career.cargo[goodId] || 0) + fits;
  return fits;
}
export function removeCargo(career, goodId, tonnes) {
  const have = career.cargo[goodId] || 0;
  const taken = Math.min(have, tonnes);
  if (taken >= have) delete career.cargo[goodId]; else career.cargo[goodId] = have - taken;
  return taken;
}

/**
 * Ejecting in the escape pod: the pod is used up, the cargo and contracts in the hold are gone, the insurer
 * hands over the same ship, repaired, docked where you were last in port.
 */
export function ejectCareer(career) {
  const stats = shipStats(career.up);
  delete career.up.pod;
  career.cargo = {};
  career.missions = career.missions.filter(mission => mission.type === 'bounty');
  career.hull = stats.maxHull;
  career.shield = stats.maxShield;
  career.fuel = Math.max(career.fuel, 2);
  career.docked = true;
  career.pods += 1;
  return career;
}
