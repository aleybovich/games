// Search and rescue: where the people of the party wait. On the dry beach in front of their camp, side by side at
// the water's edge, or standing in the skiff; where the aircraft is asked to stop for a party on a beach; and the
// thwarts they sit on when the skiff is rowed over to it. Pure.
import { RESCUE } from '../config.js';
import { distance2d, headingVector } from '../shared/geometry.js';

/** They wait where the ground is this high (m): dry, a step from the water; found walking down from the camp in these steps (m). */
const STAND_HEIGHT_M = 0.3;
const STAND_STEP_M = 0.5;
/** Shoulder to shoulder along the beach, and one behind the other in the skiff (m). */
const BEACH_SPACING_M = 1.5;
const SKIFF_SPACING_M = 1.5;
const SKIFF_FORE_M = 0.2;
/** The skiff's two thwarts, metres along it from amidships (the bow is +): the rower's, and the passenger's aft of it. */
const ROWER_THWART_M = 0.58;
const PASSENGER_THWART_M = -0.96;

/** The spot on the beach in front of the camp, walking toward the water until the ground is low: { x, z }. */
export function beachSpot(heightAt, target, cfg = RESCUE) {
  const out = headingVector(target.seaward);
  let x = target.x;
  let z = target.z;
  for (let walked = 0; walked < cfg.CAMP_WATER_MAX_M && heightAt(x, z) > STAND_HEIGHT_M; walked += STAND_STEP_M) {
    x += out.x * STAND_STEP_M;
    z += out.z * STAND_STEP_M;
  }
  return { x, z };
}

/** Where `count` people wait, side by side along the water's edge: [{ x, z }]. */
export function shoreStands(heightAt, target, count, cfg = RESCUE) {
  const spot = beachSpot(heightAt, target, cfg);
  const out = headingVector(target.seaward);
  const stands = [];
  for (let i = 0; i < count; i++) {
    const across = (i - (count - 1) / 2) * BEACH_SPACING_M;
    stands.push({ x: spot.x - out.z * across, z: spot.z + out.x * across });
  }
  return stands;
}

/** The middle of the places people stand at: { x, z }. */
export function standsCentre(stands) {
  const sum = stands.reduce((acc, at) => ({ x: acc.x + at.x, z: acc.z + at.z }), { x: 0, z: 0 });
  return { x: sum.x / stands.length, z: sum.z / stands.length };
}

/** The water has to be this deep where the aircraft is asked to stop (m), looked for in these steps (m). */
const AFLOAT_DEPTH_M = 1.6;
const AFLOAT_STEP_M = 2;

/**
 * Where the aircraft is asked to stop for people on a beach: on the way from them to the planned pickup point in
 * the deep water, PICKUP_OFF_BEACH_M out (they swim that), or further where the water is still too shallow to
 * float there; never past the planned point. -> { x, z }
 */
export function pickupOffBeach(heightAt, people, pickup, cfg = RESCUE) {
  const away = distance2d(people, pickup);
  if (away <= cfg.PICKUP_OFF_BEACH_M) return { x: pickup.x, z: pickup.z };
  const along = { x: (pickup.x - people.x) / away, z: (pickup.z - people.z) / away };
  let outM = cfg.PICKUP_OFF_BEACH_M;
  while (outM < away && heightAt(people.x + along.x * outM, people.z + along.z * outM) > -AFLOAT_DEPTH_M) outM += AFLOAT_STEP_M;
  if (outM >= away) return { x: pickup.x, z: pickup.z };
  return { x: people.x + along.x * outM, z: people.z + along.z * outM };
}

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
