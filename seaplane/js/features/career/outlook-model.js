// Weather and wind bonuses on a board's cards (PLAN 1.2, row WG). Pure.
// The wiring looks at the conditions once per card when its board is drawn (outlook-wiring.js) and keeps them with
// the journey; from those numbers alone this file decides the bonus, so the same card always gets the same one.
// Conditions (a card's): {
//   windKt, gustKt   the mean wind and its gusts over open water (the wind service's report; 0 with the wind off)
//   placeKt          the wind at the destination's berth, near the water (shelter of the land included)
//   crossKt          the part of it across the destination's dock (0 for a place without a dock)
//   weather          'clear' | 'haze' | 'overcast' | 'fog' (the one in force or coming in)
//   changing         one weather is blending into the next
//   minutesToDark    real minutes of flying until dark (0 dark, Infinity while the clock stands by day)
//   phase            'night' | 'dawn' | 'morning' | 'day' | 'golden' | 'dusk'
// }
// A bonus: { share (0..WEATHER_BONUS_MAX), reasons: ids, biggest first, text ("fog: +20 %"), label (the slip's) }.
import {
  WEATHER_BONUS_MAX,
  WEATHER_BONUS_SHARE,
  WEATHER_BONUS_TEXT,
  WEATHER_CROSSWIND_KT,
  WEATHER_CRUISE_KM_PER_MIN,
  WEATHER_FLIGHT_OVERHEAD_MIN,
  WEATHER_GUST_SPREAD_KT,
  WEATHER_GUSTY_KT,
  WEATHER_STRONG_KT,
} from './config.js';

const WEATHERS = ['clear', 'haze', 'overcast', 'fog'];
const PHASES = ['night', 'dawn', 'morning', 'day', 'golden', 'dusk'];
/** Reasons named on a card at most; the share still counts them all. */
const NAMED_MAX = 2;
const PERCENT = 100;
/** Shares are kept to whole percents, so a sum of tenths never reads 0.30000000000000004. */
const SHARE_STEPS = 100;

/** Conditions that earn nothing: still air, clear, a clock standing by day (the defaults). */
export function quietConditions() {
  return { windKt: 0, gustKt: 0, placeKt: 0, crossKt: 0, weather: 'clear', changing: false, minutesToDark: Infinity, phase: 'day' };
}

