// The windsock's cloth as numbers: one continuous tube from the hoop to the tail, as a row of rings. Pure: no
// BABYLON, no sim, and nothing allocated per pose (poseCloth writes into rings made once by createClothRings).
//
// The sock's own axes: the hoop's centre at the origin, +x downwind, +y up, +z across. Every ring is an ellipse
// round its centre (cx, cy, cz) in the plane spanned by its normal N = (nx, ny, 0) and the z axis; its tangent
// T = (tx, ty, 0) is the direction the cloth runs there. a is the half height along N (the bend's plane), b the
// half width along z.
//
// How it hangs. The cloth is held round by the hoop at the mouth and filled by the wind from the mouth outward
// (fillAt). Where it is not filled it falls toward hanging straight down and collapses flat. Two rules of cloth
// shape the bend: the upper seam (the cloth that leaves the hoop's top rim) does not stretch, and the lower seam
// never runs backward (a tube bent tighter than its own thickness would fold through itself). So in still air the
// rings fan round the hoop's bottom rim: the cloth drapes down from the top rim just downwind of the hoop and
// hangs as a flat sock below it, and in a light wind the filled mouth bends smoothly into the hanging tail.
import { WINDSOCK } from './config.js';

const RAD_PER_DEG = Math.PI / 180;
const CLOTH = WINDSOCK.cloth;
const FULL_KT = WINDSOCK.ktPerSegment * WINDSOCK.segments;

function clamp01(value) {
  return Math.min(1, Math.max(0, value));
}

function smoothstep(value) {
  const t = clamp01(value);
  return t * t * (3 - 2 * t);
}

/** Rings along the sock: ringsPerBand to every band and one more at the tail. */
export function clothRingCount() {
  return WINDSOCK.segments * CLOTH.ringsPerBand + 1;
}

/** Fresh rings for poseCloth to write into (made once per sock). */
export function createClothRings(count = clothRingCount()) {
  const rings = [];
  for (let i = 0; i < count; i++) {
    rings.push({ s: 0, band: 0, cx: 0, cy: 0, cz: 0, tx: 1, ty: 0, nx: 0, ny: 1, a: 0, b: 0, wrinkle: 0, fill: 0 });
  }
  return rings;
}

/** The sock's radius where it is round, at sM along it from the mouth: the cone from the hoop to the tail. */
export function radiusAt(sM) {
  const share = clamp01(sM / WINDSOCK.lengthM);
  return WINDSOCK.mouthRadiusM + (WINDSOCK.tailRadiusM - WINDSOCK.mouthRadiusM) * share;
}

/** How full of wind the cloth is at sM from the mouth, 0 limp .. 1 full: it fills from the mouth outward, all by 15 kt. */
export function fillAt(sM, speedKt) {
  const reachM = Math.pow(clamp01(speedKt / FULL_KT), CLOTH.fillPower) * (WINDSOCK.lengthM + CLOTH.fillSpanM);
  return smoothstep((reachM - sM) / CLOTH.fillSpanM);
}

/** How far below the horizontal the filled cloth points: a little in a light wind, none in a full one. */
export function filledDroopRad(speedKt) {
  const short = 1 - clamp01(speedKt / FULL_KT);
  return CLOTH.lightDroopDeg * RAD_PER_DEG * short * Math.sqrt(short);
}

/** How round the cloth is at sM (1 round .. 0 flat): the hoop holds the mouth round, the wind the filled part. */
function opennessAt(sM, fill) {
  const held = 1 - smoothstep(sM / CLOTH.holdM);
  return Math.max(fill, held);
}

/** Sideways sway of the cloth at sM (m): a wave running to the tail, growing toward it and with the wind. */
export function swayAt(sM, speedKt, timeS) {
  const share = sM / WINDSOCK.lengthM;
  const blown = clamp01(speedKt / FULL_KT);
  const amplitude = CLOTH.swayM * share * share * (CLOTH.calmSwayShare + (1 - CLOTH.calmSwayShare) * blown);
  const phase = timeS * CLOTH.swayPerS - (2 * Math.PI * sM) / CLOTH.swayWaveM;
  return amplitude * Math.sin(phase);
}

/** Writes ring i's frame, centre and size from the lower seam point (dx, dy), the frame angle phi and a, b. */
function setRing(ring, i, sM, phi, dx, dy, a, b, fill, sway) {
  ring.s = sM;
  ring.band = Math.min(WINDSOCK.segments - 1, Math.floor(i / CLOTH.ringsPerBand));
  ring.tx = Math.cos(phi);
  ring.ty = -Math.sin(phi);
  ring.nx = Math.sin(phi);
  ring.ny = Math.cos(phi);
  ring.a = a;
  ring.b = b;
  ring.cx = dx + a * ring.nx;
  ring.cy = dy + a * ring.ny;
  ring.cz = sway;
  ring.fill = fill;
  ring.wrinkle = CLOTH.wrinkleShare * (1 - opennessAt(sM, fill));
}

