// Ways on foot over a forward base: a line with rounded corners past the helicopter and never through it, how far along
// it somebody is after so many seconds, and the bend by which the trolley comes to a stub wing. Pure.
//
// `turn` is the actors' own angle (tanker-way.js): they look along (sin turn, cos turn). `pose` is a standing helicopter,
// { x, z, yaw }; its own frame is [right, ahead] of its mast.

/** What stands in the way of a person: the hull with the tail, and the stub wings with what hangs under them; [right from, to, ahead from, to]. */
const HULL = [[-0.95, 0.95, -11.4, 6.6], [-3.55, 3.55, -1.7, 1.45]];
const PAD_M = 0.45;                   // half a person, and a little
const ROUND = [[0, 9], [5.5, 5], [6, -0.5], [4, -8], [0, -14], [-4, -8], [-6, -0.5], [-5.5, 5]];     // the ways round it go by these
const CUTS = 3, LEAST_STEP_M = 0.01;

export const worldOfPose = (pose, right, ahead) => ({ x: pose.x + Math.cos(pose.yaw) * right + Math.sin(pose.yaw) * ahead, z: pose.z + Math.sin(pose.yaw) * right - Math.cos(pose.yaw) * ahead });
/** The place (x, z) in the helicopter's frame: { right, ahead }. */
export function inPose(pose, x, z) {
  const dx = x - pose.x, dz = z - pose.z, sin = Math.sin(pose.yaw), cos = Math.cos(pose.yaw);
  return { right: dx * cos + dz * sin, ahead: dx * sin - dz * cos };
}
/** True when (x, z) is within `pad` of the helicopter's hull, tail or wings. */
export function inHull(pose, x, z, pad = PAD_M) {
  const { right, ahead } = inPose(pose, x, z);
  return HULL.some(([r0, r1, a0, a1]) => right > r0 - pad && right < r1 + pad && ahead > a0 - pad && ahead < a1 + pad);
}
/** True when a place is within `pad` of the trolley standing at { x, z, turn }. */
export function inCart(cart, x, z, pad = 0.35) {
  const dx = x - cart.x, dz = z - cart.z, sin = Math.sin(cart.turn), cos = Math.cos(cart.turn);
  const along = dx * sin + dz * cos;
  return Math.abs(dx * cos - dz * sin) < 0.62 + pad && along < 1.06 + pad && along > -1.28 - pad;
}
function clear(a, b, blocked) {
  const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.25);
  for (let i = 1; i < n; i++) if (blocked(a.x + (b.x - a.x) * i / n, a.z + (b.z - a.z) * i / n)) return false;
  return true;
}
/** The shortest way from a to b round a standing helicopter (pose, or null) and the trolley beside it (or null): [a, ..., b]. */
export function wayRound(a, b, pose, cart = null) {
  if (!pose) return [a, b];
  const blocked = (x, z) => inHull(pose, x, z) || (cart !== null && inCart(cart, x, z));
  if (clear(a, b, blocked)) return [a, b];
  const nodes = [a, b, ...ROUND.map(([right, ahead]) => worldOfPose(pose, right, ahead))];
  const cost = nodes.map((_, i) => (i ? Infinity : 0)), from = nodes.map(() => -1), done = nodes.map(() => false);
  for (;;) {
    let at = -1;
    for (let i = 0; i < nodes.length; i++) if (!done[i] && cost[i] < Infinity && (at < 0 || cost[i] < cost[at])) at = i;
    if (at < 0) return [a, b];                                  // (shut in: straight is as good as any)
    if (at === 1) break;
    done[at] = true;
    for (let i = 1; i < nodes.length; i++) {
      if (done[i] || !clear(nodes[at], nodes[i], blocked)) continue;
      const to = cost[at] + Math.hypot(nodes[i].x - nodes[at].x, nodes[i].z - nodes[at].z) + 0.01;
      if (to < cost[i]) { cost[i] = to; from[i] = at; }
    }
  }
  const way = [];
  for (let i = 1; i >= 0; i = from[i]) way.unshift(nodes[i]);
  return way;
}

