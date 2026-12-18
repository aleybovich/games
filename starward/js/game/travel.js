// Getting from place to place: hyperspace between systems and galaxies, interdiction, docking and launching.
import { THREE, UP, v1, forwardOf, lookQuat } from '../engine/three.js';
import { gfx, baseFov } from '../engine/gfx.js';
import { starsObject } from '../engine/backdrop.js';
import { genGalaxy, sysDist, GOVERNMENTS, ECONOMIES, LAWFUL_FROM } from '../model/galaxy.js';
import { marketFor, GOODS } from '../model/economy.js';
import { genOffers, settleOnDock, expiredContracts, contractTitle } from '../model/contracts.js';
import { saveCareer } from '../model/career.js';
import { WANTED_AT, legalName } from '../model/equipment.js';
import { difficultyOf, threatLevel, pirateCount } from '../model/balance.js';
import { lerp } from '../model/rng.js';
import { game, galaxyNow, systemNow, stats } from './state.js';
import { msg, banner, flash, emit } from './bus.js';
import { audio } from './audio.js';
import { buildSystem, buildDeepSpace, clearEntities } from './world.js';
import { spawnPolice, spawnTrader, spawnPirates, spawnKryl, spawnBoss, spawnNavy, removeShip } from './npc.js';
import { worldNow, piracyOf, termsOf, contractDone, smuggled, factions } from './living.js';
import { bump } from './player.js';
import { POD_REWARD } from './weapons.js';
import { storage } from './storage.js';

const COUNTDOWN = 3;
const TUNNEL_SECONDS = 2.6;
const GALACTIC_TUNNEL_SECONDS = 3.8;
const INTERDICTION_CHANCE = 0.07;
const INTERDICTION_FROM_KILLS = 5;
const DEEP_RECHARGE_SECONDS = 25;
const ARRIVAL_DISTANCE = 16000;
const LEGAL_FADE_PER_JUMP = 8;
const BLOCKADE_SHIPS = 3;
const HEADLINE_LY = 20;             // how far away a day's big story can be and still be called out on arrival

export function save() { saveCareer(storage, game.S); }

/* ---------- hyperspace ---------- */

export function startJump() {
  if (game.mode !== 'flight' || game.hyper) return;
  const S = game.S;
  if (game.world.deep) {
    if (game.deepRecharge > 0) { msg(`Hyperdrive recharging · ${Math.ceil(game.deepRecharge)} s`, 'warn'); return; }
    game.hyper = { phase: 'count', t: COUNTDOWN, free: true, dest: game.deepDest };
    msg('Hyperdrive charged. Resuming course.');
    audio.beep();
    return;
  }
  const galaxy = galaxyNow();
  if (S.target == null || S.target === S.sys) { msg('Pick a destination on the galaxy map first', 'warn'); emit('openMap'); return; }
  const distance = sysDist(galaxy.systems[S.sys], galaxy.systems[S.target]);
  if (distance > S.fuel + 1e-6) { msg(`Not enough fuel: ${distance.toFixed(1)} LY needed, ${S.fuel.toFixed(1)} LY in the tank`, 'bad'); return; }
  game.hyper = { phase: 'count', t: COUNTDOWN, dest: S.target, dist: distance };
  msg(`Hyperdrive charging for ${galaxy.systems[S.target].name}...`);
  audio.beep();
}

export function startGalacticJump() {
  if (game.mode !== 'flight' || game.hyper || game.world.deep) return;
  if (game.S.galDrives < 1) { msg('No galactic hyperdrive fitted', 'warn'); return; }
  game.hyper = { phase: 'count', t: COUNTDOWN + 1, galactic: true };
  msg('Galactic hyperdrive spooling. Brace.', 'warn');
  audio.alarm();
}

function enterTunnel() {
  const hyper = game.hyper;
  hyper.phase = 'tunnel';
  hyper.t = hyper.galactic ? GALACTIC_TUNNEL_SECONDS : TUNNEL_SECONDS;
  game.cruise = false; game.autopilot = false;
  clearEntities();
  if (game.world.group) game.world.group.visible = false;
  const stars = starsObject();
  if (stars) stars.visible = false;
  gfx.scene.background = null;
  emit('tunnel', true, !!hyper.galactic);
  audio.jump();
}

