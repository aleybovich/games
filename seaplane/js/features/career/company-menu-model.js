// What the Work tab's Company view shows (Coast Air, ARCHITECTURE 4.18.4), as plain data for company-view.js. Pure.
import { CAPTAIN, COMPANY_NAME } from './company-config.js';
import { captainNow, shareOf } from './captain-model.js';
import { lostLine } from './company-loss-model.js';
import { money } from './format-model.js';
import { PLANES } from './hangar-config.js';
import { cargoText } from './job-model.js';

const SECONDS_PER_MINUTE = 60;
const SHARE_PERCENT = Math.round(CAPTAIN.SHARE * 100) + ' %';
const INTRO = 'Give an aircraft you own to a captain. Captains start at Home dock and, at every dock, take the '
  + 'best-paying passengers, freight or scenic tour they can carry to a dock you have found: the same boards you '
  + 'see, so a job one takes is gone for you. You keep ' + SHARE_PERCENT + ' of their pay. They earn while you play: '
  + 'never while the game is closed, paused or in a menu. Rarely, in a strong crosswind, a captain wrecks an aircraft '
  + 'near you: that aircraft is lost. A rewind to before the wreck brings it back.';
const NO_FREE_TEXT = 'No free aircraft. Buy one in the Hangar.';
const FULL_TEXT = 'Three captains fly for ' + COMPANY_NAME + '. Take an aircraft back to assign another.';

/** "4 min" (at least 1). */
export function minutes(seconds) {
  return Math.max(1, Math.ceil(seconds / SECONDS_PER_MINUTE)) + ' min';
}

/** "4 anglers", "Groceries, 220 kg": the load of a leg's job. */
function loadText(job) {
  return cargoText(job);
}

const landing = now => 'Landing at ' + now.to.name;
const taxiingIn = now => 'Taxiing to the mooring at ' + now.to.name;

/** What a job leg is doing now, by the step of its flight (captain-model.js captainNow). */
const JOB_TEXT = {
  load: now => 'Loading ' + loadText(now.job) + ' at ' + now.from.name + ' for ' + now.to.name,
  'taxi-out': now => 'Taxiing out at ' + now.from.name + ' for ' + now.to.name,
  takeoff: now => 'Taking off from ' + now.from.name + ' for ' + now.to.name,
  cruise: now => 'Flying to ' + now.to.name + ' · ' + minutes(now.leftS),
  final: landing,
  'taxi-in': taxiingIn,
  due: taxiingIn,
  unload: now => 'Unloading at ' + now.to.name,
};

/** What a leg flown empty is doing now (to a dock whose board has work). */
const FERRY_TEXT = {
  'taxi-out': now => 'Taxiing out empty at ' + now.from.name + ' for ' + now.to.name + ', where there is work',
  takeoff: now => 'Taking off empty for ' + now.to.name + ', where there is work',
  cruise: now => 'Flying empty to ' + now.to.name + ' for work · ' + minutes(now.leftS),
  final: landing,
  'taxi-in': taxiingIn,
  due: taxiingIn,
};

/**
 * "Loading 4 anglers at Fossli Landing for Seal Harbour", "Taxiing out at Fossli Landing for Seal Harbour", "Flying to
 * Seal Harbour · 3 min", "Taxiing to the mooring at Seal Harbour", "Waiting for work at Home dock".
 */
export function statusText(now) {
  if (now.phase === 'idle') return 'Waiting for work' + (now.from ? ' at ' + now.from.name : '');
  const words = (now.kind === 'job' ? JOB_TEXT : FERRY_TEXT)[now.step];
  return words ? words(now) : '';
}

/** "Job $216 · your 25 % $54", or null with no job under way. */
export function payText(job) {
  if (!job) return null;
  return 'Job ' + money(job.pay) + ' · your ' + SHARE_PERCENT + ' ' + money(shareOf(job.pay));
}

/** "Your share so far $540 · 10 jobs". */
export function totalText(captain) {
  return 'Your share so far ' + money(captain.shareUsd) + ' · ' + captain.jobs + (captain.jobs === 1 ? ' job' : ' jobs');
}

/** "Beaver C-GFLA". */
function aircraftText(aircraft) {
  const plane = aircraft && PLANES[aircraft.type];
  return aircraft ? (plane ? plane.name : aircraft.type) + ' ' + aircraft.registration : '';
}

/** One captain's card: { id, name, aircraft, status, pay, total }. */
function captainCard(captain, facts) {
  const aircraft = facts.aircraftOf(captain.aircraftId);
  const now = captainNow(captain, aircraft ? aircraft.type : 'beaver', facts.clockS);
  const shown = facts.shown && facts.shown.has(captain.id);
  return {
    id: captain.id,
    name: captain.name,
    aircraft: aircraftText(aircraft),
    status: statusText(now) + (shown ? ' · in sight' : ''),
    pay: payText(now.kind === 'job' && now.phase !== 'unload' ? now.job : null),
    total: totalText(captain),
  };
}

/**
 * The card to give an aircraft to a captain: { title, rows: [{ id, label }] (the free aircraft), note (why none can be
 * given), canAssign }.
 */
function assignCard(company, facts) {
  const full = company.captains.length >= CAPTAIN.MAX;
  const rows = full ? [] : facts.free.map(aircraft => ({ id: aircraft.id, label: aircraftText(aircraft) }));
  return {
    title: 'Assign a captain · ' + company.captains.length + ' of ' + CAPTAIN.MAX,
    rows,
    note: full ? FULL_TEXT : rows.length ? null : NO_FREE_TEXT,
    canAssign: rows.length > 0,
  };
}

/**
 * The Company view. company: work.company; facts: { clockS (the company's), free (the aircraft owned, not flown and
 * with no captain: [{ id, type, registration }]), aircraftOf(aircraftId) -> { type, registration } or null, shown (a
 * Set of the captain ids whose aircraft is in the world), notice (the note about an old save, or null) }.
 * -> { heading, intro, notice, losses: [{ n, text }] (a line per aircraft lost and not dismissed), captains, assign }.
 */
export function companyModel(company, facts) {
  const n = company.captains.length;
  return {
    heading: COMPANY_NAME + (n ? ' · ' + n + (n === 1 ? ' captain' : ' captains') : '') + (company.earnedUsd > 0 || n
      ? ' · your share ' + money(company.earnedUsd) : ''),
    intro: n ? null : INTRO,
    notice: facts.notice || null,
    losses: (company.losses || []).map(loss => ({ n: loss.n, text: lostLine(loss) })),
    captains: company.captains.map(captain => captainCard(captain, facts)),
    assign: assignCard(company, facts),
  };
}

/** The note when a captain delivers: "Coast Air: Erik delivered 4 anglers to Fossli Landing · your share +$54". */
export function deliveredText(event) {
  return COMPANY_NAME + ': ' + event.name + ' delivered ' + loadText(event.job) + ' to ' + event.to.name + ' · your share +'
    + money(event.shareUsd);
}

/** The note when an aircraft is taken back: "Erik hands back Beaver C-GFLA" and the share of a job given up part way. */
export function takenBackText(captainName, aircraft, shareUsd) {
  const back = captainName + ' hands back ' + aircraftText(aircraft);
  return shareUsd > 0 ? back + ' · your share of the part flown +' + money(shareUsd) : back;
}

/** The note when an aircraft is given: "Erik flies Beaver C-GFLA for Coast Air from Home dock". */
export function assignedText(captain, aircraft, home) {
  return captain.name + ' flies ' + aircraftText(aircraft) + ' for ' + COMPANY_NAME + ' from ' + home.name;
}
