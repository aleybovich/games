// The plant models of js/model/flora/ as numbers. Each of those files is one plant by the game's designer, written
// against a small emitter (add.box, add.face, add.cyl; metres, y up, the origin at the foot of the stem, every part
// tagged "body", the distant silhouette, or "fine"). This file is that emitter: it runs a plant's build() and keeps
// what it emits, as a list of parts to measure (how tall, how wide, where the crown begins: the simulation's tree
// is measured from the drawn one) and as flat arrays to draw (engine/scenery-flora.js makes the geometry of them).
// Pure: no three.js. A corrected file from the designer drops in; nothing here knows any plant by name.
//
// (model/parts.js, written beside this for the buildings, reads the same emitter format; the two are to be folded
// together.)

const SIDES = 8;                      // a cylinder is eight-sided
const CAP_LEAST_M = 0.025;            // the end of a stalk thinner than this is not drawn: a disc under 5 cm across
const GROUND_M = 0.02;                // nor an end that faces down into the ground it stands on
const BOX_FACES = [                   // each face of a box: its outward normal and its four corners (signs of x, y, z)
  [[1, 0, 0], [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]]],
  [[-1, 0, 0], [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]]],
  [[0, 1, 0], [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]]],
  [[0, -1, 0], [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]]],
  [[0, 0, 1], [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]],
  [[0, 0, -1], [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]]],
];

/**
 * Runs a plant's build and returns what it emitted: [{ type: 'face' | 'cyl' | 'box', fine, colour, ... }].
 * A face has `points` ([x, y, z] each); a cylinder `a`, `b` and `r`; a box `at`, `size` and `yaw`.
 */
export function floraParts(build, { variant = 0, detail = true } = {}) {
  const parts = [];
  const add = {
    box(x, y, z, w, h, d, colour, tag, yaw = 0) { parts.push({ type: 'box', fine: tag !== 'body', colour, at: [x, y, z], size: [w, h, d], yaw }); },
    face(colour, tag, ...points) { if (points.length >= 3) parts.push({ type: 'face', fine: tag !== 'body', colour, points }); },
    cyl(ax, ay, az, bx, by, bz, r, colour, tag) { parts.push({ type: 'cyl', fine: tag !== 'body', colour, a: [ax, ay, az], b: [bx, by, bz], r }); },
  };
  build(add, { scale: 1, variant, detail });
  return parts;
}

/** A designer's colour (0xRRGGBB, as a screen shows it) as the game's shaders want it: display values squared. */
export function floraColour(hex, out = [0, 0, 0]) {
  const r = ((hex >> 16) & 255) / 255, g = ((hex >> 8) & 255) / 255, b = (hex & 255) / 255;
  out[0] = r * r; out[1] = g * g; out[2] = b * b;
  return out;
}

/** Two directions square to a unit axis and to each other. */
function across(ax, ay, az) {
  let ux = -az, uy = 0, uz = ax;
  if (Math.abs(ay) > 0.9) { ux = 1 - ax * ax; uy = -ax * ay; uz = -ax * az; }
  const ul = Math.hypot(ux, uy, uz);
  ux /= ul; uy /= ul; uz /= ul;
  return [ux, uy, uz, ay * uz - az * uy, az * ux - ax * uz, ax * uy - ay * ux];
}

/**
 * A plant as arrays to draw. which: 'body' (what the designer draws from far away: build with detail false),
 * 'fine' (only what detail adds) or 'all'. unit: every length is divided by this (a tree is drawn one unit tall,
 * so that an instance's scale is its height). Returns { vertices, triangles, position, normal, colour, centre,
 * fine, index }: flat normals on faces and boxes, round ones on a cylinder's side; `centre` is the middle of the
 * part a vertex belongs to (a fine part is shrunk into its own middle as it is given up with distance), `fine`
 * 1 for a vertex of a fine part.
 */
