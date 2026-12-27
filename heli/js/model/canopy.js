// The crops as they stand seen from the air: over every field of a tall crop a closed surface at the crop's height, with a
// side down to the ground wherever the crop ends (at a track, another strip, a road, a wood). Pure: lists of points and triangles for a square of ground, the
// same on every call; engine/scenery-canopy.js draws them and the ground's own shader (engine/terrain.js) paints them.
// Nothing here is solid: the simulation has no crops.
import { PIVOT_RADIUS, cellHash, districtAt, districtOf, toU, toV, toX, toZ } from './pattern.js';
import { CROPS, STUBBLE, HEADLAND_M } from './crops.js';

const CELL_M = 13;                    // the surface is laid out in squares about this wide, along the field's own sides
const PROBE_M = 60;                   // a square of ground is asked this often which districts reach into it
const BALE_LINE_M = 14, BALE_STEP_M = 46;      // the straw lay in lines this far apart (the stubble picture's own), and gave a bale this often
export const BALES_MOST = 256;        // a square of ground has no more than this many
const GRID_MOST = 92;                 // no field is more squares than this along a side

/** The lists for one square of ground: position (x, z from the square's middle, y from its middle's height), stand (0 at the foot of a side, 1 on top; the crop's height, metres),
 * and its straw bales (x, y, z as position, and the way each lies, radians). */
export function makeCanopy(verticesMost, trianglesMost) {
  return {
    vertices: 0, triangles: 0, full: false, midY: 0,
    position: new Float32Array(verticesMost * 3), stand: new Float32Array(verticesMost * 2), index: new Uint16Array(trianglesMost * 3),
    bales: 0, bale: new Float32Array(BALES_MOST * 4),
  };
}

