// The docks of the world as decks people walk (pier-model.js): the dock below a shoreline cabin, the home pontoon
// and the outpost pier of sim.world.addDock. Each is { x, z, facing (its rotation.y: its own +z toward the shore),
// deckY (m above the sea; a floating deck: above the water it floats on, with floats: true) } with, for the cabin
// dock and the pontoon, its shape in its own axes (m): rects (the deck), clutter ([x, z, radius]: what stands on
// it), stands (where people end up), waits (where people wait to be picked up: at the water's edge, where a
// float comes alongside), start (where somebody who comes from the shore sets off), entry (a cabin dock: where its
// walk comes onto the head, js/core/cabin-sites.js dockWalk), and for a cabin dock with a walk in its record the way
// people walk up and down the pier (lane, laneY; ramp: a floating head's ramp from the pier down onto it). The
// numbers are the core's (js/core/dock-model.js, js/core/cabin-sites.js; checked against them in the unit tests). Pure.

function rect(x0, x1, z0, z1) {
  return Object.freeze({ x0, x1, z0, z1 });
}

/** The head of a cabin dock (9.6 m along the shore, 3 m deep, its middle the dock's origin) and the walk to the shore. */
const CABIN = Object.freeze({
  head: rect(-4.8, 4.8, -1.5, 1.5),
  walkHalfM: 0.9,
  /**
   * the two crates (0.7 m, and 0.55 m turned beside it) and the fuel drum at one end, the lamp behind them, the
   * windsock at the other end (js/core/dock-model.js addHeadCorner)
   */
  clutter: Object.freeze([[3.6, -0.25, 0.52], [2.9, -0.3, 0.42], [4.25, -0.7, 0.36], [4.45, 1.15, 0.3], [-4.35, 1.05, 0.3]]),
  stands: Object.freeze([{ x: -0.9, z: 0.75 }, { x: 0.5, z: 0.95 }, { x: 1.9, z: 0.7 }, { x: -2.3, z: 0.85 }].map(Object.freeze)),
  waits: Object.freeze([{ x: -0.6, z: -0.8 }, { x: 0.6, z: -0.7 }, { x: 1.8, z: -0.8 }, { x: -1.8, z: -0.7 }].map(Object.freeze)),
  /** somebody from the shore comes down the walk from this far up it at most (m from the head's shoreward edge) */
  startUpM: 5,
});

/** The home pontoon (home model space: the berth its origin, the aircraft's nose toward -z; the shore is not along +z here). */
const HOME = Object.freeze({
  deck: rect(-5.25, -2.25, -6.5, 8),
  deckM: 0.45,
  stands: Object.freeze([{ x: -4.1, z: 2.2 }, { x: -4.4, z: 3.6 }, { x: -4.0, z: 5.0 }, { x: -4.5, z: 6.3 }].map(Object.freeze)),
  waits: Object.freeze([{ x: -2.95, z: -0.4 }, { x: -3.05, z: 0.9 }, { x: -2.95, z: -1.7 }, { x: -3.05, z: 2.2 }].map(Object.freeze)),
  start: Object.freeze({ x: -4.4, z: 7.2 }),
});

/**
 * A floating head and its ramp (js/core/cabin-sites.js rampM, js/core/dock-model.js DOCK_LOOKS): the ramp leaves the
 * pier this far up the dock line from the head's shoreward edge and rests on the head this far in (the middle of its
 * landing plate, cabin-view.js addCabinFloat); the pier's landing where it leaves is this long; the head follows the
 * waves at its middle this much (dock-model.js home.bobScale, as the home pontoon).
 */
export const PONTOON = Object.freeze({ rampM: 4.2, onHeadM: 0.225, landingM: 2.4, bobScale: 0.85 });
/**
 * People walk a pier this far off its middle line (m): away from the edge where its props stand (the pier's -x edge
 * in the cabin's model space, js/core/dock-model.js addPierProps: they reach to 0.2 m off the middle), and on a
 * leg off the dock line (an L-shaped pier's run out to the head) toward the dock line, clear of the windsock corner.
 */
