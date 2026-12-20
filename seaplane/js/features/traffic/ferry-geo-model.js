// A ferry's way built from geometry (docs/ARCHITECTURE.md 4.26), as an aircraft's flight management system builds
// one: straight legs and arcs of the turn radius (Dubins paths: the shortest from a position and heading to another),
// whole turns over open water to climb or to come down where it must, and the height along it worked out from the
// aircraft's limits (its climb, its descent, the pilot's terrain floor), then checked against the ground under it.
// Pure: the ground comes in as a ground grid (ferry-path-model.js createGroundGrid), the rest as numbers; the same
// inputs always give the same way.
//
// A pose is { x, z, headingDeg } (heading 0 toward -z, 90 toward +x, as geo-model.js). A path is a pose and a list of
// segments { t: 'L' | 'R' | 'S', m } (a left or right turn of m metres along the arc at the turn radius, or m metres
// straight on).


const D2R = Math.PI / 180;
const KT_MS = 0.514444;
const TAU = 2 * Math.PI;
/** a word's end must be within this of the pose it was built for (m, degrees): a guard against a bad word */
const END_M = 0.5;
const END_DEG = 0.5;

function mod2pi(a) {
  const m = a % TAU;
  return m < 0 ? m + TAU : m;
}

function mod360(a) {
  const m = a % 360;
  return m < 0 ? m + 360 : m;
}

/** The radius (m) of a turn at speedMs and bankDeg. */
export function turnRadiusM(speedMs, bankDeg, gravityMs2) {
  return speedMs * speedMs / (gravityMs2 * Math.tan(bankDeg * D2R));
}

/** The pose `m` metres along one segment from `pose` (radius r). */
export function advance(pose, seg, m, r) {
  const h = pose.headingDeg * D2R;
  if (seg.t === 'S') return { x: pose.x + Math.sin(h) * m, z: pose.z - Math.cos(h) * m, headingDeg: pose.headingDeg };
  const side = seg.t === 'R' ? 1 : -1;
  // the centre is r to that side; along the circle the position is centre -/+ r (cos h, sin h)
  const cx = pose.x + side * r * Math.cos(h);
  const cz = pose.z + side * r * Math.sin(h);
  const h2 = h + side * m / r;
  return { x: cx - side * r * Math.cos(h2), z: cz - side * r * Math.sin(h2), headingDeg: mod360(h2 / D2R) };
}

/** The pose at the end of a path. */
export function endOf(pose, segs, r) {
  let p = pose;
  for (const seg of segs) p = advance(p, seg, seg.m, r);
  return p;
}

export function pathLengthM(segs) {
  let m = 0;
  for (const seg of segs) m += seg.m;
  return m;
}

function reaches(start, segs, end, r) {
  const p = endOf(start, segs, r);
  return Math.hypot(p.x - end.x, p.z - end.z) <= END_M && Math.abs(((p.headingDeg - end.headingDeg + 540) % 360) - 180) <= END_DEG;
}

/**
 * The Dubins paths from pose a to pose b at turn radius r: each of the six words (LSL, RSR, LSR, RSL, RLR, LRL) that
 * exists and gets there, shortest first. -> [{ word, segs, m }].
 */