/** createCanopies({ map, crops }) -> { fill(x0, z0, sizeM, out) }. crops: crops.js: createCrops's. */
export function createCanopies({ map, crops }) {
  const here = {}, d = {}, field = {}, sides = {};
  const side = GRID_MOST + 1, ids = new Int32Array(side * side), opens = new Float32Array(side * side), marks = new Int32Array(side * side);
  let mark = 0;
  // the square being filled and the field being laid out in it
  let out = null, midX = 0, midZ = 0, high = 0, nu = 0, nv = 0, du = 0, dv = 0;

  function point(u, v, top) {
    const n = out.vertices;
    if (n * 3 + 3 > out.position.length) { out.full = true; return 0; }
    const x = toX(d, u, v), z = toZ(d, u, v);
    out.position[n * 3] = x - midX; out.position[n * 3 + 1] = map.heightAt(x, z) - out.midY; out.position[n * 3 + 2] = z - midZ;
    out.stand[n * 2] = top; out.stand[n * 2 + 1] = high;
    out.vertices = n + 1;
    return n;
  }
  function triangle(a, b, c) {
    const at = out.triangles * 3;
    if (at + 3 > out.index.length) { out.full = true; return; }
    out.index[at] = a; out.index[at + 1] = b; out.index[at + 2] = c;
    out.triangles++;
  }
  /** A side of the crop, down to the ground, under the edge from one point of the surface to another. */
  function drop(ua, va, ub, vb) {
    const a = point(ua, va, 1), b = point(ub, vb, 1), c = point(ub, vb, 0), e = point(ua, va, 0);
    triangle(a, b, c); triangle(a, c, e);
  }

  const uOf = i => sides.u0 + i * du, vOf = j => sides.v0 + j * dv;
  /** How far inside the open field a corner of the grid is (crops.js: openM; and inside the circle, under a sprinkler), asked once. */
  function openAt(i, j) {
    const k = j * side + i;
    if (marks[k] !== mark) {
      marks[k] = mark; ids[k] = -1;
      const u = uOf(i), v = vOf(j);
      let open = field.pivot ? PIVOT_RADIUS * d.blockU - HEADLAND_M - Math.hypot(u - field.midU, v - field.midV) : Infinity;
      if (open > 0) open = Math.min(open, crops.openM(d, toX(d, u, v), toZ(d, u, v)));
      // (never quite nothing: a cut through a corner would be a side of no width)
      opens[k] = Math.abs(open) < 0.01 ? 0.01 : open;
    }
    return opens[k];
  }
  function corner(i, j) {
    openAt(i, j);
    const k = j * side + i;
    if (ids[k] < 0) ids[k] = point(uOf(i), vOf(j), 1);
    return ids[k];
  }

  const ring = new Int32Array(4), cut = new Float64Array(4);
  /** One half of a square that lies partly in the open: the part of it that does, and the side where it ends. */
  function clipped(i0, j0, i1, j1, i2, j2) {
    let n = 0, cuts = 0;
    const is = [i0, i1, i2], js = [j0, j1, j2];
    for (let k = 0; k < 3; k++) {
      const a = openAt(is[k], js[k]), l = (k + 1) % 3, b = openAt(is[l], js[l]);
      if (a > 0) ring[n++] = corner(is[k], js[k]);
      if (a > 0 !== b > 0) {
        const t = a / (a - b), u = uOf(is[k]) + (uOf(is[l]) - uOf(is[k])) * t, v = vOf(js[k]) + (vOf(js[l]) - vOf(js[k])) * t;
        cut[cuts * 2] = u; cut[cuts * 2 + 1] = v; cuts++;
        ring[n++] = point(u, v, 1);
      }
    }
    for (let k = 2; k < n; k++) triangle(ring[0], ring[k - 1], ring[k]);
    if (cuts === 2) drop(cut[0], cut[1], cut[2], cut[3]);
  }
  /** A side along the edge of the grid itself, from one corner to the next, as far as it lies in the open. */
  function edge(i0, j0, i1, j1) {
    const a = openAt(i0, j0), b = openAt(i1, j1);
    if (a <= 0 && b <= 0) return;
    const u0 = uOf(i0), v0 = vOf(j0), u1 = uOf(i1), v1 = vOf(j1), t = a > 0 === b > 0 ? 0 : a / (a - b);
    const from = a > 0 ? 0 : t, to = b > 0 ? 1 : t;
    drop(u0 + (u1 - u0) * from, v0 + (v1 - v0) * from, u0 + (u1 - u0) * to, v0 + (v1 - v0) * to);
  }

  /** The squares of one field whose middles lie in the ground being filled. */
  function lay(cu, cv, half) {
    crops.boundsOf(d, field, cu, cv, sides);
    if (sides.u1 - sides.u0 < CELL_M || sides.v1 - sides.v0 < CELL_M) return;
    high = CROPS[field.crop].canopyM;
    nu = Math.min(GRID_MOST, Math.ceil((sides.u1 - sides.u0) / CELL_M)); nv = Math.min(GRID_MOST, Math.ceil((sides.v1 - sides.v0) / CELL_M));
    du = (sides.u1 - sides.u0) / nu; dv = (sides.v1 - sides.v0) / nv;
    mark++;
    const mu = toU(d, midX, midZ), mv = toV(d, midX, midZ), reach = half * Math.SQRT2;
    const i0 = Math.max(0, Math.floor((mu - reach - sides.u0) / du)), i1 = Math.min(nu - 1, Math.floor((mu + reach - sides.u0) / du));
    const j0 = Math.max(0, Math.floor((mv - reach - sides.v0) / dv)), j1 = Math.min(nv - 1, Math.floor((mv + reach - sides.v0) / dv));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const u = uOf(i + 0.5), v = vOf(j + 0.5), x = toX(d, u, v) - midX, z = toZ(d, u, v) - midZ;
        if (x < -half || x >= half || z < -half || z >= half) continue;
        const inside = (openAt(i, j) > 0) + (openAt(i + 1, j) > 0) + (openAt(i, j + 1) > 0) + (openAt(i + 1, j + 1) > 0);
        if (inside === 0) continue;
        if (inside === 4) {
          const a = corner(i, j), b = corner(i + 1, j), c = corner(i, j + 1), e = corner(i + 1, j + 1);
          triangle(a, c, b); triangle(b, c, e);
        } else {
          clipped(i, j, i, j + 1, i + 1, j);
          clipped(i + 1, j, i, j + 1, i + 1, j + 1);
        }
        if (i === 0) edge(0, j, 0, j + 1);
        if (i === nu - 1) edge(nu, j, nu, j + 1);
        if (j === 0) edge(i, 0, i + 1, 0);
        if (j === nv - 1) edge(i, nv, i + 1, nv);
      }
    }
  }

  /** The bales of one field of stubble: along the lines the straw lay in, no two lines level. */
  function strew(cu, cv, half) {
    crops.boundsOf(d, field, cu, cv, sides);
    const a = field.alongV, mu = toU(d, midX, midZ), mv = toV(d, midX, midZ), reach = half * Math.SQRT2;
    const across0 = Math.max(a ? sides.u0 : sides.v0, (a ? mu : mv) - reach) + 2, across1 = Math.min(a ? sides.u1 : sides.v1, (a ? mu : mv) + reach) - 2;
    const along0 = Math.max(a ? sides.v0 : sides.u0, (a ? mv : mu) - reach) + 4, along1 = Math.min(a ? sides.v1 : sides.u1, (a ? mv : mu) + reach) - 4;
    for (let k = Math.ceil(across0 / BALE_LINE_M - 0.5); (k + 0.5) * BALE_LINE_M < across1; k++) {
      const from = cellHash(k, 0, d.id ^ 401);
      for (let m = Math.ceil(along0 / BALE_STEP_M - from); ; m++) {
        const h = cellHash(k, m, d.id ^ 402), along = (m + from + (h - 0.5) * 0.35) * BALE_STEP_M, across = (k + 0.5) * BALE_LINE_M + (h - 0.5) * 1.5;
        if (along > along1) break;
        const u = a ? across : along, v = a ? along : across, x = toX(d, u, v), z = toZ(d, u, v);
        if (along < along0 || Math.abs(x - midX) >= half || Math.abs(z - midZ) >= half || out.bales >= BALES_MOST || crops.openM(d, x, z) <= 0) continue;
        const at = out.bales++ * 4;
        out.bale[at] = x - midX; out.bale[at + 1] = map.heightAt(x, z) - out.midY; out.bale[at + 2] = z - midZ; out.bale[at + 3] = cellHash(k, m, d.id ^ 403) * Math.PI;
      }
    }
  }

  const seen = [];
  /** Everything that stands on the square of ground from (x0, z0), sizeM a side, into `out` (makeCanopy). Squares side by side meet without a gap. */
  function fill(x0, z0, sizeM, into) {
    out = into;
    out.vertices = 0; out.triangles = 0; out.bales = 0; out.full = false;
    const half = sizeM / 2, n = Math.ceil(sizeM / PROBE_M);
    midX = x0 + half; midZ = z0 + half;
    out.midY = map.heightAt(midX, midZ);
    seen.length = 0;
    for (let q = 0; q <= n; q++) {
      for (let p = 0; p <= n; p++) {
        districtAt(x0 + sizeM * p / n, z0 + sizeM * q / n, here);
        let known = false;
        for (let k = 0; k < seen.length; k += 2) known = known || (seen[k] === here.ci && seen[k + 1] === here.cj);
        if (!known) seen.push(here.ci, here.cj);
      }
    }
    for (let k = 0; k < seen.length; k += 2) {
      districtOf(seen[k], seen[k + 1], d);
      const mu = toU(d, midX, midZ), mv = toV(d, midX, midZ), reach = half * Math.SQRT2;
      for (let cv = Math.floor((mv - reach) / d.blockV); cv <= Math.floor((mv + reach) / d.blockV); cv++) {
        for (let cu = Math.floor((mu - reach) / d.blockU); cu <= Math.floor((mu + reach) / d.blockU); cu++) {
          for (let strip = 0; strip < 3 && crops.fieldOf(d, cu, cv, strip, field); strip++) {
            if (field.grows && CROPS[field.crop].canopyM > 0) lay(cu, cv, half);
            else if (field.grows && field.crop === STUBBLE && field.baled) strew(cu, cv, half);
          }
        }
      }
    }
    return out;
  }
  return { fill };
}
