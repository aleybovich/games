// Logbook and landing grades (PLAN 1.2, 1.5). Provides the 'flightlog' service and emits
// 'landing:graded' (docs/ARCHITECTURE.md 4.14). This file only wires the pure models (landing
// tracker, grading, flight tracker, logbook) and the Logbook tab to the simulator's events.
import {
  GRADE_TOAST_S,
  MENU_SECTION_ID,
  MIN_ABANDONED_FLIGHT_S,
  QUIET_TASK_IDS,
  SHOWN_ENTRIES,
  STORE_KEY,
  UNLOGGED_FAIL_TASK_IDS,
} from './config.js';
import { createExtraTotals } from './extra-totals-model.js';
import { createFlightTracker } from './flight-tracker-model.js';
import { gradeLanding } from './grading-model.js';
import { createLandingTracker, touchdownFacts } from './landing-tracker-model.js';
import {
  listEntries,
  recordCustom,
  recordFlight,
  recordMission,
  recordTouchAndGo,
  recordWaterCrash,
  restoreLog,
  savedLogSummary,
  serializeLog,
  summarizeTotals,
  trimSavedLog,
} from './logbook-model.js';
import { renderLogbook } from './logbook-view.js';

const TOAST_KIND = { A: 'good', B: 'good', C: 'info', D: 'warn', F: 'bad' };
// seconds the floats are clear of the water before the core announces a take-off (ARCHITECTURE 5)
const TAKEOFF_CONFIRM_S = 1.5;

