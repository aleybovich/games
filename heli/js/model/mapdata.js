// The baked map as numbers: ground height, water, land cover and who holds the ground, sampled at any point. Pure.
// The four pictures in data/ are handed in as RGBA byte arrays (GRID_W x GRID_H), row 0 at the north edge.
import { GRID_W, GRID_H, WORLD_W_M, WORLD_H_M } from './geo.js';
import { current } from './region.js';
import { createRoads } from './roads.js';
import { createTownData } from './osm-data.js';
import { createStreets } from './osm-streets.js';

export const HEIGHT_OFFSET_M = 32;
// 256 steps a metre reach 224 m. A region with higher ground takes coarser steps, or has its heights reduced by
// `heightBaseM`, which is added again only where a height above the sea is shown (ui/map-ui.js).
export const HEIGHT_STEPS_PER_M = current().heightStepsPerM || 256;
export const DEPTH_M_PER_STEP = 40;
export const WATER_LINE = 0.5;            // a cell with more water than this is water
export const COVER = { water: 0, trees: 1, built: 2, crop: 3, wetland: 4, sand: 5, road: 6, rail: 7, occupied: 8 };

/**
 * Water that a dam holds level (the region's `heldWater`): a sector of a ring, over ground that comes down to the low water
 * under it. engine/held-water.js draws it.
 */
export const HELD_WATER = (current().heldWater || []).map(held => {
  const { x: midX, z: midZ, innerM, outerM, headingDeg, halfDeg } = held;
  const aheadX = Math.sin(headingDeg * Math.PI / 180), aheadZ = -Math.cos(headingDeg * Math.PI / 180), least = Math.cos(halfDeg * Math.PI / 180);
  function covers(x, z) {
    const dx = x - midX, dz = z - midZ;
    if (dx > outerM || dx < -outerM || dz > outerM || dz < -outerM) return false;
    const m = Math.sqrt(dx * dx + dz * dz);
    return m >= innerM && m <= outerM && dx * aheadX + dz * aheadZ >= least * m;
  }
  return { ...held, covers };
});

function channel(pixels, offset) {
  const out = new Uint8Array(GRID_W * GRID_H);
  for (let i = 0, j = offset; i < out.length; i++, j += 4) out[i] = pixels[j];
  return out;
}

/**
 * createMapData({ height, cover1, cover2, aux }, lines, towns) -> the map. Each picture is an RGBA Uint8 array of the grid;
 * lines is data/lines.json as loaded (left out: a map without roads). map.roads is model/roads.js: createRoads;
 * map.lines is kept for the tactical map. towns is data/towns.bin as an ArrayBuffer (left out: a map without
 * towns): map.towns is model/osm-data.js's reader of it, map.streets model/osm-streets.js's streets.
 */
export function createMapData(pictures, lines = null, towns = null) {
  const townData = towns ? createTownData(towns) : null;
  const { height, cover1, cover2, aux } = pictures;
  const h = new Float32Array(GRID_W * GRID_H);
  for (let i = 0, j = 0; i < h.length; i++, j += 4) {
    h[i] = (height[j] * 256 + height[j + 1]) / HEIGHT_STEPS_PER_M - HEIGHT_OFFSET_M;
  }
  const layers = [
    channel(cover1, 0), channel(cover1, 1), channel(cover1, 2),
    channel(cover2, 0), channel(cover2, 1), channel(cover2, 2),
    channel(aux, 0), channel(aux, 1), channel(aux, 2),
  ];
  const shoreDepth = channel(height, 2);

  function bilinear(field, x, z, scale) {
    let fx = (x / WORLD_W_M + 0.5) * GRID_W - 0.5;
    let fz = (z / WORLD_H_M + 0.5) * GRID_H - 0.5;
    fx = fx < 0 ? 0 : fx > GRID_W - 1 ? GRID_W - 1 : fx;
    fz = fz < 0 ? 0 : fz > GRID_H - 1 ? GRID_H - 1 : fz;
    const x0 = Math.floor(fx), z0 = Math.floor(fz);
    const x1 = x0 < GRID_W - 1 ? x0 + 1 : x0, z1 = z0 < GRID_H - 1 ? z0 + 1 : z0;
    const tx = fx - x0, tz = fz - z0;
    const a = field[z0 * GRID_W + x0], b = field[z0 * GRID_W + x1];
    const c = field[z1 * GRID_W + x0], d = field[z1 * GRID_W + x1];
    return ((a + (b - a) * tx) * (1 - tz) + (c + (d - c) * tx) * tz) * scale;
  }

  /** The held water that lies over the ground here, if any does. */
  function heldOver(x, z, ground) {
    for (let i = 0; i < HELD_WATER.length; i++) if (HELD_WATER[i].levelM > ground && HELD_WATER[i].covers(x, z)) return HELD_WATER[i];
    return null;
  }
  /** Ground (or water surface) height in metres at world x, z: the same surface the terrain mesh draws. */
  function heightAt(x, z) {
    const ground = bilinear(h, x, z, 1), held = heldOver(x, z, ground);
    return held ? held.levelM : ground;
  }
  /** Share 0..1 of a cover layer (COVER.water, COVER.trees, ...) at a point. */
  function coverAt(layer, x, z) {
    return bilinear(layers[layer], x, z, 1 / 255);
  }
  function isWater(x, z) {
    return coverAt(COVER.water, x, z) > WATER_LINE || (HELD_WATER.length > 0 && heldOver(x, z, bilinear(h, x, z, 1)) !== null);
  }
  function isOccupied(x, z) {
    return coverAt(COVER.occupied, x, z) > 0.5;
  }
  /**
   * True when the straight line between two points clears the ground: what a radar or a seeker can see.
   * Sampled every `stepM` metres; `liftM` is how far above the ground each end is already counted.
   */
  function lineOfSight(ax, ay, az, bx, by, bz, stepM = 180) {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const length = Math.hypot(dx, dz);
    const steps = Math.max(1, Math.ceil(length / stepM));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (heightAt(ax + dx * t, az + dz * t) > ay + dy * t) return false;
    }
    return true;
  }

  return { h, layers, shoreDepth, pictures, lines, roads: createRoads(lines), towns: townData, streets: townData ? createStreets(townData) : null, heightAt, coverAt, isWater, isOccupied, lineOfSight };
}
