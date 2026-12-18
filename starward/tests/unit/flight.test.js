// The arithmetic of flying, docking and getting shot at.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cruiseSpeed, massLockReason, MASS_LOCK_RANGE, cabinHeat, boostTank, absorb, scannerBlip, mouseSteer, moveCrosshair, LOCKED_STEER, POINTER_STEER, GIMBAL, steerAssist, HELP_CONE, HELP_PULL, HELP_SETTLE } from '../../js/model/flight-model.js';
import { stationContact, clearToEnter, portGuidance, autoDockGoal, PORT_RADIUS, PORT_INNER_Z, PORT_OUTER_Z, MAX_DOCK_SPEED, RING_RADIUS, STATION_KINDS, radialOf } from '../../js/model/station-model.js';
import { DIFFICULTIES, difficultyOf, shieldRegen, SHIELD_REST_SECONDS, SHIELD_TRICKLE, threatLevel, pirateCount, heavyChance, aimError } from '../../js/model/balance.js';
import { SHIPS, isHostile, scaledStats, bountyFor } from '../../js/model/ships.js';
import { newCareer } from '../../js/model/career.js';

test('cruise is faster in open space and never stalls', () => {
  assert.ok(cruiseSpeed(100) > 0);
  assert.ok(cruiseSpeed(50000) > cruiseSpeed(5000));
  assert.equal(cruiseSpeed(1e9), cruiseSpeed(1e8));
});

test('mass lock: hostiles first, then anything big and near', () => {
  assert.equal(massLockReason(1e6, true), 'hostiles');
  assert.equal(massLockReason(MASS_LOCK_RANGE - 1, false), 'mass');
  assert.equal(massLockReason(MASS_LOCK_RANGE + 1, false), null);
});

test('a star heats the cabin as you close in', () => {
  assert.equal(cabinHeat(1e9, 18000), 0);
  assert.ok(cabinHeat(2000, 18000) > cabinHeat(12000, 18000));
  assert.ok(cabinHeat(0, 18000) <= 1.2);
});

test('the afterburner drains in its rated seconds and refills on its own', () => {
  let tank = 1;
  for (let t = 0; t < 4; t += 0.1) tank = boostTank(tank, true, 0.1, 4);
  assert.ok(tank < 0.02);
  for (let t = 0; t < 10; t += 0.1) tank = boostTank(tank, false, 0.1, 4);
  assert.equal(tank, 1);
});

test('shields soak damage before the hull', () => {
  assert.deepEqual(absorb(50, 100, 20), { shield: 30, hull: 100, toHull: 0 });
  assert.deepEqual(absorb(10, 100, 25), { shield: 0, hull: 85, toHull: 15 });
  assert.deepEqual(absorb(0, 40, 10), { shield: 0, hull: 30, toHull: 10 });
});

test('the scanner drops contacts beyond its range and keeps their bearing', () => {
  assert.equal(scannerBlip({ x: 0, y: 0, z: -9000 }, 8000), null);
  const ahead = scannerBlip({ x: 0, y: 400, z: -4000 }, 8000);
  assert.ok(ahead.y < 0 && ahead.lift > 0 && ahead.x === 0);
});

test('docking: slow and heading in gets in; fast, backwards or off-centre does not', () => {
  const deep = { x: 10, y: 5, z: PORT_INNER_Z + 30 };          // well down the bay
  const mouth = { x: 10, y: 5, z: PORT_OUTER_Z - 10 };         // just inside the mouth
  assert.equal(stationContact(deep, 120, -0.95), 'dock');
  assert.equal(stationContact(mouth, 120, -0.95), null, 'the ship flies down the bay before the clamps take it');
  assert.equal(stationContact(deep, 120, -0.6), 'dock', 'a sloppy heading still docks once inside');
  assert.equal(stationContact(deep, MAX_DOCK_SPEED + 50, -0.95), 'fast');
  assert.equal(stationContact(mouth, MAX_DOCK_SPEED + 50, -0.95), 'fast');
  assert.equal(stationContact(deep, 120, -0.3), 'misaligned');
  assert.equal(stationContact(deep, 120, -0.95, true), 'fast', 'never under cruise drive');
  assert.equal(stationContact({ x: PORT_RADIUS + 30, y: 0, z: 100 }, 120, -0.95), 'hull');
  assert.equal(stationContact({ x: RING_RADIUS, y: 0, z: 0 }, 100, 0), 'ring');
  assert.equal(stationContact({ x: RING_RADIUS, y: 0, z: 0 }, 100, 0, false, 'spindle'), null);
  assert.equal(stationContact({ x: 30, y: 0, z: -500 }, 100, 0, false, 'spindle'), 'hull');
  assert.equal(stationContact({ x: 30, y: 0, z: -500 }, 100, 0, false, 'ring'), null);
  assert.equal(stationContact({ x: 0, y: 0, z: 900 }, 100, -1), null);
  for (const kind of Object.keys(STATION_KINDS)) assert.equal(stationContact(deep, 100, -1, false, kind), 'dock');
});

