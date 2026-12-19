// A line made fast to a dock while people or freight go between a float and the deck: the aircraft stays alongside,
// whatever the wind, the waves or the current (sim.aircraft.moor, ARCHITECTURE 4.5: the core holds it there and lets
// the line go as soon as the pilot opens the throttle, or when the aircraft is put somewhere else). Or a line thrown
// from the dock to an aircraft lying a few metres off that the pilot cannot bring in (draw-in-model.js): made fast at
// the place by the fenders, the core draws the aircraft in there (at the line's pullMs) and holds it. Wiring.

/** The line is taken up over this long (s): the aircraft comes to rest where it lies, and is held there after. */
export const MOOR_TAKE_UP_S = 1.2;

/** The throttle at or below this is idle (as the core's SeaplaneApi.MOOR.letGoThrottle, js/api/aircraft.js). */
const IDLE_THROTTLE = 0.05;

/**
 * createMooring(sim) -> { set(wanted, timeS, drawTo), moored(), drawn(), release() }. set(true) makes the line fast
 * where the aircraft lies; while the pilot holds the throttle open the core keeps it let go, and it is made fast again
 * where the aircraft then lies once the throttle is back at idle (wanted: still alongside and at work). drawTo: a
 * mooring to draw the aircraft in to ({ x, z, headingDeg, pullMs }, draw-in-model.js drawInTarget), or null: the line
 * is made fast there instead (taking over its own line made fast where the aircraft lay), and kept there while it is
 * wanted or drawn in. set(false) with no drawTo, and release(), let it go. moored(): the line is on; drawn(): it is a
 * line that drew the aircraft in.
 */
export function createMooring(sim) {
  let line = null;
  let madeFastS = 0;
  let letGo = false;
  let drawn = false;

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
    drawn = false;
  }

  function makeFast(at, timeS, isDrawn) {
    line = at;
    drawn = isDrawn;
    madeFastS = timeS;
    sim.aircraft.moor = line;
  }

  function set(wanted, timeS, drawTo = null) {
    if (!wanted && !drawTo) {
      release();
      return;
    }
    if (line && sim.aircraft.moor !== line) {
      line = null; // the pilot opened the throttle, or the aircraft was put elsewhere
      drawn = false;
      letGo = true;
    }
    // let go by the pilot's throttle: made fast again once it is back at idle (still wanted: alongside, at work)
    if (letGo && !(sim.plane.throttle > IDLE_THROTTLE)) letGo = false;
    if (letGo) return;
    // a line from the dock: made fast by the fenders (in place of its own line where the aircraft lay), never over
    // somebody else's line
    if (drawTo && !drawn && (line || !sim.aircraft.moor)) {
      makeFast({ x: drawTo.x, z: drawTo.z, headingDeg: drawTo.headingDeg, pullMs: drawTo.pullMs }, timeS, true);
      return;
    }
    if (sim.aircraft.moor) {
      if (line && !drawn && timeS - madeFastS < MOOR_TAKE_UP_S) lie(line);
      return;
    }
    makeFast(lie({ x: 0, z: 0, headingDeg: 0 }), timeS, false);
  }

  return { set, moored: () => Boolean(line) && sim.aircraft.moor === line, drawn: () => drawn && Boolean(line) && sim.aircraft.moor === line, release };
}