export function dubinsPaths(a, b, r) {
  // in a plane where angles turn left: X = x, Y = -z, the heading's angle phi = 90 deg - heading
  const dx = b.x - a.x;
  const dy = -(b.z - a.z);
  const d = Math.hypot(dx, dy) / r;
  const theta = Math.atan2(dy, dx);
  const al = mod2pi((90 - a.headingDeg) * D2R - theta);
  const be = mod2pi((90 - b.headingDeg) * D2R - theta);
  const sa = Math.sin(al);
  const sb = Math.sin(be);
  const ca = Math.cos(al);
  const cb = Math.cos(be);
  const cab = Math.cos(al - be);
  const words = [];
  const add = (word, t, p, q) => {
    if (!(t >= 0) || !(p >= 0) || !(q >= 0)) return;
    const segs = [{ t: word[0], m: t * r }, { t: word[1], m: p * r }, { t: word[2], m: q * r }].filter(s => s.m > 1e-9);
    words.push({ word, segs, m: (t + p + q) * r });
  };
  let tmp = 2 + d * d - 2 * cab + 2 * d * (sa - sb);
  if (tmp >= 0) {
    const g = Math.atan2(cb - ca, d + sa - sb);
    add('LSL', mod2pi(-al + g), Math.sqrt(tmp), mod2pi(be - g));
  }
  tmp = 2 + d * d - 2 * cab + 2 * d * (sb - sa);
  if (tmp >= 0) {
    const g = Math.atan2(ca - cb, d - sa + sb);
    add('RSR', mod2pi(al - g), Math.sqrt(tmp), mod2pi(-be + g));
  }
  tmp = -2 + d * d + 2 * cab + 2 * d * (sa + sb);
  if (tmp >= 0) {
    const p = Math.sqrt(tmp);
    const g = Math.atan2(-ca - cb, d + sa + sb) - Math.atan2(-2, p);
    add('LSR', mod2pi(-al + g), p, mod2pi(-be + g));
  }
  tmp = d * d - 2 + 2 * cab - 2 * d * (sa + sb);
  if (tmp >= 0) {
    const p = Math.sqrt(tmp);
    const g = Math.atan2(ca + cb, d - sa - sb) - Math.atan2(2, p);
    add('RSL', mod2pi(al - g), p, mod2pi(be - g));
  }
  tmp = (6 - d * d + 2 * cab + 2 * d * (sa - sb)) / 8;
  if (Math.abs(tmp) <= 1) {
    const p = mod2pi(TAU - Math.acos(tmp));
    const t = mod2pi(al - Math.atan2(ca - cb, d - sa + sb) + p / 2);
    add('RLR', t, p, mod2pi(al - be - t + p));
  }
  tmp = (6 - d * d + 2 * cab + 2 * d * (sb - sa)) / 8;
  if (Math.abs(tmp) <= 1) {
    const p = mod2pi(TAU - Math.acos(tmp));
    const t = mod2pi(-al - Math.atan2(ca - cb, d + sa - sb) + p / 2);
    add('LRL', t, p, mod2pi(be - al - t + p));
  }
  return words.filter(w => reaches(a, w.segs, b, r)).sort((p, q) => p.m - q.m);
}

/**
 * Turn, then straight to point q from pose (radius r): the shorter of the two turns that can get there (none when q
 * is inside both circles). -> segs, or null.
 */
export function turnToward(pose, q, r) {
  let best = null;
  const h = pose.headingDeg * D2R;
  for (const side of [1, -1]) {
    const cx = pose.x + side * r * Math.cos(h);
    const cz = pose.z + side * r * Math.sin(h);
    const vx = q.x - cx;
    const vz = q.z - cz;
    const dc = Math.hypot(vx, vz);
    if (dc < r) continue;
    const psi = Math.atan2(vz, vx);
    // on the circle at heading h2 the way straight on passes q when cos(h2 - psi) = -side r / dc
    const spread = Math.acos(-side * r / dc);
    for (const h2 of [psi + spread, psi - spread]) {
      const straightM = vx * Math.sin(h2) - vz * Math.cos(h2);
      if (!(straightM >= 0)) continue;
      const turn = side === 1 ? mod2pi(h2 - h) : mod2pi(h - h2);
      const segs = [{ t: side === 1 ? 'R' : 'L', m: turn * r }, { t: 'S', m: straightM }].filter(s => s.m > 1e-9);
      const end = endOf(pose, segs, r);
      if (Math.hypot(end.x - q.x, end.z - q.z) > END_M) continue;
      const m = pathLengthM(segs);
      if (!best || m < best.m) best = { segs, m };
    }
  }
  return best ? best.segs : null;
}

/**
 * The path walked: a sample every stepM (and at its end) { x, z, headingDeg, s }, and its route points (each turn's
 * arc cut every arcStepDeg, each straight into legs of at most legM but one marked `whole`, and each segment's end)
 * { x, z, s }.
 */
export function walkPath(pose, segs, r, stepM, arcStepDeg, legM) {
  const points = [];
  const samples = [];
  let p = pose;
  let s0 = 0;
  for (const seg of segs) {
    const pieceM = seg.whole ? seg.m : seg.t === 'S' ? legM : r * arcStepDeg * D2R;
    const pieces = Math.max(1, Math.ceil(seg.m / pieceM - 1e-9));
    for (let k = 1; k <= pieces; k++) {
      const q = advance(p, seg, seg.m * k / pieces, r);
      points.push({ x: q.x, z: q.z, s: s0 + seg.m * k / pieces });
    }
    const n = Math.max(1, Math.ceil(seg.m / stepM));
    for (let k = samples.length && s0 > 0 ? 1 : 0; k <= n; k++) {
      const q = advance(p, seg, seg.m * k / n, r);
      samples.push({ x: q.x, z: q.z, headingDeg: q.headingDeg, s: s0 + seg.m * k / n });
    }
    p = advance(p, seg, seg.m, r);
    s0 += seg.m;
  }
  if (!samples.length) samples.push({ x: pose.x, z: pose.z, headingDeg: pose.headingDeg, s: 0 });
  return { points, samples };
}

