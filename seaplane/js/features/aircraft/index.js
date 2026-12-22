// Aircraft systems (PLAN 1.3): payload, fuel burn, the engine (stopped, rough, leaking), and
// the Fuel & weight setting. Provides the 'aircraft' service (docs/ARCHITECTURE.md 4.13). This
// file only wires the pure models (systems, unload prompt, read-out) and the HUD panel
// to the simulator.
import {
  ACTION_OWNER,
  DEFAULT_LEVEL,
  ENGINE_REASON_DEFAULT,
  ENGINE_REASON_PILOT,
  ENGINE_REASON_SHUTDOWN,
  ENGINE_CANNOT_START,
  LEAK_CANNOT_START,
  ROUGH_CANNOT_START,
  ROUGH_CLEARED_TOAST,
  ROUGH_RESTED_TOAST,
  TROUBLE_TOAST,
  TROUBLE_TOAST_S,
  TROUBLE_LEAK,
  TROUBLE_ROUGH,
  ENGINE_COLD_HINT,
  ENGINE_OUT_TOAST,
  ENGINE_OUT_TOAST_S,
  FUEL_TOAST_S,
  ENGINE_SWITCH_KEY,
  DEFAULT_START,
  START_OFF,
  START_OPTIONS,
  START_SETTING_ID,
  START_SETTING_LABEL,
  LEVEL_OPTIONS,
  LEVEL_REAL,
  SETTING_ID,
  SETTING_LABEL,
} from './config.js';
import { createAircraftPanel } from './aircraft-view.js';
import { startsCold, switchAction, switchFace } from './engine-switch-model.js';
import { createEngineSwitch } from './engine-switch-view.js';
import { displayEnduranceMin, fuelLevel } from './fuel-model.js';
import { panelContent } from './readout-model.js';
import { createSystems } from './systems-model.js';
import {
  ROUGH_EVENT, copyTrouble, createTrouble, flowFactor, mend, powerFactor, restoreTrouble, roughness, startForbidden, startLeak, startRough, stepRough,
  troubleRecord,
} from './trouble-model.js';
import { canLeaveCargo, createUnloadPrompt, pressPrompt, promptLabel, updatePrompt } from './unload-model.js';

const WIDGET_ID = 'aircraft';
const SWITCH_WIDGET_ID = 'engine-switch';
/** The standard airframe's floats reach this far out (m; js/api/airframes.js floatOuterM): the home berth is laid out for it. */
const STANDARD_FLOAT_OUTER_M = 1.76;
/** The aircraft is where a flight starts when it is within this of that spot (m): it has not moved since. */
const AT_BERTH_M = 0.02;

