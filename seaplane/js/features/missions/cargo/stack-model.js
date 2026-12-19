// The load as pieces and where they stand on a dock: what each kind of piece is (its size, how it is carried), the
// pallet the dock hands stack them on, where that pallet stands on each kind of deck (deck-model.js: a cabin dock,
// the home pontoon, an outpost pier), the places on it (one row, layer on layer), where somebody stands to lift a
// piece off or set it down, and where the hands stand about when they have nothing to carry. Pure.

/**
 * The kinds of piece (m): width across the carrier's body (what the palms hold), height, depth along the way they
 * face; round: a drum or a bottle standing on end (width is its diameter). Every piece fits a cabin door.
 */
export const PIECES = Object.freeze({
  crate: Object.freeze({ widthM: 0.32, heightM: 0.3, depthM: 0.44 }),
  carton: Object.freeze({ widthM: 0.32, heightM: 0.28, depthM: 0.4 }),
  sack: Object.freeze({ widthM: 0.34, heightM: 0.22, depthM: 0.56 }),
  keg: Object.freeze({ widthM: 0.32, heightM: 0.44, depthM: 0.32, round: true }),
  bottle: Object.freeze({ widthM: 0.3, heightM: 0.56, depthM: 0.3, round: true }),
  case: Object.freeze({ widthM: 0.3, heightM: 0.24, depthM: 0.5 }),
  cooler: Object.freeze({ widthM: 0.34, heightM: 0.32, depthM: 0.5 }),
  bundle: Object.freeze({ widthM: 0.32, heightM: 0.18, depthM: 0.86 }),
});

/** The kind used for anything unknown. */
export const DEFAULT_KIND = 'crate';

/** At least and at most this many pieces in a load. */
export const PIECES_MIN = 3;
export const PIECES_MAX = 10;

/**
 * The pallet (m): this high, the pieces this far apart in a row (beyond their widths), its depth this much more than
 * the deepest piece's, at most this many pieces in a row.
 */
export const PALLET = Object.freeze({ heightM: 0.13, gapM: 0.05, marginM: 0.06, rowMax: 4, rowMaxTall: 5, stackTopM: 1.25 });

/**
 * Where the pallet stands on each kind of deck, in the deck's own axes (deck-model.js; +z toward the shore; home:
 * the berth's axes), turned by yaw so that its front (its own +z) faces the way the hands come from; and where the
 * four hands (crew-model.js HAND: stack, float, middle, edge) stand about when idle, each toward his part of the chain
 * (the stack hand by the pallet, the edge and float hands toward the berth). Each is clear of what stands on that deck (its clutter, the windsock, the walk to
 * the shore, the places survivors wait and stand) and of the edge where a float comes alongside.
 *   cabin: on the head's -x half, shoreward, its front toward the water (the walk comes onto the head in its middle).
 *   cabinEnd: a cabin dock whose walk comes onto the head at its -x end (an L-shaped pier, deck-model.js entry): on
 *     the +x half, between the middle and the crates.
 *   home: on the pontoon ahead of the berth, its front toward the aircraft's side.
 *   pier: on the outpost pier between the crates and the shed, its front toward the pier's middle.
 */
export const PALLET_SPOTS = Object.freeze({
  cabin: Object.freeze({ x: -2.3, z: 0.86, yaw: Math.PI, rest: Object.freeze([[-0.95, 0.3], [-3.7, -0.45], [-1.75, -0.2], [0.25, -0.1]]) }),
  cabinEnd: Object.freeze({ x: 1.4, z: 0.86, yaw: Math.PI, rest: Object.freeze([[-0.05, 0.3], [-2.3, -0.45], [0.75, -0.25], [2.2, 0.0]]) }),
  home: Object.freeze({ x: -4.72, z: -2.3, yaw: Math.PI / 2, rest: Object.freeze([[-4.3, -4.1], [-4.6, 1.6], [-4.0, -0.6], [-4.3, 0.6]]) }),
  pier: Object.freeze({ x: 0.74, z: -5.6, yaw: -Math.PI / 2, rest: Object.freeze([[-0.45, -4.4], [-0.5, -6.6], [0.5, -3.6], [-0.6, -5.5]]) }),
});

/** How many pieces a load of `kg` comes in: about one for every `kgPerPiece`, PIECES_MIN to PIECES_MAX. */
export function pieceCount(kg, kgPerPiece) {
  if (!(kg > 0)) return 0;
  return Math.max(PIECES_MIN, Math.min(PIECES_MAX, Math.round(kg / kgPerPiece)));
}

/** The kind of piece `index` of a load whose kinds are `kinds` (taken in turn; unknown ones are crates). */
export function kindOf(kinds, index) {
  const kind = kinds && kinds.length ? kinds[index % kinds.length] : DEFAULT_KIND;
  return PIECES[kind] ? kind : DEFAULT_KIND;
}

/** A cabin dock's walk comes onto its head this far or further toward its -x end (an L-shaped pier) (m). */
const END_ENTRY_M = 2;

