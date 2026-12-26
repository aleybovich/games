// Houses along the streets where nobody has drawn any. OpenStreetMap's outlines and the ones from aerial pictures
// leave whole villages empty (between 32.3 and 33.05 E neither has much), though their streets are mapped and the
// land cover says people live there. There a rule stands the houses: a lot every 22 to 30 m along both sides of
// each street, its house set back and facing the lane, a shed or a summer kitchen behind some. What comes out are
// outlines like those of data/towns.bin, so model/osm-town.js treats them all alike. Nothing is random: the same
// tile always holds the same lots. Pure.
import { CLASS, STREET } from './osm-data.js';
import { STREET_HALF_M } from './osm-streets.js';
import { cellHash } from './pattern.js';
import { SHORE } from './ground.js';

const LOT_LEAST_M = 21, LOT_MORE_M = 8;       // a lot's width along the street, and how much more it may have
const END_M = 9;                              // no house stands nearer than this to the end of its street
const YARD_M = 4.5, YARD_MORE_M = 4.5;        // from the edge of the roadway to the house's front wall
const EMPTY_SHARE = 0.07;                     // a lot is left empty this often
const SHED_SHARE = 0.55;                      // and has something behind its house this often
const APART_M = 15;                           // a drawn building nearer than this to where the house would stand: somebody drew this street
const BIG_CLEAR_M = 35;                       // no cottage is made up this near to a block of flats, a school, a works
const BIG_M2 = 350, BIG_LEVELS = 3;
const LIVED_IN = 0.5;                         // painted town, the least for a house by a road
const LIVED_IN_LANE = 0.04;                   // and by a street the map calls residential (its name says that people live there)
const FOREST_MAX = 0.6;
const ROAD_CLEAR_M = 14, RAIL_CLEAR_M = 22;   // from the middle of a main road, of a railway
const SALT = 700;
const CELL_M = 40, SIDE = 24, EDGE_M = 90;    // the buildings already there are filed under squares, those up to EDGE_M outside the tile in its outer ones

/**
 * createLots({ data, streets, land }) -> { lotsIn(col, row, visit) }: visit(x, z, turn, wide, deep, cls) for every
 * house and shed the rule stands in the tile, all wholly inside it. streets: model/osm-streets.js; land: { built,
 * wet, forest, keptOut, roadClear } as model/world.js gives it to the towns.
 */
