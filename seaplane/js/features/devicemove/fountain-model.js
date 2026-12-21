// The fountain code of the animated QR transfer (ARCHITECTURE 4.27). Pure: no DOM, no sim.
//
// The payload (bytes) is cut into K blocks of B bytes (the last one padded with zeros). Frame `seed` carries one
// coded block: for seed < K the plain block `seed` (the first K frames are "systematic"), for every later seed the
// XOR of a pseudo-random half of the blocks, chosen from the seed and the transfer id. The receiver keeps every frame
// that adds something new and solves for the blocks by Gaussian elimination over GF(2): any K independent frames
// decode, in any order, whichever were missed. With random halves, about K + 1.6 frames are needed on average
// (measured: tests/unit/devicemove-fountain.test.js).
//
// A frame is bytes: a header of FRAME_HEADER_BYTES and the coded block (B bytes).
//   0..3   transfer id: the CRC-32 of the payload (so frames of two different exports never mix; checked at the end)
//   4..6   payload length in bytes (big-endian)
//   7..8   K, the number of blocks
//   9..12  seed: which frame this is
//   13..14 frame check: the low 16 bits of the CRC-32 of the rest of the frame (a damaged or foreign frame is refused)

export const FRAME_HEADER_BYTES = 15;
const CHECK_AT = 13;

