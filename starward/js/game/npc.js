// Other ships: who shows up, how they fly and fight, what happens when they are hit or destroyed.
import { THREE, TAU, UP, v1, v2, v3, v4, q1, randUnit, forwardOf, lookQuat } from '../engine/three.js';
import { gfx } from '../engine/gfx.js';
import { cloneModel, enginesOf, updateEngines } from '../engine/ships.js';
import { emit as particle } from '../engine/particles.js';
import { explode, shieldHit } from '../engine/fx.js';
import { approach, lerp, clamp } from '../model/rng.js';
import { SHIPS, HOSTILE_ROLES, OUTLAW_ROLES, scaledStats, bountyFor, lootFor } from '../model/ships.js';
import { RANKS, rankOf, WANTED_AT, legalName } from '../model/equipment.js';
import { difficultyOf, threatLevel, pirateCount, heavyChance, aimError } from '../model/balance.js';
import { GOODS, GOOD_INDEX } from '../model/economy.js';
import { PORT_RADIUS } from '../model/station-model.js';
import { game, flying } from './state.js';
import { msg, banner } from './bus.js';
import { audio } from './audio.js';
import { safePosition } from './world.js';
import { piracyOf, killed, factions } from './living.js';
import { spawnBolt, launchMissile, spawnCan, leadPoint } from './weapons.js';

const NPC_BOLT_SPEED = 2600;
const TAIL_RANGE = 380;         // m: where an attacker likes to sit behind its target
const FLEE_DESPAWN = 11000;
const TRAIL_POINTS = 22;
const SPORES_PER_SEEKER = 2;

/* ---------- spawning ---------- */