export function floraMesh(build, { variant = 0, which = 'all', unit = 1 } = {}) {
  const parts = floraParts(build, { variant, detail: which !== 'body' });
  const position = [], normal = [], colour = [], centre = [], fine = [], index = [];
  const rgb = [0, 0, 0];
  let part = null, mid = [0, 0, 0];
  const vertex = (x, y, z, nx, ny, nz) => {
    position.push(x / unit, y / unit, z / unit);
    normal.push(nx, ny, nz);
    colour.push(rgb[0], rgb[1], rgb[2]);
    centre.push(mid[0] / unit, mid[1] / unit, mid[2] / unit);
    fine.push(part.fine ? 1 : 0);
    return position.length / 3 - 1;
  };
  /** A flat convex polygon, counter-clockwise seen from outside, as a fan. */
  const polygon = (points, nx, ny, nz) => {
    const first = position.length / 3;
    for (const p of points) vertex(p[0], p[1], p[2], nx, ny, nz);
    for (let k = 2; k < points.length; k++) index.push(first, first + k - 1, first + k);
  };
  for (part of parts) {
    if (which === 'fine' && !part.fine) continue;
    floraColour(part.colour, rgb);
    if (part.type === 'face') {
      const p = part.points, n = faceNormal(p);
      mid = [0, 0, 0];
      for (const q of p) { mid[0] += q[0] / p.length; mid[1] += q[1] / p.length; mid[2] += q[2] / p.length; }
      polygon(p, n[0], n[1], n[2]);
    } else if (part.type === 'box') {
      const [x, y, z] = part.at, [w, h, d] = part.size, cos = Math.cos(part.yaw), sin = Math.sin(part.yaw);
      mid = part.at;
      for (const [n, corners] of BOX_FACES) {
        const turned = (X, Z) => [X * cos + Z * sin, -X * sin + Z * cos];
        const [nx, nz] = turned(n[0], n[2]);
        polygon(corners.map(c => { const [px, pz] = turned(c[0] * w / 2, c[2] * d / 2); return [x + px, y + c[1] * h / 2, z + pz]; }), nx, n[1], nz);
      }
    } else {
      const { a, b, r } = part;
      const length = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1;
      const ax = (b[0] - a[0]) / length, ay = (b[1] - a[1]) / length, az = (b[2] - a[2]) / length;
      const [ux, uy, uz, wx, wy, wz] = across(ax, ay, az);
      mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
      const ring = [];
      for (let s = 0; s < SIDES; s++) {
        const t = s / SIDES * Math.PI * 2, c = Math.cos(t), si = Math.sin(t);
        ring.push([ux * c + wx * si, uy * c + wy * si, uz * c + wz * si]);
      }
      const first = position.length / 3;
      for (const n of ring) {
        vertex(a[0] + n[0] * r, a[1] + n[1] * r, a[2] + n[2] * r, n[0], n[1], n[2]);
        vertex(b[0] + n[0] * r, b[1] + n[1] * r, b[2] + n[2] * r, n[0], n[1], n[2]);
      }
      for (let s = 0; s < SIDES; s++) {
        const k = first + s * 2, next = first + ((s + 1) % SIDES) * 2;
        index.push(k, k + 1, next, next, k + 1, next + 1);
      }
      if (r >= CAP_LEAST_M) {
        // (seen from outside, the ring runs clockwise round the end at b and the other way round the end at a)
        if (!(ay > 0.5 && a[1] <= GROUND_M)) polygon(ring.map(n => [a[0] + n[0] * r, a[1] + n[1] * r, a[2] + n[2] * r]), -ax, -ay, -az);
        if (!(ay < -0.5 && b[1] <= GROUND_M)) polygon(ring.map(n => [b[0] + n[0] * r, b[1] + n[1] * r, b[2] + n[2] * r]).reverse(), ax, ay, az);
      }
    }
  }
  const vertices = position.length / 3;
  return {
    vertices, triangles: index.length / 3,
    position: new Float32Array(position), normal: new Float32Array(normal), colour: new Float32Array(colour),
    centre: new Float32Array(centre), fine: new Float32Array(fine),
    index: vertices > 65535 ? new Uint32Array(index) : new Uint16Array(index),
  };
}

/** The unit normal of a flat polygon, by Newell's sum: right for any convex polygon however its first corners lie. */
function faceNormal(p) {
  let nx = 0, ny = 0, nz = 0;
  for (let k = 0; k < p.length; k++) {
    const a = p[k], b = p[(k + 1) % p.length];
    nx += (a[1] - b[1]) * (a[2] + b[2]);
    ny += (a[2] - b[2]) * (a[0] + b[0]);
    nz += (a[0] - b[0]) * (a[1] + b[1]);
  }
  const l = Math.hypot(nx, ny, nz) || 1;
  return [nx / l, ny / l, nz / l];
}

function faceArea(p) {
  let nx = 0, ny = 0, nz = 0;
  for (let k = 0; k < p.length; k++) {
    const a = p[k], b = p[(k + 1) % p.length];
    nx += (a[1] - b[1]) * (a[2] + b[2]);
    ny += (a[2] - b[2]) * (a[0] + b[0]);
    nz += (a[0] - b[0]) * (a[1] + b[1]);
  }
  return Math.hypot(nx, ny, nz) / 2;
}

/**
 * A plant measured, over the variants it is drawn in: { height (its top, metres), reach (its furthest point from
 * the upright through its foot), bodyReach (the same of its distant silhouette), crownFoot (the lowest point of the
 * silhouette's leaves: every face of it; stems and boughs are cylinders), stem (the thickest cylinder of the
 * silhouette: the trunk), colour (the mean colour of the silhouette's faces by area, as floraColour gives it) }.
 */
