// The helicopter's weapons: when a lock is given, what a hit does, that counts go down, and that flares fool
// heat seekers and nothing else.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LOAD, AAM, ATGM, GUN, FLARE, ROCKET, MISSILE, AIR, HELI } from '../../js/model/config.js';
import { rocketImpactPoint, entityById } from '../../js/model/sim.js';
import { launchAtHeli, warheadReachM, rocketAirShot, rocketGroundShot } from '../../js/model/weapons.js';
import { newShot } from '../../js/model/state.js';
import { fakeMap, emptySim, airborne, addEnemy, run, ofType } from './sim-helpers.mjs';

const flat = fakeMap();
const press = command => (input, state, i) => { if (i === 0) input.cmd.push(command); };
/** A sortie with the helicopter at 300 m heading north and one enemy `ahead` metres in front. */
function facing(kind, ahead, options = {}) {
  const state = emptySim(flat);
  airborne(state, flat, { agl: options.agl || 300, speed: options.heliSpeed || 0 });
  const ent = addEnemy(state, flat, kind, options.x || 0, -ahead, { up: 300, ...options });
  return { state, ent, heli: state.heli };
}

test('an R-60 locks inside its cone and range, needs the full lock, and kills a Geran', () => {
  const { state, ent, heli } = facing('geran2', 1800);
  const early = run(state, flat, 0.3, press('missile'));
  assert.equal(ofType(early, 'launch').length, 0);
  assert.equal(ofType(early, 'warn')[0].kind, 'range');
  run(state, flat, AAM.LOCK_TIME_S);
  assert.equal(heli.lock, 1);
  assert.equal(heli.lockKind, 'aam');
  const events = run(state, flat, 8, press('missile'));
  assert.equal(heli.aam, LOAD.AAM - 1);
  assert.equal(ofType(events, 'launch')[0].kind, 'r60');
  assert.deepEqual(ofType(events, 'kill').map(e => [e.id, e.kind, e.by, e.score]), [[ent.id, 'geran2', 'aam', AIR.geran2.score]]);
  assert.equal(state.score, AIR.geran2.score);
  assert.equal(state.kills.geran2, 1);
});

test('no lock too far, too near, off the nose or through a hill; a jet is seen from much further than a piston drone', () => {
  const lockOf = (kind, ahead, options) => {
    const { state, heli } = facing(kind, ahead, { speed: 0, ...options });
    run(state, flat, 0.5 + AAM.LOCK_TIME_S);
    return heli.lock;
  };
  assert.equal(lockOf('orlan', 3200), 0);
  assert.equal(lockOf('orlan', 200), 0);
  assert.equal(lockOf('orlan', 1500), 1);
  assert.equal(lockOf('orlan', 1500, { x: 900 }), 0);
  assert.equal(lockOf('geran3', 5500), 1);
  const ridge = fakeMap({ height: (x, z) => (z < -800 && z > -1200 ? 900 : 40) });
  const state = emptySim(ridge);
  airborne(state, ridge, { agl: 300 });
  addEnemy(state, ridge, 'orlan', 0, -2000, { up: 300 });
  run(state, ridge, 2);
  assert.equal(state.heli.lock, 0);
});

test('a Shturm hits a vehicle while the nose stays on it, and misses when the pilot turns away', () => {
  const { state, ent, heli } = facing('truck', 3500, { up: 0, agl: 120 });
  run(state, flat, 1.5);
  assert.equal(heli.lockKind, 'atgm');
  assert.equal(heli.lock, 1);
  const events = run(state, flat, 16, press('missile'));
  assert.equal(heli.atgm, LOAD.ATGM - 1);
  assert.equal(ofType(events, 'kill')[0].by, 'atgm');
  assert.equal(ent.alive, false);
  const other = facing('truck', 4500, { up: 0, agl: 120 });
  run(other.state, flat, 1.5);
  run(other.state, flat, 16, (input, s, i) => {
    if (i === 0) input.cmd.push('missile');
    input.sx = i > 60 && i < 180 ? 1 : 0;
  });
  assert.equal(other.ent.alive, true, 'it went ballistic');
  assert.ok(ATGM.MAX_RANGE_M >= 4500);
});

