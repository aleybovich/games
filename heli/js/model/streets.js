// The streets of every town, as a rule and not as data: the land is cut into quarters, each quarter has one
// direction (taken from the main road that runs through it, so a village lines up along its road; a named place
// keeps one direction round its middle), and inside a
// quarter the streets are a square grid turned that way. The grid is laid out from the map's origin, so two
// quarters with the same direction share one unbroken grid. Buildings stand in the blocks between the streets
// (town.js); the ground can paint the same streets under them from turnBytes(). Pure.
import { lonToX, latToZ, HALF_W_M, HALF_H_M } from './geo.js';
import { cellHash } from './pattern.js';

export const QUARTER_M = 880;         // one direction of streets per square of this size (two blocks of fields)
export const BLOCK_M = 104;           // street to street: four building plots
export const STREET_M = 12;           // house line to house line across a street
export const ROADWAY_HALF_M = 3.5;    // half the asphalt between its two pavements
export const TURN_STEPS = 6;          // a grid is turned by a whole number of these steps: 0, 15 ... 75 degrees
export const TURN_RAD = Math.PI / 2 / TURN_STEPS;
const REGION_QUARTERS = 3;            // quarters share a direction in squares of this many (a named town: all of it)
const CITY_M = 5200;                  // a city's inner part is one grid: where two grids meet, a strip stays unbuilt
const ROAD_REACH_M = 2600;            // a region takes its direction from a main road this near its middle
const TOWN_REACH_M = [0, 1700, 2700, CITY_M];   // by size: a village, a town, a city keeps one direction this far from its middle
const BUCKET_M = 1000;
const SALT_TURN = 71;

const QUARTERS_X = Math.ceil(HALF_W_M / QUARTER_M) * 2, QUARTERS_Z = Math.ceil(HALF_H_M / QUARTER_M) * 2;
const COS = [], SIN = [];
for (let t = 0; t < TURN_STEPS; t++) { COS.push(Math.cos(t * TURN_RAD)); SIN.push(Math.sin(t * TURN_RAD)); }

/**
 * Each direction's cosine and sine written out to nine places: the numbers the ground's shader is given
 * (terrain.js), which does these sums in 32 bits. They are written, not worked out on the graphics chip, because
 * the grid is measured from the map's origin, up to 130 km away, where a chip's own cosine, a little off, would
 * move a street by metres.
 */
export const TURN_COS_SIN = COS.map((cos, turn) => [cos.toFixed(9), SIN[turn].toFixed(9)]);

/** Along the streets of a grid turned `turn` steps: u runs along one set of streets, v along the other. */
export const gridU = (turn, x, z) => x * COS[turn] + z * SIN[turn];
export const gridV = (turn, x, z) => -x * SIN[turn] + z * COS[turn];
export const worldX = (turn, u, v) => u * COS[turn] - v * SIN[turn];
export const worldZ = (turn, u, v) => u * SIN[turn] + v * COS[turn];
export const blockOf = along => Math.floor(along / BLOCK_M);
/** How far a point (given along one axis of its grid) is from the middle line of the nearest street. */
export function streetDistance(along) {
  const f = along / BLOCK_M - Math.floor(along / BLOCK_M);
  return Math.min(f, 1 - f) * BLOCK_M;
}

/** Polylines of [lon, lat] as segments in world metres, sorted into buckets so the near ones are found quickly. */
function indexLines(polylines) {
  const segments = [];
  const buckets = new Map();
  for (const line of polylines || []) {
    for (let i = 0; i + 1 < line.length; i++) {
      const ax = lonToX(line[i][0]), az = latToZ(line[i][1]), bx = lonToX(line[i + 1][0]), bz = latToZ(line[i + 1][1]);
      if (ax === bx && az === bz) continue;
      const id = segments.length / 4;
      segments.push(ax, az, bx, bz);
      const i1 = Math.floor(Math.max(ax, bx) / BUCKET_M), j1 = Math.floor(Math.max(az, bz) / BUCKET_M);
      for (let j = Math.floor(Math.min(az, bz) / BUCKET_M); j <= j1; j++) {
        for (let k = Math.floor(Math.min(ax, bx) / BUCKET_M); k <= i1; k++) {
          const key = (k + 4096) * 8192 + (j + 4096);
          if (!buckets.has(key)) buckets.set(key, []);
          buckets.get(key).push(id);
        }
      }
    }
  }
  return { segments: new Float64Array(segments), buckets };
}

