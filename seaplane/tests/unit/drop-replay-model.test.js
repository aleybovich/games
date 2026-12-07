// The water bomber's drop replay (js/core/drop-replay-model.js): its timeline (the drop from before the release to
// after the impact, slowed into the impact, within 5 to 7 s), the camera's path (smooth, from the pilot's view and
// back to it, never below the ground plus a margin, raised where the ground would hide the scene), the fire's
// response to each verdict, the verdict line, and the ghost of the pass.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';
import { coneIsland, highest } from './helpers/fake-terrain.js';

loadClassicScripts('js/core/water-drop-model.js', 'js/core/drop-replay-model.js');
const {
  defaultWaterDropConfig, dropRelease, dropImpact, judgeDrop, defaultDropReplayConfig, planReplayTimeline,
  replaySceneTime, replayCameraWeight, dropReplayCaption, dropReplayKind, replayFireAt, planDropReplay,
  replayCameraAt, replayGhostAt, replayGhostOpacity,
} = globalThis;

const DROP = defaultWaterDropConfig();
const CFG = defaultDropReplayConfig();
const near = (a, b, tolerance, what) => assert.ok(Math.abs(a - b) <= tolerance, `${what || 'value'}: ${a} is not within ${tolerance} of ${b}`);

/* ---- the timeline ---- */

test('the timeline: a moment before the release, the whole fall, the impact slowed to half speed, then normal speed', () => {
  for (const fallS of [0.6, 1.5, 2.6, 5, 8]) {
    const tl = planReplayTimeline(fallS, CFG);
    assert.ok(tl.durationS >= 5 && tl.durationS <= 7, `${tl.durationS} s`);
    near(replaySceneTime(tl, 0), -CFG.leadS, 1e-9, 'starts before the release');
    near(replaySceneTime(tl, tl.releaseAtS), 0, 1e-9, 'the release when the camera has eased out');
    near(replaySceneTime(tl, tl.impactAtS), fallS, 1e-9, 'the impact');
    assert.ok(tl.impactAtS < tl.outAtS - 1.2, 'time left to see the fire answer before the camera eases back');
    // monotone: drop time never runs backward, and moves on smoothly (no jump in its speed)
    let last = -Infinity;
    let lastRate = null;
    for (let t = 0; t <= tl.durationS; t += 1 / 240) {
      const s = replaySceneTime(tl, t);
      assert.ok(s > last, `fall ${fallS}: time runs backward at ${t}`);
      const rate = (replaySceneTime(tl, t + 1e-4) - s) / 1e-4;
      if (lastRate != null) assert.ok(Math.abs(rate - lastRate) < 0.25, `fall ${fallS}: speed jumps at ${t} (${lastRate} to ${rate})`);
      last = s;
      lastRate = rate;
    }
    const rateAt = t => (replaySceneTime(tl, t + 1e-4) - replaySceneTime(tl, t - 1e-4)) / 2e-4;
    if (fallS >= 1) near(rateAt(tl.impactAtS), CFG.slowRate, 0.02, `fall ${fallS}: slow motion at the impact`);
    near(rateAt(tl.durationS - 1e-3), 1, 0.02, 'normal speed at the end');
  }
});

test('the replay camera takes over from the pilot\'s view and gives it back: 0 at both ends, all of it in the middle', () => {
  const tl = planReplayTimeline(4, CFG);
  assert.equal(replayCameraWeight(tl, 0, CFG), 0);
  assert.equal(replayCameraWeight(tl, tl.durationS, CFG), 0);
  assert.equal(replayCameraWeight(tl, tl.impactAtS, CFG), 1);
});

/* ---- a whole plan over made-up ground ---- */

/** A drop flown north (toward -z) over the ground at `fire`, released `shortM` before it, `aglM` above it. */
function plannedDrop(groundAt, { fire = { x: 0, z: 0 }, shortM = null, sideM = 0, aglM = 70, speed = 50, strength = 1, from } = {}) {
  const ground = (x, z) => Math.max(0, groundAt(x, z));
  const fy = ground(fire.x, fire.z);
  let short = shortM;
  if (short == null) short = dropImpact(dropRelease({ x: 0, y: fy + aglM, z: 0 }, { x: 0, y: 0, z: -speed }, 0, 0, DROP), () => fy, DROP).throwM;
  const relPos = [fire.x + sideM, fy + aglM, fire.z + short];
  const release = dropRelease({ x: relPos[0], y: relPos[1], z: relPos[2] }, { x: 0, y: 0, z: -speed }, 0, 0, DROP);
  const impact = dropImpact(release, ground, DROP);
  const verdict = judgeDrop(impact, { x: fire.x, z: fire.z }, strength, DROP);
  const pos = [relPos[0], relPos[1], relPos[2] - speed * impact.t];
  // the chase camera: 15.5 m behind the aircraft and 4 m up, aiming ahead of it
  const view = from || { pos: [pos[0], pos[1] + 4.2, pos[2] + 15.5], look: [pos[0], pos[1] + 2, pos[2] - 120], up: [0, 1, 0] };
  const plan = planDropReplay({
    release, impact, verdict, fire: { x: fire.x, y: fy, z: fire.z }, strengthBefore: strength,
    aircraft: { relPos, relVel: [0, 0, -speed], pos, vel: [0, 0, -speed] }, from: view,
  }, ground, CFG, DROP);
  return { plan, ground, verdict, impact, release, view };
}

