// Landing school: wires the phase machine, the autopilot, the coaching and the messages to the task runner.
// Two tasks share it: Watch (the instructor flies the circuit and says what and why) and Guided (the pilot flies,
// the instructor coaches). Touching the controls in Watch takes over (Guided from there); SHOW ME in Guided hands
// back (Watch from there).

import * as CFG from './config.js';
import { bearingDeg, offLineM, takeoffStart, toLocal, toWorld } from './circuit-model.js';
import { chooseCircuit } from './site-model.js';
import {
  createPhaseMachine, createTargets, cueText, isFinished, jumpToPhase, phaseAt, phaseIndex, phaseTargets, stepPhase,
} from './phase-model.js';
import { createAutopilot, primeAutopilot, stepAutopilot } from './autopilot-model.js';
import { adviceText, coachAdvice, createCoach, resetCoach } from './coach-model.js';
import { createCaptions, interruptWith, offerMessage, queueMessage, resetCaptions, tickCaptions } from './caption-model.js';
import { lessonResult, phaseLabel, phaseSummary } from './lesson-model.js';
import { createCaption, createPhaseChip } from './lesson-view.js';
import { addCircuitLayer, placeMarkers } from './circuit-view.js';

const D2R = Math.PI / 180;
const { UNITS } = CFG;
/** after stopping, wait this long at most for the flight log's grade (s) */
const GRADE_WAIT_S = 4;

const LINES = Object.freeze({
  youHave: { id: 'you-have-control', text: 'You have control', kind: 'say' },
  iHave: { id: 'i-have-control', text: 'I have control: watch', kind: 'say' },
});

/** The flight as the models read it (phase-model.js), filled in place from sim.plane. */
function createFlight() {
  return {
    x: 0, z: 0, along: 0, cross: 0, heightM: 0, kt: 0, vsMs: 0, pitchDeg: 0, bankDeg: 0, headingDeg: 0, trackDeg: 0,
    gsMs: 0, flaps: 0, flapPos: 0, throttle: 0, onWater: true, airTimeS: 0, waterTimeS: 0, stall: false,
    windX: 0, windZ: 0, pitchRateRad: 0,
  };
}

function readFlight(plane, circuit, f) {
  f.x = plane.pos.x;
  f.z = plane.pos.z;
  toLocal(circuit, f.x, f.z, f);
  f.heightM = plane.pos.y - UNITS.FLOAT_DEPTH_M;
  f.kt = plane.kt;
  f.vsMs = plane.vs;
  f.pitchDeg = plane.pitch / D2R;
  f.bankDeg = plane.bank / D2R;
  f.headingDeg = plane.heading;
  f.gsMs = plane.groundSpeed;
  f.trackDeg = f.gsMs > 1 ? bearingDeg(plane.vel.x, plane.vel.z) : f.headingDeg;
  f.flaps = plane.flaps;
  f.flapPos = plane.flapPos;
  f.throttle = plane.throttle;
  f.onWater = plane.onWater;
  f.airTimeS = plane.airTime;
  f.waterTimeS = plane.waterTime;
  f.stall = plane.stall;
  f.windX = plane.wind ? plane.wind.x : 0;
  f.windZ = plane.wind ? plane.wind.z : 0;
  f.pitchRateRad = plane.angVel.x;
  return f;
}

function windForPlanning(sim) {
  const wind = sim.service('wind');
  if (!wind || wind.level() === 'off') return null;
  return wind.report();
}

/**
 * createSchool(sim, coachingLevel) -> { watchTask, guidedTask, rewindState }
 * coachingLevel() -> 'full' | 'light' (the setting).
 */
