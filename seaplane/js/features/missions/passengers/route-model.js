// Where passengers go on a dock: where they wait for the aircraft, and the way between the dock and the shore they
// come down and go back up. A cabin dock: up and down its walk; the home dock: across the pontoon, up the gangway and
// along the pier. Everything is in a deck's own axes (deck-model.js: +z toward the shore) or in the axes of a frame
// placed in them (the gangway, the pier). The numbers of the home dock are the core's (js/core/dock-model.js
// `home`: the pontoon, the gangway at z 4.6 from its outer edge, the pier at 1.1 m), checked in the unit tests. Pure.

import { PASSENGERS } from '../config.js';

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

/** How far up a cabin dock's walk people go (m from the head's shoreward edge). */
function cabinUpM(deck) {
  const walk = deck.rects && deck.rects[1];
  if (!walk) return 0;
  const lengthM = walk.z1 - walk.z0;
  return Math.max(0, Math.min(CABIN_UP_M, lengthM - CABIN_UP_SHORT_M));
}

/**
 * The frames beyond the deck itself (the home dock's gangway and pier), placed in the deck's axes: [{ id, x, z (its
 * origin), turn (its yaw against the deck's), y (fixed height; null: the deck's own height there), topY and runM (a
 * ramp from the deck's height up to topY over runM) }]. Its own +z leads away from the deck.
 */
export function shoreFrames(deck) {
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
  const up = cabinUpM(deck);
  const across = clampTo(from.x, -2.9, 2.9);
  const corners = [];
  if (from.z < -0.2) corners.push(across, -0.35);
  corners.push(0, CABIN_BACK_Z, 0, CABIN_HEAD_EDGE_Z + up);
  return [{ frame: 'dock', corners, fade: true }];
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
  const up = cabinUpM(deck);
  return {
    start: { frame: 'dock', x: 0, z: CABIN_HEAD_EDGE_Z + up },
    legs: [{ frame: 'dock', corners: [0, CABIN_BACK_Z, spot.x, CABIN_BACK_Z, spot.x, spot.z], fade: true }],
  };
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

/**
 * Clear of what stands on a deck (clutter: [x, z, radius]): the corners of a straight walk from `from` to `to` (both
 * { x, z }) pushed onto `corners`, with a corner round anything in the way (radius + 0.45 m off its middle, on the
 * side the walk passes it). Returns corners.
 */
export function clearWalk(from, to, clutter, corners) {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const length = Math.hypot(dx, dz);
  for (const [x, z, radius] of clutter || []) {
    if (length < 1e-6) break;
    const along = ((x - from.x) * dx + (z - from.z) * dz) / (length * length);
    if (along <= 0 || along >= 1) continue;
    const side = ((x - from.x) * dz - (z - from.z) * dx) / length;
    if (Math.abs(side) >= radius + 0.3) continue;
    // leave the thing on the side it is on: the corner goes the other way, out past its edge
    const away = side >= 0 ? -1 : 1;
    corners.push(x + away * (dz / length) * (radius + 0.45), z - away * (dx / length) * (radius + 0.45));
  }
  corners.push(to.x, to.z);
  return corners;
}
