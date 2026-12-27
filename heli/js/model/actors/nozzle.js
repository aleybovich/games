// Grip centre is the transform origin. Keep +Z along the coupling axis.
export const JOINTS = {};
export const POINTS = {
  spoutTip: { joint: null, at: [0, 0.103, 0.3] },
  hoseEnd: { joint: null, at: [0, -0.086, -0.15] },
};
export const HOSE_RADIUS_M = 0.024,
  HOSE_COLOUR = 0x272b2c;
export function build(add, { variant = 0, detail = true } = {}) {
  add.joint(null);
  const black = 0x232a2c,
    alloy = 0x99a39f,
    brass = 0xc19a53,
    paint = variant === 1 ? 0xc85221 : 0x596444;
  function box(x, y, z, w, h, d, c, t = 'body') {
    if (detail || t === 'body') add.box(x, y, z, w, h, d, c, t, 0);
  }
  function bar(y, z, Y, Z, r, c, t = 'body') {
    if (detail || t === 'body') add.cyl(0, y, z, 0, Y, Z, r, c, t);
  }
  bar(-0.09, -0.025, 0.104, 0.027, 0.033, black);
  bar(0.103, -0.061, 0.103, 0.122, 0.056, paint);
  bar(0.103, 0.12, 0.103, 0.3, 0.028, alloy);
  bar(-0.086, -0.15, -0.086, -0.016, 0.035, black);
  box(0, -0.044, 0.048, 0.029, 0.016, 0.15, alloy);
  box(0, 0.017, 0.116, 0.028, 0.13, 0.017, alloy);
  bar(0.103, 0.1, 0.103, 0.153, 0.065, black, 'fine');
  bar(0.103, 0.154, 0.103, 0.185, 0.042, brass, 'fine');
  bar(0.103, 0.28, 0.103, 0.299, 0.032, alloy, 'fine');
  bar(-0.086, -0.112, -0.086, -0.067, 0.042, brass, 'fine');
  bar(0.066, 0.075, -0.016, 0.06, 0.011, 0xd2642f, 'fine');
  box(0, 0.161, 0.004, 0.051, 0.013, 0.08, 0xe5b746, 'fine');
}
