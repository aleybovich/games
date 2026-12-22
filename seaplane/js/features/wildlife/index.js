// Living world (PLAN 1.5): fishing boats, ferries, whales and birds around the aircraft.
// Wiring only: the setting, the world model (world-model.js and the models it uses), one view
// per kind, the nav-map layer and the 'wildlife' service.
import { CRASH_REASONS, GULL_CRY, HORN, RESET_CLEAR_RADIUS_M, SETTING } from './config.js';
import {
  clearAround, clearManual, createLivingWorld, findCollision, removeManual, setWorldEnabled, spawnManual, updateWorld,
} from './world-model.js';
import { MANUAL_KINDS, manualSpec } from './manual-model.js';
import { countEntities, describeKind, nearestOfKind } from './query-model.js';
import { probeSetFor } from './probe-set-model.js';
import { createBoatViews } from './boat-view.js';
import { createFerryViews } from './ferry-view.js';
import { createNavLightMaterials } from './lights-view.js';
import { createWhaleViews } from './whale-view.js';
import { birdCapacity, createBirdViews } from './bird-view.js';
import { createWakeViews } from './wake-view.js';
import { createMapLayer } from './map-view.js';
import { createSounds } from './sound-view.js';

/** The Graphics setting's value for Fast. */
const GRAPHICS_FAST = 'low';
/** The Sound setting's value for On. */
const SOUND_ON = true;
/** The mode in which the aircraft is being flown (sim.mode()). */
const MODE_FLY = 'fly';

function graphicsQuality(sim) {
  return sim.ui.getSetting('graphics') === GRAPHICS_FAST ? 'fast' : 'high';
}

