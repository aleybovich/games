// Seeded random numbers, so every wave plays the same way for the same seed (a live demo never
// stalls on bad luck, and tests can replay a run exactly).

/** mulberry32: a small, fast 32-bit generator. Returns a function giving floats in [0, 1). */
export function createRng(seed = 1) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.range = (lo, hi) => lo + (hi - lo) * next();
  next.int = (lo, hi) => Math.floor(next.range(lo, hi + 1));
  /** Picks from [[value, weight], ...]. */
  next.weighted = pairs => {
    let total = 0;
    for (const [, w] of pairs) total += w;
    let r = next() * total;
    for (const [value, w] of pairs) {
      r -= w;
      if (r < 0) return value;
    }
    return pairs[pairs.length - 1][0];
  };
  return next;
}