export const LANE_OFF_M = 0.35;
/** Off the pier's landing they come back to the middle of a ramp this far before it (m). */
const RAMP_LEAD_M = 0.8;

/** The outpost pier's deck is this high above the sea (m; sim.world.addDock). */
const PIER_DECK_M = 1.1;
/** On the outpost pier somebody from the shore sets off at the shed's door. */
const PIER_START = Object.freeze({ x: 0.3, z: 10.6 });

/** A world point of a dock in its own axes (+z toward the shore), its head's middle at x, z and turned by facing. */
function toDeck(x, z, facing, p) {
  const dx = p.x - x;
  const dz = p.z - z;
  const cos = Math.cos(facing);
  const sin = Math.sin(facing);
  return { x: dx * cos - dz * sin, z: dx * sin + dz * cos };
}

/**
 * The walk of the record (dockWalk: from the door down to the middle of the head, ARCHITECTURE 4.7) on the dock, in
 * the dock's axes: { rects (a rectangle of deck for each level leg on the pier, up to the head), entry (where the walk
 * comes onto the head), start (up the last leg, at most startUpM from the head) }. A floating head's walk is the head
 * alone (the pier above it stands higher): the start is where the ramp comes down onto it.
 */
function walkOnDock(site, facing) {
  const points = site.dockWalk.map(p => Object.assign(toDeck(site.dockX, site.dockZ, facing, p), { y: p.y }));
  const head = CABIN.head;
  const half = CABIN.walkHalfM;
  const onHead = p => p.z <= head.z1 + 1e-6 && p.x >= head.x0 - 1e-6 && p.x <= head.x1 + 1e-6;
  const e = Math.max(1, points.findIndex(onHead));
  const entry = { x: points[e].x, z: Math.min(head.z1, points[e].z) };
  const way = pierLane(points, e, site.deckFloats);
  if (site.deckFloats) {
    const top = points[e - 1];
    way.ramp = { x: top.x, footZ: head.z1 - PONTOON.onHeadM, topZ: top.z, topY: top.y };
    return Object.assign(way, { rects: [], entry, start: { x: entry.x, z: head.z1 - 0.4 } });
  }
  const rects = [];
  for (let i = 1; i <= e; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (Math.abs(a.y - site.deckY) > 1e-6 || Math.abs(b.y - site.deckY) > 1e-6) continue; // the porch, the steps
    const z0 = Math.max(head.z1, Math.min(a.z, b.z) - half);
    const z1 = Math.max(a.z, b.z) + half;
    if (z1 > z0) rects.push(rect(Math.min(a.x, b.x) - half, Math.max(a.x, b.x) + half, z0, z1));
  }
  // up the last leg before the head, so a straight line from there to anywhere on the head stays on the deck
  const runM = Math.max(0, points[e - 1].z - entry.z);
  const upM = Math.min(runM, CABIN.startUpM);
  return Object.assign(way, { rects, entry, start: { x: entry.x, z: entry.z + upM - 0.4 * Math.sign(upM) } });
}

/** The lane's x on a leg along the dock line at x (deck axes: the props stand on the +x side of the dock line). */
function laneX(x) {
  return Math.abs(x) < 0.5 ? -LANE_OFF_M : x - Math.sign(x) * LANE_OFF_M;
}

/**
 * The way people walk the pier (deck axes), from where it meets the head (a floating head's: the top of its ramp) up
 * to the foot of the steps: { lane: [{ x, z }, ...], laneY (its height) }. Each leg of the record's walk at the
 * pier's height (points: dockWalk in the deck's axes with y; e: the first on the head) is walked along a line
 * LANE_OFF_M off it (laneX), across a landing along its middle; at a ramp's top the lane comes back to the middle.
 */
