// The streets as the map has them: the real street network of data/towns.bin (model/osm-data.js), and for each of
// the data's tiles a table that says in a few steps which pieces of street pass near a point. A tile's table is
// worked out when it is first asked about. The terrain shader paints the streets from the same tables, those of the
// tiles round the eye (engine/street-map.js; streetsGlsl below repeats `near` line for line), and everyone who must
// keep off a roadway asks `clear`. The trunk and primary roads are not here: they are data/lines.json's, painted and
// kept clear by model/roads.js. Pure.
import { STREET, CLASS } from './osm-data.js';
import { TOWNS } from './places.js';

export const STREET_CELLS = 16;         // a table's cells: this many a side in each of the data's tiles (55 m)
export const STREET_REACH_M = 11;       // everything a street paints or is asked about lies within this of its middle line
export const STREET_MOST = 2048;        // a tile's table lists no more pieces of street than this (the busiest: 1,400)
export const STREET_STEPS = 4096;       // a tile's side in the list's steps
export const LAMP_ROUND_M = 52;          // lamps stand every half of this, the sides in turn: a piece knows how far along its street it starts, counted round this
const PHASES = 32;
const URBAN_M = [0, 0, 800, 3500], URBAN_EDGE_M = 700;      // by size of place (places.js): how far from its middle all is a town's, and how softly that ends
const TALL_LEVELS = 4, TALL_M2 = 500, TALL_REACH_M = 350, TALL_KEPT = 120;
const NONE = [];
const KEPT = 40;                        // tiles kept worked out
/**
 * Half the roadway of each class of street, metres: [none, main (lines.json's: not in the tables), secondary,
 * tertiary, unclassified, residential, service]. The pavement of a town's street lies STREET_PAVEMENT_M beyond.
 */
export const STREET_HALF_M = [0, 4.4, 4.0, 3.5, 3.0, 2.8, 1.9];
export const STREET_PAVEMENT_M = 2.4;

/** True when some part of a piece of line lies inside a box (the slab test, one axis at a time). */
export function touchesBox(x0, z0, x1, z1, left, top, right, bottom) {
  let from = 0, to = 1;
  const dx = x1 - x0, dz = z1 - z0;
  if (dx === 0) { if (x0 < left || x0 > right) return false; } else {
    const a = (left - x0) / dx, b = (right - x0) / dx;
    from = Math.max(from, Math.min(a, b)); to = Math.min(to, Math.max(a, b));
  }
  if (dz === 0) { if (z0 < top || z0 > bottom) return false; } else {
    const a = (top - z0) / dz, b = (bottom - z0) / dz;
    from = Math.max(from, Math.min(a, b)); to = Math.min(to, Math.max(a, b));
  }
  return from <= to;
}

/**
 * createStreets(data) -> the streets. data: model/osm-data.js createTownData.
 *   tileAt(col, row) -> the table of a tile, or null where no street comes near it: { col, row, n (pieces),
 *     cells (Uint16, two a cell, STREET_CELLS x STREET_CELLS: where its pieces start in the list, how many),
 *     list (Uint16, four a piece) }. It is the caller's until some KEPT other tiles have been asked for.
 *     A piece: x0, z0, x1, z1 in steps of tile / 4096 from 4096 steps west and north of the tile's corner (so a
 *     neighbour's piece has no negative number), the class in the top two bits of x0 (low) and z0 (high), and in
 *     those of x1 (low), z1 and the last of z0 where it starts along its street (LAMP_ROUND_M / 32 a step).
 *   near(x, z, out) -> out { cover: metres inside the edge of the roadway it lies deepest in or nearest to
 *     (negative outside; -Infinity with no street within STREET_REACH_M), d: metres to that street's middle line,
 *     cls, dx, dz: its direction, along: metres from the start of the piece, len: the piece's length,
 *     left: 1 when the point is left of that direction, else -1 }
 *   clear(x, z, marginM) -> true when no roadway comes within marginM of the point (marginM up to 5)
 *   boxClear(x, z, cos, sin, halfX, halfZ) -> true when no roadway reaches into the box turned so
 */
