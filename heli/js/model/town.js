// What stands in every town: which kind of building on which spot of which block, worked out from the land-cover
// map, the named towns, the railways and the street grid (streets.js). A block is the square between four streets;
// what it holds follows its zone: village lots with a house at the street and a garden behind, the old town's
// closed rows round a courtyard, five-storey rows, nine-storey slabs and point towers, sheds and silos by the
// railway and the port. Churches, schools, shops, markets, boiler houses and water towers each take one block in
// every so many. Nothing is drawn here and nothing is random: the same block always holds the same buildings. Pure.
import { COVER } from './mapdata.js';
import { cellHash } from './pattern.js';
import { clamp } from './rng.js';
import { BLOCK_M, STREET_M, TURN_RAD, gridU, gridV, worldX, worldZ, blockOf, streetDistance } from './streets.js';
import { ROAD_VERGE_M, RAIL_VERGE_M } from './roads.js';
import { HOUSE_BACK_M, farOf, groundOf } from './buildings.js';

export const KIND = {
  gable: 0, hip: 1, wing: 2, cottage: 3, oldRow: 4, oldCorner: 5, khrush: 6, slab: 7, tower: 8, school: 9,
  shop: 10, market: 11, garages: 12, church: 13, culture: 14, works: 15, warehouse: 16, boiler: 17, elevator: 18, waterTower: 19,
  cathedral: 20, theatre: 21, station: 22, mast: 23,      // landmarks: one of a kind, at set places (places.js LANDMARKS)
  newbuild: 24,           // a new block of flats (no layout here stands one yet)
};
export const KIND_COUNT = 25;
export const ZONE = { none: 0, village: 1, suburb: 2, old: 3, centre: 4, flats5: 5, flats9: 6, industry: 7 };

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
];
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

const USABLE_M = BLOCK_M / 2 - STREET_M / 2;  // a block's buildings keep inside this far from its middle
const MAX_PER_BLOCK = 24;
const CACHE_SLOTS = 509;                      // blocks kept worked out (a prime: slots are picked by remainder)
const DENSE_REACH_M = 170;                    // "how built-up is it here" is the built share averaged this far round
const EMPTY_BELOW = 0.10;                     // a block whose built share is under this everywhere holds nothing
const TOWN_PAINT_MIN = 0.5;                   // a building's middle needs this much painted town under it
const SHORE = 0.40;                           // the ground's water value above which nothing stands
const FOREST_MAX = 0.5;
const SLOPE_MAX_M = 6;                        // a building is not put where its corners differ more than this
const FOOT_UP_MAX_M = 2.5;                    // and stands no higher than this over its lowest corner (walls go 3 m down)
const NOISE_M = 900;                          // the size of a city's districts
const RAIL_ZONE_M = 200, RAIL_VILLAGE_M = 150, PORT_ZONE_M = 650;
const TOWN_RADIUS_M = [0, 1800, 3200, 11000]; // by size: how far a named town's rules reach
const OLD_TOWN_M = [0, 0, 420, 1100];         // by size: the old middle
const OLD_ROUND_MARK_M = 400;                 // a cathedral or a theatre stands among old streets this far round
const CENTRE_M = 450;                         // a city's very middle: the tallest of the old town, a tower here and there
const PANEL_TOWNS = ['Chornomorsk', 'Pivdenne', 'Nova Kakhovka'];   // planned towns: flats nearly to their edges
// one block in each square of this size holds the thing (salt: its own random numbers)
const FEATURE = {
  church: { cellM: 2640, salt: 201, tries: 2, minDense: 0.42 },
  school: { cellM: 1150, salt: 211, tries: 1, minDense: 0.5 },
  shop: { cellM: 540, salt: 221, tries: 1, minDense: 0.4 },
  culture: { cellM: 2640, salt: 231, tries: 1, minDense: 0.55 },
  market: { cellM: 3600, salt: 241, tries: 1, minDense: 0.6 },
  waterTower: { cellM: 1500, salt: 251, tries: 2, minDense: 0.3 },
  boiler: { cellM: 1100, salt: 261, tries: 1, minDense: 0.5 },
};
// what a named town always has, as offsets from its middle (east, south): [feature, dx, dz] by size
const TOWN_FEATURES = [
  [],
  [['culture', 0, 0], ['church', 130, 20], ['waterTower', -150, 110]],
  [['culture', 0, 0], ['church', 140, 30], ['market', -20, 150]],
  [['church', 380, 260], ['market', -420, 330], ['church', -700, -600]],
];
/** True when towns of this size have their own `feature` at a set spot, so chance adds no second one. */
const hasOwn = (size, feature) => TOWN_FEATURES[size].some(entry => entry[0] === feature);
const SALT_BLOCK = 300;
const SALT_DRAW = 7000;               // (more than any block's other salts together)
const EDGE_TOWERS = 0.7, EDGE_TOWER_AT = 26;      // on such an edge: the share of an estate block's four corners that get a point tower, and where
const EDGE_ROWS = 0.8, EDGE_ROW_LONG = 0.72;      // and of a five-storey block's six places that get a short row, and how short
const EDGE_DRAWS = 6;                 // a block on the edge of its grid is laid out this many ways and the fullest kept

