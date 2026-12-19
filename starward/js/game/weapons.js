// Everything that flies between ships: laser bolts, missiles, the ECM and shock charge, and what floats
// afterwards (cargo canisters, ore, escape pods). Also the asteroid field's side of being shot.
import { THREE, Z_AXIS, v1, v2, v3, q1, randUnit, forwardOf, lookQuat, segmentHitsSphere } from '../engine/three.js';
import { gfx } from '../engine/gfx.js';
import { cloneModel } from '../engine/ships.js';
import { emit as particle } from '../engine/particles.js';
import { explode, sparks, flashAt, shatter } from '../engine/fx.js';
import { approach } from '../model/rng.js';
import { LASERS } from '../model/equipment.js';
import { GIMBAL } from '../model/flight-model.js';
import { GOODS, GOOD_INDEX } from '../model/economy.js';
import { addCargo, cargoFree } from '../model/career.js';
import { game, flying, mouseAiming, aimHeld } from './state.js';
import { msg, flash } from './bus.js';
import { audio } from './audio.js';
import { damageShip } from './npc.js';
import { hurtPlayer } from './player.js';

export const PLAYER_BOLT_SPEED = 3400;
export const AIM_ASSIST = gfxAssist();
const BOLT_LIFE = 0.85;
const PLAYER_HIT_RADIUS = 13;
const MISSILE_RANGE = 6500;
const MISSILE_CONE = 0.7;
const ECM_RANGE = 7000;
const SHOCK_RANGE = 2200;
const SHOCK_DAMAGE = 170;
const SCOOP_RANGE = 44;
const POD_REWARD = 120;

function gfxAssist() {
  const touch = typeof window !== 'undefined' && ((window.matchMedia && matchMedia('(pointer: coarse)').matches) || 'ontouchstart' in window);
  return touch ? 0.42 : 0.1;   // radians: within this of the lead point, shots bend onto it. A thumb gets far more
}