export function createStreets(data) {
  const { tileM, cols, rows } = data;
  const perTile = STREET_CELLS * STREET_CELLS, cellM = tileM / STREET_CELLS, stepM = tileM / STREET_STEPS;
  const a = { x: 0, z: 0, cls: 0, bridge: false }, b = { x: 0, z: 0, cls: 0, bridge: false };
  const kept = new Map();
  const counts = new Uint16Array(perTile), filled = new Uint16Array(perTile);
  let visitor = null;

  /** visitor(cell, x0, z0, x1, z1, cls) for every cell of the tile that a piece of street comes within reach of. */
  function eachMeeting(col, row) {
    const left = col * tileM, top = row * tileM;
    for (let j = row - 1; j <= row + 1; j++) {
      for (let i = col - 1; i <= col + 1; i++) {
        const slot = data.slotAt(i, j);
        if (slot < 0) continue;
        const n = data.cornersOf(slot);
        let cls = 0, along = 0;
        for (let k = 0; k < n; k++) {
          data.corner(slot, k, b);
          if (b.cls !== 0) { cls = b.cls; along = 0; } else if (cls !== STREET.main) {
            const ia = Math.max(0, Math.floor((Math.min(a.x, b.x) - STREET_REACH_M - left) / cellM)), ib = Math.min(STREET_CELLS - 1, Math.floor((Math.max(a.x, b.x) + STREET_REACH_M - left) / cellM));
            const ja = Math.max(0, Math.floor((Math.min(a.z, b.z) - STREET_REACH_M - top) / cellM)), jb = Math.min(STREET_CELLS - 1, Math.floor((Math.max(a.z, b.z) + STREET_REACH_M - top) / cellM));
            for (let cj = ja; cj <= jb; cj++) {
              for (let ci = ia; ci <= ib; ci++) {
                const x = left + ci * cellM - STREET_REACH_M, z = top + cj * cellM - STREET_REACH_M;
                if (touchesBox(a.x, a.z, b.x, b.z, x, z, x + cellM + 2 * STREET_REACH_M, z + cellM + 2 * STREET_REACH_M)) visitor(cj * STREET_CELLS + ci, a.x - left, a.z - top, b.x - left, b.z - top, cls, along);
              }
            }
            along += Math.hypot(b.x - a.x, b.z - a.z);
          }
          a.x = b.x; a.z = b.z;
        }
      }
    }
  }
  const count = cell => { counts[cell]++; };
  let cells = null, list = null;
  const step = v => Math.round(v / stepM) + STREET_STEPS;
  function write(cell, x0, z0, x1, z1, cls, along) {
    if (filled[cell] >= counts[cell]) return;
    const phase = Math.floor(along % LAMP_ROUND_M / LAMP_ROUND_M * PHASES);
    const o = (cells[cell * 2] + filled[cell]++) * 4;
    list[o] = step(x0) | (cls & 3) << 14;
    list[o + 1] = step(z0) | (cls >> 2) << 14 | (phase >> 4) << 15;
    list[o + 2] = step(x1) | (phase & 3) << 14;
    list[o + 3] = step(z1) | (phase >> 2 & 3) << 14;
  }
  function make(col, row) {
    counts.fill(0);
    visitor = count;
    eachMeeting(col, row);
    let n = 0;
    for (let c = 0; c < perTile; c++) { counts[c] = Math.min(counts[c], STREET_MOST - n); n += counts[c]; }
    if (n === 0) return null;
    cells = new Uint16Array(perTile * 2);
    list = new Uint16Array(n * 4);
    for (let c = 0, next = 0; c < perTile; c++) { cells[c * 2] = next; cells[c * 2 + 1] = counts[c]; next += counts[c]; }
    filled.fill(0);
    visitor = write;
    eachMeeting(col, row);
    return { col, row, n, cells, list };
  }
  let last = null, lastKey = -1;
  function tileAt(col, row) {
    const key = (row + rows / 2) * cols + col + cols / 2;
    if (key === lastKey) return last;
    if (kept.has(key)) last = kept.get(key);
    else {
      last = make(col, row);
      if (kept.size >= KEPT) kept.delete(kept.keys().next().value);
      kept.set(key, last);
    }
    lastKey = key;
    return last;
  }

  function near(x, z, out) {
    out.cover = -Infinity; out.d = Infinity; out.cls = 0; out.dx = 1; out.dz = 0; out.along = 0; out.len = 1; out.left = 1;
    const col = Math.floor(x / tileM), row = Math.floor(z / tileM);
    const tile = tileAt(col, row);
    if (tile === null) return out;
    const fx = x / tileM - col, fz = z / tileM - row;
    const cell = Math.floor(fz * STREET_CELLS) * STREET_CELLS + Math.floor(fx * STREET_CELLS);
    const n = tile.cells[cell * 2 + 1], pieces = tile.list;
    const qx = fx * STREET_STEPS + STREET_STEPS, qz = fz * STREET_STEPS + STREET_STEPS;
    for (let o = tile.cells[cell * 2] * 4, end = o + n * 4; o < end; o += 4) {
      const ax = pieces[o] & 0x3fff, az = pieces[o + 1] & 0x3fff, cls = pieces[o] >>> 14 | (pieces[o + 1] >>> 14 & 1) << 2;
      const abx = (pieces[o + 2] & 0x3fff) - ax, abz = (pieces[o + 3] & 0x3fff) - az, apx = qx - ax, apz = qz - az;
      const l2 = Math.max(1, abx * abx + abz * abz);
      let t = (apx * abx + apz * abz) / l2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = apx - abx * t, ez = apz - abz * t;
      const d = Math.sqrt(ex * ex + ez * ez) * stepM;
      const cover = STREET_HALF_M[cls] - d;
      if (cover > out.cover && d <= STREET_REACH_M) {
        const len = Math.sqrt(l2);
        out.cover = cover; out.d = d; out.cls = cls; out.dx = abx / len; out.dz = abz / len;
        out.along = t * len * stepM; out.len = len * stepM;
        out.left = abx * apz - abz * apx < 0 ? 1 : -1;
      }
    }
    return out;
  }
  const probe = {};
  const clear = (x, z, marginM) => near(x, z, probe).cover < -marginM;
  /** (the box is walked along its longer side in steps no roadway could pass between unseen) */
  function boxClear(x, z, cos, sin, halfX, halfZ) {
    const long = Math.max(halfX, halfZ), short = Math.min(halfX, halfZ), alongX = halfX >= halfZ;
    const lanes = Math.max(1, Math.ceil(short / 3)), r = short / lanes;
    const steps = Math.max(1, Math.ceil(long / 3));
    for (let j = 0; j < lanes; j++) {
      const across = -short + (2 * j + 1) * r;
      for (let i = 0; i <= steps; i++) {
        const at = (long - Math.min(r, long)) * (2 * i / steps - 1);
        const lx = alongX ? at : across, lz = alongX ? across : at;
        if (!clear(x + lx * cos + lz * sin, z - lx * sin + lz * cos, r)) return false;
      }
    }
    return true;
  }
  // ---- how much of a town a place is

  const tall = new Map(), one = {};
  /** The middles of a tile's blocks of flats and other tall buildings (x, z in turn). */
  function tallIn(col, row) {
    const slot = data.slotAt(col, row);
    if (slot < 0) return NONE;
    let found = tall.get(slot);
    if (!found) {
      found = [];
      for (let k = 0, n = data.buildingsOf(slot); k < n; k++) {
        data.building(slot, k, one);
        if (one.levels >= TALL_LEVELS || (one.cls === CLASS.apartments && one.wide * one.deep > TALL_M2)) found.push(one.x, one.z);
      }
      if (tall.size >= TALL_KEPT) tall.delete(tall.keys().next().value);
      tall.set(slot, found);
    }
    return found;
  }
  /** 0 in the country and in a village, 1 in a town: in the middle of one, or with several blocks of flats round it. */
  function urbanAt(x, z) {
    let urban = 0;
    for (let i = 0; i < TOWNS.length; i++) {
      const reach = URBAN_M[TOWNS[i].size];
      if (reach > 0) urban = Math.max(urban, (reach - Math.hypot(TOWNS[i].x - x, TOWNS[i].z - z)) / URBAN_EDGE_M);
    }
    if (urban >= 1) return 1;
    let near = 0;
    const col0 = Math.floor((x - TALL_REACH_M) / tileM), col1 = Math.floor((x + TALL_REACH_M) / tileM), row1 = Math.floor((z + TALL_REACH_M) / tileM);
    for (let row = Math.floor((z - TALL_REACH_M) / tileM); row <= row1; row++) {
      for (let col = col0; col <= col1; col++) {
        const at = tallIn(col, row);
        for (let k = 0; k < at.length; k += 2) near += Math.max(0, 1 - Math.hypot(at[k] - x, at[k + 1] - z) / TALL_REACH_M);
      }
    }
    return Math.min(1, Math.max(0, urban, (near - 0.8) / 1.2));
  }

  return { tileM, cols, rows, tileAt, near, clear, boxClear, urbanAt };
}