const FLAT = () => 40;
// the fire on the flank of a 300 m hill, 250 m from its top, with a second hill across the valley
const HILLS = highest(coneIsland(250, 0, 600, 300, 30), coneIsland(-420, -80, 380, 260, 30));

/** Samples the planned camera every 1/120 s: { t, c } with c the camera. */
function cameraSamples(plan) {
  const out = [];
  for (let t = 0; t <= plan.timeline.durationS + 1e-9; t += 1 / 120) out.push({ t, c: replayCameraAt(plan.camera, t, {}) });
  return out;
}

test('the camera never goes below the ground plus its margin, over flat ground and among hills', () => {
  for (const [name, groundAt, opts] of [
    ['flat', FLAT, {}],
    ['hill flank, hit', HILLS, {}],
    ['hill flank, miss', HILLS, { shortM: 230, aglM: 90 }],
    ['hill flank, to the side', HILLS, { sideM: 40 }],
  ]) {
    const { plan, ground } = plannedDrop(groundAt, opts);
    let lowest = Infinity;
    for (const { t, c } of cameraSamples(plan)) {
      const clearance = c.py - ground(c.px, c.pz);
      assert.ok(clearance >= 1, `${name}: ${clearance.toFixed(1)} m above the ground at ${t.toFixed(2)} s`);
      if (c.w >= 0.5) lowest = Math.min(lowest, clearance);
    }
    assert.ok(lowest >= CFG.clearM - 3, `${name}: the replay camera comes within ${lowest.toFixed(1)} m of the ground`);
  }
});

test('the camera is raised where the ground would hide the scene: its line of sight to the aim clears the ground', () => {
  const { plan, ground } = plannedDrop(HILLS, { shortM: 230, aglM: 90 });
  for (const { t, c } of cameraSamples(plan)) {
    if (c.w < 0.95) continue;
    for (let f = CFG.sightFromShare + 0.05; f < 0.95; f += 0.05) {
      const x = c.lx + (c.px - c.lx) * f;
      const y = c.ly + (c.py - c.ly) * f;
      const z = c.lz + (c.pz - c.lz) * f;
      assert.ok(y >= ground(x, z) + CFG.sightClearM - 3, `the line of sight is ${(y - ground(x, z)).toFixed(1)} m above the ground at ${t.toFixed(2)} s`);
    }
  }
});

test('the camera moves smoothly, starts in the pilot\'s view and ends in it, and circles the scene', () => {
  const { plan, view, impact } = plannedDrop(HILLS, {});
  const samples = cameraSamples(plan);
  const first = samples[0].c;
  const last = replayCameraAt(plan.camera, plan.timeline.durationS, {});
  for (const [c, what] of [[first, 'start'], [last, 'end']]) {
    near(c.px, view.pos[0], 1e-6, `${what} x`);
    near(c.py, view.pos[1], 1e-6, `${what} y`);
    near(c.pz, view.pos[2], 1e-6, `${what} z`);
    near(c.lx, view.look[0], 1e-6, `${what} aim x`);
  }
  // speed and acceleration stay bounded (the eases back cover a few hundred metres in a second): no jumps
  let lastV = null;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1].c;
    const b = samples[i].c;
    const v = [(b.px - a.px) * 120, (b.py - a.py) * 120, (b.pz - a.pz) * 120];
    const speed = Math.hypot(...v);
    assert.ok(speed < 400, `${speed.toFixed(0)} m/s at ${samples[i].t.toFixed(2)} s`);
    if (lastV) {
      const accel = Math.hypot(v[0] - lastV[0], v[1] - lastV[1], v[2] - lastV[2]) * 120;
      assert.ok(accel < 2500, `${accel.toFixed(0)} m/s² at ${samples[i].t.toFixed(2)} s`);
    }
    lastV = v;
  }
  // around the scene: the bearing from the middle of the fire and the splash turns through 180 to 270 degrees
  const cx = (impact.x + 0) / 2;
  const cz = (impact.z + 0) / 2;
  let turned = 0;
  let prev = null;
  for (const { c } of samples) {
    if (c.w < 0.999) continue;
    const bearing = Math.atan2(c.px - cx, -(c.pz - cz));
    if (prev != null) {
      let d = bearing - prev;
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      turned += d;
    }
    prev = bearing;
  }
  const deg = Math.abs(turned) * 180 / Math.PI;
  assert.ok(deg >= 120 && deg <= 270, `the orbit turns ${deg.toFixed(0)} degrees while it has the camera`);
});

