// Missiles and rockets in flight, and the same shapes hung under a wing. Slim pale bodies with fins; the flame and
// the smoke come from the effects code, so all that glows here is a small disc in the nozzle.
import { THREE } from './three.js';
import { spin, plate, around, plain, move, turn, part, lin } from './models-kit.js';
import { mats } from './models-paint.js';

const NOZZLE_GLOW = [14, 6, 1.4];
const STEEL = lin(0x4a4d50), DARK = lin(0x1c1d1f);

/** Four flat fins in a cross: each a plate from the body out, given as [[z, r], ...] along the body's side. */
function fins(outline, colour, count = 4, phase = Math.PI / 4) {
  const one = plain(plate(outline.map(([z, r]) => [r, 0, z])), colour);
  return around(one, count, phase);
}

/**
 * The shapes of one missile, nose at -length/2. `spec`: { length, radius, nose (length of the pointed part),
 * body, tip (colours), wings and canards (outlines [[z from the nose, r], ...]), seeker (a glassy dark nose) }.
 */
export function missileShapes(spec) {
  const L = spec.length, r = spec.radius, z0 = -L / 2;
  const body = spin([[z0, 0], [z0 + spec.nose * 0.35, r * 0.62], [z0 + spec.nose, r], [z0 + L - 0.05, r], [z0 + L, r * 0.8]], spec.sides || 8, 50);
  const noseEnd = z0 + spec.nose * (spec.seeker ? 0.5 : 0.9);
  plain(body, p => (p.z < noseEnd ? spec.tip : p.z > z0 + L - 0.12 ? STEEL : spec.body));
  const shapes = [body];
  for (const set of spec.fins) shapes.push(...fins(set.outline.map(([z, rr]) => [z0 + z, rr]), set.colour || spec.body, set.count || 4, set.phase));
  return shapes;
}

/** The glowing nozzle: a small disc facing aft. */
function nozzle(z, radius) {
  const disc = new THREE.CircleGeometry(radius, 6);
  disc.translate(0, 0, z + 0.004);
  return plain(disc.toNonIndexed(), NOZZLE_GLOW);
}

const PALE = lin(0xc9ccc8), WHITE = lin(0xe4e4de), OLIVE = lin(0x5a6247), SAND = lin(0x8d8a70), GLASS = [0.02, 0.025, 0.03];

export const SHOT_SPECS = {
  // R-60: 2.09 m, small fixed canards, big cropped-delta wings at the tail
  r60: {
    length: 2.09, radius: 0.06, nose: 0.3, body: WHITE, tip: GLASS, seeker: true,
    fins: [
      { outline: [[0.42, 0.06], [0.5, 0.13], [0.56, 0.13], [0.58, 0.06]] },
      { outline: [[1.45, 0.06], [1.8, 0.215], [2.04, 0.215], [2.04, 0.06]] },
    ],
  },
  r60ru: {
    length: 2.09, radius: 0.06, nose: 0.3, body: PALE, tip: GLASS, seeker: true,
    fins: [
      { outline: [[0.42, 0.06], [0.5, 0.13], [0.56, 0.13], [0.58, 0.06]] },
      { outline: [[1.45, 0.06], [1.8, 0.215], [2.04, 0.215], [2.04, 0.06]] },
    ],
  },
  // S-8: 80 mm, 1.57 m, six fins that spring out behind
  s8: {
    length: 1.57, radius: 0.04, nose: 0.22, body: SAND, tip: DARK, sides: 6,
    fins: [{ outline: [[1.38, 0.04], [1.57, 0.17], [1.62, 0.17], [1.5, 0.04]], count: 6, phase: 0, colour: STEEL }],
  },
  // 9M114 Shturm: 1.63 m, a blunt radio-command missile with four curved wings
  shturm: {
    length: 1.63, radius: 0.065, nose: 0.2, body: OLIVE, tip: DARK,
    fins: [{ outline: [[1.2, 0.065], [1.36, 0.2], [1.56, 0.2], [1.56, 0.065]], colour: STEEL }],
  },
  // 9M331 (Tor): 2.9 m, chunky, small fins fore and aft
  samRadar: {
    length: 2.9, radius: 0.118, nose: 0.55, body: PALE, tip: WHITE,
    fins: [
      { outline: [[0.7, 0.118], [0.78, 0.3], [0.98, 0.3], [1.0, 0.118]] },
      { outline: [[2.45, 0.118], [2.56, 0.36], [2.86, 0.36], [2.86, 0.118]], phase: 0 },
    ],
  },
  // 9M37 / Igla class heat seeker: 2.2 m, slim, pale green
  samIr: {
    length: 2.2, radius: 0.06, nose: 0.2, body: lin(0x9aa38a), tip: GLASS, seeker: true,
    fins: [
      { outline: [[0.3, 0.06], [0.36, 0.14], [0.44, 0.14], [0.46, 0.06]] },
      { outline: [[1.9, 0.06], [1.98, 0.2], [2.16, 0.2], [2.16, 0.06]], phase: 0 },
    ],
  },
};
export const SHOT_KINDS = Object.keys(SHOT_SPECS);

/** A missile as a store: its painted shapes, moved to (x, y, z) and pointed the way `yaw` says (pi: backwards). */
export function storeShapes(kind, x, y, z, yaw = 0) {
  return missileShapes(SHOT_SPECS[kind]).map(shape => move(turn(shape, 0, yaw, 0), x, y, z));
}

export function buildShot(kind) {
  const spec = SHOT_SPECS[kind];
  const group = new THREE.Group();
  group.add(part(missileShapes(spec), mats.worn, 'body'));
  group.add(part([nozzle(spec.length / 2, spec.radius * 0.72)], mats.lamp, 'glow'));
  group.userData.info = { muzzle: [0, 0, -spec.length / 2], pylons: [], exhausts: [[0, 0, spec.length / 2]], lights: [] };
  return group;
}