test('"clear to enter" is only shown where flying straight on really does get in', () => {
  for (let x = 0; x < 140; x += 2) {
    if (!clearToEnter({ x, y: 0, z: 400 }, 120, -1)) continue;
    // straight down the axis direction from there, to the back of the bay
    let outcome = null;
    for (let z = 400; z > PORT_INNER_Z && outcome === null; z -= 2) outcome = stationContact({ x, y: 0, z }, 120, -1);
    assert.equal(outcome, 'dock', `from ${x} m off the axis`);
  }
});

test('the guidance beam catches a ship that is a little off line and brings it in', () => {
  assert.equal(portGuidance({ x: 0, y: 0, z: 2000 }, -1), null, 'out of reach');
  assert.equal(portGuidance({ x: 300, y: 0, z: 300 }, -1), null, 'too far off the axis');
  assert.equal(portGuidance({ x: 50, y: 0, z: 300 }, 0.2), null, 'not heading in');
  assert.ok(portGuidance({ x: 0, y: 0, z: 300 }, -1).speedLimit < MAX_DOCK_SPEED, 'it holds the ship under the port speed limit');
  // a ship 100 m off the axis, 400 m out, flying straight in at the guided speed: the lip would stop it otherwise
  for (const start of [100, 70, 40]) {
    const local = { x: start, y: 0, z: 400 };
    let outcome = null;
    for (let t = 0; t < 20 && outcome === null; t += 1 / 30) {
      const guide = portGuidance(local, -1);
      const speed = guide ? guide.speedLimit : 180;
      if (guide) local.x = Math.max(0, local.x - guide.pull / 30);
      local.z -= speed / 30;
      outcome = stationContact(local, speed, -1);
    }
    assert.equal(outcome, 'dock', `from ${start} m off the axis`);
  }
  assert.ok(portGuidance({ x: 60, y: 0, z: 200 }, -1).pull > portGuidance({ x: 60, y: 0, z: 600 }, -1).pull, 'firmer near the mouth');
});

test('the docking computer reaches the port from anywhere without touching the station', () => {
  const starts = [{ x: 0, y: 0, z: 6000 }, { x: 3000, y: 800, z: 2500 }, { x: 200, y: 100, z: -3000 }, { x: -1500, y: 0, z: 0 }, { x: 0, y: 900, z: -300 }];
  for (const kind of Object.keys(STATION_KINDS)) {
    for (const start of starts) {
      const p = { ...start };
      let docked = false;
      for (let i = 0; i < 6000 && !docked; i++) {
        const goal = autoDockGoal(p);
        const dx = goal.x - p.x, dy = goal.y - p.y, dz = goal.z - p.z;
        const length = Math.hypot(dx, dy, dz) || 1;
        const move = Math.min(length, goal.speed * 0.05);
        p.x += dx / length * move; p.y += dy / length * move; p.z += dz / length * move;
        const contact = stationContact(p, goal.speed, -1, false, kind);
        if (contact === 'dock') docked = true;
        else assert.equal(contact, null, `${kind} from ${JSON.stringify(start)} hit ${contact} at ${JSON.stringify(p)}`);
      }
      assert.ok(docked, `${kind} from ${JSON.stringify(start)} never docked (ended ${JSON.stringify(p)})`);
      assert.ok(radialOf(p) < PORT_RADIUS);
    }
  }
  assert.equal(clearToEnter({ x: 0, y: 0, z: 500 }, 100, -0.99), true);
  assert.equal(clearToEnter({ x: 0, y: 0, z: 500 }, 100, 0.5), false);
});