export function createLots({ data, streets, land }) {
  const { tileM } = data;
  const head = new Int32Array(SIDE * SIDE);
  let next = new Int32Array(4096), bx = new Float32Array(4096), bz = new Float32Array(4096), br = new Float32Array(4096), count = 0;
  let left = 0, top = 0, most = 0;
  const a = {}, b = {}, one = {};
  const cellOf = v => Math.max(0, Math.min(SIDE - 1, Math.floor(v / CELL_M) + 1));

  function file(x, z, r) {
    const lx = x - left, lz = z - top;
    if (lx < -EDGE_M || lz < -EDGE_M || lx > tileM + EDGE_M || lz > tileM + EDGE_M) return;
    if (count === next.length) {
      const wider = (from, Type) => { const to = new Type(from.length * 2); to.set(from); return to; };
      next = wider(next, Int32Array); bx = wider(bx, Float32Array); bz = wider(bz, Float32Array); br = wider(br, Float32Array);
    }
    most = Math.max(most, r);
    const cell = cellOf(lz) * SIDE + cellOf(lx);
    bx[count] = lx; bz[count] = lz; br[count] = r;
    next[count] = head[cell];
    head[cell] = count++;
  }
  function free(x, z, r) {
    const lx = x - left, lz = z - top, ci = cellOf(lx), cj = cellOf(lz), reach = Math.ceil((most + r) / CELL_M);
    for (let j = Math.max(0, cj - reach); j <= Math.min(SIDE - 1, cj + reach); j++) {
      for (let i = Math.max(0, ci - reach); i <= Math.min(SIDE - 1, ci + reach); i++) {
        for (let k = head[j * SIDE + i]; k >= 0; k = next[k]) {
          if (Math.hypot(bx[k] - lx, bz[k] - lz) < br[k] + r) return false;
        }
      }
    }
    return true;
  }
  /** The buildings of the tile and of those round it that reach near its edge. */
  function fileDrawn(col, row) {
    head.fill(-1);
    count = 0; most = 0;
    left = col * tileM; top = row * tileM;
    for (let j = row - 1; j <= row + 1; j++) {
      for (let i = col - 1; i <= col + 1; i++) {
        const slot = data.slotAt(i, j);
        if (slot < 0) continue;
        const n = data.buildingsOf(slot);
        for (let k = 0; k < n; k++) {
          data.building(slot, k, one);
          // (a long building counts as a row of rounds along it)
          const long = Math.max(one.wide, one.deep) / 2, short = Math.min(one.wide, one.deep) / 2, steps = Math.ceil(long / Math.max(short, 6));
          const big = one.wide * one.deep > BIG_M2 || one.levels >= BIG_LEVELS || one.cls === CLASS.apartments || one.cls === CLASS.church;
          const cos = Math.cos(one.turn), sin = Math.sin(one.turn), wide = one.wide >= one.deep;
          for (let s = 0; s < steps; s++) {
            const at = (long - Math.min(short, long)) * (steps === 1 ? 0 : 2 * s / (steps - 1) - 1);
            file(one.x + at * (wide ? cos : sin), one.z + at * (wide ? -sin : cos), big ? short + BIG_CLEAR_M : short);
          }
        }
      }
    }
  }
  const dryClear = (x, z, cos, sin, halfX, halfZ) => {
    for (let c = 0; c < 4; c++) {
      const lx = c & 1 ? halfX : -halfX, lz = c & 2 ? halfZ : -halfZ;
      const px = x + lx * cos + lz * sin, pz = z - lx * sin + lz * cos;
      if (land.wet(px, pz) > SHORE) return false;
    }
    return !land.keptOut(x, z, Math.max(halfX, halfZ)) && land.roadClear(x, z, ROAD_CLEAR_M, RAIL_CLEAR_M) && streets.boxClear(x, z, cos, sin, halfX + 1, halfZ + 1);
  };
  const inTile = (x, z, r) => x - r > left && z - r > top && x + r < left + tileM && z + r < top + tileM;

  /** One lot: the street passes (sx, sz) running (ux, uz); side 1 is on its right hand. */
  function stand(sx, sz, ux, uz, side, cls, i, j, salt, visit) {
    const H = k => cellHash(i, j, SALT + salt * 16 + k);
    if (H(0) < EMPTY_SHARE) return;
    const nx = -uz * side, nz = ux * side;          // away from the street
    const wide = 8.5 + Math.floor(H(1) * 5), deep = 7.5 + Math.floor(H(2) * 3);
    const back = STREET_HALF_M[cls] + YARD_M + H(3) * YARD_MORE_M + deep / 2;
    const x = sx + nx * back, z = sz + nz * back, r = Math.hypot(wide, deep) / 2;
    if (!inTile(x, z, r)) return;
    if (land.built(x, z) < (cls === STREET.residential ? LIVED_IN_LANE : LIVED_IN) || land.forest(x, z) > FOREST_MAX) return;
    if (!free(x, z, APART_M)) return;
    const turn = Math.atan2(nx, nz), cos = Math.cos(turn), sin = Math.sin(turn);
    if (!dryClear(x, z, cos, sin, wide / 2, deep / 2)) return;
    visit(x, z, turn, wide, deep, CLASS.house);
    lots[lotCount * 3] = x; lots[lotCount * 3 + 1] = z; lots[lotCount * 3 + 2] = r;
    lotCount++;
    if (H(4) > SHED_SHARE) return;
    const sw = 4 + Math.floor(H(5) * 4), sd = 3.5 + Math.floor(H(6) * 2), aside = (H(7) < 0.5 ? -1 : 1) * (2 + H(8) * 4);
    const out = back + deep / 2 + 4 + H(9) * 7 + sd / 2;
    const px = sx + nx * out + ux * aside, pz = sz + nz * out + uz * aside, pr = Math.hypot(sw, sd) / 2;
    if (!inTile(px, pz, pr) || !free(px, pz, pr + 2) || land.forest(px, pz) > FOREST_MAX || !dryClear(px, pz, cos, sin, sw / 2, sd / 2)) return;
    visit(px, pz, turn, sw, sd, CLASS.shed);
    lots[lotCount * 3] = px; lots[lotCount * 3 + 1] = pz; lots[lotCount * 3 + 2] = pr;
    lotCount++;
  }
  // what one street has put down is filed when the street is done: the lots of one street keep their distance by themselves
  const lots = new Float64Array(3 * 1024);
  let lotCount = 0;
  const xs = new Float64Array(8192), zs = new Float64Array(8192);

  function alongStreet(n, cls, visit) {
    let length = 0;
    for (let k = 1; k < n; k++) length += Math.hypot(xs[k] - xs[k - 1], zs[k] - zs[k - 1]);
    if (length < 2 * END_M + 4) return;
    const i = Math.round((xs[0] + xs[n - 1]) * 2), j = Math.round((zs[0] + zs[n - 1]) * 2);      // the street's own number
    for (let side = -1; side <= 1; side += 2) {
      let at = END_M + cellHash(i, j, SALT + side) * 6, k = 1, before = 0;
      for (let lot = 0; at < length - END_M && lotCount < 1000; lot++) {
        let piece = Math.hypot(xs[k] - xs[k - 1], zs[k] - zs[k - 1]);
        while (at > before + piece && k < n - 1) { before += piece; k++; piece = Math.hypot(xs[k] - xs[k - 1], zs[k] - zs[k - 1]); }
        const ux = (xs[k] - xs[k - 1]) / piece, uz = (zs[k] - zs[k - 1]) / piece;
        stand(xs[k - 1] + ux * (at - before), zs[k - 1] + uz * (at - before), ux, uz, side, cls, i, j, lot * 2 + (side > 0 ? 1 : 0), visit);
        at += LOT_LEAST_M + cellHash(i, j, SALT + 9 + lot * 2 + side) * LOT_MORE_M;
      }
    }
    for (let k = 0; k < lotCount; k++) file(lots[k * 3], lots[k * 3 + 1], lots[k * 3 + 2]);
    lotCount = 0;
  }
  function lotsIn(col, row, visit) {
    const slot = data.slotAt(col, row);
    if (slot < 0 || data.cornersOf(slot) === 0) return;
    fileDrawn(col, row);
    const n = data.cornersOf(slot);
    let run = 0, cls = 0;
    const flush = () => { if (run > 1 && cls !== STREET.main && cls !== STREET.service) alongStreet(run, cls, visit); };
    for (let k = 0; k < n; k++) {
      data.corner(slot, k, a);
      if (a.cls !== 0) { flush(); run = 0; cls = a.cls; }
      if (run > 0 && a.x === xs[run - 1] && a.z === zs[run - 1]) continue;
      xs[run] = a.x; zs[run++] = a.z;
    }
    flush();
  }
  return { lotsIn };
}
