// The kinds of building the towns are built of: how much ground each takes, how many storeys it has and how high,
// and what of it shows on the skyline. Which of them stands on which real outline is osm-town.js's. Pure.
import { HOUSE_BACK_M, farOf, groundOf, shapeOf } from './buildings.js';

export const KIND = {
  gable: 0, hip: 1, wing: 2, cottage: 3, oldRow: 4, oldCorner: 5, khrush: 6, slab: 7, tower: 8, school: 9,
  shop: 10, market: 11, garages: 12, church: 13, culture: 14, works: 15, warehouse: 16, boiler: 17, elevator: 18, waterTower: 19,
  cathedral: 20, theatre: 21, station: 22, mast: 23,      // landmarks: one of a kind, at set places (places.js LANDMARKS)
  newbuild: 24,           // a new block of flats
  derzhprom: 25, kharkivCathedral: 26, kharkivOpera: 27, kharkivStation: 28, kharkivTower: 29,
};

const LOT_HALF_W = 11.5, LOT_HALF_D = 22;     // a house's lot: 23 m of street, 44 m deep, the house behind its fence (buildings.js HOUSE_BACK_M)
export { HOUSE_BACK_M };
/**
 * Each kind: the ground it takes (halfX along its length, halfZ across, metres; its front faces its own -z), the
 * part of that a tree cannot stand on (solid: [halfX, halfZ, z of its middle]), how many storeys it has and their
 * height (it can be built with fewer), and its boxes on the skyline, each [x, z, halfX, halfZ, top, sinks] with
 * `sinks` true for the ones that get lower with fewer storeys.
 * A kind that is drawn as a model (model/buildings.js) has what its model says asked of the model, the first
 * time it is wanted: a house's solid ground (lot), the boxes of the skyline (tall; bays: of a kind that is built
 * bay by bay, whose boxes get lower with fewer storeys and whose first is as long as the building).
 * A building's record says how it differs from its kind: `sink` storeys fewer, `long` times as long, `deep`
 * times as deep (model/buildings.js standOf makes the building of that: so many bays, so many storeys, the rest
 * a stretch).
 */
export const SPEC = [
  { name: 'gable', halfX: LOT_HALF_W, halfZ: LOT_HALF_D, lot: true, storeys: 1, storeyM: 3.3 },
  { name: 'hip', halfX: LOT_HALF_W, halfZ: LOT_HALF_D, lot: true, storeys: 1, storeyM: 3.3 },
  { name: 'wing', halfX: LOT_HALF_W, halfZ: LOT_HALF_D, lot: true, storeys: 1, storeyM: 3.1 },
  { name: 'cottage', halfX: LOT_HALF_W, halfZ: LOT_HALF_D, lot: true, storeys: 2, storeyM: 2.88 },
  { name: 'oldRow', halfX: 11.5, halfZ: 7.05, storeys: 4, storeyM: 3.65, bays: true },
  { name: 'oldCorner', halfX: 11.5, halfZ: 11.5, storeys: 4, storeyM: 3.65, bays: true },
  { name: 'khrush', halfX: 32, halfZ: 6.8, storeys: 5, storeyM: 2.8, bays: true },
  { name: 'slab', halfX: 33, halfZ: 7.5, storeys: 9, storeyM: 2.8, bays: true },
  { name: 'tower', halfX: 11, halfZ: 11, storeys: 16, storeyM: 2.875, bays: true },
  { name: 'school', halfX: 27, halfZ: 16, storeys: 3, storeyM: 3.6, tall: true },
  { name: 'shop', halfX: 15, halfZ: 8, storeys: 1, storeyM: 4.6 },
  { name: 'market', halfX: 15, halfZ: 12, storeys: 1, storeyM: 4 },
  { name: 'garages', halfX: 20, halfZ: 6.5, storeys: 1, storeyM: 2.8 },
  { name: 'church', halfX: 9, halfZ: 14, storeys: 1, storeyM: 12, tall: true },
  { name: 'culture', halfX: 14, halfZ: 10, storeys: 2, storeyM: 5, tall: true },
  { name: 'works', halfX: 32, halfZ: 20, storeys: 1, storeyM: 6, tall: true },
  { name: 'warehouse', halfX: 24, halfZ: 9, storeys: 1, storeyM: 6, tall: true },
  { name: 'boiler', halfX: 9, halfZ: 7, storeys: 1, storeyM: 5, tall: true },
  { name: 'elevator', halfX: 22, halfZ: 7, storeys: 1, storeyM: 6, tall: true },
  { name: 'waterTower', halfX: 2.6, halfZ: 2.6, storeys: 1, storeyM: 3, tall: true },
  { name: 'cathedral', halfX: 17, halfZ: 30, storeys: 1, storeyM: 9, tall: true },
  { name: 'theatre', halfX: 24, halfZ: 27, storeys: 3, storeyM: 5.5, tall: true },
  { name: 'station', halfX: 42, halfZ: 13, storeys: 2, storeyM: 5.5, tall: true },
  { name: 'mast', halfX: 12, halfZ: 12, storeys: 1, storeyM: 3, tall: true },
  { name: 'newbuild', halfX: 10.5, halfZ: 8, storeys: 6, storeyM: 3.1, tall: true },
  { name: 'derzhprom', halfX: 149, halfZ: 65.3, storeys: 1, storeyM: 63, tall: true },
  { name: 'kharkivCathedral', halfX: 19, halfZ: 38.4, storeys: 1, storeyM: 9, tall: true },
  { name: 'kharkivOpera', halfX: 42.9, halfZ: 65.35, storeys: 3, storeyM: 5.5, tall: true },
  { name: 'kharkivStation', halfX: 90.65, halfZ: 26.6, storeys: 2, storeyM: 5.5, tall: true },
  { name: 'kharkivTower', halfX: 9.51, halfZ: 10.8, storeys: 1, storeyM: 3, tall: true },
];
// Append only the models the region loads, keeping the other pages' shape numbers.
if (shapeOf('ruinedFlats', 0) !== undefined) {
  KIND.ruinedFlats = SPEC.length;
  SPEC.push({ name: 'ruinedFlats', halfX: 33.25, halfZ: 13, storeys: 5, storeyM: 3, far: [[0, 0, 33, 6.25, 15.9, false]] });
}
if (shapeOf('mineHeadframe', 0) !== undefined) {
  KIND.mineHeadframe = SPEC.length;
  SPEC.push({ name: 'mineHeadframe', halfX: 45, halfZ: 55.5, storeys: 1, storeyM: 58, tall: true });
}
export const KIND_COUNT = SPEC.length;
/** Gives an entry a value that is worked out the first time it is read. */
function later(entry, name, make) {
  Object.defineProperty(entry, name, {
    enumerable: true, configurable: true,
    get() {
      const value = make();
      Object.defineProperty(entry, name, { value, enumerable: true });
      return value;
    },
  });
}
for (const entry of SPEC) {
  if (entry.lot) later(entry, 'solid', () => groundOf(entry.name));
  if (entry.tall) later(entry, 'far', () => farOf(entry.name).map(box => [...box, false]));
  if (entry.bays) later(entry, 'far', () => farOf(entry.name, entry.halfX).map(box => [...box, true]));
}
/** The storeys a building keeps: its kind's, less the ones it is built without. */
export const storeysOf = (kind, sink) => SPEC[kind].storeys - sink;
