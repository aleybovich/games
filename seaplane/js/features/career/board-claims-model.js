// The shared job board (PLAN row 60, ARCHITECTURE 4.18.4): the player and Coast Air's captains read the same boards, and
// a job taken by one is gone for all. Pure.
//
// A board is not stored: it is drawn again whenever it is read (board-model.js), each slot's card from the slot's
// round on the played-time clock (posting-model.js). So only what has been taken is kept: the ids of the cards taken
// that are still posted (`{ ids }`, saved with the company), by a captain or by the player. A card's id holds its
// slot's round ("3,-1/12/0": dock, round, place on the board); once its slot has posted the next card the id is of no
// more use and is dropped (pruneClaims). A card given up (a captain's aircraft taken back, a job handed back or lost
// in a crash) goes back on its board while it is still posted.

/** Nothing taken yet. */
export function createClaims() {
  return { ids: [] };
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * The claims from a save: the ids, each once. A save with a `round` (made while boards were drawn anew at each
 * delivery: its ids name those rounds, not the slots' rounds) starts with none.
 */
export function restoreClaims(saved) {
  const claims = createClaims();
  if (!isPlainObject(saved) || 'round' in saved) return claims;
  for (const id of Array.isArray(saved.ids) ? saved.ids : []) {
    if (typeof id === 'string' && id && claims.ids.indexOf(id) < 0) claims.ids.push(id);
  }
  return claims;
}

/** Has card `jobId` been taken off its board? */
export function isClaimed(claims, jobId) {
  return claims.ids.indexOf(jobId) >= 0;
}

/** Takes card `jobId` off its board. -> false (and nothing changes) when it was taken already. */
export function claimJob(claims, jobId) {
  if (typeof jobId !== 'string' || isClaimed(claims, jobId)) return false;
  claims.ids.push(jobId);
  return true;
}

/** Puts card `jobId` back on its board. -> whether it was taken. */
export function releaseJob(claims, jobId) {
  const at = claims.ids.indexOf(jobId);
  if (at < 0) return false;
  claims.ids.splice(at, 1);
  return true;
}

/** Keeps only the ids `live(id)` says are still of use (their slot has not posted the next card). */
export function pruneClaims(claims, live) {
  const kept = claims.ids.filter(id => live(id));
  if (kept.length !== claims.ids.length) claims.ids = kept;
}

/** The cards of a board that are still there: none taken. */
export function unclaimed(cards, claims) {
  if (!claims.ids.length) return cards;
  return cards.filter(card => claims.ids.indexOf(card.id) < 0);
}