export function createSchool(sim, coachingLevel) {
  let run = null; // the lesson in progress; null between lessons
  const command = { pitch: 0, roll: 0, yaw: 0, throttle: 0, flaps: 0 };
  const coachPad = { pitch: 0, roll: 0, throttle: 0, flying: true };
  const targetPoint = { x: 0, y: 0, z: 0 };
  const worldPoint = {};

  /* ---------------- the autopilot ---------------- */

  function autopilotStep(dt) {
    readFlight(sim.plane, run.circuit, run.flight);
    phaseTargets(run.machine, run.flight, run.circuit, CFG, run.targets);
    return stepAutopilot(run.autopilot, run.flight, run.targets, run.circuit, dt, CFG, command);
  }

  // The instructor starts an engine the pilot left off (Engine at start: Off): a lesson starts with it running.
  function startEngineForInstructor() {
    const aircraft = sim.service('aircraft');
    if (aircraft && aircraft.startEngine) aircraft.startEngine();
  }

  function engageAutopilot(ctx) {
    startEngineForInstructor();
    primeAutopilot(run.autopilot, readFlight(sim.plane, run.circuit, run.flight));
    ctx.autopilot(autopilotStep);
  }

  /* ---------------- who flies ---------------- */

  function setLesson(ctx, lesson) {
    run.lesson = lesson;
    if (lesson === 'watch') {
      engageAutopilot(ctx);
      ctx.action('TAKE OVER', () => takeOver(ctx));
    } else {
      ctx.autopilot(null);
      ctx.coach(null);
      ctx.action('SHOW ME', () => handBack(ctx));
    }
  }

  function takeOver(ctx) {
    if (!run || run.lesson !== 'watch') return;
    if (run.tookPhase == null) run.tookPhase = run.machine.phase;
    setLesson(ctx, 'guided');
    resetCoach(run.coach);
    interruptWith(run.captions, LINES.youHave, ctx.time, CFG.CAPTION);
  }

  function handBack(ctx) {
    if (!run || run.lesson !== 'guided') return;
    setLesson(ctx, 'watch');
    interruptWith(run.captions, LINES.iHave, ctx.time, CFG.CAPTION);
  }

  function onPilotInput() {
    if (run && run.lesson === 'watch' && run.ctx) takeOver(run.ctx);
  }

  /* ---------------- planning ---------------- */

  function plan(ctx) {
    const choice = chooseCircuit(ctx.world.heightAt, ctx.world.home, windForPlanning(sim), ctx.rand, CFG);
    run.circuit = choice.circuit;
    const start = takeoffStart(run.circuit);
    ctx.placeOnWater(start, run.circuit.headingDeg * D2R);
    startEngineForInstructor(); // a lesson starts with the engine running, whatever Engine at start says
    placeMarkers(ctx.world, run.circuit, CFG.MARKERS, UNITS.FLOAT_DEPTH_M);
    readFlight(sim.plane, run.circuit, run.flight);
    jumpToPhase(run.machine, 'prepare');
    phaseTargets(run.machine, run.flight, run.circuit, CFG, run.targets);
    sayCues(ctx);
    sim.emit('school:planned', {
      x: run.circuit.tdX, z: run.circuit.tdZ, headingDeg: run.circuit.headingDeg, side: run.circuit.side, found: choice.found,
    });
    setLesson(ctx, run.lesson);
  }

  /* ---------------- each frame ---------------- */

  function sayCues(ctx) {
    const due = run.machine.due;
    for (let i = 0; i < due.length; i++) {
      const cue = due[i];
      queueMessage(run.captions, { id: cue.id, text: cueText(cue, run.lesson, run.circuit, CFG), kind: 'say' }, ctx.time, CFG.CAPTION);
      sim.emit('school:cue', { id: cue.id, phase: run.machine.phase, lesson: run.lesson });
    }
  }

  function coach(ctx, dt) {
    const level = coachingLevel() === 'light' ? 'light' : 'full';
    const active = coachAdvice(run.coach, run.flight, run.targets, run.machine, run.circuit, dt, CFG);
    for (let i = 0; i < active.length; i++) {
      const rule = active[i];
      const text = adviceText(rule, run.flight, run.targets, run.machine, run.circuit, CFG);
      if (offerMessage(run.captions, { id: rule.id, text, kind: 'fix' }, ctx.time, CFG.COACH.GAP_S[level], CFG.COACH.REPEAT_S[level], CFG.CAPTION)) {
        sim.emit('school:advice', { id: rule.id, text, phase: run.machine.phase });
        break;
      }
    }
  }

  function showTarget(ctx) {
    const t = run.targets;
    toWorld(run.circuit, t.nextAlong, t.nextCross, worldPoint);
    targetPoint.x = worldPoint.x;
    targetPoint.z = worldPoint.z;
    targetPoint.y = t.nextHeightM + UNITS.FLOAT_DEPTH_M;
    ctx.target(run.machine.phase === 'rollout' || run.machine.phase === 'stopped' ? null : targetPoint);
  }

  function showCoachPad(ctx) {
    if (run.lesson !== 'watch') return;
    coachPad.pitch = command.pitch;
    coachPad.roll = command.roll;
    coachPad.throttle = command.throttle;
    ctx.coach(coachPad);
  }

  function show(ctx) {
    const message = tickCaptions(run.captions, ctx.time, CFG.CAPTION);
    run.caption.update(message, run.captions.serial);
    run.chip.set(phaseLabel(run.machine.phase), phaseSummary(run.machine.phase, run.circuit, CFG));
    showTarget(ctx);
    showCoachPad(ctx);
  }

  function noteTouchdown(touch) {
    if (!run || !run.circuit) return;
    run.touch = { sinkFpm: -touch.vs * UNITS.FPM_PER_MS, speedKt: touch.ias * UNITS.KT_PER_MS, x: touch.x, z: touch.z };
    run.lessonAtTouchdown = run.lesson;
    run.graded = null;
  }

  function noteGrade(result) {
    if (run && !result.crashed && !result.touchAndGo) run.graded = result;
  }

  function finish(ctx) {
    if (run.stoppedAt == null) run.stoppedAt = ctx.time;
    const waited = ctx.time - run.stoppedAt;
    if (!run.graded && sim.service('flightlog') && waited < GRADE_WAIT_S) return;
    const touch = run.touch || { sinkFpm: 0, speedKt: 0, x: sim.plane.pos.x, z: sim.plane.pos.z };
    const landing = run.graded || touch;
    const result = lessonResult({
      landing,
      offLineM: offLineM(run.circuit.legs.final, touch.x, touch.z),
      lessonAtTouchdown: run.lessonAtTouchdown || run.lesson,
      tookPhase: run.tookPhase,
    });
    ctx.complete(result.text, result.stats);
  }

  function update(ctx, dt) {
    if (!run) return;
    if (!run.circuit) {
      plan(ctx);
      return;
    }
    readFlight(sim.plane, run.circuit, run.flight);
    stepPhase(run.machine, run.flight, run.circuit, dt, CFG);
    phaseTargets(run.machine, run.flight, run.circuit, CFG, run.targets);
    sayCues(ctx);
    if (run.lesson === 'guided') coach(ctx, dt);
    show(ctx);
    if (isFinished(run.machine)) finish(ctx);
  }

  /* ---------------- start and end ---------------- */

  function start(ctx, lesson) {
    run = {
      ctx,
      lesson,
      circuit: null,
      flight: createFlight(),
      machine: createPhaseMachine(),
      targets: createTargets(),
      autopilot: createAutopilot(),
      coach: createCoach(),
      captions: createCaptions(),
      caption: createCaption(document),
      chip: createPhaseChip(sim, document),
      tookPhase: lesson === 'guided' ? 'prepare' : null,
      touch: null,
      graded: null,
      lessonAtTouchdown: null,
      stoppedAt: null,
      stops: [],
    };
    run.stops.push(
      sim.on('pilot:input', onPilotInput),
      sim.on('touchdown', noteTouchdown),
      sim.on('landing:graded', noteGrade),
      addCircuitLayer(sim, () => run && run.circuit && { circuit: run.circuit, leg: run.targets.leg }, CFG.SITE.LANE_PAST_M),
    );
  }

  function end(ctx) {
    if (!run) return;
    ctx.autopilot(null);
    ctx.coach(null);
    ctx.target(null);
    run.stops.forEach(stop => stop());
    run.caption.remove();
    run.chip.remove();
    run = null;
  }

  /* ---------------- rewind: the phase goes back with the flight ---------------- */

  const rewindState = {
    create: () => ({ active: false, phase: 0, timeS: 0, saidMask: 0, levelled: false }),
    capture(slot) {
      slot.active = Boolean(run && run.circuit);
      if (!slot.active) return;
      slot.phase = phaseIndex(run.machine.phase);
      slot.timeS = run.machine.timeS;
      slot.saidMask = run.machine.saidMask;
      slot.levelled = run.machine.levelled;
    },
    restore(slot) {
      if (!run || !run.circuit || !slot.active) return;
      const m = run.machine;
      m.phase = phaseAt(slot.phase);
      m.timeS = slot.timeS;
      m.saidMask = slot.saidMask;
      m.levelled = slot.levelled;
      m.due.length = 0;
      run.stoppedAt = null;
      resetCaptions(run.captions);
      resetCoach(run.coach);
      if (run.lesson === 'watch') primeAutopilot(run.autopilot, readFlight(sim.plane, run.circuit, run.flight));
    },
  };

  function taskDef(id, lesson, title, tag, brief) {
    return {
      id,
      title,
      tag,
      brief,
      after: lesson === 'watch' ? CFG.TASKS.LISTED_AFTER : CFG.TASKS.WATCH_ID,
      start: ctx => start(ctx, lesson),
      update,
      end,
    };
  }

  return {
    watchTask: taskDef(CFG.TASKS.WATCH_ID, 'watch', 'Landing school: watch', 'Study',
      'The instructor flies a whole circuit from the water: take-off, climb, downwind, base, final and the landing, saying what and why. Touch the controls to take over.'),
    guidedTask: taskDef(CFG.TASKS.GUIDED_ID, 'guided', 'Landing school: fly it', 'Study',
      'Fly the same circuit yourself while the instructor coaches: what to do next and gentle corrections. SHOW ME hands the controls back.'),
    rewindState,
    /** the lesson in progress, for tests: { lesson, phase, circuit } or null */
    status: () => (run && run.circuit ? {
      lesson: run.lesson, phase: run.machine.phase, leg: run.targets.leg, along: run.flight.along, cross: run.flight.cross,
      heightM: run.flight.heightM, targetHeightM: run.targets.heightM, speedKt: run.targets.speedKt,
    } : null),
  };
}