/** A line through places, its corners cut round: { x, z, s (metres from its start), length }. */
export function lineOf(places, cuts = CUTS) {
  let line = places.filter((p, i) => i === 0 || Math.hypot(p.x - places[i - 1].x, p.z - places[i - 1].z) > LEAST_STEP_M).map(p => [p.x, p.z]);
  for (let k = 0; k < cuts && line.length > 2; k++) {
    const next = [line[0]];
    for (let i = 0; i + 1 < line.length; i++) {
      const [ax, az] = line[i], [bx, bz] = line[i + 1], first = i === 0, last = i + 2 === line.length;
      // (a corner is rounded over two metres at most: the straights stay where they were)
      const cut = Math.min(0.25, 2 / (k + 1) / Math.max(0.01, Math.hypot(bx - ax, bz - az)));
      if (!first) next.push([ax + (bx - ax) * cut, az + (bz - az) * cut]);
      if (!last) next.push([bx - (bx - ax) * cut, bz - (bz - az) * cut]);
    }
    next.push(line[line.length - 1]);
    line = next;
  }
  const s = [0];
  for (let i = 1; i < line.length; i++) s.push(s[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  return { x: line.map(p => p[0]), z: line.map(p => p[1]), s, length: s[s.length - 1] };
}
const LOOK_M = 0.42, back = [0, 0], on = [0, 0];
function along({ x, z, s }, m, out) {
  const last = s.length - 1;
  let i = 1;
  while (i < last && s[i] < m) i++;
  const u = (m - s[i - 1]) / (s[i] - s[i - 1]);
  out[0] = x[i - 1] + (x[i] - x[i - 1]) * u;
  out[1] = z[i - 1] + (z[i] - z[i - 1]) * u;
}
/** The place `m` metres along a line, into out: { x, z, turn }; beyond its ends straight on. The turn is that of the step across it: nobody turns a corner on a point. */
export function lineAt(line, m, out) {
  if (line.s.length < 2) { out.x = line.x[0]; out.z = line.z[0]; out.turn = 0; return out; }
  along(line, m - LOOK_M, back);
  along(line, m + LOOK_M, on);
  out.turn = Math.atan2(on[0] - back[0], on[1] - back[1]);
  along(line, m, on);
  out.x = on[0];
  out.z = on[1];
  return out;
}
/** Seconds for `metres` at `speed`, starting and stopping within ramp seconds each. */
export function paceSeconds(metres, speed, ramp) {
  const r = Math.min(ramp, metres / speed);
  return metres > 0 ? metres / speed + r : 0;
}
/** Metres gone after t of them. */
export function paceAt(metres, speed, ramp, t) {
  const r = Math.min(ramp, metres / speed), all = metres / speed + r;
  if (t <= 0 || metres <= 0) return 0;
  if (t >= all) return metres;
  if (t < r) return speed * t * t / (2 * r);
  if (t > all - r) return metres - speed * (all - t) ** 2 / (2 * r);
  return speed * (t - r / 2);
}

// ---- the trolley ------------------------------------------------------------------------------------------------

/** Whoever loads a pod stands before it, looking back; the trolley lies across between the two, its front toward the hull. In the helicopter's frame, for the right wing. */
export const LOADER = { right: 1.72, ahead: 1.7 };
const CART_END = { right: 2.45, ahead: 0.82 };
const STRAIGHT_M = 1.9, BENDS = [0.4, 0.25, 0.6, 0.8], CART_PAD_M = 0.25;
/** The trolley's place when its pusher is `m` metres along the way: a stiff pair, the wheels ahead on the same line. */
export function cartAt(way, m, pusherM, out) {
  lineAt(way, m, out);
  const { x, z } = out;
  lineAt(way, m + pusherM, out);
  const turn = Math.atan2(out.x - x, out.z - z);
  out.x = x + Math.sin(turn) * pusherM;
  out.z = z + Math.cos(turn) * pusherM;
  out.turn = turn;
  return out;
}
/**
 * The pusher's way from the trolley's home { x, z, turn } to the wing it is nearer to: a line with `side` (1 the right wing, -1 the left), or
 * null when the helicopter stands so that no clean way leads there.
 */
export function cartWay(home, pose, pusherM) {
  const near = inPose(pose, home.x, home.z).right >= 0 ? 1 : -1, spot = { x: 0, z: 0, turn: 0 };
  const from = { x: home.x - Math.sin(home.turn) * pusherM, z: home.z - Math.cos(home.turn) * pusherM };
  const sx = Math.sin(home.turn), sz = Math.cos(home.turn), a = { x: from.x + sx * STRAIGHT_M, z: from.z + sz * STRAIGHT_M };
  for (const side of [near, -near]) {
    const end = worldOfPose(pose, (CART_END.right + pusherM) * side, CART_END.ahead), into = worldOfPose(pose, CART_END.right * side, CART_END.ahead);
    const ex = (into.x - end.x) / pusherM, ez = (into.z - end.z) / pusherM, b = { x: end.x - ex * 0.6, z: end.z - ez * 0.6 }, far = Math.hypot(b.x - a.x, b.z - a.z);
    for (const bend of BENDS) {
      const k = far * bend, places = [from];
      for (let i = 0; i <= 24; i++) {
        const u = i / 24, v = 1 - u, c0 = v * v * v, c1 = 3 * v * v * u, c2 = 3 * v * u * u, c3 = u * u * u;
        places.push({ x: c0 * a.x + c1 * (a.x + sx * k) + c2 * (b.x - ex * k) + c3 * b.x, z: c0 * a.z + c1 * (a.z + sz * k) + c2 * (b.z - ez * k) + c3 * b.z });
      }
      places.push(end);
      const way = lineOf(places, 0);
      let clean = way.length < far * 1.5 + 4;
      for (let m = 0; clean && m <= way.length; m += 0.25) {
        lineAt(way, m, spot);
        if (inHull(pose, spot.x, spot.z)) clean = false;
        // (under the wing at the very end is where it belongs)
        cartAt(way, m, pusherM, spot);
        if (m < way.length - 2.6 && inHull(pose, spot.x, spot.z, CART_PAD_M + 1)) clean = false;
      }
      if (clean) return Object.assign(way, { side });
    }
  }
  return null;
}
