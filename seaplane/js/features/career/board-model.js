// A dock's job board on the game clock (PLAN 1.2 rule 10). Pure.
// A board has BOARD_LANES lanes; lane i posts at most one job per slot of BOARD_SLOT_H game hours, its
// slots staggered by i * BOARD_SLOT_H / BOARD_LANES so the jobs of a board come and go one at a time.
// A job never outlasts its slot, so the board at any moment is the current slot of every lane: no
// history is kept, and the same (career seed, site, clock) always gives the same board. Jobs the
// player took are left out by id; jobs that closed a moment ago are listed as taken by another operator.
import {
  BOARD_EXTRA_CHANCE,
  BOARD_EXTRA_DELAY_H,
  BOARD_EXTRA_MIN_OPEN_H,
  BOARD_LANES,
  BOARD_SLOT_H,
  BOARD_STEADY_LANES,
  BOARD_TAKEN_SHOWN_H,
  BOARD_TAKEN_SHOWN_MAX,
} from './config.js';
import { drawJob } from './job-model.js';
import { hashString, mixSeed, seededRandom } from './rand-model.js';

/** How far lane `lane`'s slots are shifted, in game hours. */
export function laneOffsetH(lane) {
  return (lane * BOARD_SLOT_H) / BOARD_LANES;
}

/** The number of lane `lane`'s slot that holds the moment clockH. */
export function slotAt(lane, clockH) {
  return Math.floor((clockH + laneOffsetH(lane)) / BOARD_SLOT_H);
}

function slotStartH(lane, slot) {
  return slot * BOARD_SLOT_H - laneOffsetH(lane);
}

/** A job's id: the site, the lane and the slot it was posted in ("3,-1/2/41"). Unique and stable. */
export function jobId(siteId, lane, slot) {
  return siteId + '/' + lane + '/' + slot;
}

/**
 * When the job of a lane's slot opens and closes, or null when the lane posts nothing in that slot.
 * Steady lanes hold a job for the whole slot; the others post now and then, later and for less.
 */
function postingTimes(rand, lane, slot) {
  const startH = slotStartH(lane, slot);
  const endH = startH + BOARD_SLOT_H;
  if (lane < BOARD_STEADY_LANES) return { postedH: startH, closesH: endH };
  if (rand() >= BOARD_EXTRA_CHANCE) return null;
  const postedH = startH + rand() * BOARD_EXTRA_DELAY_H;
  const earliestCloseH = postedH + BOARD_EXTRA_MIN_OPEN_H;
  return { postedH, closesH: earliestCloseH + rand() * (endH - earliestCloseH) };
}

/** Every destination but the dock itself. */
function otherSites(site, destinations) {
  return destinations.filter(dest => dest.id !== site.id);
}

/** The pay at the board's economy (board.payFactor, default 1: Standard), whole dollars. */
function priced(job, payFactor) {
  if (Number.isFinite(payFactor) && payFactor !== 1) job.pay = Math.round(job.pay * payFactor);
  return job;
}

/**
 * The job lane `lane` posts in `slot` at `site`, or null. board: { seed, site, destinations, payFactor }:
 * the career seed, the dock ({ id, name, x, z }), where its jobs may go (the same shape) and the Work
 * economy's pay factor (default 1).
 */
export function postingAt(board, lane, slot) {
  const destinations = otherSites(board.site, board.destinations);
  if (!destinations.length) return null;
  const rand = seededRandom(mixSeed(board.seed, hashString(board.site.id), lane, slot));
  const times = postingTimes(rand, lane, slot);
  if (!times) return null;
  const posting = { id: jobId(board.site.id, lane, slot), origin: board.site, destinations, postedH: times.postedH, closesH: times.closesH };
  return priced(drawJob(rand, posting), board.payFactor);
}

function wasTaken(taken, id) {
  return !!taken && Object.prototype.hasOwnProperty.call(taken, id);
}

function isOpen(job, clockH) {
  return job.postedH <= clockH && clockH < job.closesH;
}

/** Closed within the last BOARD_TAKEN_SHOWN_H: someone else flies it now. */
function closedRecently(job, clockH) {
  return job.closesH <= clockH && clockH - job.closesH <= BOARD_TAKEN_SHOWN_H;
}

/** The jobs of one lane that are open, or closed a moment ago (this slot's and the one before). */
function collectLane(board, lane, out) {
  const slot = slotAt(lane, board.clockH);
  for (const s of [slot - 1, slot]) {
    const job = postingAt(board, lane, s);
    if (!job || wasTaken(board.taken, job.id)) continue;
    if (isOpen(job, board.clockH)) out.open.push(Object.assign(job, { hoursLeft: job.closesH - board.clockH }));
    else if (closedRecently(job, board.clockH)) out.gone.push(job);
  }
}

/**
 * The board of a dock now. board: { seed, site, destinations, clockH, taken, payFactor } (taken: { jobId: closesH }
 * of the jobs the player accepted). -> { open: jobs with hoursLeft, in lane order; gone: up to
 * BOARD_TAKEN_SHOWN_MAX jobs that just closed, the latest first }.
 */
export function boardAt(board) {
  const out = { open: [], gone: [] };
  for (let lane = 0; lane < BOARD_LANES; lane++) collectLane(board, lane, out);
  out.gone.sort((a, b) => b.closesH - a.closesH);
  out.gone.length = Math.min(out.gone.length, BOARD_TAKEN_SHOWN_MAX);
  return out;
}

/** The open job with this id on the board now, or null. */
export function findOpenJob(board, id) {
  return boardAt(board).open.find(job => job.id === id) || null;
}
