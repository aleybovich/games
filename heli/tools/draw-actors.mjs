#!/usr/bin/env node
// Draws models of js/model/actors with nothing but Node, flat and lit from one side: a sheet with a row for each model and a column for each side.
// What is seen of a face from behind comes out magenta: there must be none. A development tool:
//   node tools/draw-actors.mjs <out.png> <module>[:json options] ...        e.g. tank-t72:'{"cage":true}'
//   --zoom 3 --at 1,0.8,0 (closer, and the middle of the picture there)
//   --size 420 (pixels a picture), --angles 35,90,215,300 (0 from the front, 90 from its left), --up 18, --far 500 (metres: small, as from there)
import { useThreeInNode } from '../tests/harness/three-cache.mjs';
import { frame, normalOf, view } from './raster.mjs';
import { writePng } from './png.mjs';

useThreeInNode();
const { facesOf } = await import('../js/engine/actor.js');
const args = process.argv.slice(2), flag = (name, fallback) => { const i = args.indexOf('--' + name); if (i < 0) return fallback; const [, value] = args.splice(i, 2); return value; };
const size = Number(flag('size', 420)), angles = flag('angles', '35,90,215,300').split(',').map(Number), up = Number(flag('up', 18)) * Math.PI / 180, far = Number(flag('far', 0)), zoom = Number(flag('zoom', 1)), look = flag('at', null)?.split(',').map(Number);
const [out, ...wanted] = args;
const width = size * angles.length, height = size * wanted.length, rgb = new Uint8Array(width * height * 3);
const SUN = [0.45, 0.75, 0.5].map(v => v / Math.hypot(0.45, 0.75, 0.5));
const triangles = faces => faces.reduce((sum, face) => sum + face.points.length - 2, 0);

for (const [row, name] of wanted.entries()) {
  const cut = name.indexOf(':'), id = cut < 0 ? name : name.slice(0, cut), options = cut < 0 ? {} : JSON.parse(name.slice(cut + 1));
  const module = await import(`../js/model/actors/${id}.js`), faces = facesOf(module, options), [middle, reach, ends] = frame(faces);
  console.log(`${name}: ${triangles(faces)} triangles, far ${triangles(facesOf(module, { ...options, detail: false }))}; ${ends.map(([a, b]) => (b - a).toFixed(1)).join(' x ')} m`);
  const paints = faces.map(({ colour, tag, points }) => {
    const n = normalOf(points), l = Math.hypot(...n) || 1, light = tag === 'light' ? 1.3 : 0.5 + 0.62 * Math.max(0, (n[0] * SUN[0] + n[1] * SUN[1] + n[2] * SUN[2]) / l) + 0.12 * n[1] / l;
    return [16, 8, 0].map(shift => Math.min(255, (colour >> shift & 255) * light));
  });
  angles.forEach((angle, column) => {
    const { face, front } = view(faces, { size, angle: angle * Math.PI / 180, up, middle: look || middle, scale: far ? size / (2 * far * Math.tan(0.02)) : size * 0.4 / reach * zoom });
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const at = y * size + x, i = ((row * size + y) * width + column * size + x) * 3;
      rgb.set(face[at] ? front[at] ? paints[face[at] - 1] : [255, 0, 255] : y < size * 0.52 ? [205, 214, 222] : [150, 156, 118], i);
    }
  });
}
writePng(out, width, height, rgb);
