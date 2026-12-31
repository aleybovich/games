// Tools the models of the ground war share: boxes and bars with near and far detail, bodies built up from sections, tracks, banks of
// earth, sandbags, and a soldier posed once and for all. Each model's own build() calls them; nothing here is a model. Pure.
import * as PERSON from './person.js';

/** The colours of either side's vehicles, whole and burnt out: [main, second, dark, dust, metal, black, trim]. The first two pairs are the ones their other vehicles have. */
export const PAINT = {
  them: [0x49563b, 0x64704c, 0x333f2e, 0x6b6248, 0x828471, 0x272929, 0x796c50],
  us: [0x899155, 0xc5ad77, 0x56623e, 0x998463, 0x686d62, 0x282b2a, 0x727d4b],
  burnt: [0x393635, 0x524b43, 0x242425, 0x463832, 0x71665a, 0x1b1b1c, 0x834932],
};
export const EARTH = { top: 0x8a7350, side: 0x6e5a3f, dark: 0x4b3e2d, grass: 0x6d7444, plank: 0x8f7a55, log: 0x6b5539, bag: 0xa3966f, bagDark: 0x877b59, concrete: 0x9b9a92, net: 0x5b6440, netLight: 0x77794f, steel: 0x5b5f5d };
/** Whether a model is asked for burnt out: by name, or as the other modules number it. */
export const isBurnt = ({ burnt = false, variant = 0 } = {}) => burnt || variant === 1;

const SIDES = [-1, 1];
/** box and bar: always there; fine and pin: only near by; body: sections one over the other; prism: a side view given a width. */
export function tools(add, detail) {
  const box = (x, y, z, w, h, l, colour, yaw = 0) => add.box(x, y, z, w, h, l, colour, 'body', yaw);
  const fine = (x, y, z, w, h, l, colour, yaw = 0, tag = 'fine') => { if (detail) add.box(x, y, z, w, h, l, colour, tag, yaw); };
  const bar = (a, b, r, colour) => add.cyl(...a, ...b, r, colour, 'body');
  const pin = (a, b, r, colour, tag = 'fine') => { if (detail) add.cyl(...a, ...b, r, colour, tag); };
  const face = (colour, ...points) => add.face(colour, 'body', ...points);
  /** Both sides of a thin sheet: a face is drawn from its front alone, so two back to back. */
  const sheet = (colour, inside, ...points) => { face(colour, ...points); face(inside, ...points.slice().reverse()); };
  /** Horizontal sections from the bottom up: [height, width, length, z, x, how much of the corners is cut off (metres)]. */
  function body(colour, ...rows) {
    let last = null;
    const cut = rows.some(row => row[5]);
    for (const [y, w, l, z = 0, x = 0, c = 0] of rows) {
      const a = w / 2, b = l / 2, k = Math.max(c, 0.02);
      const ring = (cut ? [[-a, -b + k], [-a, b - k], [-a + k, b], [a - k, b], [a, b - k], [a, -b + k], [a - k, -b], [-a + k, -b]] : [[-a, -b], [-a, b], [a, b], [a, -b]]).map(([i, j]) => [x + i, y, z + j]);
      if (!last) face(colour, ...ring.slice().reverse());
      else ring.forEach((p, i) => { const j = (i + 1) % ring.length; face(colour, last[i], last[j], ring[j], p); });
      last = ring;
    }
    face(colour, ...last);
  }
  /** A side view [z, y], convex, going round from the lower rear over the top to the front, given a width about x. */
  function prism(colour, x, width, points) {
    const [left, right] = SIDES.map(s => points.map(([z, y]) => [x + s * width / 2, y, z]));
    face(colour, ...left.slice().reverse());
    face(colour, ...right);
    points.forEach((p, i) => { const j = (i + 1) % points.length; face(colour, right[i], left[i], left[j], right[j]); });
  }
  /** A track with its road wheels: x to its middle; [rear, front] of the ground it lies on; the height of its upper run; how far the ends stand out. */
  function track(x, width, [rear, front], top, out, wheels, radius, [black, rim, metal], skirt = null) {
    const side = Math.sign(x);
    prism(black, x, width, [[rear, 0], [rear - out, top * 0.62], [rear - out * 0.75, top], [front + out * 0.75, top], [front + out, top * 0.62], [front, 0]]);
    if (!detail) return;
    for (let i = 0; i < wheels; i++) {
      const z = rear + (front - rear) * (i + 0.1) / (wheels - 0.8);
      pin([x + side * (width / 2 - 0.02), radius + 0.04, z], [x + side * (width / 2 + 0.05), radius + 0.04, z], radius, rim);
      fine(x + side * (width / 2 + 0.06), radius + 0.04, z, 0.05, radius * 0.6, radius * 0.6, metal);
    }
    if (skirt) fine(x + side * (width / 2 + 0.07), ...skirt);
  }
  return { box, fine, bar, pin, face, sheet, body, prism, track, SIDES };
}

