// The ground pattern both the terrain shader and the scenery read: fields, shelterbelts, town plots. Pure.
// The shader looks the same hash table up as a texture, so trees stand exactly on the belts it paints.
import { makeRandom } from './rng.js';

export const HASH_SIZE = 256;
export const FIELD_M = 440;           // one block of fields
export const BELT_HALF_M = 9;         // half the width of a shelterbelt
export const BELT_WEST_MIN = 0.52;    // a block has a belt on its west edge when its third hash byte is above this
export const BELT_NORTH_MIN = 0.60;   // and on its north edge when its fourth is above this
export const PLOT_M = 26;             // one building plot in a town

let bytes = null;
/** The hash table: HASH_SIZE x HASH_SIZE RGBA bytes, the same every run. */
export function makeHashBytes() {
  if (bytes) return bytes;
  const random = makeRandom(7919);
  bytes = new Uint8Array(HASH_SIZE * HASH_SIZE * 4);
  for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(random() * 256);
  return bytes;
}

const wrap = v => ((v % HASH_SIZE) + HASH_SIZE) % HASH_SIZE;
/** Byte `c` (0..3) of the hash of integer cell (cx, cz), as 0..1: what the shader's H(cell) returns. */
export function hashAt(cx, cz, c) {
  return makeHashBytes()[(wrap(cz) * HASH_SIZE + wrap(cx)) * 4 + c] / 255;
}
export const fieldCell = v => Math.floor(v / FIELD_M);
/** A number 0..1 from two whole numbers and a salt: the same on every call and every device, with no table behind it. */
export function cellHash(i, j, salt) {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(salt, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** True when the block whose west edge is the line x = cx * FIELD_M carries a shelterbelt along that edge. */
export function beltOnWestEdge(cx, cz) {
  return hashAt(cx, cz, 2) > BELT_WEST_MIN;
}
export function beltOnNorthEdge(cx, cz) {
  return hashAt(cx, cz, 3) > BELT_NORTH_MIN;
}
