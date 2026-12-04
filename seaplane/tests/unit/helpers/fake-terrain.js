// Made-up height functions for unit tests of terrain-reading models: heightAt(x, z) in metres,
// negative = sea bed, world axes +x east, -z north. Each shape is simple enough to reason about.

/** Open sea everywhere, this deep (m). */
export const openSea = (depthM = 30) => () => -depthM;

/** Land north of z = shoreZ rising at `slope`, sea south of it deepening at the same rate. */
export const straightShore = (shoreZ, slope) => (x, z) => (shoreZ - z) * slope;

/** A round lake of radiusM at (cx, cz), land rising at `slope` all around it. */
export const roundLake = (cx, cz, radiusM, slope) => (x, z) => (Math.hypot(x - cx, z - cz) - radiusM) * slope;

/** A round island of radiusM at (cx, cz), a cone of the given top height, in sea `depthM` deep. */
export const coneIsland = (cx, cz, radiusM, topM, depthM = 30) => (x, z) => {
  const r = Math.hypot(x - cx, z - cz);
  if (r >= radiusM) return Math.max(-depthM, -(r - radiusM) * 0.5);
  return topM * (1 - r / radiusM);
};

/** A straight east-west channel of widthM centred on z = 0, walls rising at `slope`. */
export const channel = (widthM, slope) => (x, z) => (Math.abs(z) - widthM / 2) * slope;

/** The highest of several height functions at each point: combines shapes (an island in a lake, ...). */
export const highest = (...shapes) => (x, z) => Math.max(...shapes.map(shape => shape(x, z)));

/** Counts the calls to a height function: { heightAt, calls() }. */
export function counted(heightAt) {
  let calls = 0;
  return {
    heightAt: (x, z) => {
      calls++;
      return heightAt(x, z);
    },
    calls: () => calls,
  };
}

/** A repeatable rand() in [0, 1) (mulberry32, as the game seeds ctx.rand). */
export function seededRand(seed) {
  let a = seed | 0;
  return function rand() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