/** Distance from a point to the nearest segment within `reachM` (or Infinity); `out` gets that segment's direction. */
function nearest(index, x, z, reachM, out) {
  const s = index.segments;
  let best = reachM * reachM, found = -1;
  const i1 = Math.floor((x + reachM) / BUCKET_M), j1 = Math.floor((z + reachM) / BUCKET_M);
  for (let j = Math.floor((z - reachM) / BUCKET_M); j <= j1; j++) {
    for (let i = Math.floor((x - reachM) / BUCKET_M); i <= i1; i++) {
      const list = index.buckets.get((i + 4096) * 8192 + (j + 4096));
      if (!list) continue;
      for (let k = 0; k < list.length; k++) {
        const o = list[k] * 4;
        const dx = s[o + 2] - s[o], dz = s[o + 3] - s[o + 1];
        let t = ((x - s[o]) * dx + (z - s[o + 1]) * dz) / (dx * dx + dz * dz);
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const px = s[o] + dx * t - x, pz = s[o + 1] + dz * t - z;
        const d2 = px * px + pz * pz;
        if (d2 < best) { best = d2; found = o; }
      }
    }
  }
  if (found < 0) return Infinity;
  if (out) { out.dx = s[found + 2] - s[found]; out.dz = s[found + 3] - s[found + 1]; }
  return Math.sqrt(best);
}

/**
 * createStreets(lines, towns) -> the grid. lines: data/lines.json ({ roads, rails } as [lon, lat] polylines, or
 * null); towns: [{ x, z, size }] (places.js), whose villages and small towns each keep one direction.
 */