export function measureFlora(build, variants = 1) {
  const m = { height: 0, reach: 0, bodyReach: 0, crownFoot: Infinity, stem: 0, colour: [0, 0, 0] };
  const rgb = [0, 0, 0];
  let area = 0;
  const point = (p, r, fine) => {
    const out = Math.hypot(p[0], p[2]) + r;
    m.height = Math.max(m.height, p[1] + r);
    m.reach = Math.max(m.reach, out);
    if (!fine) m.bodyReach = Math.max(m.bodyReach, out);
  };
  for (let variant = 0; variant < variants; variant++) {
    for (const part of floraParts(build, { variant, detail: true })) {
      if (part.type === 'face') {
        for (const p of part.points) {
          point(p, 0, part.fine);
          if (!part.fine) m.crownFoot = Math.min(m.crownFoot, p[1]);
        }
        if (!part.fine) {
          const a = faceArea(part.points);
          floraColour(part.colour, rgb);
          m.colour[0] += rgb[0] * a; m.colour[1] += rgb[1] * a; m.colour[2] += rgb[2] * a;
          area += a;
        }
      } else if (part.type === 'cyl') {
        point(part.a, part.r, part.fine);
        point(part.b, part.r, part.fine);
        if (!part.fine) m.stem = Math.max(m.stem, part.r);
      } else {
        const half = Math.hypot(part.size[0], part.size[2]) / 2;
        point([part.at[0], part.at[1] + part.size[1] / 2, part.at[2]], half, part.fine);
      }
    }
  }
  if (area > 0) { m.colour[0] /= area; m.colour[1] /= area; m.colour[2] /= area; }
  if (m.crownFoot === Infinity) m.crownFoot = 0;
  return m;
}

const HULL_BANDS = 12;                // a hull is fitted to the plant's width in this many slices of its crown
const HULL_WIDTH = 0.9;               // and is as wide in each as all but its furthest tenth of points
const HULL_TRUNK_FROM = 0.15;         // a crown that begins higher than this share of the plant has a trunk drawn under it

/**
 * A plant's hull: the whole of its distant silhouette as one round lump of `sides` sides, a few dozen triangles,
 * for where a tree is some pixels tall. Three rings and a tip: where the crown begins, where it is widest, and
 * between there and the top, each as wide as the silhouette is there and in the mean colour of its faces there;
 * under a high crown, a trunk of three sides. Arrays as floraMesh gives them (nothing of a hull is fine).
 */
