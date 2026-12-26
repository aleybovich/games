// The ground as it is painted, as numbers: the tiling noise the terrain shader reads as a picture, and the three
// ragged masks it makes of the land cover with it (where the forest is, where the town is, where the water is).
// The shader paints them; the town, the trees and the simulation ask the same functions here, so a house stands
// on painted town and a wood on painted canopy for all three. Pure: the same bytes on every device.
import { COVER } from './mapdata.js';
import { makeRandom, lerp, smoothstep } from './rng.js';

export const NOISE_SIZE = 256;        // the noise picture's side, texels
export const SHORE = 0.40;            // the water mask above which nothing stands (the shader's water starts at 0.5)
const NOISE_SEED = 20261225;
const MASK_PERIOD_M = 260;            // the masks' noise repeats over this (terrain.js reads it at the same size)
const FINE_PERIOD_M = 31;

/** One octave: random numbers on a grid of `period` cells a side, wrapped, smoothed between. */
export function latticeNoise(random, period) {
  const lattice = new Float32Array(period * period);
  for (let i = 0; i < lattice.length; i++) lattice[i] = random();
  const out = new Float32Array(NOISE_SIZE * NOISE_SIZE);
  const scale = period / NOISE_SIZE;
  for (let y = 0; y < NOISE_SIZE; y++) {
    for (let x = 0; x < NOISE_SIZE; x++) {
      const fx = x * scale, fy = y * scale;
      const x0 = Math.floor(fx), y0 = Math.floor(fy);
      const x1 = (x0 + 1) % period, y1 = (y0 + 1) % period;
      let tx = fx - x0, ty = fy - y0;
      tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
      const top = lerp(lattice[y0 * period + x0], lattice[y0 * period + x1], tx);
      const bottom = lerp(lattice[y1 * period + x0], lattice[y1 * period + x1], tx);
      out[y * NOISE_SIZE + x] = lerp(top, bottom, ty);
    }
  }
  return out;
}

/** Octaves summed, each twice as fine and half as strong, as 0..1. */
export function fbm(random, firstPeriod, octaves) {
  const out = new Float32Array(NOISE_SIZE * NOISE_SIZE);
  let weight = 0.5, total = 0;
  for (let o = 0, period = firstPeriod; o < octaves; o++, period *= 2) {
    const layer = latticeNoise(random, period);
    for (let i = 0; i < out.length; i++) out[i] += layer[i] * weight;
    total += weight; weight *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

let bytes = null;
/**
 * The tiling noise as RGBA bytes, NOISE_SIZE a side: r broad fbm, g and b two unrelated medium fields, a fine
 * fbm. Made once; the engine's noise texture wraps these same bytes.
 */
export function noiseBytes() {
  if (bytes) return bytes;
  const random = makeRandom(NOISE_SEED);
  const fields = [fbm(random, 4, 5), fbm(random, 8, 4), fbm(random, 8, 4), fbm(random, 32, 3)];
  bytes = new Uint8Array(NOISE_SIZE * NOISE_SIZE * 4);
  for (let i = 0; i < NOISE_SIZE * NOISE_SIZE; i++) {
    for (let c = 0; c < 4; c++) {
      // stretch the contrast: summed octaves bunch up round one half
      const v = (fields[c][i] - 0.5) * 1.9 + 0.5;
      bytes[i * 4 + c] = Math.max(0, Math.min(255, Math.round(v * 255)));
    }
  }
  return bytes;
}

/** Channel `c` of the noise at a point, 0..1, the picture laid over `periodM` metres and read smoothly as the shader reads it. */
export function noiseAt(x, z, periodM, c) {
  const noise = bytes || noiseBytes();
  const u = x / periodM * NOISE_SIZE - 0.5, v = z / periodM * NOISE_SIZE - 0.5;
  const u0 = Math.floor(u), v0 = Math.floor(v);
  const tu = u - u0, tv = v - v0;
  const ua = u0 & 255, ub = (u0 + 1) & 255, va = (v0 & 255) * NOISE_SIZE, vb = ((v0 + 1) & 255) * NOISE_SIZE;
  const top = noise[(va + ua) * 4 + c] * (1 - tu) + noise[(va + ub) * 4 + c] * tu;
  const bottom = noise[(vb + ua) * 4 + c] * (1 - tu) + noise[(vb + ub) * 4 + c] * tu;
  return (top * (1 - tv) + bottom * tv) / 255;
}

/**
 * createGround(map) -> { forestAt, builtAt, wetAt }: the three masks at a point, each repeating terrain.js line
 * for line. forestAt and builtAt are 0..1 (painted canopy, painted town); wetAt is the water share with its ragged
 * edge (nothing stands above SHORE).
 */
export function createGround(map) {
  function forestAt(x, z) {
    return smoothstep(0.30, 0.52, map.coverAt(COVER.trees, x, z) + (noiseAt(x, z, MASK_PERIOD_M, 1) - 0.5) * 0.45);
  }
  function builtAt(x, z) {
    return smoothstep(0.22, 0.50, map.coverAt(COVER.built, x, z) + (noiseAt(x, z, MASK_PERIOD_M, 2) - 0.5) * 0.2);
  }
  function wetAt(x, z) {
    const share = map.coverAt(COVER.water, x, z);
    if (share < 0.02) return 0;
    const doubt = 1 - Math.abs(share - 0.5) * 2;
    return share + (noiseAt(x, z, MASK_PERIOD_M, 0) - 0.5) * 0.26 * doubt + (noiseAt(x, z, FINE_PERIOD_M, 3) - 0.5) * 0.07 * doubt;
  }
  return { forestAt, builtAt, wetAt };
}
