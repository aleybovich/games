// Solid things as plain shapes, and the three questions asked of them: does a ball touch it, does the rotor's disc
// touch it, where does a straight line enter it. A solid is an upright box (turned about the vertical) or an
// upright cylinder, from y0 up to y1 in world metres; anything that leans or tapers is a stack of these. A solid
// marked `open` is the outline of open framework (a crane's jib and stays, a pylon, a lattice mast): solid all the
// same, since nothing flies through one. Pure.

export const HARD = 0, CROWN = 1, TRUNK = 2;     // what a solid is made of: a wall, leaves, a tree's stem

/**
 * An upright box. (x, z): its middle; yaw: the turn of its own x axis as the scenery turns an instance (a local
 * point (lx, lz) stands at x + lx cos + lz sin, z - lx sin + lz cos); hx, hz: half its size along its own axes.
 */
export function boxSolid(x, z, yaw, hx, hz, y0, y1, what, soft = HARD) {
  return { round: false, x, z, cos: Math.cos(yaw), sin: Math.sin(yaw), hx, hz, r: Math.hypot(hx, hz), y0, y1, what, soft, open: false, when: 0, own: null };
}
/** An upright cylinder of radius r about (x, z). */
export function roundSolid(x, z, r, y0, y1, what, soft = HARD) {
  return { round: true, x, z, cos: 1, sin: 0, hx: r, hz: r, r, y0, y1, what, soft, open: false, when: 0, own: null };
}

const near = { x: 0, z: 0, d: 0 };
/** The point of a solid's plan nearest to (px, pz), into `near` with its distance d (0 when the point is over it). */
function nearestInPlan(s, px, pz) {
  const dx = px - s.x, dz = pz - s.z;
  if (s.round) {
    const d = Math.hypot(dx, dz);
    if (d <= s.r) { near.x = px; near.z = pz; near.d = 0; return near; }
    near.x = s.x + dx / d * s.r; near.z = s.z + dz / d * s.r; near.d = d - s.r;
    return near;
  }
  const lx = dx * s.cos - dz * s.sin, lz = dx * s.sin + dz * s.cos;
  const cx = lx < -s.hx ? -s.hx : lx > s.hx ? s.hx : lx, cz = lz < -s.hz ? -s.hz : lz > s.hz ? s.hz : lz;
  near.x = s.x + cx * s.cos + cz * s.sin; near.z = s.z - cx * s.sin + cz * s.cos;
  near.d = Math.hypot(lx - cx, lz - cz);
  return near;
}
/** How far a point is from a solid in plan, metres (0 over it). */
/**
 * True when solid a comes before solid b in the one order that does not depend on how either was found: by where
 * it stands (x, then z), then by its foot and its top. The world hands solids over in the order its caches
 * happened to be filled; wherever one of several has to be picked, or their order is kept, this decides.
 */
export function before(a, b) {
  if (a.x !== b.x) return a.x < b.x;
  if (a.z !== b.z) return a.z < b.z;
  if (a.y0 !== b.y0) return a.y0 < b.y0;
  return a.y1 < b.y1;
}
export function planDistance(s, px, pz) {
  return nearestInPlan(s, px, pz).d;
}

/** True when a ball of radius r about (x, y, z) reaches into the solid. */
export function ballTouches(s, x, y, z, r) {
  if (y - r > s.y1 || y + r < s.y0) return false;
  const dx = x - s.x, dz = z - s.z, reach = s.r + r;
  if (dx * dx + dz * dz > reach * reach) return false;
  const flat = nearestInPlan(s, x, z).d;
  const up = y > s.y1 ? y - s.y1 : y < s.y0 ? s.y0 - y : 0;
  return flat * flat + up * up <= r * r;
}

/**
 * True when a thin disc touches the solid: its middle (cx, cy, cz), radius R, half its thickness halfT, and its
 * tilt as the rise per metre toward +x and toward +z. Looked at where the solid's plan is nearest the middle and
 * nearest the disc's highest and lowest edge, which is where a tilted disc meets a span overhead or a roof.
 */
export function discTouches(s, cx, cy, cz, R, halfT, slopeX, slopeZ) {
  const dx = cx - s.x, dz = cz - s.z, reach = s.r + R;
  if (dx * dx + dz * dz > reach * reach) return false;
  const tilt = Math.hypot(slopeX, slopeZ);
  if (cy - halfT - tilt * R > s.y1 || cy + halfT + tilt * R < s.y0) return false;
  for (let k = 0; k < 3; k++) {
    const side = k === 0 || tilt < 1e-4 ? 0 : (k === 1 ? R : -R) / tilt;
    const p = nearestInPlan(s, cx + slopeX * side, cz + slopeZ * side);
    const px = p.x - cx, pz = p.z - cz;
    if (px * px + pz * pz > R * R) continue;
    const y = cy + slopeX * px + slopeZ * pz;
    if (y + halfT >= s.y0 && y - halfT <= s.y1) return true;
    if (tilt < 1e-4) break;
  }
  return false;
}

/**
 * Where the straight line from a to b first enters the solid: the share of the way (0 at a, 1 at b), or -1 when
 * it does not. A line that starts inside enters at 0.
 */
export function lineEnters(s, ax, ay, az, bx, by, bz) {
  let from = 0, to = 1;
  const dy = by - ay;
  if (Math.abs(dy) < 1e-9) { if (ay < s.y0 || ay > s.y1) return -1; } else {
    const a = (s.y0 - ay) / dy, b = (s.y1 - ay) / dy;
    from = Math.max(from, Math.min(a, b)); to = Math.min(to, Math.max(a, b));
    if (from > to) return -1;
  }
  const px = ax - s.x, pz = az - s.z, dx = bx - ax, dz = bz - az;
  if (s.round) {
    const A = dx * dx + dz * dz, B = 2 * (px * dx + pz * dz), C = px * px + pz * pz - s.r * s.r;
    if (A < 1e-12) return C <= 0 ? from : -1;
    const root = B * B - 4 * A * C;
    if (root < 0) return -1;
    const q = Math.sqrt(root);
    from = Math.max(from, (-B - q) / (2 * A)); to = Math.min(to, (-B + q) / (2 * A));
    return from <= to ? from : -1;
  }
  const lx = px * s.cos - pz * s.sin, lz = px * s.sin + pz * s.cos;
  const ux = dx * s.cos - dz * s.sin, uz = dx * s.sin + dz * s.cos;
  if (Math.abs(ux) < 1e-9) { if (lx < -s.hx || lx > s.hx) return -1; } else {
    const a = (-s.hx - lx) / ux, b = (s.hx - lx) / ux;
    from = Math.max(from, Math.min(a, b)); to = Math.min(to, Math.max(a, b));
  }
  if (Math.abs(uz) < 1e-9) { if (lz < -s.hz || lz > s.hz) return -1; } else {
    const a = (-s.hz - lz) / uz, b = (s.hz - lz) / uz;
    from = Math.max(from, Math.min(a, b)); to = Math.min(to, Math.max(a, b));
  }
  return from <= to ? from : -1;
}

/** True when the point lies inside the solid (grown by `pad` all round). */
export function holds(s, x, y, z, pad = 0) {
  if (y > s.y1 + pad || y < s.y0 - pad) return false;
  return nearestInPlan(s, x, z).d <= pad;
}