// ---- earth and sandbags -----------------------------------------------------------------------------------------

/**
 * A bank of earth along a way [[x, z], ...]: wide at the foot, `top` wide on top, `high` high. Its ends slope down to the ground.
 * slope: how far the ends run out; closed where the last point is the first.
 */
export function bank(add, way, foot, top, high, side = EARTH.side, crown = EARTH.top, slope = 0.7) {
  const closed = way.length > 2 && Math.hypot(way[0][0] - way[way.length - 1][0], way[0][1] - way[way.length - 1][1]) < 1e-6, points = closed ? way.slice(0, -1) : way, n = points.length;
  const at = i => points[(i + n) % n], unit = (a, b) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
  const rings = points.map((p, i) => {
    const before = i || closed ? unit(at(i - 1), p) : unit(p, at(i + 1)), after = i < n - 1 || closed ? unit(p, at(i + 1)) : before, t = [before[0] + after[0], before[1] + after[1]], l = Math.hypot(...t) || 1;
    // (across the bend, and longer there, so that the bank stays as wide)
    const across = [-t[1] / l, t[0] / l], long = 1 / Math.max(0.5, (across[0] * -before[1] + across[1] * before[0]));
    return [-1, 1].map(s => [[p[0] + across[0] * s * foot / 2 * long, 0, p[1] + across[1] * s * foot / 2 * long], [p[0] + across[0] * s * top / 2 * long, high, p[1] + across[1] * s * top / 2 * long]]);
  });
  const quad = (colour, ...four) => add.face(colour, 'body', ...four);
  for (let i = 0; i + 1 < n + (closed ? 1 : 0); i++) {
    const [[a0, a1], [b0, b1]] = rings[i], [[c0, c1], [d0, d1]] = rings[(i + 1) % n];
    quad(side, a0, a1, c1, c0);
    quad(side, b1, b0, d0, d1);
    quad(crown, a1, b1, d1, c1);
  }
  if (closed) return;
  for (const [i, way1] of [[0, unit(at(1), at(0))], [n - 1, unit(at(n - 2), at(n - 1))]]) {
    const [[a0, a1], [b0, b1]] = rings[i], tip = [points[i][0] + way1[0] * slope, 0, points[i][1] + way1[1] * slope];
    if (i) { quad(side, a1, tip, a0); quad(side, a1, b1, tip); quad(side, b0, tip, b1); } else { quad(side, a0, tip, a1); quad(side, tip, b1, a1); quad(side, b1, tip, b0); }
  }
}
/** Rows of sandbags along an arc of a circle: from, to in radians (0 the front, +z, growing toward +x), laid like bricks. */
export function bagRing(t, radius, from, to, rows, bags, [w, h, l] = [0.62, 0.2, 0.36], x = 0, z = 0) {
  for (let row = 0; row < rows; row++) for (let i = 0; i < bags; i++) {
    const a = from + (to - from) * (i + 0.5 + (row % 2 ? 0.5 : 0)) / bags;
    if (row % 2 && i === bags - 1 && to - from < 6.2) continue;
    t.box(x + Math.sin(a) * radius, h * (row + 0.5), z + Math.cos(a) * radius, w, h, l, (row + i) % 3 ? EARTH.bag : EARTH.bagDark, a);
  }
}

