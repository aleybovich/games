// Deterministic random numbers. Everything procedural in the game (galaxies, markets, contract boards)
// is a pure function of integers hashed here, so a place is the same every time you come back to it.

/** A seeded generator of floats in [0, 1). */
export function mulberry32(seed) {
  let a = seed | 0;
  return function next() {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Mixes two integers into one unsigned 32-bit hash. */
export function hash2(a, b) {
  let h = (Math.imul(a | 0, 0x9E3779B1) ^ Math.imul((b | 0) + 0x7F4A7C15, 0x85EBCA77)) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x2C1B3C6D);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297A2D39);
  h ^= h >>> 15;
  return h >>> 0;
}

/** Four integers to a float in [0, 1). */
export function hashf(a, b, c, d) {
  return hash2(hash2(a, b), hash2(c, d)) / 4294967296;
}

export function pick(rand, list) {
  return list[Math.floor(rand() * list.length)];
}

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
/** Moves `v` toward `target` by at most `step`. */
export const approach = (v, target, step) => (v < target ? Math.min(target, v + step) : Math.max(target, v - step));
