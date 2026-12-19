// The line from the dock drawn: thrown from the hand that holds it (or from where it is made fast on the deck) to the
// float's nearer cleat (it flies across on an arc first), hanging a little while it draws the aircraft in and holds it
// there. The rope of the skiff (rescue/line-view.js, rescue/line-model.js linePoints) in a dock line's orange. THREE
// only (global THREE).
import { RESCUE } from '../config.js';
import { toWorld } from '../rescue/journey-model.js';
import { cleatPoint, linePoints } from '../rescue/line-model.js';
import { createLine } from '../rescue/line-view.js';
import { DRAW_IN } from './draw-in-model.js';

const POINTS = 12;
/** The line is made fast this high above the deck (m): a cleat or a bollard's top. */
const DECK_UP_M = 0.12;
/** It hangs this much (m per metre of its length) while it holds the aircraft: taut, not slack. */
const SAG_PER_M = 0.05;
/** A dock line of orange polypropylene: it reads against pale boards, a white float and the water. */
const DOCK_LINE_COLOR = 0xe2701e;

/** The hand at the end of a forearm (crowd-view.js hand / leftHand: its wrist this far down the forearm's own y, m). */
const HAND_M = -0.36;
let wrist = null; // a THREE.Vector3, made on first use

/** Where the hand of a figure's forearm (crowd-view.js leftHand(i)) is in the world: writes out { x, y, z }, returns it. */
export function handPoint(forearm, out) {
  if (!wrist) wrist = new THREE.Vector3();
  forearm.updateWorldMatrix(true, false);
  forearm.localToWorld(wrist.set(0, HAND_M, 0));
  out.x = wrist.x;
  out.y = wrist.y;
  out.z = wrist.z;
  return out;
}

/**
 * The hand of whoever throws the line from the deck (people-model.js lineThrower: the member, or null), for
 * createDockHold's view.lineHand: writes out and returns true, or false (nobody stands there holding it).
 */
export function throwerHand(crowd, member, out) {
  if (!member) return false;
  handPoint(crowd.leftHand(member.index), out);
  return true;
}

/**
 * createDockLineView(sim) -> { follow(party, on, timeS, hand), dispose() }. follow: draws the line of a party at a
 * deck (people-model.js; party.lineAt, draw-in-model.js lineForParty) while `on`, else hides it; from `hand` ({ x, y,
 * z }: somebody holds it) or from where it is made fast on the deck.
 */
export function createDockLineView(sim) {
  const rope = createLine(POINTS, DOCK_LINE_COLOR);
  const points = new Float32Array(POINTS * 3);
  const deck = { x: 0, y: 0, z: 0 };
  const fore = { x: 0, y: 0, z: 0 };
  const aft = { x: 0, y: 0, z: 0 };
  let thrownS = null;
  sim.world.track(rope.object);

  function cleatAt(party, side, astern, out) {
    const cfg = party.cfg || RESCUE;
    cleatPoint(party.craft, side, astern, out, cfg);
    const along = astern ? cfg.LINE_CLEAT_AFT_Z_M : cfg.LINE_CLEAT_FORE_Z_M;
    out.y = party.craft.y + party.craft.slope * along + cfg.LINE_CLEAT_UP_M;
    return out;
  }

  function follow(party, on, timeS, hand = null) {
    if (!on || !party || !party.lineAt) {
      rope.hide();
      thrownS = null;
      return;
    }
    if (thrownS === null) thrownS = timeS;
    const at = party.lineAt;
    if (hand) {
      deck.x = hand.x;
      deck.y = hand.y;
      deck.z = hand.z;
    } else {
      toWorld(party.dock, at.x, at.z, deck);
      deck.y = party.dock.y + DECK_UP_M;
    }
    cleatAt(party, at.side, false, fore);
    cleatAt(party, at.side, true, aft);
    const nearer = Math.hypot(fore.x - deck.x, fore.z - deck.z) <= Math.hypot(aft.x - deck.x, aft.z - deck.z) ? fore : aft;
    const lengthM = Math.hypot(nearer.x - deck.x, nearer.y - deck.y, nearer.z - deck.z);
    const reach = Math.min(1, Math.max(0, (timeS - thrownS) / DRAW_IN.THROW_S));
    const water = sim.world.waveAt((deck.x + nearer.x) / 2, (deck.z + nearer.z) / 2);
    rope.set(linePoints(deck, nearer, lengthM * SAG_PER_M, reach, water, POINTS, points));
  }

  function dispose() {
    if (rope.object.parent) rope.object.parent.remove(rope.object);
    rope.dispose();
  }

  return { follow, dispose };
}
