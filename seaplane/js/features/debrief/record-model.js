// The last seconds of the flight, a few samples a second, in a ring of preallocated samples (nothing is
// allocated while recording). Pure: no DOM, no BABYLON, no sim.
//
// A sample (units in the names; angles in degrees, nose-up and right wing down positive):
//   t           simulation time, s
//   iasKt       airspeed          gsKt      ground speed           vsFpm   vertical speed, up positive
//   pitchDeg    nose attitude     bankDeg   bank
//   aglFt       height of the floats above the ground or water below
//   groundM     ground height below (0 over the sea)                  altM    height of the floats above the sea
//   flaps       selected notch 0/1/2   throttle 0..1   rpm 0..1
//   stall       stall warning     onWater   floats in the water     engineOn  engine running
//   massKg      all-up mass       headwindKt  wind component against the heading (negative: tailwind)
//   driftKt     sideways speed over the ground or water (positive: to the right)

/** A sample with every field at rest. */
export function createSample() {
  return {
    t: 0, iasKt: 0, gsKt: 0, vsFpm: 0, pitchDeg: 0, bankDeg: 0, aglFt: 0, groundM: 0, altM: 0,
    flaps: 0, throttle: 0, rpm: 0, stall: false, onWater: false, engineOn: true, massKg: 0, headwindKt: 0, driftKt: 0,
  };
}

/** Copies every field of one sample into another. */
export function copySample(from, to) {
  for (const key in to) to[key] = from[key];
  return to;
}

/**
 * A ring of `capacity` samples, oldest first.
 *   size()          samples held
 *   at(i)           the i-th oldest (0 .. size-1): the stored object, read it, do not keep it
 *   newest()        the newest sample or null
 *   next()          the slot to fill for a new sample (the oldest is reused once the ring is full)
 *   dropAfter(t)    forgets the samples newer than t (a rewind)
 *   clear()         forgets everything
 *   toArray()       copies of the samples, oldest first (allocates: for the analysis, not per frame)
 */
export function createFlightRecord(capacity) {
  const slots = [];
  for (let i = 0; i < capacity; i++) slots.push(createSample());
  let start = 0;
  let count = 0;

  function at(i) {
    return slots[(start + i) % capacity];
  }

  function next() {
    if (count < capacity) {
      count++;
      return at(count - 1);
    }
    const slot = slots[start];
    start = (start + 1) % capacity;
    return slot;
  }

  function newest() {
    return count > 0 ? at(count - 1) : null;
  }

  function dropAfter(timeS) {
    while (count > 0 && at(count - 1).t > timeS) count--;
  }

  function clear() {
    start = 0;
    count = 0;
  }

  function toArray() {
    const list = [];
    for (let i = 0; i < count; i++) list.push(copySample(at(i), createSample()));
    return list;
  }

  return { capacity, size: () => count, at, next, newest, dropAfter, clear, toArray };
}

/** True when a sample is due: none yet, or everySeconds have passed since the newest (with slack eps). */
export function sampleDue(record, timeS, everySeconds, eps) {
  const last = record.newest();
  return !last || timeS - last.t >= everySeconds - eps;
}
