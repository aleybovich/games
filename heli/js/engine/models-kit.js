// The modelling toolkit: lofted hulls, wings, lathed and extruded shapes, a merge, and the two ways of painting
// (a camouflage atlas laid on by position, and plain vertex colours). Every shape comes back as a flat list of
// triangles (position, normal, uv, color), nose along -z, so any number of them merge into one draw call.
import { THREE } from './three.js';

export const TAU = Math.PI * 2;

/* ---------- colour ---------- */

const toLinear = v => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
/** A colour written the usual way (0xrrggbb, as the eye sees it) as the linear [r, g, b] the renderer works in. */
export function lin(hex, gain = 1) {
  return [toLinear((hex >> 16 & 255) / 255) * gain, toLinear((hex >> 8 & 255) / 255) * gain, toLinear((hex & 255) / 255) * gain];
}

/* ---------- the atlas layout every paint texture shares ---------- */

// Left three quarters: the camouflage, mapped in metres. Right quarter: a white block (plain parts point at it and
// take their whole colour from the vertices) over a grid of small pictures for markings.
export const ATLAS = { CAMO_SHARE: 0.75, COLS: 4, ROWS: 6, WHITE_U: 0.875, WHITE_V: 0.875 };
const EDGE = 0.004;
/** [u0, v0, u1, v1] of marking picture `index`, a little inside its cell so a neighbour never bleeds in. */
export function cellRect(index) {
  const w = (1 - ATLAS.CAMO_SHARE) / ATLAS.COLS, h = ATLAS.CAMO_SHARE / ATLAS.ROWS;
  const col = index % ATLAS.COLS, row = Math.floor(index / ATLAS.COLS);
  const u = ATLAS.CAMO_SHARE + col * w, v = row * h;
  return [u + w * 0.04, v + h * 0.04, u + w * 0.96, v + h * 0.96];
}

/* ---------- normals ---------- */

/**
 * Normals that are smooth where the surface bends gently and sharp where it folds by more than `degrees`:
 * curved hulls shade as curves, while chines, wing edges and panel steps stay crisp. Returns loose triangles.
 */
export function creased(geometry, degrees = 38) {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  const position = flat.attributes.position;
  const count = position.count;
  const faceNormals = new Float32Array(count);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  const corners = new Map();
  const keys = new Array(count);
  for (let i = 0; i < count; i += 3) {
    a.fromBufferAttribute(position, i);
    b.fromBufferAttribute(position, i + 1);
    c.fromBufferAttribute(position, i + 2);
    n.subVectors(b, a).cross(c.sub(a));
    faceNormals[i] = n.x; faceNormals[i + 1] = n.y; faceNormals[i + 2] = n.z;
    for (let k = 0; k < 3; k++) {
      const j = i + k;
      const key = keys[j] = Math.round(position.getX(j) * 500) + ',' + Math.round(position.getY(j) * 500) + ',' + Math.round(position.getZ(j) * 500);
      const list = corners.get(key);
      if (list) list.push(i); else corners.set(key, [i]);
    }
  }
  const limit = Math.cos(degrees * Math.PI / 180);
  const normals = new Float32Array(count * 3);
  const mine = new THREE.Vector3(), other = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    const face = i - (i % 3);
    mine.set(faceNormals[face], faceNormals[face + 1], faceNormals[face + 2]);
    const area = mine.length();
    n.copy(mine);
    if (area > 1e-12) {
      mine.multiplyScalar(1 / area);
      for (const f of corners.get(keys[i])) {
        if (f === face) continue;
        other.set(faceNormals[f], faceNormals[f + 1], faceNormals[f + 2]);
        const size = other.length();
        if (size > 1e-12 && other.dot(mine) / size > limit) n.add(other);
      }
    } else n.set(0, 1, 0);
    n.normalize();
    normals[i * 3] = n.x; normals[i * 3 + 1] = n.y; normals[i * 3 + 2] = n.z;
  }
  flat.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  return flat;
}

function fromArrays(pos, idx, extra) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (extra) for (const name in extra) geometry.setAttribute(name, new THREE.Float32BufferAttribute(extra[name], name === 'uv' ? 2 : 1));
  geometry.setIndex(idx);
  return geometry;
}

/* ---------- lofted hulls ---------- */