export function createStreets(lines, towns = []) {
  const roads = indexLines(lines && lines.roads), rails = indexLines(lines && lines.rails);
  const turns = new Int8Array(QUARTERS_X * QUARTERS_Z).fill(-1);
  const hit = { dx: 1, dz: 0 };

  /** The direction a grid takes from the main road nearest a point, or -1 with no road near. */
  function turnFromRoad(x, z) {
    if (nearest(roads, x, z, ROAD_REACH_M, hit) === Infinity) return -1;
    const quarterTurn = Math.PI / 2;
    const a = ((Math.atan2(hit.dz, hit.dx) % quarterTurn) + quarterTurn) % quarterTurn;
    return Math.round(a / TURN_RAD) % TURN_STEPS;
  }
  // Which named place each quarter belongs to (the biggest whose reach it lies in, of two as big the nearer),
  // marked once: a place reaches a few quarters, so this is far less work than asking every quarter about every place.
  const placeOf = new Int16Array(QUARTERS_X * QUARTERS_Z).fill(-1);
  {
    const placeD = new Float32Array(QUARTERS_X * QUARTERS_Z).fill(Infinity);
    for (let k = 0; k < towns.length; k++) {
      const t = towns[k], reach = TOWN_REACH_M[t.size];
      if (!(reach > 0)) continue;
      const i0 = Math.max(0, Math.floor((t.x - reach) / QUARTER_M) + QUARTERS_X / 2), i1 = Math.min(QUARTERS_X - 1, Math.floor((t.x + reach) / QUARTER_M) + QUARTERS_X / 2);
      const j0 = Math.max(0, Math.floor((t.z - reach) / QUARTER_M) + QUARTERS_Z / 2), j1 = Math.min(QUARTERS_Z - 1, Math.floor((t.z + reach) / QUARTER_M) + QUARTERS_Z / 2);
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const d = Math.hypot(t.x - (i - QUARTERS_X / 2 + 0.5) * QUARTER_M, t.z - (j - QUARTERS_Z / 2 + 0.5) * QUARTER_M);
          const at = j * QUARTERS_X + i;
          const was = placeOf[at] < 0 ? 0 : towns[placeOf[at]].size;
          if (d < reach && (t.size > was || (t.size === was && d < placeD[at]))) { placeD[at] = d; placeOf[at] = k; }
        }
      }
    }
  }
  // A place's direction and a region's are worked out once each, when first asked for: the search for the nearest
  // main road is the dear part, and nine quarters of a region (or all of a place's) share its answer.
  const placeTurns = new Int8Array(towns.length).fill(-1);
  function placeTurn(k) {
    if (placeTurns[k] < 0) {
      const t = towns[k], turn = turnFromRoad(t.x, t.z);
      placeTurns[k] = turn >= 0 ? turn : Math.floor(cellHash(Math.round(t.x), Math.round(t.z), SALT_TURN) * TURN_STEPS);
    }
    return placeTurns[k];
  }
  const regionTurns = new Map();
  function regionTurn(rx, rz) {
    const key = (rx + 32768) * 65536 + (rz + 32768);
    let turn = regionTurns.get(key);
    if (turn === undefined) {
      const half = REGION_QUARTERS * QUARTER_M / 2;
      turn = turnFromRoad(rx * half * 2 + half, rz * half * 2 + half);
      if (turn < 0) turn = Math.floor(cellHash(rx, rz, SALT_TURN) * TURN_STEPS);
      regionTurns.set(key, turn);
    }
    return turn;
  }
  /** The direction of quarter (qx, qz); `at` is its place in the table, or -1 for one off the map. */
  function workOutTurn(qx, qz, at) {
    if (at >= 0 && placeOf[at] >= 0) return placeTurn(placeOf[at]);
    return regionTurn(Math.floor(qx / REGION_QUARTERS), Math.floor(qz / REGION_QUARTERS));
  }
  /** The direction of the streets at a point: a whole number of TURN_RAD steps, 0 to TURN_STEPS - 1. */
  function turnAt(x, z) {
    const qx = Math.floor(x / QUARTER_M), qz = Math.floor(z / QUARTER_M);
    const i = qx + QUARTERS_X / 2, j = qz + QUARTERS_Z / 2;
    if (i < 0 || j < 0 || i >= QUARTERS_X || j >= QUARTERS_Z) return workOutTurn(qx, qz, -1);
    const at = j * QUARTERS_X + i;
    if (turns[at] < 0) turns[at] = workOutTurn(qx, qz, at);
    return turns[at];
  }
  /**
   * Every quarter's direction as bytes, row by row from the north-west: { width, height, data, quarterM }. Quarter
   * (i, j) covers x from (i - width / 2) * quarterM. For the ground's shader, which then draws the same streets.
   */
  function turnBytes() {
    const data = new Uint8Array(QUARTERS_X * QUARTERS_Z);
    for (let j = 0; j < QUARTERS_Z; j++) {
      for (let i = 0; i < QUARTERS_X; i++) data[j * QUARTERS_X + i] = turnAt((i - QUARTERS_X / 2 + 0.5) * QUARTER_M, (j - QUARTERS_Z / 2 + 0.5) * QUARTER_M);
    }
    return { width: QUARTERS_X, height: QUARTERS_Z, data, quarterM: QUARTER_M };
  }
  /** Metres to the middle line of the nearest main road within reachM, or Infinity. */
  const roadDistance = (x, z, reachM) => nearest(roads, x, z, reachM, null);
  const railDistance = (x, z, reachM) => nearest(rails, x, z, reachM, null);
  /** Metres to the middle line of the nearest street of the grid at a point. */
  function toStreet(x, z) {
    const turn = turnAt(x, z);
    return Math.min(streetDistance(gridU(turn, x, z)), streetDistance(gridV(turn, x, z)));
  }
  return { turnAt, turnBytes, roadDistance, railDistance, toStreet };
}