test('the gun follows the target and brings a drone down inside its range, not outside it', () => {
  const { state, ent, heli } = facing('geran2', 500, { x: 150, heliSpeed: 50 });
  const events = run(state, flat, 5, input => { input.fireGun = true; });
  assert.equal(ent.alive, false);
  assert.equal(ofType(events, 'kill')[0].by, 'gun');
  assert.ok(heli.gun < LOAD.GUN_ROUNDS);
  const far = facing('geran2', GUN.RANGE_M + 1200, { heliSpeed: 50 });
  run(far.state, flat, 4, input => { input.fireGun = true; });
  assert.equal(far.ent.hp, AIR.geran2.hp);
});

test('the gun overheats, stops, and comes back when it has cooled; it says so once when empty', () => {
  const state = emptySim(flat);
  const heli = airborne(state, flat, { agl: 300 });
  const hot = run(state, flat, 6, input => { input.fireGun = true; });
  assert.equal(heli.gunJam, true);
  assert.equal(ofType(hot, 'warn').filter(e => e.kind === 'gunhot').length, 1);
  const left = heli.gun;
  run(state, flat, 1, input => { input.fireGun = true; });
  assert.equal(heli.gun, left);
  run(state, flat, 5);
  assert.equal(heli.gunJam, false);
  heli.gun = 7;
  const empty = run(state, flat, 2, input => { input.fireGun = true; });
  assert.equal(heli.gun, 0);
  assert.equal(ofType(empty, 'warn').filter(e => e.kind === 'noammo').length, 1);
});

test('rockets fall where the sight says and destroy a truck there', () => {
  const state = emptySim(flat);
  const heli = airborne(state, flat, { agl: 120, speed: 40 });
  heli.pitch = -0.1;
  const mark = { ...rocketImpactPoint(state, flat) };
  assert.equal(mark.ok, true);
  const truck = addEnemy(state, flat, 'truck', mark.x, mark.z);
  const events = run(state, flat, 6, (input, s, i) => {
    heli.pitch = -0.1;
    if (i < 90) input.cmd.push('rockets');
    if (i === 0) heli.speed = 0;
  });
  const fired = LOAD.ROCKETS - heli.rockets;
  assert.ok(fired >= 8 && fired % ROCKET.SALVO === 0);
  assert.equal(truck.alive, false);
  assert.equal(ofType(events, 'kill')[0].by, 'rocket');
});

test('with full aim help rockets go to the marked target on the ground, three pairs finish a launcher, and the sight says when they would not', () => {
  for (const range of [700, 1500, 2400]) for (const offDeg of [0, 5, -7]) {
    const { state, ent, heli } = facing('launcher', range, { up: 0, agl: 80, heliSpeed: 0 });
    run(state, flat, 0.1);
    heli.yaw += offDeg * Math.PI / 180;
    assert.ok(rocketGroundShot(state, flat).ok, `${range} m, ${offDeg} degrees`);
    let shots = 0;
    run(state, flat, 9, input => { if (shots < 3 && heli.rocketCd <= 0) { input.cmd.push('rockets'); shots += 1; } });
    assert.ok(!ent.alive && LOAD.ROCKETS - heli.rockets === 6, `${range} m, ${offDeg} degrees: ${ent.hp} left after ${LOAD.ROCKETS - heli.rockets}`);
  }
  for (const [range, offDeg, why] of [[3200, 0, 'far'], [200, 0, 'near'], [1200, 14, 'turn']]) {
    const { state, heli } = facing('launcher', range, { up: 0, agl: 80, heliSpeed: 0 });
    run(state, flat, 0.1);
    heli.yaw += offDeg * Math.PI / 180;
    assert.deepEqual({ ...rocketGroundShot(state, flat) }, { ok: false, why });
  }
});

test('on a marked ground target the sight still drops the salvo on it, and the air shot is off', () => {
  const { state, ent, heli } = facing('truck', 1500, { up: 0, agl: 120, heliSpeed: 40 });
  run(state, flat, 0.1);
  assert.equal(heli.targetId, ent.id);
  assert.equal(rocketAirShot(state, flat).ok, false);
  const mark = rocketImpactPoint(state, flat);
  assert.equal(mark.ok, true);
  assert.ok(Math.hypot(mark.x - ent.x, mark.z - ent.z) < 12, 'the ring is on the truck');
  const events = run(state, flat, 5, (input, s, i) => { if (i < 60) input.cmd.push('rockets'); });
  assert.equal(ent.alive, false);
  assert.equal(ofType(events, 'kill')[0].by, 'rocket');
});

