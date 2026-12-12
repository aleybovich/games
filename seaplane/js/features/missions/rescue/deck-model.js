// The docks of the world as decks people walk (pier-model.js): the dock below a shoreline cabin, the home pontoon
// and the outpost pier of sim.world.addDock. Each is { x, z, facing (its rotation.y: its own +z toward the shore),
// deckY (m above the sea; a floating deck: above the water it floats on, with floats: true) } with, for the cabin
// dock and the pontoon, its shape in its own axes (m): rects (the deck), clutter ([x, z, radius]: what stands on
// it), stands (where people end up), waits (where people wait to be picked up: at the water's edge, where a
// float comes alongside), start (where somebody who comes from the shore sets off). The numbers are the
// core's (js/core/dock-model.js; checked against it in the unit tests). Pure.

function rect(x0, x1, z0, z1) {
  return Object.freeze({ x0, x1, z0, z1 });
}

/** The head of a cabin dock (9.6 m along the shore, 3 m deep, its middle the dock's origin) and the walk to the shore. */
const CABIN = Object.freeze({
  head: rect(-4.8, 4.8, -1.5, 1.5),
  walkHalfM: 0.9,
  /** crates and the fuel drum at one shoreward corner, the lamp behind them, the windsock at the other corner */
  clutter: Object.freeze([[3.6, -0.25, 0.75], [4.25, -0.7, 0.45], [4.45, 1.15, 0.3], [-4.35, 1.05, 0.3]]),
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

/** The outpost pier's deck is this high above the sea (m; sim.world.addDock). */
const PIER_DECK_M = 1.1;
/** On the outpost pier somebody from the shore sets off at the shed's door. */
const PIER_START = Object.freeze({ x: 0.3, z: 10.6 });

/**
 * The dock below a cabin. site: { dockX, dockZ (the middle of its head), waterAngle (radians, atan2(dz, dx) from the
 * shore out to the water), deckY, dockLengthM } as the core's cabin records give them.
 */
export function cabinDeck(site) {
  const lengthM = Math.max(0, site.dockLengthM || 0);
  const walk = rect(-CABIN.walkHalfM, CABIN.walkHalfM, CABIN.head.z1, CABIN.head.z1 + lengthM);
  return {
    shape: 'cabin',
    x: site.dockX,
    z: site.dockZ,
    facing: Math.atan2(-Math.cos(site.waterAngle), -Math.sin(site.waterAngle)),
    deckY: site.deckY,
    rects: lengthM > 0 ? [CABIN.head, walk] : [CABIN.head],
    clutter: CABIN.clutter,
    stands: CABIN.stands,
    waits: CABIN.waits,
    start: { x: 0, z: CABIN.head.z1 + Math.min(lengthM, CABIN.startUpM) - 0.4 * Math.sign(lengthM) },
  };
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

/** How high the deck is where somebody stands on it (m): fixed, or riding the water. */
export function deckHeight(deck, waveAt) {
  return deck.floats ? waveAt(deck.x, deck.z) + deck.deckY : deck.deckY;
}
