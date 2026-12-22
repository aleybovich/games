// Air traffic (docs/ARCHITECTURE.md 4.26): now and then another floatplane cruising by, landing at a dock or
// taking off from one. Each flies the core's own flight model (sim.world.createAircraftBody: the player's physics,
// stepped the same way), driven by a pilot that moves the controls (pilot-model.js), sees the player and keeps
// clear by the right-of-way rules, and keeps clear of the ground. Wiring only: the setting, the fleet, the bodies,
// the views, the nav-map layer, the engine sound and the 'traffic' service.
import * as CFG from './config.js';
import { RANGE, RESET_CLEAR_RADIUS_M, RETRY_S, SETTING, SHAPE, STEP, TASKS_WITH_TRAFFIC, modelShape } from './config.js';
import { createFlight, readFlight } from './flight-model.js';
import { createFerries } from './ferry-wiring.js';
import {
  aircraftNear, createFleet, goneReason, removeAircraft, retrySoon, scheduleNext, spawnDue, startFleet, stopFleet,
} from './fleet-model.js';
import { namedLook, pickLook } from './livery-model.js';
import { createTrafficPilot, stepTrafficPilot } from './pilot-model.js';
import { seededRandom, trafficSeed } from './rand-model.js';
import { pickRegistration, registrationInk, registrationSeed } from './registration-model.js';
import { captureTraffic, createTrafficSlot, isKept, restoreAircraft } from './rewind-model.js';
import { chooseScenario, planFlight } from './spawn-model.js';
import { sweptContact } from './collision-model.js';
import { flightNumbers, typeBody, typeConfig, typeId } from './type-config.js';
import { lookThatFits } from './type-fit-model.js';
import { createAircraftViews } from './aircraft-view.js';
import { MAP_MARK, typeName } from './map-config.js';
import { createMapLayer } from './map-view.js';
import { createEngineSound } from './sound-view.js';

const MODE_FLY = 'fly';
/** Told when a traffic aircraft is wrecked (launch's `wrecked`): the work game's company loses a captain's aircraft by it. */
const CRASH_EVENT = 'traffic:crash';
const SOUND_ON = true;
const D2R = Math.PI / 180;

