// The trail a moving vessel leaves on the water: a ring buffer of the points its stern
// passed and when. The view (wake-view.js) draws a ribbon through them.
// Pure, and allocation-free after createTrail.

/** A trail holding up to `capacity` points. */
export function createTrail(capacity) {
  return {
    capacity,
    count: 0,
    /** Slot of the newest point. */
    head: -1,
    x: new Float64Array(capacity),
    z: new Float64Array(capacity),
    /** Clock time (s) at which each point was left behind. */
    bornS: new Float64Array(capacity),
    /** Clock time (s) at which the vessel last moved fast enough to leave a wake. */
    lastMoveS: -Infinity,
  };
}

export function clearTrail(trail) {
  trail.count = 0;
  trail.head = -1;
  trail.lastMoveS = -Infinity;
}

/** Slot of the point `back` steps older than the newest (0 = newest). */
export function trailSlot(trail, back) {
  return (trail.head - back + trail.capacity * 2) % trail.capacity;
}

function pushPoint(trail, x, z, clockS) {
  trail.head = (trail.head + 1) % trail.capacity;
  trail.x[trail.head] = x;
  trail.z[trail.head] = z;
  trail.bornS[trail.head] = clockS;
  if (trail.count < trail.capacity) trail.count++;
}

/**
 * Notes that the stern of a moving vessel is at (x, z) now. A new point is kept once the
 * stern is spacingM away from the newest one. Returns true when a point was added.
 */
export function recordTrail(trail, x, z, clockS, spacingM) {
  trail.lastMoveS = clockS;
  if (trail.count > 0) {
    const dx = x - trail.x[trail.head];
    const dz = z - trail.z[trail.head];
    if (dx * dx + dz * dz < spacingM * spacingM) return false;
  }
  pushPoint(trail, x, z, clockS);
  return true;
}

/** Drops the points older than maxAgeS. */
export function expireTrail(trail, clockS, maxAgeS) {
  while (trail.count > 0 && clockS - trail.bornS[trailSlot(trail, trail.count - 1)] > maxAgeS) {
    trail.count--;
  }
}

/**
 * Fills the trail as if the vessel had been running straight at speedMps toward
 * (dirX, dirZ) (a unit vector) for a while, so a vessel that has just appeared already has
 * a wake behind its stern at (x, z).
 */
export function seedTrail(trail, x, z, dirX, dirZ, speedMps, clockS, spacingM, maxAgeS) {
  clearTrail(trail);
  if (speedMps <= 0) return;
  const reachM = Math.min(speedMps * maxAgeS, spacingM * (trail.capacity - 1));
  const points = Math.floor(reachM / spacingM);
  for (let i = points; i >= 1; i--) {
    const backM = i * spacingM;
    pushPoint(trail, x - dirX * backM, z - dirZ * backM, clockS - backM / speedMps);
  }
  trail.lastMoveS = clockS;
}
