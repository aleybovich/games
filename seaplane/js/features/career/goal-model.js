// What the pilot is working toward, in one line of the Work tab ("Next: Cargo pod · $420 to go"), and
// the work mode's totals for the logbook (jobs flown, money earned, cabins found). Pure.
import { CAPTAIN, COMPANY_NAME, COMPANY_TOTAL } from './company-config.js';
import { money } from './format-model.js';
import { FLEET, PLANES, UPGRADES } from './hangar-config.js';
import { ownsType } from './hangar-model.js';

const TOTAL_JOBS = { id: 'work-jobs', label: 'Jobs' };
const TOTAL_EARNED = { id: 'work-earned', label: 'Earned' };
const TOTAL_CABINS = { id: 'work-cabins', label: 'Cabins' };

/** Everything that does something for the money (paint is for looks, never a goal): [{ id, name, priceUsd }]. */
function wares() {
  const list = UPGRADES.map(upgrade => ({ id: upgrade.id, name: upgrade.name, priceUsd: upgrade.priceUsd }));
  // an aircraft reads better with its article: "Next: the Sea Eagle"
  for (const id of Object.keys(PLANES)) list.push({ id, name: 'the ' + PLANES[id].name, priceUsd: PLANES[id].priceUsd });
  return list;
}

/** An upgrade fitted, or an aircraft type the fleet has one of (a second of a type is never the goal). */
function owned(hangar, id) {
  return ownsType(hangar, id) || hangar.upgrades.indexOf(id) >= 0;
}

/**
 * One more Beaver for a Coast Air captain, as a ware: while the fleet has fewer aircraft than the player's own and one
 * for each captain that can fly (CAPTAIN.MAX), and room in the hangar; else null.
 */
function aircraftForCaptain(hangar) {
  const wanted = Math.min(FLEET.MAX_AIRCRAFT, 1 + CAPTAIN.MAX);
  if (hangar.fleet.length >= wanted) return null;
  return { id: 'beaver', name: 'a Beaver for a ' + COMPANY_NAME + ' captain', priceUsd: PLANES.beaver.priceUsd, where: 'Hangar' };
}

/**
 * The next thing to save for: the cheapest upgrade or aircraft type not owned yet (of two at one price the one listed
 * first), and once the hangar is bought out one more Beaver to give to a Coast Air captain, until there is an
 * aircraft for each. -> { id, name, priceUsd, where ('Hangar'), toGoUsd (0 when the money is there) }, or null when
 * everything is bought.
 */
export function nextGoal(hangar, moneyUsd) {
  let next = null;
  for (const item of wares()) {
    if (owned(hangar, item.id)) continue;
    if (!next || item.priceUsd < next.priceUsd) next = Object.assign(item, { where: 'Hangar' });
  }
  if (!next) next = aircraftForCaptain(hangar);
  if (!next) return null;
  return Object.assign(next, { toGoUsd: Math.max(0, Math.ceil(next.priceUsd - moneyUsd)) });
}

/**
 * "Next: Cargo pod · $420 to go", "Next: the Sea Eagle · ready to buy in the Hangar", "Next: a Beaver for a Coast Air
 * captain · ready to buy in the Hangar"; null without a goal.
 */
export function goalText(goal) {
  if (!goal) return null;
  const rest = goal.toGoUsd > 0 ? money(goal.toGoUsd) + ' to go' : 'ready to buy in the Hangar';
  return 'Next: ' + goal.name + ' · ' + rest;
}

/**
 * The totals the logbook shows for the work mode, each as text or null (left out: nothing to show yet).
 * facts: { started, jobsDone, earnedUsd, cabins, captains, companyUsd (the player's share of Coast Air's jobs) }.
 * -> [{ id, label, value }].
 */
export function workTotals(facts) {
  return [
    Object.assign({ value: facts.started ? String(facts.jobsDone) : null }, TOTAL_JOBS),
    Object.assign({ value: facts.started ? money(facts.earnedUsd) : null }, TOTAL_EARNED),
    Object.assign({ value: facts.cabins > 0 ? String(facts.cabins) : null }, TOTAL_CABINS),
    Object.assign({ value: facts.started && (facts.captains > 0 || facts.companyUsd > 0) ? money(facts.companyUsd) : null }, COMPANY_TOTAL),
  ];
}
