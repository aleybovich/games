// How hard the game hits back. One place for the numbers that decide how long a fight lasts. Pure.
import { clamp } from './rng.js';
import { rankOf } from './equipment.js';

/** Difficulty settings: `hurt` scales damage the player takes, `aim` the enemies' accuracy, `packs` how many come. */
export const DIFFICULTIES = {
  relaxed: { name: 'Relaxed', hurt: 0.55, aim: 0.6, packs: 0.7 },
  standard: { name: 'Standard', hurt: 0.8, aim: 1, packs: 1 },
  veteran: { name: 'Veteran', hurt: 1.15, aim: 1.4, packs: 1.3 },
};
export const difficultyOf = settings => DIFFICULTIES[settings && settings.difficulty] || DIFFICULTIES.standard;

export const SHIELD_REST_SECONDS = 2.5;   // shields recharge at full rate after this long without a hit
export const SHIELD_TRICKLE = 0.3;        // and at this share of the rate while under fire

/** Shield points regained this frame. */
export function shieldRegen(regenPerSecond, sinceHit, dt) {
  return regenPerSecond * (sinceHit > SHIELD_REST_SECONDS ? 1 : SHIELD_TRICKLE) * dt;
}

/**
 * How much trouble the player can be expected to handle, 0 (first day) to 1 (ace in a fitted ship).
 * Grows with combat rank and with the hardware bought.
 */
export function threatLevel(career) {
  const rank = rankOf(career.kills);                     // 0..8
  const kit = Object.keys(career.up).length + (career.laser !== 'pulse' ? 2 : 0);
  return clamp(rank * 0.1 + kit * 0.045 + career.gal * 0.12, 0, 1);
}

/**
 * How many pirates jump the player: at least 1, more with lane danger (0..1), the player's threat level
 * and the difficulty's `packs`. A rookie in a safe system meets one at a time.
 */
export function pirateCount(danger, threat, packs, roll) {
  const most = 1 + danger * 1.6 + threat * 2.4;
  return clamp(Math.floor(1 + roll * (most - 1) * packs + 0.35 * threat), 1, 5);
}

/** The chance a pirate attack is led by a heavy ship. */
export const heavyChance = (threat, galaxyIndex) => clamp(0.05 + threat * 0.35 + galaxyIndex * 0.05, 0, 0.7);

/**
 * How far an enemy's shot strays, in radians (1 sigma-ish). Rookie pilots spray; aces and aliens do not.
 * `skill` 0..1 is the pilot's own, `aim` the difficulty's.
 */
export function aimError(skill, aim) {
  return clamp((0.05 - skill * 0.038) / aim, 0.004, 0.09);
}
