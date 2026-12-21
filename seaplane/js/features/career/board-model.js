// A dock's job board (PLAN 1.2). Pure.
// A board is drawn from (career seed, site id, round): the same board comes back for the same round. With one round
// for the whole board its jobs go to different places as long as there are enough. The game gives each place its own
// round (`rounds`, posting-model.js: a slot posts a new card on played time), and then each card is drawn on its own,
// from its own round and place only, so one slot's new card never changes another's. The dock's destinations are then
// dealt out to the slots (slotDest), so the cards posted together still go to different places.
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
function withSkill(board, siteHash, round, place, job, used) {
  const skills = board.skills;
  if (!skills || place === 0 || job.special) return job;
  const rand = seededRandom(mixSeed(board.seed, siteHash, round, place, SKILL_SALT));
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

/** The destinations of a board in the seeded order of `round`. */
function orderOf(board, siteHash, round, destinations) {
  return shuffled(seededRandom(mixSeed(board.seed, siteHash, round, ORDER_SALT)), destinations);
}

/**
 * Where slot `place` of a board of `count` slots sends its card of `round`, when each slot posts on its own. The
 * dock's destinations in their seeded order (`order`) are dealt out to the slots like cards (slot 0 gets the 1st, the
 * 4th, the 7th of three slots' ...), and a slot goes through its own in turn, round by round. So the cards posted
 * together never go to the same place, whatever the rounds of their slots, as long as the dock has a destination for
 * each slot; a slot left with none takes one of the others' (some must repeat then). Round 0 is the order's start.
 */
export function slotDest(order, count, place, round) {
  const mine = Math.ceil((order.length - place) / count);
  if (mine <= 0) return order[place % order.length];
  return order[place + (round % mine) * count];
}

/** Where each place's card goes: -> (place, round) -> a destination. own: every place has its own round (slotDest). */
function destFinder(board, siteHash, destinations, own) {
  if (own) {
    const dealt = orderOf(board, siteHash, 0, destinations);
    return (place, round) => slotDest(dealt, board.count, place, round);
  }
  const order = orderOf(board, siteHash, board.round, destinations);
  return place => order[place % order.length];
}

/** The card at `place`, drawn from its round alone. */
function drawCard(board, siteHash, place, round, dest) {
  const rand = seededRandom(mixSeed(board.seed, siteHash, round, place));
  return drawJob(rand, {
    id: jobId(board.site.id, round, place),
    origin: board.site,
    dest,
    capacity: board.capacity,
    special: place > 0 && rand() < SPECIAL_CHANCE,
    newPlace: !!board.isNew && board.isNew(dest.id),
    payFactor: board.payFactor,
  });
}

/**
 * The jobs on a dock's board. board: { seed, site ({ id, name, x, z }), destinations (sites), round, or rounds (a
 * round for each place: the card at each place is then drawn alone, from its round, to a destination of its slot's own:
 * slotDest), count (jobs wanted), capacity ({ cargoKg, seats }), payFactor, isNew(siteId) -> the place is not
 * found yet, skills (optional): { kinds: the skill kinds that can be planned here, plan(kind, job, usedDestIds)
 * -> the plan for that card (always the same for the same job id) or null }, outlook (optional): (card, place) ->
 * the conditions for that card (outlook-model.js; always the same for the same job id in a round) or null }.
 * -> jobs in board order (none when the dock has nowhere to send work).
 */
export function boardAt(board) {
  const siteHash = hashString(board.site.id);
  const destinations = board.destinations.filter(dest => dest.id !== board.site.id);
  if (!destinations.length) return [];
  const own = Array.isArray(board.rounds);
  const destOf = destFinder(board, siteHash, destinations, own);
  const jobs = [];
  const used = [];
  for (let place = 0; place < board.count; place++) {
    const round = own ? board.rounds[place] : board.round;
    const dest = destOf(place, round);
    const job = drawCard(board, siteHash, place, round, dest);
    // a card of its own round is planned alone: what the other slots post never changes it
    const card = withSkill(board, siteHash, round, place, job, own ? [] : used);
    used.push(card.dest.id);
    jobs.push(withWeather(board, card, card.dest.id === dest.id ? dest : card.dest));
  }
  return jobs;
}

/** The job with this id on the board, or null. */
export function findJob(board, id) {
  return boardAt(board).find(job => job.id === id) || null;
}