/** The highest ground across the track at a point: under it and halfM to either side. */
function groundAcross(heightAt, x, z, headingDeg, halfM) {
  const h = headingDeg * D2R;
  const cx = Math.cos(h) * halfM;
  const cz = Math.sin(h) * halfM;
  return Math.max(0, heightAt(x, z), heightAt(x + cx, z + cz), heightAt(x - cx, z - cz));
}

/** How high the pilot must be at (x, z) not to find the way to (tx, tz) too steep to climb over (terrain-model.js
 *  wayBlocked, within LEG_LOOK_M of the leg's end): the lowest height it would not turn away at. */
function steepNeedM(heightAt, x, z, tx, tz, T) {
  const lookM = Math.min(Math.hypot(tx - x, tz - z), T.LEG_LOOK_M);
  const toward = Math.atan2(tx - x, -(tz - z)) / D2R;
  let need = -Infinity;
  for (let side = -1; side <= 1; side++) {
    const a = (toward + side * T.SPREAD_DEG) * D2R;
    const sx = Math.sin(a);
    const sz = -Math.cos(a);
    for (let d = T.ESCAPE_STEP_M; d <= lookM; d += T.ESCAPE_STEP_M) {
      need = Math.max(need, heightAt(x + sx * d, z + sz * d) - d * T.CLIMB_GRADIENT + T.CLEARANCE_M * 0.5);
    }
  }
  return need;
}

/**
 * A piece of a way (a whole turn, the way between, the line-up) walked from `pose` (walkPath: FERRY.PATH_STEP_M,
 * ARC_STEP_DEG, LEG_SPLIT_M) at the turn radius radiusM (the cruise's, TURN_SPEED_MS at TURN_BANK_DEG, when not
 * given), with the grid's swath at each sample; the rest of the ground along it is looked up when it is needed and
 * kept, so the ways tried with more or fewer turns reuse it (groundOf). turn, when given: 'climb' (whole turns climbed
 * at FERRY.CLIMB_TURN_GRADIENT), 'down' (whole turns come down in, power back, as the pilot does in a planned
 * descending turn: PILOT.TURN_DOWN_MS at PILOT.TURN_DOWN_KT, its terrain floor floorM all along it) or 'lineUp' (the
 * last leg, along the centreline to the start of the final: the pilot looks for the ground no farther and holds
 * PILOT.LINE_UP_CLEARANCE_M over it). -> { samples,
 * points, legOf (the point each sample flies toward), lengthM, end (the pose it ends at), grid, cfg, turn, floorM, and
 * the ground kept: swath, across, floor, steep }.
 */
export function pathPart(grid, pose, segs, cfg, radiusM, turn, floorM) {
  const F = cfg.FERRY;
  const r = radiusM || turnRadiusM(F.TURN_SPEED_MS, F.TURN_BANK_DEG, cfg.UNITS.GRAVITY_MS2);
  const { points, samples } = walkPath(pose, segs, r, F.PATH_STEP_M, F.ARC_STEP_DEG, F.LEG_SPLIT_M);
  const n = samples.length;
  const part = {
    samples, points, legOf: new Int32Array(n), lengthM: pathLengthM(segs), end: endOf(pose, segs, r), grid, cfg,
    turn: turn || null, floorM: floorM == null ? null : floorM,
    swath: new Float64Array(n), across: new Float64Array(n), floor: new Float64Array(n).fill(NaN),
    steep: new Float64Array(n),
  };
  let leg = 0;
  for (let i = 0; i < n; i++) {
    while (leg < points.length - 1 && points[leg].s < samples[i].s - 1e-6) leg++;
    part.legOf[i] = leg;
    part.swath[i] = grid.swathAtPoint(samples[i].x, samples[i].z);
  }
  return part;
}

