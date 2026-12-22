// When the boards post new jobs (PLAN row 60, ARCHITECTURE 4.18, *Boards*). Pure.
//
// Jobs are posted on played time, not on deliveries: the player and Coast Air's captains read the same boards, and
// whoever delivers, the boards go on the same. Each place on a dock's board is a slot. A slot posts a new card every
// BOARD_SLOT_S seconds of the company's clock (company-model.js clockS: played time in the work game, never in a menu
// or on a wreck; a rewind takes it back with the flight, and the boards with it); the slots start out of step by a fraction of that, drawn from the
// journey's seed, the dock and the place, so a dock's cards change one at a time. The slot's round (how many cards it
// has posted) is the round its card is drawn with (board-model.js boardAt `rounds`), and is in the card's id
// ("3,-1/12/0": dock, round, place). At clock 0 every slot is in round 0: a new journey's first boards are the boards
// of before. A card stays posted, taken or not, until its slot posts the next one.
import { BOARD_SLOT_S } from './config.js';
import { hashString, mixSeed } from './rand-model.js';

const PHASE_SALT = 0x5107;
const PHASE_STEPS = 65536;

/** How far out of step slot `place` of dock `siteId` is: a fraction of BOARD_SLOT_S, 0 to under 1. */
export function slotPhase(seed, siteId, place) {
  return (mixSeed(seed, hashString(siteId), place, PHASE_SALT) % PHASE_STEPS) / PHASE_STEPS;
}

/** The round of slot `place` of dock `siteId` at clock `clockS` (s): how many cards it has posted before this one. */
export function slotRound(seed, siteId, place, clockS) {
  return Math.floor(Math.max(0, clockS || 0) / BOARD_SLOT_S + slotPhase(seed, siteId, place));
}

/** The rounds of the first `count` slots of dock `siteId` at clock `clockS`. */
export function slotRounds(seed, siteId, count, clockS) {
  const out = [];
  for (let place = 0; place < count; place++) out.push(slotRound(seed, siteId, place, clockS));
  return out;
}

/** The clock (s) at which slot `place` of dock `siteId` posts its next card after `clockS`. */
export function nextPostS(seed, siteId, place, clockS) {
  return (slotRound(seed, siteId, place, clockS) + 1 - slotPhase(seed, siteId, place)) * BOARD_SLOT_S;
}

/** The clock (s) at which the board of dock `siteId` next posts a card in one of its first `count` slots after `clockS`. */
export function nextBoardPostS(seed, siteId, count, clockS) {
  let next = Infinity;
  for (let place = 0; place < count; place++) next = Math.min(next, nextPostS(seed, siteId, place, clockS));
  return next;
}

/** A board card's id read back: { siteId, round, place }, or null (not a posted card: a distress call, damaged). */
export function readJobId(jobId) {
  const parts = typeof jobId === 'string' ? jobId.split('/') : [];
  if (parts.length < 3) return null;
  const place = parts.pop();
  const round = parts.pop();
  if (!/^[0-9]+$/.test(round) || !/^[0-9]+$/.test(place)) return null;
  return { siteId: parts.join('/'), round: Number(round), place: Number(place) };
}

/**
 * Is card `jobId` over at clock `clockS`: its slot has posted the next card by then (or it is no card of a board)? A
 * card not over is posted then, or will be (a card posted after `clockS`).
 */
export function isOver(seed, jobId, clockS) {
  const card = readJobId(jobId);
  return !card || card.round < slotRound(seed, card.siteId, card.place, clockS);
}

/** Is card `jobId` posted at clock `clockS` (its slot has not posted the next one)? */
export function isPosted(seed, jobId, clockS) {
  const card = readJobId(jobId);
  return !!card && card.round === slotRound(seed, card.siteId, card.place, clockS);
}
