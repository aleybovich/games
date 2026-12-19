// A line made fast to a dock while people or freight go between a float and the deck: the aircraft stays alongside,
// whatever the wind, the waves or the current (sim.aircraft.moor, ARCHITECTURE 4.5: the core holds it there and lets
// the line go as soon as the pilot opens the throttle, or when the aircraft is put somewhere else). Wiring.

/** The line is taken up over this long (s): the aircraft comes to rest where it lies, and is held there after. */
export const MOOR_TAKE_UP_S = 1.2;

/** The throttle at or below this is idle (as the core's SeaplaneApi.MOOR.letGoThrottle, js/api/aircraft.js). */
const IDLE_THROTTLE = 0.05;

/**
 * createMooring(sim) -> { set(wanted, timeS), moored(), release() }. set(true) makes the line fast where the aircraft
 * lies; while the pilot holds the throttle open the core keeps it let go, and it is made fast again where the aircraft
 * then lies once the throttle is back at idle (wanted: still alongside and at work). set(false) and release() let it
 * go. moored(): the line is on.
 */
export function createMooring(sim) {
  let line = null;
  let madeFastS = 0;
  let letGo = false;

  function lie(at) {
    const plane = sim.plane;
    at.x = plane.pos.x;
    at.z = plane.pos.z;
    at.headingDeg = plane.heading;
    return at;
  }

  function release() {
    if (line && sim.aircraft.moor === line) sim.aircraft.moor = null;
    line = null;
    letGo = false;
  }

  function set(wanted, timeS) {
    if (!wanted) {
      release();
      return;
    }
    if (line && sim.aircraft.moor !== line) {
      line = null; // the pilot opened the throttle, or the aircraft was put elsewhere
      letGo = true;
    }
    // let go by the pilot's throttle: made fast again once it is back at idle (still wanted: alongside, at work)
    if (letGo && !(sim.plane.throttle > IDLE_THROTTLE)) letGo = false;
    if (letGo || sim.aircraft.moor) {
      if (line && timeS - madeFastS < MOOR_TAKE_UP_S) lie(line);
      return;
    }
    line = lie({ x: 0, z: 0, headingDeg: 0 });
    madeFastS = timeS;
    sim.aircraft.moor = line;
  }

  return { set, moored: () => Boolean(line) && sim.aircraft.moor === line, release };
}
