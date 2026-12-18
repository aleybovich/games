// What freight looks like: a few cheap painted shapes for each kind of piece (stack-model.js PIECES), a wooden
// pallet, all in the one vertex-coloured material of the people (paint-view.js), so they add no shader. Each
// geometry has its origin in the piece's middle, its depth along +z (the way it is carried). THREE only.
import { block, createPaint, tube } from '../rescue/paint-view.js';
import { PIECES } from './stack-model.js';

const WOOD = Object.freeze({ light: 0xb28b5a, dark: 0x7a5c3a, pallet: 0xa8875a, palletDark: 0x7d6340 });
const COLORS = Object.freeze({
  card: 0xc49a63, tape: 0xd9c7a0, label: 0xf1ede2, burlap: 0xc4ae82, burlapDark: 0x9c8760, kegRed: 0xb0382c, kegBand: 0x6e231c,
  bottle: 0xd9dadb, bottleCap: 0x9aa0a6, case: 0x3a3e44, caseTrim: 0xe0a52c, cooler: 0xeef0f0, coolerLid: 0x2f6fb0,
  board: 0xd8b27a, strap: 0x2a2623,
});
const ROUND_SIDES = 10;

function crate(paint, s) {
  paint.add(block(s.widthM, s.heightM, s.depthM), WOOD.light);
  // two bands round it, and the slats' dark edges on its top
  for (const z of [-0.32, 0.32]) paint.add(block(s.widthM + 0.012, s.heightM + 0.012, 0.05).translate(0, 0, z * s.depthM), WOOD.dark);
  paint.add(block(s.widthM + 0.006, 0.012, 0.02).translate(0, s.heightM / 2, 0), WOOD.dark);
}

function carton(paint, s) {
  paint.add(block(s.widthM, s.heightM, s.depthM), COLORS.card);
  paint.add(block(0.06, 0.008, s.depthM + 0.004).translate(0, s.heightM / 2, 0), COLORS.tape);
  paint.add(block(s.widthM * 0.5, s.heightM * 0.35, 0.006).translate(0, 0, s.depthM / 2), COLORS.label);
}

function sack(paint, s) {
  const lying = new THREE.Matrix4().makeRotationX(Math.PI / 2);
  const w = s.widthM / 2;
  const h = s.heightM / 2;
  const d = s.depthM / 2;
  paint.loft([
    { y: -d, rx: w * 0.35, rz: h * 0.45, hex: COLORS.burlapDark },
    { y: -d * 0.8, rx: w * 0.9, rz: h * 0.9, hex: COLORS.burlap },
    { y: 0, rx: w, rz: h, hex: COLORS.burlap },
    { y: d * 0.75, rx: w * 0.92, rz: h * 0.88, hex: COLORS.burlap },
    { y: d * 0.95, rx: w * 0.3, rz: h * 0.35, hex: COLORS.burlapDark },
  ], ROUND_SIDES, lying);
}

function keg(paint, s) {
  const r = s.widthM / 2;
  paint.add(tube(r, r, s.heightM, ROUND_SIDES), COLORS.kegRed);
  for (const y of [-0.28, 0.28]) paint.add(tube(r + 0.008, r + 0.008, 0.03, ROUND_SIDES).translate(0, y * s.heightM, 0), COLORS.kegBand);
  paint.add(tube(0.025, 0.025, 0.02, 6).translate(r * 0.5, s.heightM / 2 + 0.01, 0), COLORS.kegBand);
}

function bottle(paint, s) {
  const r = s.widthM / 2;
  const body = s.heightM * 0.78;
  paint.add(tube(r, r, body, ROUND_SIDES).translate(0, -s.heightM / 2 + body / 2, 0), COLORS.bottle);
  paint.add(tube(r * 0.55, r, s.heightM * 0.1, ROUND_SIDES).translate(0, -s.heightM / 2 + body + s.heightM * 0.05, 0), COLORS.bottle);
  paint.add(tube(r * 0.45, r * 0.45, s.heightM * 0.12, ROUND_SIDES).translate(0, s.heightM / 2 - s.heightM * 0.06, 0), COLORS.bottleCap);
}

function hardCase(paint, s) {
  paint.add(block(s.widthM, s.heightM, s.depthM), COLORS.case);
  paint.add(block(s.widthM + 0.01, 0.025, s.depthM + 0.01), COLORS.caseTrim);
  for (const z of [-0.3, 0.3]) paint.add(block(s.widthM + 0.014, 0.05, 0.04).translate(0, 0, z * s.depthM), COLORS.case);
}

function cooler(paint, s) {
  paint.add(block(s.widthM, s.heightM * 0.78, s.depthM).translate(0, -s.heightM * 0.11, 0), COLORS.cooler);
  paint.add(block(s.widthM + 0.01, s.heightM * 0.22, s.depthM + 0.01).translate(0, s.heightM * 0.39, 0), COLORS.coolerLid);
}

function bundle(paint, s) {
  const board = s.heightM / 3;
  for (let i = 0; i < 3; i++) paint.add(block(s.widthM - 0.01 * i, board - 0.006, s.depthM - 0.03 * i).translate(0, -s.heightM / 2 + board * (i + 0.5), 0.01 * i), COLORS.board);
  for (const z of [-0.3, 0.3]) paint.add(block(s.widthM + 0.012, s.heightM + 0.012, 0.03).translate(0, 0, z * s.depthM), COLORS.strap);
}

const BUILDERS = Object.freeze({ crate, carton, sack, keg, bottle, case: hardCase, cooler, bundle });

/** The geometry of a kind of piece (stack-model.js PIECES), its middle at the origin. */
export function pieceGeometry(kind) {
  const paint = createPaint();
  BUILDERS[kind](paint, PIECES[kind]);
  return paint.build();
}

/** A pallet `size` ({ widthM, depthM, heightM }), its origin in the middle of its underside (it stands on the deck there). */
export function palletGeometry(size) {
  const paint = createPaint();
  const top = 0.022;
  const boards = Math.max(3, Math.round(size.widthM / 0.16));
  const pitch = size.widthM / boards;
  for (let i = 0; i < boards; i++) {
    paint.add(block(pitch - 0.025, top, size.depthM).translate(-size.widthM / 2 + pitch * (i + 0.5), size.heightM - top / 2, 0), WOOD.pallet);
  }
  const runner = size.heightM - top;
  for (const z of [-0.42, 0, 0.42]) {
    paint.add(block(size.widthM, runner, 0.08).translate(0, runner / 2, z * size.depthM), WOOD.palletDark);
  }
  return paint.build();
}