function leaveTunnel() {
  const hyper = game.hyper;
  const S = game.S;
  game.hyper = null;
  emit('tunnel', false);
  const stars = starsObject();
  if (stars) stars.visible = true;
  gfx.camera.fov = baseFov();
  gfx.camera.updateProjectionMatrix();
  if (hyper.galactic) {
    S.galDrives--;
    const from = systemNow();
    const next = genGalaxy(S.gal + 1);
    // arrive at the system nearest to where you left, on the new map
    let nearest = 0, nearestDistance = 1e9;
    next.systems.forEach((system, i) => { const d = sysDist(system, from); if (d < nearestDistance) { nearestDistance = d; nearest = i; } });
    S.gal = next.index; S.target = null;
    const lost = S.missions.filter(m => m.gal !== next.index).length;
    S.missions = S.missions.filter(m => m.gal === next.index);
    if (lost) setTimeout(() => msg(`${lost} contract${lost > 1 ? 's' : ''} left behind in the old galaxy`, 'warn'), 3500);
    arrive(nearest, { galactic: true });
  } else if (hyper.free) {
    arrive(hyper.dest, {});
  } else {
    S.fuel = Math.max(0, S.fuel - hyper.dist);
    if (S.kills >= INTERDICTION_FROM_KILLS && Math.random() < INTERDICTION_CHANCE) { game.deepDest = hyper.dest; enterDeepSpace(); }
    else arrive(hyper.dest, {});
  }
  flash('rgba(220,235,255,.9)', 1);
}

export function updateHyper(dt) {
  const hyper = game.hyper;
  if (!hyper) return;
  hyper.t -= dt;
  if (hyper.phase === 'count') { if (hyper.t <= 0) enterTunnel(); return; }
  gfx.camera.fov = lerp(gfx.camera.fov, Math.max(100, baseFov() + 8), Math.min(1, dt * 2));
  gfx.camera.updateProjectionMatrix();
  game.player.speed = 4000;
  if (hyper.t <= 0) leaveTunnel();
}

function enterDeepSpace() {
  const { player, S } = game;
  S.day++;
  buildDeepSpace(galaxyNow());
  player.obj.position.set(0, 0, 0);
  player.obj.quaternion.identity();
  player.speed = 200; player.throttle = 0.5;
  game.deepRecharge = DEEP_RECHARGE_SECONDS;
  banner('Interdiction', 'Dragged out of hyperspace between stars');
  game.pending.push({ t: 2.5, fn: () => spawnKryl(Math.min(4, 1 + Math.floor(Math.random() * 2 + threatLevel(S) * 1.5)), 3500) });
}

/** Puts the player well out from the station of the current system, facing it. */
function placeAtArrival(speed) {
  const { player, world } = game;
  const station = world.station;
  const across = v1.crossVectors(station.axis, UP).normalize();
  player.obj.position.copy(station.pos).addScaledVector(station.axis, ARRIVAL_DISTANCE).addScaledVector(across, 3000);
  lookQuat(player.obj.position, station.pos, UP, player.obj.quaternion);
  player.speed = speed; player.throttle = 0.6;
  player.rot.set(0, 0, 0);
}

function startTraffic(system, withPirates) {
  const { S, world } = game;
  const wardens = 1 + Math.floor(system.gov / 3);
  for (let i = 0; i < wardens; i++) spawnPolice(true);
  if (world.siege) spawnNavy(BLOCKADE_SHIPS, world.siege.by);      // a blockade: few freighters get through
  else for (let i = 0; i < 1 + Math.floor(Math.random() * 2); i++) spawnTrader();
  if (!withPirates) return;
  const danger = piracyOf(system.i);
  const difficulty = difficultyOf(game.settings);
  if (Math.random() < danger * 0.6 * difficulty.packs) {
    game.pending.push({ t: 9 + Math.random() * 6, fn: () => { if (game.mode === 'flight' && world.sys === system) spawnPirates(pirateCount(danger, threatLevel(S), difficulty.packs, Math.random())); } });
  }
  for (const mission of S.missions) {
    if (mission.type === 'bounty' && mission.gal === S.gal && mission.sys === system.i) {
      game.pending.push({ t: 6, fn: () => { if (game.mode === 'flight' && world.sys === system) spawnBoss(mission); } });
    }
  }
}

