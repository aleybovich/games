// A small seeded random series (mulberry32), so a test that fixes the task's seed gets the same traffic. Pure.

/** A function returning numbers in [0, 1), the same series for the same seed. */
export function seededRandom(seed) {
  let a = (seed >>> 0) || 1;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The traffic's own seed from a task's seed: another series than the task's own. */
export function trafficSeed(taskSeed) {
  return ((taskSeed | 0) ^ 0x7a1f2c3d) >>> 0;
}