/** Stations [z, halfWidth, top, bottom = top, y = 0] smoothed into `steps` rings between each pair. */
function ringsOf(stations, steps) {
  const full = stations.map(s => [s[0], s[1], s[2], s[3] == null ? s[2] : s[3], s[4] || 0]);
  const at = i => full[Math.max(0, Math.min(full.length - 1, i))];
  const rings = [];
  for (let i = 0; i < full.length - 1; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    for (let s = 0; s < steps; s++) {
      const t = s / steps, t2 = t * t, t3 = t2 * t;
      const ring = [p1[0] + (p2[0] - p1[0]) * t];
      for (let k = 1; k < 5; k++) {
        // Catmull-Rom, kept between its two stations so a taper never swells or turns inside out
        const value = 0.5 * (2 * p1[k] + (p2[k] - p0[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * t3);
        const low = Math.min(p1[k], p2[k]), high = Math.max(p1[k], p2[k]), slack = (high - low) * 0.12;
        const kept = Math.min(high + slack, Math.max(low - slack, value));
        ring.push(k < 4 ? Math.max(0.004, kept) : kept);
      }
      rings.push(ring);
    }
  }
  rings.push(full[full.length - 1]);
  return rings;
}

/** The point of a ring at `angle` (0 = starboard, a quarter turn = the top). */
function ringPoint(ring, angle, shape, grow, out) {
  const c = Math.cos(angle), s = Math.sin(angle);
  const power = 2 / (s >= 0 ? shape.top : shape.bottom);
  out[0] = (ring[1] + grow) * Math.sign(c) * Math.pow(Math.abs(c), power);
  out[1] = ring[4] + ((s >= 0 ? ring[2] : ring[3]) + grow) * Math.sign(s) * Math.pow(Math.abs(s), power);
  out[2] = ring[0];
  return out;
}

function ringAt(rings, z) {
  let i = 0;
  while (i < rings.length - 2 && rings[i + 1][0] < z) i++;
  const a = rings[i], b = rings[i + 1];
  const t = Math.max(0, Math.min(1, (z - a[0]) / Math.max(1e-6, b[0] - a[0])));
  return a.map((v, k) => v + (b[k] - v) * t);
}

/** The rings between two z, with a ring exactly at each end, so a band starts and stops where it was asked to. */
function cutRings(rings, from, to) {
  if (from === -Infinity && to === Infinity) return rings;
  const first = Math.max(from, rings[0][0]), last = Math.min(to, rings[rings.length - 1][0]);
  const inside = rings.filter(r => r[0] > first + 1e-4 && r[0] < last - 1e-4);
  return [ringAt(rings, first), ...inside, ringAt(rings, last)];
}

const SHAPE_DEFAULTS = { around: 20, steps: 4, top: 2.2, bottom: null, caps: true, from: -Infinity, to: Infinity, grow: 0 };

/**
 * A fuselage lofted through stations. The cross-section is a superellipse with its own roundness above and below
 * the waterline: 2 is an ellipse, more is boxier, 1 is a sharp V. Its uv is "unwrapped skin" in metres (distance
 * round the skin from the spine, z) and `turn` says how far round a vertex is (0 spine .. 1 keel), which is how the
 * camouflage and the underside colour are laid on without a seam.
 */
export function hull(stations, options = {}) {
  const o = { ...SHAPE_DEFAULTS, ...options };
  const shape = { top: o.top, bottom: o.bottom == null ? o.top : o.bottom };
  const around = o.around;
  const rings = cutRings(ringsOf(stations, o.steps), o.from, o.to);
  const pos = [], idx = [], uv = [], turn = [];
  const point = [0, 0, 0], per = around + 1, half = around / 2;
  const girth = new Float32Array(per);
  for (const ring of rings) {
    const start = pos.length / 3;
    for (let k = 0; k <= around; k++) {
      // the ring starts and ends at the keel, so the unwrapped skin has its one seam where nobody looks
      ringPoint(ring, -Math.PI / 2 + k / around * TAU, shape, o.grow, point);
      pos.push(point[0], point[1], point[2]);
      girth[k] = k === 0 ? 0 : girth[k - 1] + Math.hypot(point[0] - pos[(start + k - 1) * 3], point[1] - pos[(start + k - 1) * 3 + 1]);
    }
    for (let k = 0; k <= around; k++) {
      uv.push(girth[half] - girth[k], ring[0]);
      turn.push(Math.abs(k - half) / half);
    }
  }
  for (let r = 0; r < rings.length - 1; r++) for (let k = 0; k < around; k++) {
    const a = r * per + k, b = a + 1, c = a + per, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  if (o.caps) {
    for (const end of [0, rings.length - 1]) {
      const ring = rings[end], centre = pos.length / 3;
      pos.push(0, ring[4] + (ring[2] - ring[3]) * 0.3, ring[0]);
      uv.push(0, ring[0]);
      turn.push(0.5);
      for (let k = 0; k < around; k++) {
        if (end === 0) idx.push(centre, k + 1, k); else idx.push(centre, end * per + k, end * per + k + 1);
      }
    }
  }
  const geometry = creased(fromArrays(pos, idx, { uv, turn }), o.crease || 38);
  geometry.userData.skin = true;
  return geometry;
}

/** A band of paint or a frame wrapped round part of a hull: the same shape, a touch proud of it. */
export function band(stations, options, from, to, grow = 0.012) {
  return hull(stations, { ...options, steps: (options.steps || SHAPE_DEFAULTS.steps) * 2, from, to, grow, caps: false });
}

/**
 * A marking laid on a hull's skin: a small curved sheet over z from..to and height turnFrom..turnTo (0 spine,
 * 0.5 the widest point, 1 keel) on one side (+1 starboard, -1 port), showing atlas picture `cell` the right way
 * round for someone looking at that side. With no cell it is a bare sheet to paint plain (a window, a stripe).
 */
export function hullPatch(stations, options, from, to, turnFrom, turnTo, side, cell, grow = 0.014, cuts = 4) {
  const o = { ...SHAPE_DEFAULTS, ...options };
  const shape = { top: o.top, bottom: o.bottom == null ? o.top : o.bottom };
  const rings = ringsOf(stations, o.steps);
  const [u0, v0, u1, v1] = cell == null ? [0, 0, 0, 0] : cellRect(cell);
  const pos = [], uv = [], idx = [], point = [0, 0, 0];
  for (let i = 0; i <= cuts; i++) {
    const ring = ringAt(rings, from + (to - from) * i / cuts);
    for (let j = 0; j <= cuts; j++) {
      const t = turnFrom + (turnTo - turnFrom) * j / cuts;
      ringPoint(ring, Math.PI / 2 - side * t * Math.PI, shape, grow, point);
      pos.push(point[0], point[1], point[2]);
      // starboard: the nose is to the viewer's right, so the picture's left edge is aft
      const along = side > 0 ? 1 - i / cuts : i / cuts;
      uv.push(u0 + (u1 - u0) * along, v1 - (v1 - v0) * j / cuts);
    }
  }
  for (let i = 0; i < cuts; i++) for (let j = 0; j < cuts; j++) {
    const a = i * (cuts + 1) + j, b = a + 1, c = a + cuts + 1, d = c + 1;
    if (side > 0) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
  }
  const geometry = creased(fromArrays(pos, idx, { uv }), 60);
  return cell == null ? geometry : white(geometry);
}

/** A flat marking: corners bottom-left, bottom-right, top-right, top-left as seen from the side it faces. */
export function decal(cell, bl, br, tr, tl) {
  const [u0, v0, u1, v1] = cellRect(cell);
  const pos = [...bl, ...br, ...tr, ...tl];
  const geometry = creased(fromArrays(pos, [0, 1, 2, 0, 2, 3], { uv: [u0, v0, u1, v0, u1, v1, u0, v1] }), 60);
  return white(geometry);
}

function white(geometry) {
  const count = geometry.attributes.position.count;
  geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3).fill(1), 3));
  geometry.userData.painted = true;
  return geometry;
}

