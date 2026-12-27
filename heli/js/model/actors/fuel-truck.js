// Long-bonnet 6×6 bowser. Wheel pivots are deliberately outside the sprung rig.
export const WHEEL_RADIUS_M = 0.57,
  DOOR_OPEN = 1.32,
  CABINET_OPEN = 1.77;
export const JOINTS = {
  body: { parent: null, at: [0, 1.1, 0] },
  steeringWheel: { parent: 'body', at: [0.54, 1.94, 1.55] },
  doorL: { parent: 'body', at: [1.058, 1.44, 1.89] },
  doorR: { parent: 'body', at: [-1.058, 1.44, 1.89] },
  cabinetDoor: { parent: 'body', at: [-0.52, 1.41, -4.27] },
  reel: { parent: 'body', at: [-0.207, 1.405, -3.862] },
  beacon: { parent: 'body', at: [0, 2.7, 1.25] },
};
export const POINTS = {
  driverSeat: { joint: 'body', at: [0.54, 1.57, 1.08] },
  doorStep: { joint: null, at: [1.96, 0, 1.1] },
  cabinetStand: { joint: null, at: [0.57, 0, -4.77] },
  nozzleRest: { joint: 'body', at: [0.34, 1.28, -4.066] },
  hoseOut: { joint: 'body', at: [0.4, 0.862, -4.225] },
  headlightL: { joint: 'body', at: [0.914, 1.073, 4.126] },
  headlightR: { joint: 'body', at: [-0.914, 1.073, 4.126] },
};
const axles = { F: 2.995, M: -1.38, R: -2.825 };
const sides = [
  ['L', 1],
  ['R', -1],
];
for (const [k, s] of sides)
  for (const [i, z] of Object.entries(axles)) {
    const at = [s * 1.012, WHEEL_RADIUS_M, z];
    if (i === 'F') JOINTS['steer' + k] = { parent: null, at };
    JOINTS['wheel' + i + k] = { parent: i === 'F' ? 'steer' + k : null, at: [...at] };
  }
