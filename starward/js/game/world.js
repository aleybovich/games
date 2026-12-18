// Builds and tears down the place you are in: the star, the planet and its moons, the station, an asteroid field.
import { THREE, UP, disposeTree } from '../engine/three.js';
import { gfx } from '../engine/gfx.js';
import { bakeBackdrop, ensureStars } from '../engine/backdrop.js';
import { buildWorld } from '../engine/planet.js';
import { buildSun } from '../engine/sun.js';
import { buildStation } from '../engine/station.js';
import { buildField } from '../engine/asteroids.js';
import { clearFx } from '../engine/fx.js';
import { mulberry32, hash2 } from '../model/rng.js';
import { STAR_COLORS } from '../model/galaxy.js';
import { STATION_CLEARANCE } from '../model/station-model.js';
import { game } from './state.js';
import { refreshSystem } from './living.js';

const STATION_ALTITUDE = 2600;     // above twice the planet's radius
const BELT_DISTANCE = 27000;       // from the station, off to one side
const ROCK_TINTS = [0x8a7a6a, 0x6f6a66, 0x9a6f4c, 0x77808a];

function emptyWorld() {
  return { group: null, station: null, planet: null, sun: null, sys: null, deep: false, moons: [], belt: null, event: null, holder: null, siege: null, wardensHostile: false, navyHostile: false };
}

/** Removes every ship, shot and loose object, keeping the system. */
export function clearEntities() {
  const { scene } = gfx;
  for (const ship of game.npcs) { scene.remove(ship.mesh); if (ship.trail) scene.remove(ship.trail.line); }
  for (const bolt of game.bolts) scene.remove(bolt.m);
  for (const missile of game.missiles) scene.remove(missile.m);
  for (const can of game.cans) scene.remove(can.m);
  game.npcs.length = 0; game.bolts.length = 0; game.missiles.length = 0; game.cans.length = 0; game.pending.length = 0;
  game.player.target = null;
  clearFx();
}

export function clearWorld() {
  clearEntities();
  const world = game.world;
  if (world.group) {
    gfx.scene.remove(world.group);
    if (world.planet) world.planet.dispose();
    for (const moon of world.moons) moon.dispose();
    disposeTree(world.group);
  }
  game.world = emptyWorld();
}

