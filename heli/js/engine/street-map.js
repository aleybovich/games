// The real streets for the ground's shader: the tables of model/osm-streets.js for a square of tiles round the eye,
// in two pictures read by whole-number addresses. A tile's place in the pictures is its number counted round and
// round, so a tile that stays in the square stays where it is, and flying on only writes the tiles that come in:
// a tile or two a frame, each a few hundred numbers. Beyond the square the ground shows a town as a wash.
import { THREE } from './three.js';
import { STREET_CELLS, STREET_MOST } from '../model/osm-streets.js';

/** The square's side in tiles (880 m each) and the list picture's shape: a tile has listRows rows of listW pieces. */
export const STREET_MAP = { side: 9, listW: 1024, listRows: STREET_MOST / 1024 };
const { side, listW, listRows } = STREET_MAP;
const FRAME_BUDGET_MS = 1;
const LATTICE = 4;                     // how much of a town a tile is, is asked at the corners of this many squares a side and drawn out between them

const cellsW = side * STREET_CELLS;
let streets = null, cells = null, list = null;
const held = new Int32Array(side * side * 2).fill(1 << 30);  // which tile each place holds
const middle = new THREE.Vector2(1 << 28, 0);
let waiting = true;

function picture(data, width, height) {
  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAIntegerFormat, THREE.UnsignedShortType);
  texture.internalFormat = 'RGBA16UI';
  texture.minFilter = texture.magFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}
/** streets: model/osm-streets.js createStreets, or null for a map without any. Returns the uniforms the shader needs. */
export function initStreetMap(from) {
  streets = from;
  cells = picture(new Uint16Array(cellsW * cellsW * 4), cellsW, cellsW);
  list = picture(new Uint16Array(listW * listRows * side * side * 4), listW, listRows * side * side);
  return { tStreetCells: { value: cells }, tStreetList: { value: list }, uStreetTile: { value: middle } };
}

const urban = new Float32Array((LATTICE + 1) * (LATTICE + 1));
function urbanIn(i, j) {
  const x = (i + 0.5) / STREET_CELLS * LATTICE, y = (j + 0.5) / STREET_CELLS * LATTICE, a = Math.floor(x), b = Math.floor(y), w = LATTICE + 1;
  const top = urban[b * w + a] * (1 - x + a) + urban[b * w + a + 1] * (x - a);
  return top * (1 - y + b) + (urban[b * w + w + a] * (1 - x + a) + urban[b * w + w + a + 1] * (x - a)) * (y - b);
}
const round = v => ((v % side) + side) % side;
function writeTile(col, row) {
  const place = round(row) * side + round(col), tile = streets.tileAt(col, row);
  for (let j = 0; j <= LATTICE; j++) for (let i = 0; i <= LATTICE; i++) urban[j * (LATTICE + 1) + i] = streets.urbanAt((col + i / LATTICE) * streets.tileM, (row + j / LATTICE) * streets.tileM);
  for (let j = 0; j < STREET_CELLS; j++) {
    let o = ((round(row) * STREET_CELLS + j) * cellsW + round(col) * STREET_CELLS) * 4;
    for (let i = 0; i < STREET_CELLS; i++, o += 4) {
      const c = (j * STREET_CELLS + i) * 2;
      cells.image.data[o] = tile ? tile.cells[c] : 0;
      cells.image.data[o + 1] = tile ? tile.cells[c + 1] : 0;
      cells.image.data[o + 2] = Math.round(255 * urbanIn(i, j));
    }
  }
  cells.needsUpdate = true;
  if (tile) {
    const at = place * listW * listRows * 4;
    list.image.data.set(tile.list, at);
    // (three.js sends a range as one row of the picture)
    for (let from = 0; from < tile.list.length; from += listW * 4) list.addUpdateRange(at + from, Math.min(listW * 4, tile.list.length - from));
    list.needsUpdate = true;
  }
  held[place * 2] = col; held[place * 2 + 1] = row;
}
/** Every frame, with the eye's place: writes the tiles that have come into the square, nearest first, within a millisecond or so. */
export function updateStreetMap(x, z) {
  if (!streets) return;
  const col = Math.floor(x / streets.tileM), row = Math.floor(z / streets.tileM), half = (side - 1) / 2;
  if (!(col === col && row === row)) return;
  const jumped = Math.abs(col - middle.x) > half || Math.abs(row - middle.y) > half;
  if (col !== middle.x || row !== middle.y) {
    middle.set(col, row);
    waiting = true;
  }
  if (!waiting) return;
  const start = performance.now();
  for (let r = 0; r <= half; r++) {
    for (let j = -r; j <= r; j++) {
      for (let i = -r; i <= r; i += Math.abs(j) === r ? 1 : 2 * r || 1) {
        const place = round(row + j) * side + round(col + i);
        if (held[place * 2] === col + i && held[place * 2 + 1] === row + j) continue;
        // (after a jump all of them at once: nothing of what is held is where the eye is now)
        if (!jumped && performance.now() - start > FRAME_BUDGET_MS) { blank(); return; }
        writeTile(col + i, row + j);
      }
    }
  }
  waiting = false;
}
/** Until a place is written for the tile that has come into it, it shows no streets rather than another tile's. */
function blank() {
  const half = (side - 1) / 2;
  for (let j = -half; j <= half; j++) for (let i = -half; i <= half; i++) {
    const col = middle.x + i, row = middle.y + j, place = round(row) * side + round(col);
    if ((held[place * 2] === col && held[place * 2 + 1] === row) || held[place * 2] === 1 << 30) continue;
    for (let k = 0; k < STREET_CELLS; k++) {
      const o = ((round(row) * STREET_CELLS + k) * cellsW + round(col) * STREET_CELLS) * 4;
      cells.image.data.fill(0, o, o + STREET_CELLS * 4);
    }
    held[place * 2] = 1 << 30;
    cells.needsUpdate = true;
  }
}