export function build(add, { variant = 0, detail = true } = {}) {
  const civil = variant === 1,
    paint = civil ? 0xe2e1d6 : 0x64704b,
    tank = civil ? 0xd66a2e : 0x737d52,
    trim = civil ? 0xa9ada4 : 0x48583c,
    band = civil ? 0x99451e : 0x4b573d,
    iron = 0x414640,
    black = 0x24292a,
    rubber = 0x303334,
    dust = 0x736c58,
    rim = civil ? 0x969789 : 0x66704c,
    silver = 0xaeb4a9,
    glass = 0x416073,
    red = 0xbd3928,
    amber = 0xff9d27,
    light = 0xffedb3;
  const J = (n) => add.joint(n),
    tau = Math.PI * 2;
  function B(x, y, z, w, h, d, c, t = 'fine', a = 0) {
    if (detail || t === 'body') add.box(x, y, z, w, h, d, c, t, a);
  }
  function body(...args) {
    B(...args, 'body');
  }
  function C(x, y, z, X, Y, Z, r, c, t = 'fine') {
    if (detail || t === 'body') add.cyl(x, y, z, X, Y, Z, r, c, t);
  }
  function F(c, t, ...p) {
    if (detail || t === 'body') add.face(c, t, ...p);
  }
  // Convex regular sections, counterclockwise about +X or +Z.
  function drum(axis, x, y, z, length, u, v, n, c, t = 'fine', caps = true) {
    if (!detail && t !== 'body') return;
    let back = [],
      front = [];
    for (let i = 0; i < n; i++) {
      const a = (tau * i) / n,
        du = u * Math.cos(a),
        dv = v * Math.sin(a);
      for (const s of [-1, 1]) {
        const d = length * 0.5 * s;
        (s < 0 ? back : front).push(axis === 'x' ? [x + d, y + du, z + dv] : [x + du, y + dv, z + d]);
      }
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      F(c, t, back[i], back[j], front[j], front[i]);
    }
    if (caps) {
      F(c, t, ...front);
      F(c, t, ...back.reverse());
    }
  }
  // Geometric lettering, joined horizontal runs on the sign face.
  function plate(s, y, z) {
    const glyph = {
      F: [7, 4, 6, 4, 4],
      L: [4, 4, 4, 4, 7],
      A: [2, 5, 7, 5, 5],
      M: [5, 7, 7, 5, 5],
      B: [6, 5, 6, 5, 6],
      E: [7, 4, 6, 4, 7],
    };
    B(s * 1.147, y, z, 0.05, 0.342, 1.73, 0xf3dfba);
    B(s * 1.175, y, z, 0.013, 0.3, 1.68, 0xac3928);
    if (!detail) return;
    const pt = (a, b) => [s * 1.183, y + b * 0.042, z - a * s * 0.043];
    Array.from('FLAMMABLE').forEach((ch, i) =>
      glyph[ch].forEach((row, j) => {
        for (let k = 0; k < 3; k++)
          if (row & (4 >> k)) {
            let a = i * 4 + k - 17.5;
            while (k < 2 && row & (4 >> (k + 1))) k++;
            let b = i * 4 + k - 16.5;
            F(0xfff0cc, 'fine', pt(a, 1.5 - j), pt(b, 1.5 - j), pt(b, 2.5 - j), pt(a, 2.5 - j));
          }
      }),
    );
  }
  J(null);
  body(0, 0.822, -0.01, 1.06, 0.31, 7.89, iron);
  for (const z of Object.values(axles)) {
    C(-1, 0.57, z, 1, 0.57, z, 0.105, iron, 'body');
    C(-0.245, 0.57, z, 0.245, 0.57, z, 0.201, black);
    for (let s of [-1, 1]) B(s * 0.572, 0.682, z, 0.102, 0.071, 1.1, black);
  }
  for (const [k, s] of sides)
    for (const [i, z] of Object.entries(axles)) {
      J('wheel' + i + k);
      const x = s * 1.012;
      drum('x', x, 0.57, z, 0.422, 0.57, 0.57, 16, rubber, 'body');
      drum('x', s * 1.223, 0.57, z, 0.035, 0.367, 0.367, 12, black);
      drum('x', s * 1.245, 0.57, z, 0.04, 0.297, 0.297, 12, rim);
      C(s * 1.25, 0.57, z, s * 1.294, 0.57, z, 0.148, iron);
      for (let m = 0; m < 8; m++) {
        let a = (tau * m) / 8;
        B(s * 1.27, 0.57 + 0.204 * Math.sin(a), z + 0.204 * Math.cos(a), 0.025, 0.045, 0.045, dust);
      }
      // Alternating shoulder blocks. Their furthest corners lie on the rolling circle.
      if (detail)
        for (let m = 0; m < 20; m++) {
          const a = (tau * m) / 20;
          const pt = (d, r, b) => [x + d, 0.57 + r * Math.cos(a + b), z + r * Math.sin(a + b)];
          const u = m % 2 === 0 ? -0.222 : -0.155,
            v = u + 0.377;
          const q = [pt(u, 0.531, -0.061), pt(u, 0.57, -0.061), pt(u, 0.57, 0.059), pt(u, 0.531, 0.059)];
          const p = [pt(v, 0.531, -0.061), pt(v, 0.57, -0.061), pt(v, 0.57, 0.059), pt(v, 0.531, 0.059)];
          const c = m % 4 === 0 ? 0x464642 : 0x3b3d3b;
          for (let j = 0; j < 3; j++) F(c, 'fine', q[j], q[j + 1], p[j + 1], p[j]);
          F(c, 'fine', ...q.reverse());
          F(c, 'fine', ...p);
        }
    }
  J('body');
  body(0, 1.226, -1.58, 2.36, 0.144, 3.804, trim);
  drum('z', 0, 2.038, -1.68, 3.56, 1.123, 0.79, 16, tank, 'body');
  drum('z', 0, 2.038, -3.458, 0.09, 1.066, 0.744, 16, tank);
  for (const z of [-3.344, -2.48, -0.876, -0.014]) {
    drum('z', 0, 2.038, z, 0.081, 1.143, 0.811, 16, band, 'fine', false);
    B(0, 1.364, z, 1.92, 0.145, 0.153, band);
  }
  B(0, 2.84, -1.68, 0.765, 0.055, 3.72, band);
  for (let i = 0; i < 13; i++) B(0, 2.875, -3.4 + i * 0.28, 0.73, 0.022, 0.056, trim);
  for (let z of [-2.673, -0.728]) {
    C(0, 2.86, z, 0, 2.992, z, 0.31, tank);
    C(0, 2.988, z, 0, 3.04, z, 0.336, iron);
    B(0, 3.059, z, 0.45, 0.04, 0.061, silver);
  }
  for (let s of [-1, 1]) {
    C(s * 0.43, 3.007, -3.44, s * 0.43, 3.007, 0.085, 0.022, band);
    for (let z of [-3.44, -1.71, 0.085]) C(s * 0.43, 2.69, z, s * 0.43, 3.007, z, 0.022, band);
    plate(s, 2.035, -1.68);
    B(s * 1.032, 1.213, -2.097, 0.514, 0.06, 2.98, iron);
    B(s * 1.037, 0.833, -3.505, 0.457, 0.767, 0.05, black);
    B(s * 0.931, 0.847, -0.274, 0.51, 0.58, 0.79, trim);
    B(s * 1.196, 0.847, -0.274, 0.036, 0.47, 0.672, paint);
    for (let z of [-0.51, -0.04]) B(s * 1.218, 0.98, z, 0.023, 0.14, 0.043, silver);
    B(s * 0.934, 1.241, 3.05, 0.614, 0.128, 1.84, paint, 'body');
    B(s * 0.936, 1.014, 3.94, 0.61, 0.418, 0.24, trim, 'body');
    B(s * 0.934, 0.948, 2.17, 0.567, 0.535, 0.092, iron);
    C(s * 0.914, 1.073, 4.03, s * 0.914, 1.073, 4.108, 0.159, black);
    C(s * 0.914, 1.073, 4.105, s * 0.914, 1.073, 4.126, 0.123, light, 'light');
    B(s * 1.143, 1.099, 4.081, 0.085, 0.114, 0.042, amber, 'light');
    C(s * 0.75, 0.823, 4.15, s * 0.75, 0.633, 4.265, 0.043, iron);
    C(s * 0.75, 0.633, 4.265, s * 0.75, 0.695, 4.322, 0.041, dust);
  }
  body(0, 0.731, 4.106, 2.476, 0.229, 0.248, trim);
  body(0, 1.353, 3.016, 1.313, 0.965, 2.01, paint);
  B(0, 1.843, 3.012, 1.364, 0.076, 2.062, paint);
  B(0, 1.332, 4.043, 1.19, 0.858, 0.065, black);
  for (let i = -6; i <= 6; i++) B(i * 0.085, 1.327, 4.091, 0.04, 0.797, 0.046, trim);
  B(0, 1.619, 4.122, 0.317, 0.116, 0.036, silver);
  B(0, 1.62, 4.144, 0.226, 0.065, 0.011, iron);
  B(0, 0.75, 4.237, 0.479, 0.119, 0.019, black);
  for (let i = -3; i <= 3; i++) B(0.054 * i, 0.75, 4.251, 0.026, 0.066, 0.013, silver);
  for (let s of [-1, 1])
    for (let i = 0; i < 7; i++) B(s * 0.662, 1.573, 2.37 + i * 0.106, 0.022, 0.251, 0.043, trim);
  // Cab floor, sill, bulkheads and roof leave the two side apertures clear.
  body(0, 1.005, 1.312, 2.11, 0.12, 1.54, trim);
  body(0, 1.728, 0.582, 2.045, 1.456, 0.101, paint);
  body(0, 1.497, 1.999, 2.064, 0.914, 0.207, paint);
  body(0, 2.567, 1.324, 2.193, 0.128, 1.66, paint);
  B(0, 2.505, 1.357, 2.234, 0.041, 1.762, trim, 'open');
  F(0x304753, 'body', [-0.99, 1.94, 2.05], [0.99, 1.94, 2.05], [0.99, 2.51, 2.05], [-0.99, 2.51, 2.05]);
  B(0, 2.231, 2.061, 2.002, 0.555, 0.035, glass, 'glass');
  for (let s of [-1, 0, 1]) {
    B(s * 0.989, 2.213, 2.062, 0.071, 0.607, 0.102, paint, 'open');
    if (s) C(s * 0.256, 1.973, 2.092, s * 0.82, 2.192, 2.092, 0.017, black);
  }
  B(0, 1.842, 1.906, 1.994, 0.208, 0.315, iron);
  for (let i = 0; i < 4; i++)
    C(0.279 + i * 0.14, 1.855, 1.75, 0.279 + i * 0.14, 1.855, 1.73, 0.054, black);
  C(0.54, 1.702, 1.834, 0.54, 1.94, 1.55, 0.045, black);
  J('steeringWheel');
  const circle = (i) => [
    0.54 + 0.23 * Math.cos((tau * i) / 10),
    1.94 + 0.23 * Math.sin((tau * i) / 10),
    1.55,
  ];
  for (let i = 0; i < 10; i++) {
    C(...circle(i), ...circle(i + 1), 0.018, black);
    if (i % 5 === 0 || i === 7) C(0.54, 1.94, 1.55, ...circle(i), 0.014, black);
  }
  J('body');
  for (const [k, s] of sides) {
    B(s * 0.54, 1.263, 1.078, 0.446, 0.393, 0.435, iron);
    B(s * 0.54, 1.427, 1.064, 0.499, 0.11, 0.479, 0x473e33);
    B(s * 0.54, 1.693, 0.792, 0.497, 0.596, 0.13, 0x413c33);
    B(s * 1.006, 1.786, 0.712, 0.113, 1.452, 0.219, paint, 'body');
    B(s * 1.002, 1.766, 1.959, 0.113, 1.45, 0.153, paint, 'body');
    B(s * 1.097, 0.824, 1.34, 0.05, 0.403, 0.7, iron, 'open');
    B(s * 1.126, 0.673, 1.328, 0.224, 0.074, 0.846, iron, 'open');
    B(s * 1.292, 0.316, 1.29, 0.196, 0.068, 0.806, iron, 'open');
    for (let z of [0.894, 1.625]) B(s * 1.222, 0.519, z, 0.053, 0.388, 0.054, trim, 'open');
    J('door' + k);
    B(s * 1.027, 1.514, 1.36, 0.078, 0.884, 1.061, paint, 'body');
    B(s * 0.98, 1.58, 1.362, 0.041, 0.522, 0.88, trim, 'open');
    B(s * 0.933, 1.612, 1.347, 0.087, 0.063, 0.331, iron, 'open');
    F(
      0x304753,
      'body',
      [s * 1.024, 1.94, 1.36 + s * 0.51],
      [s * 1.024, 1.94, 1.36 - s * 0.51],
      [s * 1.024, 2.51, 1.36 - s * 0.51],
      [s * 1.024, 2.51, 1.36 + s * 0.51],
    );
    B(s * 1.027, 2.212, 1.36, 0.026, 0.544, 0.989, glass, 'glass');
    for (let z of [0.86, 1.851]) B(s * 1.026, 2.219, z, 0.069, 0.583, 0.065, paint, 'open');
    B(s * 1.025, 2.463, 1.352, 0.073, 0.07, 1.056, paint, 'open');
    B(s * 1.069, 1.722, 1.022, 0.061, 0.064, 0.223, iron, 'open');
    for (let y of [1.242, 1.795]) B(s * 1.067, y, 1.881, 0.043, 0.111, 0.056, trim, 'open');
    B(s * 1.07, 1.57, 1.391, 0.016, 0.089, 0.322, 0x2074bd);
    B(s * 1.07, 1.481, 1.391, 0.016, 0.089, 0.322, 0xffcf39);
    C(s * 1.044, 1.923, 1.804, s * 1.346, 2.149, 1.886, 0.021, iron);
    B(s * 1.355, 2.167, 1.892, 0.172, 0.293, 0.057, iron);
    B(s * 1.355, 2.167, 1.856, 0.141, 0.261, 0.023, silver, 'glass');
    J('body');
  }
  drum('z', 0, 1.922, 0.319, 0.343, 0.567, 0.567, 16, rubber);
  drum('z', 0, 1.922, 0.319, 0.366, 0.298, 0.298, 12, rim);
  C(-0.904, 1.047, 0.31, -0.904, 2.762, 0.31, 0.081, iron);
  C(-0.904, 2.743, 0.31, -0.904, 2.855, 0.173, 0.083, black);
  C(1.044, 1.372, 0.3, 1.044, 2.026, 0.3, 0.117, red);
  C(1.044, 2.02, 0.3, 1.044, 2.12, 0.3, 0.046, iron);
  B(1.044, 2.126, 0.325, 0.063, 0.052, 0.233, red);
  for (let y of [1.471, 1.93]) C(1.044, y, 0.3, 1.044, y + 0.061, 0.3, 0.125, iron);
  J('beacon');
  C(0, 2.626, 1.25, 0, 2.689, 1.25, 0.151, black);
  C(0, 2.69, 1.25, 0, 2.857, 1.25, 0.123, amber, 'light');
  B(0, 2.769, 1.354, 0.085, 0.135, 0.045, 0xffdc68, 'light');
  // Rear compartment, open to -Z. Clear pocket for a detachable nozzle.
  J('body');
  body(0, 0.786, -4.026, 2.365, 0.204, 0.39, trim);
  body(0, 1.476, -3.565, 2.19, 1.217, 0.137, band);
  for (let s of [-1, 1]) {
    body(0.81 * s, 1.47, -3.884, 0.558, 1.178, 0.588, tank);
    B(0.81 * s, 1.5, -4.183, 0.471, 0.994, 0.032, band, 'open');
    for (let y of [1.3, 1.42, 1.54]) B(0.81 * s, y, -4.207, 0.329, 0.055, 0.039, trim);
    B(0.852 * s, 0.804, -4.231, 0.276, 0.102, 0.051, red, 'light');
    B(1.032 * s, 0.804, -4.231, 0.072, 0.102, 0.051, amber, 'light');
  }
  body(0, 2.057, -3.858, 2.227, 0.082, 0.671, trim);
  B(0, 0.916, -3.866, 1.094, 0.065, 0.661, iron, 'open');
  B(0, 1.802, -3.923, 0.99, 0.318, 0.292, iron);
  for (let x of [-0.315, 0, 0.315]) {
    C(x, 1.807, -4.063, x, 1.807, -4.11, 0.116, black);
    C(x, 1.807, -4.11, x, 1.807, -4.118, 0.093, 0xe7e2c6);
    C(x, 1.807, -4.124, x + 0.045, 1.867, -4.124, 0.009, red);
  }
  for (let x of [0.107, 0.295]) {
    C(x, 1.066, -3.65, x, 1.066, -4.025, 0.047, silver);
    B(x, 1.066, -4.036, 0.151, 0.04, 0.051, red);
  }
  B(0.34, 1.317, -3.883, 0.217, 0.046, 0.148, iron);
  for (let s of [-1, 1]) B(0.34 + s * 0.089, 1.369, -3.883, 0.034, 0.126, 0.148, iron);
  C(0.4, 0.862, -4.18, 0.4, 0.862, -4.225, 0.062, black);
  J('reel');
  for (let x of [-0.45, 0.036]) C(x - 0.016, 1.405, -3.862, x + 0.016, 1.405, -3.862, 0.259, trim);
  C(-0.44, 1.405, -3.862, 0.036, 1.405, -3.862, 0.197, black);
  for (let i = 0; i < 8; i++)
    drum('x', -0.398 + i * 0.054, 1.405, -3.862, 0.046, 0.222, 0.222, 12, 0x2c3030, 'fine', false);
  B(-0.207, 1.405, -4.085, 0.41, 0.019, 0.025, dust);
  J('cabinetDoor');
  B(0, 1.477, -4.263, 1.04, 1.096, 0.054, tank, 'body');
  B(0, 1.477, -4.23, 0.943, 0.996, 0.022, band, 'open');
  B(0.34, 1.32, -4.321, 0.071, 0.225, 0.066, iron, 'open');
  for (let y of [1.101, 1.865])
    C(-0.52, y - 0.063, -4.277, -0.52, y + 0.063, -4.277, 0.034, iron, 'open');
  B(0, 1.606, -4.296, 0.439, 0.343, 0.019, black);
  B(0, 1.606, -4.31, 0.396, 0.303, 0.017, amber);
  B(0, 1.606, -4.323, 0.408, 0.023, 0.013, black);
  for (let x of [-0.1, 0, 0.1]) B(x, 1.676, -4.323, 0.041, 0.078, 0.014, black);
  J(null);
}