function makeRecord() {
  const f32 = () => new Float32Array(MAX_PER_BLOCK);
  return {
    key: -1, turn: 0, bu: 0, bv: 0, x: 0, z: 0, zone: ZONE.none, n: 0, tallOnly: false,
    kind: new Uint8Array(MAX_PER_BLOCK), sink: new Uint8Array(MAX_PER_BLOCK), q: new Uint8Array(MAX_PER_BLOCK),
    x_: new Float64Array(MAX_PER_BLOCK), z_: new Float64Array(MAX_PER_BLOCK),
    y: f32(), yaw: f32(), long: f32(), deep: f32().fill(1), roll: f32(),
    lu: f32(), lv: f32(), hu: f32(), hv: f32(),           // the ground it takes, in the block's own frame
    su: f32(), sv: f32(), shu: f32(), shv: f32(),         // its solid part, the same way
  };
}

/**
 * createTown({ map, streets, towns, assets, landmarks, ground }) -> { blockAt, buildingsIn, skylineIn, occupied, zoneAt, reset }.
 * towns: places.js TOWNS; assets: places.js ASSETS (ports and power plants draw industry round them);
 * landmarks: places.js LANDMARKS ([{ kind, x, z }]: each takes the block it falls in);
 * ground: { built(x, z), wet(x, z), forest(x, z), keptOut(x, z, marginM), roadClear(x, z, roadM, railM) } says
 * where the ground is painted as town, where it is water or wood, where something else already stands, and
 * whether a point is at least that far from every road's and railway's middle. Left out, the map's own shares
 * and roads serve (map.roads: the lines as the ground paints them; without those, the street grid's own).
 */