export function buildSystem(galaxy, system) {
  clearWorld();
  const world = game.world;
  const rand = mulberry32(hash2(galaxy.index * 31 + 7, system.i * 131 + 5));
  world.group = new THREE.Group();
  gfx.scene.add(world.group);
  world.sys = system;
  refreshSystem();

  const sunDir = new THREE.Vector3(rand() - 0.5, (rand() - 0.5) * 0.6, rand() - 0.5).normalize();
  const starColor = new THREE.Color(STAR_COLORS[system.star]);
  world.sun = buildSun(sunDir, starColor);
  world.group.add(world.sun.group);
  const light = starColor.clone().lerp(new THREE.Color(1, 1, 1), 0.5);
  gfx.sunLight.position.copy(sunDir).multiplyScalar(1000);
  gfx.sunLight.color.copy(light);
  gfx.sunLight.intensity = 2.5;
  gfx.ambient.color.copy(starColor).lerp(new THREE.Color(0x2a3a4c), 0.75);
  gfx.ambient.intensity = 0.45;

  world.planet = buildWorld({ ptype: system.ptype, radius: system.radius, seed: system.seed, pop: parseFloat(system.pop), ringed: system.ringed }, rand, sunDir, light);
  world.group.add(world.planet.group);

  // the station orbits on the day side's edge, so the planet beside it is half lit
  const side = new THREE.Vector3().crossVectors(sunDir, UP).normalize();
  const axis = side.clone().multiplyScalar(0.85).addScaledVector(sunDir, 0.3).add(new THREE.Vector3(0, (rand() - 0.5) * 0.5, 0)).normalize();
  const R = world.planet.R;
  const orbit = system.ringed ? Math.max(R * 2 + STATION_ALTITUDE, world.planet.ringOuter + 3500) : R * 2 + STATION_ALTITUDE;
  const stationPos = axis.clone().multiplyScalar(orbit);
  if (system.ringed) stationPos.addScaledVector(UP, R * 0.9); // clear of the ring plane
  world.station = buildStation(stationPos, axis, rand, system.stationKind);
  world.group.add(world.station.root);

  // moons: small cratered worlds on the far side from the station
  for (let k = 0; k < system.moons; k++) {
    const moonRadius = 700 + rand() * 1300;
    const moon = buildWorld({ ptype: rand() < 0.75 ? 'barren' : 'ice', radius: moonRadius, seed: system.seed * 3.1 + k * 17, pop: 0, ringed: false }, rand, sunDir, light, 0.25);
    const direction = axis.clone().multiplyScalar(-1).addScaledVector(side, (rand() - 0.5) * 1.6).addScaledVector(UP, (rand() - 0.5) * 0.9).normalize();
    moon.group.position.copy(direction.multiplyScalar(R * (3.2 + k * 1.3) + moonRadius + rand() * 3000));
    moon.spin = 0.002;
    world.group.add(moon.group);
    world.moons.push(moon);
  }

  if (system.belt) {
    const across = new THREE.Vector3().crossVectors(axis, UP).normalize();
    const centre = world.station.pos.clone().addScaledVector(across, -BELT_DISTANCE).addScaledVector(axis, 6000 + rand() * 8000);
    world.belt = buildField(centre, hash2(galaxy.index + 5, system.i * 7 + 3), ROCK_TINTS[Math.floor(rand() * ROCK_TINTS.length)]);
    world.group.add(world.belt.group);
  }

  bakeBackdrop(galaxy, system, sunDir, starColor, false);
  ensureStars(galaxy.index);
}

/** Interstellar space, where an interdicted jump leaves you: no star, no station, a green dusk. */
export function buildDeepSpace(galaxy) {
  clearWorld();
  const world = game.world;
  world.group = new THREE.Group();
  gfx.scene.add(world.group);
  world.deep = true;
  const sunDir = new THREE.Vector3(0.3, 0.5, -0.8).normalize();
  gfx.sunLight.position.copy(sunDir).multiplyScalar(1000);
  gfx.sunLight.color.set(0x9effc0);
  gfx.sunLight.intensity = 1.4;
  gfx.ambient.color.set(0x1a3a2a);
  bakeBackdrop(galaxy, null, sunDir, new THREE.Color(0x6aff9a), true);
  ensureStars(galaxy.index);
}

/** Distance from `position` to the surface of the nearest large body (planet, moon, star, station). */
export function nearestMassDistance(position) {
  const world = game.world;
  let nearest = 1e9;
  if (world.planet) nearest = Math.min(nearest, position.length() - world.planet.R);
  for (const moon of world.moons) nearest = Math.min(nearest, position.distanceTo(moon.pos) - moon.R);
  if (world.sun) nearest = Math.min(nearest, position.distanceTo(world.sun.pos) - world.sun.R);
  if (world.station) nearest = Math.min(nearest, position.distanceTo(world.station.pos) - STATION_CLEARANCE);
  return nearest;
}

/** Keeps a spawn point out of the planet. */
export function safePosition(position) {
  const planet = game.world.planet;
  if (planet) {
    const distance = position.length();
    const least = planet.R + 1500;
    if (distance < least) position.multiplyScalar(least / distance);
  }
  return position;
}

export function updateWorld(dt) {
  const world = game.world;
  if (world.planet) world.planet.update(dt);
  for (const moon of world.moons) moon.update(dt);
  if (world.sun) world.sun.update(dt);
  if (world.station) world.station.update(dt, game.time);
  if (world.belt) world.belt.update(dt);
}
