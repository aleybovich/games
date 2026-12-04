// Place names for things the missions point at. Pure: the caller supplies rand().
import { pick } from './geometry.js';

const FIRST_WORDS = [
  'Kestrel', 'Otter', 'Cedar', 'Raven', 'Hollow', 'Tamarack', 'Loon', 'Granite', 'Driftwood',
  'Heron', 'Salmon', 'Whistler', 'Larch', 'Osprey', 'Marten', 'Juniper', 'Skerry', 'Eider',
];

const LAST_WORDS = {
  peak: ['Peak', 'Tooth', 'Dome', 'Horn'],
  fjord: ['Narrows', 'Gut', 'Reach', 'Passage'],
  island: ['Island', 'Holm', 'Skerry', 'Rock'],
  cliff: ['Wall', 'Falls', 'Bluff', 'Head'],
  lake: ['Tarn', 'Pond', 'Hole', 'Basin'],
  cove: ['Cove', 'Bight', 'Landing', 'Arm'],
};

/** "Osprey Peak", "Loon Narrows", ... `kind` is a key of LAST_WORDS. */
export function placeName(kind, rand) {
  const lastWords = LAST_WORDS[kind] || LAST_WORDS.cove;
  return pick(FIRST_WORDS, rand) + ' ' + pick(lastWords, rand);
}

/** A name that is not in `taken` yet (falls back to a numbered one after a few tries). */
export function uniquePlaceName(kind, rand, taken) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const name = placeName(kind, rand);
    if (!taken.includes(name)) return name;
  }
  return placeName(kind, rand) + ' ' + (taken.length + 1);
}

export const NAME_KINDS = Object.keys(LAST_WORDS);