/** Called once by js/features/index.js with the public API (docs/ARCHITECTURE.md). */
export function install(sim) {
  const quality = graphicsQuality(sim);
  const world = createLivingWorld({ heightAt: sim.world.heightAt, quality, home: sim.world.home });
  const lights = createNavLightMaterials();
  const views = {
    boat: createBoatViews({ world: sim.world, quality }),
    ferry: createFerryViews({ world: sim.world, quality, lights }),
    pod: createWhaleViews({ world: sim.world, quality }),
    flock: createBirdViews({ world: sim.world, quality, capacity: birdCapacity(world.caps) }),
  };
  const wakes = createWakeViews({ world: sim.world, env: sim.env, capacity: world.caps.wakeSamples });
  // probeSet: the points of the airframe flown that can touch things (probe-set-model.js), read every frame
  const aircraft = { x: 0, y: 0, z: 0, q: null, probeSet: probeSetFor(null) };
  // one stand-in of every model drawn by itself (the birds' meshes are always in the scene): drawn once off
  // screen while the game loads, so no shader is compiled when the first boat or whale comes into view
  for (const view of [views.boat, views.ferry, views.pod, wakes]) {
    for (const object of view.warmUpObjects()) sim.world.warmUp(object);
  }
  const sounds = createSounds({ soundOn: () => sim.ui.getSetting('sound') === SOUND_ON });
  /** When each ferry last sounded its horn (world clock seconds), by id. */
  const hornedAtS = new Map();

  const setting = sim.ui.addSetting({
    id: SETTING.id,
    label: SETTING.label,
    options: SETTING.options,
    default: SETTING.default,
    onChange: applySetting,
  });

  function isOn() {
    return setting.get() === SETTING.on;
  }

  function applySetting() {
    setWorldEnabled(world, isOn());
  }

  /* ---- model to views ---- */

  function hasWake(entity) {
    return entity.kind === 'boat' || entity.kind === 'ferry';
  }

  function onSpawn(entity) {
    const view = views[entity.kind];
    if (view) view.add(entity);
    if (hasWake(entity)) wakes.add(entity);
  }

  function onDespawn(entity) {
    hornedAtS.delete(entity.id);
    const view = views[entity.kind];
    if (view) view.remove(entity);
    if (hasWake(entity)) wakes.remove(entity);
  }

  /* ---- sounds ---- */

  // a ferry stopping for the aircraft sounds its horn, but not again for a while
  function onGiveWay(ferry) {
    const last = hornedAtS.get(ferry.id);
    if (last !== undefined && world.clockS - last < HORN.minIntervalS) return;
    hornedAtS.set(ferry.id, world.clockS);
    sounds.horn(ferry.distanceM);
  }

  function gullNotes() {
    return GULL_CRY.notesMin + Math.floor(Math.random() * (GULL_CRY.notesMax - GULL_CRY.notesMin + 1));
  }

  // gulls close by now and then call
  function maybeCry(dt) {
    const flocks = world.lists.flock;
    for (let i = 0; i < flocks.length; i++) {
      const flock = flocks[i];
      if (flock.species !== 'gull' || flock.distanceM > GULL_CRY.rangeM) continue;
      if (Math.random() < GULL_CRY.chancePerS * dt) sounds.cry(flock.distanceM, gullNotes());
    }
  }

  /* ---- every frame ---- */

  function readAircraft() {
    const pos = sim.plane.pos;
    aircraft.x = pos.x;
    aircraft.y = pos.y;
    aircraft.z = pos.z;
    aircraft.q = sim.plane.q;
    aircraft.probeSet = probeSetFor(airframeShape());
  }

  /** The airframe the player flies now (it changes at the hangar): sim.aircraft.shape(), or null without one. */
  function airframeShape() {
    return typeof sim.aircraft.shape === 'function' ? sim.aircraft.shape() : null;
  }

  // hitting a boat, a ferry or a surfaced whale ends the flight, with what was hit as the reason
  function checkCollision() {
    if (sim.mode() !== MODE_FLY || sim.plane.crashed) return;
    const hit = findCollision(world, aircraft);
    if (hit) sim.world.crash(CRASH_REASONS[hit.kind]);
  }

  function onFrame(dt) {
    if (!world.enabled) return;
    readAircraft();
    updateWorld(world, dt, aircraft);
    checkCollision();
    views.boat.update();
    views.ferry.update();
    views.pod.update();
    views.flock.update(world.clockS);
    wakes.update(world.clockS, aircraft.x, aircraft.z);
    lights.update(sim.env.sky.daylight);
    if (sim.mode() === MODE_FLY) maybeCry(dt);
  }

  function onReset(event) {
    clearAround(world, event.x, event.z, RESET_CLEAR_RADIUS_M);
  }

  // Boats and whales are not rolled back by a rewind (the one part of the world that is not: they carry nothing of
  // the game's state, PLAN row 69): clear them round the aircraft's restored position, as at a reset, so the pilot is
  // never put back inside one.
  function onRewind() {
    clearAround(world, sim.plane.pos.x, sim.plane.pos.z, RESET_CLEAR_RADIUS_M);
  }

  /* ---- the service ---- */

  function spawn(kind, options) {
    const spec = manualSpec(kind, options, world.clockS);
    if (!spec) return null;
    const entity = spawnManual(world, spec);
    return entity ? entity.id : null;
  }

  world.listeners.spawn = onSpawn;
  world.listeners.despawn = onDespawn;
  world.listeners.giveWay = onGiveWay;
  applySetting();
  sim.on('frame', onFrame);
  sim.on('reset', onReset);
  sim.on('rewind', onRewind);
  sim.map.addLayer(createMapLayer(world.lists));

  sim.provide('wildlife', {
    /** true while the Traffic & wildlife setting is On. */
    enabled: isOn,
    /** Boats and ferries now: [{ id, kind: 'boat' | 'ferry', x, z, headingDeg, speedMps, lengthM, givingWay }]. */
    vessels: () => describeKind(world, 'vessel'),
    /** Whale groups now: [{ id, kind: 'whale', species, x, z, count, surfaced }]. */
    whales: () => describeKind(world, 'whale'),
    /** Bird flocks now: [{ id, kind: 'birds', species, x, y, z, count }]. */
    birds: () => describeKind(world, 'birds'),
    /** The nearest 'boat' | 'ferry' | 'vessel' | 'whale' | 'birds' to pos { x, z } (+ distanceM), or null. */
    nearest: (kind, pos, maxDistanceM) => nearestOfKind(world, kind, pos, maxDistanceM),
    /** { boats, ferries, whales, flocks, birds }: how many exist now. */
    counts: () => countEntities(world),
    /** The kinds spawn() takes. */
    kinds: MANUAL_KINDS.slice(),
    /** Places one thing by hand (tests, screenshots, missions): see manual-model.js. Returns its id or null. */
    spawn,
    /** Removes something placed with spawn(). */
    remove: id => removeManual(world, id),
    /** Removes everything placed with spawn(). */
    clearSpawned: () => clearManual(world),
  });
}