function speedOr0(value) {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * Conditions from anything (a fresh look, or a saved one): every field checked on its own, a bad one quiet.
 * minutesToDark may be Infinity in a fresh look; saved it is null (JSON) and reads back as Infinity.
 */
export function cleanConditions(raw) {
  const out = quietConditions();
  if (!raw || typeof raw !== 'object') return out;
  out.windKt = speedOr0(raw.windKt);
  out.gustKt = Math.max(out.windKt, speedOr0(raw.gustKt));
  out.placeKt = speedOr0(raw.placeKt);
  out.crossKt = Math.min(out.placeKt, speedOr0(raw.crossKt));
  out.weather = WEATHERS.indexOf(raw.weather) >= 0 ? raw.weather : 'clear';
  out.changing = raw.changing === true;
  out.minutesToDark = Number.isFinite(raw.minutesToDark) ? Math.max(0, raw.minutesToDark) : Infinity;
  out.phase = PHASES.indexOf(raw.phase) >= 0 ? raw.phase : 'day';
  return out;
}

/** Minutes a job of `distanceKm` (the whole route) takes: taxi, take-off and landing, and the route at cruise. */
export function flightMinutes(distanceKm) {
  return WEATHER_FLIGHT_OVERHEAD_MIN + Math.max(0, distanceKm || 0) / WEATHER_CRUISE_KM_PER_MIN;
}

/** How much of the open-water wind reaches the berth: 0 (a dead lee) .. 1 (fully exposed). */
function exposure(conditions) {
  if (!(conditions.windKt > 0)) return 0;
  return Math.min(1, conditions.placeKt / conditions.windKt);
}

/** The one wind reason at the destination, the biggest that applies: 'gusty' | 'strong' | 'crosswind' | null. */
export function windReason(conditions) {
  const exposed = exposure(conditions);
  const found = [];
  const gustKt = conditions.gustKt * exposed;
  const spreadKt = (conditions.gustKt - conditions.windKt) * exposed;
  if (gustKt >= WEATHER_GUSTY_KT && spreadKt >= WEATHER_GUST_SPREAD_KT) found.push('gusty');
  if (conditions.windKt * exposed >= WEATHER_STRONG_KT) found.push('strong');
  if (conditions.crossKt >= WEATHER_CROSSWIND_KT) found.push('crosswind');
  return biggest(found);
}

/** The sight on the way: 'fog' | 'haze' | null. */
export function sightReason(conditions) {
  if (conditions.weather === 'fog') return 'fog';
  return conditions.weather === 'haze' ? 'haze' : null;
}

/** The light: 'night' (dark now), 'dark' (dark before arrival), 'dusk' (twilight now) or null. */
export function lightReason(conditions, distanceKm) {
  if (conditions.minutesToDark <= 0 || conditions.phase === 'night') return 'night';
  if (conditions.minutesToDark < flightMinutes(distanceKm)) return 'dark';
  return conditions.phase === 'dusk' || conditions.phase === 'dawn' ? 'dusk' : null;
}

function biggest(ids) {
  let best = null;
  for (const id of ids) if (!best || WEATHER_BONUS_SHARE[id] > WEATHER_BONUS_SHARE[best]) best = id;
  return best;
}

/** Every reason that applies to a job of `distanceKm` in these conditions, the biggest share first. */
export function bonusReasons(conditions, distanceKm) {
  const ids = [windReason(conditions), sightReason(conditions), lightReason(conditions, distanceKm)];
  if (conditions.changing) ids.push('changing');
  const found = ids.filter(Boolean);
  // a stable sort: equal shares keep the order above (wind, sight, light, change)
  return found.sort((a, b) => WEATHER_BONUS_SHARE[b] - WEATHER_BONUS_SHARE[a]);
}

/** The shares of `reasons` added up, never more than WEATHER_BONUS_MAX. */
export function bonusShare(reasons) {
  let sum = 0;
  for (const id of reasons) sum += WEATHER_BONUS_SHARE[id] || 0;
  return Math.round(Math.min(WEATHER_BONUS_MAX, sum) * SHARE_STEPS) / SHARE_STEPS;
}

/** "+20 %" (with a no-break space, so it never wraps from its number). */
export function percentText(share) {
  return '+' + Math.round(share * PERCENT) + ' %';
}

/** The words for `reasons`: the one reason in full, or the two biggest in short ("fog, after dark"). */
export function reasonWords(reasons) {
  if (reasons.length === 1) return WEATHER_BONUS_TEXT[reasons[0]][0];
  return reasons.slice(0, NAMED_MAX).map(id => WEATHER_BONUS_TEXT[id][1]).join(', ');
}

function capitalized(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * The bonus of a job of `distanceKm` (the whole route) in `conditions`, or null when there is none.
 * -> { share, reasons, text: "gusty at the destination: +15 %" (the card), label: "Gusty at the destination +15 %" (the slip) }.
 */
export function weatherBonus(conditions, distanceKm) {
  const reasons = bonusReasons(cleanConditions(conditions), distanceKm);
  if (!reasons.length) return null;
  const share = bonusShare(reasons);
  const words = reasonWords(reasons);
  return { share, reasons, text: words + ': ' + percentText(share), label: capitalized(words) + ' ' + percentText(share) };
}

/** A job with its bonus in dollars (job.bonus: { share, usd, reasons, text, label }), or the job as it is. */
export function withBonus(job, bonus) {
  if (!bonus) return job;
  const usd = Math.round(job.pay * bonus.share);
  if (!(usd > 0)) return job;
  return Object.assign({}, job, { bonus: Object.assign({}, bonus, { usd }) });
}

/** What a saved job's bonus is worth keeping: the same shape, or null (a damaged one is dropped, the job kept). */
export function validBonus(bonus) {
  if (!bonus || typeof bonus !== 'object') return null;
  if (!(bonus.usd > 0) || !Number.isFinite(bonus.share)) return null;
  if (typeof bonus.text !== 'string' || typeof bonus.label !== 'string') return null;
  return { share: bonus.share, usd: Math.round(bonus.usd), reasons: Array.isArray(bonus.reasons) ? bonus.reasons.slice() : [], text: bonus.text, label: bonus.label };
}

/* ---- the conditions kept with the journey: { round, cards: { jobId: conditions } } ----
 * The conditions kept for a card are written once and never changed, and the list of them is made anew when a card
 * is added. Both are frozen to say so: the rewind's versions take a frozen object as a value and compare it with one
 * look, twice a second, where walking a list of 40 cards would cost (state-versions-model.js). */

/** Nothing kept yet. */
export function createOutlook() {
  return { round: 0, cards: Object.freeze({}) };
}

/** The kept conditions from what the store gave back; anything damaged is dropped. */
export function restoreOutlook(saved) {
  const out = createOutlook();
  if (!saved || typeof saved !== 'object' || !saved.cards || typeof saved.cards !== 'object') return out;
  out.round = Number.isFinite(saved.round) ? Math.max(0, Math.floor(saved.round)) : 0;
  const cards = {};
  for (const id of Object.keys(saved.cards)) cards[id] = Object.freeze(cleanConditions(saved.cards[id]));
  out.cards = Object.freeze(cards);
  return out;
}

/**
 * What a card's conditions are kept under (the `jobId` of keptConditions and cardConditions): its id and where it
 * goes. A posted card that is dealt another destination (a place found, a slot more on the board; board-model.js)
 * is looked at anew, for the wind at its new dock.
 */
export function keptKey(card) {
  return card.id + '>' + card.dest.id;
}

/** The conditions kept for card `jobId` in `round`, or null. */
export function keptConditions(outlook, round, jobId) {
  return outlook.round === round && outlook.cards[jobId] ? outlook.cards[jobId] : null;
}

/**
 * The conditions kept for card `jobId` in `round`, or, the first time it is asked for, those `look()` gives now,
 * kept from then on (at most `keep` cards; a new round starts afresh). -> { conditions, added }.
 */
export function cardConditions(outlook, round, jobId, look, keep) {
  if (outlook.round !== round) {
    outlook.round = round;
    outlook.cards = Object.freeze({});
  }
  if (outlook.cards[jobId]) return { conditions: outlook.cards[jobId], added: false };
  const ids = Object.keys(outlook.cards);
  const cards = {};
  for (let i = ids.length >= keep ? ids.length - keep + 1 : 0; i < ids.length; i++) cards[ids[i]] = outlook.cards[ids[i]];
  const conditions = Object.freeze(cleanConditions(look()));
  cards[jobId] = conditions;
  outlook.cards = Object.freeze(cards);
  return { conditions, added: true };
}
