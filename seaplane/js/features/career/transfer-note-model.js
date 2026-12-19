// The note at the bottom of the screen while people or freight go between the aircraft and a dock (the missions
// service's scenes), with its Complete button: which of the things under way it is about, and what it says. One
// thing at a time: when one follows another (people get out, then others board), the second gets its note when the
// first is over. Pure.

/** What can be under way at a dock with a float against it, and finished at once with Complete. */
export const TRANSFER = Object.freeze({
  GETTING_OUT: 'gettingOut',
  SURVIVORS_OUT: 'survivorsOut',
  UNLOADING: 'unloading',
  MECHANIC: 'mechanic',
  SURVIVORS_IN: 'survivorsIn',
  BOARDING: 'boarding',
  LOADING: 'loading',
});

/**
 * Which goes first when two are under way at once (people put down still getting out while the next job's people
 * come down, or its freight goes on): what leaves the aircraft before what comes to it, people before freight.
 */
export const TRANSFER_ORDER = Object.freeze([
  TRANSFER.GETTING_OUT, TRANSFER.SURVIVORS_OUT, TRANSFER.UNLOADING, TRANSFER.MECHANIC, TRANSFER.SURVIVORS_IN, TRANSFER.BOARDING,
  TRANSFER.LOADING,
]);

const WORDS = Object.freeze({
  [TRANSFER.GETTING_OUT]: 'Passengers getting out',
  [TRANSFER.SURVIVORS_OUT]: 'Survivors getting out',
  [TRANSFER.UNLOADING]: 'Unloading freight',
  [TRANSFER.MECHANIC]: 'Mechanic at work',
  [TRANSFER.SURVIVORS_IN]: 'Survivors boarding',
  [TRANSFER.BOARDING]: 'Passengers boarding',
  [TRANSFER.LOADING]: 'Loading freight',
});

/** The button, and its key on a keyboard (a KeyboardEvent code, and the letter shown on the button). */
export const COMPLETE_LABEL = 'Complete';
export const COMPLETE_KEY = 'KeyX';
export const COMPLETE_KEY_CAP = 'X';

/**
 * A transfer: { kind (TRANSFER), moved, count } (how many of how many are where they go; left out for the mechanic).
 * -> the one to show of those under way (each a transfer, or null), by TRANSFER_ORDER; null when none is.
 */
export function pickTransfer(underWay) {
  let first = null;
  let firstRank = TRANSFER_ORDER.length;
  for (const transfer of underWay) {
    const rank = transfer ? TRANSFER_ORDER.indexOf(transfer.kind) : -1;
    if (rank < 0 || rank >= firstRank) continue;
    first = transfer;
    firstRank = rank;
  }
  return first;
}

/** What it is: "Passengers boarding", "Unloading freight" ('' for none or an unknown kind). */
export function transferWords(transfer) {
  return (transfer && WORDS[transfer.kind]) || '';
}

/** How far it is: "2 of 4", or '' without a count. Never more than there are, never fewer than none. */
export function transferProgress(transfer) {
  if (!transfer || !WORDS[transfer.kind] || !(transfer.count > 0)) return '';
  const moved = Math.min(transfer.count, Math.max(0, Math.round(transfer.moved || 0)));
  return moved + ' of ' + transfer.count;
}

/** The whole line: "Passengers boarding · 2 of 4", "Unloading freight · 3 of 8", "Mechanic at work" ('' for none). */
export function transferText(transfer) {
  const words = transferWords(transfer);
  const progress = transferProgress(transfer);
  return progress ? words + ' · ' + progress : words;
}
