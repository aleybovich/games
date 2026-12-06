// The docks as solid things (js/core/dock-collision-model.js): the few volumes a dock layout becomes, how deep a
// probe of the aircraft is in one, and the contact itself (a soft, firm bump with friction along the face).
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

loadClassicScripts('js/core/dock-model.js', 'js/core/dock-collision-model.js');
const {
  defaultDockConfig, layoutMissionDock, layoutHomeDock, planHomeDock, defaultDockContactConfig, dockSolids, dockSolidsBounds,
  dockSolidToWorld, dockProbeDepth, dockPointDepth, dockContactForce,
} = globalThis;

const DOCK = defaultDockConfig();
const CFG = defaultDockContactConfig();
const DECK_Y = 1.1;
const world = s => dockSolidToWorld(s, 0, 0, 0, 0, {});
const way = () => ({ nx: 0, nz: 0 });

test('a dock becomes few volumes: the planks one deck slab, a pile one post, the roof plates left out', () => {
  const layout = layoutMissionDock(DOCK, DECK_Y);
  const solids = dockSolids(layout, CFG);
  const parts = layout.timber.length + layout.glass.length;
  assert.ok(solids.length < parts / 2, `${solids.length} solids from ${parts} parts`);
  const pierDeck = solids.find(s => s.kind === 'box' && Math.abs(s.cy + s.hy - DECK_Y) < 1e-6
    && s.cz - s.hz <= DOCK.mission.z0 + 0.01 && s.cz + s.hz >= DOCK.mission.z1 - 0.3);
  assert.ok(pierDeck, 'the pier deck is one slab from end to end');
  assert.ok(Math.abs(pierDeck.hx - DOCK.mission.widthM / 2) < 0.15, 'as wide as the pier');
  assert.ok(solids.every(s => !s.roll), 'no roof plate');
  const top = Math.max(...solids.map(s => s.kind === 'post' ? s.y1 : s.cy + s.hy));
  assert.ok(top > DECK_Y + DOCK.mission.shed.wallM, 'the shed (its gable) and the flag pole stand above the deck');
  const bounds = dockSolidsBounds(solids);
  assert.ok(bounds.r > 14 && bounds.r < 25, `reach ${bounds.r} m`);
  // the home dock on a made-up beach 32 m left of the berth: the pier with its platform, the pontoon, the gangway
  const beach = (x, z) => (-32 - x) * 0.3;
  const home = layoutHomeDock(DOCK, planHomeDock(DOCK, beach), beach);
  for (const name of ['pier', 'pontoon', 'gangway']) {
    const n = dockSolids(home[name], CFG).length;
    assert.ok(n >= 1 && n < home[name].timber.length / 2, `the home ${name}: ${n} solids from ${home[name].timber.length} parts`);
  }
});

test('a probe in a box: the depth and the level way out through the nearest side', () => {
  const box = world({ kind: 'box', cx: 0, cy: 0.5, cz: 0, hx: 1, hy: 0.5, hz: 4, yaw: 0, roll: 0 });
  const out = way();
  assert.ok(Math.abs(dockProbeDepth(box, 1.2, 0.5, 0, 0.3, 0.2, out) - 0.1) < 1e-9, 'outside, 0.1 m into its radius');
  assert.deepEqual([out.nx, out.nz], [1, 0]);
  assert.ok(Math.abs(dockProbeDepth(box, 0.8, 0.5, -1, 0.3, 0.2, out) - 0.5) < 1e-9, 'its axis inside: out the near side');
  assert.deepEqual([out.nx, out.nz], [1, 0]);
  assert.ok(Math.abs(dockProbeDepth(box, 0.2, 0.5, -3.9, 0.3, 0.2, out) - 0.4) < 1e-9, 'near the end: out the end');
  assert.deepEqual([out.nx, out.nz], [0, -1]);
  assert.equal(dockProbeDepth(box, 1.4, 0.5, 0, 0.3, 0.2, out), 0, 'clear of it');
  assert.equal(dockProbeDepth(box, 0.5, 1.3, 0, 0.3, 0.2, out), 0, 'above it');
  assert.ok(dockProbeDepth(box, 0.5, 1.1, 0, 0.3, 0.2, out) > 0, 'reaching down into it');
});

test('a dock turned and placed: the solid where THREE draws it', () => {
  const s = { kind: 'box', cx: 0, cy: 0.5, cz: 5, hx: 1, hy: 0.5, hz: 2, yaw: 0, roll: 0 };
  const w = dockSolidToWorld(s, 100, 2, 200, Math.PI / 2, {});
  // THREE's rotation.y: local (x, z) goes to (x cos + z sin, -x sin + z cos)
  assert.ok(Math.abs(w.cx - 105) < 1e-9 && Math.abs(w.cz - 200) < 1e-9 && w.cy === 2.5);
  const out = way();
  // the box's long side (local z) now runs along world x: a probe 1.1 m beside it in z is 0.2 m in
  assert.ok(Math.abs(dockProbeDepth(w, 105, 2.5, 201.1, 0.3, 0.2, out) - 0.2) < 1e-9);
  assert.ok(Math.abs(out.nz - 1) < 1e-9 && Math.abs(out.nx) < 1e-9);
  assert.ok(Math.abs(dockProbeDepth(w, 107.1, 2.5, 200, 0.3, 0.2, out) - 0.2) < 1e-9, 'past its end');
  assert.ok(Math.abs(out.nx - 1) < 1e-9);
});