/** The pallet's spot on a deck (deck-model.js) by its shape, and on a cabin dock by where its walk comes onto the head. */
export function palletSpot(deck) {
  if (deck.shape === 'cabin' && deck.entry && deck.entry.x < -END_ENTRY_M) return PALLET_SPOTS.cabinEnd;
  return PALLET_SPOTS[deck.shape] || PALLET_SPOTS.cabin;
}

/** A pallet cell is covered by a circle this much wider than half its diagonal (m). */
const PALLET_CLUTTER_MARGIN_M = 0.05;

/**
 * The pallet as what stands on the deck (deck-model.js clutter: [x, z, radius] in the deck's axes): circles along it,
 * each over a share of it no longer than about 0.7 m, for the walks that go round it.
 */
export function palletClutter(spot, size) {
  const count = Math.max(1, Math.ceil(size.widthM / 0.7));
  const cell = size.widthM / count;
  const radius = Math.hypot(cell, size.depthM) / 2 + PALLET_CLUTTER_MARGIN_M;
  const out = [];
  const at = { x: 0, z: 0 };
  for (let k = 0; k < count; k++) {
    palletToDeck(spot, -size.widthM / 2 + cell * (k + 0.5), 0, at);
    out.push([at.x, at.z, radius]);
  }
  return out;
}

/**
 * How many pieces stand in a row on the pallet: 3 up to 6 pieces, then 4; more when the pieces are so tall that
 * a column of them would stand higher than PALLET.stackTopM (a hand reaches the top piece with the arms up).
 */
export function rowLength(count, kinds) {
  if (count <= 3) return Math.max(1, count);
  const row = count <= 6 ? 3 : PALLET.rowMax;
  const layers = Math.max(1, Math.floor(PALLET.stackTopM / tallest(count, kinds)));
  return Math.min(Math.max(row, Math.ceil(count / layers)), Math.max(row, PALLET.rowMaxTall));
}

/** The tallest piece of a load (m). */
function tallest(count, kinds) {
  let top = 0;
  for (let i = 0; i < count; i++) top = Math.max(top, PIECES[kindOf(kinds, i)].heightM);
  return top;
}

/**
 * The places of `count` pieces of `kinds` on the pallet, in the pallet's own axes (origin: the middle of its top;
 * +z its front): [{ kind, x, y (the piece's bottom above the pallet's top), z, widthM, heightM, depthM }], the
 * bottom layer from left to right first. The last place is the top of the stack (what is lifted off first).
 */
export function stackSlots(count, kinds) {
  const row = rowLength(count, kinds);
  const pitch = slotPitch(count, kinds);
  const heights = new Array(row).fill(0);
  const slots = [];
  for (let i = 0; i < count; i++) {
    const kind = kindOf(kinds, i);
    const piece = PIECES[kind];
    const column = i % row;
    slots.push({ kind, x: (column - (row - 1) / 2) * pitch, y: heights[column], z: 0, widthM: piece.widthM, heightM: piece.heightM, depthM: piece.depthM });
    heights[column] += piece.heightM;
  }
  return slots;
}

/** The distance between two pieces' middles in a row (m): the widest piece and a gap. */
function slotPitch(count, kinds) {
  let widest = 0;
  for (let i = 0; i < Math.min(count, PIECES_MAX); i++) widest = Math.max(widest, PIECES[kindOf(kinds, i)].widthM);
  return widest + PALLET.gapM;
}

/** The pallet's size for a load (m): { widthM (along its own x), depthM, heightM }. */
export function palletSize(count, kinds) {
  const row = rowLength(count, kinds);
  let deepest = 0;
  for (let i = 0; i < count; i++) deepest = Math.max(deepest, PIECES[kindOf(kinds, i)].depthM);
  return { widthM: row * slotPitch(count, kinds) + PALLET.marginM, depthM: Math.min(deepest, 0.6) + PALLET.marginM * 2, heightM: PALLET.heightM };
}

/** A point of the pallet's own axes in the deck's axes: writes out.x, out.z (the same turn as journey-model toWorld). */
export function palletToDeck(spot, x, z, out) {
  const cos = Math.cos(spot.yaw);
  const sin = Math.sin(spot.yaw);
  out.x = spot.x + x * cos + z * sin;
  out.z = spot.z - x * sin + z * cos;
  return out;
}

/**
 * Where somebody stands to lift a piece off its place or set it down there: in front of the pallet, `reachM` from
 * the piece's middle (how far in front of them their hands are at the lift), in the deck's axes; out.yaw: the way
 * they face then, in the deck's axes (toward the pallet).
 */
export function liftSpot(spot, slot, reachM, out) {
  palletToDeck(spot, slot.x, slot.z + reachM, out);
  out.yaw = spot.yaw + Math.PI;
  return out;
}

/** Where hand `index` (0 to 3) stands about on a deck when there is nothing to carry, in the deck's axes. */
export function restSpot(deck, index) {
  const spots = palletSpot(deck).rest;
  const rest = spots[Math.min(spots.length - 1, Math.max(0, index))];
  return { x: rest[0], z: rest[1] };
}
