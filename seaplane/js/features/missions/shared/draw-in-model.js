// A line from the dock: somebody waits on a deck for a float (the mechanic, passengers, dock hands, survivors) and the
// aircraft has come to rest a few metres off it, where the pilot cannot bring it in: the engine will not start (a
// fuel leak on the water) or is held stopped for the work. Then they throw a line and draw the aircraft in to the
// fenders, slowly, as people would (the core holds it on sim.aircraft.moor, ARCHITECTURE 4.5, at most PULL_MS), and
// get on with the work. Too far off for a line, it says so (the pilot is pointed to another way out). Pure.
import { RESCUE } from '../config.js';
import { nearestGap, pierWorld } from '../rescue/pier-model.js';

export const DRAW_IN = Object.freeze({
  /** a line reaches a float this far from the deck's edge (m, from the float's middle line, as landingPlan's gap) */
  REACH_M: 6,
  /** drawn in until the float's middle line lies this far from the deck's edge (m): its side against the fenders */
  TO_GAP_M: 0.65,
  /**
   * the line's pullMs (m/s; sim.aircraft.moor): against the water's drag on the floats the aircraft then comes in at
   * about 0.4 m/s (measured in the game: 0.25 with 0.4 here), people hauling a two-tonne aircraft in by hand
   */
  PULL_MS: 0.65,
  /** the line flies across for this long before it is taken up (s; the skiff's line, rescue/line-model.js, is 0.9) */
  THROW_S: 0.9,
});

/**
 * What the line from the dock is doing: nothing; wanted, the one who throws it on the way to the edge ('coming');
 * drawing the aircraft in; or it would be, but the float is too far.
 */
export const LINE = Object.freeze({ NONE: 'none', COMING: 'coming', DRAWING: 'drawing', TOO_FAR: 'tooFar' });

/**
 * The line's state for somebody waiting at a deck. ask: { waiting (they wait for a float to lie against the deck, or
 * are on the float with the deck out of reach), cannotTaxi (the pilot cannot move the aircraft: the engine is off and
 * will not start, or is held stopped), gapM (the nearest float's middle line to the deck's edge), speedMs (the
 * aircraft over the water), afloat }. -> LINE. Within a step of the deck (STEP_REACH_M) nothing is needed: the
 * float is alongside (people-model.js comeAlongside). Moving no slower than the alongside rule's BERTH_PLANE_MAX_MS
 * the line is not thrown (nobody throws a line to an aircraft going by).
 */
export function decideLine(ask, cfg = RESCUE) {
  if (!ask.waiting || !ask.cannotTaxi || !ask.afloat || !(ask.gapM > cfg.STEP_REACH_M)) return LINE.NONE;
  if (ask.gapM > DRAW_IN.REACH_M) return LINE.TOO_FAR;
  return ask.speedMs < cfg.BERTH_PLANE_MAX_MS ? LINE.DRAWING : LINE.NONE;
}

const FLOAT = { x: 0, z: 0 };
const DECK = { x: 0, z: 0 };

/** A point of the aircraft's own axes in the world (craft: { x, z, yaw }, its nose along its own -z). */
function craftWorld(craft, x, z, out) {
  const cos = Math.cos(craft.yaw);
  const sin = Math.sin(craft.yaw);
  out.x = craft.x + x * cos + z * sin;
  out.z = craft.z - x * sin + z * cos;
  return out;
}

/** The gap the line draws the float's middle line in to: TO_GAP_M for the standard float, a wider float's that much more. */
export function drawnInGapM(cfg = RESCUE) {
  return DRAW_IN.TO_GAP_M + (cfg.FLOAT_WIDER_M || 0);
}

/**
 * Where the line draws the aircraft to: moved straight toward the deck (no turn), along the way from the float's
 * nearest spot to the deck's nearest point, until that gap is drawnInGapM(cfg). No spot of either float then comes nearer the
 * deck than that (each moved at most as far as the gap closed), so it ends with a float against the deck, clear
 * of the boards. near: nearestGap's answer for this craft. Writes out { x, z, headingDeg, pullMs } (a mooring for
 * sim.aircraft.moor) and returns it.
 */
export function drawInTarget(pier, craft, near, out, cfg = RESCUE) {
  craftWorld(craft, near.side * cfg.FLOAT_X_M, near.floatZ, FLOAT);
  pierWorld(pier, near.deckX, near.deckZ, DECK);
  const dx = DECK.x - FLOAT.x;
  const dz = DECK.z - FLOAT.z;
  const gap = Math.hypot(dx, dz);
  const move = gap > 1e-6 ? Math.max(0, gap - drawnInGapM(cfg)) / gap : 0;
  out.x = craft.x + dx * move;
  out.z = craft.z + dz * move;
  out.headingDeg = ((-craft.yaw * 180 / Math.PI) % 360 + 360) % 360;
  out.pullMs = DRAW_IN.PULL_MS;
  return out;
}

const NEAREST = { gapM: Infinity, side: 1, floatZ: 0, deckX: 0, deckZ: 0 };

/**
 * The line for a party of people-model.js at a deck, after a step of its time (party.craft, craftSpeed, craftSlow,
 * pier). waiting, cannotTaxi: as decideLine's; ready: the one who throws it stands at the edge (left out: yes; until
 * then the line is COMING). Writes party.line (LINE) and, while it draws the aircraft in, the mooring to draw it to
 * (party.lineTo, drawInTarget's) and where the line is made fast on the deck (party.lineAt: { x, z } in the dock's own
 * axes, side: the float it goes to, floatZ). -> party.lineTo while drawing, else null.
 */
export function lineForParty(party, waiting, cannotTaxi, ready = true) {
  const cfg = party.cfg;
  if (!party.pier || !party.craftThere) {
    party.line = LINE.NONE;
    return null;
  }
  const near = nearestGap(party.pier, party.craft, NEAREST, cfg);
  const was = party.line;
  party.line = decideLine({ waiting, cannotTaxi, gapM: near.gapM, speedMs: party.craftSpeed, afloat: party.craftSlow }, cfg);
  if (party.line === LINE.DRAWING && !ready) party.line = LINE.COMING;
  if (party.line !== LINE.DRAWING) return null;
  party.lineTo = drawInTarget(party.pier, party.craft, near, party.lineTo || {}, cfg);
  // where it is made fast on the deck, and to which float: once, as it is thrown (it does not slide along the deck)
  if (was !== LINE.DRAWING || !party.lineAt) {
    const at = party.lineAt || (party.lineAt = { x: 0, z: 0, side: 1, floatZ: 0 });
    at.x = near.deckX;
    at.z = near.deckZ;
    at.side = near.side;
    at.floatZ = near.floatZ;
  }
  return party.lineTo;
}
