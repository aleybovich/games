// Wind and waves (PLAN 1.1): the Wind setting, the wind field behind sim.env.wind, the HUD
// read-out, the start-of-flight message and the 'wind' service; the Waves setting is wired in
// sea-wiring.js, the windsocks in windsock-wiring.js. Wiring only: the logic is in the *-model.js files, the DOM in *-view.js.
import {
  BRIEFING, CALM_BELOW_KT, DEFAULT_LEVEL, LEVEL_REAL, LEVEL_OFF, LEVEL_OPTIONS, LEVEL_TERRAIN_SCALE, READOUT, WINDSOCK,
} from './config.js';
import { calmConditions, forecastOf, overrideConditions, rollConditions, seededRandom } from './conditions-model.js';
import { createTerrainEffects, createTerrainTracker } from './terrain-model.js';
import { createWindField } from './wind-field-model.js';
import { arrowRotationDeg, briefing, forecastText, liveText, windFromVector } from './readout-model.js';
import { createWindChip } from './hud-view.js';
import { installSea } from './sea-wiring.js';
import { installWindsocks } from './windsock-wiring.js';
import { placeBeside } from './windsock-model.js';

const ROLL_SEED_SALT = 0x57494e44; // keeps the wind's random series apart from the task's own
const SEA_SEED_SALT = 0x53454153; // and the sea's apart from both
const STILL_REPORT = Object.freeze({ speedKt: 0, fromDeg: 0, gustKt: 0, calm: true });

