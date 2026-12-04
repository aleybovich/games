// Repeatable random numbers for the work mode. Pure. A board's jobs are drawn from a seed made of
// (career seed, site id, lane, slot), so the same board comes back after a reload or a rewind.

/** FNV-1a: a 32-bit hash of a string (site ids such as "3,-1" or "home"). */
export function hashString(text) {
  let h = 0x811c9dc5;
  const value = String(text);
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Mixes integers into one 32-bit seed (order matters): mixSeed(careerSeed, siteHash, lane, slot). */
export function mixSeed(...values) {
  let h = 0x9e3779b9;
  for (const value of values) {
    h = Math.imul(h ^ (value | 0), 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
  }
  return h >>> 0;
}

/** mulberry32: a generator of numbers in [0, 1) from a 32-bit seed (the core's ctx.rand uses the same). */
export function seededRandom(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** An integer in [min, max], both included. */
export function randomInt(rand, min, max) {
  return min + Math.floor(rand() * (max - min + 1));
}

/** One entry of a list. */
export function pick(rand, list) {
  return list[Math.floor(rand() * list.length)];
}
