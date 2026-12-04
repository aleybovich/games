// Birds: a flock wheels loosely round its home, each bird turning no faster than its kind can,
// keeping its height band and its distance from the others; gulls round a boat follow it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createFlock, moveFlockHome, stepFlock } from '../../../js/features/wildlife/flock-model.js';
import { BIRD_MAX_CLIMB_SHARE, BOAT_GULLS, EAGLE, GULL } from '../../../js/features/wildlife/config.js';

const STEP_S = 0.05;
const MINUTE_STEPS = 1200;

function gulls(overrides = {}) {
  return createFlock({ id: 'g', species: 'gull', x: 500, z: -300, floorM: 0, count: 7, seed: 11, ...overrides });
}

function fly(flock, steps, each = () => {}) {
  let clock = 0;
  for (let i = 0; i < steps; i++) {
    clock += STEP_S;
    stepFlock(flock, STEP_S, clock);
    each(flock, clock);
  }
}

test('gulls stay round their home, inside their height band, for minutes on end', () => {
  const flock = gulls();
  const reach = GULL.wanderM + GULL.ringMaxM * 1.6;
  fly(flock, MINUTE_STEPS * 3, f => {
    for (let i = 0; i < f.count; i++) {
      assert.ok(Math.hypot(f.x[i], f.z[i]) < reach, 'near home');
      const height = f.homeY + f.y[i];
      assert.ok(height > GULL.heightMinM - GULL.heightSpreadM * 1.5, 'above the water');
      assert.ok(height < GULL.heightMaxM + GULL.heightSpreadM * 1.5, 'below the band top');
    }
  });
});

test('a bird turns no faster than its kind can, and climbs no steeper than allowed', () => {
  for (const flock of [gulls(), createFlock({ id: 'e', species: 'eagle', x: 0, z: 0, floorM: 300, count: 1, seed: 4 })]) {
    const before = { course: Float32Array.from(flock.course), y: Float32Array.from(flock.y) };
    const maxTurn = flock.config.turnRateRadps * STEP_S + 1e-5;
    fly(flock, MINUTE_STEPS, f => {
      for (let i = 0; i < f.count; i++) {
        let turn = Math.abs(f.course[i] - before.course[i]);
        if (turn > Math.PI) turn = Math.PI * 2 - turn;
        assert.ok(turn <= maxTurn, `${f.species} turn ${turn}`);
        assert.ok(Math.abs(f.y[i] - before.y[i]) <= f.speed[i] * BIRD_MAX_CLIMB_SHARE * STEP_S + 1e-5);
        before.course[i] = f.course[i];
        before.y[i] = f.y[i];
        assert.ok(Math.abs(f.bank[i]) <= 1, 'bank within limits');
      }
    });
  }
});

test('gulls keep apart and do not fly as one', () => {
  const flock = gulls();
  let closest = Infinity;
  fly(flock, MINUTE_STEPS * 2, (f, clock) => {
    if (clock < 20) return;
    for (let i = 0; i < f.count; i++) {
      for (let j = i + 1; j < f.count; j++) {
        closest = Math.min(closest, Math.hypot(f.x[i] - f.x[j], f.y[i] - f.y[j], f.z[i] - f.z[j]));
      }
    }
  });
  assert.ok(closest > GULL.wingSpanM, `never wing to wing (closest ${closest.toFixed(2)} m)`);
  const headings = Array.from(flock.course, c => [Math.cos(c), Math.sin(c)]);
  const meanX = headings.reduce((sum, h) => sum + h[0], 0) / headings.length;
  const meanZ = headings.reduce((sum, h) => sum + h[1], 0) / headings.length;
  assert.ok(Math.hypot(meanX, meanZ) < 0.95, 'headings spread round the circle');
});

test('flocks are the same from the same seed and differ between seeds', () => {
  const a = gulls();
  const b = gulls();
  const c = gulls({ seed: 12 });
  fly(a, 200);
  fly(b, 200);
  fly(c, 200);
  assert.deepEqual(Array.from(a.x), Array.from(b.x));
  assert.notDeepEqual(Array.from(a.x), Array.from(c.x));
});

test('an eagle soars high above its ground; gulls round a boat circle low and follow it', () => {
  const eagle = createFlock({ id: 'e', species: 'eagle', x: 0, z: 0, floorM: 300, count: 1, seed: 4 });
  assert.ok(eagle.homeY >= 300 + EAGLE.heightMinM && eagle.homeY <= 300 + EAGLE.heightMaxM);
  const boatGulls = gulls({ aroundBoat: true, count: BOAT_GULLS.count });
  assert.equal(boatGulls.homeY, BOAT_GULLS.heightM);
  moveFlockHome(boatGulls, 1000, 2000);
  fly(boatGulls, MINUTE_STEPS);
  assert.equal(boatGulls.homeX, 1000);
  for (let i = 0; i < boatGulls.count; i++) {
    assert.ok(Math.hypot(boatGulls.x[i], boatGulls.z[i]) < BOAT_GULLS.ringM * 2.5, 'close round the boat');
  }
});