/** Called once by js/features/index.js with the public API (docs/ARCHITECTURE.md). */
export function install(sim) {
  // sim.world.shelterAt (the rule the water shader draws its calm patches with) is used when the core has it
  const terrainEffects = createTerrainEffects({ heightAt: sim.world.heightAt, shelterAt: sim.world.shelterAt });
  const aircraftTerrain = createTerrainTracker(terrainEffects);
  const field = createWindField({ terrain: { tracked: aircraftTerrain.at, exact: terrainEffects.evaluate } });
  const stillAir = sim.env.wind; // the core's default sampler; Off hands the air back to it
  const chip = createWindChip(document);
  const state = {
    rolled: calmConditions(), // this flight's conditions
    override: null, // conditions fixed by a mission, or null
    forecast: forecastOf(calmConditions()),
    flightStarted: false, // the air stays still until the first flight, so the aircraft idles in peace behind the menu
    briefingDue: false,
    chipWidget: null, // the HUD widget handle while the chip is shown
    readoutInS: 0,
    smoothX: 0, // wind at the aircraft, averaged for the read-out (m/s)
    smoothZ: 0,
  };
  const live = { speedKt: 0, fromDeg: 0, calm: true };
  const scratch = { x: 0, y: 0, z: 0 };

  const setting = sim.ui.addSetting({
    id: 'wind',
    label: 'Wind',
    options: LEVEL_OPTIONS,
    default: DEFAULT_LEVEL,
    onChange: onLevelChanged,
  });

  function level() {
    return setting.get();
  }

  function isOff() {
    return level() === LEVEL_OFF;
  }

  function sampler(x, y, z, timeS, out) {
    return field.sample(x, y, z, timeS, out);
  }

  /* ---- conditions ---- */

  function report() {
    return isOff() ? STILL_REPORT : field.report(sim.plane.time);
  }

  function currentForecast() {
    return Object.assign({ text: forecastText(state.forecast) }, state.forecast);
  }

  function connectSampler() {
    sim.env.wind = isOff() ? stillAir : sampler;
  }

  function applyConditions(reason) {
    const conditions = state.override || state.rolled;
    field.setConditions(conditions, sim.plane.time, LEVEL_TERRAIN_SCALE[level()]);
    state.forecast = forecastOf(conditions);
    resetReadout();
    sim.emit('wind:changed', { level: level(), reason, report: report(), forecast: currentForecast() });
  }

  function roll(rand) {
    state.rolled = rollConditions(level(), rand || Math.random);
    applyConditions('roll');
    return report();
  }

  function override(spec) {
    if (isOff()) return false;
    state.override = overrideConditions(spec, state.rolled.seed);
    applyConditions('override');
    return true;
  }

  function clearOverride() {
    if (!state.override) return;
    state.override = null;
    applyConditions('override');
  }

  function sampleAt(pos, out) {
    const target = out || { x: 0, y: 0, z: 0 };
    return field.sampleExact(pos.x, pos.y || 0, pos.z, sim.plane.time, target);
  }

  /* ---- start-of-flight message ---- */

  // Tells the pilot the wind when it is on and the sea when it follows the weather; nothing when
  // every flight is the same anyway (no wind and the standard sea).
  function showBriefing() {
    state.briefingDue = false;
    const message = briefing({ windLevel: level(), forecast: state.forecast, report: report(), seaWords: sea.words() });
    if (message) sim.ui.banner(message.title, { text: message.text, kind: message.kind, seconds: BRIEFING.seconds });
  }

  /* ---- HUD read-out ---- */

  function resetReadout() {
    const pos = sim.plane.pos;
    field.sampleExact(pos.x, pos.y, pos.z, sim.plane.time, scratch);
    state.smoothX = scratch.x;
    state.smoothZ = scratch.z;
    state.readoutInS = 0;
  }

  function smoothLiveWind(dt) {
    const blend = Math.min(1, dt / READOUT.smoothingS);
    state.smoothX += (sim.plane.wind.x - state.smoothX) * blend;
    state.smoothZ += (sim.plane.wind.z - state.smoothZ) * blend;
  }

  function showArrow(fromDeg, calm) {
    chip.setArrow(calm ? null : arrowRotationDeg(fromDeg, sim.plane.heading, READOUT.arrowStepDeg));
  }

  function showLiveWind() {
    windFromVector(state.smoothX, state.smoothZ, live);
    live.calm = live.speedKt < CALM_BELOW_KT;
    chip.setText(liveText(live));
    showArrow(live.fromDeg, live.calm);
  }

  function showForecast() {
    chip.setText(forecastText(state.forecast));
    showArrow(state.forecast.fromDeg, state.forecast.calm);
  }

  // the chip is on the HUD only while there is wind to show: with the wind off the slot stays empty
  function placeChip() {
    if (isOff() === !state.chipWidget) return;
    if (isOff()) state.chipWidget.remove();
    state.chipWidget = isOff() ? null : sim.ui.addHudWidget({ id: 'wind', slot: 'top-center', element: chip.element });
  }

  function updateReadout(dt) {
    if (isOff() || sim.mode() !== 'fly') return;
    smoothLiveWind(dt);
    state.readoutInS -= dt;
    if (state.readoutInS > 0) return;
    state.readoutInS = READOUT.refreshS;
    if (level() === LEVEL_REAL) showForecast();
    else showLiveWind();
  }

  /* ---- events ---- */

  function onLevelChanged() {
    connectSampler();
    placeChip();
    windsocks.setShown(!isOff());
    state.override = null;
    if (isOff() || state.flightStarted) roll(Math.random); // otherwise conditions are rolled when the first flight starts
    sea.settle();
    state.briefingDue = !isOff() && state.flightStarted;
  }

  function onTaskStart(event) {
    if (event.continued) return; // free flight going on after a mission keeps its weather
    state.flightStarted = true;
    connectSampler();
    const seeded = Number.isFinite(event.seed);
    roll(seeded ? seededRandom(event.seed ^ ROLL_SEED_SALT) : Math.random);
    sea.startFlight(seeded ? seededRandom(event.seed ^ SEA_SEED_SALT) : Math.random);
    showBriefing();
  }

  function onMenuClose() {
    if (state.briefingDue) showBriefing();
  }

  const sea = installSea(sim, { level, report });
  const windsocks = installWindsocks(sim, sampleAt);
  windsocks.add(placeBeside(sim.world.home, WINDSOCK.aheadOfStartM, WINDSOCK.rightOfStartM)); // the one every flight starts next to
  windsocks.setShown(!isOff());
  connectSampler();
  placeChip();
  sim.on('task:start', onTaskStart);
  sim.on('task:end', clearOverride); // an override belongs to the mission that set it
  sim.on('menu:close', onMenuClose);
  sim.on('frame', updateReadout);

  sim.provide('wind', {
    /** 'off' | 'easy' | 'real': the Wind setting */
    level,
    /** 'easy' | 'real': the Waves setting */
    waves: sea.level,
    /** New conditions for this flight; rand() in 0..1 (default Math.random). Returns report(). */
    roll,
    /** Fixes the wind: { speedKt, fromDeg, gustKt }. Lasts until clearOverride() or the end of the task. False when the level is off. */
    override,
    clearOverride,
    /** { speedKt, fromDeg, gustKt, calm }: the mean wind now, without gusts or terrain. */
    report,
    /** { calm, fromDeg, minKt, maxKt, gustKt, text }: what the pilot was told for this flight. */
    forecast: currentForecast,
    /** Air velocity in m/s at pos { x, y, z } now, written to out (or a new object). */
    sampleAt,
    /**
     * A windsock at { x, z } on a small pontoon, or with y on a post standing on the ground at that
     * height. It turns and fills with the wind there and is hidden while the wind is off.
     * Returns { object, position, remove() }.
     */
    addWindsock: windsocks.add,
    /** The windsocks there are: [{ x, y, z, floating, shown, towardDeg, speedKt }]. */
    windsocks: windsocks.list,
  });
}