test('difficulty: relaxed hurts least, veteran most, unknown means standard', () => {
  assert.ok(DIFFICULTIES.relaxed.hurt < DIFFICULTIES.standard.hurt && DIFFICULTIES.standard.hurt < DIFFICULTIES.veteran.hurt);
  assert.equal(difficultyOf({ difficulty: 'nope' }), DIFFICULTIES.standard);
  assert.equal(difficultyOf(null), DIFFICULTIES.standard);
});

test('shields trickle under fire and recharge fully once left alone', () => {
  assert.equal(shieldRegen(10, SHIELD_REST_SECONDS + 1, 1), 10);
  assert.equal(shieldRegen(10, 0.1, 1), 10 * SHIELD_TRICKLE);
});

test('a rookie meets one pirate at a time in safe space; an ace in lawless space meets a pack', () => {
  const rookie = newCareer();
  assert.ok(threatLevel(rookie) < 0.05);
  for (let roll = 0; roll < 1; roll += 0.05) assert.equal(pirateCount(0.2, threatLevel(rookie), 1, roll), 1);
  const ace = { ...newCareer(), kills: 400, laser: 'beam', up: { shield: 1, engine: 1, hull: 1, energy: 1, ecm: 1 } };
  assert.ok(threatLevel(ace) > 0.8);
  assert.ok(pirateCount(1, threatLevel(ace), 1, 0.95) >= 4);
  assert.ok(pirateCount(1, 1, 1.3, 1) <= 5);
  assert.ok(heavyChance(0, 0) < heavyChance(1, 0));
  // the worst a rookie faces on day one, anywhere: never more than two
  for (let roll = 0; roll <= 1; roll += 0.05) assert.ok(pirateCount(1, threatLevel(rookie), 1, roll) <= 2);
});

test('rookie pirates spray, aces do not, and relaxed makes everyone worse', () => {
  assert.ok(aimError(0.2, 1) > aimError(0.9, 1));
  assert.ok(aimError(0.5, DIFFICULTIES.relaxed.aim) > aimError(0.5, DIFFICULTIES.veteran.aim));
});

test('ship tables are complete and later galaxies are tougher', () => {
  for (const [type, ship] of Object.entries(SHIPS)) {
    assert.ok(ship.hp > 0 && ship.speed > 0 && ship.r > 0, type);
    assert.ok(ship.skill >= 0 && ship.skill <= 1, type);
  }
  assert.ok(scaledStats('jackal', 4).hp > scaledStats('jackal', 0).hp);
  assert.ok(bountyFor('talon', 0, 0.5) > bountyFor('wasp', 0, 0.5));
  assert.equal(isHostile({ role: 'pirate' }), true);
  assert.equal(isHostile({ role: 'trader' }), false);
});

test('the crosshair steers in straight proportion, the same in every direction', () => {
  for (const mode of [LOCKED_STEER, POINTER_STEER]) {
    const steer = (x, y) => mouseSteer(x, y, mode);
    assert.deepEqual(steer(0, 0), { x: 0, y: 0 });
    assert.deepEqual(steer(mode.dead * 0.9, 0), { x: 0, y: 0 }, 'a crosshair resting on the nose flies straight');
    const a = steer(0.1, 0).x, b = steer(0.2, 0).x, c = steer(0.3, 0).x;
    assert.ok(a > 0 && b > a && c > b);
    assert.ok(Math.abs((c - b) - (b - a)) < 1e-9, 'equal steps of the mouse give equal steps of turn: no curve to learn');
    // up, down, left, right and the diagonals all ask for the same amount of turn at the same reach
    const amount = (x, y) => Math.hypot(steer(x, y).x, steer(x, y).y);
    assert.ok(Math.abs(amount(0, 0.2) - b) < 1e-9);
    assert.ok(Math.abs(amount(-0.2, 0) - b) < 1e-9);
    assert.ok(Math.abs(amount(0.2 * Math.SQRT1_2, -0.2 * Math.SQRT1_2) - b) < 1e-9);
    assert.equal(steer(0, -0.3).x, 0);
    assert.ok(steer(0, -0.3).y < 0);
    // the full rate arrives at `full` and never goes past it
    assert.ok(Math.abs(steer(mode.full, 0).x - 1) < 1e-9);
    assert.ok(Math.abs(amount(3, 2) - 1) < 1e-9);
  }
  assert.ok(Math.tan(GIMBAL) > LOCKED_STEER.full, 'the crosshair can reach far enough to ask for the full turn');
});

