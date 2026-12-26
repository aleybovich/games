// The logbook: entries (newest last, capped) and running totals that stay exact when old
// entries are dropped. Pure: no DOM, no BABYLON, no sim; the caller supplies the clock.
//
// Every entry is { type, title, detail, time } plus an optional `data` object, so the Logbook
// tab can show entries of any type, including those other features add through record().
import { MAX_ENTRIES, STORE_VERSION } from './config.js';
import { gradeForScore } from './grading-model.js';

const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;
const METRES_PER_KM = 1000;
const TOTAL_FIELDS = [
  'flights', 'flightSeconds', 'distanceM', 'landings', 'scoreSum', 'bestScore', 'crashes',
  'missionsCompleted', 'missionsFailed',
];

/* ---------- creating, saving, restoring ---------- */

export function emptyTotals() {
  const totals = {};
  for (const field of TOTAL_FIELDS) totals[field] = 0;
  return totals;
}

export function createLog() {
  return { totals: emptyTotals(), entries: [] };
}

function cleanNumber(value) {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function cleanText(value) {
  return value == null ? '' : String(value);
}

function cleanEntry(entry) {
  if (!entry || typeof entry !== 'object' || !entry.type) return null;
  const clean = {
    type: cleanText(entry.type),
    title: cleanText(entry.title),
    detail: cleanText(entry.detail),
    time: Number.isFinite(entry.time) ? entry.time : 0,
  };
  if (entry.data && typeof entry.data === 'object') clean.data = entry.data;
  return clean;
}

/**
 * Builds a log from whatever was saved: missing or damaged parts become empty, unknown
 * fields are ignored, the entry cap is applied. Never throws.
 */
export function restoreLog(saved) {
  const log = createLog();
  if (!saved || typeof saved !== 'object') return log;
  const totals = saved.totals && typeof saved.totals === 'object' ? saved.totals : {};
  for (const field of TOTAL_FIELDS) log.totals[field] = cleanNumber(totals[field]);
  const entries = Array.isArray(saved.entries) ? saved.entries : [];
  log.entries = entries.map(cleanEntry).filter(Boolean).slice(-MAX_ENTRIES);
  return log;
}

/** The object to hand to the store. */
export function serializeLog(log) {
  return { v: STORE_VERSION, totals: Object.assign({}, log.totals), entries: log.entries };
}

/* ---------- a save at a glance ---------- */

/**
 * What a saved logbook holds, without loading it (the Settings tab's export and import show it): { flights, hours,
 * entries, lastAt (the time of the newest entry, 0 for none), newer (written by a game with a later logbook format) }.
 */
export function savedLogSummary(saved) {
  const log = restoreLog(saved);
  let lastAt = 0;
  for (const entry of log.entries) lastAt = Math.max(lastAt, entry.time);
  const newer = !!saved && typeof saved === 'object' && Number.isFinite(saved.v) && saved.v > STORE_VERSION;
  return { flights: log.totals.flights, hours: log.totals.flightSeconds / SECONDS_PER_HOUR, entries: log.entries.length, lastAt, newer };
}

/** A saved logbook with only its newest `keep` entries (a copy; the totals stay as they are, so they stay exact). */
export function trimSavedLog(saved, keep) {
  if (!saved || typeof saved !== 'object' || !Array.isArray(saved.entries)) return saved;
  const count = Math.max(0, Math.floor(keep));
  return Object.assign({}, saved, { entries: count ? saved.entries.slice(-count) : [] });
}

/* ---------- texts ---------- */

/** '0:42' below an hour of minutes:seconds, '1 h 05 min' from an hour on. */
export function formatDuration(seconds) {
  const whole = Math.max(0, Math.round(seconds));
  if (whole < SECONDS_PER_HOUR) {
    return Math.floor(whole / SECONDS_PER_MINUTE) + ':' + String(whole % SECONDS_PER_MINUTE).padStart(2, '0');
  }
  const minutes = Math.floor((whole % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE);
  return Math.floor(whole / SECONDS_PER_HOUR) + ' h ' + String(minutes).padStart(2, '0') + ' min';
}

export function formatKm(metres) {
  return (metres / METRES_PER_KM).toFixed(1) + ' km';
}

function formatFt(feet) {
  return Math.round(feet / 10) * 10 + ' ft';
}

function gradeText(landing) {
  return landing.grade + ' (' + landing.score + ')';
}

function flightTitle(flight, landing) {
  const base = 'Flight ' + formatDuration(flight.durationS);
  if (flight.outcome === 'crashed') return base + ' · crashed';
  if (flight.outcome === 'abandoned') return base + ' · not completed';
  return landing ? base + ' · landing ' + gradeText(landing) : base;
}

function flightDetail(flight, landing, crashReason) {
  const figures = formatKm(flight.distanceM) + ' · max ' + formatFt(flight.maxAltFt);
  if (landing) return figures + ' · ' + landing.feedback;
  if (crashReason) return figures + ' · ' + crashReason;
  return figures;
}

/* ---------- adding entries ---------- */

function push(log, entry) {
  log.entries.push(entry);
  if (log.entries.length > MAX_ENTRIES) log.entries.splice(0, log.entries.length - MAX_ENTRIES);
  return entry;
}

function landingData(landing) {
  return {
    score: landing.score,
    grade: landing.grade,
    sinkFpm: Math.round(landing.sinkFpm),
    pitchDeg: Math.round(landing.pitchDeg * 10) / 10,
    bankDeg: Math.round(landing.bankDeg * 10) / 10,
    speedKt: Math.round(landing.speedKt),
    bounces: landing.bounces,
    crosswindKt: Math.round(Math.abs(landing.crosswindKt || 0)),
  };
}

/** Counts a graded landing. A crash is no landing: it counts as a crash instead. */
function countLanding(totals, landing) {
  if (landing.crashed) return;
  totals.landings += 1;
  totals.scoreSum += landing.score;
  if (landing.score > totals.bestScore) totals.bestScore = landing.score;
}

/**
 * Logs a flight that ended. flight: { durationS, distanceM, maxAltFt, outcome } with outcome
 * 'landed' | 'crashed' | 'abandoned'; landing: the graded landing or null; crashReason for a
 * crash that was no landing (hit the terrain).
 */
export function recordFlight(log, flight, landing, crashReason, time) {
  log.totals.flights += 1;
  log.totals.flightSeconds += flight.durationS;
  log.totals.distanceM += flight.distanceM;
  if (flight.outcome === 'crashed') log.totals.crashes += 1;
  if (landing) countLanding(log.totals, landing);
  const data = {
    durationS: Math.round(flight.durationS),
    distanceM: Math.round(flight.distanceM),
    maxAltFt: Math.round(flight.maxAltFt),
    outcome: flight.outcome,
  };
  if (landing) data.landing = landingData(landing);
  return push(log, {
    type: 'flight',
    title: flightTitle(flight, landing),
    detail: flightDetail(flight, landing, crashReason),
    time,
    data,
  });
}

/** Logs a landing after which the flight went on (touch-and-go). */
export function recordTouchAndGo(log, landing, time) {
  countLanding(log.totals, landing);
  return push(log, {
    type: 'landing',
    title: 'Touch-and-go · ' + gradeText(landing),
    detail: landing.feedback,
    time,
    data: landingData(landing),
  });
}

/** Logs a crash that happened outside a flight (run aground while taxiing). */
export function recordWaterCrash(log, reason, time) {
  log.totals.crashes += 1;
  return push(log, { type: 'crash', title: 'Crashed on the water', detail: cleanText(reason), time });
}

/** Logs a mission result. mission: { id, title, ok, text }. */
export function recordMission(log, mission, time) {
  if (mission.ok) log.totals.missionsCompleted += 1;
  else log.totals.missionsFailed += 1;
  return push(log, {
    type: 'mission',
    title: cleanText(mission.title) + (mission.ok ? ' · complete' : ' · failed'),
    detail: cleanText(mission.text),
    time,
    data: { id: mission.id, ok: !!mission.ok },
  });
}

/**
 * Logs an entry of another feature's own type: { type, title, detail, time, data }.
 * Only type is required; time defaults to `now`. Returns the stored entry, or null for a bad one.
 */
export function recordCustom(log, entry, now) {
  const clean = cleanEntry(entry);
  if (!clean) return null;
  if (!Number.isFinite(entry.time)) clean.time = now;
  return push(log, clean);
}

/* ---------- reading ---------- */

/** The entries, newest first, as a new array. limit: at most this many. */
export function listEntries(log, limit) {
  const newestFirst = log.entries.slice().reverse();
  return limit > 0 ? newestFirst.slice(0, limit) : newestFirst;
}

/** The totals with the figures derived from them (hours, average and best grade). */
export function summarizeTotals(totals) {
  const hasLandings = totals.landings > 0;
  const averageScore = hasLandings ? Math.round(totals.scoreSum / totals.landings) : null;
  return {
    flights: totals.flights,
    flightSeconds: totals.flightSeconds,
    hours: totals.flightSeconds / SECONDS_PER_HOUR,
    distanceKm: totals.distanceM / METRES_PER_KM,
    landings: totals.landings,
    averageScore,
    averageGrade: hasLandings ? gradeForScore(averageScore, false) : null,
    bestScore: hasLandings ? totals.bestScore : null,
    bestGrade: hasLandings ? gradeForScore(totals.bestScore, false) : null,
    crashes: totals.crashes,
    missionsCompleted: totals.missionsCompleted,
    missionsFailed: totals.missionsFailed,
  };
}
