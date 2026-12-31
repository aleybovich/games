#!/usr/bin/env node
// Draws a stretch of the line as nearby() has it, with the models, on bare ground: to see how the war looks from the air before the game has it.
//   node tools/draw-line.mjs <region> <out.png> [day 9] [seed 1] [metres across 900] [trench: with our nearest strong point in the middle]
// Orthographic, seen from our side. A development tool.
import { useThreeInNode } from '../tests/harness/three-cache.mjs';
import { hotLanes, nearby, newWar, stepWar } from '../js/model/ground/index.js';
import { piecesOf } from '../js/model/ground/rows.js';
import { normalOf, view } from './raster.mjs';
import { writePng } from './png.mjs';

useThreeInNode();
const { facesOf } = await import('../js/engine/actor.js');
const [region, out, day = 9, seed = 1, across = 900, what = ''] = process.argv.slice(2);
const war = newWar(Number(seed)), size = 1500;
stepWar(war, Number(day) * 24, region);
let middle = null;
// where an attack is close to the line, now or in the hours that follow
for (let n = 0; n < 200 && !middle; n++) {
  for (const { x, z } of hotLanes(war, region)) {
    const all = nearby(war, region, x, z);
    const found = all.filter(one => (one.state === 'moving' || one.state === 'firing') && /^(tank|ifv|apc)/.test(one.kind) && Math.hypot(one.x - x, one.z - z) < 900);
    if (found.length >= 3) { middle = found.reduce(([a, b], one) => [a + one.x / found.length, b + one.z / found.length], [0, 0]); break; }
  }
  if (!middle) stepWar(war, 0.25, region);
}
if (!middle) { console.error('nothing like that in fifty hours'); process.exit(1); }
if (what === 'trench') { const { x, z } = nearby(war, region, ...middle).find(one => one.side === 'us' && one.kind === 'trench-kit'); middle = [x, z]; }
const things = nearby(war, region, ...middle, Number(across) * 0.8), models = {}, faces = [];
for (const one of things) {
  const module = models[one.kind] ??= await import(`../js/model/actors/${one.kind}.js`), yaw = Math.PI - one.headingDeg * Math.PI / 180;
  const put = (options, dx, dz, turn) => {
    const x = one.x - middle[0] + dx * Math.cos(yaw) + dz * Math.sin(yaw), z = one.z - middle[1] + dz * Math.cos(yaw) - dx * Math.sin(yaw), c = Math.cos(yaw + turn), s = Math.sin(yaw + turn);
    for (const face of facesOf(module, options)) faces.push({ ...face, points: face.points.map(p => [x + p[0] * c + p[2] * s, p[1], z + p[2] * c - p[0] * s]) });
  };
  for (const { piece, x, z, yaw: turn } of piecesOf(one)) put({ theirs: one.side === 'them', burnt: one.state === 'burnt', piece }, x, z, turn);
}
const kinds = {};
for (const one of things) { const key = `${one.side} ${one.kind}${one.piece ? ' ' + one.piece : ''} ${one.state}`; kinds[key] = (kinds[key] || 0) + 1; }
console.log(`day ${(war.hours / 24).toFixed(2)}, round ${middle.map(Math.round)}: ${things.length} things, ${faces.length} faces\n`, kinds);
// from behind our side, looking at theirs
const ours = things.find(one => one.side === 'us' && one.state === 'dug in') || things[0], angle = Math.PI - ours.headingDeg * Math.PI / 180 + Math.PI;
const { face, front } = view(faces, { size, angle, up: 0.6, middle: [0, 0, 0], scale: size / Number(across) }), rgb = new Uint8Array(size * size * 3), sun = [0.5, 0.75, 0.43];
for (let i = 0; i < size * size; i++) {
  const one = face[i] && faces[face[i] - 1], n = one && normalOf(one.points), light = one && 0.5 + 0.65 * Math.max(0, (n[0] * sun[0] + n[1] * sun[1] + n[2] * sun[2]) / (Math.hypot(...n) || 1));
  rgb.set(one ? front[i] ? [16, 8, 0].map(shift => Math.min(255, (one.colour >> shift & 255) * light)) : [255, 0, 255] : [146, 152, 112], i * 3);
}
writePng(out, size, size, rgb);
