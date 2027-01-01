// The words of the work task's objective panel and HUD chip. Pure.
import { BERTH_RADIUS_M, OBJECTIVE_HERE_M, OBJECTIVE_NEAR_M } from './config.js';
import { km, money } from './format-model.js';
import { cargoText, jobTitle } from './job-model.js';
import { courseTarget } from './course-model.js';
import { compassPoint } from './query-model.js';
import { runText } from './rescue-model.js';
import { nextStop } from './skill-model.js';
import { waitingAtOrigin } from './passengers-model.js';

const WORK_TITLE = 'Work';

/** "6.1 km NW": how far and which way a site ({ x, z }) lies from (x, z). */
export function bearingText(x, z, site) {
  return km(Math.hypot(site.x - x, site.z - z)) + ' ' + compassPoint(x, z, site.x, site.z);
}

/**
 * What to do at a site, with how far and which way it lies ("0.4 km N · land and taxi up to the berth"), or, the
 * aircraft there already (within OBJECTIVE_HERE_M), just what to do ("Hold still: your passengers are coming aboard").
 */
function atSite(x, z, site, words) {
  if (Math.hypot(site.x - x, site.z - z) >= OBJECTIVE_HERE_M) return bearingText(x, z, site) + ' · ' + words;
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const AT_BERTH_TEXT = 'At the berth: press UNLOAD.';
const AT_PIER_TEXT = 'At the pier: press UNLOAD.';
const SCOOP_TEXT = 'skim the water on the step above 41 kt to fill the tank';

/** "comfort 96", or the hint while the sightseers are being shaken about ("Shallower turns!"). */
function comfortWords(comfort) {
  if (!comfort) return '';
  return ' · ' + (comfort.hint ? comfort.hint + '!' : 'comfort ' + comfort.score);
}

function sightWords(job, stop, near, facts) {
  return stop.label + ' (' + (stop.index + 1) + '\u00a0of\u00a0' + stop.of + '): fly past low' + comfortWords(facts.comfort);
}

/**
 * People to pick up (survivors, or the passengers of a job still on the dock it was taken at): what they ask for when
 * they are busy with the aircraft, else how to come to them.
 */
function pickupWords(job, stop, near, facts) {
  if (facts.people) return facts.people;
  if (!job.skill || job.skill.kind !== 'rescue') return near ? 'lay a float against the dock for ' + job.goods : job.goods + ' wait there: pick them up';
  const run = job.skill.run;
  if (!near) return runText(run) + ': pick them up';
  return run.at.kind === 'boat' ? 'land near the skiff, taxi up and stop' : 'land, taxi up and lay a float against the dock';
}

/** A fire: fill the tank on the step, then the cue for the drop. */
function fireWords(job, stop, near, facts) {
  const bomber = facts.bomber;
  if (!bomber) return 'scoop water, then drop it on the fire';
  const last = bomber.last ? ' Last drop: ' + bomber.last + '.' : '';
  return bomber.scooping ? SCOOP_TEXT + '.' + last : bomber.cue;
}

function destWords(job, stop, near, facts) {
  const kind = job.skill.kind;
  if (kind === 'rescue') return facts.people || (near ? 'land and lay a float against the dock' : job.goods + ' aboard');
  if (job.dest.berthless) return near ? 'land, taxi up to the pier and stop' : cargoText(job) + ' · outpost pier, no board';
  const how = near ? 'land and taxi up to the berth' : job.goods + ' aboard';
  return how + (kind === 'scenic' ? comfortWords(facts.comfort) : '');
}

const STEP_WORDS = { sight: sightWords, pickup: pickupWords, fire: fireWords, dest: destWords };

/** The tank of a water bomber job while it fills, 0..1; null when no bar is wanted. */
function tankProgress(facts) {
  return facts.bomber && facts.bomber.scooping ? facts.bomber.tank : null;
}

/** A special job (skill-model.js): the next stop (a sight, the survivors, the fire, the destination) and what to do there. */
function skillObjective(facts) {
  const job = facts.job;
  const title = jobTitle(job);
  if (facts.atEnd) return { title, text: job.dest.berthless ? AT_PIER_TEXT : AT_BERTH_TEXT };
  const stop = nextStop(job);
  const near = Math.hypot(stop.x - facts.x, stop.z - facts.z) < OBJECTIVE_NEAR_M;
  const text = atSite(facts.x, facts.z, stop, STEP_WORDS[stop.step](job, stop, near, facts));
  return { title, text, progress: stop.step === 'fire' ? tankProgress(facts) : null };
}

function jobObjective(facts) {
  const job = facts.job;
  if (job.skill || waitingAtOrigin(job)) return skillObjective(facts);
  const title = jobTitle(job);
  if (facts.dock && facts.dock.id === job.dest.id) return { title, text: AT_BERTH_TEXT };
  const distanceM = Math.hypot(job.dest.x - facts.x, job.dest.z - facts.z);
  if (distanceM < OBJECTIVE_NEAR_M) return { title, text: atSite(facts.x, facts.z, job.dest, 'land and taxi up to the berth.') };
  return { title, text: bearingText(facts.x, facts.z, job.dest) + ' · ' + cargoText(job) };
}

/** The dock the pilot picked on the map: the way there, and close to it how to come in. */
function courseObjective(facts) {
  const { x, z, course } = facts;
  const near = Math.hypot(course.x - x, course.z - z) < OBJECTIVE_NEAR_M;
  if (near) return { title: course.name, text: atSite(x, z, course, 'land and taxi up to the berth.') };
  return { title: course.name, text: bearingText(x, z, course) + ' · follow the green mark.' };
}

function idleObjective(facts) {
  if (facts.dock) return { title: facts.dock.name, text: 'Press BOARD for the jobs posted here.' };
  if (facts.course) return courseObjective(facts);
  const near = facts.nearestDock;
  if (!near) return { title: WORK_TITLE, text: 'Fly to a dock and taxi up to its berth for work.' };
  return { title: WORK_TITLE, text: 'Work is posted at docks: ' + near.name + ', ' + bearingText(facts.x, facts.z, near) + '.' };
}

/**
 * facts: { x, z (the aircraft), job (or null), dock: the site whose berth the aircraft sits at (or
 * null), course: the dock the pilot picked on the map (or null), nearestDock: { name, x, z } the nearest dock known (or null); for a special job also atEnd (it can be
 * unloaded here), comfort ({ score, hint } of a scenic job's sightseers, or null), bomber ({ scooping, tank, cue,
 * last } of a water bomber job, or null) and people (what a rescue's survivors or a job's passengers ask for now,
 * or ''); notice: words
 * that come before all else (a fuel leak and its mechanic), or '' }. -> { title, text, progress (0..1 for a bar, or
 * null) }.
 */
export function objectiveFor(facts) {
  const normal = facts.job ? jobObjective(facts) : idleObjective(facts);
  return { title: normal.title, text: facts.notice || normal.text, progress: facts.notice || normal.progress == null ? null : normal.progress };
}

/**
 * The dock the idle objective sends the pilot to, as the navigation target: { id, x, y, z, label (its name) }: the one
 * the pilot picked on the map (kind 'picked', the green marker: courseTarget; also at another dock's berth), else the
 * nearest, the yellow marker of the HUD and the map. null with a job aboard (its stop is the target), at a dock's berth (BOARD is
 * there), within BERTH_RADIUS_M of the dock (there already: a resume at a berth, before it counts as arrived) or with
 * no dock known. facts: as objectiveFor's ({ x, z, job, dock, nearestDock }).
 */
export function dockTargetFor(facts) {
  const near = facts.nearestDock;
  if (facts.job) return null;
  if (facts.course) return courseTarget(facts);
  if (facts.dock || !near) return null;
  if (Math.hypot(near.x - facts.x, near.z - facts.z) <= BERTH_RADIUS_M) return null;
  return { id: near.id, x: near.x, y: 0, z: near.z, label: near.name };
}

/** "$1,240" or, with a job, "$1,240 · 6.1 km" to go (not "0.0 km" there: within OBJECTIVE_HERE_M, the cash alone). */
export function chipText(moneyUsd, distanceM) {
  const cash = money(moneyUsd);
  return Number.isFinite(distanceM) && distanceM >= OBJECTIVE_HERE_M ? cash + ' · ' + km(distanceM) : cash;
}