/** A drone `ahead` of a helicopter flying north at 60 m/s and level with it, marked, on course `yaw`; then what one salvo did. */
function salvoAt(kind, ahead, options = {}) {
  const { state, ent, heli } = facing(kind, ahead, { heliSpeed: 60, up: 302.1, ...options });
  if (options.aim) state.options.aim = options.aim;
  run(state, flat, 0.1, press('target'));
  assert.equal(heli.targetId, ent.id);
  const shot = { ...rocketAirShot(state, flat) };
  const at = { x: ent.x, y: ent.y, z: ent.z, vx: ent.vx, vz: ent.vz, range: Math.hypot(shot.x - heli.x, shot.z - heli.z) };
  const events = run(state, flat, 5, press('rockets'));
  return { state, ent, heli, shot, at, events, launches: ofType(events, 'launch') };
}

test('a salvo from behind a marked drone is led onto it: the shot is on, the rockets meet it, the drone dies', () => {
  const { ent, heli, shot, at, events } = salvoAt('geran2', 600);
  assert.equal(shot.ok, true);
  assert.ok(shot.z < at.z - 40 && shot.z > at.z - 80, 'they meet it where it will be: a second of its flight further on');
  assert.ok(Math.abs(shot.x - at.x) < 6 && Math.abs(shot.y - at.y) < 6);
  assert.equal(heli.rockets, LOAD.ROCKETS - ROCKET.SALVO);
  assert.equal(ent.alive, false);
  assert.deepEqual(ofType(events, 'kill').map(e => [e.id, e.by]), [[ent.id, 'rocket']]);
  // a drone flying 25 degrees across the nose is led by its own velocity, to the side it is flying to
  const across = salvoAt('geran2', 600, { yaw: 0.44 });
  assert.equal(across.shot.ok, true);
  const time = across.at.range / (ROCKET.SPEED_MS + 60);
  assert.ok(Math.abs(across.shot.x - (across.at.x + across.at.vx * time)) < 4, 'its speed times the flight time');
  assert.ok(across.shot.x > across.at.x + 15);
  assert.equal(across.ent.alive, false);
  // head-on is as good as from behind
  assert.equal(salvoAt('geran2', 700, { yaw: Math.PI }).ent.alive, false);
});

test('no lead and no hit on a drone crossing fast, off the nose, too far, too near, far above, or with light aim help', () => {
  const missed = (name, ahead, options) => {
    const { ent, shot, launches } = salvoAt('geran2', ahead, options);
    assert.equal(shot.ok, false, name + ': the shot is not on');
    assert.equal(launches.length, ROCKET.SALVO, name + ': the rockets still leave, along the nose');
    assert.equal(ent.hp, AIR.geran2.hp, name + ': and miss');
  };
  missed('crossing', 600, { yaw: Math.PI / 2 });
  missed('45 degrees across', 600, { yaw: Math.PI / 4 });
  missed('12 degrees off the nose', 600, { x: 128 });
  missed('1.5 km away', 1500);
  missed('150 m away', 150, { x: 15 });
  missed('200 m above at 500 m', 500, { up: 502.1 });
  missed('light aim help', 600, { aim: 'light' });
  // and the same drone, the same seed, is hit once the help is back
  assert.equal(salvoAt('geran2', 600, { aim: 'full' }).ent.alive, false);
});

test('no ring and no led salvo through a ridge, on the ground, or shot down', () => {
  const ridge = fakeMap({ height: (x, z) => (z < -300 && z > -500 ? 900 : 40) });
  const behind = emptySim(ridge);
  airborne(behind, ridge, { agl: 300, speed: 60 });
  const hidden = addEnemy(behind, ridge, 'geran2', 0, -800, { up: 302.1 });
  run(behind, ridge, 0.1, press('target'));
  assert.equal(behind.heli.targetId, hidden.id);
  assert.equal(rocketAirShot(behind, ridge).ok, false, 'the ridge is in the way');
  const events = run(behind, ridge, 3, press('rockets'));
  assert.equal(ofType(events, 'launch').length, ROCKET.SALVO);
  assert.equal(hidden.hp, AIR.geran2.hp);
  // the same shot over flat ground is on
  const open = facing('geran2', 800, { heliSpeed: 60, up: 302.1 });
  run(open.state, flat, 0.1, press('target'));
  assert.equal(rocketAirShot(open.state, flat).ok, true);
  open.heli.crashT = 0.5;
  assert.equal(rocketAirShot(open.state, flat).ok, false, 'shot down: RKT does nothing');
  open.heli.crashT = 0;
  open.heli.landed = true;
  assert.equal(rocketAirShot(open.state, flat).ok, false, 'on the ground');
});

