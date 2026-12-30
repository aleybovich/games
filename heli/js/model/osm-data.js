// The real towns as they are shipped: data/towns.bin (tools/bake-towns.py writes it from OpenStreetMap and from
// outlines drawn off aerial pictures), read once and never changed. Every building is an oriented rectangle, every
// street a line, and all of it lies in tiles of TILE_M, so whoever asks about a piece of ground reads only that
// tile's numbers out of the file's own bytes: nothing is copied and nothing is unpacked until it is asked for.
// The layout of the file is written down in the tool, beside the code that makes it. Pure.

/** The classes a building's tags come to (the tool's CLASSES). */
export const CLASS = {
  other: 0, house: 1, apartments: 2, industrial: 3, garage: 4, shed: 5, school: 6, church: 7, retail: 8, public: 9,
  hospital: 10, station: 11, ruins: 12,
};
/** What a mark is (the tool's MARKS): a thing the map says stands out. */
export const MARK = ['', 'cathedral', 'theatre', 'station', 'mast', 'waterTower', 'elevator', 'chimney', 'church'];
/** The streets' classes. A main road is also one of data/lines.json's, which is where the ground paints it from. */
export const STREET = { main: 1, secondary: 2, tertiary: 3, unclassified: 4, residential: 5, service: 6 };
const MAGIC = 0x32544853;             // 'SHT2'
const HEADER_BYTES = 40, ENTRY_BYTES = 12, BUILDING_BYTES = 8, CORNER_BYTES = 4, MARK_BYTES = 12, SMALL_BYTES = 5;
const SMALL_STEPS = 2048, SMALL_TURNS = 256, SMALL_LEAST_M = 3;
const TURNS = 512, SIDE_M = 0.5;
export const OUTLINE_REACH_M = 511 * SIDE_M * Math.SQRT1_2;     // two nine-bit sides, middle to corner

/**
 * createTownData(buffer) -> the towns' data. buffer: data/towns.bin as an ArrayBuffer.
 *   tileM, cols, rows: the tiles; tile (col, row) covers x from col * tileM, col from -cols / 2 to cols / 2 - 1
 *   slotAt(col, row) -> the tile's place in the lists below, or -1 for a tile that holds nothing
 *   mostBuildings: the most rectangles one tile holds, both lists together; mostCorners: the most street corners
 *   buildingsOf(slot) -> how many rectangles the tile holds; building(slot, k, out) -> out, the k-th:
 *     { x, z (its middle, metres), turn (radians, the game's yaw: its front looks along its own -z), wide (along
 *     the front), deep, cls (CLASS), levels (0: not known), joined (another piece of the footprint before it),
 *     row (its footprint has a courtyard), odd (the box round a footprint that could not be cut), small (one of
 *     the short records: nothing known of it but its outline) }
 *   cornersOf(slot) -> how many street corners; corner(slot, k, out) -> out { x, z, cls (0 on every corner but a
 *     line's first), bridge }; the lines are cut at the tiles' borders
 *   marks: [{ x, z, kind (a name of MARK), heightM (0: not known), sizeM }]
 */
