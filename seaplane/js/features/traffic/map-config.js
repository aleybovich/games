// Traffic on the nav map: how an aircraft is drawn there and what it is called (map-view.js, index.js). Kept apart
// from config.js, which the ferry route tables are built from and carry a hash of (tools/gen-ferry-routes.mjs): a
// change to a colour here leaves the tables as they are. (config.js still holds the first map numbers, MAP_ICON and
// RANGE.mapM, no longer read: every aircraft in the world is on the map now, out to RANGE.despawnM.)

/**
 * The mark of an aircraft: the silhouette of its model (sim.map.aircraftOutline) along its heading, SPAN_PX across
 * for a Beaver (CSS px; the player's own is 18 and white, a Coast Air captain's 13 and teal). In the air it is solid
 * pink with a dark edge; on the water it is dark inside with a pink edge; a wreck is the same, fainter. Pink is on
 * the map for nothing else, and stands out from the water's blue, the land's green and grey and the snow.
 */
export const MAP_MARK = Object.freeze({
  SPAN_PX: 15,
  LENGTH_PX: 15,
  COLOR: '#ff7bdc',
  EDGE: 'rgba(8,14,18,0.92)',
  EDGE_PX: 1.3,
  WATER_FILL: 'rgba(8,14,18,0.78)',
  WATER_LINE_PX: 1.5,
  WATER_EDGE_PX: 3.6,
  WRECK_ALPHA: 0.5,
  /** an aircraft nearer than this to the map's edge (CSS px) is not drawn: the map shows a tick on its rim for it */
  RIM_PX: 10,
});

/** What a type is called in the chase's line under the map. */
export const TYPE_NAMES = Object.freeze({ beaver: 'Beaver', seaeagle: 'Sea Eagle' });

/** The name of the type flown (type-config.js typeId), '' when not known. */
export function typeName(type) {
  return TYPE_NAMES[type] || '';
}
