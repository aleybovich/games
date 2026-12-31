import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

loadClassicScripts('js/core/water-drop-model.js','js/core/drop-replay-model.js','js/core/forest-fire-model.js');
const { defaultWaterDropConfig, defaultDropReplayConfig, forestFireSites, forestFireFootprints, forestFireHeat,
  forestFireCount, dropMiss, fireSampleWet, replayFireAt } = globalThis;
const cfg = defaultWaterDropConfig();
const fire = { x: 1327, z: -780 };
const slope = (x, z) => 100 + (x - fire.x) / 3 - (z - fire.z) / 2;

function sites() {
  let seed = 1;
  return forestFireSites(fire, cfg, slope, () => (seed = seed * 16807 % 2147483647) / 2147483647);
}

test('the fire follows the hillside inside the scoring disc, and loses tongues as it weakens', () => {
  const roots = sites();
  let weak = 0;
  for (const s of roots) {
    assert.equal(s.y, slope(s.x, s.z));
    assert.ok(Math.hypot(s.x - fire.x, s.z - fire.z) <= cfg.fireRadiusM);
    assert.equal(forestFireHeat(s, 1, 1), 1);
    assert.equal(forestFireHeat(s, 0, 0), 0);
    const heat = forestFireHeat(s, 0.35, 0.35);
    assert.ok(heat >= 0 && heat <= 0.35);
    if (heat > 0) weak++;
  }
  assert.ok(weak > 0 && weak < roots.length / 2);
});

test('a partial replay uses the scored ellipse, keeps dry fuel lit and remembers earlier passes until rewind', () => {
  const roots = sites();
  const impact = { x: fire.x - 0.8 * 34, z: fire.z + 0.6 * 34, trackX: 0.6, trackZ: 0.8 };
  const first = { impact, all: false };
  const miss = dropMiss(impact, fire);
  const response = replayFireAt('partial', 1, 1, 0.65, defaultDropReplayConfig(), {});
  forestFireFootprints(roots, [first], impact, cfg);
  let wet = 0, lit = 0;
  for (const s of roots) {
    const dx = s.x - fire.x, dz = s.z - fire.z;
    const reached = fireSampleWet(dx * 0.6 + dz * 0.8, dz * 0.6 - dx * 0.8, miss, cfg);
    assert.equal(s.wet, reached);
    assert.equal(forestFireHeat(s, 1, 1), 1);
    const heat = forestFireHeat(s, response.wetFlame, response.dryFlame);
    if (reached) { wet++; assert.equal(heat, 0); }
    else if (heat > 0) lit++;
  }
  assert.ok(wet > 0 && lit > 0);
  const second = { impact: { ...fire, trackX: 0, trackZ: -1 }, all: true };
  forestFireFootprints(roots, [first, second], second.impact, cfg);
  assert.equal(roots.filter(s => s.spent).length, wet);
  forestFireFootprints(roots, [first, second], null, cfg);
  assert.ok(roots.every(s => forestFireHeat(s, 1, 1) === 0));
  forestFireFootprints(roots, [], null, cfg);
  assert.ok(roots.every(s => forestFireHeat(s, 1, 1) === 1));
});

test('particle rates follow elapsed simulation time, including paused and slowed frames', () => {
  for (const fps of [10, 30, 60, 120]) {
    const acc = { smoke: 0, spark: 0 };
    let n = 0;
    for (let i = 0; i < 3 * fps; i++) {
      n += forestFireCount(acc, 'smoke', 10, 0.45 / fps);
      assert.equal(forestFireCount(acc, 'smoke', 10, 0), 0);
    }
    assert.equal(n, 13);
    assert.ok(Math.abs(acc.smoke - 0.5) < 1e-10);
    assert.equal(forestFireCount(acc, 'spark', 52, 0.25), 13);
  }
});
