// Where passengers go on a dock: where they wait for the aircraft, and the way between the dock and the shore they
// come down and go back up. A cabin dock: up and down its walk; the home dock: across the pontoon, up the gangway and
// along the pier. Everything is in a deck's own axes (deck-model.js: +z toward the shore) or in the axes of a frame
// placed in them (the gangway, the pier). The numbers of the home dock are the core's (js/core/dock-model.js
// `home`: the pontoon, the gangway at z 4.6 from its outer edge, the pier at 1.1 m), checked in the unit tests. Pure.

import { PASSENGERS } from '../config.js';
import { laneCorners, laneLength, laneNearest, lanePoint, onHead } from '../rescue/deck-model.js';
import { clearWalk, deckWalk } from '../rescue/pier-model.js';

/** The home dock beyond the pontoon (home model space = the home deck's axes). */
export const HOME_SHORE = Object.freeze({
  /** the gangway's line across the pontoon, and the pontoon's outer edge where the gangway's ramp begins */
  lineZ: 4.6,
  footX: -5.25,
  /** the ramp runs this far (m) out over the water up to the pier's end, which stands this high above the sea */
  rampM: 3.6,
  pierY: 1.1,
  /** people walk the pontoon along this line (x), clear of its inner edge where the aircraft lies */
  laneX: -3.75,
  /** where people step onto the ramp from the pontoon: just short of its outer edge, on the landing plate */
  rampOnX: -5.1,
});

/** On a cabin dock people go this far up the walk (m), or to 2 m short of its shore end on a shorter one. */
const CABIN_UP_M = PASSENGERS.CABIN_UP_M;
const CABIN_UP_SHORT_M = 2;
/** The cabin dock's head is 3 m deep: its shoreward edge, where the walk begins, is at z 1.5; people cross at this z. */
const CABIN_HEAD_EDGE_Z = 1.5;
const CABIN_BACK_Z = 1.15;
/** On the home pier people go this far (m) along it before they are out of the picture. */
const PIER_WALK_M = PASSENGERS.PIER_WALK_M;
/** A person fades in or out over this much of the way (m). */
export const FADE_M = PASSENGERS.FADE_M;

/** Where passengers wait on a cabin dock's head: a row along its shoreward side, nearest the middle first. */
const CABIN_SPOTS = Object.freeze([[-0.55, 0.55], [0.55, 0.5], [-1.5, 0.58], [1.5, 0.52], [-2.45, 0.5], [2.4, 0.56], [-3.35, 0.48], [3.2, 1.05]]
  .map(([x, z]) => Object.freeze({ x, z })));
/**
 * On the home pontoon: a line along it from beside the cabin door back toward the gangway, then beyond the gangway,
 * then a second line further out; each line filled from its far end, so nobody walks past somebody standing.
 */
const HOME_SPOTS = Object.freeze([[-3.75, 1.4], [-3.8, 2.3], [-3.72, 3.2], [-3.8, 7.4], [-3.74, 6.55], [-3.78, 5.7], [-4.6, 2.0], [-4.6, 2.9]]
  .map(([x, z]) => Object.freeze({ x, z })));

/** Can people go between this deck and the shore (a cabin dock, the home dock)? Else they only wait and leave in place. */
export function hasShoreWay(deck) {
  return deck.shape === 'cabin' || deck.shape === 'home';
}

/** Where passenger `index` waits on a deck, in its own axes. */
export function waitSpot(deck, index) {
  const spots = deck.shape === 'home' ? HOME_SPOTS : CABIN_SPOTS;
  return spots[Math.min(spots.length - 1, Math.max(0, index))];
}

/** How far up a cabin dock's walk people go (m from the head's shoreward edge; a record without a walk: its pier). */
function cabinUpM(deck) {
  if (deck.lane) return cabinWay(deck).upM;
  const walk = deck.rects && deck.rects[1];
  if (!walk) return 0;
  const lengthM = walk.z1 - walk.z0;
  return Math.max(0, Math.min(CABIN_UP_M, lengthM - CABIN_UP_SHORT_M));
}

/**
 * The way up a cabin dock's walk (deck-model.js lane), by its layout: { upM (how far up it people go: CABIN_UP_M, or
 * CABIN_UP_SHORT_M short of the foot of the steps; on a floating head counted from the ramp's foot), rampM (a floating
 * head's ramp, along the dock line from its foot to its top; 0: none), pierM (how far along the pier's lane from the
 * head, or from the ramp's top, the way ends) }. On a floating head a way that would end less than FADE_M up the pier
 * ends at the ramp's top instead, so that people fade on the pier, or on the ramp, and not across the two.
 */
