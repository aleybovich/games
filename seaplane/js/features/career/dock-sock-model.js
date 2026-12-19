// Windsocks at the cabin docks: where one stands on a dock, which docks get one, and what has to be put
// up or taken down when the loaded terrain changes. Pure.
import { DOCK_SOCK } from './config.js';

/**
 * Where the windsock of a cabin's dock stands: on the dock head, at the corner away from the lamp, on the
 * side toward the shore, so the pilot at the berth sees it over the dock. cabin: a cabin record
 * (ARCHITECTURE 4.7). -> { x, y, z }, y the deck the post stands on.
 */
export function sockSpot(cabin) {
  // along the dock toward the water, and across it (the dock head's long side)
  const alongX = Math.cos(cabin.waterAngle);
  const alongZ = Math.sin(cabin.waterAngle);
  return {
    x: cabin.dockX + DOCK_SOCK.sideM * alongZ - DOCK_SOCK.backM * alongX,
    y: cabin.deckY,
    z: cabin.dockZ - DOCK_SOCK.sideM * alongX - DOCK_SOCK.backM * alongZ,
  };
}

/**
 * Where the post of a windsock at spot (sockSpot) stands now: on a floating head (a pontoon, cabin.deckFloats) it rides
 * the head up and down, heaveM (sim.world.dockHeave) above the deck's still-water height; on a fixed dock it stays.
 */
export function sockHeight(cabin, spot, heaveM) {
  return cabin.deckFloats && Number.isFinite(heaveM) ? spot.y + heaveM : spot.y;
}

function distanceSq(cabin, x, z) {
  const dx = cabin.dockX - x;
  const dz = cabin.dockZ - z;
  return dx * dx + dz * dz;
}

/**
 * The cabins whose docks get a windsock: the nearest `max` to (x, z) of those given (the cabins of the
 * detailed chunks around the aircraft), so there are never more than a handful to draw and to turn.
 */
export function sockCabins(cabins, x, z, max) {
  return cabins.slice().sort((a, b) => distanceSq(a, x, z) - distanceSq(b, x, z)).slice(0, max);
}

/**
 * What to change: standing: the cabin ids that have a windsock now; wanted: the cabins that should have
 * one. -> { add: [cabins], remove: [ids] }. A dock that keeps its windsock is left alone.
 */
export function sockChanges(standing, wanted) {
  const wantedIds = wanted.map(cabin => cabin.id);
  return {
    add: wanted.filter(cabin => standing.indexOf(cabin.id) < 0),
    remove: standing.filter(id => wantedIds.indexOf(id) < 0),
  };
}
