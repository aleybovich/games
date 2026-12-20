// The aircraft's shadow on the water (js/core/water-shadow-model.js): how far the light travels, how soft the shadow is,
// how the water reads the silhouette, when it is not drawn, and how much of the water's light a shadow takes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

loadClassicScripts('js/core/water-shadow-model.js');
const {
  shadowLightDistance, sunSpreadRad, penumbraWidth, shadowBoxHalf, shadowSampling, dilateLod, peakShadow,
  shadowWorthDrawing, sceneShadowBiasM, waterShadeDepth, waterShadowConfig,
} = globalThis;

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} is not ${b}`);
const cfg = waterShadowConfig();

test('the light distance is the height over the sine of the light, never lower than the lowest light', () => {
  near(shadowLightDistance(30, 1), 30);
  near(shadowLightDistance(30, 0.5), 60);
  near(shadowLightDistance(30, 0.01), 30 / cfg.minLightSin);
  near(shadowLightDistance(-2, 0.5), 0); // below the water: nothing to cast
});

test('the sun spreads over its disc and aureole, wider in haze up to a limit', () => {
  const clear = sunSpreadRad(cfg.clearFogDensity);
  near(clear, cfg.sunDiameterRad + cfg.aureoleRad);
  assert.equal(sunSpreadRad(0), clear); // thinner than a clear day: no narrower
  assert.ok(sunSpreadRad(cfg.clearFogDensity * 2) > clear);
  near(sunSpreadRad(1), cfg.sunDiameterRad + cfg.aureoleRad * (1 + cfg.hazeAureoleMax));
});

test('the penumbra grows with the distance to the water: crisp on the water, soft at 100 m', () => {
  const spread = sunSpreadRad(cfg.clearFogDensity);
  assert.ok(penumbraWidth(shadowLightDistance(1, 0.4), spread) < 0.05);
  const at30 = penumbraWidth(shadowLightDistance(30, 1), spread);
  assert.ok(at30 > 0.3 && at30 < 0.5, `${at30}`);
  near(penumbraWidth(100, spread), 100 * spread);
  near(penumbraWidth(-5, spread), 0);
});

test('the square holds the aircraft, its blurred edge or the dilation band, and the margin', () => {
  near(shadowBoxHalf(9, 0, 1), 9 + 1 + cfg.marginM);
  near(shadowBoxHalf(9, 4, 1), 9 + cfg.blurReach * 2 + cfg.marginM);
});

test('a penumbra under a texel reads the sharp level, a wide one a blurred level', () => {
  const crisp = shadowSampling(0.01, 10, 1024);
  near(crisp.lod, 0);
  const soft = shadowSampling(2, 10, 1024); // 1 m blur radius over texels of 2 cm: about 2^5.7
  near(soft.lod, Math.log2(1 / (20 / 1024)));
  near(soft.tapUv, 0.5 * 1 / 20);
  assert.ok(soft.lod > shadowSampling(1, 10, 1024).lod);
});

test('the dilation level has texels as wide as the dilation', () => {
  near(dilateLod(20 / 1024 * 8, 10, 1024), 3);
  near(dilateLod(0.001, 10, 1024), 0);
});

test('the shadow is full while the blur is small against the aircraft, then fades as the area spreads', () => {
  near(peakShadow(9, 1), 1);
  near(peakShadow(9, 9), 1);
  const far = peakShadow(9, 40);
  near(far, cfg.coverAreaShare * 81 / 400);
  assert.ok(peakShadow(9, 80) < far);
});

test('the shadow is drawn while the sun shines and the smudge is dark enough', () => {
  assert.equal(shadowWorthDrawing(9, 1, 1), true);
  assert.equal(shadowWorthDrawing(9, 1, 0), false); // night, or a closed overcast
  assert.equal(shadowWorthDrawing(9, 1, 0.01), false);
  assert.equal(shadowWorthDrawing(9, 400, 1), false); // a few hundred metres up: nothing to see
});

test('the scene shadow bias grows with the texel', () => {
  near(sceneShadowBiasM(0), 0.25);
  assert.ok(sceneShadowBiasM(3) > sceneShadowBiasM(0.5));
});

test('a shadow takes the sun\'s direct share of the water body\'s light, less as the direct light weakens', () => {
  near(waterShadeDepth(1), cfg.bodyDirectShare);
  near(waterShadeDepth(0.5), cfg.bodyDirectShare * 0.5);
  near(waterShadeDepth(0), 0);
  near(waterShadeDepth(3), cfg.bodyDirectShare);
  near(waterShadeDepth(NaN), 0);
  assert.ok(waterShadeDepth(1) < 1); // the sky still lights the water: never black
});
