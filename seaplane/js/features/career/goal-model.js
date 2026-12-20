// What the pilot is working toward, in one line of the Work tab ("Next: Cargo pod · $420 to go"), and
// the work mode's totals for the logbook (jobs flown, money earned, cabins found). Pure.
import { money } from './format-model.js';
import { PLANES, UPGRADES } from './hangar-config.js';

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

function owned(hangar, id) {
  return hangar.planes.indexOf(id) >= 0 || hangar.upgrades.indexOf(id) >= 0;
}

/**
 * The next thing to save for: the cheapest upgrade or aircraft not owned yet (of two at one price the
 * one listed first), so the goal is always the nearest one. -> { id, name, priceUsd, toGoUsd (0 when
 * the money is there) }, or null when everything is bought.
 */
export function nextGoal(hangar, moneyUsd) {
  let next = null;
  for (const item of wares()) {
    if (owned(hangar, item.id)) continue;
    if (!next || item.priceUsd < next.priceUsd) next = item;
  }
  if (!next) return null;
  return Object.assign(next, { toGoUsd: Math.max(0, Math.ceil(next.priceUsd - moneyUsd)) });
}

/** "Next: Cargo pod · $420 to go", "Next: the Sea Eagle · ready to buy in the Hangar"; null without a goal. */
export function goalText(goal) {
  if (!goal) return null;
  const rest = goal.toGoUsd > 0 ? money(goal.toGoUsd) + ' to go' : 'ready to buy in the Hangar';
  return 'Next: ' + goal.name + ' · ' + rest;
}

/**
 * The totals the logbook shows for the work mode, each as text or null (left out: nothing to show yet).
 * facts: { started, jobsDone, earnedUsd, cabins }. -> [{ id, label, value }].
 */
export function workTotals(facts) {
  return [
    Object.assign({ value: facts.started ? String(facts.jobsDone) : null }, TOTAL_JOBS),
    Object.assign({ value: facts.started ? money(facts.earnedUsd) : null }, TOTAL_EARNED),
    Object.assign({ value: facts.cabins > 0 ? String(facts.cabins) : null }, TOTAL_CABINS),
  ];
}
