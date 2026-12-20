// Two aircraft touching in the air (docs/ARCHITECTURE.md 4.26). Pure. Each aircraft is a few round-ended segments in
// its body axes (SHAPE.SEGMENTS: the wing, the fuselage, the floats, the tail); two touch when any two segments come
// closer than their radii together. A frame's motion is swept in steps of SHAPE.SWEEP_STEP_M of relative motion,
// so a fast head-on pass cannot jump through. On the water the traffic aircraft is solid the docks' way instead
// (sim.world.addSolid: a soft push at taxi speed, a crash when they close fast).

/** Rotates body vector (x, y, z) by the unit quaternion q ({ x, y, z, w }) into out [x, y, z]. */
export function rotate(q, x, y, z, out) {
  const ix = q.w * x + q.y * z - q.z * y;
  const iy = q.w * y + q.z * x - q.x * z;
  const iz = q.w * z + q.x * y - q.y * x;
  const iw = -q.x * x - q.y * y - q.z * z;
  out[0] = ix * q.w + iw * -q.x + iy * -q.z - iz * -q.y;
  out[1] = iy * q.w + iw * -q.y + iz * -q.x - ix * -q.z;
  out[2] = iz * q.w + iw * -q.z + ix * -q.y - iy * -q.x;
  return out;
}

const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);

/** The shortest distance between segments p1-q1 and p2-q2 (arrays [x, y, z]). */
export function segmentDistance(p1, q1, p2, q2) {
  const d1x = q1[0] - p1[0], d1y = q1[1] - p1[1], d1z = q1[2] - p1[2];
  const d2x = q2[0] - p2[0], d2y = q2[1] - p2[1], d2z = q2[2] - p2[2];
  const rx = p1[0] - p2[0], ry = p1[1] - p2[1], rz = p1[2] - p2[2];
  const a = d1x * d1x + d1y * d1y + d1z * d1z;
  const e = d2x * d2x + d2y * d2y + d2z * d2z;
  const f = d2x * rx + d2y * ry + d2z * rz;
  let s = 0;
  let t = 0;
  if (a <= 1e-12 && e <= 1e-12) return Math.hypot(rx, ry, rz);
  if (a <= 1e-12) {
    t = clamp01(f / e);
  } else {
    const c = d1x * rx + d1y * ry + d1z * rz;
    if (e <= 1e-12) {
      s = clamp01(-c / a);
    } else {
      const b = d1x * d2x + d1y * d2y + d1z * d2z;
      const denom = a * e - b * b;
      s = denom > 1e-12 ? clamp01((b * f - c * e) / denom) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = clamp01(-c / a);
      } else if (t > 1) {
        t = 1;
        s = clamp01((b - c) / a);
      }
    }
  }
  const dx = rx + d1x * s - d2x * t;
  const dy = ry + d1y * s - d2y * t;
  const dz = rz + d1z * s - d2z * t;
  return Math.hypot(dx, dy, dz);
}

/** World segments of an aircraft at position p ({ x, y, z }) turned by q: [{ a, b, r }] written into out (reused). */
export function placeShape(segments, p, q, out) {
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    if (!out[i]) out[i] = { a: [0, 0, 0], b: [0, 0, 0], r: 0 };
    const o = out[i];
    rotate(q, s.a[0], s.a[1], s.a[2], o.a);
    rotate(q, s.b[0], s.b[1], s.b[2], o.b);
    o.a[0] += p.x; o.a[1] += p.y; o.a[2] += p.z;
    o.b[0] += p.x; o.b[1] += p.y; o.b[2] += p.z;
    o.r = s.r;
  }
  out.length = segments.length;
  return out;
}

/** Do two placed shapes touch? */
export function shapesTouch(shapeA, shapeB) {
  for (let i = 0; i < shapeA.length; i++) {
    for (let j = 0; j < shapeB.length; j++) {
      const a = shapeA[i];
      const b = shapeB[j];
      if (segmentDistance(a.a, a.b, b.a, b.b) < a.r + b.r) return true;
    }
  }
  return false;
}

const _shapeA = [];
const _shapeB = [];
const _pa = { x: 0, y: 0, z: 0 };
const _pb = { x: 0, y: 0, z: 0 };

/**
 * Did aircraft A and B touch while moving from (a0, b0) to (a1, b1) this frame? a0, a1, b0, b1: positions { x, y, z };
 * qa, qb: their turns now (used through the frame). shape: SHAPE (config.js); shapeA, shapeB: each one's own
 * { SEGMENTS, REACH_M } when it is not the standard one (modelShape, config.js).
 */
export function sweptContact(a0, a1, qa, b0, b1, qb, shape, shapeA, shapeB) {
  const segmentsA = shapeA ? shapeA.SEGMENTS : shape.SEGMENTS;
  const segmentsB = shapeB ? shapeB.SEGMENTS : shape.SEGMENTS;
  const reachM = shapeA && shapeB ? shapeA.REACH_M + shapeB.REACH_M : shape.REACH_M;
  const rx0 = b0.x - a0.x, ry0 = b0.y - a0.y, rz0 = b0.z - a0.z;
  const rx1 = b1.x - a1.x, ry1 = b1.y - a1.y, rz1 = b1.z - a1.z;
  // the closest the centres come in the frame, on the straight relative path
  const dx = rx1 - rx0, dy = ry1 - ry0, dz = rz1 - rz0;
  const moved = Math.hypot(dx, dy, dz);
  const k = moved > 1e-9 ? clamp01(-(rx0 * dx + ry0 * dy + rz0 * dz) / (moved * moved)) : 1;
  if (Math.hypot(rx0 + dx * k, ry0 + dy * k, rz0 + dz * k) > reachM) return false;
  const steps = Math.min(64, Math.max(1, Math.ceil(moved / shape.SWEEP_STEP_M)));
  for (let i = 1; i <= steps; i++) {
    const u = i / steps;
    _pa.x = a0.x + (a1.x - a0.x) * u; _pa.y = a0.y + (a1.y - a0.y) * u; _pa.z = a0.z + (a1.z - a0.z) * u;
    _pb.x = b0.x + (b1.x - b0.x) * u; _pb.y = b0.y + (b1.y - b0.y) * u; _pb.z = b0.z + (b1.z - b0.z) * u;
    if (shapesTouch(placeShape(segmentsA, _pa, qa, _shapeA), placeShape(segmentsB, _pb, qb, _shapeB))) return true;
  }
  return false;
}
