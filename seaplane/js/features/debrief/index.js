// Crash debrief (PLAN 1.6): records the last seconds of the flight, works out at the crash why it happened
// and shows it on the crash screen next to "Rewind 30 s". A training aid, always on.
// Provides the 'debrief' service and emits 'debrief:ready' (docs/ARCHITECTURE.md 4.17). This file only wires
// the record, the analysis and the view to the simulator's events.
import {
  FLOAT_OFFSET_M,
  M_TO_FT,
  MS_TO_FPM,
  MS_TO_KT,
  RAD_TO_DEG,
  RECORD_CAPACITY,
  RECORD_EVERY_S,
  SAME_MOMENT_S,
  TIME_EPS_S,
} from './config.js';
import { analyseCrash, debriefSummary } from './debrief-model.js';
import { createDebriefView } from './debrief-view.js';
import { createFlightRecord, createSample, sampleDue } from './record-model.js';

const NOTE_OWNER = 'debrief';
const MODE_FLY = 'fly';
const WIND_OFF = 'off';
const TRIM_SETTING = 'trim';

function finiteOr(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

/** Called once by js/features/index.js with the public API (docs/ARCHITECTURE.md). */
export function install(sim) {
  const plane = sim.plane;
  const record = createFlightRecord(RECORD_CAPACITY);
  const impact = createSample();
  const view = createDebriefView(document);
  let last = null;

  /* ---- recording ---- */

  /** Ground height below the aircraft, 0 over the sea. */
  function groundBelowM() {
    const world = sim.world;
    const height = world && world.heightAt ? world.heightAt(plane.pos.x, plane.pos.z) : 0;
    return Math.max(0, finiteOr(height, 0));
  }

  /** Wind component against the heading, kt (negative: tailwind). Zero in still air. */
  function headwindKt() {
    const wind = plane.wind;
    if (!wind) return 0;
    const heading = plane.heading / RAD_TO_DEG;
    const along = wind.x * Math.sin(heading) - wind.z * Math.cos(heading);
    return -along * MS_TO_KT;
  }

  /** Sideways speed over the ground or water, kt (positive: to the right of the nose). */
  function driftKt() {
    const vel = plane.vel;
    if (!vel) return 0;
    const heading = plane.heading / RAD_TO_DEG;
    return (vel.x * Math.cos(heading) + vel.z * Math.sin(heading)) * MS_TO_KT;
  }

  /** Writes the flight state now into a sample (allocates nothing). */
  function fill(sample) {
    const groundM = groundBelowM();
    const altM = plane.pos.y - FLOAT_OFFSET_M;
    sample.t = plane.time;
    sample.iasKt = plane.ias * MS_TO_KT;
    sample.gsKt = plane.groundSpeed * MS_TO_KT;
    sample.vsFpm = plane.vs * MS_TO_FPM;
    sample.pitchDeg = plane.pitch * RAD_TO_DEG;
    sample.bankDeg = plane.bank * RAD_TO_DEG;
    sample.groundM = groundM;
    sample.altM = altM;
    sample.aglFt = Math.max(0, altM - groundM) * M_TO_FT;
    sample.flaps = plane.flaps;
    sample.throttle = plane.throttle;
    sample.rpm = plane.rpm;
    sample.stall = !!plane.stall;
    sample.onWater = !!plane.onWater;
    sample.engineOn = !!sim.aircraft.engine.running;
    sample.massKg = plane.massKg;
    sample.headwindKt = headwindKt();
    sample.driftKt = driftKt();
    return sample;
  }

  function onFrame() {
    if (sim.mode() !== MODE_FLY || plane.crashed) return;
    const newest = record.newest();
    if (newest && plane.time < newest.t - TIME_EPS_S) record.dropAfter(plane.time); // the clock went back
    if (sampleDue(record, plane.time, RECORD_EVERY_S, TIME_EPS_S)) fill(record.next());
  }

  /* ---- the crash ---- */

  /** The wind the pilot had: { speedKt, fromDeg }, or null with the Wind setting off (or no wind feature). */
  function windReport() {
    const wind = sim.service('wind');
    if (!wind || wind.level() === WIND_OFF) return null;
    const report = wind.report();
    return report ? { speedKt: report.speedKt, fromDeg: report.fromDeg } : null;
  }

  function crashContext(crash) {
    const touch = plane.lastTouch;
    const aircraft = sim.service('aircraft');
    const engine = aircraft ? aircraft.engine() : null;
    const payload = aircraft ? aircraft.payload() : null;
    return {
      touchdown: !!touch && Math.abs(touch.time - crash.time) < SAME_MOMENT_S,
      engineReason: engine && !engine.running ? engine.reason : null,
      maxTakeoffMassKg: payload ? payload.maxTakeoffMassKg : null,
      wind: windReport(),
      trimMode: sim.ui.getSetting(TRIM_SETTING) === 'manual' ? 'manual' : 'auto',
      canRewind: sim.canRewind ? sim.canRewind() : true,
    };
  }

  /** The moment of impact: the attitude now (physics stops at the crash), the speeds of the crash event. */
  function impactAt(crash) {
    fill(impact);
    impact.t = crash.time;
    impact.iasKt = finiteOr(crash.ias, 0) * MS_TO_KT;
    impact.gsKt = finiteOr(crash.gs, 0) * MS_TO_KT;
    impact.vsFpm = finiteOr(crash.vs, 0) * MS_TO_FPM;
    return impact;
  }

  function onCrash(crash) {
    last = analyseCrash(crash.reason, record.toArray(), impactAt(crash), crashContext(crash));
    sim.emit('debrief:ready', last);
  }

  /* ---- showing ---- */

  function onResultShow(info) {
    if (!info || !info.crashed || !last) return;
    view.render(last);
    sim.ui.resultNote(NOTE_OWNER, view.element);
  }

  function forget() {
    record.clear();
    last = null;
  }

  /** A rewind undoes the crash: the samples after the moment rewound to go, the debrief with them. */
  function onRewind(info) {
    record.dropAfter(info.toTime + TIME_EPS_S);
    last = null;
  }

  sim.on('frame', onFrame);
  sim.on('crash', onCrash);
  sim.on('result:show', onResultShow);
  sim.on('reset', forget);
  sim.on('task:start', forget);
  sim.on('rewind', onRewind);

  sim.provide('debrief', {
    /** The debrief of the last crash (a copy), or null when there was none since the last reset or rewind. */
    last: () => (last ? JSON.parse(JSON.stringify(last)) : null),
    /** "too fast and steep on final (sink 1,150 ft/min)", or '' when there is none or the cause is not known. */
    summary: () => debriefSummary(last),
  });
}