function makeTrail(color) {
  const positions = new Float32Array(TRAIL_POINTS * 3), colors = new Float32Array(TRAIL_POINTS * 3);
  const c = new THREE.Color(color);
  for (let i = 0; i < TRAIL_POINTS; i++) { const k = Math.pow(1 - i / (TRAIL_POINTS - 1), 2) * 0.9; colors.set([c.r * k, c.g * k, c.b * k], i * 3); }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({ vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
  line.frustumCulled = false;
  gfx.scene.add(line);
  return { line, positions, timer: 0, primed: false };
}

/** Other ships are drawn (and can be hit) this much larger than their model, so a fight at range still reads. */
const SHIP_SCALE = 1.5;

export function spawnShip(type, role, pos, lookAt, trailColor) {
  const S = game.S;
  const base = scaledStats(type, S.gal);
  const mesh = cloneModel(type);
  mesh.position.copy(pos);
  mesh.scale.setScalar(SHIP_SCALE);
  gfx.scene.add(mesh);
  if (lookAt) lookQuat(pos, lookAt, UP, mesh.quaternion);
  const bonus = game.world.event && game.world.event.bounty ? game.world.event.bounty : 1;
  const ship = {
    type, role, mesh, pos: mesh.position, q: mesh.quaternion,
    speed: base.speed * 0.7, maxSpeed: base.speed, turn: base.turn,
    hp: base.hp, maxHp: base.hp, shield: base.sh, maxShield: base.sh, dmg: base.dmg, rate: base.rate,
    r: base.r * SHIP_SCALE * (type === 'boss' ? 1.3 : 1), skill: base.skill, ecm: base.ecm || 0, col: base.col,
    fireCd: 1 + Math.random() * 1.5, burst: 0,
    state: 'attack', stateT: 0, target: null,
    bounty: bountyFor(type, S.gal, Math.random(), bonus), name: base.label,
    missiles: base.missiles && Math.random() < base.missiles ? 1 : 0,
    vel: new THREE.Vector3(), alive: true, engines: enginesOf(mesh),
    phase: 0, fleeT: 0, patrol: Math.random() * TAU, breakDir: new THREE.Vector3(),
    crime: false, lastHit: 9, gun: 0, jettisoned: false, spores: 0, sporeCd: 6 + Math.random() * 6,
    trail: role === 'trader' ? null : makeTrail(trailColor || base.col),
  };
  mesh.traverse(node => { if (node.userData.ring) ship.ring = node; });
  game.npcs.push(ship);
  return ship;
}

export function removeShip(ship) {
  ship.alive = false;
  gfx.scene.remove(ship.mesh);
  if (ship.trail) { gfx.scene.remove(ship.trail.line); ship.trail.line.geometry.dispose(); ship.trail.line.material.dispose(); }
  const index = game.npcs.indexOf(ship);
  if (index >= 0) game.npcs.splice(index, 1);
  if (game.player.target === ship) game.player.target = null;
}

function nearPlayer(distance, spread = 0) {
  return safePosition(game.player.obj.position.clone().add(randUnit(v1).multiplyScalar(distance + Math.random() * spread)));
}
function scatter(base, radius) {
  return base.clone().add(randUnit(v1).multiplyScalar(radius));
}

export function spawnPirates(count) {
  const S = game.S;
  const base = nearPlayer(4800, 1800);
  const threat = threatLevel(S);
  const lawless = game.world.sys && game.world.sys.gov <= 1;
  if (lawless && Math.random() < 0.3) {
    // a swarm of Wasps: many, fragile, poor shots
    const swarm = Math.min(6, count + 2);
    for (let i = 0; i < swarm; i++) { const ship = spawnShip('wasp', 'pirate', scatter(base, 100 + i * 50), game.player.obj.position); ship.target = 'player'; ship.name = 'Wasp (raider)'; }
    msg(`Contact: a swarm of ${swarm} Wasps inbound`, 'warn');
  } else {
    const heavy = Math.random() < heavyChance(threat, S.gal);
    for (let i = 0; i < count; i++) {
      const type = heavy && i === 0 ? 'talon' : 'jackal';
      const ship = spawnShip(type, 'pirate', scatter(base, 120 + i * 60), game.player.obj.position);
      ship.target = 'player';
      ship.name = type === 'talon' ? 'Talon (pirate)' : 'Jackal (pirate)';
    }
    msg(count > 1 ? `Contact: ${count} pirate signatures inbound` : 'Contact: pirate signature inbound', 'warn');
  }
  audio.alarm();
}
export function spawnTrader() {
  const station = game.world.station;
  if (!station) return;
  const pos = safePosition(station.pos.clone().add(randUnit(v1).multiplyScalar(7000 + Math.random() * 5000)));
  const type = Math.random() < 0.25 ? 'drover' : 'mule';
  spawnShip(type, 'trader', pos, station.pos);
}
export function spawnPolice(near) {
  const station = game.world.station;
  if (!station) return;
  const pos = station.pos.clone().addScaledVector(station.axis, 900).add(randUnit(v1).multiplyScalar(near ? 600 : 1500));
  spawnShip('warden', 'police', pos, station.pos);
}
/** Warships of a power blockading this system. They fight the wardens, and anyone their power has no love for. */
export function spawnNavy(count, factionId) {
  const station = game.world.station;
  if (!station) return;
  const faction = factions()[factionId];
  const across = v2.crossVectors(station.axis, UP).normalize();
  const base = station.pos.clone().addScaledVector(station.axis, NAVY_STANDOFF).addScaledVector(across, -2600);
  for (let i = 0; i < count; i++) {
    const ship = spawnShip('lancer', 'navy', safePosition(scatter(base, 500 + i * 120)), station.pos, faction.color);
    ship.name = `${faction.short} Lancer (blockade)`;
    ship.faction = factionId; ship.tint = faction.color;
    ship.bounty = 0;                 // the defenders pay for these, not the bounty office
    ship.patrol = (i / count) * TAU;
  }
}
const NAVY_STANDOFF = 5200;     // m out along the docking lane: where a blockade sits
const BLOCKADE_SHIPS = 3;

/** A bounty hunter: hunts pirates, or you if you are an outlaw. */
export function spawnHunter() {
  const ship = spawnShip('lancer', 'hunter', nearPlayer(6000, 2000), game.player.obj.position);
  ship.name = 'Lancer (bounty hunter)';
  ship.bounty = 0;
  if (game.S.legal >= WANTED_AT) { ship.target = 'player'; msg('A bounty hunter has your scent.', 'bad'); audio.alarm(); }
  return ship;
}
export function spawnKryl(count, distance = 4000) {
  const base = nearPlayer(distance, 1500);
  for (let i = 0; i < count; i++) { const ship = spawnShip('kryl', 'kryl', scatter(base, 150 + i * 90), game.player.obj.position); ship.target = 'player'; }
  msg('Unknown vessels. Kryl warships closing!', 'bad');
  audio.alarm();
}
export function spawnBoss(mission) {
  const base = nearPlayer(5500, 1500);
  const boss = spawnShip('boss', 'wanted', base, game.player.obj.position);
  boss.name = mission.name; boss.target = 'player'; boss.missionId = mission.id; boss.missiles = 2;
  for (let i = 0; i < 2; i++) { const escort = spawnShip('jackal', 'pirate', scatter(base, 160), game.player.obj.position); escort.target = 'player'; escort.name = 'Escort Jackal'; }
  msg(`${mission.name} spotted on long-range sensors. Bounty is live.`, 'warn');
  audio.alarm();
}

export function countRole(role) {
  let n = 0;
  for (const ship of game.npcs) if (ship.alive && ship.role === role) n++;
  return n;
}

/** Runs the delayed spawns, and now and then brings new traffic into the system. */
export function spawnManager(dt) {
  const { pending, world, S } = game;
  for (let i = pending.length - 1; i >= 0; i--) {
    pending[i].t -= dt;
    if (pending[i].t <= 0) { const run = pending[i].fn; pending.splice(i, 1); run(); }
  }
  if (world.deep || !world.sys) return;
  game.spawnTimer -= dt;
  if (game.spawnTimer > 0) return;
  game.spawnTimer = 16 + Math.random() * 24;
  const danger = piracyOf(world.sys.i);
  const difficulty = difficultyOf(game.settings);
  const nearStation = world.station && game.player.obj.position.distanceTo(world.station.pos) < 7000;
  const roll = Math.random();
  if (!nearStation && roll < (0.1 + danger * 0.5) * difficulty.packs && countRole('pirate') < 5) {
    spawnPirates(pirateCount(danger, threatLevel(S), difficulty.packs, Math.random()));
  } else if (S.kills >= 8 && roll > 0.985) {
    spawnKryl(1 + Math.floor(Math.random() * 2), 5000);
  } else if (S.legal >= WANTED_AT && countRole('hunter') < 1 && roll > 0.6) {
    spawnHunter();
  } else if (roll > 0.93 && countRole('hunter') < 1 && danger > 0.3) {
    spawnHunter();
  } else if (world.siege && countRole('navy') < BLOCKADE_SHIPS && roll > 0.5) {
    spawnNavy(1, world.siege.by);      // the fleet replaces its losses
  } else if (countRole('trader') < (world.siege ? 1 : 3) && roll < 0.75) {
    spawnTrader();
  } else if (countRole('police') < 1 + Math.floor(world.sys.gov / 3) + (S.legal >= WANTED_AT ? 2 : 0)) {
    spawnPolice(false);
  }
}

/* ---------- damage ---------- */

function crime(ship, amount) {
  if (ship.crime) return;
  ship.crime = true;
  game.S.legal += amount;
  msg(`Assault on a ${ship.role === 'police' ? 'Warden' : 'civilian'} logged. Legal status: ${legalName(game.S.legal)}`, 'bad');
  for (const other of game.npcs) if (other.alive && other.role === 'police' && other.pos.distanceTo(game.player.obj.position) < 10000) other.target = 'player';
  game.policeAggro = true;
}

/** `source` is 'player', another ship, or null. `fromPos` is where the shot came from, for the shield flare. */
export function damageShip(ship, amount, source, fromPos) {
  if (!ship.alive) return;
  ship.lastHit = 0;
  if (ship.shield > 0) {
    if (fromPos) shieldHit(ship.mesh, ship.r * 1.35, fromPos, ship.role === 'kryl' ? 0x9dff7a : 0x7fd8ff);
    const soaked = Math.min(ship.shield, amount);
    ship.shield -= soaked; amount -= soaked;
  }
  ship.hp -= amount;
  if (source === 'player') {
    if (ship.role === 'trader') {
      crime(ship, 12); ship.fleeT = 10;
      if (!ship.jettisoned && ship.hp < ship.maxHp * 0.7) {
        // a frightened freighter throws cargo overboard hoping you take it and leave
        ship.jettisoned = true;
        for (let k = 0; k < 2; k++) spawnCan(ship.pos, Math.floor(Math.random() * 11), 1 + Math.floor(Math.random() * 3));
        msg(`${ship.name} is dumping cargo.`, 'warn');
      }
    } else if (ship.role === 'police') { crime(ship, 30); ship.target = 'player'; }
    else if (ship.role === 'hunter' && ship.target !== 'player') { crime(ship, 20); ship.target = 'player'; }
    else if (ship.role === 'navy') ship.target = 'player';      // no crime in shooting a blockader, but it will answer
    else if (!ship.target) ship.target = 'player';
  } else if (source && source.alive && ship.role !== 'trader' && !(ship.role === 'police' && source.role === 'police')) {
    ship.target = source;
  }
  if (ship.hp <= 0) killShip(ship, source);
}

function killShip(ship, source) {
  const S = game.S;
  const player = game.player;
  const pos = ship.pos.clone();
  explode(pos, ship.r / 18, ship.role === 'kryl' ? 0xb0ff90 : null);
  const distance = pos.distanceTo(player.obj.position);
  if (distance < 2500) player.shake = Math.max(player.shake, (1 - distance / 2500) * 1.2 * (ship.r / 18));
  audio.boom(ship.r / 18, distance);
  removeShip(ship);
  if (source === 'player') {
    const before = rankOf(S.kills);
    S.kills++;
    const after = rankOf(S.kills);
    if (ship.bounty > 0) { S.credits += ship.bounty; S.earned += ship.bounty; msg(`${ship.name} destroyed · bounty +${ship.bounty.toLocaleString('en-US')} cr`, 'good'); }
    else msg(`${ship.name} destroyed`);
    if (ship.missionId) {
      const mission = S.missions.find(m => m.id === ship.missionId);
      if (mission) {
        S.credits += mission.reward; S.earned += mission.reward;
        S.missions = S.missions.filter(m => m !== mission);
        msg(`Contract complete: ${mission.name} eliminated · +${mission.reward.toLocaleString('en-US')} cr`, 'good');
        banner('Bounty claimed', '+' + mission.reward.toLocaleString('en-US') + ' credits');
      }
    }
    if (after > before) setTimeout(() => banner('Rank up', RANKS[after][1]), 600);
    killed(ship);
  }
  const loot = lootFor(ship.role);
  if (Math.random() < loot.chance) {
    const cans = 1 + Math.floor(Math.random() * loot.cans);
    for (let k = 0; k < cans; k++) {
      const good = loot.goods ? GOOD_INDEX[loot.goods[Math.floor(Math.random() * loot.goods.length)]] : Math.floor(Math.random() * 11);
      spawnCan(pos, good, 1 + Math.floor(Math.random() * loot.tonnes));
    }
  }
  // sometimes the pilot gets out
  if ((ship.role === 'pirate' || ship.role === 'trader') && ship.type !== 'wasp' && Math.random() < 0.22) spawnCan(pos, -1, 1, 'pod');
}

/* ---------- flying ---------- */

function steer(ship, point, dt, gain = 1) {
  if (v1.subVectors(point, ship.pos).lengthSq() < 4) return;
  v2.set(0, 1, 0).applyQuaternion(ship.q);
  lookQuat(ship.pos, point, v2, q1);
  ship.q.rotateTowards(q1, ship.turn * gain * dt);
}

const targetPos = target => (target === 'player' ? game.player.obj.position : target.pos);
function targetVel(target, out) {
  if (target === 'player') return forwardOf(game.player.obj.quaternion, out).multiplyScalar(game.player.speed);
  return out.copy(target.vel);
}

function npcFire(ship) {
  // the shot leaves along the nose, plus the pilot's own unsteadiness
  const error = aimError(ship.skill, difficultyOf(game.settings).aim);
  forwardOf(ship.q, v1).add(randUnit(v2).multiplyScalar(error * (0.4 + Math.random()))).normalize();
  ship.gun ^= 1;
  const muzzle = new THREE.Vector3(ship.gun ? 3 : -3, 0, -ship.r * 0.6).applyQuaternion(ship.q).add(ship.pos);
  spawnBolt(muzzle, v1, NPC_BOLT_SPEED, ship.dmg, ship, ship.col);
  audio.enemyLaser(ship.pos.distanceTo(game.player.obj.position));
}

const aimPoint = new THREE.Vector3();
const targetVelocity = new THREE.Vector3();
function combat(ship, dt) {
  const target = ship.target;
  const tp = targetPos(target);
  targetVel(target, targetVelocity);
  const distance = ship.pos.distanceTo(tp);
  const badlyHurt = ship.hp < ship.maxHp * 0.25;
  if (ship.state === 'flee') {
    // out of the fight: run, and vanish once far enough
    v3.subVectors(ship.pos, tp).normalize().multiplyScalar(3000).add(ship.pos);
    steer(ship, v3, dt, 1.3);
    ship.speed = approach(ship.speed, ship.maxSpeed * 1.25, dt * 200);
    if (distance > FLEE_DESPAWN) { if (target === 'player') msg(`${ship.name} broke off and ran.`); removeShip(ship); }
    return;
  }
  if (ship.state === 'attack') {
    leadPoint(ship.pos, NPC_BOLT_SPEED, tp, targetVelocity, aimPoint);
    steer(ship, aimPoint, dt);
    // close in, then sit on the target's tail at gun range rather than plinking from a kilometre out
    const want = distance > 650 ? ship.maxSpeed
      : clamp(targetVelocity.length() + (distance - TAIL_RANGE) * 0.45, ship.maxSpeed * 0.4, ship.maxSpeed);
    ship.speed = approach(ship.speed, want, dt * 140);
    const off = forwardOf(ship.q, v1).angleTo(v2.subVectors(aimPoint, ship.pos).normalize());
    if (distance < 2000 && off < 0.085 && ship.fireCd <= 0) {
      npcFire(ship);
      // short bursts with a breath between them; better pilots hold the trigger longer
      if (ship.burst <= 0) ship.burst = 2 + Math.floor(Math.random() * (2 + ship.skill * 5));
      ship.burst--;
      ship.fireCd = ship.burst > 0 ? ship.rate * (0.8 + Math.random() * 0.4) : 0.7 + Math.random() * (1.5 - ship.skill);
    }
    if (ship.missiles > 0 && target === 'player' && distance > 1200 && distance < 3800 && Math.random() < dt * 0.07) { launchMissile(ship, 'player'); ship.missiles--; }
    if (ship.role === 'pirate' && badlyHurt && Math.random() < dt * 0.5) { ship.state = 'flee'; return; }
    if (distance < 180 || (ship.lastHit < 0.05 && Math.random() < 0.1 + ship.skill * 0.2)) {
      ship.state = 'break';
      ship.stateT = 1 + Math.random() * 1.2;
      randUnit(ship.breakDir);
      const toTarget = v3.subVectors(tp, ship.pos).normalize();
      ship.breakDir.addScaledVector(toTarget, -ship.breakDir.dot(toTarget)).normalize().addScaledVector(forwardOf(ship.q, v1), 0.4).normalize();
    }
  } else {
    v3.copy(ship.pos).addScaledVector(ship.breakDir, 1000);
    steer(ship, v3, dt, 1.15);
    ship.speed = approach(ship.speed, ship.maxSpeed * 0.85, dt * 160);
    if (ship.stateT <= 0) ship.state = 'attack';
  }
  // seekers seed the fight with drones
  if (ship.type === 'kryl' && target === 'player' && ship.spores < SPORES_PER_SEEKER) {
    ship.sporeCd -= dt;
    if (ship.sporeCd <= 0) {
      ship.sporeCd = 9 + Math.random() * 6; ship.spores++;
      const spore = spawnShip('spore', 'kryl', scatter(ship.pos, 40), tp);
      spore.target = 'player';
    }
  }
}

function nearestOfRole(from, range, role) {
  let best = null, bestDistance = range;
  for (const other of game.npcs) {
    if (!other.alive || other.role !== role) continue;
    const d = other.pos.distanceTo(from);
    if (d < bestDistance) { bestDistance = d; best = other; }
  }
  return best;
}
function nearestOutlaw(from, range) {
  let best = null, bestDistance = range;
  for (const other of game.npcs) {
    if (!other.alive || !OUTLAW_ROLES.has(other.role)) continue;
    const d = other.pos.distanceTo(from);
    if (d < bestDistance) { bestDistance = d; best = other; }
  }
  return best;
}

export function updateNPC(ship, dt) {
  const S = game.S;
  const station = game.world.station;
  const playerPos = game.player.obj.position;
  ship.fireCd -= dt; ship.stateT -= dt; ship.lastHit += dt;
  if (ship.lastHit > 4 && ship.shield < ship.maxShield) ship.shield = Math.min(ship.maxShield, ship.shield + ship.maxShield * 0.06 * dt);
  const canSeePlayer = flying();
  if (ship.target === 'player' && !canSeePlayer && game.mode !== 'dead') ship.target = null;
  if (ship.target && ship.target !== 'player' && !ship.target.alive) ship.target = null;

  if (ship.role === 'police') {
    if ((S.legal >= WANTED_AT || game.policeAggro || game.world.wardensHostile) && canSeePlayer && ship.pos.distanceTo(playerPos) < 12000) ship.target = 'player';
    else if (!ship.target && station) ship.target = nearestOutlaw(station.pos, 6000) || nearestOfRole(station.pos, 9000, 'navy');
  }
  if (ship.role === 'navy') {
    // a known blockade runner is fair game for whichever warships are nearer to it than to their own fight
    const range = ship.pos.distanceTo(playerPos);
    if (game.world.navyHostile && canSeePlayer && ship.target !== 'player' && range < 9000 && (!ship.target || range < ship.pos.distanceTo(ship.target.pos))) ship.target = 'player';
    else if (!ship.target) ship.target = nearestOfRole(ship.pos, 7000, 'police');
  }
  if (ship.role === 'hunter' && !ship.target) {
    ship.target = S.legal >= WANTED_AT && canSeePlayer ? 'player' : nearestOutlaw(ship.pos, 9000);
  }
  if (HOSTILE_ROLES.has(ship.role) && !ship.target && canSeePlayer && ship.state !== 'flee') ship.target = 'player';

  if (ship.role === 'trader') {
    if (ship.fleeT > 0) {
      ship.fleeT -= dt;
      v3.subVectors(ship.pos, playerPos).normalize().multiplyScalar(2000).add(ship.pos);
      steer(ship, v3, dt, 1.4);
      ship.speed = approach(ship.speed, ship.maxSpeed * 1.15, dt * 150);
    } else if (station) {
      // fly to a point in front of the port, then down the lane and in
      if (ship.phase === 0) {
        v3.copy(station.pos).addScaledVector(station.axis, 1500);
        steer(ship, v3, dt);
        ship.speed = approach(ship.speed, ship.maxSpeed, dt * 80);
        if (ship.pos.distanceTo(v3) < 250) ship.phase = 1;
      } else {
        v3.copy(station.pos).addScaledVector(station.axis, 40);
        steer(ship, v3, dt, 1.5);
        ship.speed = approach(ship.speed, 110, dt * 80);
        v4.subVectors(ship.pos, station.pos);
        const z = v4.dot(station.axis);
        if (z < 175 && v4.addScaledVector(station.axis, -z).length() < PORT_RADIUS + 16) { removeShip(ship); return; }
      }
    }
  } else if (ship.target) {
    combat(ship, dt);
    if (!ship.alive) return;
  } else if ((ship.role === 'police' || ship.role === 'navy') && station) {
    // wardens circle close in over the port; a blockade circles further out, across the lane
    const navy = ship.role === 'navy';
    ship.patrol += dt * 0.12;
    const across = v3.crossVectors(station.axis, UP).normalize();
    const over = v4.crossVectors(station.axis, across);
    const out = navy ? NAVY_STANDOFF : 900, radius = navy ? 2600 : 2200;
    const point = new THREE.Vector3().copy(station.pos).addScaledVector(station.axis, out).addScaledVector(across, Math.cos(ship.patrol) * radius).addScaledVector(over, Math.sin(ship.patrol) * radius);
    steer(ship, point, dt, 0.8);
    ship.speed = approach(ship.speed, ship.maxSpeed * 0.45, dt * 80);
  } else {
    ship.speed = approach(ship.speed, ship.maxSpeed * 0.5, dt * 60);
  }

  forwardOf(ship.q, ship.vel).multiplyScalar(ship.speed);
  ship.pos.addScaledVector(ship.vel, dt);
  updateEngines(ship.engines, lerp(0.25, 1.1, ship.speed / ship.maxSpeed), game.time + ship.patrol);
  if (ship.ring) ship.ring.rotation.z += dt * 2;
  // a wounded ship trails fire
  if (ship.hp < ship.maxHp * 0.4 && Math.random() < dt * 22 && ship.pos.distanceToSquared(gfx.camera.position) < 16e6) {
    particle(ship.pos, v3.copy(ship.vel).multiplyScalar(0.3).add(randUnit(v4).multiplyScalar(12)), 0xff7a30, ship.r * 0.5, 0.7, 1, ship.r * 0.4);
  }
  updateTrail(ship, dt);
}

function updateTrail(ship, dt) {
  const trail = ship.trail;
  if (!trail) return;
  const p = trail.positions;
  // the tail end follows the engine: shift the history every few frames, keep the head on the ship
  v3.set(0, 0, ship.r * 0.7).applyQuaternion(ship.q).add(ship.pos);
  if (!trail.primed) { for (let i = 0; i < TRAIL_POINTS; i++) p.set([v3.x, v3.y, v3.z], i * 3); trail.primed = true; }
  trail.timer -= dt;
  if (trail.timer <= 0) { trail.timer = 0.035; p.copyWithin(3, 0, (TRAIL_POINTS - 1) * 3); }
  p[0] = v3.x; p[1] = v3.y; p[2] = v3.z;
  trail.line.geometry.attributes.position.needsUpdate = true;
}

/** Blinks the lights that every clone of a model shares a rhythm for. */
export function updateBeacons() {
  const blink = game.time % 0.8 < 0.4;
  for (const ship of game.npcs) {
    if (ship.type !== 'warden') continue;
    for (const child of ship.mesh.children) {
      if (child.userData.beacon === 0) child.material.opacity = blink ? 1 : 0.1;
      if (child.userData.beacon === 1) child.material.opacity = blink ? 0.1 : 1;
    }
  }
}
void GOODS;