export function arrive(systemIndex, options) {
  const S = game.S;
  S.sys = systemIndex; S.day++;
  S.legal = Math.max(0, S.legal - LEGAL_FADE_PER_JUMP);
  game.policeAggro = false;
  S.visited[S.gal + ':' + systemIndex] = 1;
  if (S.target === systemIndex) S.target = null;
  const galaxy = galaxyNow();
  const system = galaxy.systems[systemIndex];
  buildSystem(galaxy, system);
  placeAtArrival(250);
  const { event, holder, siege } = game.world;
  banner(system.name, `${options.galactic ? galaxy.name + ' · ' : ''}${holder.id ? holder.name : GOVERNMENTS[system.gov]} · ${ECONOMIES[system.econ].name} · Tech ${system.tech}${event ? ' · ' + event.name : ''}`);
  if (siege) msg(`${factions()[siege.by].name} warships are blockading ${system.name}.${game.world.navyHostile ? ' They know your ship, and they will fire.' : ' They are not after you, yet.'}`, 'warn');
  if (game.world.wardensHostile) msg(`The ${holder.name} has you marked as an enemy. Its wardens will fire on sight.`, 'bad');
  // the day's big story, if it happened near enough to matter
  const headline = worldNow().news.find(item => item.day === S.day && !item.you && sysDist(system, galaxy.systems[item.sys]) <= HEADLINE_LY);
  if (headline) game.pending.push({ t: 5, fn: () => msg('News: ' + headline.text) });
  for (const mission of expiredContracts(S.missions, S.day)) {
    S.missions = S.missions.filter(m => m !== mission);
    msg(`Contract failed: ${contractTitle(mission)} ran out of time`, 'bad');
  }
  startTraffic(system, true);
  game.spawnTimer = 20;
  S.docked = false;
  save();
}

/** Resuming a career that was saved in flight: the same system, fresh traffic. */
export function resumeInFlight() {
  const system = systemNow();
  placeAtArrival(200);
  banner(system.name, `${GOVERNMENTS[system.gov]} · ${ECONOMIES[system.econ].name}`);
  startTraffic(system, false);
}

/* ---------- docking ---------- */

export function openStation(tab = 'market') {
  const S = game.S;
  const galaxy = galaxyNow();
  game.market = marketFor(galaxy, systemNow(), S.day, termsOf(S.sys));
  game.offers = genOffers(galaxy, S.sys, S.day, S.kills);
  emit('hud', false);
  emit('docked', tab);
}

export function dock() {
  const { S, player } = game;
  if (S.legal >= WANTED_AT) { bump('Docking refused. Outlaws are not welcome. Lie low for a few jumps.'); return; }
  game.mode = 'docked';
  S.docked = true;
  game.cruise = false; game.autopilot = false;
  player.speed = 0; player.throttle = 0; player.boosting = false;
  S.shield = stats().maxShield;
  for (const ship of game.npcs) if (ship.target === 'player' && ship.role !== 'police') ship.target = null;
  for (const missile of game.missiles) gfx.scene.remove(missile.m);
  game.missiles.length = 0;
  for (const mission of settleOnDock(S)) { contractDone(); msg(`${contractTitle(mission)}: complete · +${mission.reward.toLocaleString('en-US')} cr`, 'good'); }
  if (S.rescued) {
    const reward = S.rescued * POD_REWARD;
    S.credits += reward; S.earned += reward;
    msg(`${S.rescued} rescued pilot${S.rescued > 1 ? 's' : ''} handed over · +${reward} cr`, 'good');
    S.rescued = 0;
  }
  audio.dock();
  save();
  openStation('market');
}

export function launch() {
  const { S, player, world } = game;
  const station = world.station;
  if (!station) return;
  game.mode = 'flight';
  S.docked = false;
  player.obj.position.copy(station.pos).addScaledVector(station.axis, 110);
  lookQuat(player.obj.position, v1.copy(station.pos).addScaledVector(station.axis, 2000), UP, player.obj.quaternion);
  player.speed = 170; player.throttle = 0.5; player.grace = 2.2;
  player.rot.set(0, 0, 0);
  player.heat = 0; player.over = false; player.boost = 1;
  // customs scan on the way out
  let contraband = 0;
  for (const good of GOODS) if (good.restricted) contraband += S.cargo[good.id] || 0;
  if (contraband > 0 && systemNow().gov >= LAWFUL_FROM - 1) {
    S.legal += Math.min(30, contraband);
    smuggled(contraband);
    msg(`Customs scan flagged ${contraband} t of contraband. Legal status: ${legalName(S.legal)}`, 'bad');
  }
  for (const ship of game.npcs.slice()) {
    if ((ship.role === 'pirate' || ship.role === 'kryl') && ship.pos.distanceTo(station.pos) < 7000) removeShip(ship);
    // a blockade lets a launching ship clear the port before it takes an interest
    if (ship.role === 'navy' && ship.target === 'player') ship.target = null;
  }
  emit('hud', true);
  emit('launched');
  save();
}
void THREE; void forwardOf;
