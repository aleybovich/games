// A dock's job board (PLAN 1.2). Pure.
// A board is drawn from (career seed, site id, round), the round being the number of jobs delivered so
// far: the same board comes back after a reload or a rewind, and every delivery brings new boards. Its
// jobs go to different places as long as there are enough; nothing runs out on a clock.
import { SPECIAL_CHANCE } from './config.js';
import { drawJob } from './job-model.js';
import { hashString, mixSeed, seededRandom } from './rand-model.js';

/** Mixed into the seed of the draw that orders a board's destinations. */
const ORDER_SALT = 0x51ed;

/** A job's id: the site, the round and its place on the board ("3,-1/12/0"). Unique and stable. */
export function jobId(siteId, round, place) {
  return siteId + '/' + round + '/' + place;
}

/** The list in a seeded random order (Fisher-Yates), a new array. */
function shuffled(rand, list) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const kept = out[i];
    out[i] = out[j];
    out[j] = kept;
  }
  return out;
}

/**
 * The jobs on a dock's board. board: { seed, site ({ id, name, x, z }), destinations (sites), round,
 * count (jobs wanted), capacity ({ cargoKg, seats }), payFactor, isNew(siteId) -> the place is not
 * found yet }. -> jobs in board order (none when the dock has nowhere to send work).
 */
export function boardAt(board) {
  const siteHash = hashString(board.site.id);
  const destinations = board.destinations.filter(dest => dest.id !== board.site.id);
  if (!destinations.length) return [];
  const order = shuffled(seededRandom(mixSeed(board.seed, siteHash, board.round, ORDER_SALT)), destinations);
  const jobs = [];
  for (let place = 0; place < board.count; place++) {
    const rand = seededRandom(mixSeed(board.seed, siteHash, board.round, place));
    const dest = order[place % order.length];
    jobs.push(drawJob(rand, {
      id: jobId(board.site.id, board.round, place),
      origin: board.site,
      dest,
      capacity: board.capacity,
      special: place > 0 && rand() < SPECIAL_CHANCE,
      newPlace: !!board.isNew && board.isNew(dest.id),
      payFactor: board.payFactor,
    }));
  }
  return jobs;
}

/** The job with this id on the board, or null. */
export function findJob(board, id) {
  return boardAt(board).find(job => job.id === id) || null;
}
