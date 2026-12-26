// DRAFT, not yet run or tested, and nothing imports it yet.
// The streets as the map has them: the real street network of data/towns.bin (model/osm-data.js) and a table that
// says in a few steps which pieces of street pass near a point. The terrain shader is to paint the streets from
// the same table (streetsGlsl below repeats `near` line for line), the town model is to stand its rule-placed
// houses along them and keep every wall off the roadway, and the planter is to line them with trees. The trunk and
// primary roads are not in the table: they are data/lines.json's, painted and kept clear by model/roads.js.
import { STREET } from './osm-data.js';

export const STREET_CELLS = 8;          // the table's cells: this many a side in each of the data's tiles (110 m)
export const STREET_REACH_M = 16;       // everything a street paints or is asked about lies within this of its middle line
export const STREET_LIST_W = 2048;      // the list picture's width in texels (one texel a piece of street)
export const STREET_TABLE_W = 2048;     // the cells' picture: the tiles' own table on top, then eight rows a row of blocks
const BLOCKS_A_ROW = STREET_TABLE_W / STREET_CELLS;
const STEPS = 4096;                     // a tile's side in the list's steps
const MOST_IN_CELL = 40;                // a cell lists no more pieces than this
/**
 * Half the roadway of each class of street, metres: [none, main (lines.json's: not in the table), secondary,
 * tertiary, unclassified, residential, service]. The pavement of a town's street lies STREET_PAVEMENT_M beyond.
 */
export const STREET_HALF_M = [0, 4.4, 4.0, 3.5, 3.0, 3.0, 1.9];
export const STREET_PAVEMENT_M = 2.4;

