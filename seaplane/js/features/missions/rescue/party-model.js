// Where the people of a party are in their skiff: standing one behind the other while they wait, and the thwarts
// they sit on when it is rowed over to the aircraft. Pure.

/** One behind the other in the skiff (m). */
const SKIFF_SPACING_M = 1.5;
const SKIFF_FORE_M = 0.2;
/** The skiff's two thwarts, metres along it from amidships (the bow is +): the rower's, and the passenger's aft of it. */
const ROWER_THWART_M = 0.58;
const PASSENGER_THWART_M = -0.96;

/** Where person `index` of `count` stands in the skiff while they wait: metres along it from amidships (the bow is +). */
export function skiffStand(index, count) {
  return SKIFF_FORE_M + ((count - 1) / 2 - index) * SKIFF_SPACING_M;
}

/**
 * Where person `index` sits when the skiff is rowed: { along (m from amidships), faceAft }. The first takes the
 * oars, facing aft as a rower does; the others sit on the thwart aft of them, facing forward.
 */
export function skiffSeat(index) {
  return index === 0 ? { along: ROWER_THWART_M, faceAft: true } : { along: PASSENGER_THWART_M, faceAft: false };
}