/* ---------- wings, lathes, slabs, simple solids ---------- */

// an aerofoil: [how far back along the chord, how thick there]
const AEROFOIL = [[0, 0], [0.06, 0.6], [0.28, 1], [0.64, 0.72], [1, 0.08]];
/**
 * A wing, fin or blade lofted through sections { at: [x, y, z] of the leading edge, chord, thick }. It has a real
 * section: a rounded leading edge, a full middle and a thin trailing edge. Thickness is measured square to the span.
 */
export function wing(sections, { under = 0.6, crease = 32 } = {}) {
  const first = sections[0].at, last = sections[sections.length - 1].at;
  const span = new THREE.Vector2(last[0] - first[0], last[1] - first[1]).normalize();
  const nx = -span.y, ny = span.x;
  const pos = [], idx = [];
  const per = AEROFOIL.length * 2 - 2;
  for (const section of sections) {
    const [x, y, z] = section.at;
    const half = section.thick / 2;
    const ring = [];
    for (let k = 0; k < AEROFOIL.length; k++) ring.push([AEROFOIL[k][0], AEROFOIL[k][1]]);
    for (let k = AEROFOIL.length - 2; k >= 1; k--) ring.push([AEROFOIL[k][0], -AEROFOIL[k][1] * under]);
    for (const [along, height] of ring) pos.push(x + nx * height * half, y + ny * height * half, z + along * section.chord);
  }
  for (let s = 0; s < sections.length - 1; s++) for (let k = 0; k < per; k++) {
    const a = s * per + k, b = s * per + (k + 1) % per, c = a + per, d = b + per;
    idx.push(a, b, c, b, d, c);
  }
  for (const end of [0, sections.length - 1]) {
    const centre = pos.length / 3, section = sections[end];
    pos.push(section.at[0], section.at[1], section.at[2] + section.chord * 0.45);
    for (let k = 0; k < per; k++) {
      const a = end * per + k, b = end * per + (k + 1) % per;
      if (end === 0) idx.push(centre, b, a); else idx.push(centre, a, b);
    }
  }
  return creased(fromArrays(pos, idx), crease);
}