test('a post, and a rolled box', () => {
  const post = world({ kind: 'post', x: 1, z: 2, y0: -1, y1: 1.5, r: 0.15 });
  const out = way();
  assert.ok(Math.abs(dockProbeDepth(post, 1.4, 0, 2, 0.3, 0.2, out) - 0.05) < 1e-9);
  assert.deepEqual([out.nx, out.nz], [1, 0]);
  assert.equal(dockProbeDepth(post, 1, 1.8, 2, 0.3, 0.2, out), 0, 'over its top');
  const rolled = world({ kind: 'box', cx: 0, cy: 3, cz: 0, hx: 1.5, hy: 0.04, hz: 2, yaw: 0, roll: 0.5 });
  assert.equal(rolled.rolled, true);
  assert.ok(dockProbeDepth(rolled, 0, 3, 0, 0.1, 0.1, out) > 0, 'in the plate');
  assert.equal(dockProbeDepth(rolled, 0, 3.6, 0, 0.1, 0.1, out), 0, 'above the plate');
});

test('a point (a wing, the fin top) in a solid: the shortest way out, up and down included', () => {
  const deck = world({ kind: 'box', cx: 0, cy: 0.9, cz: 0, hx: 1.2, hy: 0.2, hz: 10, yaw: 0, roll: 0 });
  const out = way();
  assert.equal(dockPointDepth(deck, 0, 1.15, 0, out), 0, 'just over the deck');
  assert.ok(Math.abs(dockPointDepth(deck, 0, 1.05, 0, out) - 0.05) < 1e-9, '5 cm into the deck from above');
  assert.ok(Math.abs(dockPointDepth(deck, 1.15, 0.9, 0, out) - 0.05) < 1e-9, '5 cm in from the side');
});

/** `probes` probes of an aircraft of massKg (the float slices along one side) running into a dock face at speed: returns the speed it leaves at, the deepest it
    got, the closing speed at the first touch and how long it touched. */
function bump(massKg, speedMs, probes, dt = 1 / 120) {
  let x = -0.05, v = speedMs, deepest = 0, closing = null, touching = 0; // face at x = 0, the dock toward +x
  const f = { x: 0, z: 0, closingMs: 0 };
  for (let t = 0; t < 5; t += dt) {
    const depth = x;
    if (depth > 0) {
      dockContactForce(depth, -1, 0, v, 0, CFG, f);
      if (closing === null) closing = f.closingMs;
      v += probes * f.x / massKg * dt;
      deepest = Math.max(deepest, depth);
      touching += dt;
    }
    x += v * dt;
    if (x < -0.5) break;
  }
  return { v, deepest, closing, touching };
}

test('the bump: soft but firm, back at about a fifth of the speed, the closing speed read at the touch', () => {
  const slow = bump(1900, 1, 4);
  assert.ok(slow.v < 0, 'it comes back');
  assert.ok(-slow.v > 0.1 && -slow.v < 0.35, `back at ${-slow.v} m/s from 1 m/s`);
  assert.ok(slow.deepest < 0.1, `squeezed ${slow.deepest} m`);
  const one = bump(1900, 1, 1);
  assert.ok(-one.v > 0.2 && -one.v < 0.4 && one.deepest < 0.2, 'a single probe (the cowling, a post) is softer, as bouncy');
  assert.ok(slow.touching > 0.2 && slow.touching < 1, `touching for ${slow.touching} s`);
  assert.ok(Math.abs(slow.closing - 1) < 0.01);
  assert.ok(CFG.crashClosingMs >= 3 && CFG.crashClosingMs <= 4, 'about 3 to 4 m/s is a crash');
  const f = dockContactForce(0.1, 1, 0, 1, 0, CFG, {});
  assert.equal(f.x, 0, 'it never pulls: moving out fast enough, the damping cancels the push');
});

test('friction along the face: against the sliding, at most its share of the push, fading when nearly still', () => {
  const sliding = dockContactForce(0.05, 1, 0, 0, 2, CFG, {});
  const push = 0.05 * CFG.stiffnessNPerM;
  assert.ok(Math.abs(sliding.x - push) < 1e-9);
  assert.ok(Math.abs(sliding.z + CFG.friction * push) < 1e-9, 'full friction against the motion along the face');
  const creeping = dockContactForce(0.05, 1, 0, 0, -CFG.slipMs / 4, CFG, {});
  assert.ok(Math.abs(creeping.z - CFG.friction * push / 4) < 1e-9, 'a quarter of it at a quarter of the slip speed');
  const turned = dockContactForce(0.05, 0, 1, 2, 0, CFG, {});
  assert.ok(Math.abs(turned.x + CFG.friction * push) < 1e-9, 'whatever way the face looks');
});
