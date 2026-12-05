// Gusts and lulls: smooth noise in time and space, so the wind builds and fades instead of
// jittering. The pattern is a field of cells that travels with the wind and slowly changes
// shape. Pure and allocation-free: it is evaluated on every physics step.
import { GUST } from './config.js';

const CHANNEL_SEED_STEP = 7919; // keeps the speed, veer and lift patterns unrelated
const DETAIL_SCALE = 2.03; // the second layer has cells about half the size
const DETAIL_OFFSET = 17.31; // and is shifted so the two layers do not line up

/** A repeatable value in -1..1 for the lattice point (ix, iy). */
export function latticeValue(ix, iy, seed) {
  let h = Math.imul(ix | 0, 0x27d4eb2d) ^ Math.imul(iy | 0, 0x165667b1) ^ seed;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 2147483648 - 1;
}

function fade(t) {
  return t * t * (3 - 2 * t);
}

/** Smooth noise along a line, -1..1, changing from one random value to the next once per unit of x. */
export function valueNoise1(x, seed) {
  const ix = Math.floor(x);
  const t = fade(x - ix);
  const a = latticeValue(ix, 0, seed);
  const b = latticeValue(ix + 1, 0, seed);
  return a + (b - a) * t;
}

/** Smooth noise over a plane, -1..1, with cells one unit across. */
export function valueNoise2(x, y, seed) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const tx = fade(x - ix);
  const ty = fade(y - iy);
  const a = latticeValue(ix, iy, seed);
  const b = latticeValue(ix + 1, iy, seed);
  const c = latticeValue(ix, iy + 1, seed);
  const d = latticeValue(ix + 1, iy + 1, seed);
  const low = a + (b - a) * tx;
  const high = c + (d - c) * tx;
  return low + (high - low) * ty;
}

/** Two layers of cells, the second half the size and weaker; still within -1..1. */
export function layeredNoise2(x, y, seed) {
  const coarse = valueNoise2(x, y, seed);
  const fine = valueNoise2(x * DETAIL_SCALE + DETAIL_OFFSET, y * DETAIL_SCALE - DETAIL_OFFSET, seed + 1);
  return (coarse + GUST.detailGain * fine) / (1 + GUST.detailGain);
}

/**
 * The gust pattern at world position (x, z) and time timeS.
 * frame: { dirX, dirZ, advectMs, seed } with (dirX, dirZ) the unit vector the mean wind blows
 * toward and advectMs the speed the cells travel at.
 * Writes three unrelated values in -1..1 into out: speed (gust or lull), veer (swing of the
 * direction) and lift (up and down, used for turbulence). Returns out.
 */
export function sampleGusts(frame, x, z, timeS, out) {
  const along = x * frame.dirX + z * frame.dirZ;
  const across = z * frame.dirX - x * frame.dirZ;
  const u = (along - frame.advectMs * timeS) / GUST.lengthM;
  const v = across / GUST.widthM + timeS / GUST.evolveS;
  out.speed = layeredNoise2(u, v, frame.seed);
  out.veer = valueNoise2(u, v, frame.seed + CHANNEL_SEED_STEP);
  out.lift = layeredNoise2(u, v, frame.seed + 2 * CHANNEL_SEED_STEP);
  return out;
}