function cabinWay(deck) {
  const laneM = laneLength(deck.lane);
  const rampM = deck.ramp ? deck.ramp.topZ - deck.ramp.footZ : 0;
  let upM = Math.max(0, Math.min(CABIN_UP_M, rampM + laneM - CABIN_UP_SHORT_M));
  if (rampM > 0 && upM > rampM && upM - rampM < FADE_M) upM = rampM;
  return { upM, rampM, pierM: Math.max(0, upM - rampM) };
}

/** The corners from where the walk comes onto a cabin dock's head (onto it: x, z) to a place on it, along its back. */
function headTo(onto, spot, corners) {
  corners.push(onto.x, CABIN_BACK_Z);
  if (Math.abs(spot.x - onto.x) > 0.05) corners.push(spot.x, CABIN_BACK_Z);
  corners.push(spot.x, spot.z);
  return corners;
}

/**
 * The frames beyond the deck itself (the home dock's gangway and pier; a floating cabin head's ramp and pier),
 * placed in the deck's axes: [{ id, x, z (its origin), turn (its yaw against the deck's), y (fixed height; null: the
 * deck's own height there), topY and runM (a ramp from the deck's height up to topY over runM) }]. Its own +z leads
 * away from the deck.
 */
export function shoreFrames(deck) {
  if (deck.shape === 'cabin' && deck.ramp) {
    const R = deck.ramp;
    return [
      { id: 'ramp', x: R.x, z: R.footZ, turn: 0, y: null, topY: R.topY, runM: R.topZ - R.footZ },
      { id: 'pier', x: 0, z: 0, turn: 0, y: deck.laneY, topY: deck.laneY, runM: 0 },
    ];
  }
  if (deck.shape !== 'home') return [];
  const S = HOME_SHORE;
  return [
    { id: 'ramp', x: S.footX, z: S.lineZ, turn: -Math.PI / 2, y: null, topY: S.pierY, runM: S.rampM },
    { id: 'pier', x: S.footX - S.rampM, z: S.lineZ, turn: -Math.PI / 2, y: S.pierY, topY: S.pierY, runM: 0 },
  ];
}

/**
 * The way from a place on the deck (from: { x, z }, its axes) to the shore: legs [{ frame: 'dock' | 'ramp' | 'pier',
 * corners: [x, z, ...] in that frame's axes, after where the person is }], the last of which ends where they are out
 * of sight (fade: true: they fade out over its last FADE_M). Empty when the deck has no way to the shore.
 */
export function wayAshore(deck, from) {
  if (deck.shape === 'home') return homeAshore(from);
  if (deck.shape !== 'cabin') return [];
  if (deck.lane) return laneAshore(deck, from);
  const up = cabinUpM(deck);
  const corners = clearWalk(from, { x: 0, z: CABIN_BACK_Z }, deck.clutter, []);
  corners.push(0, CABIN_HEAD_EDGE_Z + up);
  return [{ frame: 'dock', corners, fade: true }];
}

/** Off a cabin dock with a walk in its record: to where the walk meets the head, up the pier (down a ramp's), fading. */
function laneAshore(deck, from) {
  const way = cabinWay(deck);
  const lane = deck.lane;
  const corners = [];
  if (way.rampM > 0) {
    // the head floats: across it to the ramp's foot, up the ramp, along the pier
    clearWalk(from, { x: deck.ramp.x, z: CABIN_BACK_Z }, deck.clutter, corners);
    corners.push(deck.ramp.x, deck.ramp.footZ);
    if (way.pierM <= 0) {
      return [{ frame: 'dock', corners, fade: false }, { frame: 'ramp', corners: [0, way.rampM], fade: true }];
    }
    return [
      { frame: 'dock', corners, fade: false },
      { frame: 'ramp', corners: [0, way.rampM], fade: false },
      { frame: 'pier', corners: laneCorners(lane, 0, way.pierM, []), fade: true },
    ];
  }
  if (!onHead(deck, from)) {
    // stepped up onto the walk itself: onto its lane and up it, at least far enough to fade out on the way
    const near = laneNearest(lane, from);
    const endM = Math.min(laneLength(lane), Math.max(way.upM, near.along + FADE_M + 0.5));
    corners.push(near.x, near.z);
    return [{ frame: 'dock', corners: laneCorners(lane, near.along, endM, corners), fade: true }];
  }
  const onto = lane[0];
  clearWalk(from, { x: onto.x, z: CABIN_BACK_Z }, deck.clutter, corners);
  corners.push(onto.x, onto.z);
  return [{ frame: 'dock', corners: laneCorners(lane, 0, way.upM, corners), fade: true }];
}

