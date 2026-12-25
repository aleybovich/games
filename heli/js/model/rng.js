// Seeded random numbers and the small maths helpers every model shares. Pure.

/** mulberry32: a fast seeded generator. next() gives 0..1. Its whole state is the one number `seed`. */
export function nextRandom(holder) {
  holder.seed = (holder.seed + 0x6D2B79F5) | 0;
  let t = holder.seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export function makeRandom(seed) {
  const holder = { seed: seed | 0 };
  return () => nextRandom(holder);
}
export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** The signed smallest turn from angle a to angle b, radians. */
export function angleDelta(a, b) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
/** Moves `value` toward `goal` by at most `step`. */
export function approach(value, goal, step) {
  return value < goal ? Math.min(goal, value + step) : Math.max(goal, value - step);
}
