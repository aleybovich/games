// How a hull sits on the swell: height from the water under its middle, bow, stern and sides,
// pitch and roll from the differences. View helper for boats and ferries (no allocation per call).
// Headings are radians clockwise from north; forward is (sin h, -cos h), starboard (cos h, sin h).

/** A reusable result: { y, pitch, roll } (pitch: bow up positive, roll: starboard up positive). */
export function createRider() {
  return { y: 0, pitch: 0, roll: 0 };
}

/**
 * Samples world.waveAt around a hull at (x, z) and writes height, pitch and roll into rider.
 * With onSwell false (far away, where nobody sees it) the hull sits level at sea level.
 */
export function rideSwell(rider, world, x, z, heading, halfLengthM, halfBeamM, onSwell) {
  if (!onSwell) {
    rider.y = 0;
    rider.pitch = 0;
    rider.roll = 0;
    return rider;
  }
  const aheadX = Math.sin(heading);
  const aheadZ = -Math.cos(heading);
  const bow = world.waveAt(x + aheadX * halfLengthM, z + aheadZ * halfLengthM);
  const stern = world.waveAt(x - aheadX * halfLengthM, z - aheadZ * halfLengthM);
  const starboard = world.waveAt(x - aheadZ * halfBeamM, z + aheadX * halfBeamM);
  const port = world.waveAt(x + aheadZ * halfBeamM, z - aheadX * halfBeamM);
  const middle = world.waveAt(x, z);
  rider.y = (bow + stern + starboard + port + middle) / 5;
  rider.pitch = Math.atan2(bow - stern, 2 * halfLengthM);
  rider.roll = Math.atan2(starboard - port, 2 * halfBeamM);
  return rider;
}