function homeAshore(from) {
  const S = HOME_SHORE;
  const corners = [];
  if (Math.abs(from.x - S.laneX) > 0.2) corners.push(S.laneX, from.z);
  corners.push(S.laneX, S.lineZ, S.rampOnX, S.lineZ);
  return [
    { frame: 'dock', corners, fade: false },
    { frame: 'ramp', corners: [0, S.rampM], fade: false },
    { frame: 'pier', corners: [0, PIER_WALK_M], fade: true },
  ];
}

/**
 * The way from the shore down to a passenger's place on the deck (spot): { start: { frame, x, z } where they appear
 * (fading in over the first FADE_M of the first leg), legs: as wayAshore's }. Null when the deck has no way to the shore.
 */
export function wayDown(deck, spot) {
  if (deck.shape === 'home') return homeDown(spot);
  if (deck.shape !== 'cabin') return null;
  if (deck.lane) return laneDown(deck, spot);
  const up = cabinUpM(deck);
  return {
    start: { frame: 'dock', x: 0, z: CABIN_HEAD_EDGE_Z + up },
    legs: [{ frame: 'dock', corners: [0, CABIN_BACK_Z, spot.x, CABIN_BACK_Z, spot.x, spot.z], fade: true }],
  };
}

/** Down a cabin dock with a walk in its record: along the pier's lane (and down a ramp) to the head, to the spot. */
function laneDown(deck, spot) {
  const way = cabinWay(deck);
  const lane = deck.lane;
  if (way.rampM > 0) {
    const onHeadCorners = headTo({ x: deck.ramp.x, z: deck.ramp.footZ }, spot, []);
    if (way.pierM <= 0) {
      return {
        start: { frame: 'ramp', x: 0, z: way.upM },
        legs: [{ frame: 'ramp', corners: [0, 0], fade: true }, { frame: 'dock', corners: onHeadCorners, fade: false }],
      };
    }
    const top = lanePoint(lane, way.pierM);
    return {
      start: { frame: 'pier', x: top.x, z: top.z },
      legs: [
        { frame: 'pier', corners: laneCorners(lane, way.pierM, 0, []), fade: true },
        { frame: 'ramp', corners: [0, 0], fade: false },
        { frame: 'dock', corners: onHeadCorners, fade: false },
      ],
    };
  }
  const start = lanePoint(lane, way.upM);
  const corners = laneCorners(lane, way.upM, 0, []);
  return { start: { frame: 'dock', x: start.x, z: start.z }, legs: [{ frame: 'dock', corners: headTo(lane[0], spot, corners), fade: true }] };
}

/**
 * The way across a deck between two places of it (deck axes): round what stands on the head (clearWalk); between the
 * head and a cabin dock's walk along its lane (pier-model.js deckWalk). Pushes the corners after `from`.
 */
export function walkOnDeck(deck, from, to, corners) {
  if (deck.shape === 'cabin' && deck.lane && !deck.floats && (!onHead(deck, from) || !onHead(deck, to))) return deckWalk(from, to, corners, deck);
  return clearWalk(from, to, deck.clutter, corners);
}

function homeDown(spot) {
  const S = HOME_SHORE;
  return {
    start: { frame: 'pier', x: 0, z: PIER_WALK_M },
    legs: [
      { frame: 'pier', corners: [0, 0], fade: true },
      { frame: 'ramp', corners: [0, 0], fade: false },
      { frame: 'dock', corners: [S.laneX, S.lineZ, spot.x, S.lineZ, spot.x, spot.z], fade: false },
    ],
  };
}

function clampTo(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

/**
 * How much of a person shows on a leg that fades (0..1): fading out, by the way left to its end; fading in, by the
 * way come from its start. leftM, doneM: metres.
 */
export function fadeShare(fadingIn, leftM, doneM) {
  return clampTo((fadingIn ? doneM : leftM) / FADE_M, 0, 1);
}

export { clearWalk };
