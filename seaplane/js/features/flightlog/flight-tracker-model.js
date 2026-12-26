// Measures one flight from lift-off to its end: time in the air, distance over the ground and
// the highest point. Pure: no DOM, no BABYLON, no sim.

export function createFlightTracker() {
  let active = false;
  let durationS = 0;
  let distanceM = 0;
  let maxAltFt = 0;
  let lastX = 0;
  let lastZ = 0;

  /** Starts a flight at (x, z). alreadyAloftS: seconds flown before the start was noticed. */
  function start(x, z, alreadyAloftS) {
    active = true;
    durationS = alreadyAloftS > 0 ? alreadyAloftS : 0;
    distanceM = 0;
    maxAltFt = 0;
    lastX = x;
    lastZ = z;
  }

  function isActive() {
    return active;
  }

  /** Adds one frame: `seconds` flown, now at (x, z) and altFt. Allocates nothing. */
  function sample(seconds, x, z, altFt) {
    if (!active) return;
    durationS += seconds;
    distanceM += Math.hypot(x - lastX, z - lastZ);
    lastX = x;
    lastZ = z;
    if (altFt > maxAltFt) maxAltFt = altFt;
  }

  /** Ends the flight. outcome: 'landed' | 'crashed' | 'abandoned'. Returns its figures, or null when no flight was on. */
  function finish(outcome) {
    if (!active) return null;
    active = false;
    return { durationS, distanceM, maxAltFt, outcome };
  }

  return { start, isActive, sample, finish };
}