test('the ring is on only where a pair will probably do its work: a jet drone must be much closer than a Geran-2', () => {
  // head-on: how far away the rockets would meet it when the shot is on, or 0
  const meetAt = (kind, ahead, hp) => {
    const { state, ent, heli } = facing(kind, ahead, { heliSpeed: 60, up: 302.1, yaw: Math.PI });
    if (hp) ent.hp = hp;
    run(state, flat, 0.1, press('target'));
    const shot = rocketAirShot(state, flat);
    return shot.ok ? Math.hypot(shot.x - heli.x, shot.z - heli.z) : 0;
  };
  assert.ok(meetAt('geran2', 1300) > 1000, 'a Geran-2 that one rocket ends: out to ' + MISSILE.ROCKET_AIR_MAX_M + ' m');
  assert.equal(meetAt('geran2', 1700), 0);
  assert.equal(meetAt('geran3', 1300), 0, 'a Geran-3 takes both rockets and swerves three times as far');
  assert.equal(meetAt('geran3', 800), 0);
  const near = meetAt('geran3', 550);
  assert.ok(near > 350 && near < 520, 'it is on from about 500 m: ' + near);
  assert.ok(meetAt('geran3', 800, 20) > 500, 'one already damaged is one rocket\'s work, and on from further');
  // and inside that limit the pair kills it
  const { ent, events } = salvoAt('geran3', 480, { yaw: Math.PI });
  assert.equal(ent.alive, false);
  assert.equal(ofType(events, 'kill')[0].by, 'rocket');
});

test('the ring never asks for a shot inside the target\'s own warhead: a Kh-101 only once damaged, and from 380 m', () => {
  const on = (ahead, hp) => {
    const { state, ent, heli } = facing('kh101', ahead, { heliSpeed: 60, up: 302.1, yaw: Math.PI });
    if (hp) ent.hp = hp;
    run(state, flat, 0.1, press('target'));
    const shot = rocketAirShot(state, flat);
    if (!shot.ok) return 0;
    const time = Math.hypot(shot.x - heli.x, shot.z - heli.z) / (ROCKET.SPEED_MS + 60);
    return Math.hypot(shot.x - heli.x, shot.z - heli.z) - 60 * time;       // how far from the burst the helicopter will be
  };
  const reach = warheadReachM('kh101');
  assert.equal(reach, 360);
  for (let ahead = 150; ahead <= 1600; ahead += 50) assert.equal(on(ahead), 0, 'whole, it takes both rockets from nearer than its warhead reaches: ' + ahead);
  let nearest = Infinity, furthest = 0;
  for (let ahead = 150; ahead <= 1600; ahead += 25) {
    const clear = on(ahead, 20);
    if (!clear) continue;
    nearest = Math.min(nearest, clear);
    furthest = Math.max(furthest, clear);
  }
  assert.ok(nearest >= reach + MISSILE.ROCKET_AIR_BLAST_MARGIN_M && nearest < reach + 60, 'damaged: on from ' + nearest);
  assert.ok(furthest > 500 && furthest < 700, 'to ' + furthest);
  // a Geran-2's warhead reaches 127 m: the plain minimum rules
  assert.ok(warheadReachM('geran2') + MISSILE.ROCKET_AIR_BLAST_MARGIN_M < MISSILE.ROCKET_AIR_MIN_M);
});

test('a rocket goes off beside an aircraft it passes within its fuze of, and not beside one further off', () => {
  const pass = besideM => {
    const { state, ent } = facing('geran3', 300, { speed: 0 });
    const shot = newShot(state.nextId++, 's8', -1);
    Object.assign(shot, { x: besideM, y: ent.y, z: -200, vz: -ROCKET.SPEED_MS, speed: ROCKET.SPEED_MS });
    state.shots.push(shot);
    const events = run(state, flat, 0.5);
    return { ent, bursts: ofType(events, 'explode').length };
  };
  const reach = MISSILE.ROCKET_AIR_FUZE_M + AIR.geran3.spanM / 2;
  const near = pass(reach - 1);
  assert.equal(near.ent.hp, AIR.geran3.hp - MISSILE.ROCKET_AIR_DAMAGE, 'fragments, not the whole warhead: a jet drone takes two');
  assert.equal(near.bursts, 1);
  const wide = pass(reach + 1.5);
  assert.equal(wide.ent.hp, AIR.geran3.hp);
  assert.equal(wide.bursts, 0);
  assert.ok(MISSILE.ROCKET_AIR_DAMAGE >= AIR.geran2.hp, 'one is the end of a Geran-2');
  assert.ok(MISSILE.ROCKET_AIR_FUZE_M < AAM.PROX_FUZE_M && MISSILE.ROCKET_AIR_MAX_M < GUN.RANGE_M, 'less than the missile and the gun at their jobs');
});