test('the mouse moves the crosshair across the screen exactly as far as it would move a pointer', () => {
  const fov = 70 * Math.PI / 180, height = 720;
  const pixels = t => t / Math.tan(fov / 2) * (height / 2);      // a tangent offset as pixels from the middle of the view
  let at = moveCrosshair(0, 0, 50, 0, height, fov);
  assert.ok(Math.abs(pixels(at.x) - 50) < 1e-9 && at.y === 0);
  at = moveCrosshair(at.x, at.y, -20, -30, height, fov);
  assert.ok(Math.abs(pixels(at.x) - 30) < 1e-9);
  assert.ok(Math.abs(pixels(at.y) - 30) < 1e-9, 'mouse up is crosshair up');
  // it stops at the edge of the guns' reach, and comes straight back from there
  at = moveCrosshair(0, 0, 5000, 0, height, fov);
  assert.ok(Math.abs(at.x - Math.tan(GIMBAL)) < 1e-9);
  at = moveCrosshair(at.x, at.y, 3000, 4000, height, fov);
  assert.ok(Math.abs(Math.hypot(at.x, at.y) - Math.tan(GIMBAL)) < 1e-9);
  const back = moveCrosshair(Math.tan(GIMBAL), 0, -10, 0, height, fov);
  assert.ok(back.x < Math.tan(GIMBAL));
});

test('aim help: a thumb shoved toward a pirate slows the nose onto it instead of flying past', () => {
  // full stick straight at a pirate 0.1 rad to the right: the turn is cut to what stops on it
  const near = steerAssist(0.1, 0, 1, 0);
  assert.ok(Math.abs(near.x - 0.1 * HELP_SETTLE) < 1e-9, `turn ${near.x}`);
  assert.equal(near.y, 0);
  // the nearer the nose, the gentler the turn toward it
  assert.ok(steerAssist(0.05, 0, 1, 0).x < steerAssist(0.2, 0, 1, 0).x);
  // far enough out, a full push is a full turn
  assert.equal(steerAssist(1 / HELP_SETTLE + 0.01, 0, 1, 0).x, 1);
  // a stick at rest gets a gentle pull, never more than it takes to settle
  const rest = steerAssist(0.2, 0.1, 0, 0);
  assert.ok(rest.x > 0 && rest.y > 0, 'toward the target');
  assert.ok(Math.abs(rest.y / rest.x - 0.5) < 1e-9, 'straight at it');
  assert.ok(Math.hypot(rest.x, rest.y) <= HELP_PULL + 1e-9);
  assert.ok(Math.hypot(...Object.values(steerAssist(0.02, 0, 0, 0))) <= 0.02 * HELP_SETTLE + 1e-9);
  // sideways stick is damped with the nose on the target
  assert.ok(Math.abs(steerAssist(0.05, 0, 0, 1).y) < 1);
  // pushing away is never changed: the pilot can always turn off
  for (const [yaw, pitch] of [[0.1, 0], [0.3, -0.2], [-0.5, 0.1]]) {
    const off = Math.hypot(yaw, pitch), away = [-yaw / off, -pitch / off];
    const turn = steerAssist(yaw, pitch, away[0], away[1]);
    assert.ok(Math.abs(turn.x - away[0]) < 1e-9 && Math.abs(turn.y - away[1]) < 1e-9);
  }
  // outside the cone the stick is the stick
  assert.deepEqual(steerAssist(HELP_CONE, 0, 0.7, -0.3), { x: 0.7, y: -0.3 });
  assert.deepEqual(steerAssist(0, -1.4, 0, 0), { x: 0, y: 0 });
  // at the edge of the cone the help fades: a full push loses only a little
  const edge = steerAssist(HELP_CONE - 0.01, 0, 1, 0).x;
  assert.ok(edge > 0.9 && edge <= 1);
});
