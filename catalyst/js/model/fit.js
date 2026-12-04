// The lock-and-key check and the environment speed curve. Pure functions.
import { molecule, enzyme } from './catalog.js';

/** Where an enzyme's active site is, relative to the enzyme centre (the cleft faces the camera). */
export const SITE_OFFSET = Object.freeze({ x: 0, y: 0.15, z: 1.15 });

export function sitePosition(enz, out = { x: 0, y: 0, z: 0 }) {
  out.x = enz.pos.x + SITE_OFFSET.x;
  out.y = enz.pos.y + SITE_OFFSET.y;
  out.z = enz.pos.z + SITE_OFFSET.z;
  return out;
}

/**
 * Can molecule `kind` go into enzyme `enz` right now?
 * Returns { ok: true, as: 'substrate' | 'cofactor' } or { ok: false, reason }.
 * Reasons: 'busy', 'shape', 'charge', 'needs-cofactor', 'cofactor-full', 'product'.
 * Shape is checked before charge: a wrong shape is the first thing a player sees.
 */
export function checkFit(enz, kind) {
  const mol = molecule(kind);
  const def = enzyme(enz.kind);
  if (mol.role === 'product') return { ok: false, reason: 'product' };
  if (enz.phase !== 'open') return { ok: false, reason: 'busy' };
  if (mol.role === 'cofactor') {
    if (!enz.needsCofactor || def.cofactor !== kind) return { ok: false, reason: 'shape' };
    if (enz.cofactorLoaded) return { ok: false, reason: 'cofactor-full' };
    return { ok: true, as: 'cofactor' };
  }
  if (mol.shape !== def.site.shape) return { ok: false, reason: 'shape' };
  if (mol.charge !== def.site.charge) return { ok: false, reason: 'charge' };
  if (enz.needsCofactor && !enz.cofactorLoaded) return { ok: false, reason: 'needs-cofactor' };
  return { ok: true, as: 'substrate' };
}

/** Would this kind ever fit this enzyme (ignoring whether it is busy)? For hints and hover rings. */
export function couldFit(enz, kind) {
  const result = checkFit({ ...enz, phase: 'open', cofactorLoaded: false, needsCofactor: enz.needsCofactor }, kind);
  return result.ok || result.reason === 'needs-cofactor';
}

/**
 * Enzyme speed, 0..1, from temperature (deg C) and pH: a bell curve around the optimum.
 * Real enzymes slow down when cold, and unfold (denature) when too hot or at the wrong pH.
 */
export function enzymeSpeed(enzymeKind, env) {
  const opt = enzyme(enzymeKind).optimum;
  const dT = env.temp - opt.temp;
  // hot hurts more than cold: proteins unfold above the optimum
  const tWidth = dT > 0 ? 7 : 16;
  const dP = env.pH - opt.pH;
  return Math.exp(-((dT / tWidth) ** 2)) * Math.exp(-((dP / 1.4) ** 2));
}