const glsl = n => (Number.isInteger(n) ? n + '.0' : String(n));

/**
 * `near` for the shader. It needs before it: `uniform highp usampler2D tStreetCells, tStreetList; uniform ivec2
 * uStreetTile;` (engine/street-map.js: a square of `side` tiles round the eye, middle tile uStreetTile, each tile's
 * table in the place its number gives when counted round and round; a tile's list is `listRows` rows of `listW`).
 *   streetAt(p, dir, urban) -> x: metres inside the edge of the roadway the point lies deepest in or nearest to
 *   (-1e4: no street near), y: metres to that street's middle line, with a sign (left of its direction is
 *   positive), z: metres along the street, counted round LAMP_ROUND_M, w: the class; dir: the way the piece runs;
 *   urban: 0 in a village or the country to 1 in a town, whether there is a street near or not.
 */
export function streetsGlsl({ side, listW, listRows }, tileM) {
  return /* glsl */`
const float STREET_HALF[7]=float[7](${STREET_HALF_M.map(glsl).join(',')});
vec4 streetAt(vec2 p,out vec2 dir,out float urban){
  dir=vec2(1.0,0.0);
  urban=0.0;
  vec4 best=vec4(-1e4,1e4,0.0,0.0);
  vec2 g=p/${glsl(tileM)};
  ivec2 tile=ivec2(floor(g)),off=abs(tile-uStreetTile);
  if(max(off.x,off.y)>${(side - 1) / 2})return best;
  ivec2 slot=(tile+${side * 100})%${side};
  vec2 f=g-vec2(tile);
  uvec4 cell=texelFetch(tStreetCells,slot*${STREET_CELLS}+min(ivec2(f*${glsl(STREET_CELLS)}),${STREET_CELLS - 1}),0);
  urban=float(cell.b)/255.0;
  int start=(slot.y*${side}+slot.x)*${listW * listRows}+int(cell.r);
  vec2 q=f*${glsl(STREET_STEPS)}+${glsl(STREET_STEPS)};
  for(uint k=0u;k<cell.g;k++){
    int i=start+int(k);
    uvec4 s=texelFetch(tStreetList,ivec2(i%${listW},i/${listW}),0);
    vec2 a=vec2(s.xy&0x3fffu),ab=vec2(s.zw&0x3fffu)-a,ap=q-a;
    uint cls=(s.x>>14u)|((s.y>>14u&1u)<<2u);
    float l2=max(1.0,dot(ab,ab));
    float t=clamp(dot(ap,ab)/l2,0.0,1.0);
    float d=length(ap-ab*t)*${glsl(tileM / STREET_STEPS)};
    float cover=STREET_HALF[cls]-d;
    if(cover>best.x&&d<=${glsl(STREET_REACH_M)}){
      float l=sqrt(l2);
      dir=ab/l;
      uint phase=(s.z>>14u)|((s.w>>14u)<<2u)|((s.y>>15u)<<4u);
      best=vec4(cover,ab.x*ap.y-ab.y*ap.x<0.0?d:-d,float(phase)*${glsl(LAMP_ROUND_M / PHASES)}+t*l*${glsl(tileM / STREET_STEPS)},float(cls));
    }
  }
  return best;
}
`;
}
