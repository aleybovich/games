// Compass words for headings and bearings. Pure. Headings are radians clockwise from north.
import { TWO_PI, wrapAngle, DEG } from './geometry.js';

export const SECTOR_NAMES = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

const SECTOR_COUNT = SECTOR_NAMES.length;

/** Index (0 = north, clockwise) of the eight-point compass sector a heading falls in. */
export function sectorOf(heading) {
  const turns = (((heading % TWO_PI) + TWO_PI) % TWO_PI) / TWO_PI;
  return Math.round(turns * SECTOR_COUNT) % SECTOR_COUNT;
}

/** The heading (radians) down the middle of a sector. */
export function sectorHeading(sector) {
  return (sector / SECTOR_COUNT) * TWO_PI;
}

/** "north-east" for sector 1 (any integer works: it wraps). */
export function sectorName(sector) {
  return SECTOR_NAMES[((sector % SECTOR_COUNT) + SECTOR_COUNT) % SECTOR_COUNT];
}

/** "south-west" for a heading. */
export function compassWord(heading) {
  return sectorName(sectorOf(heading));
}

/** Is `heading` inside the sector, whose full width is widthDeg? */
export function isInSector(heading, sector, widthDeg) {
  const off = Math.abs(wrapAngle(heading - sectorHeading(sector)));
  return off <= (widthDeg / 2) * DEG;
}