/**
 * The ground at sample i of a piece, looked up once: the ground across the track (PROFILE_SWATH_M either side), the
 * pilot's terrain floor (a descending turn's floorM, or the ground ahead along the path, TERRAIN.LOOK_S at FLOOR_SPEED_MS,
 * plus TERRAIN.CLEARANCE_M), and the height it must have not to find the way to its point too steep (steepNeedM).
 */
function groundOf(part, i) {
  if (part.floor[i] === part.floor[i]) return;
  const { grid, cfg } = part;
  const T = cfg.TERRAIN;
  const q = part.samples[i];
  const to = part.points[part.legOf[i]] || q;
  const heightAt = grid.heightAt;
  const under = Math.max(0, heightAt(q.x, q.z));
  part.across[i] = acrossFrom(heightAt, q.x, q.z, q.headingDeg, cfg.FERRY.PROFILE_SWATH_M, under);
  const lineUp = part.turn === 'lineUp';
  part.floor[i] = part.floorM != null ? part.floorM
    : aheadFrom(heightAt, q.x, q.z, q.headingDeg, cfg.FERRY.FLOOR_SPEED_MS, T, under, lineUp ? part.lengthM - q.s : Infinity)
      + (lineUp ? cfg.PILOT.LINE_UP_CLEARANCE_M : T.CLEARANCE_M);
  part.steep[i] = steepNeedM(heightAt, q.x, q.z, to.x, to.z, T);
}

/** groundAcross with the ground under the point already looked up. */
function acrossFrom(heightAt, x, z, headingDeg, halfM, under) {
  const h = headingDeg * D2R;
  const cx = Math.cos(h) * halfM;
  const cz = Math.sin(h) * halfM;
  return Math.max(under, heightAt(x + cx, z + cz), heightAt(x - cx, z - cz));
}

/** terrain-model.js groundAheadM (the pilot's look ahead: TERRAIN.LOOK_S at speedMs, SPREAD_DEG either side, no
 *  farther than aheadMaxM), the same points, with the ground under the point already looked up. */
function aheadFrom(heightAt, x, z, headingDeg, speedMs, T, under, aheadMaxM) {
  let highest = under;
  for (let side = -1; side <= 1; side++) {
    const a = (headingDeg + side * T.SPREAD_DEG) * D2R;
    const sx = Math.sin(a);
    const sz = -Math.cos(a);
    for (let k = 0; k < T.LOOK_S.length; k++) {
      const d = T.LOOK_S[k] * speedMs;
      if (d > aheadMaxM) break;
      if (d <= 0) continue;
      const g = heightAt(x + sx * d, z + sz * d);
      if (g > highest) highest = g;
    }
  }
  return highest;
}

/**
 * A whole way out of its pieces, one after the other (each starting where the last ends); `start` ({ x, z }, or
 * null) its first route point. -> a track: { n, samples (with s along the whole way, leg (the route point flown
 * toward), and part and j: the piece and its sample), points, lengthM, partS (where each piece begins) }; the ground
 * at a sample is trackGround's.
 */
export function joinParts(parts, start) {
  const points = start ? [{ x: start.x, z: start.z, s: 0 }] : [];
  let n = 0;
  parts.forEach((p, i) => { n += p.samples.length - (i ? 1 : 0); });
  const t = { n, samples: new Array(n), points, lengthM: 0, partS: [] };
  let k = 0;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const base = points.length;
    t.partS.push(t.lengthM);
    for (const q of p.points) points.push({ x: q.x, z: q.z, s: t.lengthM + q.s });
    for (let j = i ? 1 : 0; j < p.samples.length; j++) {
      const q = p.samples[j];
      t.samples[k] = {
        x: q.x, z: q.z, headingDeg: q.headingDeg, s: t.lengthM + q.s, leg: k === 0 && start ? 0 : base + p.legOf[j], part: p, j,
      };
      k++;
    }
    t.lengthM += p.lengthM;
  }
  return t;
}

/** The ground at a track's sample (groundOf): { across, floor, steep } read off its piece. */
function trackGround(q, out) {
  groundOf(q.part, q.j);
  out.across = q.part.across[q.j];
  out.floor = q.part.floor[q.j];
  out.steep = q.part.steep[q.j];
  return out;
}

const _g = { across: 0, floor: 0, steep: 0 };

