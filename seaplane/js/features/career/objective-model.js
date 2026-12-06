// The words of the work task's objective panel and HUD chip. Pure.
import { OBJECTIVE_NEAR_M } from './config.js';
import { km, money } from './format-model.js';
import { cargoText, jobTitle } from './job-model.js';
import { compassPoint } from './query-model.js';
import { nextStop } from './skill-model.js';

const WORK_TITLE = 'Work';

/** "6.1 km NW": how far and which way a site ({ x, z }) lies from (x, z). */
export function bearingText(x, z, site) {
  return km(Math.hypot(site.x - x, site.z - z)) + ' ' + compassPoint(x, z, site.x, site.z);
}

const AT_BERTH_TEXT = 'At the berth: press UNLOAD.';
const AT_BUOY_TEXT = 'At the buoy: press UNLOAD.';

/** "comfort 96", or the hint while the sightseers are being shaken about ("Shallower turns!"). */
function comfortWords(comfort) {
  if (!comfort) return '';
  return ' · ' + (comfort.hint ? comfort.hint + '!' : 'comfort ' + comfort.score);
}

function sightWords(job, stop, near, comfort) {
  return stop.label + ' (' + (stop.index + 1) + '\u00a0of\u00a0' + stop.of + '): fly past low' + comfortWords(comfort);
}

function pickupWords(job, stop, near) {
  return near ? 'land near the skiff, taxi up and stop' : job.goods + ' adrift: pick them up';
}

function destWords(job, stop, near, comfort) {
  if (job.dest.berthless) return near ? 'land on the lake, stop at the yellow buoy' : cargoText(job) + ' · no dock: stop at the buoy';
  const how = near ? 'land and taxi up to the berth' : job.goods + ' aboard';
  return how + (job.skill.kind === 'scenic' ? comfortWords(comfort) : '');
}

const STEP_WORDS = { sight: sightWords, pickup: pickupWords, dest: destWords };

/** A skill job (skill-model.js): the next stop (a sight, the pickup, the destination) and what to do there. */
function skillObjective(facts) {
  const job = facts.job;
  const title = jobTitle(job);
  if (facts.atEnd) return { title, text: job.dest.berthless ? AT_BUOY_TEXT : AT_BERTH_TEXT };
  const stop = nextStop(job);
  const near = Math.hypot(stop.x - facts.x, stop.z - facts.z) < OBJECTIVE_NEAR_M;
  return { title, text: bearingText(facts.x, facts.z, stop) + ' · ' + STEP_WORDS[stop.step](job, stop, near, facts.comfort) };
}

function jobObjective(facts) {
  const job = facts.job;
  if (job.skill) return skillObjective(facts);
  const title = jobTitle(job);
  if (facts.dock && facts.dock.id === job.dest.id) return { title, text: AT_BERTH_TEXT };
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
 * null), nearestDock: { name, x, z } the nearest dock known (or null); for a skill job also atEnd (it can be
 * unloaded here) and comfort ({ score, hint } of a scenic job's sightseers, or null) }. -> { title, text }.
 */
export function objectiveFor(facts) {
  return facts.job ? jobObjective(facts) : idleObjective(facts);
}

/** "$1,240" or, with a job, "$1,240 · 6.1 km" to go. */
export function chipText(moneyUsd, distanceM) {
  const cash = money(moneyUsd);
  return Number.isFinite(distanceM) ? cash + ' · ' + km(distanceM) : cash;
}