/** A shape turned on a lathe about the z axis: profile [[z, radius], ...] from the nose back. */
export function spin(profile, sides = 12, crease = 40) {
  const pos = [], idx = [];
  for (const [z, r] of profile) for (let k = 0; k < sides; k++) {
    const angle = k / sides * TAU;
    pos.push(Math.cos(angle) * r, Math.sin(angle) * r, z);
  }
  for (let p = 0; p < profile.length - 1; p++) for (let k = 0; k < sides; k++) {
    const a = p * sides + k, b = p * sides + (k + 1) % sides, c = a + sides, d = b + sides;
    if (profile[p][1] > 1e-5) idx.push(a, b, c);
    if (profile[p + 1][1] > 1e-5) idx.push(b, d, c);
  }
  return creased(fromArrays(pos, idx), crease);
}

/** A side profile [[z, y], ...] (any simple polygon) given a width across x: hulls of vehicles, brackets, berms. */
export function slab(profile, width, crease = 30) {
  const shape = new THREE.Shape(profile.map(p => new THREE.Vector2(p[0], p[1])));
  const solid = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
  const position = solid.attributes.position;
  const out = new Float32Array(position.count * 3);
  // the shape's (x, y, depth) become the model's (z, y, x); that swap turns every triangle over, so wind them back
  for (let i = 0; i < position.count; i += 3) for (let k = 0; k < 3; k++) {
    const from = i + (k === 0 ? 0 : 3 - k), to = (i + k) * 3;
    out[to] = position.getZ(from) - width / 2;
    out[to + 1] = position.getY(from);
    out[to + 2] = position.getX(from);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(out, 3));
  return creased(geometry, crease);
}

export const box = (w, h, d) => creased(new THREE.BoxGeometry(w, h, d));
/** A tube along z: radius `front` at the nose end, `back` at the tail end. */
export function tube(front, back, length, sides = 10, open = false) {
  const geometry = new THREE.CylinderGeometry(front, back, length, sides, 1, open);
  geometry.rotateX(-Math.PI / 2);
  return creased(geometry, 50);
}
/** An upright cylinder. */
export const post = (top, bottom, height, sides = 10) => creased(new THREE.CylinderGeometry(top, bottom, height, sides), 50);
export const ball = (radius, across = 10, down = 6) => creased(new THREE.SphereGeometry(radius, across, down), 80);
/** A wheel on an axle along x: a tyre with a rounded shoulder and a dished hub. */
export function wheel(radius, width, sides = 14) {
  const w = width / 2, r = radius;
  const tyre = spin([[-w, r * 0.45], [-w, r * 0.86], [-w * 0.6, r], [w * 0.6, r], [w, r * 0.86], [w, r * 0.45], [w * 0.7, r * 0.42], [-w * 0.7, r * 0.42], [-w, r * 0.45]], sides, 50);
  return turn(tyre, 0, Math.PI / 2, 0);
}

