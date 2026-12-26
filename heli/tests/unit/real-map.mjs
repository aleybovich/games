// The real map for the unit tests: decodes data/*.png with zlib (8-bit grey, RGB or RGBA, no interlace) and builds the map as the page does.
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
export function decodePng(file) {
  const buf = readFileSync(file);
  let at = 8, width = 0, height = 0, type = 0; const parts = [];
  while (at < buf.length) {
    const len = buf.readUInt32BE(at), name = buf.toString('latin1', at + 4, at + 8);
    if (name === 'IHDR') { width = buf.readUInt32BE(at + 8); height = buf.readUInt32BE(at + 12); type = buf[at + 17]; }
    if (name === 'IDAT') parts.push(buf.subarray(at + 8, at + 8 + len));
    at += 12 + len;
  }
  const bpp = type === 6 ? 4 : type === 2 ? 3 : type === 0 ? 1 : 0;
  if (!bpp) throw new Error('png colour type ' + type);
  const raw = inflateSync(Buffer.concat(parts)), stride = width * bpp;
  const out = new Uint8Array(width * height * 4), line = new Uint8Array(stride), prev = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)], row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? line[x - bpp] : 0, b = prev[x], c = x >= bpp ? prev[x - bpp] : 0;
      let v = row[x];
      if (filter === 1) v += a; else if (filter === 2) v += b; else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      line[x] = v & 255;
    }
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      if (bpp === 1) { out[o] = out[o + 1] = out[o + 2] = line[x]; out[o + 3] = 255; } else {
        out[o] = line[x * bpp]; out[o + 1] = line[x * bpp + 1]; out[o + 2] = line[x * bpp + 2]; out[o + 3] = bpp === 4 ? line[x * bpp + 3] : 255;
      }
    }
    prev.set(line);
  }
  return out;
}

let made = null;
/** The game's own map, as the page builds it: the four pictures and the lines of data/. Made once for a test run. */
export async function realMap() {
  if (made) return made;
  const { createMapData } = await import('../../js/model/mapdata.js');
  const data = new URL('../../data/', import.meta.url);
  const picture = name => decodePng(new URL(name + '.png', data));
  const lines = JSON.parse(readFileSync(new URL('lines.json', data), 'utf8'));
  made = createMapData({ height: picture('height'), cover1: picture('cover1'), cover2: picture('cover2'), aux: picture('aux') }, lines);
  return made;
}
