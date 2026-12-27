// Local root displacement. Travel is supplied by the caller for linear gaits.
export const MOVES = {};
for (const [name, seconds, travel = 0] of [
  ['stand', 3.8],
  ['walk', 1.04, 1.4],
  ['run', 0.74, 2.6],
  ['turn', 1.16],
  ['crouch', 2.7],
  ['runCrouched', 0.82, 2.25],
  ['sitDrive', 3.1],
  ['walkCarry', 1.23, 1.34],
  ['fuelHold', 2.9],
  ['wave', 1.8],
])
  MOVES[name] = { loop: true, seconds, travel };
for (const [name, seconds] of [
  ['climbOut', 3.2],
  ['climbIn', 3.2],
  ['takeNozzle', 1.72],
  ['hangNozzle', 1.72],
  ['plugIn', 1.48],
  ['unplug', 1.48],
  ['openCabinet', 2.06],
  ['thumbsUp', 1.95],
])
  MOVES[name] = { loop: false, seconds, travel: 0 };
const names =
  'hips spine chest neck head shoulderL shoulderR elbowL elbowR wristL wristR hipL hipR kneeL kneeR ankleL ankleR'.split(
    ' ',
  );
const sides = ['L', 'R'],
  pi = Math.PI,
  { sin, cos, acos, atan2, sqrt, hypot } = Math;
const clamp = (x) => Math.max(0, Math.min(1, x)),
  mix = (a, b, u) => a + (b - a) * u;