export function floraHull(build, { sides = 5, unit = 1 } = {}) {
  const parts = floraParts(build, { variant: 0, detail: false });
  let top = 0, foot = Infinity, stem = 0;
  const bark = [0, 0, 0], rgb = [0, 0, 0];
  let barkLength = 0;
  for (const part of parts) {
    if (part.type === 'face') for (const q of part.points) { top = Math.max(top, q[1]); foot = Math.min(foot, q[1]); }
    else if (part.type === 'cyl') {
      const length = Math.hypot(part.b[0] - part.a[0], part.b[1] - part.a[1], part.b[2] - part.a[2]) * part.r;
      floraColour(part.colour, rgb);
      bark[0] += rgb[0] * length; bark[1] += rgb[1] * length; bark[2] += rgb[2] * length;
      barkLength += length;
      stem = Math.max(stem, part.r);
    }
  }
  if (foot === Infinity) { foot = 0; top = 1; }
  // the silhouette's points and colours, by slice of the crown
  const reach = [], colours = [], areas = [];
  for (let b = 0; b < HULL_BANDS; b++) { reach.push([]); colours.push([0, 0, 0]); areas.push(0); }
  const bandOf = y => Math.max(0, Math.min(HULL_BANDS - 1, Math.floor((y - foot) / (top - foot) * HULL_BANDS)));
  for (const part of parts) {
    if (part.type !== 'face') continue;
    const p = part.points, mid = [0, 0, 0];
    for (const q of p) { mid[0] += q[0] / p.length; mid[1] += q[1] / p.length; mid[2] += q[2] / p.length; }
    for (let k = 0; k < p.length; k++) {
      const a = p[k], b = p[(k + 1) % p.length];
      reach[bandOf(a[1])].push(Math.hypot(a[0], a[2]));
      reach[bandOf((a[1] + b[1]) / 2)].push(Math.hypot((a[0] + b[0]) / 2, (a[2] + b[2]) / 2));
    }
    const area = faceArea(p), band = bandOf(mid[1]);
    floraColour(part.colour, rgb);
    colours[band][0] += rgb[0] * area; colours[band][1] += rgb[1] * area; colours[band][2] += rgb[2] * area;
    areas[band] += area;
  }
  const wide = reach.map(list => { list.sort((a, b) => a - b); return list.length ? list[Math.min(list.length - 1, Math.floor(list.length * HULL_WIDTH))] : 0; });
  let widest = 0;
  for (let b = 1; b < HULL_BANDS; b++) if (wide[b] > wide[widest]) widest = b;
  const span = top - foot, bandY = b => foot + (b + 0.5) * span / HULL_BANDS;
  // the three rings: [height, width, the slices whose colour it takes]
  const y1 = widest === 0 ? foot + span * 0.3 : bandY(widest), y2 = y1 + (top - y1) * 0.6;
  const widthAt = y => { const b = bandOf(y); return wide[b] || wide[widest]; };
  const rings = [[foot + span * 0.02, widest === 0 ? wide[0] : Math.min(wide[0] || wide[widest] * 0.5, wide[widest] * 0.8)], [y1, widest === 0 ? widthAt(y1) : wide[widest]], [y2, widthAt(y2)]];
  const colourAt = (y0, y1, out) => {
    let area = 0;
    out[0] = out[1] = out[2] = 0;
    for (let b = 0; b < HULL_BANDS; b++) {
      if (bandY(b) < y0 || bandY(b) > y1 || !areas[b]) continue;
      out[0] += colours[b][0]; out[1] += colours[b][1]; out[2] += colours[b][2];
      area += areas[b];
    }
    if (area === 0) { for (let b = 0; b < HULL_BANDS; b++) { out[0] += colours[b][0]; out[1] += colours[b][1]; out[2] += colours[b][2]; area += areas[b]; } }
    out[0] /= area || 1; out[1] /= area || 1; out[2] /= area || 1;
    return out;
  };
  const position = [], normal = [], colour = [], index = [];
  const vertex = (x, y, z, nx, ny, nz, c) => {
    const l = Math.hypot(nx, ny, nz) || 1;
    position.push(x / unit, y / unit, z / unit);
    normal.push(nx / l, ny / l, nz / l);
    colour.push(c[0], c[1], c[2]);
    return position.length / 3 - 1;
  };
  // (the lump is lit as the round thing it stands for: its normals are an egg's about its widest ring)
  const most = Math.max(rings[0][1], rings[1][1], rings[2][1]) || 1, tall = Math.max(top - y1, y1 - foot) || 1;
  const first = [];
  const edges = [[foot, (rings[0][0] + rings[1][0]) / 2], [(rings[0][0] + rings[1][0]) / 2, (rings[1][0] + rings[2][0]) / 2], [(rings[1][0] + rings[2][0]) / 2, top]];
  for (let r = 0; r < 3; r++) {
    const [y, width] = rings[r], c = colourAt(edges[r][0], edges[r][1], [0, 0, 0]);
    first.push(position.length / 3);
    for (let k = 0; k < sides; k++) {
      const a = (k + r * 0.5) / sides * 2 * Math.PI, x = Math.cos(a) * width, z = Math.sin(a) * width;
      vertex(x, y, z, x / (most * most), (y - y1) / (tall * tall), z / (most * most), c);
    }
  }
  const tip = vertex(0, top, 0, 0, 1, 0, colourAt(rings[2][0], top, [0, 0, 0]));
  for (let r = 0; r < 2; r++) {
    for (let k = 0; k < sides; k++) {
      // (each ring is turned half a side from the one below: a band of triangles between them)
      const a = first[r] + k, b = first[r] + (k + 1) % sides, c = first[r + 1] + k, d = first[r + 1] + (k + sides - 1) % sides;
      index.push(a, c, b, a, d, c);
    }
  }
  for (let k = 0; k < sides; k++) index.push(first[2] + k, tip, first[2] + (k + 1) % sides);
  if (foot > HULL_TRUNK_FROM * top && barkLength > 0) {
    const c = [bark[0] / barkLength, bark[1] / barkLength, bark[2] / barkLength], r = Math.max(stem, 0.012 * top);
    const base = position.length / 3;
    for (let k = 0; k < 3; k++) {
      const a = k / 3 * 2 * Math.PI, x = Math.cos(a) * r, z = Math.sin(a) * r;
      vertex(x, 0, z, x, 0, z, c);
      vertex(x, foot + span * 0.05, z, x, 0, z, c);
    }
    for (let k = 0; k < 3; k++) {
      const a = base + k * 2, b = base + ((k + 1) % 3) * 2;
      index.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const vertices = position.length / 3;
  return {
    vertices, triangles: index.length / 3, position: new Float32Array(position), normal: new Float32Array(normal), colour: new Float32Array(colour),
    centre: new Float32Array(vertices * 3), fine: new Uint8Array(vertices), index: vertices > 65535 ? new Uint32Array(index) : new Uint16Array(index),
  };
}