/** Called once by js/features/index.js with the public API (docs/ARCHITECTURE.md). */
export function install(sim) {
  const aircraft = sim.aircraft;
  const plane = sim.plane;
  const systems = createSystems(aircraft);
  const prompt = createUnloadPrompt();
  const panel = createAircraftPanel();
  // reused every frame, so the per-frame work allocates nothing
  const unloadFacts = { onWater: false, crashed: false, groundSpeedMs: 0, throttle: 0, waterTimeS: 0, leavableKg: 0 };
  const panelFacts = { real: false, cargoKg: 0, engineRunning: true, rough: false };
  const trouble = createTrouble();
  const roughFacts = { running: true, onWater: true, rpm: 0 };
  const content = { fuel: false, load: false, status: 'hidden' };
  let widget = null; // the HUD widget handle while the panel has something to show
  let engineWasRunning = aircraft.engine.running;

  const setting = sim.ui.addSetting({
    id: SETTING_ID,
    label: SETTING_LABEL,
    options: LEVEL_OPTIONS,
    default: DEFAULT_LEVEL,
    onChange: onLevelChanged,
  });

  const startSetting = sim.ui.addSetting({
    id: START_SETTING_ID,
    label: START_SETTING_LABEL,
    options: START_OPTIONS,
    default: DEFAULT_START,
  });

  const isFlying = () => sim.mode() === 'fly';
  const isReal = () => systems.level() === LEVEL_REAL;

  /* ---- HUD ---- */

  function decidePanel() {
    panelFacts.real = isReal();
    panelFacts.cargoKg = systems.cargoKg();
    // an engine the pilot switched off needs no warning box: the engine switch reads START (no room on a phone held upright)
    panelFacts.engineRunning = aircraft.engine.running || systems.engineReason() === ENGINE_REASON_PILOT;
    panelFacts.rough = trouble.kind === TROUBLE_ROUGH;
    return panelContent(panelFacts, content);
  }

  function showFuel() {
    const fuelKg = aircraft.fuelKg;
    const endurance = displayEnduranceMin(systems.currentEnduranceMin());
    // a leak turns the box amber and names itself, until the tank is nearly dry (red, as ever)
    const level = fuelLevel(fuelKg);
    panel.showFuel(Math.round(fuelKg), endurance, trouble.kind === TROUBLE_LEAK && level === 'ok' ? 'leak' : level);
  }

  function showLoad() {
    const massKg = aircraft.totalMassKg();
    panel.showLoad(Math.round(aircraft.payloadKg), Math.round(massKg), systems.overweightNowKg() > 0);
  }

  function showStatus(status) {
    if (status === 'engine') panel.showEngineOut(systems.engineReason() || ENGINE_REASON_DEFAULT);
    else if (status === 'rough') panel.showEngineRough();
    else panel.hideStatus();
  }

  /** The panel sits in the left slot only while it shows something: an empty slot takes no room. */
  function placeWidget() {
    const wanted = !panel.element.hidden;
    if (wanted && !widget) widget = sim.ui.addHudWidget({ id: WIDGET_ID, slot: 'left', element: panel.element });
    if (!wanted && widget) {
      widget.remove();
      widget = null;
    }
  }

  function refreshHud() {
    const shown = decidePanel();
    panel.showBoxes(shown.fuel, shown.load);
    if (shown.fuel) showFuel();
    if (shown.load) showLoad();
    showStatus(shown.status);
    placeWidget();
  }

  /* ---- announcements ---- */

  /**
   * An engine that stops by itself (no fuel, a failure) gets a toast; the HUD's engine box says OUT as well. A start
   * or a stop the pilot made (the switch) or a mission made (people on the floats) gets none: the box and the switch
   * show it.
   */
  function toastEngineOut(report) {
    if (report.running || report.reason === ENGINE_REASON_PILOT || report.reason === ENGINE_REASON_SHUTDOWN) return;
    sim.ui.toast(ENGINE_OUT_TOAST[report.reason] || ENGINE_OUT_TOAST[ENGINE_REASON_DEFAULT], ENGINE_OUT_TOAST_S, 'bad');
  }

  /** Tells listeners (and, unless quiet, the pilot) when the engine has stopped or started. */
  function announceEngineChange(quiet) {
    if (aircraft.engine.running === engineWasRunning) return;
    engineWasRunning = aircraft.engine.running;
    const report = systems.engine();
    sim.emit('aircraft:engine', report);
    if (!quiet && isFlying()) toastEngineOut(report);
  }

  function announceLowFuel() {
    if (!systems.takeLowFuelNotice()) return;
    const state = systems.fuel();
    sim.emit('aircraft:fuel-low', { kg: state.kg, cruiseEnduranceMin: state.cruiseEnduranceMin });
    const minutes = Math.floor(state.cruiseEnduranceMin);
    sim.ui.toast('Low fuel: about ' + minutes + ' min left at cruise', FUEL_TOAST_S, 'warn');
  }

  function warnIfOverweight() {
    const over = systems.overweightNowKg();
    if (over > 0) sim.ui.toast('Overweight by ' + Math.round(over) + ' kg: expect a long take-off run');
  }

  /* ---- load ---- */

  /** Puts cargo aboard: { kg, label, fixed }. */
  function load(spec) {
    const result = systems.load(spec);
    if (result.loadedKg > 0) {
      const now = systems.payload();
      sim.emit('aircraft:loaded', { kg: result.loadedKg, label: now.label, cargoKg: now.kg, massKg: now.massKg });
      warnIfOverweight();
    }
    refreshHud();
    return result;
  }

  function takeCargoOff(filter, byPilot) {
    const removed = systems.unload(filter);
    if (removed.kg > 0) {
      sim.emit('aircraft:unloaded', {
        kg: removed.kg,
        label: removed.label,
        items: removed.items,
        remainingKg: systems.payload().kg,
        x: plane.pos.x,
        z: plane.pos.z,
        byPilot,
      });
    }
    refreshHud();
    return removed;
  }

  /** unload() takes everything off, unload(100) or unload({ kg, label, leavableOnly }) a part. */
  function unload(part) {
    const filter = typeof part === 'number' ? { kg: part } : part;
    return takeCargoOff(filter, false);
  }

  /** The crew weight in kg (default 160, pilot and one); cargo stays aboard. Until the next task start. */
  function setCrew(kg) {
    const crewKg = systems.setCrew(kg);
    refreshHud();
    return crewKg;
  }

  /**
   * Fits another airframe (an upgrade, a bigger type): { emptyMassKg, fuelCapacityKg, maxTakeoffMassKg,
   * maxCargoKg, powerScale, liftScale, dragScale, airframe, look }; what is left out is the default. Until the next
   * task start, like the crew. airframe: the type's shape on the water and at a dock (sim.aircraft.airframe,
   * ARCHITECTURE 4.5: 'beaver', 'seaeagle'); look: how it is drawn (sim.aircraft.setLook). Neither is part of the
   * fit returned. Returns the fit now.
   */
  function fit(spec) {
    const now = systems.fit(spec);
    applyTrouble();
    setAirframe(spec ? spec.airframe : null);
    showLook(spec ? spec.look : null);
    refreshHud();
    return now;
  }

  /**
   * The look that goes with a fit (another type's proportions, a paint): drawn by the core
   * (sim.aircraft.setLook, ARCHITECTURE 4.5); null is the standard aircraft. Looks only.
   */
  /** The airframe the physics flies (js/api/airframes.js); null or an unknown name is the standard one. */
  function setAirframe(id) {
    const before = shapeNow();
    sim.aircraft.airframe = typeof id === 'string' ? id : 'beaver';
    keepOffHomePontoon(before, shapeNow());
  }

  function shapeNow() {
    return typeof sim.aircraft.shape === 'function' ? sim.aircraft.shape() : null;
  }

  /**
   * A flight starts at the home berth with the left float beside the pontoon. An aircraft put there with one
   * airframe's floats and then given wider ones (the fit comes after the reset) is moved to its right by the
   * difference, so that it lies beside the pontoon as the standard one does; and back for narrower ones.
   */
  function keepOffHomePontoon(before, after) {
    const home = sim.world.home;
    if (!before || !after || !home || before.floatOuterM === after.floatOuterM) return;
    const offM = before.floatOuterM - STANDARD_FLOAT_OUTER_M;
    const atX = home.x + Math.cos(home.heading) * offM;
    const atZ = home.z + Math.sin(home.heading) * offM;
    if (Math.abs(plane.pos.x - atX) > AT_BERTH_M || Math.abs(plane.pos.z - atZ) > AT_BERTH_M || !plane.onWater) return;
    const moveM = after.floatOuterM - before.floatOuterM;
    plane.pos.x += Math.cos(home.heading) * moveM;
    plane.pos.z += Math.sin(home.heading) * moveM;
  }

  function showLook(look) {
    if (typeof sim.aircraft.setLook === 'function') sim.aircraft.setLook(look || null);
  }

  /* ---- the pilot's own unload action ---- */

  function collectUnloadFacts() {
    unloadFacts.onWater = plane.onWater;
    unloadFacts.crashed = plane.crashed;
    unloadFacts.groundSpeedMs = plane.groundSpeed;
    unloadFacts.throttle = plane.throttle;
    unloadFacts.waterTimeS = plane.waterTime;
    unloadFacts.leavableKg = systems.leavableCargoKg();
    return unloadFacts;
  }

  function showPrompt() {
    sim.ui.action(promptLabel(prompt), onUnloadPressed, ACTION_OWNER);
  }

  function updateUnloadOffer(seconds) {
    const facts = collectUnloadFacts();
    if (updatePrompt(prompt, canLeaveCargo(facts), facts.leavableKg, seconds)) showPrompt();
  }

  function withdrawUnloadOffer() {
    if (updatePrompt(prompt, false, 0, 0)) showPrompt();
  }

  function leaveCargoBehind(kg) {
    const removed = takeCargoOff({ kg, leavableOnly: true }, true);
    const left = Math.round(systems.cargoKg());
    const rest = left > 0 ? left + ' kg of cargo still aboard.' : 'The hold is empty.';
    sim.ui.toast('Left ' + Math.round(removed.kg) + ' kg behind. ' + rest);
  }

  function onUnloadPressed() {
    const outcome = pressPrompt(prompt);
    if (outcome === 'confirmed') leaveCargoBehind(prompt.stepKg);
    updateUnloadOffer(0);
    showPrompt();
  }

  /* ---- fuel and engine ---- */

  function refuel(kg) {
    const added = systems.refuel(kg);
    if (added > 0) sim.emit('aircraft:refuelled', { kg: added, fuelKg: aircraft.fuelKg });
    announceEngineChange(false);
    refreshHud();
    return added;
  }

  function setFuel(kg) {
    const now = systems.setFuel(kg);
    announceEngineChange(false);
    refreshHud();
    return now;
  }

  /** Stops the engine (missions only: failures are never random). options: { reason }. */
  function failEngine(options) {
    const wasRunning = systems.fail(options && options.reason);
    announceEngineChange(false);
    refreshHud();
    return wasRunning;
  }

  function restoreEngine() {
    const running = systems.restore();
    announceEngineChange(false);
    refreshHud();
    return running;
  }

  /** What a rewind keeps of each moment: the systems' (fuel, the engine switch) and the trouble (a rough engine, a leak). */
  function createRewindSlot() {
    return Object.assign(systems.createRewindSlot(), { trouble: createTrouble() });
  }

  function captureRewind(slot) {
    systems.captureRewind(slot);
    copyTrouble(trouble, slot.trouble);
  }

  /**
   * After a rewind: the fuel of that moment, an engine that starved since then running again, and the trouble of
   * that moment: one that began since is gone, one mended since is back, and a rough engine that quit since runs
   * again as it did then.
   */
  function restoreForRewind(slot) {
    const hadQuit = trouble.stopped;
    copyTrouble(slot.trouble, trouble);
    systems.restoreRewind(slot);
    if (hadQuit && !trouble.stopped && slot.running) systems.restore();
    applyTrouble();
    announceEngineChange(true);
    refreshHud();
  }

  /* ---- the pilot's engine switch ---- */

  /** Starts an engine the pilot stopped, at idle: the power lever goes to 0 (sim.aircraft.engine.idleStart). */
  function startEngine() {
    if (switchAction(systems.engine()) !== 'start' || startForbidden(trouble, plane.onWater)) return false;
    aircraft.engine.idleStart = true;
    return restoreEngine();
  }

  function stopEngine() {
    if (!aircraft.engine.running) return false;
    return failEngine({ reason: ENGINE_REASON_PILOT });
  }

  function onSwitchPressed() {
    if (!isFlying() || plane.crashed) return;
    const report = systems.engine();
    const action = switchAction(report);
    const forbidden = report.running ? null : startForbidden(trouble, plane.onWater);
    if (action === 'stop') stopEngine();
    else if (forbidden) sim.ui.toast(forbidden === TROUBLE_LEAK ? LEAK_CANNOT_START : ROUGH_CANNOT_START);
    else if (action === 'start') startEngine();
    else sim.ui.toast(ENGINE_CANNOT_START[report.reason] || ENGINE_CANNOT_START.failure);
    showSwitch();
  }

  const engineSwitch = createEngineSwitch(document, ENGINE_SWITCH_KEY, onSwitchPressed);
  sim.ui.addHudWidget({ id: SWITCH_WIDGET_ID, slot: 'throttle', element: engineSwitch.element });

  const switchShown = { label: '', ready: true };
  function showSwitch() {
    const report = systems.engine();
    const face = switchFace(report);
    switchShown.label = face.label;
    switchShown.ready = face.ready && !(!report.running && startForbidden(trouble, plane.onWater));
    engineSwitch.show(switchShown);
  }
  /* ---- trouble: a rough engine, a fuel leak (trouble-model.js) ---- */
  /** What the trouble does to the aircraft the physics, the sound and the picture read. */
  function applyTrouble() {
    aircraft.engine.powerScale = systems.currentFit().powerScale * powerFactor(trouble);
    aircraft.engine.roughness = roughness(trouble, aircraft.engine.running);
  }
  function tellTrouble(state) {
    sim.emit('aircraft:trouble', { kind: trouble.kind, state });
    if (isFlying()) sim.ui.toast(TROUBLE_TOAST[trouble.kind], TROUBLE_TOAST_S);
  }
  /**
   * Starts a trouble: startTrouble('rough' | 'leak', roll) with roll 0..1 (how long a rough engine runs on, how bad
   * a leak is). False when it did not start: trouble already, or a leak with Fuel & weight Off (no fuel is burnt).
   */
  function startTrouble(kind, roll) {
    const started = kind === TROUBLE_LEAK ? isReal() && startLeak(trouble, roll) : kind === TROUBLE_ROUGH && startRough(trouble, roll);
    if (!started) return false;
    applyTrouble();
    tellTrouble('start');
    refreshHud();
    return true;
  }
  /** A mechanic's work: the trouble is over. */
  function repair() {
    const kind = trouble.kind;
    if (!mend(trouble)) return false;
    applyTrouble();
    sim.emit('aircraft:trouble', { kind, state: 'repaired' });
    refreshHud();
    showSwitch();
    return true;
  }
  /** Puts back a saved trouble (a journey taken up again); null: none. */
  function setTrouble(record) {
    restoreTrouble(trouble, isReal() || !record || record.kind !== TROUBLE_LEAK ? record : null);
    applyTrouble();
    refreshHud();
  }
  /** A rough engine that was flown on too long stops; one that stopped may be started after its rest. */
  function followRough(seconds) {
    if (trouble.kind !== TROUBLE_ROUGH) return;
    roughFacts.running = aircraft.engine.running;
    roughFacts.onWater = plane.onWater;
    roughFacts.rpm = plane.rpm;
    const event = stepRough(trouble, roughFacts, seconds);
    if (event === ROUGH_EVENT.STOP) failEngine({ reason: ENGINE_REASON_DEFAULT });
    if (event === ROUGH_EVENT.RESTED) systems.fail(ENGINE_REASON_PILOT); // the pilot's to start again
    if (event === ROUGH_EVENT.CLEARED || event === ROUGH_EVENT.RESTED) {
      sim.emit('aircraft:trouble', { kind: TROUBLE_ROUGH, state: 'cleared' });
      sim.ui.toast(event === ROUGH_EVENT.RESTED ? ROUGH_RESTED_TOAST : ROUGH_CLEARED_TOAST, TROUBLE_TOAST_S);
    }
    applyTrouble();
  }

  /**
   * An aircraft put in the air (a task that starts airborne, a flight resumed in the air) flies with its engine on:
   * the cold start of the reset on the water just before it is undone, quietly, and the lever is left as placed.
   */
  function startForAirborne() {
    if (switchAction(systems.engine()) !== 'start') return;
    systems.restore();
    announceEngineChange(true);
  }

  /** A flight that starts on the water with "Engine at start: Off" starts with the engine off (quietly). */
  function startColdIfWanted() {
    if (!startsCold(startSetting.get(), START_OFF)) return false;
    systems.fail(ENGINE_REASON_PILOT);
    return true;
  }

  function sayHowToStart() {
    const report = systems.engine();
    if (!report.running && report.reason === ENGINE_REASON_PILOT) sim.ui.toast(ENGINE_COLD_HINT);
  }

  /* ---- events ---- */

  function onLevelChanged(value) {
    systems.setLevel(value);
    announceEngineChange(true);
    refreshHud();
  }

  /**
   * A reset on the water (every task start, before the task's start(), and sim.debug.reset) gives
   * the default aircraft; whatever a mission or the career wants differently it sets afterwards.
   */
  function onReset(info) {
    if (!info.airborne) {
      systems.restoreDefaults();
      mend(trouble);
      applyTrouble();
      startColdIfWanted();
      setAirframe(null);
      showLook(null);
      withdrawUnloadOffer();
      announceEngineChange(true);
    } else {
      startForAirborne();
    }
    refreshHud();
    showSwitch();
  }

  function onFrame(seconds) {
    if (!isFlying()) return;
    systems.reconcile();
    followRough(seconds);
    systems.burn(plane.rpm, seconds, flowFactor(trouble));
    announceLowFuel();
    announceEngineChange(false);
    updateUnloadOffer(seconds);
    refreshHud();
    showSwitch();
  }

  systems.setLevel(setting.get());
  refreshHud();
  sim.on('reset', onReset);
  sim.on('frame', onFrame);
  sim.on('task:start', () => {
    refreshHud();
    showSwitch();
    sayHowToStart();
  });
  showSwitch();
  sim.addRewindState({ create: createRewindSlot, capture: captureRewind, restore: restoreForRewind });

  sim.provide('aircraft', {
    level: () => systems.level(),
    load,
    unload,
    setCrew,
    fit,
    defaultFit: () => Object.assign({}, systems.defaultFit),
    payload: systems.payload,
    fuel: systems.fuel,
    refuel,
    setFuel,
    failEngine,
    restoreEngine,
    startEngine,
    stopEngine,
    engine: systems.engine,
    startTrouble,
    repair,
    setTrouble,
    trouble: () => troubleRecord(trouble),
    defaults: () => Object.assign({}, systems.defaults),
  });
}