/** A flat plate through three or four points, with both faces (a missile fin, an aerial, a flap of canvas). */
export function plate(points) {
  const pos = points.flat();
  const idx = points.length === 3 ? [0, 1, 2, 0, 2, 1] : [0, 1, 2, 0, 2, 3, 0, 2, 1, 0, 3, 2];
  return creased(fromArrays(pos, idx), 5);
}
const FROM = new THREE.Vector3(), TO = new THREE.Vector3(), AIM = new THREE.Quaternion(), AFT = new THREE.Vector3(0, 0, 1);
/** A round bar from point a to point b: struts, barrels, rails. */
export function rod(a, b, radius, sides = 6, endRadius = radius) {
  FROM.fromArray(a);
  TO.fromArray(b);
  const length = FROM.distanceTo(TO);
  const geometry = tube(radius, endRadius, length, sides);
  AIM.setFromUnitVectors(AFT, TO.clone().sub(FROM).normalize());
  geometry.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(AIM));
  geometry.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  return geometry;
}
/** `count` copies of a shape spaced evenly round the z axis (fins round a missile). */
export function around(geometry, count, phase = 0) {
  const copies = [];
  for (let k = 0; k < count; k++) copies.push(turn(geometry.clone(), 0, 0, phase + k / count * TAU));
  for (const copy of copies) copy.userData = { ...geometry.userData };
  return copies;
}

/* ---------- moving shapes about ---------- */

export function move(geometry, x, y, z) {
  geometry.translate(x, y, z);
  if (geometry.userData.skin && !geometry.userData.painted) {
    const uv = geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) + z);
  }
  return geometry;
}
const EULER = new THREE.Euler(), MATRIX = new THREE.Matrix4();
/** Turns a shape about the origin: x then y then z, radians. */
export function turn(geometry, rx, ry, rz) {
  geometry.applyMatrix4(MATRIX.makeRotationFromEuler(EULER.set(rx, ry, rz, 'ZYX')));
  return geometry;
}
export function stretch(geometry, sx, sy, sz) {
  geometry.scale(sx, sy, sz);
  if (sx * sy * sz < 0) flip(geometry);
  return geometry;
}
function flip(geometry) {
  for (const name in geometry.attributes) {
    const attribute = geometry.attributes[name], size = attribute.itemSize, array = attribute.array;
    for (let i = 0; i < attribute.count; i += 3) for (let k = 0; k < size; k++) {
      const a = (i + 1) * size + k, b = (i + 2) * size + k, held = array[a];
      array[a] = array[b];
      array[b] = held;
    }
  }
  return geometry;
}
/** A copy mirrored to the other side (x -> -x), wound the right way again. */
export function mirrorX(geometry) {
  const copy = geometry.clone();
  copy.userData = { ...geometry.userData };
  const position = copy.attributes.position, normal = copy.attributes.normal;
  for (let i = 0; i < position.count; i++) {
    position.setX(i, -position.getX(i));
    normal.setX(i, -normal.getX(i));
  }
  if (copy.userData.skin && !copy.userData.painted) {
    const uv = copy.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, -uv.getX(i));
  }
  return flip(copy);
}

/* ---------- paint ---------- */

const P = new THREE.Vector3(), N = new THREE.Vector3(), FACE = new THREE.Vector3(), E1 = new THREE.Vector3(), E2 = new THREE.Vector3();

function colourAttribute(geometry) {
  const count = geometry.attributes.position.count;
  if (!geometry.attributes.color) geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3).fill(1), 3));
  if (!geometry.attributes.uv) geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  return geometry.attributes.color;
}

/**
 * Plain paint: the colour comes from the vertices alone. `colour` is [r, g, b] (linear) or a function
 * (position, normal) -> [r, g, b], which is how soot, dust and shading are put on.
 */
export function plain(geometry, colour) {
  const color = colourAttribute(geometry), uv = geometry.attributes.uv;
  const position = geometry.attributes.position, normal = geometry.attributes.normal;
  for (let i = 0; i < position.count; i++) {
    const c = typeof colour === 'function' ? colour(P.fromBufferAttribute(position, i), N.fromBufferAttribute(normal, i)) : colour;
    color.setXYZ(i, c[0], c[1], c[2]);
    uv.setXY(i, ATLAS.WHITE_U, ATLAS.WHITE_V);
  }
  geometry.userData.painted = true;
  return geometry;
}

/** Plain paint with hard edges: each triangle takes one colour from `colour(centre of the triangle, its facing)`. */
export function flat(geometry, colour) {
  const color = colourAttribute(geometry), uv = geometry.attributes.uv;
  const position = geometry.attributes.position;
  for (let i = 0; i < position.count; i += 3) {
    E1.fromBufferAttribute(position, i + 1).sub(P.fromBufferAttribute(position, i));
    E2.fromBufferAttribute(position, i + 2).sub(P);
    FACE.crossVectors(E1, E2).normalize();
    P.add(E1.multiplyScalar(1 / 3)).add(E2.multiplyScalar(1 / 3));
    const c = colour(P, FACE);
    for (let k = i; k < i + 3; k++) {
      color.setXYZ(k, c[0], c[1], c[2]);
      uv.setXY(k, ATLAS.WHITE_U, ATLAS.WHITE_V);
    }
  }
  geometry.userData.painted = true;
  return geometry;
}