export function createTownData(buffer) {
  const view = new DataView(buffer);
  if (buffer.byteLength < HEADER_BYTES || view.getUint32(0, true) !== MAGIC) throw new Error('data/towns.bin is not the towns of this game');
  const tileM = view.getUint16(4, true), cols = view.getUint16(6, true), rows = view.getUint16(8, true), steps = view.getUint16(10, true);
  const tiles = view.getUint32(12, true), buildings = view.getUint32(16, true), smalls = view.getUint32(20, true);
  const corners = view.getUint32(24, true), markCount = view.getUint32(28, true);
  const mostBuildings = view.getUint16(32, true) + view.getUint16(34, true), mostCorners = view.getUint16(36, true);
  const tableAt = HEADER_BYTES, buildingsAt = tableAt + tiles * ENTRY_BYTES, cornersAt = buildingsAt + buildings * BUILDING_BYTES;
  const marksAt = cornersAt + corners * CORNER_BYTES, smallsAt = marksAt + markCount * MARK_BYTES;
  if (buffer.byteLength !== smallsAt + smalls * SMALL_BYTES) throw new Error('data/towns.bin is cut short');
  // (the parts start on multiples of four bytes, so the file's own bytes can be read as whole numbers in place)
  const B = new Uint32Array(buffer, buildingsAt, buildings * 2), C = new Uint16Array(buffer, cornersAt, corners * 2);
  const S = new Uint8Array(buffer, smallsAt, smalls * SMALL_BYTES);
  const slots = new Int32Array(cols * rows).fill(-1);
  const firstB = new Uint32Array(tiles + 1), firstS = new Uint32Array(tiles + 1), firstC = new Uint32Array(tiles + 1);
  const colOf = new Int16Array(tiles), rowOf = new Int16Array(tiles);
  for (let t = 0; t < tiles; t++) {
    const at = tableAt + t * ENTRY_BYTES, tile = view.getUint32(at, true);
    slots[tile] = t;
    colOf[t] = tile % cols - cols / 2;
    rowOf[t] = Math.floor(tile / cols) - rows / 2;
    firstB[t + 1] = firstB[t] + view.getUint16(at + 4, true);
    firstS[t + 1] = firstS[t] + view.getUint16(at + 6, true);
    firstC[t + 1] = firstC[t] + view.getUint16(at + 8, true);
  }
  const marks = [];
  for (let m = 0; m < markCount; m++) {
    const at = marksAt + m * MARK_BYTES;
    marks.push({ x: view.getFloat32(at, true), z: view.getFloat32(at + 4, true), kind: MARK[view.getUint8(at + 8)], heightM: view.getUint8(at + 9) * 2, sizeM: view.getUint16(at + 10, true) });
  }

  function slotAt(col, row) {
    const i = col + cols / 2, j = row + rows / 2;
    return i < 0 || j < 0 || i >= cols || j >= rows ? -1 : slots[j * cols + i];
  }
  const buildingsOf = slot => firstB[slot + 1] - firstB[slot] + firstS[slot + 1] - firstS[slot];
  function building(slot, k, out) {
    const x0 = colOf[slot] * tileM, z0 = rowOf[slot] * tileM, big = firstB[slot + 1] - firstB[slot];
    if (k < big) {
      const at = (firstB[slot] + k) * 2, a = B[at], b = B[at + 1];
      out.x = x0 + ((a & 4095) + 0.5) / steps * tileM;
      out.z = z0 + ((a >>> 12 & 4095) + 0.5) / steps * tileM;
      out.turn = ((a >>> 24) | (b & 1) << 8) / TURNS * 2 * Math.PI;
      out.wide = (b >>> 1 & 511) * SIDE_M;
      out.deep = (b >>> 10 & 511) * SIDE_M;
      out.cls = b >>> 19 & 15;
      out.levels = b >>> 23 & 31;
      out.joined = (b >>> 28 & 1) === 1;
      out.row = (b >>> 29 & 1) === 1;
      out.odd = (b >>> 30 & 1) === 1;
      out.small = false;
      return out;
    }
    // (forty bits, read as a low 24 and a high 16: no whole number here is wider than 32)
    const at = (firstS[slot] + k - big) * SMALL_BYTES;
    const lo = S[at] | S[at + 1] << 8 | S[at + 2] << 16, hi = S[at + 3] | S[at + 4] << 8;
    out.x = x0 + ((lo & 2047) + 0.5) / SMALL_STEPS * tileM;
    out.z = z0 + ((lo >>> 11 & 2047) + 0.5) / SMALL_STEPS * tileM;
    out.turn = ((lo >>> 22) | (hi & 63) << 2) / SMALL_TURNS * 2 * Math.PI;
    out.wide = (hi >>> 6 & 31) + SMALL_LEAST_M;
    out.deep = (hi >>> 11 & 31) + SMALL_LEAST_M;
    out.cls = CLASS.other;
    out.levels = 0;
    out.joined = false; out.row = false; out.odd = false;
    out.small = true;
    return out;
  }
  const cornersOf = slot => firstC[slot + 1] - firstC[slot];
  function corner(slot, k, out) {
    const at = (firstC[slot] + k) * 2, a = C[at], b = C[at + 1];
    out.x = (colOf[slot] + (a & 8191) / steps) * tileM;
    out.z = (rowOf[slot] + (b & 8191) / steps) * tileM;
    out.cls = a >>> 13;
    out.bridge = b >>> 13 === 1;
    return out;
  }
  return {
    tileM, cols, rows, tiles, buildings: buildings + smalls, corners, mostBuildings, mostCorners, marks,
    slotAt, colOf, rowOf, buildingsOf, building, cornersOf, corner,
  };
}
