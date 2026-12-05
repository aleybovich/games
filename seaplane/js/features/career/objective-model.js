// The words of the work task's objective panel and HUD chip. Pure.
import { OBJECTIVE_NEAR_M } from './config.js';
import { km, money } from './format-model.js';
import { cargoText, jobTitle } from './job-model.js';
import { compassPoint } from './query-model.js';

const WORK_TITLE = 'Work';

/** "6.1 km NW": how far and which way a site ({ x, z }) lies from (x, z). */
export function bearingText(x, z, site) {
  return km(Math.hypot(site.x - x, site.z - z)) + ' ' + compassPoint(x, z, site.x, site.z);
}

function jobObjective(facts) {
  const job = facts.job;
  const title = jobTitle(job);
  if (facts.dock && facts.dock.id === job.dest.id) return { title, text: 'At the berth: press UNLOAD.' };
  const distanceM = Math.hypot(job.dest.x - facts.x, job.dest.z - facts.z);
  const where = bearingText(facts.x, facts.z, job.dest);
  if (distanceM < OBJECTIVE_NEAR_M) return { title, text: where + ' · land and taxi up to the berth.' };
  return { title, text: where + ' · ' + cargoText(job) };
}

function idleObjective(facts) {
  if (facts.dock) return { title: facts.dock.name, text: 'Press BOARD for the jobs posted here.' };
  const near = facts.nearestDock;
  if (!near) return { title: WORK_TITLE, text: 'Fly to a dock and taxi up to its berth for work.' };
  return { title: WORK_TITLE, text: 'Work is posted at docks: ' + near.name + ', ' + bearingText(facts.x, facts.z, near) + '.' };
}

/**
 * facts: { x, z (the aircraft), job (or null), dock: the site whose berth the aircraft sits at (or
 * null), nearestDock: { name, x, z } the nearest dock known (or null) }. -> { title, text }.
 */
export function objectiveFor(facts) {
  return facts.job ? jobObjective(facts) : idleObjective(facts);
}

/** "$1,240" or, with a job, "$1,240 · 6.1 km" to go. */
export function chipText(moneyUsd, distanceM) {
  const cash = money(moneyUsd);
  return Number.isFinite(distanceM) ? cash + ' · ' + km(distanceM) : cash;
}