/** Called once by js/features/index.js with the public API (docs/ARCHITECTURE.md). */
export function install(sim) {
  const plane = sim.plane;
  const log = restoreLog(sim.store.get(STORE_KEY, null));
  const landing = createLandingTracker();
  const flight = createFlightTracker();
  const extraTotals = createExtraTotals();
  const motion = { velX: 0, velZ: 0, headingDeg: 0, windX: 0, windZ: 0 };
  let lastLanding = null;
  let section = null;

  const now = () => Date.now();

  /* ---- saving and showing ---- */

  function logChanged(entry) {
    sim.store.set(STORE_KEY, serializeLog(log));
    if (section) section.refresh();
    if (entry) sim.emit('flightlog:entry', entry);
  }

  function renderSection(container) {
    const entries = listEntries(log, SHOWN_ENTRIES);
    renderLogbook(container, summarizeTotals(log.totals), entries, log.entries.length - entries.length, extraTotals.list());
  }

  // A toast ("Good landing · B 82 · Firm: 380 ft/min."); the advice is in the logbook. A crash gets none: the crash
  // screen comes up and its debrief says why (docs/ARCHITECTURE.md 4.17).
  function showGrade(result) {
    if (result.crashed || QUIET_TASK_IDS.indexOf(sim.activeTaskId()) >= 0) return;
    // "D 45 ·" stays on one line when the toast wraps
    const text = result.title + ' · ' + result.grade + '\u00a0' + result.score + '\u00a0· ' + result.note;
    sim.ui.toast(text, GRADE_TOAST_S, TOAST_KIND[result.grade]);
  }

  /* ---- flights ---- */

  function startFlight(alreadyAloftS) {
    if (!flight.isActive()) flight.start(plane.pos.x, plane.pos.z, alreadyAloftS);
  }

  /** Ends the flight under way, if any, and logs it. */
  function endFlight(outcome, gradedLanding, crashReason) {
    const figures = flight.finish(outcome);
    if (!figures) return null;
    if (outcome === 'abandoned' && figures.durationS < MIN_ABANDONED_FLIGHT_S) return null;
    return recordFlight(log, figures, gradedLanding, crashReason, now());
  }

  /* ---- landings ---- */

  function collectMotion() {
    const wind = plane.wind;
    motion.velX = plane.vel.x;
    motion.velZ = plane.vel.z;
    motion.headingDeg = plane.heading;
    motion.windX = wind ? wind.x : 0;
    motion.windZ = wind ? wind.z : 0;
    return motion;
  }

  /** Grades the landing that just ended, announces it and writes it into the logbook. */
  function finishLanding(outcome, crashReason) {
    const facts = landing.finish(outcome, crashReason);
    if (!facts) return;
    const result = gradeLanding(facts);
    result.taskId = sim.activeTaskId();
    result.at = now();
    lastLanding = result;
    const entry = result.touchAndGo
      ? recordTouchAndGo(log, result, now())
      : endFlight(result.crashed ? 'crashed' : 'landed', result, null);
    sim.emit('landing:graded', result);
    showGrade(result);
    logChanged(entry);
  }

  /* ---- events ---- */

  function onTakeoff() {
    // a long bounce is announced as a take-off too: the landing tracker decides what it was
    if (!landing.isActive()) startFlight(TAKEOFF_CONFIRM_S);
  }

  function onTouchdown(touch) {
    if (landing.isActive()) return; // the second contact of a bounce
    landing.begin(touchdownFacts(touch, collectMotion()));
  }

  function onCrash(crash) {
    if (landing.isActive()) {
      finishLanding('crashed', crash.reason);
      return;
    }
    const entry = endFlight('crashed', null, crash.reason) || recordWaterCrash(log, crash.reason, now());
    logChanged(entry);
  }

  /** The aircraft was put somewhere else: what was going on can no longer be judged. */
  function onReset(info) {
    landing.cancel();
    const entry = endFlight('abandoned', null, null);
    if (entry) logChanged(entry);
    if (info.airborne) startFlight(0);
  }

  /**
   * The flight went back in time (sim.rewind): like a reset where the aircraft is now. A landing being judged did not
   * happen and the flight under way ends; what is aloft is a new flight. A crash that is being undone stays logged.
   */
  function onRewind() {
    onReset({ airborne: plane.flying });
  }

  function onFrame(seconds) {
    if (sim.mode() !== 'fly') return;
    flight.sample(seconds, plane.pos.x, plane.pos.z, plane.altFt);
    const outcome = landing.update(seconds, plane.onWater, plane.vs);
    if (outcome) finishLanding(outcome, null);
    if (outcome === 'gone') startFlight(0);
  }

  function onTaskResult(ok, result) {
    // a mission that ends on the landing must not lose its grade
    finishLanding('settled', null);
    if (!ok && UNLOGGED_FAIL_TASK_IDS.indexOf(result.id) >= 0) return;
    const title = result.task && result.task.title ? result.task.title : result.id;
    logChanged(recordMission(log, { id: result.id, title, ok, text: result.text }, now()));
  }

  sim.on('takeoff', onTakeoff);
  sim.on('touchdown', onTouchdown);
  sim.on('crash', onCrash);
  sim.on('reset', onReset);
  sim.on('rewind', onRewind);
  sim.on('frame', onFrame);
  sim.on('task:complete', result => onTaskResult(true, result));
  sim.on('task:fail', result => onTaskResult(false, result));

  section = sim.ui.addMenuSection({ id: MENU_SECTION_ID, title: 'Logbook', render: renderSection });

  sim.provide('flightlog', {
    /** Newest first. limit: at most this many (default: all that are kept). */
    entries: limit => listEntries(log, limit),
    /** The flight totals, plus `extra`: the totals other features added ([{ id, label, value }], value as text). */
    totals: () => Object.assign(summarizeTotals(log.totals), { extra: extraTotals.list() }),
    /**
     * Another feature's own total in the Logbook tab: { id, label, value() } with value() the figure as text
     * now, or null while there is nothing to show. The feature keeps the figure; it is read when the tab is
     * drawn. Returns { remove() }, or null for a bad spec.
     */
    addTotal: spec => {
      const added = extraTotals.add(spec);
      if (added && section) section.refresh();
      return added;
    },
    /** The last graded landing (the landing:graded payload), or null. */
    lastLanding: () => (lastLanding ? Object.assign({}, lastLanding) : null),
    /** Adds another feature's entry: { type, title, detail, time, data }. Returns the stored entry or null. */
    record: entry => {
      const stored = recordCustom(log, entry, now());
      if (stored) logChanged(stored);
      return stored;
    },
    /** A saved logbook at a glance (the value of store key `flightlog`): { flights, hours, entries, lastAt, newer }. */
    saveSummary: savedLogSummary,
    /** A saved logbook with only its newest `keep` entries; the totals stay exact. */
    trimSave: trimSavedLog,
  });
}
