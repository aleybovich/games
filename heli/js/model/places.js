// Project the region's places once, in map order.
import { place } from './geo.js';
import { current } from './region.js';

const { places } = current();

function project(record) {
  const result = {};
  for (const [key, value] of Object.entries(record)) {
    if (key === 'at') Object.assign(result, place(...value));
    else result[key] = value;
  }
  if (record.model) {
    result.x += record.eastM ?? 0;
    result.z += record.southM ?? 0;
  }
  if (record.dam) {
    result.x += record.dam.eastM;
    result.z += record.dam.southM;
  }
  return result;
}

export const TOWNS = places.TOWNS.map(project);
export const LANDMARKS = places.LANDMARKS.map(project);
export const ASSETS = places.ASSETS.map(project);
export const BASES = places.BASES.map(project);
export const ENEMY_SITES = places.ENEMY_SITES.map(project);
export const LAUNCH_SITES = places.LAUNCH_SITES.map(project);
export const RADARS = places.RADARS.map(project);
export const DUMPS = places.DUMPS.map(project);
export const BATTERIES = places.BATTERIES.map(project);
export const ENTRIES = Object.fromEntries(Object.entries(places.ENTRIES).map(([key, at]) => [key, place(...at)]));

/** A small base near the front: it rearms and refuels, and mends nothing. The enemy does not go for it, and Two leaves it to the player. */
export const isPoint = base => base.id.startsWith('point-');