/* ---------- CRC-32 (IEEE, the zip one) ---------- */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** The CRC-32 of bytes[from, to) as an unsigned 32-bit number. */
export function crc32(bytes, from = 0, to = bytes.length) {
  let c = 0xffffffff;
  for (let i = from; i < to; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/* ---------- the blocks ---------- */

/** How a payload of `length` bytes is cut with blocks of at most `blockBytes`: { k, blockBytes } (blocks evened out). */
export function blockPlan(length, blockBytes) {
  const k = Math.max(1, Math.ceil(length / blockBytes));
  return { k, blockBytes: Math.max(1, Math.ceil(length / k)) };
}

function wordsFor(k) {
  return Math.ceil(k / 32);
}

/**
 * A small generator of 32-bit numbers (mulberry32), seeded by the frame's seed and the transfer id. It must not be
 * linear over GF(2) (an xorshift is: every mix it draws lies in one 32-dimensional space, and more than 32 blocks
 * would never decode from mixed frames alone); the multiplications by its own state make it non-linear.
 */
function bitSource(seed, id) {
  let state = (Math.imul(seed + 1, 0x9e3779b1) ^ Math.imul(id | 0, 0x85ebca6b)) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };
}

/**
 * Which blocks frame `seed` mixes, as a bit set of K bits (Uint32Array, bit i of word i >> 5 is block i): block `seed`
 * alone for a systematic frame (seed < K), else each block with a chance of one half (never none).
 */
export function frameBlocks(seed, k, id) {
  const bits = new Uint32Array(wordsFor(k));
  if (seed < k) {
    bits[seed >> 5] = 1 << (seed & 31);
    return bits;
  }
  const next = bitSource(seed, id);
  for (let w = 0; w < bits.length; w++) bits[w] = next();
  const spare = bits.length * 32 - k;
  if (spare) bits[bits.length - 1] &= 0xffffffff >>> spare;
  if (bits.every(word => word === 0)) bits[(seed % k) >> 5] = 1 << ((seed % k) & 31);
  return bits;
}

/* ---------- the header ---------- */

function writeUint(out, at, bytes, value) {
  for (let i = bytes - 1; i >= 0; i--) {
    out[at + i] = value & 0xff;
    value = Math.floor(value / 256);
  }
}

function readUint(bytes, at, count) {
  let value = 0;
  for (let i = 0; i < count; i++) value = value * 256 + bytes[at + i];
  return value;
}

function frameCheck(frame) {
  const head = crc32(frame, 0, CHECK_AT);
  const all = crc32(frame.subarray(CHECK_AT + 2));
  return (head ^ all) & 0xffff;
}

/**
 * A frame read back: { id, length, k, blockBytes, seed, block } or null when it is not a whole, sound frame of this
 * format (too short or long for its header, a bad check, numbers out of range). limits: { maxBytes, maxBlocks }.
 */
export function parseFrame(frame, limits) {
  if (!(frame instanceof Uint8Array) || frame.length <= FRAME_HEADER_BYTES) return null;
  const id = readUint(frame, 0, 4) >>> 0;
  const length = readUint(frame, 4, 3);
  const k = readUint(frame, 7, 2);
  const seed = readUint(frame, 9, 4);
  if (length < 1 || k < 1 || length > limits.maxBytes || k > limits.maxBlocks || k > length) return null;
  const blockBytes = Math.ceil(length / k);
  if (frame.length !== FRAME_HEADER_BYTES + blockBytes) return null;
  if (readUint(frame, CHECK_AT, 2) !== frameCheck(frame)) return null;
  return { id, length, k, blockBytes, seed, block: frame.subarray(FRAME_HEADER_BYTES) };
}

/* ---------- sending ---------- */

/**
 * The sender of `payload` (Uint8Array) in blocks of at most `blockBytes`.
 * -> { id, k, blockBytes, length, frame(seed) -> Uint8Array }. Frame 0, 1, 2 ... can be shown for ever.
 */
export function createEncoder(payload, blockBytes) {
  const length = payload.length;
  const plan = blockPlan(length, blockBytes);
  const k = plan.k;
  const size = plan.blockBytes;
  const id = crc32(payload);
  const padded = new Uint8Array(k * size);
  padded.set(payload);

  function frame(seed) {
    const out = new Uint8Array(FRAME_HEADER_BYTES + size);
    writeUint(out, 0, 4, id);
    writeUint(out, 4, 3, length);
    writeUint(out, 7, 2, k);
    writeUint(out, 9, 4, seed >>> 0);
    const block = out.subarray(FRAME_HEADER_BYTES);
    const bits = frameBlocks(seed >>> 0, k, id);
    for (let i = 0; i < k; i++) {
      if (!(bits[i >> 5] & (1 << (i & 31)))) continue;
      const from = i * size;
      for (let j = 0; j < size; j++) block[j] ^= padded[from + j];
    }
    writeUint(out, CHECK_AT, 2, frameCheck(out));
    return out;
  }

  return { id, k, blockBytes: size, length, frame };
}

/* ---------- receiving ---------- */

function xorInto(target, source) {
  for (let i = 0; i < target.length; i++) target[i] ^= source[i];
}

function hasBit(bits, i) {
  return (bits[i >> 5] & (1 << (i & 31))) !== 0;
}

/** The lowest bit set at or after `from`, or -1. */
function lowestBit(bits, from, k) {
  for (let i = from; i < k; i++) if (hasBit(bits, i)) return i;
  return -1;
}

/**
 * One transfer being solved: the rows kept, each with its lowest bit (its pivot) different. -> { add(parsed), rank,
 * solve() }. add returns true when the frame told something new.
 */
function createSolver(k, size) {
  const rows = new Array(k).fill(null); // rows[p]: { bits, data } with lowest bit p
  let rank = 0;

  function add(bitsIn, dataIn) {
    const bits = bitsIn.slice();
    const data = dataIn.slice();
    let at = lowestBit(bits, 0, k);
    while (at >= 0 && rows[at]) {
      xorInto(bits, rows[at].bits);
      xorInto(data, rows[at].data);
      at = lowestBit(bits, at + 1, k);
    }
    if (at < 0) return false;
    rows[at] = { bits, data };
    rank++;
    return true;
  }

  /** The blocks in order once every row is there (back-substitution from the last pivot down). */
  function solve() {
    for (let p = k - 1; p >= 0; p--) {
      const row = rows[p];
      for (let q = p + 1; q < k; q++) {
        if (hasBit(row.bits, q)) {
          xorInto(row.bits, rows[q].bits);
          xorInto(row.data, rows[q].data);
        }
      }
    }
    const out = new Uint8Array(k * size);
    for (let p = 0; p < k; p++) out.set(rows[p].data, p * size);
    return out;
  }

  return { add, solve, rank: () => rank };
}

/**
 * The receiver. limits: { maxBytes, maxBlocks, switchAfter } (switchAfter: frames of another transfer in a row, with
 * none of the one being read, after which that other one is read instead: an export started again with other data).
 * The same payload cut into another number of blocks (the sender changed the size of its code) is read from its first
 * frame on: frames of the two cuts never mix.
 * -> { add(frame) -> result, progress() -> { id, have, need } }.
 * add(frame) result: { status } with status
 *   'bad'      not a sound frame (ignored)
 *   'other'    a frame of another transfer (ignored)
 *   'repeat'   a frame already read
 *   'useless'  a new frame that told nothing new
 *   'useful'   it brought the transfer one block nearer
 *   'done'     the payload is complete: also { payload } (Uint8Array), its CRC-32 checked
 *   'corrupt'  the frames solved to a payload whose CRC-32 is not the transfer's: the reading starts again
 */
export function createDecoder(limits) {
  let current = null; // { id, length, k, blockBytes, solver, seen: Set }
  let otherRun = 0;

  function start(parsed) {
    current = {
      id: parsed.id, length: parsed.length, k: parsed.k, blockBytes: parsed.blockBytes,
      solver: createSolver(parsed.k, parsed.blockBytes), seen: new Set(),
    };
    otherRun = 0;
  }

  function samePayload(parsed) {
    return parsed.id === current.id && parsed.length === current.length;
  }

  /** Is the frame not of the transfer being read, and to be left out? A transfer seen often enough is read instead. */
  function isOther(parsed) {
    if (samePayload(parsed) && parsed.k === current.k) return false;
    otherRun++;
    if (!samePayload(parsed) && otherRun < limits.switchAfter) return true;
    start(parsed);
    return false;
  }

  function finish() {
    const payload = current.solver.solve().slice(0, current.length);
    if (crc32(payload) !== current.id) {
      current = null;
      return { status: 'corrupt' };
    }
    return { status: 'done', payload };
  }

  function add(frame) {
    const parsed = parseFrame(frame, limits);
    if (!parsed) return { status: 'bad' };
    if (!current) start(parsed);
    if (isOther(parsed)) return { status: 'other' };
    otherRun = 0;
    if (current.seen.has(parsed.seed)) return { status: 'repeat' };
    current.seen.add(parsed.seed);
    if (!current.solver.add(frameBlocks(parsed.seed, parsed.k, parsed.id), parsed.block)) return { status: 'useless' };
    return current.solver.rank() === current.k ? finish() : { status: 'useful' };
  }

  function progress() {
    return current ? { id: current.id, have: current.solver.rank(), need: current.k } : { id: null, have: 0, need: 0 };
  }

  return { add, progress };
}