test('the target is the one near the nose; cycling picks another and holds it a while', () => {
  const { state, ent, heli } = facing('geran2', 1500, { speed: 0 });
  const side = addEnemy(state, flat, 'geran2', 1500, 0, { up: 300, speed: 0 });
  run(state, flat, 0.5);
  assert.equal(heli.targetId, ent.id);
  run(state, flat, 0.1, press('target'));
  assert.equal(heli.targetId, side.id);
  assert.equal(heli.autoTarget, false);
  run(state, flat, 5);
  assert.equal(heli.targetId, side.id);
  run(state, flat, 9);
  assert.equal(heli.autoTarget, true);
  assert.equal(heli.targetId, ent.id);
});

test('with light aim help nothing is picked for the pilot', () => {
  const state = emptySim(flat, { aim: 'light' });
  airborne(state, flat, { agl: 300 });
  addEnemy(state, flat, 'orlan', 0, -1500, { up: 300 });
  run(state, flat, 1);
  assert.equal(state.heli.targetId, 0);
  run(state, flat, 0.1, press('target'));
  assert.notEqual(state.heli.targetId, 0);
});

/** How many of `count` missiles of a kind hit when flares are thrown as they come (or not). */
function hitsOf(kind, count, flares) {
  let hits = 0;
  for (let n = 0; n < count; n++) {
    const state = emptySim(flat, { seed: 100 + n });
    const heli = airborne(state, flat, { agl: 400, speed: 60 });
    const unit = addEnemy(state, flat, kind === 'samRadar' ? 'tor' : 'strela', 0, -3500);
    unit.missiles = 0;
    launchAtHeli(state, kind, unit, 2);
    const events = run(state, flat, 12, (input, s, i) => { if (flares && i % 60 === 30) input.cmd.push('flare'); });
    if (ofType(events, 'hit').some(e => e.by === kind)) hits += 1;
    assert.ok(heli.flares <= LOAD.FLARES);
  }
  return hits;
}
test('flares fool heat seekers, and radar missiles not at all', () => {
  assert.equal(hitsOf('samIr', 12, false), 12);
  assert.ok(hitsOf('samIr', 30, true) <= 6);
  assert.equal(hitsOf('samRadar', 12, true), 12);
});
test('a flare salvo takes four flares and covers for a while', () => {
  const state = emptySim(flat);
  const heli = airborne(state, flat, { agl: 300 });
  const events = run(state, flat, 0.05, press('flare'));
  assert.equal(heli.flares, LOAD.FLARES - FLARE.SALVO);
  assert.equal(ofType(events, 'flare').length, FLARE.SALVO);
  assert.ok(heli.flareCover > 2);
  run(state, flat, FLARE.BURN_S + 0.5);
  assert.equal(state.flares.length, 0);
});

test('shooting a warhead from too close hurts, a decoy or a proper distance does not', () => {
  const damageAt = (kind, metres) => {
    const { state, ent, heli } = facing(kind, metres, { heliSpeed: 50 });
    ent.hp = 0.1;
    run(state, flat, 2, input => { input.fireGun = true; });
    assert.equal(ent.alive, false);
    return HELI.HP - heli.hp;
  };
  assert.ok(damageAt('geran2', 40) > 5);
  assert.equal(damageAt('gerbera', 40), 0);
  assert.equal(damageAt('geran2', 300), 0);
  assert.ok(warheadReachM('geran2') > 100 && warheadReachM('geran2') < 150);
});

test('a shot-down drone falls burning, explodes at the ground and is cleared away', () => {
  const { state, ent } = facing('geran2', 400, { heliSpeed: 50 });
  ent.hp = 0.1;
  const events = run(state, flat, 25, (input, s, i) => { input.fireGun = i < 60; });
  const bangs = ofType(events, 'explode');
  assert.equal(bangs[0].kind, 'air');
  assert.equal(bangs[1].kind, 'ground');
  assert.equal(entityById(state, ent.id), null);
});