/* ---- the fire, the verdict line, the ghost ---- */

test('the fire answers the verdict: out, partly out, or burning on beside a miss', () => {
  const at = (kind, u, before = 1, after = 0) => replayFireAt(kind, u, before, after, CFG, {});
  for (const kind of ['out', 'partial', 'miss']) {
    const early = at(kind, -1, 1, 0.5);
    assert.deepEqual(early, { wetFlame: 1, dryFlame: 1, darkSmoke: 1, steam: 0, char: 0, wetGround: 0 }, `${kind}: as it was before the impact`);
  }
  const out = at('out', 2.5);
  assert.equal(out.wetFlame, 0);
  assert.equal(out.dryFlame, 0);
  assert.equal(out.darkSmoke, 0);
  assert.equal(out.char, 1);
  assert.ok(at('out', 0.2).steam > 0.9, 'a burst of steam');
  assert.ok(at('out', 3).steam < 0.15, 'that dies away');
  const partial = at('partial', 2.5, 1, 0.4);
  assert.equal(partial.wetFlame, 0, 'the wet part dies');
  near(partial.dryFlame, 0.4, 1e-9, 'the rest burns on, smaller');
  near(partial.darkSmoke, 0.4, 1e-9);
  assert.ok(at('partial', 0.2, 1, 0.4).steam > 0.9);
  for (const u of [0, 0.5, 1, 2, 4]) {
    const miss = at('miss', u, 0.8, 0.8);
    assert.equal(miss.wetFlame, 0.8, 'a miss changes nothing on the fire');
    assert.equal(miss.dryFlame, 0.8);
    assert.equal(miss.darkSmoke, 0.8);
    assert.equal(miss.steam, 0);
    assert.equal(miss.char, 0);
  }
  assert.equal(at('miss', 2).wetGround, 1, 'the wet ground shows where the water went');
});

test('the verdict line: "Fire out!", "Partly out: 60 % wet", "Missed: short by 94 m"', () => {
  const hit = plannedDrop(FLAT, {});
  assert.equal(hit.plan.kind, 'out');
  assert.deepEqual(dropReplayCaption(hit.verdict, DROP), { kind: 'out', mark: 'ok', text: 'Fire out!' });
  const side = plannedDrop(FLAT, { sideM: 36 });
  assert.equal(side.plan.kind, 'partial');
  assert.equal(side.plan.caption.text, `Partly out: ${Math.round(side.verdict.coverage * 100)} % wet`);
  assert.equal(side.plan.caption.mark, 'ok');
  assert.equal(dropReplayKind({ out: false, hit: true }), 'partial');
  const short = plannedDrop(FLAT, { shortM: 214, aglM: 80 });
  assert.equal(short.plan.kind, 'miss');
  assert.match(short.plan.caption.text, /^Missed: short by \d+ m$/);
  assert.equal(short.plan.caption.mark, 'miss');
  assert.equal(dropReplayCaption({ out: false, hit: false, coverage: 0, miss: { alongM: -94.2, crossM: 3, distM: 94 } }, DROP).text, 'Missed: short by 94 m');
});

test('the fire is drawn at the points the drop is scored at: as many of them wet as the coverage says', () => {
  for (const sideM of [0, 20, 36, 50, 90]) {
    const { plan, verdict } = plannedDrop(FLAT, { sideM });
    const wet = plan.cells.filter(c => c.wet).length;
    near(wet / plan.cells.length, verdict.coverage, 1e-12, `${sideM} m to the side`);
    for (const c of plan.cells) assert.ok(Math.hypot(c.x, c.z) <= DROP.fireRadiusM + 1e-9);
  }
});

test('the ghost of the pass flies from the release to where the aircraft is now, which it reaches at the impact', () => {
  const { plan, release, impact } = plannedDrop(FLAT, {});
  const g = plan.ghost;
  const at0 = replayGhostAt(g, 0, {});
  near(at0.x, release.x, 1e-9);
  near(at0.y, release.y + DROP.hatchBelowM, 1e-9);
  near(at0.z, release.z, 1e-9);
  const atT = replayGhostAt(g, impact.t, {});
  assert.deepEqual([atT.x, atT.y, atT.z], g.endPos);
  assert.equal(atT.turn, 1);
  // continuous on both sides of the release and the impact
  for (const s of [0, impact.t]) {
    const a = replayGhostAt(g, s - 1e-6, {});
    const b = replayGhostAt(g, s + 1e-6, {});
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 1e-3);
  }
  assert.equal(replayGhostOpacity(g, -CFG.leadS, CFG.leadS, CFG), 0, 'fades in');
  assert.ok(replayGhostOpacity(g, 0, CFG.leadS, CFG) > 0.3);
  assert.equal(replayGhostOpacity(g, impact.t, CFG.leadS, CFG), 0, 'and is gone into the aircraft at the impact');
});