/** True when some part of a piece of line lies inside a box (the slab test, one axis at a time). */
function touchesBox(x0, z0, x1, z1, left, top, right, bottom) {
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
 *   table (Uint32, STREET_TABLE_W wide, tableRows high) and list (Uint16, four a texel, STREET_LIST_W wide,
 *     listRows high): the table as the shader reads it. The first data.rows rows of `table` hold, for each tile,
 *     its block's number + 1 (0: no street near the tile); below them each block is STREET_CELLS x STREET_CELLS
 *     cells, a cell: where its pieces start in the list (low 24 bits) and how many (high 8). A piece in the list:
 *     x0, z0, x1, z1 in steps of tile / 4096 from 4096 steps west and north of the tile's corner (so a
 *     neighbour's piece has no negative number), the class in the top two bits of x0 (low) and z0 (high).
 *   near(x, z, out) -> out { cover: metres inside the edge of the roadway it lies deepest in or nearest to
 *     (negative outside; -Infinity with no street within STREET_REACH_M), d: metres to that street's middle line,
 *     cls, dx, dz: its direction, along: metres from the start of the piece, len: the piece's length,
 *     left: 1 when the point is left of that direction, else -1 }
 *   clear(x, z, marginM) -> true when no roadway comes within marginM of the point (marginM up to 12)
 */
export function createStreets(data) {
  const { tileM, cols, rows } = data;
  const cellM = tileM / STREET_CELLS, perTile = STREET_CELLS * STREET_CELLS;
  const gridW = cols * STREET_CELLS, gridH = rows * STREET_CELLS;
  const originX = -cols / 2 * tileM, originZ = -rows / 2 * tileM;
  const counts = new Uint8Array(cols * rows * perTile);
  const a = { x: 0, z: 0, cls: 0, bridge: false }, b = { x: 0, z: 0, cls: 0, bridge: false };

  /** visit(cell, x0, z0, x1, z1, cls) for every cell a piece of street passes within reach of; cell = tile * perTile + its place in the tile. */
  function eachMeeting(visit) {
    for (let slot = 0; slot < data.tiles; slot++) {
      const n = data.cornersOf(slot);
      let cls = 0;
      for (let k = 0; k < n; k++) {
        data.corner(slot, k, b);
        if (b.cls !== 0) cls = b.cls;
        else if (cls !== STREET.main) {
          const ia = Math.max(0, Math.floor((Math.min(a.x, b.x) - STREET_REACH_M - originX) / cellM)), ib = Math.min(gridW - 1, Math.floor((Math.max(a.x, b.x) + STREET_REACH_M - originX) / cellM));
          const ja = Math.max(0, Math.floor((Math.min(a.z, b.z) - STREET_REACH_M - originZ) / cellM)), jb = Math.min(gridH - 1, Math.floor((Math.max(a.z, b.z) + STREET_REACH_M - originZ) / cellM));
          for (let j = ja; j <= jb; j++) {
            for (let i = ia; i <= ib; i++) {
              const left = originX + i * cellM - STREET_REACH_M, top = originZ + j * cellM - STREET_REACH_M;
              if (!touchesBox(a.x, a.z, b.x, b.z, left, top, left + cellM + 2 * STREET_REACH_M, top + cellM + 2 * STREET_REACH_M)) continue;
              const tile = Math.floor(j / STREET_CELLS) * cols + Math.floor(i / STREET_CELLS);
              visit(tile * perTile + (j % STREET_CELLS) * STREET_CELLS + i % STREET_CELLS, a.x, a.z, b.x, b.z, cls);
            }
          }
        }
        a.x = b.x; a.z = b.z;
      }
    }
  }
  eachMeeting(cell => { if (counts[cell] < MOST_IN_CELL) counts[cell]++; });
  // a block for every tile that has anything, in the order of the tiles; a cell's pieces follow the cells' before it
  const blockOf = new Int32Array(cols * rows).fill(-1);
  let blocks = 0, pieces = 0, busiest = 0;
  for (let tile = 0; tile < cols * rows; tile++) {
    let any = 0;
    for (let c = 0; c < perTile; c++) any += counts[tile * perTile + c];
    if (any > 0) blockOf[tile] = blocks++;
    pieces += any;
  }
  const tableRows = rows + Math.ceil(blocks / BLOCKS_A_ROW) * STREET_CELLS;
  const table = new Uint32Array(STREET_TABLE_W * tableRows);
  const listRows = Math.max(1, Math.ceil(pieces / STREET_LIST_W));
  const list = new Uint16Array(STREET_LIST_W * listRows * 4);
  const cellAt = (block, c) => (rows + Math.floor(block / BLOCKS_A_ROW) * STREET_CELLS + Math.floor(c / STREET_CELLS)) * STREET_TABLE_W + (block % BLOCKS_A_ROW) * STREET_CELLS + c % STREET_CELLS;
  let next = 0;
  for (let tile = 0; tile < cols * rows; tile++) {
    const block = blockOf[tile];
    if (block < 0) continue;
    table[Math.floor(tile / cols) * STREET_TABLE_W + tile % cols] = block + 1;
    for (let c = 0; c < perTile; c++) {
      table[cellAt(block, c)] = next;         // (how many: counted in again as they are written)
      next += counts[tile * perTile + c];
      busiest = Math.max(busiest, counts[tile * perTile + c]);
    }
  }
  eachMeeting((cell, x0, z0, x1, z1, cls) => {
    const tile = Math.floor(cell / perTile), at = cellAt(blockOf[tile], cell % perTile);
    const filled = table[at] >>> 24;
    if (filled >= counts[cell]) return;
    const o = ((table[at] & 0xffffff) + filled) * 4;
    const tx = originX + (tile % cols) * tileM, tz = originZ + Math.floor(tile / cols) * tileM;
    list[o] = Math.round((x0 - tx) / tileM * STEPS) + STEPS | (cls & 3) << 14;
    list[o + 1] = Math.round((z0 - tz) / tileM * STEPS) + STEPS | (cls >> 2) << 14;
    list[o + 2] = Math.round((x1 - tx) / tileM * STEPS) + STEPS;
    list[o + 3] = Math.round((z1 - tz) / tileM * STEPS) + STEPS;
    table[at] += 1 << 24;
  });

  const stepM = tileM / STEPS;
  function near(x, z, out) {
    out.cover = -Infinity; out.d = Infinity; out.cls = 0; out.dx = 1; out.dz = 0; out.along = 0; out.len = 1; out.left = 1;
    const gx = (x - originX) / tileM, gz = (z - originZ) / tileM;
    if (gx < 0 || gz < 0 || gx >= cols || gz >= rows) return out;
    const col = Math.floor(gx), row = Math.floor(gz);
    const block = table[row * STREET_TABLE_W + col];
    if (block === 0) return out;
    const fx = gx - col, fz = gz - row;
    const cell = table[cellAt(block - 1, Math.floor(fz * STREET_CELLS) * STREET_CELLS + Math.floor(fx * STREET_CELLS))];
    const n = cell >>> 24;
    if (n === 0) return out;
    const start = cell & 0xffffff, qx = fx * STEPS + STEPS, qz = fz * STEPS + STEPS;
    for (let k = 0; k < n; k++) {
      const o = (start + k) * 4;
      const ax = list[o] & 0x3fff, az = list[o + 1] & 0x3fff, cls = list[o] >>> 14 | list[o + 1] >>> 14 << 2;
      const abx = list[o + 2] - ax, abz = list[o + 3] - az, apx = qx - ax, apz = qz - az;
      const l2 = abx * abx + abz * abz;
      let t = (apx * abx + apz * abz) / l2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = apx - abx * t, ez = apz - abz * t;
      const d = Math.sqrt(ex * ex + ez * ez) * stepM;
      const cover = STREET_HALF_M[cls] - d;
      if (cover > out.cover) {
        const len = Math.sqrt(l2);
        out.cover = cover; out.d = d; out.cls = cls; out.dx = abx / len; out.dz = abz / len;
        out.along = t * len * stepM; out.len = len * stepM;
        out.left = abx * apz - abz * apx < 0 ? 1 : -1;
      }
    }
    if (out.d > STREET_REACH_M) { out.cover = -Infinity; out.d = Infinity; out.cls = 0; }
    return out;
  }
  const probe = {};
  const clear = (x, z, marginM) => near(x, z, probe).cover < -marginM;
  return { pieces, blocks, busiest, table, tableRows, list, listRows, cols, rows, tileM, near, clear };
}

const glsl = n => (Number.isInteger(n) ? n + '.0' : String(n));

/**
 * `near` for the shader, for the streets it was made from. It needs `uniform highp usampler2D tStreetTable;
 * uniform highp usampler2D tStreetList;` before it (R32UI and RGBA16UI pictures of `table` and `list`).
 *   streetAt(p, dir, len) -> x: metres inside the edge of the roadway the point lies deepest in or nearest to
 *   (-1e4: no street near), y: metres to that street's middle line, with a sign (left of its direction is
 *   positive), z: metres along the piece, w: the class; dir: the way the piece runs; len: how long it is.
 */
export function streetsGlsl(streets) {
  const { cols, rows, tileM } = streets;
  return /* glsl */`
const float STREET_HALF[7]=float[7](${STREET_HALF_M.map(glsl).join(',')});
vec4 streetAt(vec2 p,out vec2 dir,out float len){
  dir=vec2(1.0,0.0);len=1.0;
  vec4 best=vec4(-1e4,1e4,0.0,0.0);
  vec2 g=p/${glsl(tileM)}+vec2(${glsl(cols / 2)},${glsl(rows / 2)});
  if(g.x<0.0||g.y<0.0||g.x>=${glsl(cols)}||g.y>=${glsl(rows)})return best;
  ivec2 tile=ivec2(g);
  uint block=texelFetch(tStreetTable,tile,0).r;
  if(block==0u)return best;
  vec2 f=g-vec2(tile);
  ivec2 c=ivec2(f*${glsl(STREET_CELLS)});
  int b=int(block)-1;
  uint cell=texelFetch(tStreetTable,ivec2((b%${BLOCKS_A_ROW})*${STREET_CELLS}+c.x,${rows}+(b/${BLOCKS_A_ROW})*${STREET_CELLS}+c.y),0).r;
  uint n=cell>>24u;
  if(n==0u)return best;
  int start=int(cell&0xffffffu);
  vec2 q=f*${glsl(STEPS)}+${glsl(STEPS)};
  for(uint k=0u;k<n;k++){
    int i=start+int(k);
    uvec4 s=texelFetch(tStreetList,ivec2(i&${STREET_LIST_W - 1},i/${STREET_LIST_W}),0);
    vec2 a=vec2(s.xy&0x3fffu),ab=vec2(s.zw)-a,ap=q-a;
    uint cls=(s.x>>14u)|((s.y>>14u)<<2u);
    float l2=dot(ab,ab);
    float t=clamp(dot(ap,ab)/l2,0.0,1.0);
    vec2 e=ap-ab*t;
    float d=length(e)*${glsl(tileM / STEPS)};
    float cover=STREET_HALF[cls]-d;
    if(cover>best.x){
      float l=sqrt(l2);
      dir=ab/l;len=l*${glsl(tileM / STEPS)};
      best=vec4(cover,d*(ab.x*ap.y-ab.y*ap.x<0.0?1.0:-1.0),t*len,float(cls));
    }
  }
  if(abs(best.y)>${glsl(STREET_REACH_M)})best=vec4(-1e4,1e4,0.0,0.0);
  return best;
}
`;
}
