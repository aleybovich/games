// How the water bomber's load looks in the air (js/core/water-cloud-model.js): a slug laid along the track that breaks
// up into a cloud, long along the track and narrower across it, every part of it on the drop model's own path, and
// landing on the very wet patch the scoring uses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

loadClassicScripts('js/core/water-drop-model.js', 'js/core/water-cloud-model.js');
const {
  defaultWaterDropConfig, dropRelease, dropImpact, dropAt, defaultWaterCloudConfig, planWaterCloud, waterParcelAt,
  waterParcelTarget, waterCloudBreakup, waterMistShare,
} = globalThis;

const DROP = defaultWaterDropConfig();
const CFG = defaultWaterCloudConfig();

/** A drop flown toward +x and a little south at `speed`, `aglM` above flat ground, in a wind. */
function cloudFor({ aglM = 80, speed = 50, ground = 20, wind = [0, 0] } = {}) {
  const heading = 0.4;
  const release = dropRelease({ x: 100, y: ground + aglM, z: -50 }, { x: Math.cos(heading) * speed, y: 0, z: Math.sin(heading) * speed }, wind[0], wind[1], DROP);
  const impact = dropImpact(release, () => ground, DROP);
  return { release, impact, cloud: planWaterCloud(release, impact, DROP, CFG) };
}

/** A parcel's place relative to the middle of the wet patch: along the track and across it (m). */
function inPatch(impact, p) {
  const dx = p.x - impact.x;
  const dz = p.z - impact.z;
  return { along: dx * impact.trackX + dz * impact.trackZ, cross: -dx * impact.trackZ + dz * impact.trackX };
}

test('every parcel comes down on its own point of the wet patch the drop is scored by', () => {
  for (const opts of [{}, { aglM: 30, speed: 45 }, { aglM: 140, speed: 60, wind: [6, -3] }]) {
    const { impact, cloud } = cloudFor(opts);
    const p = {};
    const target = {};
    for (let i = 0; i < cloud.n; i++) {
      // the moment it reaches the ground: the first state 2
      let s = -1;
      while (waterParcelAt(cloud, i, s, DROP, CFG, p).state < 2) s += 0.01;
      const at = inPatch(impact, p);
      waterParcelTarget(cloud, i, target);
      assert.ok(Math.abs(at.along - target.along) < 1.5, `parcel ${i}: along ${at.along.toFixed(1)}, planned ${target.along.toFixed(1)}`);
      assert.ok(Math.abs(at.cross - target.cross) < 1.5, `parcel ${i}: across ${at.cross.toFixed(1)}, planned ${target.cross.toFixed(1)}`);
      const e = (at.along / DROP.footHalfLengthM) ** 2 + (at.cross / DROP.footHalfWidthM) ** 2;
      assert.ok(e <= 1.05, `parcel ${i} lands outside the wet patch (${e.toFixed(2)})`);
      assert.ok(Math.abs(p.y - impact.y) < 0.5, 'on the ground');
    }
  }
});

test('the parcels cover the wet patch: its middle and its ends along and across', () => {
  const { cloud } = cloudFor();
  const t = {};
  let maxA = 0;
  let maxC = 0;
  let mid = 0;
  for (let i = 0; i < cloud.n; i++) {
    waterParcelTarget(cloud, i, t);
    maxA = Math.max(maxA, Math.abs(t.along));
    maxC = Math.max(maxC, Math.abs(t.cross));
    if (Math.hypot(t.along / DROP.footHalfLengthM, t.cross / DROP.footHalfWidthM) < 0.5) mid++;
  }
  assert.ok(maxA > 0.9 * DROP.footHalfLengthM && maxA <= DROP.footHalfLengthM);
  assert.ok(maxC > 0.9 * DROP.footHalfWidthM && maxC <= DROP.footHalfWidthM);
  assert.ok(mid / cloud.n > 0.2 && mid / cloud.n < 0.3, 'evenly over its area');
});

