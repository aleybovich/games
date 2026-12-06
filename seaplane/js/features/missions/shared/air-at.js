// The air's velocity at a place other than the aircraft (for smoke and flares), through the wind service's
// sampleAt: sim.env.wind is the sampler for the aircraft alone, and calling it at another place resets its
// terrain tracker every frame. Still air without the wind feature.

/** Writes the air's velocity (m/s) at point { x, y, z } into out { x, y, z } and returns out. */
export function airAt(sim, point, out) {
  const wind = sim.service('wind');
  if (!wind || !wind.sampleAt) {
    out.x = 0;
    out.y = 0;
    out.z = 0;
    return out;
  }
  return wind.sampleAt(point, out);
}