// A bolt is two long crossed blades and a small disc at the head, all soft-edged and additive,
// so it reads as a streak from the side and as a bright dot from behind.
const BOLT_LENGTH = 74, BOLT_WIDTH = 4.6, BOLT_HEAD = 5.5;
function boltGeometry() {
  const L = BOLT_LENGTH / 2, w = BOLT_WIDTH, h = BOLT_HEAD;
  // the texture's left half is the blade (bright along its middle), the right half the round head
  const quads = [
    [[-w, 0, -L, 0, 0], [w, 0, -L, 0.5, 0], [w, 0, L, 0.5, 1], [-w, 0, L, 0, 1]],
    [[0, -w, -L, 0, 0], [0, w, -L, 0.5, 0], [0, w, L, 0.5, 1], [0, -w, L, 0, 1]],
    [[-h, -h, L * 0.8, 0.5, 0], [h, -h, L * 0.8, 1, 0], [h, h, L * 0.8, 1, 1], [-h, h, L * 0.8, 0.5, 1]],
  ];
  const position = [], uv = [], index = [];
  quads.forEach((quad, q) => {
    for (const [x, y, z, u, v] of quad) { position.push(x, y, z); uv.push(u, v); }
    index.push(q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.userData.shared = true;
  return geometry;
}
function boltTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128; canvas.height = 64;
  const g = canvas.getContext('2d');
  const image = g.createImageData(128, 64);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 128; x++) {
    let a;
    if (x < 64) {
      const across = Math.abs((x - 31.5) / 31.5), along = y / 63;           // tail at v = 0, head at v = 1
      a = Math.exp(-across * across * 14) * Math.pow(along, 1.4) * (1 - Math.pow(along, 12) * 0.6) + Math.exp(-across * across * 2.2) * 0.12 * along;
    } else {
      const dx = (x - 95.5) / 31.5, dy = (y - 31.5) / 31.5, r = Math.hypot(dx, dy);
      a = Math.exp(-r * r * 6) * (r < 1 ? 1 : 0);
    }
    const i = (y * 128 + x) * 4;
    image.data[i] = image.data[i + 1] = image.data[i + 2] = 255;
    image.data[i + 3] = Math.max(0, Math.min(1, a)) * 255;
  }
  g.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.userData = { shared: true };
  return texture;
}
let BOLT_GEOMETRY = null, BOLT_TEXTURE = null;
const boltMaterials = {};
function boltMaterial(color) {
  if (!boltMaterials[color]) {
    BOLT_TEXTURE = BOLT_TEXTURE || boltTexture();
    // lifted toward white so the core burns hot and the colour lives in the bloom around it
    const hot = new THREE.Color(color).lerp(new THREE.Color(1, 1, 1), 0.25).multiplyScalar(3.4);
    boltMaterials[color] = new THREE.MeshBasicMaterial({ map: BOLT_TEXTURE, color: hot, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    boltMaterials[color].userData.shared = true;
  }
  return boltMaterials[color];
}

export function spawnBolt(pos, dir, speed, dmg, owner, color, rock = 0.4) {
  BOLT_GEOMETRY = BOLT_GEOMETRY || boltGeometry();
  const mesh = new THREE.Mesh(BOLT_GEOMETRY, boltMaterial(color));
  mesh.position.copy(pos);
  mesh.quaternion.setFromUnitVectors(Z_AXIS, dir);
  gfx.scene.add(mesh);
  game.bolts.push({ m: mesh, dir: dir.clone(), speed, dmg, owner, color, life: BOLT_LIFE, prev: pos.clone(), rock });
}

/** Where to aim from `src` to hit something at `tpos` moving at `tvel`, for a shot of `speed`. */
export function leadPoint(src, speed, tpos, tvel, out) {
  return out.copy(tpos).addScaledVector(tvel, src.distanceTo(tpos) / speed);
}

export { GIMBAL };
const CONVERGENCE = 1500;             // m: where the guns meet the crosshair's line of sight with nothing targeted
const aimEye = new THREE.Vector3(), aimRay = new THREE.Vector3(), aimNose = new THREE.Vector3(), aimLead = new THREE.Vector3(), aimTurn = new THREE.Quaternion();
/**
 * Where the player's guns point, as a unit vector in `out`. With the mouse it is the crosshair: a direction held in
 * space while the mouse is captured, else the line from the ship to what the free pointer is on; kept within GIMBAL
 * of the nose (the tail, in the rear view). Without the mouse it is straight along the nose. Either way the guns
 * snap to the target's lead point when the aim is within AIM_ASSIST of it, and `player.onTarget` says whether they
 * have; `player.aimReach` is how far out the guns converge.
 */
export function playerAim(out) {
  const { player, input } = game;
  const origin = player.obj.position;
  forwardOf(player.obj.quaternion, aimNose);
  if (player.view === 'rear') aimNose.negate();
  out.copy(aimNose);
  const target = player.target && player.target.alive ? player.target : null;
  player.aimReach = target ? Math.max(200, target.pos.distanceTo(origin)) : CONVERGENCE;
  if (aimHeld()) out.copy(player.aim).applyQuaternion(player.obj.quaternion).normalize();
  else if (mouseAiming()) {
    const camera = gfx.camera;
    aimEye.setFromMatrixPosition(camera.matrixWorld);
    aimRay.set(input.mx, -input.my, 0.5).unproject(camera).sub(aimEye).normalize();
    out.copy(aimEye).addScaledVector(aimRay, player.aimReach).sub(origin).normalize();
  }
  const off = out.angleTo(aimNose);
  if (off > GIMBAL) { aimTurn.setFromUnitVectors(aimNose, out); out.copy(aimNose).applyQuaternion(q1.identity().slerp(aimTurn, GIMBAL / off)); }
  if (target) {
    leadPoint(origin, PLAYER_BOLT_SPEED, target.pos, target.vel, aimLead).sub(origin).normalize();
    if (aimLead.angleTo(out) < AIM_ASSIST) { out.copy(aimLead); player.onTarget = true; return out; }
  }
  player.onTarget = false;
  return out;
}

/** Fires the player's laser: forward, or backward from the aft mount when looking behind. */
export function playerFire() {
  const { player, S } = game;
  const laser = LASERS[S.laser];
  const aft = player.view === 'rear';
  if (aft && !S.up.aft) return;
  if (player.over || player.cd > 0) return;
  player.cd = laser.cd;
  player.heat += laser.heat;
  if (player.heat >= 100) { player.heat = 100; player.over = true; msg('Lasers overheated. Let them cool.', 'warn'); }
  const q = player.obj.quaternion;
  const dir = playerAim(new THREE.Vector3());
  player.gun ^= 1;
  const muzzle = new THREE.Vector3(player.gun ? 5.5 : -5.5, -1.6, aft ? 16 : -14).applyQuaternion(q).add(player.obj.position);
  spawnBolt(muzzle, dir, PLAYER_BOLT_SPEED, laser.dmg, 'player', laser.col, laser.rock);
  if (player.view === 'chase') flashAt(muzzle, laser.col, 16, 0.07);
  player.kick = Math.min(1, player.kick + 0.25);
  audio.laser();
}

export function launchMissile(owner, target) {
  const mesh = cloneModel('missile');
  const source = owner === 'player' ? game.player.obj : owner.mesh;
  mesh.position.copy(source.position).add(new THREE.Vector3(0, -4, -6).applyQuaternion(source.quaternion));
  mesh.quaternion.copy(source.quaternion);
  gfx.scene.add(mesh);
  game.missiles.push({ m: mesh, pos: mesh.position, q: mesh.quaternion, owner, target, speed: (owner === 'player' ? game.player.speed : owner.speed) + 80, life: 13, arm: 0.35 });
  if (target === 'player') { msg('Missile launch detected!', 'bad'); audio.alarm(); }
  else audio.tone(300, 900, 0.4, 'sawtooth', 0.06);
}

export function playerMissile() {
  const { player, S } = game;
  const target = player.target;
  if (S.missiles < 1) { msg('No missiles left. Restock at a station.', 'warn'); return; }
  if (!target || !target.alive) { msg('No target for missile lock', 'warn'); return; }
  const toTarget = v1.subVectors(target.pos, player.obj.position);
  if (toTarget.length() > MISSILE_RANGE || toTarget.normalize().angleTo(forwardOf(player.obj.quaternion, v2)) > MISSILE_CONE) {
    msg('Missile lock needs the target ahead and within 6.5 km', 'warn');
    return;
  }
  S.missiles--;
  launchMissile('player', target);
  msg('Missile away');
}

function removeMissile(index, withBlast = true) {
  const missile = game.missiles[index];
  if (withBlast) { explode(missile.pos, 0.35, 0x9fd8ff); }
  gfx.scene.remove(missile.m);
  game.missiles.splice(index, 1);
}

export function ecm() {
  const { player, S } = game;
  if (!S.up.ecm || player.ecmCd > 0) return;
  player.ecmCd = 4;
  let killed = 0;
  for (let i = game.missiles.length - 1; i >= 0; i--) {
    if (game.missiles[i].pos.distanceTo(player.obj.position) < ECM_RANGE) { removeMissile(i); killed++; }
  }
  audio.tone(200, 2400, 0.5, 'sine', 0.08);
  flash('rgba(120,200,255,.25)', 1);
  msg(killed ? `ECM pulse: ${killed} missile${killed > 1 ? 's' : ''} destroyed` : 'ECM pulse', 'good');
}

/** The shock charge: one blast that wrecks every small ship and missile close by. */
export function shockCharge() {
  const { player, S } = game;
  if (S.shocks < 1) { msg('No shock charge aboard.', 'warn'); return; }
  S.shocks--;
  const origin = player.obj.position;
  for (let i = game.missiles.length - 1; i >= 0; i--) if (game.missiles[i].pos.distanceTo(origin) < SHOCK_RANGE) removeMissile(i);
  let caught = 0;
  for (const ship of game.npcs.slice()) {
    const d = ship.pos.distanceTo(origin);
    if (d < SHOCK_RANGE) { caught++; damageShip(ship, SHOCK_DAMAGE * (1 - d / SHOCK_RANGE * 0.5), 'player', origin); }
  }
  explode(origin.clone().addScaledVector(forwardOf(player.obj.quaternion, v1), 60), 2.4, 0x9fd8ff);
  flash('rgba(190,230,255,.85)', 1);
  player.shake = 1.4;
  audio.shock();
  msg(`Shock charge detonated: ${caught} ship${caught === 1 ? '' : 's'} caught in the blast`, 'good');
}

/** Drops something scoopable at `pos`. `kind`: 'can' (cargo), 'ore' (mined), 'pod' (a pilot; `good` is ignored). */
export function spawnCan(pos, good, qty, kind = 'can') {
  const mesh = cloneModel(kind === 'can' ? 'can' : kind);
  mesh.position.copy(pos).add(randUnit(v1).multiplyScalar(15));
  gfx.scene.add(mesh);
  game.cans.push({ m: mesh, pos: mesh.position, good, qty, kind, life: 150, spin: randUnit(new THREE.Vector3()), vel: randUnit(new THREE.Vector3()).multiplyScalar(18), full: false });
}

/* ---------- asteroids ---------- */

function breakRock(field, rock, mining) {
  rock.alive = false;
  shatter(rock.pos, rock.r);
  audio.rock();
  if (rock.r > 70) {
    // big rocks split into smaller ones that drift apart
    const pieces = 2 + Math.floor(Math.random() * 2);
    for (let k = 0; k < pieces; k++) {
      const child = field.add(rock.pos.clone().add(randUnit(v1).multiplyScalar(rock.r * 0.5)), rock.r * (0.38 + Math.random() * 0.18));
      child.drift.copy(randUnit(v2)).multiplyScalar(18 + Math.random() * 22);
    }
    return;
  }
  // small ones give ore, far more of it to a mining laser
  if (Math.random() < (mining ? 0.95 : 0.2)) {
    const chunks = mining ? 1 + Math.floor(Math.random() * 2) : 1;
    for (let k = 0; k < chunks; k++) {
      const roll = Math.random();
      const good = roll < 0.05 ? GOOD_INDEX.gems : roll < 0.15 ? GOOD_INDEX.gold : GOOD_INDEX.ore;
      spawnCan(rock.pos, good, good === GOOD_INDEX.ore ? 1 + Math.floor(Math.random() * 3) : 1, 'ore');
    }
  }
}

/** The rock a shot from `a` to `b` strikes, if any. */
function rockOnPath(field, a, b) {
  if (!field || a.distanceToSquared(field.centre) > (field.radius + 2500) ** 2) return null;
  for (const rock of field.rocks) if (rock.alive && segmentHitsSphere(a, b, rock.pos, rock.r * 0.9)) return rock;
  return null;
}

/* ---------- per-frame ---------- */

export function updateBolts(dt) {
  const { bolts, npcs, world, player } = game;
  const playerPos = player.obj.position;
  const playerExposed = flying();
  for (let i = bolts.length - 1; i >= 0; i--) {
    const bolt = bolts[i];
    bolt.prev.copy(bolt.m.position);
    bolt.m.position.addScaledVector(bolt.dir, bolt.speed * dt);
    bolt.life -= dt;
    let hit = false;
    const here = bolt.m.position;
    if (bolt.owner === 'player') {
      for (const ship of npcs) {
        if (!ship.alive || !segmentHitsSphere(bolt.prev, here, ship.pos, ship.r + 6)) continue;
        sparks(here, ship.shield > 0 ? 0x9fe8ff : 0xffb060, 10);
        if (ship.shield <= 0) flashAt(here, 0xffc070, 26, 0.1);
        damageShip(ship, bolt.dmg, 'player', bolt.prev);
        player.hitMarker = 0.16;
        audio.hitMarker();
        hit = true;
        break;
      }
    } else if (playerExposed && segmentHitsSphere(bolt.prev, here, playerPos, PLAYER_HIT_RADIUS)) {
      hurtPlayer(bolt.dmg, bolt.prev);
      sparks(here, 0xff8060, 8);
      hit = true;
    } else {
      const owner = bolt.owner;
      for (const ship of npcs) {
        if (ship === owner || !ship.alive) continue;
        if (owner && owner.role === ship.role) continue;                       // no friendly fire within a side
        if (owner && owner.role === 'pirate' && ship.role === 'wanted') continue;
        if (owner && owner.role === 'wanted' && ship.role === 'pirate') continue;
        if (!segmentHitsSphere(bolt.prev, here, ship.pos, ship.r)) continue;
        damageShip(ship, bolt.dmg, owner && owner.alive ? owner : null, bolt.prev);
        sparks(here, 0xffb060, 6);
        hit = true;
        break;
      }
    }
    if (!hit) {
      const rock = rockOnPath(world.belt, bolt.prev, here);
      if (rock) {
        hit = true;
        sparks(here, 0xffc890, 7);
        if (bolt.owner === 'player') {
          rock.hp -= bolt.dmg * bolt.rock;
          if (rock.hp <= 0) breakRock(world.belt, rock, bolt.rock > 1);
        }
      }
    }
    if (!hit && world.station && here.distanceTo(world.station.pos) < 170) { hit = true; sparks(here, 0xffffff, 5); }
    if (hit || bolt.life <= 0) { gfx.scene.remove(bolt.m); bolts.splice(i, 1); }
  }
}

export function updateMissiles(dt) {
  const { missiles, player } = game;
  for (let i = missiles.length - 1; i >= 0; i--) {
    const missile = missiles[i];
    missile.life -= dt; missile.arm -= dt;
    const target = missile.target;
    let targetPos = null;
    if (target === 'player') { if (game.mode === 'flight') targetPos = player.obj.position; }
    else if (target && target.alive) targetPos = target.pos;
    if (targetPos) {
      v1.set(0, 1, 0).applyQuaternion(missile.q);
      lookQuat(missile.pos, targetPos, v1, q1);
      missile.q.rotateTowards(q1, (missile.owner === 'player' ? 2.8 : 2) * dt);
    }
    missile.speed = approach(missile.speed, missile.owner === 'player' ? 1050 : 850, dt * 500);
    forwardOf(missile.q, v2);
    missile.pos.addScaledVector(v2, missile.speed * dt);
    if (Math.random() < dt * 40) particle(missile.pos, v3.copy(v2).multiplyScalar(-60), 0xffb050, 6, 0.6, 1, 10);
    // a target with a jammer may burn the missile out as it closes
    if (missile.owner === 'player' && target && target.alive && target.ecm && missile.pos.distanceTo(target.pos) < 1500 && Math.random() < target.ecm * dt * 1.2) {
      msg(`${target.name} jammed your missile.`, 'warn');
      removeMissile(i);
      continue;
    }
    let boom = missile.life <= 0;
    if (targetPos && missile.arm <= 0 && missile.pos.distanceTo(targetPos) < (target === 'player' ? 16 : target.r + 10)) {
      boom = true;
      if (target === 'player') hurtPlayer(70, missile.pos); else damageShip(target, 120, missile.owner, missile.pos);
    }
    if (boom) {
      explode(missile.pos, 0.6);
      audio.boom(0.6, missile.pos.distanceTo(player.obj.position));
      gfx.scene.remove(missile.m);
      missiles.splice(i, 1);
    }
  }
}

/** Drifting canisters, ore and pods: they tumble, expire, and are scooped when the player flies through them. */
export function updateCans(dt, scooping) {
  const { cans, S, player } = game;
  const blink = game.time % 1 < 0.5;
  for (let i = cans.length - 1; i >= 0; i--) {
    const can = cans[i];
    can.life -= dt;
    can.pos.addScaledVector(can.vel, dt);
    can.vel.multiplyScalar(1 - dt * 0.3);
    can.m.rotation.x += can.spin.x * dt; can.m.rotation.z += can.spin.z * dt;
    for (const child of can.m.children) if (child.userData.beacon === 2) child.material.opacity = blink ? 1 : 0.2;
    let gone = can.life <= 0;
    if (!gone && scooping && can.pos.distanceTo(player.obj.position) < SCOOP_RANGE) {
      if (can.kind === 'pod') {
        S.rescued = (S.rescued || 0) + 1;
        msg(`Escape pod recovered. ${POD_REWARD} cr reward when you dock.`, 'good');
        audio.beep();
        gone = true;
      } else if (cargoFree(S) > 0) {
        const good = GOODS[can.good];
        const taken = addCargo(S, good.id, can.qty);
        if (can.kind === 'ore') S.mined += taken;
        msg(`Scooped ${taken} t ${good.n}`, 'good');
        audio.beep();
        gone = true;
      } else if (!can.full) {
        can.full = true;
        msg('Cargo hold full. Cannot scoop.', 'warn');
      }
    }
    if (gone) { gfx.scene.remove(can.m); cans.splice(i, 1); }
  }
}

export { POD_REWARD };