/** The next ring's half height (along N): toward how flat the cloth there wants to be, flattening no faster than collapsePerM. */
function nextHalfHeight(a, sM, open, stepM) {
  const want = radiusAt(sM) * (CLOTH.limpThickShare + (1 - CLOTH.limpThickShare) * open);
  return Math.max(want, a - CLOTH.collapsePerM * stepM);
}

/**
 * How far (radians) the cloth turns over one step of stepM toward the angle it wants: a share of the way, never
 * tighter than maxBendPerM, nor than a tube of half height midA can bend without its inner side folding back.
 */
function turnOver(phi, wantPhi, midA, stepM, share) {
  const limit = Math.min(CLOTH.maxBendPerM * stepM, (stepM * (1 - CLOTH.seamSlipShare)) / (2 * midA));
  return Math.max(-limit, Math.min(limit, (wantPhi - phi) * share));
}

/**
 * How far the lower seam runs on along the cloth over a step: where the cloth is limp, what the upper seam's length
 * leaves (it does not stretch; flattening, `across`, and turning use it up); where the wind fills it, the whole step,
 * so a full sock is as long as its cloth. Never less than seamSlipShare of the step: it bunches, it never runs back.
 */
function lowerSeamRun(across, midA, turn, fill, stepM) {
  const limpAcross = across * (1 - fill);
  const along = Math.sqrt(Math.max(0, stepM * stepM - limpAcross * limpAcross)) - 2 * midA * turn;
  return Math.max(CLOTH.seamSlipShare * stepM, along);
}

/**
 * poseCloth(speedKt, timeS, rings) -> rings: lays the cloth out for a wind of speedKt (the sock's own swing is the
 * caller's) at time timeS (the sway), into rings from createClothRings. Ring 0 is the hoop: round, upright, at the
 * origin. Walks the lower seam from the hoop's bottom rim to the tail, each ring turned from the last toward where its
 * cloth wants to point (down when limp, nearly level when full) no faster than the cloth can bend; each ring's centre
 * is its half height above the lower seam.
 */
export function poseCloth(speedKt, timeS, rings) {
  const stepM = WINDSOCK.lengthM / (rings.length - 1);
  const turnShare = 1 - Math.exp(-CLOTH.settlePerM * stepM);
  const filledPhi = filledDroopRad(speedKt);
  const hangPhi = CLOTH.hangDeg * RAD_PER_DEG;
  let phi = 0;
  let a = WINDSOCK.mouthRadiusM;
  let dx = 0;
  let dy = -WINDSOCK.mouthRadiusM;
  setRing(rings[0], 0, 0, phi, dx, dy, a, a, fillAt(0, speedKt), 0);
  for (let i = 1; i < rings.length; i++) {
    const sM = i * stepM;
    const fill = fillAt(sM, speedKt);
    const open = opennessAt(sM, fill);
    const nextA = nextHalfHeight(a, sM, open, stepM);
    const midA = (a + nextA) / 2;
    const turn = turnOver(phi, hangPhi * (1 - fill) + filledPhi * fill, midA, stepM, turnShare);
    const lift = (a - nextA) * fill; // filled cloth: the lower seam rises as the cone narrows, its axis stays straight
    const run = lowerSeamRun(lift + 2 * (nextA - a), midA, turn, fill, stepM);
    const midPhi = phi + turn / 2;
    dx += run * Math.cos(midPhi) + lift * Math.sin(midPhi);
    dy += -run * Math.sin(midPhi) + lift * Math.cos(midPhi);
    phi += turn;
    a = nextA;
    const b = radiusAt(sM) * (CLOTH.limpWidthShare + (1 - CLOTH.limpWidthShare) * open);
    setRing(rings[i], i, sM, phi, dx, dy, a, b, fill, swayAt(sM, speedKt, timeS));
  }
  return rings;
}

/**
 * ringPoint(ring, angleRad, out) -> out { x, y, z }: the point of a ring at angle angleRad round it (0 on the
 * upper side, along N; pi/2 on the +z side). Limp cloth falls in soft folds: its outline ripples with `wrinkle`.
 */
export function ringPoint(ring, angleRad, out) {
  const fold = 1 + ring.wrinkle * Math.cos(CLOTH.folds * angleRad + ring.s * CLOTH.foldTwistPerM);
  const up = ring.a * Math.cos(angleRad) * fold;
  const side = ring.b * Math.sin(angleRad) * fold;
  out.x = ring.cx + up * ring.nx;
  out.y = ring.cy + up * ring.ny;
  out.z = ring.cz + side;
  return out;
}
