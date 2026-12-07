// Landmarks: every number and word of the feature (docs/ARCHITECTURE.md 4.24).

/** The save: { v: 1, found: { "<landmark id>": { at: ms since 1970 } } } under this store key. */
export const STORE_KEY = 'landmarks';
export const SAVE_VERSION = 1;

/** The landmark kinds of js/core/landmark-sites.js, with what each is called and how its name is built. */
export const KINDS = {
  lighthouse: { word: 'Lighthouse', before: '', after: ' Head Light', viewAboveM: 40 },
  stacks: { word: 'Sea stacks', before: 'The ', after: ' Stacks', viewAboveM: 40 },
  waterfall: { word: 'Waterfall', before: '', after: ' Falls', viewAboveM: 120 },
  glacier: { word: 'Glacier', before: '', after: ' Glacier', viewAboveM: 160 },
  wreck: { word: 'Shipwreck', before: 'Wreck of the ', after: '', viewAboveM: 20 },
  cannery: { word: 'Abandoned cannery', before: 'Old ', after: ' Cannery', viewAboveM: 20 },
  hotspring: { word: 'Hot spring', before: '', after: ' Hot Springs', viewAboveM: 30 },
};

/**
 * Name roots, by chunk: n = (cx * NAME_STEP_X + cz * NAME_STEP_Z) mod ROOTS.length. Landmarks stand at least three
 * chunks apart and these steps give every chunk within six chunks of another a different root.
 * CHANGING THE LISTS OR THE STEPS RENAMES EVERY LANDMARK.
 */
export const NAME_STEP_X = 7;
export const NAME_STEP_Z = 31;
/**
 * A wreck's ship is named on steps of its own: a ship's name has no place ending to tell two apart, and wrecks stand
 * 6 km apart, so these steps put the nearest two chunks with one ship's name 8 chunks apart (and, on the real world,
 * no two wrecks within 12 km have one name: unit-tested). Changing them renames every wreck.
 */
export const SHIP_STEP_X = 4;
export const SHIP_STEP_Z = 7;
export const ROOTS = [
  'Skarv', 'Storm', 'Hvit', 'Troll', 'Ravn', 'Blaa', 'Jotun', 'Sol', 'Is', 'Tinde', 'Varde', 'Hav',
  'Grim', 'Odd', 'Ulv', 'Bjorn', 'Frost', 'Sild', 'Torsk', 'Kvit', 'Stor', 'Graa', 'Nord', 'Vest',
  'Rein', 'Orn', 'Maane', 'Stjerne', 'Vind', 'Taake', 'Brenning', 'Skodde', 'Tor', 'Freya', 'Runa', 'Embla',
  'Sigrid', 'Astrid', 'Ingrid', 'Solveig', 'Gudrun', 'Ragna', 'Liv', 'Idun', 'Hilde', 'Tyra', 'Yrsa', 'Dagny',
  'Havorn', 'Lomvi', 'Teist', 'Alke', 'Krykkje', 'Tjeld', 'Spove', 'Vipe', 'Lunde', 'Havhest', 'Sule', 'Terne',
];
/** Words put after a root for the kinds whose root is a place ("Skarvnes Head Light"); ships keep the bare root. */
export const PLACE_ENDINGS = ['nes', 'vik', 'dal', 'fjell', 'tind', 'botn', 'holm', 'berg'];
/** The kinds named after a ship, not a place. */
export const SHIP_KINDS = ['wreck'];

/**
 * Settlements (cabin sites of these kinds, js/core/cabin-sites.js) are found from the air like landmarks: what
 * each is called. Their names are the career feature's (its service), when it is there.
 */
export const SITE_WORDS = {
  village: 'Fishing village',
  lighthouse: 'Lighthouse station',
  logging: 'Logging camp',
  research: 'Research station',
  boat: 'Fishing boat',
};
/** What the banner of a settlement found from the air says after its kind (a landmark's: "found · 3 landmarks found"). */
export const SITE_FOUND_TEXT = 'found · on your map';

/** The setting "Landmark range": how close the aircraft has to come for a landmark to count as found. */
export const RANGE_SETTING = {
  id: 'landmarkRange',
  label: 'Landmark range',
  options: [
    { value: 'near', label: 'Near' },
    { value: 'normal', label: 'Normal' },
    { value: 'far', label: 'Far' },
  ],
  default: 'normal',
  /** straight-line distance in metres, by option */
  radiusM: { near: 350, normal: 800, far: 1600 },
};
/** The setting "Map landmarks": which landmarks the nav map shows. */
export const MAP_SETTING = {
  id: 'landmarkMap',
  label: 'Map landmarks',
  options: [
    { value: 'found', label: 'Found' },
    { value: 'all', label: 'All' },
    { value: 'off', label: 'Off' },
  ],
  default: 'found',
  all: 'all',
  off: 'off',
};

/** Seconds between two looks for a landmark in range (the look is a handful of distances). */
export const LOOK_EVERY_S = 0.4;
/** How long the banner of a find stays. */
export const BANNER_S = 4.5;
/** The logbook entry of a find (the flightlog service's `type`). */
export const LOG_ENTRY_TYPE = 'landmark';
/** Landmarks further from the aircraft than this are not offered to a scenic tour. */
export const SIGHTS_MAX_M = 6000;

/** The nav map: a diamond with the kind's sign in it and the name beside it; a landmark not found yet is dimmer. */
export const MAP_MARK = {
  halfPx: 5.5,
  labelGapPx: 9,
  labelFontPx: 11,
  outlinePx: 3,
  edgeMarginPx: 4,
  fill: 'rgba(22,34,44,0.92)',
  stroke: '#8fe0ff',
  sign: '#e8f8ff',
  label: '#d8f3ff',
  unknown: 'rgba(143,224,255,0.55)',
  outline: 'rgba(8,14,18,0.78)',
  font: '"Barlow Condensed","Arial Narrow",sans-serif',
};