function pierLane(points, e, floats) {
  const last = floats ? e - 1 : e;
  const laneY = points[last].y;
  let s = last;
  while (s > 1 && Math.abs(points[s - 1].y - laneY) < 1e-6) s--;
  const legs = [];
  for (let i = last; i > s; i--) {
    const a = points[i];
    const b = points[i - 1];
    if (Math.hypot(b.x - a.x, b.z - a.z) < 1e-3) continue;
    const alongZ = Math.abs(b.x - a.x) < Math.abs(b.z - a.z);
    legs.push({ a, b, alongZ, line: alongZ ? laneX(a.x) : a.z });
  }
  const lane = [];
  const push = (x, z) => {
    const prev = lane[lane.length - 1];
    if (!prev || Math.hypot(prev.x - x, prev.z - z) > 1e-6) lane.push({ x, z });
  };
  const at = (leg, p) => (leg.alongZ ? { x: leg.line, z: p.z } : { x: p.x, z: leg.line });
  legs.forEach((leg, k) => {
    const start = at(leg, leg.a);
    const prev = legs[k - 1];
    if (prev && prev.alongZ !== leg.alongZ) {
      // a corner: where the two lines meet
      if (leg.alongZ) push(leg.line, prev.line);
      else push(prev.line, leg.line);
    } else {
      push(start.x, start.z);
    }
    if (k === legs.length - 1) {
      const end = at(leg, leg.b);
      push(end.x, end.z);
    }
  });
  if (!lane.length) push(points[last].x, points[last].z);
  if (floats) {
    // the top of the ramp in the middle of the landing, the lane taken up once off it
    const top = points[last];
    const off = lane.findIndex(p => p.z >= top.z + PONTOON.landingM - 1e-6);
    const rest = off < 0 ? [] : lane.slice(off);
    lane.length = 0;
    push(top.x, top.z);
    push(top.x, top.z + Math.min(RAMP_LEAD_M, PONTOON.landingM));
    if (rest.length) {
      const first = rest[0];
      push(first.x, top.z + PONTOON.landingM);
      for (const p of rest) push(p.x, p.z);
    }
  }
  return { lane, laneY };
}

/**
 * The dock below a cabin. site: { dockX, dockZ (the middle of its head), waterAngle (radians, atan2(dz, dx) from the
 * shore out to the water), deckY, dockLengthM, dockWalk, deckFloats } as the core's cabin records give them (a record
 * without dockWalk: a straight pier of dockLengthM).
 */
export function cabinDeck(site) {
  const facing = Math.atan2(-Math.cos(site.waterAngle), -Math.sin(site.waterAngle));
  const deck = {
    shape: 'cabin',
    x: site.dockX,
    z: site.dockZ,
    facing,
    deckY: site.deckY,
    clutter: CABIN.clutter,
    stands: CABIN.stands,
    waits: CABIN.waits,
  };
  if (site.dockWalk && site.dockWalk.length >= 2) {
    const walk = walkOnDock(site, facing);
    deck.rects = [CABIN.head].concat(walk.rects);
    deck.entry = walk.entry;
    deck.start = walk.start;
    deck.lane = walk.lane;
    deck.laneY = walk.laneY;
    if (site.deckFloats) {
      deck.floats = true;
      deck.bobScale = PONTOON.bobScale;
      deck.ramp = walk.ramp;
    }
    return deck;
  }
  const lengthM = Math.max(0, site.dockLengthM || 0);
  const walk = rect(-CABIN.walkHalfM, CABIN.walkHalfM, CABIN.head.z1, CABIN.head.z1 + lengthM);
  deck.rects = lengthM > 0 ? [CABIN.head, walk] : [CABIN.head];
  deck.start = { x: 0, z: CABIN.head.z1 + Math.min(lengthM, CABIN.startUpM) - 0.4 * Math.sign(lengthM) };
  return deck;
}

/**
 * The home pontoon. home: { x, z, heading (radians, the heading the aircraft lies at in the berth) }. standsLeadAway:
 * its places to stand lead away from the berth one behind the other, so the first out takes the furthest one used.
 */
