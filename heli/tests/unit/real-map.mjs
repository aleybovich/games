// The real map for the unit tests, built as the page builds it: the four pictures of data/ (map-pictures.mjs) and
// its lines and its towns. Made once for a test run.
import { readFileSync } from 'node:fs';
import { current } from '../../js/model/region.js';
import { loadPictures } from './map-pictures.mjs';

let made = null;
export async function realMap() {
  if (made) return made;
  const { createMapData } = await import('../../js/model/mapdata.js');
  const lines = JSON.parse(readFileSync(new URL('../../' + current().lines, import.meta.url), 'utf8'));
  const towns = current().towns && readFileSync(new URL('../../' + current().towns, import.meta.url));
  made = createMapData(loadPictures(), lines, towns && towns.buffer.slice(towns.byteOffset, towns.byteOffset + towns.length));
  return made;
}