function ease(t, a = 0, b = 1) {
  let u = clamp((t - a) / (b - a));
  return u * u * (3 - 2 * u);
}
function frame(out = {}) {
  out.root ??= [0, 0, 0];
  out.root.fill(0);
  out.yaw = 0;
  out.joints ??= {};
  for (let n of names) (out.joints[n] ??= [0, 0, 0]).fill(0);
  return out;
}
function blend(o, a, b, u) {
  for (let i = 0; i < 3; i++) {
    o.root[i] = mix(a.root[i], b.root[i], u);
    for (let n of names) o.joints[n][i] = mix(a.joints[n][i], b.joints[n][i], u);
  }
  o.yaw = mix(a.yaw, b.yaw, u);
  return o;
}
// Vertical drop and signed forward reach to ankle. Equal 44 cm links.
// Keep the boot horizontal even during swing.
function leg(j, k, drop, z) {
  const half = acos(Math.min(1, hypot(drop, z) / 0.88));
  const upper = -atan2(z, drop) - half;
  j['hip' + k][0] = upper;
  j['knee' + k][0] = 2 * half;
  j['ankle' + k][0] = -upper - 2 * half;
}
// Solve to the grip, with bounded wrist extension. The
// elbow folds toward +Z. Torso pitch is accounted for in shoulder position.
function reach(j, k, y, z, hand = -pi / 2, dx = 0) {
  const p = j.spine[0],
    q = p + j.chest[0];
  const down = 1.04 + 0.21 * cos(p) + 0.2 * cos(q) - y;
  const f = z - 0.21 * sin(p) - 0.2 * sin(q);
  // Limit wrist extension. Treat forearm and rotated fist as one
  // effective link, then remove the angle of that link at the elbow.
  const yaw = dx === 0 ? 0 : atan2(dx, f),
    r = dx === 0 ? f : hypot(f, dx);
  const flex = 0.38 * cos(hand);
  const length = hypot(0.26 + 0.08 * cos(flex), 0.08 * sin(flex));
  const d = Math.max(length - 0.3, Math.min(0.3 + length, hypot(down, r)));
  const bend = -acos(Math.max(-1, Math.min(1, (d * d - 0.09 - length * length) / (0.6 * length))));
  const upper = -atan2(r, down) - atan2(length * sin(bend), 0.3 + length * cos(bend));
  const sh = j['shoulder' + k];
  // Lateral reach only occurs in the upright cabinet clip.
  sh[0] = upper - q;
  sh[1] = yaw;
  sh[2] = 0;
  j['elbow' + k][0] = bend - atan2(0.08 * sin(flex), 0.26 + 0.08 * cos(flex));
  j['wrist' + k][0] = flex;
}
function gait(o, m, t) {
  const run = m === 'run' || m === 'runCrouched',
    low = m === 'runCrouched',
    carry = m === 'walkCarry',
    j = o.joints;
  const travel = MOVES[m].travel,
    duty = run ? 0.32 : 0.51;
  const u = (t + 0.25) % 1,
    phase = 2 * pi * t;
  // Phase zero has both feet down for walk/carry. During stance the
  // derivative dz/dt is precisely -travel. Use cubic Hermite for recovery.
  const feet = [];
  let bob = run
    ? (low ? -0.245 : -0.163) - (low ? 0.062 : 0.043) * cos(4 * pi * u)
    : -0.051 - 0.041 * cos(4 * pi * t);
  for (let index = 0; index < 2; index++) {
    let f = ((u + 0.5 * index + 0.5) % 1) - 0.5;
    let z,
      h = 0;
    if (Math.abs(f) <= duty / 2) z = -travel * f;
    else {
      const v = ((f < 0 ? f + 1 : f) - duty / 2) / (1 - duty);
      z = travel * (duty * (ease(v) - 0.5) - (1 - duty) * v * (1 - v) * (1 - 2 * v));
      h = (run ? 0.283 : 0.134) * sin(pi * v) ** 2 * (1 + 0.42 * cos(pi * v));
    }
    bob = Math.min(bob, h + sqrt(0.8799 ** 2 - z * z) - 0.88);
    feet.push([z, h]);
  }
  o.root[1] = bob;
  for (let i = 0; i < 2; i++) {
    const [z, h] = feet[i],
      k = sides[i],
      s = i ? -1 : 1;
    leg(j, k, 0.88 + bob - h, z);
    j['shoulder' + k][0] = (run ? -0.48 : -0.14) - (run ? 0.78 : 0.44) * s * cos(phase);
    j['shoulder' + k][2] = s * 0.105;
    j['elbow' + k][0] = run ? -1.37 : -0.39;
  }
  j.spine[0] = low ? 0.787 : carry ? 0.253 : run ? 0.319 : 0.111;
  j.chest[0] = low ? 0.22 : 0.042;
  j.chest[1] = carry ? 0 : 0.104 * cos(phase);
  j.neck[0] = -j.spine[0] * 0.69;
  j.head[1] = -j.chest[1] * 0.71;
  if (carry) {
    reach(j, 'R', 1.168, 0.262, -1.03);
    j.shoulderL[2] = 0.186;
  }
  return o;
}
function cycle(m, t, o = frame()) {
  const j = o.joints,
    w = 2 * pi * t,
    a = sin(w);
  if (MOVES[m].travel) return gait(o, m, t);
  for (let i = 0; i < 2; i++) {
    const s = i ? -1 : 1,
      k = sides[i];
    j['shoulder' + k][2] = s * 0.082;
    j['shoulder' + k][0] = 0.087;
    j['elbow' + k][0] = -0.177;
  }
  if (m === 'sitDrive') {
    for (let k of sides) {
      leg(j, k, 0.425, 0.435);
      j['shoulder' + k][2] = 0;
      reach(j, k, 1.33, 0.47, -pi / 2);
    }
    j.head[1] = 0.13 * a;
  } else if (m === 'fuelHold') {
    j.shoulderR[2] = 0;
    reach(j, 'R', 1.397, 0.25, -0.59);
    j.head[0] = 0.165;
    j.head[1] = -0.16 + 0.047 * a;
  } else if (m === 'turn') {
    o.yaw = (t * pi) / 2;
    for (let i = 0; i < 2; i++) {
      const v = clamp(t * 2 - i),
        k = sides[i];
      leg(j, k, 0.88 - 0.081 * sin(v * pi) ** 2, (i ? 1 : -1) * 0.044 * sin(v * pi) ** 2);
      // Cancel the shin pitch before adding toe yaw, so all four sole
      // corners remain in the same horizontal plane.
      const ankle = j['ankle' + k],
        pitch = ankle[0],
        toe = 0.38 * (ease(v) - t);
      ankle[0] = atan2(sin(pitch), cos(pitch) * cos(toe));
      ankle[1] = Math.asin(cos(pitch) * sin(toe));
      ankle[2] = atan2(sin(pitch) * sin(toe), cos(toe));
    }
    j.head[1] = 0.27 * sin(pi * t) ** 2;
  } else if (m === 'crouch') {
    o.root[1] = -0.344 + 0.013 * a;
    for (let k of sides) {
      leg(j, k, 0.88 + o.root[1], -0.177);
      j['elbow' + k][0] = -1.21;
      j['shoulder' + k][2] *= 2.6;
    }
    j.spine[0] = 0.677;
    j.chest[0] = 0.183;
    j.neck[0] = -0.54;
  } else if (m === 'wave') {
    j.shoulderL[2] = 2.391 + 0.092 * a;
    j.shoulderL[0] = -0.168;
    j.elbowL[2] = 0.682 + 0.588 * sin(2 * w);
    j.wristL[2] = 0.156 * a;
    j.head[0] = -0.343;
  } else {
    j.spine[2] = 0.041 * a;
    j.chest[0] = 0.025 * sin(2 * w);
    j.neck[2] = -0.032 * a;
    j.head[1] = 0.082 * a;
  }
  return o;
}
// Reference frame for exit is driverSeat minus the standing hip offset.
// After pivoting, descend facing +X. The two tread tops are .710 and .350.
function exit(t, o) {
  const j = o.joints;
  if (t <= 0.32) {
    const r = ease(t, 0, 0.32);
    blend(o, cycle('sitDrive', 0), cycle('stand', 0), ease(t, 0, 0.21));
    o.yaw = (pi / 2) * r;
    o.root[0] = 0.41 * r;
    o.root[2] = 0.02 * r;
    o.root[1] = 0.046 * sin(r * pi);
    for (let k of sides) leg(j, k, 0.425 + 0.046 * sin(r * pi), 0.435 - 0.12 * r);
    j.spine[0] = 0.193 * sin(r * pi);
    j.shoulderL[0] -= 0.49 * r;
    j.shoulderR[0] -= 0.36 * r;
    j.shoulderL[2] -= 0.087 * r;
    return o;
  }
  // [phase, hip X, hip height, left sole X/Y, right sole X/Y]
  const keys = [
    [0.32, 0.95, 1.57, 1.265, 1.065, 1.265, 1.065],
    [0.43, 1.115, 1.549, 1.197, 0.71, 1.352, 0.842],
    [0.54, 1.245, 1.286, 1.197, 0.71, 1.345, 0.35],
    [0.64, 1.395, 1.201, 1.539, 0.545, 1.345, 0.35],
    [0.76, 1.61, 0.981, 1.856, 0.08, 1.345, 0.35],
    [0.84, 1.774, 0.946, 1.86, 0, 1.77, 0.126],
    [0.94, 1.922, 0.943, 1.86, 0, 1.96, 0],
    [1, 1.96, 0.96, 1.96, 0, 1.96, 0],
  ];
  let i = 1;
  while (t > keys[i][0] && i < keys.length - 1) i++;
  let b = keys[i],
    a = keys[i - 1],
    u = ease(t, a[0], b[0]);
  const [, x, y, l, h, r, g] = a.map((v, k) => mix(v, b[k], u));
  cycle('stand', 0, o);
  o.root[0] = x - 0.54;
  o.root[1] = y - 1.57;
  o.root[2] = 0.02;
  o.yaw = pi / 2;
  leg(j, 'L', y - h - 0.08, l - x);
  leg(j, 'R', y - g - 0.08, r - x);
  const swing = sin((pi * (t - 0.32)) / 0.68);
  j.spine[0] = 0.253 * swing;
  j.shoulderL[2] += 0.416 * swing;
  j.shoulderR[2] -= 0.296 * swing;
  const rise = 1 - ease(t, 0.32, 0.59);
  j.shoulderL[0] -= 0.49 * rise;
  j.shoulderR[0] -= 0.36 * rise;
  j.shoulderL[2] -= 0.087 * rise;
  j.shoulderR[0] += 0.28 * swing;
  j.elbowL[0] -= 0.663 * swing;
  return o;
}
export function pose(move, t, out) {
  if (!Object.hasOwn(MOVES, move)) throw new RangeError('Unknown move ' + move);
  const o = frame(out),
    j = o.joints;
  t = clamp(t);
  if (MOVES[move].loop) return cycle(move, t === 1 && move !== 'turn' ? 0 : t, o);
  if (move === 'climbOut' || move === 'climbIn') {
    const rev = move === 'climbIn';
    exit(rev ? 1 - t : t, o);
    if (rev) {
      let [x, y, z] = o.root;
      o.root[0] = 0.02 - z;
      o.root[1] = y + 0.61;
      o.root[2] = x - 1.42;
      o.yaw -= pi / 2;
    }
    return o;
  }
  const stand = cycle('stand', 0);
  if (move === 'thumbsUp') {
    let peak = cycle('stand', 0);
    peak.joints.shoulderR = [-0.672, 0, -0.21];
    peak.joints.elbowR[0] = -1.872;
    peak.joints.wristR[0] = 0.966;
    peak.joints.head[0] = -0.247;
    return blend(o, stand, peak, ease(t, 0, 0.28) * (1 - ease(t, 0.72, 1)));
  }
  if (move === 'openCabinet') {
    let pull = cycle('stand', 0),
      a = 1.77 * ease(t, 0.31, 0.92);
    let d = Math.min(a, 0.446);
    let x = 0.86 * cos(d) - 0.051 * sin(d) - 0.86,
      z = 0.5 - 0.86 * sin(d) - 0.051 * cos(d);
    pull.joints.shoulderR[2] = 0;
    reach(pull.joints, 'R', 1.32, z, -0.05, x);
    return blend(o, stand, pull, ease(t, 0, 0.31) * (1 - ease(t, 0.507, 0.84)));
  }
  const carry = cycle('walkCarry', 0);
  if (move === 'hangNozzle') t = 1 - t;
  if (move === 'takeNozzle' || move === 'hangNozzle') {
    const pick = cycle('stand', 0);
    pick.joints.spine[0] = 0.298;
    pick.joints.shoulderR[2] = 0;
    reach(pick.joints, 'R', 1.28, 0.704);
    if (t < 0.47) return blend(o, stand, pick, ease(t, 0, 0.47));
    const u = ease(t, 0.47, 1);
    blend(o, pick, carry, u);
    // Lift over the cradle, withdraw straight out, then lower into carry.
    const pull = ease(t, 0.51, 0.89);
    reach(
      j,
      'R',
      mix(1.28, 1.168, u) + 0.067 * sin(u * pi),
      mix(0.704, 0.262, pull),
      mix(-pi / 2, -1.03, u),
    );
  } else {
    if (move === 'unplug') t = 1 - t;
    const hold = cycle('fuelHold', 0);
    const u = ease(t);
    blend(o, carry, hold, u);
    // Raise the coupling clear of the inlet, then push it home.
    const z = mix(0.262, 0.182, ease(t, 0, 0.46)) + 0.068 * ease(t, 0.71, 1);
    reach(j, 'R', mix(1.168, 1.397, ease(t, 0, 0.77)), z, mix(-1.03, -0.59, u));
  }
  // Interpolate the contact positions, then re-solve to avoid boot penetration.
  const weight = o.root[1] / carry.root[1];
  for (let k of sides) leg(j, k, 0.88 + o.root[1], (k === 'L' ? -1 : 1) * 0.335 * weight);
  return o;
}
