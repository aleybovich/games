// A dock's job board (PLAN 1.2). Pure.
// A board is drawn from (career seed, site id, round), the round being the number of jobs delivered so
// far: the same board comes back after a reload or a rewind, and every delivery brings new boards. Its
// jobs go to different places as long as there are enough; nothing runs out on a clock.
import { SKILL_SALT, SPECIAL_CHANCE } from './config.js';
import { drawJob } from './job-model.js';
import { weatherBonus, withBonus } from './outlook-model.js';
import { hashString, mixSeed, seededRandom } from './rand-model.js';
import { pickSkill, skillJob } from './skill-model.js';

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
 * The card at `place` made a skill job (skill-model.js) when its own draw says so and the plan for it can be made;
 * else the card as it is. Never the first card, never a special. Its own seeded series, so the other cards and
 * every card on a board without skills stay as they were.
 */
function withSkill(board, siteHash, place, job, used) {
  const skills = board.skills;
  if (!skills || place === 0 || job.special) return job;
  const rand = seededRandom(mixSeed(board.seed, siteHash, board.round, place, SKILL_SALT));
  const kind = pickSkill(rand, skills.kinds);
  const plan = kind && skills.plan(kind, job, used);
  return plan ? skillJob(job, kind, plan, rand, board.capacity, board.payFactor) : job;
}

/**
 * The card with its weather and wind bonus (outlook-model.js), when the board has an outlook and the conditions it
 * gives for the card earn one. place: where the card goes, with the dock's headingDeg when it is a dock.
 */
function withWeather(board, card, place) {
  if (!board.outlook) return card;
  const conditions = board.outlook(card, place);
  return conditions ? withBonus(card, weatherBonus(conditions, card.distanceKm)) : card;
}

/**
 * The jobs on a dock's board. board: { seed, site ({ id, name, x, z }), destinations (sites), round,
 * count (jobs wanted), capacity ({ cargoKg, seats }), payFactor, isNew(siteId) -> the place is not
 * found yet, skills (optional): { kinds: the skill kinds that can be planned here, plan(kind, job, usedDestIds)
 * -> the plan for that card (always the same for the same job id) or null }, outlook (optional): (card, place) ->
 * the conditions for that card (outlook-model.js; always the same for the same job id in a round) or null }.
 * -> jobs in board order (none when the dock has nowhere to send work).
 */
export function boardAt(board) {
  const siteHash = hashString(board.site.id);
  const destinations = board.destinations.filter(dest => dest.id !== board.site.id);
  if (!destinations.length) return [];
  const order = shuffled(seededRandom(mixSeed(board.seed, siteHash, board.round, ORDER_SALT)), destinations);
  const jobs = [];
  const used = [];
  for (let place = 0; place < board.count; place++) {
    const rand = seededRandom(mixSeed(board.seed, siteHash, board.round, place));
    const dest = order[place % order.length];
    const job = drawJob(rand, {
      id: jobId(board.site.id, board.round, place),
      origin: board.site,
      dest,
      capacity: board.capacity,
      special: place > 0 && rand() < SPECIAL_CHANCE,
      newPlace: !!board.isNew && board.isNew(dest.id),
      payFactor: board.payFactor,
    });
    const card = withSkill(board, siteHash, place, job, used);
    used.push(card.dest.id);
    jobs.push(withWeather(board, card, card.dest.id === dest.id ? dest : card.dest));
  }
  return jobs;
}

/** The job with this id on the board, or null. */
export function findJob(board, id) {
  return boardAt(board).find(job => job.id === id) || null;
}
