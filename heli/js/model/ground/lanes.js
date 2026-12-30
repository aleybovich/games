// The lanes of a front, read from its baked file (js/regions/<id>/lanes.js, made by tools/bake-lanes.mjs): where a step of a
// lane is on the map, what ground it is, which villages and places lie there. Pure, and without the map itself.
//
//   column   a way across the line that one could walk; neighbouring ones never cross. A number, also between two (3.5)
//   step     how far along it: 0 is the line of the first day, + into our ground, - into theirs; about 500 m each
//   lane     `laneColumns` columns side by side, the piece of front that fights as one
const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const VALUE = new Map([...DIGITS].map((digit, i) => [digit, i]));
/** The steps at which a column's place is kept; between them it is straight. */
export const LEVELS = [-50, -40, -30, -22, -15, -10, -6, -3, 0, 3, 6, 10, 15, 22, 30, 40, 50];
export const STEP_M = 500;                    // of walk over good ground: really 300 to 800
export const STEPS = 50;                      // to either side
const UNIT_M = 10;                            // places are kept to this
const ZERO = LEVELS.indexOf(0);

// ---- packing ----------------------------------------------------------------------------------------------------

const toDigits = (number, count) => { let out = ''; for (let i = 0; i < count; i++) { out = DIGITS[number & 63] + out; number >>= 6; } return out; };
const fromDigits = (text, at, count) => { let out = 0; for (let i = 0; i < count; i++) out = out * 64 + VALUE.get(text[at + i]); return out; };
const MIDDLE = 131072, STRIDE = 2048;
/** Columns, each a point [x, z] a level, as text: a row a column. First the place on today's line (three digits a number), then the steps from there out to either side, each from the one before (two). */
export function packMesh(columns) {
  return columns.map(points => {
    const now = points.map(point => point.map(v => Math.round(v / UNIT_M)));
    const row = now[ZERO].map(v => toDigits(v + MIDDLE, 3));
    for (const go of [-1, 1]) for (let k = ZERO + go; k >= 0 && k < LEVELS.length; k += go) row.push(...now[k].map((v, a) => toDigits(v - now[k - go][a] + STRIDE, 2)));
    return row.join('');
  });
}
function openMesh(rows) {
  const x = new Float64Array(rows.length * LEVELS.length), z = new Float64Array(x.length);
  rows.forEach((row, c) => {
    const zero = c * LEVELS.length + ZERO;
    x[zero] = (fromDigits(row, 0, 3) - MIDDLE) * UNIT_M;
    z[zero] = (fromDigits(row, 3, 3) - MIDDLE) * UNIT_M;
    let at = 6;
    for (const go of [-1, 1]) for (let k = ZERO + go; k >= 0 && k < LEVELS.length; k += go, at += 4) {
      const i = c * LEVELS.length + k;
      x[i] = x[i - go] + (fromDigits(row, at, 2) - STRIDE) * UNIT_M;
      z[i] = z[i - go] + (fromDigits(row, at + 2, 2) - STRIDE) * UNIT_M;
    }
  });
  return { x, z };
}
// what lies on a step, in two digits: share under water (0-7), ways that meet water (0-3), wood (0-3), houses (0-3), height over the land round it (0-3), road (0-1)
const level = (value, tops) => { let k = 0; while (k < tops.length && value > tops[k]) k += 1; return k; };
const WATER = [0.03, 0.08, 0.16, 0.3, 0.5, 0.7, 0.9], CROSSING = [0.1, 0.35, 0.7], WOOD = [0.12, 0.3, 0.55], BUILT = [0.05, 0.15, 0.32], HEIGHT = [-4, 4, 12], ROAD = [0.05];
export const packGround = steps => steps.map(one => toDigits(level(one.water, WATER) << 9 | level(one.crossing, CROSSING) << 7 | level(one.wood, WOOD) << 5
  | level(one.built, BUILT) << 3 | level(one.height, HEIGHT) << 1 | level(one.road, ROAD), 2)).join('');
const openStep = bits => ({ water: [0, 0.05, 0.12, 0.23, 0.4, 0.6, 0.8, 1][bits >> 9 & 7], crossing: [0, 0.2, 0.5, 0.9][bits >> 7 & 3], wood: [0, 0.2, 0.42, 0.75][bits >> 5 & 3], built: [0, 0.1, 0.22, 0.45][bits >> 3 & 3], height: (bits >> 1 & 3) - 1, road: bits & 1 });

// ---- reading ----------------------------------------------------------------------------------------------------