/**
 * The height of each leg of a track. The height wanted at a sample: CLEARANCE_M over the ground round it (the swath),
 * at least CRUISE_MIN_M, raised ahead of higher ground so a climb at CLIMB_AHEAD_GRADIENT gets there. Each leg at the
 * highest wanted along it and along the last LEG_LEAD_M of the leg before (the pilot turns for the next point
 * early); the legs before climbEndS (the climb turns) at the height of the first leg after them (it climbs all the
 * way round); the last leg at joinHeightM. -> legHeightsM.
 */
export function legHeights(track, climbEndS, joinHeightM, cfg) {
  const F = cfg.FERRY;
  const { n, samples, points } = track;
  const legs = points.length;
  const want = new Float64Array(n);
  for (let i = 0; i < n; i++) want[i] = Math.max(samples[i].part.swath[samples[i].j] + F.CLEARANCE_M, F.CRUISE_MIN_M);
  for (let i = n - 2; i >= 0; i--) {
    want[i] = Math.max(want[i], want[i + 1] - F.CLIMB_AHEAD_GRADIENT * (samples[i + 1].s - samples[i].s));
  }
  const legHeightsM = new Array(legs).fill(0);
  for (let i = 0; i < n; i++) {
    const leg = samples[i].leg;
    legHeightsM[leg] = Math.max(legHeightsM[leg], want[i]);
    for (let j = i + 1; j < n && samples[j].s - samples[i].s <= F.LEG_LEAD_M; j++) {
      if (samples[j].leg !== leg) legHeightsM[samples[j].leg] = Math.max(legHeightsM[samples[j].leg], want[i]);
    }
  }
  for (let k = 0; k < legs - 1; k++) if (!(legHeightsM[k] > 0)) legHeightsM[k] = k > 0 ? legHeightsM[k - 1] : F.CRUISE_MIN_M;
  let firstAfter = 0;
  while (firstAfter < legs - 1 && points[firstAfter].s <= climbEndS + 1e-6) firstAfter++;
  for (let k = 0; k < firstAfter; k++) legHeightsM[k] = Math.max(legHeightsM[k], legHeightsM[firstAfter]);
  legHeightsM[legs - 1] = joinHeightM;
  return legHeightsM;
}

/**
 * Whether the aircraft flies a track clear of the ground and down to its final, as the pilot flies it (plan-model.js,
 * pilot-model.js), at the plan's cautious limits: climbing at FERRY.CLIMB_GRADIENT (CLIMB_TURN_GRADIENT in whole
 * climbing turns; after the take-off, to a leg PILOT.CLIMB_FOR_FLOOR_M higher, or to a terrain floor that much higher),
 * else toward the leg's height at the autopilot's PATH_VS_PER_M (up at most PATH_VS_MAX_MS, down at most DESCENT_MS at
 * DESCENT_SPEED_MS; in a descending turn TURN_DOWN_PLAN_MS at PILOT.TURN_DOWN_KT), never under the pilot's terrain
 * floor once over HEIGHTS.FLAPS_UP_M; the ground is cleared also coming down as fast as the autopilot may
 * (PATH_VS_MAX_MS; in a descending turn TURN_DOWN_FAST_MS). opts { startHeightM, climbing, joinHeightM, highM (how far over joinHeightM it may reach the
 * final), lineUpFromS }. It fails 'low' where it comes within PROFILE_CLEARANCE_M of the
 * ground across its track (low down 0.6 of its height; PROFILE_SWATH_LOW_M plus its height either side,
 * PROFILE_SWATH_M at most), or where the pilot would find the way to its next point too steep to climb over (it would
 * turn away); 'high' where it reaches the final more than highM over it; 'floor' where the pilot's floor alone keeps it
 * that high on the line-up. -> { ok, why, s (where), climbing (still climbing there, 'low'), needM (how much higher it
 * had to be there, 'low'), overM (how much too high, 'high') }.
 */
