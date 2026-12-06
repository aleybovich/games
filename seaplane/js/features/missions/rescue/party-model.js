// Search and rescue: where the people of the party are. Where they stand while they wait (in the shallows off the
// camp's beach, or in the skiff) and the way each of them takes to the aircraft when it has stopped for them: down the
// beach, through the shallows, swimming the rest, up onto the float and in. Pure.
import { RESCUE } from '../config.js';
import { clamp, headingVector, lerp } from '../shared/geometry.js';

/**
 * They wait where the ground is this high (m; below 0: knee-deep in the shallows, as near the aircraft as they can
 * get on foot), found walking down from the camp in these steps (m).
 */
const STAND_HEIGHT_M = -0.3;
const STAND_LOWEST_M = -0.45;
const STAND_STEP_M = 1;
/** Shoulder to shoulder along the beach, and one behind the other in the skiff (m). */
const BEACH_SPACING_M = 1.7;
const SKIFF_SPACING_M = 1.5;
const SKIFF_FORE_M = 0.2;
/** Out of their depth (swimming) where the water is deeper than this (m); a swimmer's feet hang this deep. */
const WADE_DEPTH_M = 0.95;
const SWIM_FEET_M = 1.05;
/** The last of the way is the climb onto the float (share of the progress); they are gone over the very last. */
const CLIMB_FROM = 0.84;
const VANISH_FROM = 0.92;
/** The first of the way they drop from where they stood to the ground or the water (share of the progress). */
const DROP_UNTIL = 0.12;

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

/** Where `count` people wait, side by side along the waterline: [{ x, y, z }] (y: the ground under their feet). */
export function shoreStands(heightAt, target, count, cfg = RESCUE) {
  const spot = beachSpot(heightAt, target, cfg);
  const out = headingVector(target.seaward);
  const stands = [];
  for (let i = 0; i < count; i++) {
    const across = (i - (count - 1) / 2) * BEACH_SPACING_M;
    const x = spot.x - out.z * across;
    const z = spot.z + out.x * across;
    stands.push({ x, y: Math.max(STAND_LOWEST_M, heightAt(x, z)), z });
  }
  return stands;
}

/** Where person `index` of `count` stands in the skiff: metres along it from amidships (the bow is +). */
export function skiffStand(index, count) {
  return SKIFF_FORE_M + ((count - 1) / 2 - index) * SKIFF_SPACING_M;
}

/** Out of their depth here? groundY: the sea bed or the beach; waterY: the surface. */
export function isSwimming(groundY, waterY) {
  return groundY < waterY - WADE_DEPTH_M;
}

/** How high a figure's feet are on the way: on the ground, or hanging in the water when it is too deep to wade. */
export function feetHeight(groundY, waterY) {
  return isSwimming(groundY, waterY) ? waterY - SWIM_FEET_M : groundY;
}

function smooth(t) {
  return t * t * (3 - 2 * t);
}

/**
 * A person on the way to the aircraft, `progress` 0..1. from: { x, y, z } where they stood; door: { x, y, z } the
 * float they climb onto; feetY: feetHeight() where they are now. Writes out { x, z } first (so the caller can
 * read the ground there) with boardingStep, then the height and size with boardingRise.
 */
export function boardingStep(from, door, progress, out) {
  const along = smooth(clamp(progress, 0, 1));
  out.x = lerp(from.x, door.x, along);
  out.z = lerp(from.z, door.z, along);
  return out;
}

/** -> out.y (the feet) and out.scale (1, shrinking to 0 as they go in through the door). */
export function boardingRise(from, door, progress, feetY, out) {
  const drop = clamp(progress / DROP_UNTIL, 0, 1);
  const climb = smooth(clamp((progress - CLIMB_FROM) / (1 - CLIMB_FROM), 0, 1));
  out.y = lerp(lerp(from.y, feetY, drop), door.y, climb);
  out.scale = 1 - clamp((progress - VANISH_FROM) / (1 - VANISH_FROM), 0, 1);
  return out;
}