const clampUnit = v => Math.max(EDGE, Math.min(1 - EDGE, v));
/**
 * Camouflage from the atlas, laid on by position so it runs unbroken from part to part. `scheme` says which metres
 * of the model the atlas covers: { across, z0, length }. A hull uses its unwrapped skin; anything else is projected
 * from above or from the side, whichever a triangle faces. `belly` (a colour) paints the underside plain: on a hull
 * every panel further round than `bellyFrom`, elsewhere every triangle that faces down. `tint` (position) -> a
 * number or [r, g, b] multiplies the paint: staining and fading.
 */
export function camo(geometry, scheme, { belly = null, bellyFrom = 0.7, tint = null, shift = 0 } = {}) {
  const color = colourAttribute(geometry), uv = geometry.attributes.uv;
  const position = geometry.attributes.position;
  const turnOf = geometry.attributes.turn, skin = geometry.userData.skin && turnOf;
  for (let i = 0; i < position.count; i += 3) {
    E1.fromBufferAttribute(position, i + 1).sub(P.fromBufferAttribute(position, i));
    E2.fromBufferAttribute(position, i + 2).sub(P);
    FACE.crossVectors(E1, E2).normalize();
    const under = belly && (skin ? Math.min(turnOf.getX(i), turnOf.getX(i + 1), turnOf.getX(i + 2)) >= bellyFrom - 1e-4 : FACE.y < -0.45);
    const ax = Math.abs(FACE.x), ay = Math.abs(FACE.y), az = Math.abs(FACE.z);
    for (let k = i; k < i + 3; k++) {
      P.fromBufferAttribute(position, k);
      if (under) {
        const c = typeof belly === 'function' ? belly(P) : belly;
        color.setXYZ(k, c[0], c[1], c[2]);
        uv.setXY(k, ATLAS.WHITE_U, ATLAS.WHITE_V);
        continue;
      }
      let across, along;
      if (skin) { across = uv.getX(k); along = uv.getY(k); }
      else if (ay >= ax && ay >= az) { across = P.x; along = P.z; }
      else if (ax >= az) { across = P.y + 0.6; along = P.z; }
      else { across = P.x; along = P.z + P.y; }
      uv.setXY(k, clampUnit((across + shift) / scheme.across + 0.5) * ATLAS.CAMO_SHARE, clampUnit((along - scheme.z0) / scheme.length));
      const t = tint ? tint(P) : 1;
      if (typeof t === 'number') color.setXYZ(k, t, t, t); else color.setXYZ(k, t[0], t[1], t[2]);
    }
  }
  geometry.userData.painted = true;
  return geometry;
}

/* ---------- one draw call from many shapes ---------- */

/** Joins painted shapes into one geometry (position, normal, uv, color). */
export function merge(list) {
  let count = 0;
  for (const geometry of list) count += geometry.attributes.position.count;
  const position = new Float32Array(count * 3), normal = new Float32Array(count * 3), color = new Float32Array(count * 3), uv = new Float32Array(count * 2);
  let at = 0;
  for (const geometry of list) {
    const n = geometry.attributes.position.count;
    if (!geometry.userData.painted) plain(geometry, [1, 0, 1]);   // an unpainted part shows up magenta: a bug to see, not to hide
    position.set(geometry.attributes.position.array.subarray(0, n * 3), at * 3);
    normal.set(geometry.attributes.normal.array.subarray(0, n * 3), at * 3);
    color.set(geometry.attributes.color.array.subarray(0, n * 3), at * 3);
    uv.set(geometry.attributes.uv.array.subarray(0, n * 2), at * 2);
    at += n;
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(position, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(color, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  merged.computeBoundingSphere();
  merged.computeBoundingBox();
  return merged;
}

/** A mesh of merged shapes, named so makeModel can find it again in a copy. */
export function part(list, material, name = '') {
  const mesh = new THREE.Mesh(merge(list), material);
  mesh.name = name;
  return mesh;
}
/** An empty named pivot at (x, y, z). */
export function pivot(name, x = 0, y = 0, z = 0) {
  const group = new THREE.Group();
  group.name = name;
  group.position.set(x, y, z);
  return group;
}
