// The four map pictures of data/ for unit tests that need the real land: read with Node's own zlib, because the
// unit tests have no picture library (the browser uses a canvas, the picture harness pngjs). It reads only what
// those files are: 8 bits a channel, grey, RGB or RGBA, not interlaced.
import { current } from '../../js/model/region.js';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

const CHANNELS = { 0: 1, 2: 3, 4: 2, 6: 4 };       // by PNG colour type: grey, RGB, grey + alpha, RGBA

/** The picture's size, channel count and packed pixel rows (each row a filter byte, then its bytes). */
function unpack(bytes) {
  let at = 8, width = 0, height = 0, channels = 0;
  const packed = [];
  while (at < bytes.length) {
    const length = bytes.readUInt32BE(at), name = bytes.toString('latin1', at + 4, at + 8);
    const data = bytes.subarray(at + 8, at + 8 + length);
    if (name === 'IHDR') {
      width = data.readUInt32BE(0); height = data.readUInt32BE(4); channels = CHANNELS[data[9]];
      if (data[8] !== 8 || data[12] !== 0 || !channels) throw new Error('a kind of PNG this reader does not read');
    }
    if (name === 'IDAT') packed.push(data);
    at += 12 + length;
  }
  return { width, height, channels, rows: inflateSync(Buffer.concat(packed)) };
}

/** One byte of a row put back as it was before the PNG filter `filter`: left, up and upLeft are its neighbours. */
function unfilter(filter, value, left, up, upLeft) {
  if (filter === 1) return value + left;
  if (filter === 2) return value + up;
  if (filter === 3) return value + ((left + up) >> 1);
  if (filter !== 4) return value;
  const guess = left + up - upLeft, byLeft = Math.abs(guess - left), byUp = Math.abs(guess - up), byCorner = Math.abs(guess - upLeft);
  return value + (byLeft <= byUp && byLeft <= byCorner ? left : byUp <= byCorner ? up : upLeft);
}

/** A PNG file as RGBA bytes, row 0 first. */
export function readPng(file) {
  const { width, height, channels, rows } = unpack(readFileSync(file));
  const stride = width * channels;
  const out = new Uint8Array(width * height * 4), line = new Uint8Array(stride), above = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const from = y * (stride + 1), filter = rows[from];
    for (let i = 0; i < stride; i++) {
      const left = i >= channels ? line[i - channels] : 0, upLeft = i >= channels ? above[i - channels] : 0;
      line[i] = unfilter(filter, rows[from + 1 + i], left, above[i], upLeft);
    }
    for (let x = 0; x < width; x++) {
      const to = (y * width + x) * 4, at = x * channels, grey = channels < 3;
      out[to] = line[at];
      out[to + 1] = grey ? line[at] : line[at + 1];
      out[to + 2] = grey ? line[at] : line[at + 2];
      out[to + 3] = channels === 4 ? line[at + 3] : channels === 2 ? line[at + 1] : 255;
    }
    above.set(line);
  }
  return out;
}

/** The pictures createMapData takes: { height, cover1, cover2, aux }, each as RGBA bytes. */
export function loadPictures() {
  const out = {};
  for (const name of ['height', 'cover1', 'cover2', 'aux']) out[name] = readPng(new URL('../../' + current().pictures[name], import.meta.url));
  return out;
}