export function flyProfile(grid, track, legHeightsM, opts, cfg) {
  const F = cfg.FERRY;
  const T = cfg.TERRAIN;
  const { n, samples } = track;
  const downPerM = F.DESCENT_MS / F.DESCENT_SPEED_MS;
  const topM = opts.joinHeightM + opts.highM;
  const wideM = F.PROFILE_SWATH_M - F.PROFILE_SWATH_LOW_M;
  const endS = samples[n - 1].s;
  // as planned (coming down at DESCENT_MS), and as low as it may come (at the autopilot's PATH_VS_MAX_MS)
  const slow = { h: opts.startHeightM, climbing: !!opts.climbing };
  const fast = { h: opts.startHeightM, climbing: !!opts.climbing };
  let floorOverM = -Infinity;
  const turnDownSpeedMs = cfg.PILOT.TURN_DOWN_KT * KT_MS;
  for (let i = 0; i < n; i++) {
    const q = samples[i];
    const ds = i > 0 ? q.s - samples[i - 1].s : 0;
    const target = legHeightsM[q.leg];
    const g = trackGround(q, _g);
    const turn = q.part.turn;
    const climbG = turn === 'climb' ? F.CLIMB_TURN_GRADIENT : F.CLIMB_GRADIENT;
    if (turn === 'down') {
      stepHeight(slow, target, g.floor, ds, F.TURN_DOWN_PLAN_MS, turnDownSpeedMs, climbG, cfg);
      stepHeight(fast, target, g.floor, ds, F.TURN_DOWN_FAST_MS, turnDownSpeedMs, climbG, cfg);
    } else {
      stepHeight(slow, target, g.floor, ds, F.DESCENT_MS, F.DESCENT_SPEED_MS, climbG, cfg);
      stepHeight(fast, target, g.floor, ds, cfg.AUTOPILOT.PATH_VS_MAX_MS, F.DESCENT_SPEED_MS, climbG, cfg);
    }
    const h = Math.min(slow.h, fast.h);
    const ground = h >= wideM ? g.across
      : groundAcross(grid.heightAt, q.x, q.z, q.headingDeg, F.PROFILE_SWATH_LOW_M + Math.max(0, h));
    if (ground + Math.min(F.PROFILE_CLEARANCE_M, h * 0.6) > h) {
      return { ok: false, why: 'low', s: q.s, climbing: slow.climbing, needM: ground + F.CLEARANCE_M - h };
    }
    if (h > cfg.HEIGHTS.FLAPS_UP_M && g.steep > h) {
      return { ok: false, why: 'low', s: q.s, climbing: slow.climbing, needM: g.steep + T.CLEARANCE_M * 0.5 - h };
    }
    // on the line-up the floor alone may keep it up: how high that leaves it at the final at best
    if (q.s > opts.lineUpFromS + 1e-6) floorOverM = Math.max(floorOverM, g.floor - downPerM * (endS - q.s) - topM);
  }
  if (floorOverM > 0) return { ok: false, why: 'floor', s: endS };
  if (slow.h > topM) return { ok: false, why: 'high', s: endS, overM: slow.h - topM };
  return { ok: true, why: null, s: endS };
}

/** How far over the start of the final (topM) the pilot's terrain floor alone keeps the aircraft on a line-up piece
 *  at best, coming down at DESCENT_MS after it (m; over 0: no way to that final along that line-up flies). */
export function floorOverM(part, topM, cfg) {
  const downPerM = cfg.FERRY.DESCENT_MS / cfg.FERRY.DESCENT_SPEED_MS;
  let over = -Infinity;
  for (let j = 0; j < part.samples.length; j++) {
    groundOf(part, j);
    over = Math.max(over, part.floor[j] - downPerM * (part.lengthM - part.samples[j].s) - topM);
  }
  return over;
}

/** One step of ds metres of the height flown (st: { h, climbing }) toward a leg's height, as the pilot holds it: down
 *  at most downMs at speedMs, climbing at climbGradient. */
function stepHeight(st, target, floorM, ds, downMs, speedMs, climbGradient, cfg) {
  const F = cfg.FERRY;
  const A = cfg.AUTOPILOT;
  const floor = st.h > cfg.HEIGHTS.FLAPS_UP_M ? floorM : 0;
  const held = Math.max(target, floor);
  if (!st.climbing && held - st.h > cfg.PILOT.CLIMB_FOR_FLOOR_M) st.climbing = true;
  if (st.climbing) {
    st.h += climbGradient * ds;
    if (st.h >= target - 15 && floor - st.h <= cfg.PILOT.CLIMB_FOR_FLOOR_M) st.climbing = false;
    return;
  }
  const vs = Math.max(-downMs, Math.min(A.PATH_VS_MAX_MS, (held - st.h) * A.PATH_VS_PER_M));
  const next = st.h + vs * ds / (vs < 0 ? speedMs : F.DESCENT_SPEED_MS);
  st.h = vs > 0 ? Math.min(next, held) : Math.max(next, held);
}