export function homeDeck(home) {
  return {
    shape: 'home',
    x: home.x,
    z: home.z,
    facing: -home.heading,
    deckY: HOME.deckM,
    floats: true,
    bobScale: PONTOON.bobScale,
    rects: [HOME.deck],
    clutter: [],
    stands: HOME.stands,
    standsLeadAway: true,
    waits: HOME.waits,
    start: HOME.start,
  };
}

/** An outpost pier. dock: { x, z, facing } as it was given to sim.world.addDock (rotation.y: +z toward the shore). */
export function outpostDeck(dock) {
  return { shape: 'pier', x: dock.x, z: dock.z, facing: dock.facing, deckY: PIER_DECK_M, start: PIER_START };
}

/** The deck for a plain description of a dock (what another feature hands the missions service): by its `shape`. */
export function deckOf(spec) {
  if (spec.shape === 'home') return homeDeck(spec);
  if (spec.shape === 'pier') return outpostDeck(spec);
  return cabinDeck(spec);
}

/** How high the deck is where somebody stands on it (m): fixed, or riding the water as the drawn deck does. */
export function deckHeight(deck, waveAt) {
  return deck.floats ? waveAt(deck.x, deck.z) * (deck.bobScale || 1) + deck.deckY : deck.deckY;
}

/** Is a point of a cabin dock's axes on its head (else on the walk up to the shore)? */
export function onHead(deck, p) {
  return p.z <= CABIN.head.z1 + 1e-6;
}

/** The length of a polyline [{ x, z }, ...] (m). */
export function laneLength(lane) {
  let length = 0;
  for (let i = 1; i < lane.length; i++) length += Math.hypot(lane[i].x - lane[i - 1].x, lane[i].z - lane[i - 1].z);
  return length;
}

/** The point `distance` along a polyline from its first point: { x, z, leg (the index of the leg it is on) }. */
export function lanePoint(lane, distance) {
  let left = Math.max(0, distance);
  for (let i = 1; i < lane.length; i++) {
    const a = lane[i - 1];
    const b = lane[i];
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    if (left <= length || i === lane.length - 1) {
      const share = length > 0 ? Math.min(1, left / length) : 1;
      return { x: a.x + (b.x - a.x) * share, z: a.z + (b.z - a.z) * share, leg: i - 1 };
    }
    left -= length;
  }
  return { x: lane[0].x, z: lane[0].z, leg: 0 };
}

/** The nearest point of a polyline to p: { x, z, leg, along (m from its first point), gapM }. */
export function laneNearest(lane, p) {
  let best = { x: lane[0].x, z: lane[0].z, leg: 0, along: 0, gapM: Math.hypot(p.x - lane[0].x, p.z - lane[0].z) };
  let along = 0;
  for (let i = 1; i < lane.length; i++) {
    const a = lane[i - 1];
    const b = lane[i];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const length = Math.hypot(dx, dz);
    const share = length > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (length * length))) : 0;
    const x = a.x + dx * share;
    const z = a.z + dz * share;
    const gapM = Math.hypot(p.x - x, p.z - z);
    if (gapM < best.gapM - 1e-9) best = { x, z, leg: i - 1, along: along + length * share, gapM };
    along += length;
  }
  return best;
}

/**
 * The corners of the way along a polyline from `along` m to `to` m (from its first point), after the first,
 * pushed onto corners (x, z, ...). Returns corners.
 */
export function laneCorners(lane, from, to, corners) {
  const start = lanePoint(lane, from);
  const end = lanePoint(lane, to);
  if (to >= from) {
    for (let i = start.leg + 1; i <= end.leg; i++) corners.push(lane[i].x, lane[i].z);
  } else {
    for (let i = start.leg; i > end.leg; i--) corners.push(lane[i].x, lane[i].z);
  }
  corners.push(end.x, end.z);
  return corners;
}
