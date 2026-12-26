// What the solid-things tests share: holding a drawn shape (its corners and its faces) to the solids the
// simulation has for it, both ways. "Within tol" is said once, here:
//   - no drawn corner higher than `floor` over the ground lies further than tol outside every solid, and
//   - no solid's top stands further than tol from a drawn face, unless a drawn face is straight over it (it is
//     then inside the thing, under its roof). A solid marked `open` is the outline of open framework (a jib and
//     its stays, a pylon): its top may stand OPEN_TOLERANCE_M from the nearest bar.
import { holds } from '../../js/model/solids.js';

export const OPEN_TOLERANCE_M = 5;

/** The corners of a geometry as [x, y, z] triples and its faces as index triples. */
export function cornersOf(geometry) {
  return { p: geometry.getAttribute('position').array, index: geometry.index.array };
}

/** The drawn corners that no solid holds: [[x, y, z, how far out], ...] (corners no higher than floorY(x, z) are not looked at). */
export function cornersOutside(p, solids, tol, floorY, place = (x, y, z) => [x, y, z]) {
  const out = [];
  for (let i = 0; i < p.length; i += 3) {
    const [x, y, z] = place(p[i], p[i + 1], p[i + 2]);
    if (y <= floorY(x, z)) continue;
    let held = false;
    for (let k = 0; k < solids.length && !held; k++) held = holds(solids[k], x, y, z, tol);
    if (!held) out.push([x, y, z]);
  }
  return out;
}

function distanceToTriangle(px, py, pz, a, b, c) {
  // (Ericson, Real-Time Collision Detection: the closest point of a triangle)
  const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2], acx = c[0] - a[0], acy = c[1] - a[1], acz = c[2] - a[2];
  const apx = px - a[0], apy = py - a[1], apz = pz - a[2];
  const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
  let qx, qy, qz;
  const bpx = px - b[0], bpy = py - b[1], bpz = pz - b[2];
  const d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
  const cpx = px - c[0], cpy = py - c[1], cpz = pz - c[2];
  const d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
  const vc = d1 * d4 - d3 * d2, vb = d5 * d2 - d1 * d6, va = d3 * d6 - d5 * d4;
  if (d1 <= 0 && d2 <= 0) [qx, qy, qz] = a;
  else if (d3 >= 0 && d4 <= d3) [qx, qy, qz] = b;
  else if (d6 >= 0 && d5 <= d6) [qx, qy, qz] = c;
  else if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); qx = a[0] + abx * v; qy = a[1] + aby * v; qz = a[2] + abz * v; }
  else if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); qx = a[0] + acx * w; qy = a[1] + acy * w; qz = a[2] + acz * w; }
  else if (va <= 0 && (d4 - d3) >= 0 && (d5 - d6) >= 0) { const w = (d4 - d3) / ((d4 - d3) + (d5 - d6)); qx = b[0] + (c[0] - b[0]) * w; qy = b[1] + (c[1] - b[1]) * w; qz = b[2] + (c[2] - b[2]) * w; }
  else { const d = 1 / (va + vb + vc), v = vb * d, w = vc * d; qx = a[0] + abx * v + acx * w; qy = a[1] + aby * v + acy * w; qz = a[2] + abz * v + acz * w; }
  return Math.hypot(px - qx, py - qy, pz - qz);
}
/** True when a drawn face lies straight over the point. */
function roofOver(px, py, pz, a, b, c) {
  const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
  if (Math.abs(d) < 1e-9) return false;
  const u = ((b[2] - c[2]) * (px - c[0]) + (c[0] - b[0]) * (pz - c[2])) / d, v = ((c[2] - a[2]) * (px - c[0]) + (a[0] - c[0]) * (pz - c[2])) / d;
  if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) return false;
  return u * a[1] + v * b[1] + (1 - u - v) * c[1] >= py;
}

/** The points of a solid's top that are looked at: its middle and its corners (or eight points of its rim). */
function topPoints(s) {
  // (the middle a little off the very axis: a spire is drawn with a pinhole down it)
  const off = Math.min(0.3, s.r * 0.5);
  const out = [[s.x + off, s.y1, s.z + off * 0.7]];
  if (s.round) {
    for (let k = 0; k < 8; k++) out.push([s.x + Math.cos(k * Math.PI / 4) * s.r, s.y1, s.z + Math.sin(k * Math.PI / 4) * s.r]);
  } else {
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) out.push([s.x + a * s.hx * s.cos + b * s.hz * s.sin, s.y1, s.z - a * s.hx * s.sin + b * s.hz * s.cos]);
  }
  return out;
}

/**
 * The points of the solids' tops that stand in the air: further than tol from every drawn face and under none.
 * Tops no higher than floorY are not looked at. place: where a drawn corner stands in the world.
 */
export function topsInAir(p, index, solids, tolOf, floorY, place = (x, y, z) => [x, y, z]) {
  const placed = [];
  for (let i = 0; i < p.length; i += 3) placed.push(place(p[i], p[i + 1], p[i + 2]));
  const out = [];
  for (const s of solids) {
    const tol = typeof tolOf === 'function' ? tolOf(s) : tolOf;
    for (const [x, y, z] of topPoints(s)) {
      if (y <= floorY(x, z)) continue;
      let ok = false;
      for (let t = 0; t < index.length && !ok; t += 3) {
        const a = placed[index[t]], b = placed[index[t + 1]], c = placed[index[t + 2]];
        ok = distanceToTriangle(x, y, z, a, b, c) <= tol || roofOver(x, y, z, a, b, c);
      }
      if (!ok) out.push([x, y, z, s.what]);
    }
  }
  return out;
}
export const brief = list => list.slice(0, 6).map(v => v.map(n => (typeof n === 'number' ? Math.round(n * 10) / 10 : n)).join(' ')).join(' | ') + (list.length > 6 ? ` ... (${list.length})` : '');
