#!/usr/bin/env node
// Paints the pictures and lines of the made-up region (js/regions/test/land.js) into data/test. A development tool:
// node tools/make-test-region.mjs   The layout of the pictures is that of tools/bake-map.py.
import { mkdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';
import { LAND, latLon } from '../js/regions/test/land.js';

const { gridW: W, gridH: H, worldWM, worldHM, river } = LAND, OUT = new URL('../data/test/', import.meta.url);
const clamp01 = v => Math.min(1, Math.max(0, v));
const inside = (x, z, [cx, cz, hx, hz]) => Math.abs(x - cx) < hx && Math.abs(z - cz) < hz;
function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}
/** An RGB picture; at(x, z) gives the three bytes of the cell whose middle is there. */
function picture(name, at) {
  const rows = Buffer.alloc(H * (1 + W * 3)), head = Buffer.alloc(13);
  for (let j = 0, k = 0; j < H; j++) {
    rows[k++] = 0;
    for (let i = 0; i < W; i++) for (const v of at(((i + 0.5) / W - 0.5) * worldWM, ((j + 0.5) / H - 0.5) * worldHM)) rows[k++] = v;
  }
  head.writeUInt32BE(W, 0);
  head.writeUInt32BE(H, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return [name, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))])];
}
/** How far into the river (x, z) is, metres; under 0: on land. */
const wet = x => river.halfWidthM - Math.abs(x - river.x);
const heightOf = x => (wet(x) > 0 ? river.levelM : LAND.lowM + (LAND.highM - LAND.lowM) * clamp01((x - LAND.terraceX) / 3000));
/** 255 on a line, 0 three cells beside it. */
function nearLines(lines, x, z) {
  let least = Infinity;
  for (const line of lines) for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1], [bx, bz] = line[i], dx = bx - ax, dz = bz - az;
    const t = clamp01(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz));
    least = Math.min(least, Math.hypot(ax + dx * t - x, az + dz * t - z));
  }
  return Math.round(255 * clamp01(1 - least / (3 * worldWM / W)));
}

const isWood = (x, z) => LAND.woods.some(one => inside(x, z, one)), isBuilt = (x, z) => LAND.built.some(one => inside(x, z, one));
const lonLat = line => line.map(([x, z]) => latLon(x, z).reverse());
/** -> [[file name, its bytes], ...] */
export const paintAll = () => [
  picture('height.png', x => {
    const q = Math.round((heightOf(x) + 32) * 256);
    return [q >> 8, q & 255, Math.min(255, Math.max(0, Math.round(wet(x) / 40)))];
  }),
  picture('cover1.png', (x, z) => (wet(x) > 0 ? [255, 0, 0] : [0, isWood(x, z) ? 230 : 8, isBuilt(x, z) ? 170 : 0])),
  picture('cover2.png', (x, z) => (wet(x) > 0 || isWood(x, z) || isBuilt(x, z) ? [0, 0, 0] : [215, wet(x) > -300 ? 60 : 0, 0])),
  picture('aux.png', (x, z) => [nearLines(LAND.roads, x, z), nearLines(LAND.rails, x, z), Math.round(255 * clamp01((x - LAND.frontX) / 250 + 0.5))]),
  ['lines.json', Buffer.from(JSON.stringify({ roads: LAND.roads.map(lonLat), rails: LAND.rails.map(lonLat) }))],
];

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  mkdirSync(OUT, { recursive: true });
  for (const [name, bytes] of paintAll()) writeFileSync(new URL(name, OUT), bytes);
}
