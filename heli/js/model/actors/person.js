// Common skeleton, including equipment variants. Rest coordinates in metres.
export const JOINTS = {
  hips: { parent: null, at: [0, 0.96, 0] },
  spine: { parent: 'hips', at: [0, 1.04, 0] },
  chest: { parent: 'spine', at: [0, 1.25, 0] },
  neck: { parent: 'chest', at: [0, 1.5, 0] },
  head: { parent: 'neck', at: [0, 1.555, 0] },
};
export const POINTS = { eyes: { joint: 'head', at: [0, 1.638, 0.103] } };
for (const [k, s] of [
  ['L', 1],
  ['R', -1],
]) {
  let parent = 'chest';
  for (const [n, x, y] of [
    ['shoulder', 0.23, 1.45],
    ['elbow', 0.23, 1.15],
    ['wrist', 0.23, 0.89],
    ['hip', 0.1, 0.96],
    ['knee', 0.1, 0.52],
    ['ankle', 0.1, 0.08],
  ]) {
    if (n === 'hip') parent = 'hips';
    JOINTS[n + k] = { parent, at: [s * x, y, 0] };
    parent = n + k;
  }
  POINTS['hand' + k] = { joint: 'wrist' + k, at: [s * 0.23, 0.81, 0] };
  POINTS['sole' + k] = { joint: 'ankle' + k, at: [s * 0.1, 0, 0.045] };
}
export function build(add, { variant = 0, detail = true } = {}) {
  const v = variant,
    pilot = v === 1,
    camo = v === 2,
    coat = v === 4,
    vest = v === 5,
    helm = camo || pilot;
  const [top, low, panel, edge, hat] = [
    [0x64734e, 0x556245, 0x758263, 0x394432, 0x48583d],
    [0x586964, 0x46595a, 0x85825a, 0x3d463e, 0xd6d5bd],
    [0x938a62, 0x797553, 0x686842, 0x4a5033, 0x686b49],
    [0x944b32, 0x405774, 0xba7850, 0x55382d, 0x263e55],
    [0x486878, 0x383d51, 0x70949b, 0x2e4651, 0x592f24],
    [0x275488, 0x244574, 0xfa6c20, 0x19334b, 0x245689],
  ][v] || [0x64734e, 0x556245, 0x758263, 0x394432, 0x48583d];
  const skin = 0xe1a679,
    hair = coat ? hat : 0x4a332a,
    boot = 0x292b2b,
    glove = v === 3 || coat ? skin : v === 0 ? 0xb48b50 : 0x373b35,
    reflect = 0xe9efb3;
  const J = (n) => add.joint(n);
  function B(x, y, z, w, h, d, c, t = 'fine', a = 0) {
    if (detail || t === 'body') add.box(x, y, z, w, h, d, c, t, a);
  }
  function C(x, y, z, X, Y, Z, r, c, t = 'fine') {
    if (detail || t === 'body') add.cyl(x, y, z, X, Y, Z, r, c, t);
  }
  function mass(...a) {
    B(...a, 'body');
  }
  J('hips');
  mass(0, 0.976, 0, 0.333, 0.168, 0.216, low);
  B(0, 1.028, 0, 0.35, 0.064, 0.236, edge);
  B(0, 1.03, 0.127, 0.078, 0.045, 0.02, 0xb3a77f);
  J('spine');
  mass(0, 1.148, 0, coat ? 0.308 : 0.327, 0.276, 0.221, vest ? panel : top);
  B(0, 1.15, 0.114, 0.018, 0.23, 0.015, edge);
  if (coat) B(0, 1.037, 0, 0.353, 0.18, 0.244, top);
  J('chest');
  mass(0, 1.353, 0, 0.365, 0.266, 0.238, vest ? panel : top);
  B(0, 1.475, -0.02, 0.25, 0.079, 0.21, edge);
  B(0, 1.346, 0.12, 0.018, 0.25, 0.013, edge);
  if (helm) {
    B(0, 1.326, 0.116, 0.312, 0.266, 0.094, panel);
    B(0, 1.32, -0.123, 0.31, 0.274, 0.087, edge);
    for (let i = -1; i < 2; i++) B(0.097 * i, 1.245, 0.166, 0.085, 0.113, 0.066, edge);
  }
  if (vest) for (let y of [1.117, 1.201]) B(0, y, 0, 0.341, 0.037, 0.24, reflect);
  for (let s of [-1, 1]) {
    B(s * 0.095, 1.339, 0.124, 0.118, 0.096, 0.026, panel);
    B(s * 0.095, 1.373, 0.141, 0.12, 0.027, 0.011, edge);
    if (helm || vest) B(s * 0.117, 1.412, 0, 0.048, 0.15, 0.283, vest ? reflect : edge);
  }
  J('neck');
  C(0, 1.455, 0, 0, 1.59, 0, 0.076, skin, 'body');
  J('head');
  mass(0, 1.632, 0.009, 0.178, 0.19, 0.18, skin);
  B(0, 1.567, 0.032, 0.151, 0.071, 0.132, skin);
  B(0, 1.656, -0.052, 0.189, 0.154, 0.086, hair);
  B(0, 1.616, 0.107, 0.031, 0.038, 0.032, 0xd89468);
  B(0, 1.581, 0.101, 0.052, 0.008, 0.005, 0x995b48);
  for (let s of [-1, 1]) {
    B(s * 0.038, 1.638, 0.101, 0.022, 0.014, 0.004, 0x282526);
    B(s * 0.038, 1.659, 0.101, 0.042, 0.01, 0.005, hair);
    B(s * 0.091, 1.62, 0, 0.028, 0.052, 0.038, skin);
    if (helm) B(s * 0.104, 1.629, -0.023, 0.043, 0.125, 0.138, hat);
  }
  C(0, helm ? 1.672 : 1.687, 0, 0, helm ? 1.756 : 1.78, 0, helm ? 0.139 : 0.116, hat, 'body');
  if (coat) {
    B(0, 1.648, -0.085, 0.19, 0.176, 0.08, hair);
    C(0, 1.66, -0.125, 0, 1.533, -0.19, 0.059, hair);
    B(0, 1.626, -0.149, 0.12, 0.031, 0.085, 0xb98753);
  } else if (helm) {
    C(0, 1.666, 0, 0, 1.701, 0, 0.145, edge);
    C(0, 1.747, 0, 0, 1.78, 0, 0.113, hat);
    if (pilot) {
      B(0, 1.674, 0.109, 0.212, 0.058, 0.065, 0x263738);
      C(-0.123, 1.61, 0.02, -0.042, 1.575, 0.129, 0.012, boot);
    }
  } else B(0, 1.697, 0.12, 0.183, 0.022, 0.133, hat);
  for (const [k, s] of [
    ['L', 1],
    ['R', -1],
  ]) {
    const a = s * 0.23,
      l = s * 0.1;
    J('shoulder' + k);
    mass(a, 1.316, 0, 0.124, 0.36, 0.148, top);
    C(a - 0.061, 1.45, 0, a + 0.061, 1.45, 0, 0.071, top);
    B(a, 1.339, 0, 0.135, 0.106, 0.153, panel);
    if (v < 3) {
      B(s * 0.299, 1.368, 0, 0.009, 0.024, 0.075, 0x2674bc);
      B(s * 0.299, 1.344, 0, 0.009, 0.024, 0.075, 0xf8ce38);
    }
    J('elbow' + k);
    mass(a, 1.023, 0, 0.116, 0.332, 0.127, top);
    C(a - 0.06, 1.15, 0, a + 0.06, 1.15, 0, 0.065, top);
    B(a, 0.916, 0, 0.125, 0.064, 0.136, edge);
    J('wrist' + k);
    mass(a, 0.812, 0, 0.095, 0.151, 0.119, glove);
    B(a - s * 0.046, 0.833, 0.056, 0.041, 0.05, 0.099, glove);
    B(a, 0.88, 0, 0.102, 0.043, 0.114, glove);
    J('hip' + k);
    mass(l, 0.739, 0, 0.16, 0.513, 0.185, low);
    B(s * 0.179, 0.728, 0, 0.044, 0.168, 0.16, low);
    B(s * 0.188, 0.796, 0, 0.043, 0.045, 0.17, edge);
    C(l - 0.078, 0.96, 0, l + 0.078, 0.96, 0, 0.092, low);
    J('knee' + k);
    mass(l, 0.312, 0, 0.14, 0.485, 0.152, low);
    C(l - 0.073, 0.52, 0, l + 0.073, 0.52, 0, 0.086, low);
    B(l, 0.503, 0.068, 0.13, 0.132, 0.043, helm ? edge : low);
    B(l, 0.169, 0, 0.148, 0.168, 0.164, boot);
    J('ankle' + k);
    mass(l, 0.063, 0.045, 0.153, 0.126, 0.279, boot);
    B(l, 0.018, 0.045, 0.161, 0.036, 0.289, 0x191e20);
    B(l, 0.11, 0.032, 0.154, 0.062, 0.141, 0x383939);
    for (let y of [0.085, 0.104, 0.123]) B(l, y, 0.108, 0.101, 0.008, 0.016, 0x66645a);
    if (camo) {
      for (let [bone, mid, x, width] of [
        ['hip', 0.736, l, 0.16],
        ['knee', 0.37, l, 0.14],
        ['shoulder', 1.32, a, 0.124],
        ['elbow', 1.04, a, 0.116],
      ]) {
        J(bone + k);
        for (let i = 0; i < 5; i++) {
          const shade = [0x4c5236, 0xb2a67d, 0x625432, 0x515335, 0xb1a57a][i];
          B(
            x + s * width * 0.49,
            mid + 0.036 * (i - 2),
            0.028 * ((i % 3) - 1),
            0.016,
            0.039,
            0.067,
            shade,
          );
          B(x + 0.032 * ((i % 3) - 1), mid + 0.04 * (i - 2), width * 0.574, 0.048, 0.041, 0.017, shade);
        }
      }
    }
  }
  add.joint(null);
}
