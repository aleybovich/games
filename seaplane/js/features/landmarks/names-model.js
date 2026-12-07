// Landmark names and words. Pure: the same landmark record always has the same name, so names are never saved.
import { KINDS, NAME_STEP_X, NAME_STEP_Z, PLACE_ENDINGS, ROOTS, SHIP_KINDS, SHIP_STEP_X, SHIP_STEP_Z, SITE_FOUND_TEXT, SITE_WORDS } from './config.js';

function modulo(value, divisor) {
  return ((value % divisor) + divisor) % divisor;
}

/** Index into ROOTS for chunk (cx, cz). */
export function rootIndex(cx, cz) {
  return modulo(cx * NAME_STEP_X + cz * NAME_STEP_Z, ROOTS.length);
}

/** The place or ship a landmark of this kind in chunk (cx, cz) is named after: "Skarvnes", "Sigrid". */
export function nameRoot(kind, cx, cz) {
  if (SHIP_KINDS.indexOf(kind) >= 0) return ROOTS[modulo(cx * SHIP_STEP_X + cz * SHIP_STEP_Z, ROOTS.length)];
  return ROOTS[rootIndex(cx, cz)] + PLACE_ENDINGS[modulo(cx * 3 + cz * 5, PLACE_ENDINGS.length)];
}

/** "Skarvnes Head Light", "Wreck of the Sigrid": the name of a landmark record ({ kind, cx, cz }); '' for anything else. */
export function landmarkName(landmark) {
  const kind = landmark && KINDS[landmark.kind];
  if (!kind || !Number.isInteger(landmark.cx) || !Number.isInteger(landmark.cz)) return '';
  return kind.before + nameRoot(landmark.kind, landmark.cx, landmark.cz) + kind.after;
}

/** "Waterfall", "Sea stacks": what a landmark of this kind is; '' for an unknown kind. */
export function kindWord(kind) {
  return KINDS[kind] ? KINDS[kind].word : '';
}

/** The height (m) the passenger of a scenic tour looks at: the landmark's own, where it has one, over its ground. */
function sightHeight(landmark) {
  if (landmark.kind === 'waterfall') return landmark.dropM * 0.5;
  if (landmark.kind === 'lighthouse') return landmark.groundHigh + landmark.heightM;
  if (landmark.kind === 'stacks') return 30;
  return Math.max(0, landmark.y || 0);
}

/**
 * A landmark as a sight for a tour: { kind: 'landmark', what, id, name, x, z, y }, y a height the aircraft may
 * pass well above (KINDS.viewAboveM is added so a glacier or a waterfall can be seen from over it).
 */
export function sightOf(landmark) {
  const kind = KINDS[landmark.kind];
  return {
    kind: 'landmark',
    what: kind.word.toLowerCase(),
    id: landmark.id,
    name: landmarkName(landmark),
    x: landmark.x,
    z: landmark.z,
    y: sightHeight(landmark) + kind.viewAboveM,
  };
}

/** "Fishing village", "Logging camp": what a settlement of this kind is; '' for a plain cabin or an unknown kind. */
export function siteWord(kind) {
  return SITE_WORDS[kind] || '';
}

/**
 * The words of a settlement found from the air: { banner: { title, text }, log: { title, detail } }, like a
 * landmark's. name: what it is called (the career feature's name for it), or '' when nobody names it.
 */
export function sightingReport(site, name) {
  const word = siteWord(site.kind);
  return {
    banner: { title: name || word, text: word + ' ' + SITE_FOUND_TEXT },
    log: { title: word + ' found' + (name ? ' · ' + name : ''), detail: 'Seen from the air. Dock there to open it for work' },
  };
}

/**
 * The words of a find: { banner: { title, text }, log: { title, detail } }. count: landmarks found so far, this one
 * included.
 */
export function findReport(landmark, count) {
  const name = landmarkName(landmark);
  const word = kindWord(landmark.kind);
  const tally = count === 1 ? 'your first landmark' : count + ' landmarks found';
  return {
    banner: { title: name, text: word + ' found · ' + tally },
    log: { title: word + ' found · ' + name, detail: tally },
  };
}