/** A front's lanes, ready for use. Everything in it is fixed: the war's state is kept elsewhere. */
export function readLanes(data) {
  const { x, z } = openMesh(data.mesh), columns = data.mesh.length, K = LEVELS.length, perLane = data.laneColumns, count = data.ends.length;
  /** Which level a step lies above. */
  const under = new Uint8Array(STEPS * 2 + 1);
  for (let s = -STEPS, k = 0; s <= STEPS; s++) { while (k < K - 2 && LEVELS[k + 1] <= s) k += 1; under[s + STEPS] = k; }
  /** The place of a step (a fraction too) on a whole column, into out [x, z]. */
  function onColumn(c, step, out) {
    const s = step < -STEPS ? -STEPS : step > STEPS ? STEPS : step, k = under[Math.floor(s) + STEPS], t = (s - LEVELS[k]) / (LEVELS[k + 1] - LEVELS[k]), i = c * K + k;
    out[0] = x[i] + (x[i + 1] - x[i]) * t;
    out[1] = z[i] + (z[i + 1] - z[i]) * t;
    return out;
  }
  const left = [0, 0], right = [0, 0];
  function pointAt(column, step, out) {
    const c = Math.min(columns - 2, Math.max(0, Math.floor(column))), t = column - c;
    onColumn(c, step, left);
    onColumn(c + 1, step, right);
    out[0] = left[0] + (right[0] - left[0]) * t;
    out[1] = left[1] + (right[1] - left[1]) * t;
    return out;
  }
  /** Which column and step a point of the map is at, or null when no lane goes there. */
  function locate(px, pz) {
    let best = null, bestOut = 0.02;
    for (let c = 0; c + 1 < columns; c++) for (let k = 0; k + 1 < K; k++) {
      const i = c * K + k, j = i + K, ax = x[i], az = z[i], bx = x[j], bz = z[j], cx = x[j + 1], cz = z[j + 1], dx = x[i + 1], dz = z[i + 1];
      if (px < Math.min(ax, bx, cx, dx) - 60 || px > Math.max(ax, bx, cx, dx) + 60 || pz < Math.min(az, bz, cz, dz) - 60 || pz > Math.max(az, bz, cz, dz) + 60) continue;
      // u across from column to column, v along: the point of the bent four-cornered field, found by Newton's way
      let u = 0.5, v = 0.5;
      for (let n = 0; n < 12; n++) {
        const fx = ax + (bx - ax) * u + (dx - ax) * v + (ax - bx + cx - dx) * u * v - px, fz = az + (bz - az) * u + (dz - az) * v + (az - bz + cz - dz) * u * v - pz;
        const xu = bx - ax + (ax - bx + cx - dx) * v, xv = dx - ax + (ax - bx + cx - dx) * u, zu = bz - az + (az - bz + cz - dz) * v, zv = dz - az + (az - bz + cz - dz) * u, det = xu * zv - xv * zu;
        if (Math.abs(det) < 1e-6) break;
        u -= (fx * zv - fz * xv) / det;
        v -= (fz * xu - fx * zu) / det;
      }
      const out = Math.max(0, -u, u - 1, -v, v - 1);
      if (!(out < bestOut)) continue;
      bestOut = out;
      best = { column: c + u, step: LEVELS[k] + (LEVELS[k + 1] - LEVELS[k]) * v };
    }
    return best;
  }
  const ground = data.ground.map(row => Array.from({ length: row.length / 2 }, (unused, i) => openStep(fromDigits(row, i * 2, 2))));
  // how long each step of a lane really is, along its middle columns
  const stepM = [], a = [0, 0], b = [0, 0];
  for (let l = 0; l < count; l++) {
    const row = [];
    for (let s = -STEPS; s < STEPS; s++) {
      let sum = 0;
      for (let c = 1; c < perLane; c++) { onColumn(l * perLane + c, s, a); onColumn(l * perLane + c, s + 1, b); sum += Math.hypot(b[0] - a[0], b[1] - a[1]); }
      row.push(sum / (perLane - 1));
    }
    stepM.push(row);
  }
  return {
    id: data.id, count, columns, perLane, x, z, ends: data.ends, ground, stepM, coast: data.coast, villages: data.villages, sites: data.sites, theirs: data.theirs,
    worldWM: data.worldWM, worldHM: data.worldHM, gridW: data.gridW, gridH: data.gridH, zeroAt: ZERO, onColumn, pointAt, locate,
  };
}
