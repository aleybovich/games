// The box the sun's shadow picture is drawn in (model/shadow-fit.js): it covers the circle of ground it is asked
// for, reaches the casters that can shade it, and moves only in whole texels.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fitShadowBox, shadowLengthM, SHADOW_RELIEF_M, SHADOW_CASTER_M } from '../../js/model/shadow-fit.js';

const unit = (x, y, z) => { const l = Math.hypot(x, y, z); return { x: x / l, y: y / l, z: z / l }; };
const SUNS = [unit(0.3, 0.05, -0.7), unit(-0.6, 0.35, 0.4), unit(0.1, 0.85, 0.2), unit(0, 1, 0)];
const RANGE_M = 700, MAP = 1024;

/** A world point in the box's own axes: right, up, toward the sun. */
function inLight(sun, box, x, y, z) {
  const level = Math.hypot(sun.x, sun.z);
  const rx = level > 1e-6 ? sun.z / level : 1, rz = level > 1e-6 ? -sun.x / level : 0;
  const ux = sun.y * rz, uy = sun.z * rx - sun.x * rz, uz = -sun.y * rx;
  const dx = x - box.x, dy = y - box.y, dz = z - box.z;
  return { right: dx * rx + dz * rz, up: dx * ux + dy * uy + dz * uz, toward: dx * sun.x + dy * sun.y + dz * sun.z };
}

test('the box holds every point of the circle, with the ground up to the relief above and below it', () => {
  for (const sun of SUNS) {
    const box = fitShadowBox({}, sun, 12345.6, 31, -65432.1, RANGE_M, MAP);
    for (let k = 0; k < 16; k++) {
      const a = k / 16 * Math.PI * 2, r = RANGE_M / 2;
      for (const lift of [-SHADOW_RELIEF_M + 1, 0, SHADOW_RELIEF_M - 1]) {
        const p = inLight(sun, box, 12345.6 + Math.cos(a) * r, 31 + lift, -65432.1 + Math.sin(a) * r);
        assert.ok(Math.abs(p.right) <= box.halfW + box.texelW, `across, sun height ${sun.y}`);
        assert.ok(Math.abs(p.up) <= box.halfH + box.texelH, `up, sun height ${sun.y}`);
        assert.ok(p.toward <= box.towardM && -p.toward <= box.awayM, `depth, sun height ${sun.y}`);
      }
    }
  }
});

test('whatever shades the circle from up to the caster height is inside the box', () => {
  for (const sun of SUNS.slice(0, 3)) {
    const box = fitShadowBox({}, sun, 0, 0, 0, RANGE_M, MAP);
    // a caster straight up the light from the circle's sunward rim
    const level = Math.hypot(sun.x, sun.z), run = Math.min(SHADOW_CASTER_M / sun.y, 8000);
    const rimX = sun.x / level * RANGE_M / 2, rimZ = sun.z / level * RANGE_M / 2;
    const p = inLight(sun, box, rimX + sun.x * run, sun.y * run, rimZ + sun.z * run);
    assert.ok(p.toward <= box.towardM + 1e-6, `sun height ${sun.y}`);
  }
});

test('the box moves in whole texels, and by less than a texel from where it was asked to be', () => {
  const sun = SUNS[1];
  const first = fitShadowBox({}, sun, 1000, 20, 2000, RANGE_M, MAP);
  for (let step = 1; step <= 40; step++) {
    const box = fitShadowBox({}, sun, 1000 + step * 0.37, 20 + step * 0.05, 2000 - step * 0.21, RANGE_M, MAP);
    const moved = inLight(sun, first, box.x, box.y, box.z);
    const texelsRight = moved.right / box.texelW, texelsUp = moved.up / box.texelH;
    assert.ok(Math.abs(texelsRight - Math.round(texelsRight)) < 1e-6, 'across');
    assert.ok(Math.abs(texelsUp - Math.round(texelsUp)) < 1e-6, 'up');
    const off = inLight(sun, box, 1000 + step * 0.37, 20 + step * 0.05, 2000 - step * 0.21);
    assert.ok(Math.abs(off.right) <= box.texelW / 2 + 1e-9 && Math.abs(off.up) <= box.texelH / 2 + 1e-9);
  }
});

test('a low sun makes long shadows, up to a limit', () => {
  const noon = shadowLengthM(0.85, 45, 320), evening = shadowLengthM(0.15, 45, 320), last = shadowLengthM(0.02, 45, 320);
  assert.ok(noon > 20 && noon < 40);
  assert.ok(evening > 250 && evening < 320);
  assert.equal(last, 320);
});