test('the load leaves as a slug laid along the track and spreads into a cloud long along it and narrower across', () => {
  const { release, impact, cloud } = cloudFor();
  const extent = s => {
    const p = {};
    let a0 = Infinity;
    let a1 = -Infinity;
    let c0 = Infinity;
    let c1 = -Infinity;
    let n = 0;
    for (let i = 0; i < cloud.n; i++) {
      if (waterParcelAt(cloud, i, s, DROP, CFG, p).state !== 1) continue;
      n++;
      // measured from where the drop model's load is at that moment
      const c = dropAt(release, s, DROP, {});
      const at = inPatch({ x: c.x, z: c.z, trackX: impact.trackX, trackZ: impact.trackZ }, p);
      a0 = Math.min(a0, at.along);
      a1 = Math.max(a1, at.along);
      c0 = Math.min(c0, at.cross);
      c1 = Math.max(c1, at.cross);
    }
    return { n, length: a1 - a0, width: c1 - c0 };
  };
  const early = extent(0.45);
  assert.equal(early.n, cloud.n, 'all the water has left the doors');
  // laid out over the 40 m the aircraft flew with the gate open, and bunched up as the first of it slows in the air
  assert.ok(early.length > 8 && early.length < 45, `a slug ${early.length.toFixed(0)} m long behind the aircraft`);
  assert.ok(early.width < 10, `and narrow: ${early.width.toFixed(1)} m`);
  const late = extent(impact.t * 0.8);
  assert.ok(late.width > 30, `spread across: ${late.width.toFixed(0)} m`);
  assert.ok(late.length > late.width, 'longer along the track than across it');
});

test('a parcel never moves backward along its path, and its velocity is the path\'s', () => {
  const { cloud } = cloudFor();
  const a = {};
  const b = {};
  for (let i = 0; i < cloud.n; i += 7) {
    for (let s = 0.05; s < cloud.T + 2; s += 0.05) {
      waterParcelAt(cloud, i, s, DROP, CFG, a);
      if (a.state !== 1) continue;
      waterParcelAt(cloud, i, s + 1e-3, DROP, CFG, b);
      if (b.state !== 1) continue;
      assert.ok(b.y <= a.y + 1e-9, `parcel ${i} rises at ${s.toFixed(2)} s`);
      // the drawn particle moves on with this velocity: the vertical part is the path's (the spread is horizontal)
      const vy = (b.y - a.y) / 1e-3;
      assert.ok(Math.abs(vy - a.vy) < 0.05 * Math.abs(a.vy) + 0.05, `parcel ${i}: vy ${a.vy.toFixed(2)} against ${vy.toFixed(2)}`);
    }
  }
});

test('the leading edge lands first and the tail rains out after it; the slug breaks up within about a second', () => {
  const { cloud } = cloudFor();
  const p = {};
  const landing = i => {
    let s = 0;
    while (waterParcelAt(cloud, i, s, DROP, CFG, p).state < 2) s += 0.01;
    return s;
  };
  let low = null;
  let high = null;
  for (let i = 0; i < cloud.n; i++) {
    const h = cloud.parcels[i * 4 + 2];
    const a = cloud.parcels[i * 4];
    if (Math.abs(a) > 0.2) continue;
    if (h < 0.1 && !low) low = i;
    if (h > 0.8 && !high) high = i;
  }
  assert.ok(low != null && high != null);
  assert.ok(landing(high) > landing(low) + 0.5, 'the top of the cloud comes down later');
  assert.ok(landing(high) < cloud.T * 1.4, 'but not much later');
  assert.equal(waterCloudBreakup(0, CFG), 0);
  assert.equal(waterCloudBreakup(1.2, CFG), 1);
  assert.ok(waterMistShare(0.5, CFG) > waterMistShare(3, CFG), 'most of the mist is torn off while it breaks up');
});
