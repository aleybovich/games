// Cabin names from cabin ids (PLAN 1.2, "Discovery"). Pure: the same id always gives the same
// name, on every device and in every save, so names are never stored. How the lattice keeps
// neighbours apart is explained in config.js.
import {
  HOMESTEAD_ROOTS, HOMESTEAD_SUFFIXES, KIND_NAMES, NAME_CYCLE, NAME_STEP_X, NAME_STEP_Z, ROOTS, SUFFIX_SEED, WATER_SUFFIXES,
} from './config.js';

const HOMESTEAD = new Set(HOMESTEAD_ROOTS);
const LATTICE_SIZE = ROOTS.length * NAME_CYCLE;

/** Chunk coordinates of a cabin id ("cx,cz"), or null when it is not one. */
export function parseCabinId(id) {
  if (typeof id !== 'string') return null;
  const parts = id.split(',');
  if (parts.length !== 2) return null;
  const cx = Number(parts[0]);
  const cz = Number(parts[1]);
  if (!Number.isInteger(cx) || !Number.isInteger(cz)) return null;
  return { cx, cz };
}

/** Non-negative remainder (JavaScript's % keeps the sign of the dividend). */
function modulo(value, divisor) {
  return ((value % divisor) + divisor) % divisor;
}

/** The chunk's lattice number, 0 .. ROOTS.length * NAME_CYCLE - 1. */
function latticeNumber(cx, cz) {
  return modulo(cx * NAME_STEP_X + cz * NAME_STEP_Z, LATTICE_SIZE);
}

/** Index into ROOTS for a chunk. */
export function rootIndex(cx, cz) {
  return latticeNumber(cx, cz) % ROOTS.length;
}

/** Which turn of its root's suffixes a chunk takes, 0 .. NAME_CYCLE - 1. */
export function suffixTurn(cx, cz) {
  return Math.floor(latticeNumber(cx, cz) / ROOTS.length);
}

/** A 32-bit integer hash (an integer mix; no Math.random, no state). */
function hash(value) {
  let h = Math.imul(value | 0, 0x27d4eb2d) ^ SUFFIX_SEED;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** "Heron Arm", "Lindvik Cabin": the name of the cabin of chunk (cx, cz). */
export function nameForChunk(cx, cz) {
  const index = rootIndex(cx, cz);
  const root = ROOTS[index];
  const suffixes = HOMESTEAD.has(root) ? HOMESTEAD_SUFFIXES : WATER_SUFFIXES;
  return root + ' ' + suffixes[(hash(index) + suffixTurn(cx, cz)) % suffixes.length];
}

/** "Heron Harbour", "MV Osprey": the name of a place of chunk (cx, cz) that is more than a cabin (KIND_NAMES). */
export function nameForKind(kind, cx, cz) {
  const words = KIND_NAMES[kind];
  return words.before + ROOTS[rootIndex(cx, cz)] + words.after;
}

/**
 * The name of a cabin record ({ cx, cz, kind }) or cabin id ("cx,cz"); '' for anything else. A record that is a
 * village, a lighthouse station, a camp, a station or a boat is named after what it is; an id alone, which does
 * not say, gets the cabin's name.
 */
export function cabinName(cabinOrId) {
  const where = typeof cabinOrId === 'string' ? parseCabinId(cabinOrId) : cabinOrId;
  if (!where || !Number.isInteger(where.cx) || !Number.isInteger(where.cz)) return '';
  if (Object.prototype.hasOwnProperty.call(KIND_NAMES, where.kind)) return nameForKind(where.kind, where.cx, where.cz);
  return nameForChunk(where.cx, where.cz);
}
