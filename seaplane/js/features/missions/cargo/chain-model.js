// Where the dock hands stand in their chain (crew-model.js): the way across the deck from the front of the pallet to
// the edge where the float lies, and on it the places where a piece goes from one pair of hands to the next. The stack
// hand lifts at the pallet, the middle hand stands a pass on, the edge hand at the edge over the float hand. Where the
// way is longer than two passes, the stack hand and the middle hand each carry a piece half the rest of the way (a few
// steps at a cabin dock or the home pontoon) and walk back for the next, so the pieces flow on with short carries.
// A pass is made at most PASS_M apart. Everything is in the deck's own axes (deck-model.js). Pure.

/** Two hands are this far apart at most for a piece to go from one to the other without a stretch (m, their middles). */
export const PASS_M = 1.4;

/** The length of a line of corners [x0, z0, x1, z1, ...] (m). */
export function wayLength(corners) {
  let total = 0;
  for (let i = 0; i + 3 < corners.length; i += 2) total += Math.hypot(corners[i + 2] - corners[i], corners[i + 3] - corners[i + 1]);
  return total;
}

/** The point `distance` along a line of corners: writes out.x, out.z and returns out (clamped to its ends). */
export function wayPoint(corners, distance, out) {
  let left = Math.max(0, distance);
  for (let i = 0; i + 3 < corners.length; i += 2) {
    const length = Math.hypot(corners[i + 2] - corners[i], corners[i + 3] - corners[i + 1]);
    if (left <= length || i + 4 >= corners.length) {
      const share = length > 0 ? Math.min(1, left / length) : 1;
      out.x = corners[i] + (corners[i + 2] - corners[i]) * share;
      out.z = corners[i + 1] + (corners[i + 3] - corners[i + 1]) * share;
      return out;
    }
    left -= length;
  }
  out.x = corners[0];
  out.z = corners[1];
  return out;
}

/**
 * The chain along a way (corners from the pallet's front to the edge; walkWay as pier-model.js deckWalk / clearWalk
 * give it): writes into `out` { lengthM, stackM (where the stack hand hands a piece on, m along the way: 0 at the
 * pallet), takeM (where the middle hand takes it), giveM (where he hands it to the edge hand), and the points stack,
 * take, give (deck axes) } and returns it. Loading the pieces go along the way; unloading back along it. On a way two
 * passes long or less the middle hand stands still in its middle (take = give) and the stack hand at the pallet.
 */
export function chainAlong(corners, out) {
  const lengthM = wayLength(corners);
  const rest = Math.max(0, lengthM - 2 * PASS_M);
  let stackM = rest / 2;
  let takeM = stackM + PASS_M;
  let giveM = lengthM - PASS_M;
  if (rest === 0) {
    stackM = 0;
    takeM = lengthM / 2;
    giveM = takeM;
  }
  out.lengthM = lengthM;
  out.stackM = stackM;
  out.takeM = takeM;
  out.giveM = giveM;
  wayPoint(corners, stackM, out.stack);
  wayPoint(corners, takeM, out.take);
  wayPoint(corners, giveM, out.give);
  return out;
}

/** A chain to write into (chainAlong). */
export function createChain() {
  return { lengthM: 0, stackM: 0, takeM: 0, giveM: 0, stack: { x: 0, z: 0 }, take: { x: 0, z: 0 }, give: { x: 0, z: 0 } };
}