export function createTown({ map, streets, towns = [], assets = [], landmarks = [], ground = null }) {
  const land = ground || {
    built: (x, z) => clamp((map.coverAt(COVER.built, x, z) - 0.22) / 0.28, 0, 1),
    wet: (x, z) => map.coverAt(COVER.water, x, z),
    forest: (x, z) => map.coverAt(COVER.trees, x, z),
    keptOut: () => false,
    roadClear: map.roads ? (x, z, roadM, railM) => map.roads.clear(x, z, roadM, railM)
      : (x, z, roadM, railM) => streets.roadDistance(x, z, roadM) === Infinity && streets.railDistance(x, z, railM) === Infinity,
  };
  const cache = [];
  for (let i = 0; i < CACHE_SLOTS; i++) cache.push(makeRecord());
  const fixed = [];
  for (const town of towns) {
    for (const [feature, dx, dz] of TOWN_FEATURES[town.size] || []) fixed.push({ feature, x: town.x + dx, z: town.z + dz });
  }
  const works = assets.filter(asset => asset.kind === 'port' || asset.kind === 'power');
  const oldMarks = landmarks.filter(mark => mark.kind === 'cathedral' || mark.kind === 'theatre');
  const info = { dense: 0, rank: 0, townD: Infinity, railD: Infinity, noise: 0, panel: false };
  const has = { church: false, school: false, shop: false, culture: false, market: false, waterTower: false, boiler: false };

  function denseAt(x, z) {
    const R = DENSE_REACH_M;
    return (map.coverAt(COVER.built, x, z) + map.coverAt(COVER.built, x - R, z) + map.coverAt(COVER.built, x + R, z)
      + map.coverAt(COVER.built, x, z - R) + map.coverAt(COVER.built, x, z + R)) / 5;
  }
  /** A smooth number 0..1 that changes over NOISE_M: what gives a city districts of one character. */
  function districtNoise(x, z, salt) {
    const fx = x / NOISE_M, fz = z / NOISE_M;
    const i = Math.floor(fx), j = Math.floor(fz);
    let tx = fx - i, tz = fz - j;
    tx = tx * tx * (3 - 2 * tx);
    tz = tz * tz * (3 - 2 * tz);
    const a = cellHash(i, j, salt), b = cellHash(i + 1, j, salt), c = cellHash(i, j + 1, salt), d = cellHash(i + 1, j + 1, salt);
    return (a + (b - a) * tx) * (1 - tz) + (c + (d - c) * tx) * tz;
  }

  /** The zone at a point, and in `info` what decided it. */
  function zoneAt(x, z) {
    const dense = denseAt(x, z);
    info.dense = dense;
    info.rank = 0;
    info.townD = Infinity;
    info.panel = false;
    if (dense < EMPTY_BELOW && map.coverAt(COVER.built, x, z) < EMPTY_BELOW) return ZONE.none;
    for (const town of towns) {
      const d = Math.hypot(town.x - x, town.z - z);
      if (d < TOWN_RADIUS_M[town.size] && d / TOWN_RADIUS_M[town.size] < info.townD / (TOWN_RADIUS_M[info.rank] || 1)) {
        info.rank = town.size;
        info.townD = d;
        info.panel = PANEL_TOWNS.includes(town.name);
      }
    }
    const rank = info.rank, d = info.townD;
    info.railD = streets.railDistance(x, z, RAIL_ZONE_M);
    info.noise = districtNoise(x, z, 401);
    if (info.railD < (rank >= 2 ? RAIL_ZONE_M : RAIL_VILLAGE_M) && dense > 0.25) return ZONE.industry;
    if (rank >= 2) {
      for (const asset of works) {
        if (Math.hypot(asset.x - x, asset.z - z) < PORT_ZONE_M) return ZONE.industry;
      }
    }
    if (rank === 3) {
      if (d < OLD_TOWN_M[3]) return d < CENTRE_M ? ZONE.centre : ZONE.old;
      for (const mark of oldMarks) {
        if (Math.hypot(mark.x - x, mark.z - z) < OLD_ROUND_MARK_M) return ZONE.old;
      }
      if (dense > 0.5 && districtNoise(x, z, 402) > 0.80) return ZONE.industry;
      const score = dense + 0.30 * (1 - d / 7000) + (info.noise - 0.5) * 0.9;
      if (score > 1.02 && dense > 0.6) return ZONE.flats9;
      if (score > 0.80 && dense > 0.5) return ZONE.flats5;
      return ZONE.suburb;
    }
    if (rank === 2) {
      if (info.panel && dense > 0.45 && d < 1900) return info.noise > 0.45 ? ZONE.flats9 : ZONE.flats5;
      if (d < OLD_TOWN_M[2]) return ZONE.old;
      if (dense > 0.6 && info.noise > 0.60 && d < 1800) return ZONE.flats5;
      return ZONE.suburb;
    }
    return ZONE.village;
  }

  // ---- one block

  let draw = 0;       // which of a block's possible layouts is being laid out (fillBlock): 0 but on the edge of a grid
  const H = (rec, salt) => cellHash(rec.bu, rec.bv, SALT_BLOCK + salt + rec.turn * 1000 + draw * SALT_DRAW);

  /** True when a spot of the block can carry this: on painted town, dry, level enough, clear of roads and sites. */
  function standable(rec, x, z, yawCos, yawSin, hx, hz, bodyX, bodyZ, bodyAt) {
    if (land.built(x, z) < TOWN_PAINT_MIN || land.forest(x, z) > FOREST_MAX) return NaN;
    const turn = rec.turn;
    if (streets.turnAt(x, z) !== turn) return NaN;
    // the corners of the ground it takes: dry, in the same grid, not on a base or a landmark
    for (let c = 0; c < 4; c++) {
      const lx = c & 1 ? hx : -hx, lz = c & 2 ? hz : -hz;
      const cx = x + lx * yawCos + lz * yawSin, cz = z - lx * yawSin + lz * yawCos;
      if (land.wet(cx, cz) > SHORE || streets.turnAt(cx, cz) !== turn) return NaN;
    }
    if (land.keptOut(x, z, Math.max(hx, hz))) return NaN;
    // along its length: clear of the main road and the railway, out to where their verges end
    const steps = Math.max(1, Math.ceil(hx / 10));
    for (let s = -steps; s <= steps; s++) {
      const px = x + hx * s / steps * yawCos, pz = z - hx * s / steps * yawSin;
      if (!land.roadClear(px, pz, hz + ROAD_VERGE_M, hz + RAIL_VERGE_M)) return NaN;
    }
    // the ground under its walls
    const mx = x + bodyAt * yawSin, mz = z + bodyAt * yawCos;
    let lo = map.heightAt(mx, mz), hi = lo;
    for (let c = 0; c < 4; c++) {
      const lx = c & 1 ? bodyX : -bodyX, lz = c & 2 ? bodyZ : -bodyZ;
      const h = map.heightAt(mx + lx * yawCos + lz * yawSin, mz - lx * yawSin + lz * yawCos);
      if (h < lo) lo = h;
      if (h > hi) hi = h;
    }
    if (hi - lo > SLOPE_MAX_M) return NaN;
    return Math.min((lo + hi) / 2, lo + FOOT_UP_MAX_M);
  }

  /**
   * Stands one building in the block if it fits: (lu, lv) its middle from the block's, q which way its front
   * looks (0: toward -v, 1: +u, 2: +v, 3: -u), sink: storeys left off, long: its length stretched by this.
   */
  function put(rec, kind, lu, lv, q, sink = 0, long = 1, roll = 0) {
    const i = rec.n;
    if (i >= MAX_PER_BLOCK) return false;
    const spec = SPEC[kind];
    q &= 3;
    const hx = spec.halfX * long, hz = spec.halfZ;
    const hu = q & 1 ? hz : hx, hv = q & 1 ? hx : hz;
    if (Math.abs(lu) + hu > USABLE_M + 0.01 || Math.abs(lv) + hv > USABLE_M + 0.01) return false;
    for (let k = 0; k < i; k++) {
      if (Math.abs(lu - rec.lu[k]) < hu + rec.hu[k] - 0.05 && Math.abs(lv - rec.lv[k]) < hv + rec.hv[k] - 0.05) return false;
    }
    const u = (rec.bu + 0.5) * BLOCK_M + lu, v = (rec.bv + 0.5) * BLOCK_M + lv;
    const x = worldX(rec.turn, u, v), z = worldZ(rec.turn, u, v);
    const yaw = -(rec.turn * TURN_RAD + q * Math.PI / 2);
    const solid = spec.solid;
    const bodyX = solid ? solid[0] : hx, bodyZ = solid ? solid[1] : hz, bodyAt = solid ? solid[2] : 0;
    const y = standable(rec, x, z, Math.cos(yaw), Math.sin(yaw), hx, hz, bodyX, bodyZ, bodyAt);
    if (y !== y) return false;
    rec.kind[i] = kind; rec.sink[i] = sink; rec.q[i] = q;
    rec.x_[i] = x; rec.z_[i] = z; rec.y[i] = y; rec.yaw[i] = yaw; rec.long[i] = long; rec.deep[i] = 1; rec.roll[i] = roll;
    rec.lu[i] = lu; rec.lv[i] = lv; rec.hu[i] = hu; rec.hv[i] = hv;
    // the solid part sits toward the front: turn that offset with the building
    rec.su[i] = lu + (q === 1 ? -bodyAt : q === 3 ? bodyAt : 0);
    rec.sv[i] = lv + (q === 0 ? bodyAt : q === 2 ? -bodyAt : 0);
    rec.shu[i] = q & 1 ? bodyZ : bodyX;
    rec.shv[i] = q & 1 ? bodyX : bodyZ;
    rec.n = i + 1;
    return true;
  }
  /** The same, with the whole layout turned `r` quarter turns, so a block's pattern does not always face one way. */
  function putTurned(rec, r, kind, lu, lv, q, sink, long, roll) {
    r &= 3;
    const tu = r === 0 ? lu : r === 1 ? -lv : r === 2 ? -lu : lv;
    const tv = r === 0 ? lv : r === 1 ? lu : r === 2 ? -lv : -lu;
    return put(rec, kind, tu, tv, q + r, sink, long, roll);
  }

  function hostsFeature(rec, feature, named) {
    for (let i = 0; i < fixed.length; i++) {
      const f = fixed[i];
      if (f.feature !== feature || Math.abs(f.x - rec.x) > BLOCK_M || Math.abs(f.z - rec.z) > BLOCK_M) continue;
      if (blockOf(gridU(rec.turn, f.x, f.z)) === rec.bu && blockOf(gridV(rec.turn, f.x, f.z)) === rec.bv) return true;
    }
    if (named) return false;
    const { cellM, salt, tries, minDense } = FEATURE[feature];
    const cx = Math.floor(rec.x / cellM), cz = Math.floor(rec.z / cellM);
    for (let k = 0; k < tries; k++) {
      const px = (cx + cellHash(cx, cz, salt + k * 2)) * cellM, pz = (cz + cellHash(cx, cz, salt + k * 2 + 1)) * cellM;
      if (denseAt(px, pz) < minDense) continue;
      // the first of the square's spots that lies in a town is the one, and only the block it lies in has it
      return streets.turnAt(px, pz) === rec.turn && blockOf(gridU(rec.turn, px, pz)) === rec.bu && blockOf(gridV(rec.turn, px, pz)) === rec.bv;
    }
    return false;
  }

  /** The kind of the landmark that stands in this block, or -1. */
  function landmarkOf(rec) {
    for (let i = 0; i < landmarks.length; i++) {
      const mark = landmarks[i];
      if (Math.abs(mark.x - rec.x) > BLOCK_M || Math.abs(mark.z - rec.z) > BLOCK_M) continue;
      if (blockOf(gridU(rec.turn, mark.x, mark.z)) === rec.bu && blockOf(gridV(rec.turn, mark.x, mark.z)) === rec.bv) return KIND[mark.kind];
    }
    return -1;
  }

  /** Lots along the two streets, each with a house near its fence; fewer where the town thins out. */
  function houseLots(rec, dense, suburb) {
    const fill = clamp(0.30 + dense * 0.85, 0.35, suburb ? 0.95 : 0.90);
    for (let k = 0; k < 8; k++) {
      if (H(rec, 10 + k) > fill) continue;
      const pick = H(rec, 20 + k);
      let kind = KIND.cottage;
      if (suburb) kind = pick < 0.28 ? KIND.gable : pick < 0.52 ? KIND.hip : pick < 0.72 ? KIND.wing : KIND.cottage;
      else kind = pick < 0.38 ? KIND.gable : pick < 0.70 ? KIND.hip : pick < 0.93 ? KIND.wing : KIND.cottage;
      const north = k >= 4;
      put(rec, kind, -3 * LOT_HALF_W + 2 * LOT_HALF_W * (k & 3), north ? USABLE_M - LOT_HALF_D : LOT_HALF_D - USABLE_M, north ? 2 : 0, 0, 1, H(rec, 30 + k));
    }
  }

  /** The old town: houses wall to wall along all four streets, a courtyard inside, sometimes a wing in the yard. */
  function oldBlock(rec, level) {
    const corner = USABLE_M - SPEC[KIND.oldCorner].halfX, row = USABLE_M - SPEC[KIND.oldRow].halfZ, half = SPEC[KIND.oldRow].halfX;
    const storeysLess = salt => {
      const h = H(rec, salt);
      if (level === 0) return h < 0.55 ? 3 : 2;
      if (level === 1) return h < 0.22 ? 2 : h < 0.68 ? 1 : 0;
      return h < 0.10 ? 2 : h < 0.45 ? 1 : 0;
    };
    const gaps = level === 0 ? 0.28 : 0.06;
    if (level === 2 && H(rec, 60) < 0.10) put(rec, KIND.tower, 0, 0, 0, Math.floor(H(rec, 61) * 5), 1, H(rec, 62));
    for (let c = 0; c < 4; c++) {
      if (H(rec, 70 + c) < gaps) continue;
      put(rec, KIND.oldCorner, c === 0 || c === 3 ? -corner : corner, c < 2 ? -corner : corner, c, storeysLess(74 + c), 1, H(rec, 78 + c));
    }
    for (let s = 0; s < 4; s++) {
      for (let k = 0; k < 2; k++) {
        const salt = 82 + s * 2 + k;
        if (H(rec, salt) < gaps) continue;
        const along = k ? half : -half;
        putTurned(rec, s, KIND.oldRow, along, -row, 0, storeysLess(salt + 10), 1, H(rec, salt + 20));
      }
    }
    if (H(rec, 63) < 0.45) put(rec, KIND.oldRow, 0, 0, Math.floor(H(rec, 64) * 4), Math.max(1, storeysLess(65)), 1, H(rec, 66));
  }

  /** Five-storey rows: three abreast, two facing, or a U round a yard. */
  function fiveStoreyBlock(rec) {
    const p = H(rec, 40), r = Math.floor(H(rec, 41) * 4);
    const less = H(rec, 42) < 0.3 ? 1 : 0;
    const long = 0.80 + 0.38 * H(rec, 43);
    const roll = H(rec, 44);
    const tone = k => (roll + (H(rec, 45 + k) < 0.3 ? 0.37 * (k + 1) : 0)) % 1;
    if (p < 0.34) {
      putTurned(rec, r, KIND.khrush, 0, -32, 0, less, long, tone(0));
      putTurned(rec, r, KIND.khrush, 0, 0, 0, less, long, tone(1));
      putTurned(rec, r, KIND.khrush, 0, 32, 2, less, long, tone(2));
    } else if (p < 0.60) {
      putTurned(rec, r, KIND.khrush, -32, 0, 3, less, long, tone(0));
      putTurned(rec, r, KIND.khrush, 32, 0, 1, less, long, tone(1));
      if (H(rec, 48) < 0.45) putTurned(rec, r, KIND.garages, 0, 0, 1, 0, 1, H(rec, 49));
    } else if (p < 0.86) {
      putTurned(rec, r, KIND.khrush, 0, -36, 0, less, 1.18, tone(0));
      putTurned(rec, r, KIND.khrush, -36, 13, 3, less, 0.85, tone(1));
      putTurned(rec, r, KIND.khrush, 36, 13, 1, less, 0.85, tone(2));
    } else {
      putTurned(rec, r, KIND.khrush, 0, -34, 0, less, long, tone(0));
      putTurned(rec, r, KIND.garages, -22, 30, 2, 0, 1, H(rec, 49));
      putTurned(rec, r, KIND.khrush, 0, 4, 0, less, long * 0.9, tone(1));
    }
  }

  /** Nine-storey slabs and point towers in the open plans of a housing estate. */
  function nineStoreyBlock(rec, tall) {
    const p = H(rec, 40), r = Math.floor(H(rec, 41) * 4);
    const roll = H(rec, 44);
    const tone = k => (roll + (H(rec, 45 + k) < 0.35 ? 0.29 * (k + 1) : 0)) % 1;
    const towerLess = k => Math.floor(H(rec, 50 + k) * (tall > 0.6 ? 3 : 5));
    if (p < 0.28) {
      putTurned(rec, r, KIND.slab, 0, 34, 2, 0, 1 + 0.3 * H(rec, 43), tone(0));
      putTurned(rec, r, KIND.tower, -28, -26, 0, towerLess(0), 1, tone(1));
      putTurned(rec, r, KIND.tower, 28, -26, 0, towerLess(1), 1, tone(2));
    } else if (p < 0.52) {
      putTurned(rec, r, KIND.slab, -12, 38, 2, 0, 1, tone(0));
      putTurned(rec, r, KIND.slab, 38, -11, 1, 0, 1, tone(1));
      if (H(rec, 48) < 0.5) putTurned(rec, r, KIND.garages, -22, -34, 0, 0, 1, H(rec, 49));
    } else if (p < 0.74) {
      const long = 0.9 + 0.35 * H(rec, 43);
      putTurned(rec, r, KIND.slab, 0, -31, 0, 0, long, tone(0));
      putTurned(rec, r, KIND.slab, 0, 31, 2, 0, long, tone(1));
    } else if (p < 0.88) {
      putTurned(rec, r, KIND.tower, -31, -31, 0, towerLess(0), 1, tone(0));
      putTurned(rec, r, KIND.tower, 0, 0, 1, towerLess(1), 1, tone(1));
      putTurned(rec, r, KIND.tower, 31, 31, 2, towerLess(2), 1, tone(2));
    } else {
      putTurned(rec, r, KIND.slab, 0, 36, 2, 0, 1.36, tone(0));
      putTurned(rec, r, KIND.garages, 22, -36, 0, 0, 1, H(rec, 49));
      putTurned(rec, r, KIND.tower, -30, -20, 0, towerLess(0), 1, tone(1));
    }
  }

  /** By the railway and the port: a works with its chimney, warehouses, an elevator on the line, garage rows. */
  function industryBlock(rec, byRail) {
    const p = H(rec, 40), r = Math.floor(H(rec, 41) * 4);
    if (byRail && p < 0.30) {
      putTurned(rec, r, KIND.elevator, 0, -30, 0, 0, 1, H(rec, 44));
      putTurned(rec, r, KIND.warehouse, -16, 22, 2, 0, 1, H(rec, 45));
    } else if (p < 0.48) {
      putTurned(rec, r, KIND.works, 0, -14, 0, 0, 1, H(rec, 44));
      putTurned(rec, r, KIND.boiler, 30, 34, 2, 0, 1, H(rec, 45));
      putTurned(rec, r, KIND.garages, -22, 34, 2, 0, 1, H(rec, 46));
    } else if (p < 0.78) {
      putTurned(rec, r, KIND.warehouse, -4, -34, 0, 0, 1 + 0.5 * H(rec, 43), H(rec, 44));
      if (H(rec, 47) < 0.7) putTurned(rec, r, KIND.warehouse, 8, -6, 0, 0, 1, H(rec, 45));
      if (H(rec, 48) < 0.6) putTurned(rec, r, KIND.warehouse, -10, 30, 2, 0, 1.2, H(rec, 46));
    } else if (p < 0.92) {
      for (let k = 0; k < 4; k++) {
        if (H(rec, 50 + k) < 0.8) putTurned(rec, r, KIND.garages, k & 1 ? 23 : -23, k & 2 ? -12 : -36, 0, 0, 1, H(rec, 54 + k));
      }
      putTurned(rec, r, KIND.warehouse, 0, 28, 2, 0, 1, H(rec, 44));
    } else {
      putTurned(rec, r, KIND.warehouse, 10, 20, 2, 0, 1, H(rec, 44));
    }
  }

  /** True when the next quarter's streets run another way across some part of the block: it lies on its grid's edge. */
  function onGridEdge(turn, bu, bv) {
    for (let c = 0; c < 4; c++) {
      const u = (bu + (c & 1)) * BLOCK_M, v = (bv + (c >> 1)) * BLOCK_M;
      if (streets.turnAt(worldX(turn, u, v), worldZ(turn, u, v)) !== turn) return true;
    }
    return false;
  }
  function solidArea(rec) {
    let area = 0;
    for (let i = 0; i < rec.n; i++) area += rec.shu[i] * rec.shv[i];
    return area;
  }
  /**
   * What stands in block (bu, bv) of the grid turned `turn`. A block on the edge of its grid loses every building
   * that would reach over the edge, and with one layout that leaves a bare strip along it: such a block is laid
   * out several ways (other rows, turned another way) and the one that leaves most standing is kept.
   */
  function fillBlock(rec, turn, bu, bv, tallOnly) {
    draw = 0;
    if (!onGridEdge(turn, bu, bv)) return layOut(rec, turn, bu, bv, tallOnly);
    let best = 0, most = -1;
    for (let k = 0; k < EDGE_DRAWS; k++) {
      draw = k;
      const area = solidArea(edgeFill(layOut(rec, turn, bu, bv, false)));
      if (area > most) { most = area; best = k; }
    }
    draw = best;
    edgeFill(layOut(rec, turn, bu, bv, false));
    draw = 0;
    return rec;
  }
  /**
   * The long rows of an estate rarely fit against the edge of their grid. What does fit there is put where they
   * left room: point towers among the nine-storey slabs, short rows among the five-storey ones.
   */
  function edgeFill(rec) {
    if (rec.zone === ZONE.flats9) {
      for (let c = 0; c < 4; c++) {
        if (H(rec, 150 + c) < EDGE_TOWERS) put(rec, KIND.tower, c & 1 ? EDGE_TOWER_AT : -EDGE_TOWER_AT, c & 2 ? EDGE_TOWER_AT : -EDGE_TOWER_AT, c, Math.floor(H(rec, 154 + c) * 5), 1, H(rec, 158 + c));
      }
    } else if (rec.zone === ZONE.flats5) {
      const r = Math.floor(H(rec, 160) * 4), less = H(rec, 161) < 0.3 ? 1 : 0, half = SPEC[KIND.khrush].halfX * EDGE_ROW_LONG + 1;
      for (let k = 0; k < 6; k++) {
        if (H(rec, 162 + k) < EDGE_ROWS) putTurned(rec, r, KIND.khrush, k & 1 ? half : -half, (k >> 1) * 32 - 32, k < 4 ? 0 : 2, less, EDGE_ROW_LONG, H(rec, 168 + k));
      }
    }
    return rec;
  }
  function layOut(rec, turn, bu, bv, tallOnly) {
    rec.turn = turn; rec.bu = bu; rec.bv = bv; rec.n = 0; rec.tallOnly = false;
    const u = (bu + 0.5) * BLOCK_M, v = (bv + 0.5) * BLOCK_M;
    rec.x = worldX(turn, u, v);
    rec.z = worldZ(turn, u, v);
    const zone = rec.zone = zoneAt(rec.x, rec.z);
    if (zone === ZONE.none) return rec;
    const dense = info.dense, noise = info.noise, byRail = info.railD < RAIL_VILLAGE_M;
    const small = info.rank === 1 || info.rank === 2;      // a village or a town has one church, not one by chance too
    for (const feature in has) has[feature] = hostsFeature(rec, feature, small && hasOwn(info.rank, feature));
    const homes = zone !== ZONE.industry;
    const flats = zone === ZONE.flats5 || zone === ZONE.flats9;
    const r = Math.floor(H(rec, 1) * 4);
    // a landmark has its block to itself: a square round it, so it is seen whole
    const mark = landmarks.length ? landmarkOf(rec) : -1;
    if (mark >= 0 && put(rec, mark, 0, 0, r, 0, 1, H(rec, 9))) return rec;
    if (has.church && homes) put(rec, KIND.church, 0, 0, r, 0, 1, H(rec, 2));
    if (has.school && (flats || zone === ZONE.suburb || zone === ZONE.old)) put(rec, KIND.school, 0, 0, r, 0, 1, H(rec, 3));
    if (has.culture && (zone === ZONE.village || zone === ZONE.suburb || zone === ZONE.old)) put(rec, KIND.culture, 0, 10 - USABLE_M, 0, 0, 1, H(rec, 4));
    if (has.market && homes) putTurned(rec, r, KIND.market, 28, 30, 2, 0, 1, H(rec, 5));
    if (has.shop && zone !== ZONE.old && zone !== ZONE.centre && homes) putTurned(rec, r, KIND.shop, 31, 8 - USABLE_M, 0, 0, 1, H(rec, 6));
    if (has.waterTower && (zone === ZONE.village || zone === ZONE.suburb || zone === ZONE.industry)) putTurned(rec, r, KIND.waterTower, 40, 2, 0, 0, 1, H(rec, 7));
    if (has.boiler && flats) putTurned(rec, r, KIND.boiler, 35, -37, 0, 0, 1, H(rec, 8));
    if (zone === ZONE.village || zone === ZONE.suburb) {
      // the far view shows no houses: asked for the skyline alone, a block of them is left unbuilt until wanted whole
      if (tallOnly) rec.tallOnly = true; else houseLots(rec, dense, zone === ZONE.suburb);
    } else if (zone === ZONE.old) oldBlock(rec, info.rank === 3 ? 1 : 0);
    else if (zone === ZONE.centre) oldBlock(rec, 2);
    else if (zone === ZONE.flats5) fiveStoreyBlock(rec);
    else if (zone === ZONE.flats9) nineStoreyBlock(rec, noise);
    else industryBlock(rec, byRail);
    return rec;
  }

  /** The block (bu, bv) of the grid turned `turn` steps: a record of what stands in it. Kept until its slot is needed. */
  function blockAt(turn, bu, bv, tallOnly = false) {
    const key = (turn * 4096 + (bu + 2048)) * 4096 + (bv + 2048);
    const rec = cache[key % CACHE_SLOTS];
    if (rec.key !== key || (rec.tallOnly && !tallOnly)) {
      fillBlock(rec, turn, bu, bv, tallOnly);
      rec.key = key;
    }
    return rec;
  }
  /** Forgets every block: what `ground` answers has changed. */
  function reset() {
    for (const rec of cache) rec.key = -1;
  }

  /** Calls visit(rec, i) for every block's buildings whose middle lies in the box x0..x1, z0..z1 (one quarter at most). */
  function eachBlockIn(x0, z0, x1, z1, visit, tallOnly) {
    const turn = streets.turnAt((x0 + x1) / 2, (z0 + z1) / 2);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (let c = 0; c < 4; c++) {
      const x = c & 1 ? x1 : x0, z = c & 2 ? z1 : z0;
      const u = gridU(turn, x, z), v = gridV(turn, x, z);
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    const bu1 = blockOf(u1), bv1 = blockOf(v1);
    for (let bv = blockOf(v0); bv <= bv1; bv++) {
      for (let bu = blockOf(u0); bu <= bu1; bu++) visit(blockAt(turn, bu, bv, tallOnly), x0, z0, x1, z1);
    }
  }
  let sink = null;
  function buildingsOfBlock(rec, x0, z0, x1, z1) {
    for (let i = 0; i < rec.n; i++) {
      const x = rec.x_[i], z = rec.z_[i];
      if (x >= x0 && x < x1 && z >= z0 && z < z1) sink(rec, i);
    }
  }
  /** visit(rec, i) for every building whose middle lies in the box. The box must lie within one quarter of the grid. */
  function buildingsIn(x0, z0, x1, z1, visit) {
    sink = visit;
    eachBlockIn(x0, z0, x1, z1, buildingsOfBlock, false);
  }

  // ---- the skyline: tall things as plain boxes for the far view
  const wall = [0, 0, 0, 0], wallN = [0, 0, 0, 0];
  function skylineOfBlock(rec, x0, z0, x1, z1) {
    const old = rec.zone === ZONE.old || rec.zone === ZONE.centre;
    wall.fill(0);
    wallN.fill(0);
    for (let i = 0; i < rec.n; i++) {
      const kind = rec.kind[i], spec = SPEC[kind];
      if (kind === KIND.oldRow || kind === KIND.oldCorner) {
        // a street's whole row of old houses is one long box, as deep as their walls and as high as they are on average
        if (!old || Math.max(Math.abs(rec.lu[i]), Math.abs(rec.lv[i])) < USABLE_M - 13) continue;
        const height = spec.far[0][4] - rec.sink[i] * spec.storeyM;
        for (let s = 0; s < 4; s++) {
          const out = s === 0 ? -rec.lv[i] : s === 1 ? rec.lu[i] : s === 2 ? rec.lv[i] : -rec.lu[i];
          if (out > USABLE_M - 13) { wall[s] += height; wallN[s]++; }
        }
        continue;
      }
      if (!spec.far) continue;
      const x = rec.x_[i], z = rec.z_[i];
      if (x < x0 || x >= x1 || z < z0 || z >= z1) continue;
      const cos = Math.cos(rec.yaw[i]), sin = Math.sin(rec.yaw[i]);
      for (let b = 0; b < spec.far.length; b++) {
        const box = spec.far[b];
        const lx = box[0] * rec.long[i], lz = box[1] * rec.deep[i];
        const top = box[4] - (box[5] ? rec.sink[i] * spec.storeyM : 0);
        sink(rec, i, x + lx * cos + lz * sin, z - lx * sin + lz * cos, rec.yaw[i], box[2] * (b === 0 ? rec.long[i] : 1), box[3] * (b === 0 ? rec.deep[i] : 1), top, b);
      }
    }
    if (!old) return;
    const along = USABLE_M - SPEC[KIND.oldRow].halfZ, deep = SPEC[KIND.oldRow].far[0][3];
    for (let s = 0; s < 4; s++) {
      if (wallN[s] < 2) continue;
      const lu = s === 1 ? along : s === 3 ? -along : 0, lv = s === 0 ? -along : s === 2 ? along : 0;
      const u = (rec.bu + 0.5) * BLOCK_M + lu, v = (rec.bv + 0.5) * BLOCK_M + lv;
      const x = worldX(rec.turn, u, v), z = worldZ(rec.turn, u, v);
      if (x < x0 || x >= x1 || z < z0 || z >= z1) continue;
      const yaw = -(rec.turn * TURN_RAD + s * Math.PI / 2);
      sink(rec, -1, x, z, yaw, USABLE_M * wallN[s] / 4, deep, wall[s] / wallN[s], s);
    }
  }
  /**
   * visit(rec, i, x, z, yaw, halfX, halfZ, top, part) for every box of the far view in the box of ground (within
   * one quarter): `part` 0 is a building's body, more are what stands on or by it (a chimney, a dome). i is -1
   * for a whole row of old houses: then `part` says which side of block `rec`, and its ground is the block's.
   */
  function skylineIn(x0, z0, x1, z1, visit) {
    sink = visit;
    eachBlockIn(x0, z0, x1, z1, skylineOfBlock, true);
  }

  /** True when a point is on a building (its solid part and `marginM` round it) or in the roadway of a street. */
  function occupied(x, z, marginM, roadwayM = 0) {
    const turn = streets.turnAt(x, z);
    const u = gridU(turn, x, z), v = gridV(turn, x, z);
    if (roadwayM > 0 && Math.min(streetDistance(u), streetDistance(v)) < roadwayM) return true;
    const bu = blockOf(u), bv = blockOf(v);
    const rec = blockAt(turn, bu, bv);
    const lu = u - (bu + 0.5) * BLOCK_M, lv = v - (bv + 0.5) * BLOCK_M;
    for (let i = 0; i < rec.n; i++) {
      if (Math.abs(lu - rec.su[i]) < rec.shu[i] + marginM && Math.abs(lv - rec.sv[i]) < rec.shv[i] + marginM) return true;
    }
    return false;
  }

  return { blockAt, buildingsIn, skylineIn, occupied, zoneAt, reset, info };
}