// ---- soldiers ---------------------------------------------------------------------------------------------------

/** What a module builds, kept as faces of its joints instead of being drawn: the reader of engine/actor.js without three.js. */
function facesOf(module, options) {
  const faces = [];
  let joint = null;
  const face = (colour, tag, ...points) => { faces.push({ colour, tag, joint, points }); };
  const between = (colour, tag, a, b) => { face(colour, tag, ...a.slice().reverse()); face(colour, tag, ...b); a.forEach((p, i) => { const j = (i + 1) % a.length; face(colour, tag, p, a[j], b[j], b[i]); }); };
  module.build({
    joint(name) { joint = name; }, face,
    box(x, y, z, w, h, d, colour, tag = 'body') { const ring = end => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [x + u * w / 2, y + v * h / 2, z + end * d / 2]); between(colour, tag, ring(-1), ring(1)); },
    // (upright bars only, with six sides: a neck, a helmet)
    cyl(ax, ay, az, bx, by, bz, r, colour, tag = 'body') { const ring = y => Array.from({ length: 6 }, (unused, i) => [ax + r * Math.sin(i * Math.PI / 3), y, az + r * Math.cos(i * Math.PI / 3)]); between(colour, tag, ring(Math.min(ay, by)), ring(Math.max(ay, by))); },
  }, options);
  return faces;
}
const whole = facesOf(PERSON, { variant: 2, detail: false });
/** x, y, z turned by a joint's angles (z over y over x, as engine/actor.js has its joints). */
function turned([x, y, z], [a, b, c]) {
  let s = Math.sin(a), k = Math.cos(a);
  [y, z] = [y * k - z * s, y * s + z * k];
  s = Math.sin(b); k = Math.cos(b);
  [x, z] = [x * k + z * s, z * k - x * s];
  s = Math.sin(c); k = Math.cos(c);
  return [x * k - y * s, x * s + y * k, z];
}
/**
 * One soldier in a pose that never changes: every face of the person moved to where its joint has it. pose: { root, joints } as
 * person-moves.js gives them; at: { x, z, yaw }; gear(put): adds what he carries, put(joint, faces...) with places as on the standing person.
 */
export function soldier(add, pose, { x = 0, z = 0, yaw = 0 }, repaint, gear = null) {
  const { JOINTS } = PERSON, c = Math.cos(yaw), s = Math.sin(yaw);
  const place = (joint, point) => {
    let p = point;
    for (let name = joint; name; name = JOINTS[name].parent) { const { at } = JOINTS[name]; p = turned(p.map((v, k) => v - at[k]), pose.joints[name] || [0, 0, 0]).map((v, k) => v + at[k]); }
    p = p.map((v, k) => v + pose.root[k]);
    return [x + p[0] * c + p[2] * s, p[1], z + p[2] * c - p[0] * s];
  };
  const out = whole.map(face => [repaint[face.colour] ?? face.colour, 'body', face.points.map(p => place(face.joint, p))]);
  gear?.((joint, bx, by, bz, w, h, d, colour) => {
    const ring = end => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => place(joint, [bx + u * w / 2, by + v * h / 2, bz + end * d / 2])), a = ring(-1), b = ring(1);
    out.push([colour, 'fine', a.slice().reverse()], [colour, 'fine', b], ...a.map((p, i) => { const j = (i + 1) % 4; return [colour, 'fine', [p, a[j], b[j], b[i]]]; }));
  });
  // whatever the pose, he touches the ground
  const low = Math.min(...out.flatMap(([, , points]) => points.map(p => p[1])));
  for (const [colour, tag, points] of out) add.face(colour, tag, ...points.map(([px, py, pz]) => [px, py - low, pz]));
}