/** Called once by js/features/index.js with the public API (docs/ARCHITECTURE.md). */
export function install(sim) {
  const THREE = globalThis.THREE;
  const views = createAircraftViews({ world: sim.world });
  for (const object of views.warmUpObjects()) sim.world.warmUp(object);
  const sound = createEngineSound({
    soundOn: () => sim.ui.getSetting('sound') === SOUND_ON,
    twinRecipe: () => (globalThis.SeaplaneApi && globalThis.SeaplaneApi.twinTurbineSound) || null,
  });
  const fleet = createFleet();
  const DEFAULT_SERIES_SEED = 1;
  let seriesSeed = DEFAULT_SERIES_SEED;
  /** The traffic's random series, and how many numbers it has given: a rewind puts the series back where it was. */
  let series = seededRandom(seriesSeed);
  let drawn = 0;
  const rand = () => {
    drawn++;
    return series();
  };
  let taskId = null;
  let pendingSteps = 0;
  const player = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, headingDeg: 0, trackDeg: 0, heightM: 0, onWater: true };
  const playerBefore = { x: 0, y: 0, z: 0 };
  let playerKnown = false;
  const stats = { steps: 0, ms: 0, aircraft: 0 };
  const mapList = [];
  const windNow = { x: 0, y: 0, z: 0 };

  const setting = sim.ui.addSetting({
    id: SETTING.id, label: SETTING.label, options: SETTING.options, default: SETTING.default, onChange: applySetting,
  });

  function density() {
    return CFG.DENSITY[setting.get()] || null;
  }

  function trafficAllowed() {
    return TASKS_WITH_TRAFFIC.includes(taskId) && !!density();
  }

  function applySetting() {
    if (!density()) clearAll();
    if (trafficAllowed()) {
      if (!fleet.flying) startFleet(fleet, density(), rand);
    } else {
      stopFleet(fleet);
    }
  }

  /** The series from its seed again, `given` numbers along. */
  function seedSeries(given) {
    series = seededRandom(seriesSeed);
    drawn = 0;
    while (drawn < given) rand();
  }

  /* ---- the aircraft ---- */

  function addSolid(a) {
    const object = new THREE.Group();
    object.name = 'traffic:solid';
    sim.world.add(object);
    a.solidObject = object;
    a.solid = sim.world.addSolid(object, a.shape.WATER_BOXES, { what: SHAPE.WATER_WHAT });
    a.solid.enable(false);
  }

  /**
   * The letters aircraft number `index` wears, from its own seed: never the player's nor one flying now; or the letters
   * it was given (`text`: the work game's company names its own).
   */
  function registrationFor(index, look, text) {
    if (text) return { text, ink: registrationInk(look.paint) };
    const avoid = [sim.aircraft.registration()].concat(fleet.list.map(a => a.registration.text));
    return { text: pickRegistration(registrationSeed(seriesSeed, index), avoid), ink: registrationInk(look.paint) };
  }

  /**
   * An aircraft is a wreck from now on: the event 'traffic:crash' tells whoever put it in the world (the work game's
   * company loses that aircraft). byPlayer: it touched the player's aircraft in the air (checkCollision).
   */
  function wrecked(a, reason) {
    a.crashed = true;
    const s = a.body.state;
    sim.emit(CRASH_EVENT, {
      id: a.id, tag: a.tag, keep: a.keep, reason, byPlayer: a.hitPlayer === true, kind: a.tp.pilot.plan.kind, phase: a.tp.pilot.phase,
      x: s.pos.x, z: s.pos.z, onWater: s.onWater, registration: a.registration.text, model: a.look.model,
    });
  }

  /**
   * Puts an aircraft on `plan` in the world. look: livery-model.js's { type, livery, look }. options (the work game's
   * company): { registration (its letters), keep (it goes only when taken away, far away or a wreck: fleet-model.js),
   * tag (anything, given back by list()), seed (its own numbers, so the traffic's series takes none), massKg (its mass:
   * a captain's aircraft flies the mass its whole flight was flown with) }.
   */
  function launch(plan, look, options) {
    const opts = options || {};
    const own = opts.seed != null ? seededRandom(opts.seed) : rand;
    const index = fleet.nextId++;
    // the model drawn names the type flown: its body (airframe, mass, fit) and the numbers its pilot goes by
    const flown = typeId(look.look.model);
    const kind = typeBody(flown);
    const cfg = typeConfig(flown);
    const massKg = opts.massKg > 0 ? opts.massKg : kind.massKg + (own() - 0.5) * kind.massSpreadKg;
    const a = {
      id: `traffic-${index}`, plan, look: look.look, type: look.type, livery: look.livery, flown, cfg, sound: kind.sound, massKg,
      registration: registrationFor(index, look.look, opts.registration),
      shape: modelShape(look.look.model),
      body: sim.world.createAircraftBody(Object.assign({ massKg, airframe: kind.airframe }, kind.fit)),
      tp: null, f: createFlight(), x: plan.place.x, z: plan.place.z, distanceM: Infinity,
      crashed: false, crashedS: 0, hitPlayer: false, lightPhaseS: own() * 10, before: { x: 0, y: 0, z: 0 }, view: null,
      keep: opts.keep === true, tag: opts.tag === undefined ? null : opts.tag,
    };
    const p = plan.place;
    const time = sim.plane.time;
    if (p.onWater) {
      a.body.placeOnWater({ x: p.x, z: p.z }, p.headingDeg, time);
      a.body.setEngine(false);
    } else {
      a.body.placeAirborne({ x: p.x, y: p.y, z: p.z }, p.headingDeg, p.speedMs, time);
      a.body.command({ throttle: plan.kind === 'arrive' ? cfg.AUTOPILOT.POWER_INBOUND : cfg.AUTOPILOT.POWER_CRUISE, flaps: plan.kind === 'arrive' ? 1 : 0 }, 0);
    }
    a.tp = createTrafficPilot(plan);
    a.body.onCrash(reason => wrecked(a, reason));
    a.before.x = p.x;
    a.before.y = a.body.state.pos.y;
    a.before.z = p.z;
    addSolid(a);
    views.add(a);
    fleet.list.push(a);
    return a;
  }

  function remove(a) {
    views.remove(a);
    if (a.solid) a.solid.remove();
    if (a.solidObject && a.solidObject.parent) a.solidObject.parent.remove(a.solidObject);
    removeAircraft(fleet, a);
    const onMap = mapList.indexOf(a.mapEntry);
    if (onMap >= 0) mapList.splice(onMap, 1); // off the map at once, not at the next frame
  }

  function clearAll() {
    while (fleet.list.length) remove(fleet.list[0]);
  }

  /* ---- planning a new one ---- */

  function worldForPlanning() {
    const target = sim.map.target();
    sim.env.wind(player.x, player.y, player.z, sim.plane.time, windNow);
    return {
      heightAt: sim.world.heightAt,
      cabins: sim.world.cabins(32),
      player: { x: player.x, z: player.z, vx: player.vx, vz: player.vz },
      avoid: { player, home: sim.world.home, target },
      wind: { x: windNow.x || 0, z: windNow.z || 0 },
    };
  }

  function planOne(kind) {
    return planFlight(kind || chooseScenario(CFG.SCENARIO_WEIGHTS, rand), worldForPlanning(), rand, CFG);
  }

  function maybeSpawn(dt) {
    const d = density();
    if (!spawnDue(fleet, dt, d)) return;
    const plan = planOne();
    if (!plan) {
      retrySoon(fleet, RETRY_S);
      return;
    }
    // the look is picked after the plan, as before types: a type the place does not fit flies as the Beaver planned for
    launch(plan, lookThatFits(pickLook(rand), plan, sim.world.heightAt));
    scheduleNext(fleet, d, rand);
  }

  /* ---- every frame ---- */

  function readPlayer() {
    const p = sim.plane;
    playerBefore.x = player.x;
    playerBefore.y = player.y;
    playerBefore.z = player.z;
    player.x = p.pos.x;
    player.y = p.pos.y;
    player.z = p.pos.z;
    player.vx = p.vel.x;
    player.vy = p.vel.y;
    player.vz = p.vel.z;
    player.headingDeg = p.heading;
    player.trackDeg = Math.hypot(p.vel.x, p.vel.z) > 0.5 ? (Math.atan2(p.vel.x, -p.vel.z) / D2R + 360) % 360 : p.heading;
    player.heightM = p.pos.y - CFG.UNITS.FLOAT_DEPTH_M;
    player.onWater = p.onWater;
    if (!playerKnown) {
      playerBefore.x = player.x;
      playerBefore.y = player.y;
      playerBefore.z = player.z;
      playerKnown = true;
    }
  }

  /** The steps of this frame for one aircraft: all of them near, fewer and longer far away in the air. */
  function stepBody(a, steps) {
    const body = a.body;
    const far = a.distanceM > STEP.fullRateM && !body.state.onWater;
    a.solid.enable(false); // its own solid is not in its own way
    if (!far) {
      const n = Math.min(steps, STEP.maxStepsPerFrame);
      body.setClock(sim.plane.time - n * STEP.fixedS);
      for (let i = 0; i < n; i++) body.step(STEP.fixedS);
      stats.steps += n;
    } else {
      a.farSteps = (a.farSteps || 0) + steps;
      const n = Math.min(Math.floor(a.farSteps / STEP.farEvery), STEP.maxStepsPerFrame);
      a.farSteps -= n * STEP.farEvery;
      const dt = STEP.fixedS * STEP.farEvery;
      body.setClock(sim.plane.time - n * dt);
      for (let i = 0; i < n; i++) body.step(dt);
      stats.steps += n;
    }
    a.solid.enable(body.state.onWater && !body.state.crashed);
  }

  function placeSolid(a) {
    const s = a.body.state;
    a.solidObject.position.set(s.pos.x, 0, s.pos.z);
    a.solidObject.rotation.y = -s.heading * D2R;
    a.solid.setVelocity(s.vel.x, s.vel.z);
  }

  function checkCollision(a) {
    const s = a.body.state;
    if (a.crashed || a.distanceM > SHAPE.REACH_M * 6) return;
    if (player.onWater && s.onWater) return; // on the water the solid does it (sim.world.addSolid)
    const own = modelShape(sim.aircraft.look().model);
    if (!sweptContact(playerBefore, player, sim.plane.q, a.before, s.pos, s.q, SHAPE, own, a.shape)) return;
    sim.world.crash(SHAPE.CRASH_REASON);
    a.hitPlayer = true;
    a.body.crash(SHAPE.CRASH_REASON);
  }

  function flyOne(a, steps, dtSim) {
    const s = a.body.state;
    a.before.x = s.pos.x;
    a.before.y = s.pos.y;
    a.before.z = s.pos.z;
    readFlight(s, a.f);
    if (!a.crashed && dtSim > 0) {
      const c = stepTrafficPilot(a.tp, a.f, player, sim.world.heightAt, dtSim, a.cfg);
      a.body.command(c, dtSim);
      a.body.setTrim(c.trim);
      a.body.setEngine(a.tp.targets.engine);
    }
    a.body.setEffects(a.distanceM < RANGE.effectsM);
    if (steps > 0) stepBody(a, steps);
    placeSolid(a);
    if (a.crashed) a.crashedS += dtSim;
    a.x = s.pos.x;
    a.z = s.pos.z;
    if (sim.mode() === MODE_FLY && !sim.plane.crashed) checkCollision(a);
  }

  function distanceTo(a) {
    const p = a.body.state.pos;
    return Math.hypot(p.x - player.x, p.y - player.y, p.z - player.z);
  }

  function simulate(steps) {
    const dtSim = steps * STEP.fixedS;
    maybeSpawn(dtSim);
    for (let i = fleet.list.length - 1; i >= 0; i--) {
      const a = fleet.list[i];
      a.distanceM = distanceTo(a);
      flyOne(a, steps, dtSim);
      if (goneReason(a, CFG)) remove(a);
    }
  }

  function closingSpeed(a) {
    const s = a.body.state;
    const dx = s.pos.x - player.x;
    const dy = s.pos.y - player.y;
    const dz = s.pos.z - player.z;
    const d = Math.max(1, Math.hypot(dx, dy, dz));
    return -((s.vel.x - player.vx) * dx + (s.vel.y - player.vy) * dy + (s.vel.z - player.vz) * dz) / d;
  }

  /** Where an aircraft is and how it flies now, into `out`: what the map and the chase read (ARCHITECTURE 4.9). */
  function readPlace(a, out) {
    const s = a.body.state;
    out.x = s.pos.x;
    out.y = s.pos.y;
    out.z = s.pos.z;
    out.headingDeg = s.heading;
    out.speedKt = Math.hypot(s.vel.x, s.vel.z) * CFG.UNITS.KT_PER_MS; // over the ground: 0 when moored
    out.onWater = s.onWater;
    out.crashed = a.crashed;
    return out;
  }

  /** The aircraft's entry on the map (sim.map.addAircraft; map-view.js draws it): made once, its place read each frame. */
  function mapEntryOf(a) {
    if (!a.mapEntry) {
      a.mapEntry = {
        id: a.id, type: typeName(a.flown), registration: a.registration.text, model: a.look.model, color: MAP_MARK.COLOR,
        x: 0, y: 0, z: 0, headingDeg: 0, speedKt: 0, onWater: false, crashed: false,
      };
    }
    return readPlace(a, a.mapEntry);
  }

  function drawAndHear(dt) {
    const dark = 1 - Math.max(0, Math.min(1, sim.env.sky.daylight));
    let nearest = null;
    mapList.length = 0;
    for (const a of fleet.list) {
      a.distanceM = distanceTo(a);
      views.update(a, a.body.state, a.body.controls, a.distanceM, dark, dt);
      if (!a.keep) mapList.push(mapEntryOf(a)); // the company draws its own on the map
      if (!a.crashed && a.body.engineOn() && (!nearest || a.distanceM < nearest.distanceM)) nearest = a;
    }
    const inFlight = sim.mode() === MODE_FLY;
    sound.update(nearest && inFlight
      ? { distanceM: nearest.distanceM, closingMs: closingSpeed(nearest), rpm: nearest.body.state.rpm, sound: nearest.sound } : null);
  }

  function onFrame(dt) {
    if (!fleet.list.length && !fleet.flying) {
      pendingSteps = 0;
      mapList.length = 0; // none left: none on the map
      return;
    }
    const t0 = performance.now();
    stats.steps = 0;
    const steps = pendingSteps;
    pendingSteps = 0;
    readPlayer();
    if (sim.mode() === MODE_FLY && steps > 0) simulate(steps);
    drawAndHear(dt);
    stats.aircraft = fleet.list.length;
    stats.ms = performance.now() - t0;
  }

  /* ---- flights starting and ending ---- */

  function onTaskStart(event) {
    clearAll();
    taskId = event.id;
    playerKnown = false;
    if (event.seed != null) {
      seriesSeed = trafficSeed(event.seed);
      seedSeries(0);
    }
    if (trafficAllowed()) startFleet(fleet, density(), rand);
    else stopFleet(fleet);
  }

  function onTaskEnd() {
    taskId = null;
    clearAll();
    stopFleet(fleet);
    sound.stop();
  }

  // never put the player back inside one: a placement clears the traffic round the aircraft
  function clearAround(x, z) {
    for (const a of aircraftNear(fleet, x, z, RESET_CLEAR_RADIUS_M)) remove(a);
    playerKnown = false;
  }

  /* ---- a rewind: the traffic goes back with the flight (rewind-model.js) ---- */

  /** An aircraft that had gone since the moment gone back to is in the world again (its body and pilot are restored after). */
  function bringBack(a) {
    if (fleet.list.indexOf(a) >= 0) return;
    addSolid(a);
    views.add(a);
    fleet.list.push(a);
  }

  /** The aircraft as its restored body has it: where it is, and solid on the water unless it is a wreck. */
  function settle(a) {
    const s = a.body.state;
    a.x = s.pos.x;
    a.z = s.pos.z;
    a.before.x = s.pos.x;
    a.before.y = s.pos.y;
    a.before.z = s.pos.z;
    a.solid.enable(s.onWater && !s.crashed);
    placeSolid(a);
  }

  /**
   * The traffic of the snapshot gone back to: an aircraft that came since goes, each one of then is there again where
   * it was, flying as it flew (one wrecked since flies again, one that had left is back), and the next one is due as
   * it was then, from the same place in the random series. With the setting turned Off since, there is none.
   */
  function restoreTraffic(slot) {
    for (let i = fleet.list.length - 1; i >= 0; i--) if (!isKept(slot, fleet.list[i])) remove(fleet.list[i]);
    for (let i = 0; i < slot.count; i++) {
      bringBack(slot.aircraft[i].aircraft);
      settle(restoreAircraft(slot.aircraft[i]));
    }
    fleet.dueInS = slot.dueInS;
    fleet.flying = slot.flying;
    seedSeries(slot.drawn);
    pendingSteps = 0;
    playerKnown = false;
    // the map's list is this traffic at once: the chase is settled before the next frame (js/api/map-aircraft.js)
    mapList.length = 0;
    for (const a of fleet.list) if (!a.keep) mapList.push(mapEntryOf(a));
    if (!density()) {
      clearAll();
      stopFleet(fleet);
    }
  }

  sim.on('physics', () => {
    pendingSteps++;
  });
  sim.on('frame', onFrame);
  sim.on('task:start', onTaskStart);
  sim.on('task:end', onTaskEnd);
  sim.on('reset', event => clearAround(event.x, event.z));
  sim.addRewindState({
    create: () => createTrafficSlot(sim.world.createBodySnapshot),
    capture: slot => captureTraffic(fleet, drawn, slot),
    restore: restoreTraffic,
  });
  sim.on('menu:open', () => sound.stop());
  sim.map.addLayer(createMapLayer(() => mapList, sim.map.aircraftOutline));
  sim.map.addAircraft(() => mapList);

  /* ---- the service ---- */

  function describe(a) {
    const s = a.body.state;
    return {
      id: a.id, kind: a.tp.pilot.plan.kind, phase: a.tp.pilot.phase, type: a.type, livery: a.livery, model: a.look.model,
      massKg: a.massKg, sound: a.sound,
      registration: a.registration.text,
      x: s.pos.x, y: s.pos.y, z: s.pos.z, headingDeg: s.heading, bankDeg: s.bank / D2R, speedKt: s.ias * CFG.UNITS.KT_PER_MS,
      heightM: s.pos.y - CFG.UNITS.FLOAT_DEPTH_M, onWater: s.onWater, crashed: a.crashed, distanceM: a.distanceM,
      avoiding: a.tp.avoid.active, encounter: a.tp.avoid.kind, holding: a.tp.holding, wentAround: a.tp.pilot.wentAround,
      throttle: s.throttle, flaps: s.flaps, engine: a.body.engineOn(), near: !!(a.view && a.view.near), keep: a.keep, tag: a.tag,
      done: a.tp.pilot.done, paint: a.look.paint ? Object.assign({}, a.look.paint) : null,
      aim: { vertical: a.tp.targets.vertical, heightM: a.tp.targets.heightM, speedKt: a.tp.targets.speedKt,
        headingDeg: a.tp.targets.headingDeg, floorM: a.tp.floorM, pitch: a.tp.controls.pitch, trim: a.tp.controls.trim },
    };
  }

  function find(id) {
    return fleet.list.find(a => a.id === id) || null;
  }

  /** The look of a spawn's choice: a look of the caller's own ({ look: { model, paint, ... } }), or a type and livery by name. */
  function lookOfChoice(choice) {
    if (!choice) return pickLook(rand);
    if (choice.look) return { type: choice.look.model || 'beaver', livery: choice.livery || 'own', look: Object.assign({ span: 1, length: 1 }, choice.look) };
    return namedLook(choice);
  }

  /** The company's ferries (ferry-wiring.js): planned on the page, or in the background, and the routes known. */
  const ferries = createFerries(sim);

  sim.provide('traffic', {
    /** The setting: 'off' | 'rare' | 'normal'. */
    level: () => setting.get(),
    /** True while traffic may turn up (the setting is not Off and the task is the work game or the test flight). */
    active: () => trafficAllowed(),
    /** What an aircraft type flies by (type-config.js flightNumbers: its body and the speeds, turns, climb, descent and
     *  runs its pilot and its ferry planner count with), 'beaver' when the type is not known. */
    typeNumbers: type => flightNumbers(type),
    /** The aircraft now: [{ id, kind, phase, type, livery, model, massKg, sound, registration, x, y, z, headingDeg, bankDeg, speedKt, heightM, onWater, crashed,
     *  distanceM, avoiding, encounter, holding, wentAround, throttle, flaps, engine, near, keep, tag, done, paint }]. */
    list: () => fleet.list.map(describe),
    /** Where aircraft `id` is now, cheaply (nothing made when `out` is given): { x, y, z, headingDeg, speedKt, onWater,
     *  crashed } into `out`, or null when it is not in the world. For a feature that shows its own aircraft on the map. */
    place: (id, out) => {
      const a = find(id);
      return a ? readPlace(a, out || {}) : null;
    },
    /** A plan of a kind ('pass' | 'arrive' | 'depart') where the player is now, or null (spawn-model.js). */
    plan: kind => (readPlayer(), planOne(kind)),
    /** Puts an aircraft on a plan (spawn-model.js's or ferry-model.js's shape) in the world now, whatever the setting;
     *  choice: { type, livery } by name (livery-model.js), at random when left out, or { look } of the caller's own; and
     *  for the work game's company { registration, keep, tag, seed } (launch above). Returns its id. */
    spawn: (plan, choice) => launch(plan, lookOfChoice(choice), choice).id,
    /** A ferry (ferry-model.js) from one dock to another where the world is now, or null: spec { from, to: 'home' or a
     *  cabin record, start: { kind: 'moored', waitS } | { kind: 'air', fraction } | { kind: 'air', x, z, headingDeg,
     *  heightM } | { kind: 'final' }, seed }. Planned on the page's own thread (a quarter of a second to seconds): for
     *  tests and tools; the game asks planFerrySoon. */
    planFerry: ferries.planFerry,
    /** The same ferry worked out in a Web Worker, never holding up a frame: a promise of the plan, or null. */
    planFerrySoon: ferries.planFerrySoon,
    /** The flight from where a start puts it, out of a whole ferry (a plan from the mooring): cheap, on the page. */
    ferryFrom: ferries.ferryFrom,
    /** The flight from one dock to another in a calm (ferry-model.js route): { km, path: [{ x, z }] }, or null when
     *  no ferry can fly it. Planned on the page's own thread: for tests and tools; the game asks ferryRouteKm. */
    ferryRoute: ferries.ferryRoute,
    /** That route as known now, never planned on the page's thread: its km, null (none), or undefined (being worked
     *  out in the background; 'traffic:route' tells when). From the table shipped with the game near home. */
    ferryRouteKm: ferries.ferryRouteKm,
    /** That route's way ([{ x, z }]) as known now: null (none), undefined (being worked out in the background). */
    ferryPath: ferries.ferryPath,
    /** The whole flight of that ferry by an aircraft of `type`, flown ahead of time in the worker (leg-flight-model.js):
     *  { s, rollS, airS, finalS, waterS, track, plan }, null (it does not fly), or undefined (being worked out;
     *  'traffic:flight' tells when). */
    ferryFlight: ferries.ferryFlight,
    /** Where that flight is tS seconds after it began: { x, z, y, headingDeg, speedMs, climbMs, code, index }. */
    ferryFlightAt: ferries.ferryFlightAt,
    /** The plan of an aircraft put into the world where that flight is at tS (for spawn or replan), or null. */
    ferryFlightFrom: ferries.ferryFlightFrom,
    /** That flight's plan from its mooring, the engine started after waitS (below zero: it left that long ago). */
    ferryFlightMoored: ferries.ferryFlightMoored,
    /** That flight's way over the map: [{ x, z }]. */
    ferryFlightPath: ferries.ferryFlightPath,
    /** { worker (the planner's worker runs), pending (ferries waiting to be worked out), table (its version) }. */
    ferryStats: ferries.ferryStats,
    /** Gives aircraft `id` a new plan from where it is (a ferry moored off the dock it came to). -> false when not there. */
    replan: (id, plan) => {
      const a = find(id);
      if (!a || a.crashed) return false;
      a.plan = plan;
      a.tp = createTrafficPilot(plan);
      return true;
    },
    remove: id => {
      const a = find(id);
      if (a) remove(a);
    },
    clear: clearAll,
    /** Seconds until the next aircraft is due (Infinity when none is). */
    dueInS: () => fleet.dueInS,
    /** What the last frame cost: { steps (physics steps of all traffic), ms (the whole frame's traffic work), aircraft }. */
    stats: () => Object.assign({}, stats),
    /** The engine heard now, for the tests: { radial, hum, whine, hiss } loudness (the twin's null until one was heard), or null. */
    soundLevels: () => sound.levels(),
  });
}
