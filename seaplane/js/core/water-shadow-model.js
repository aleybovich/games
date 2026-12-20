'use strict';
/* js/core/water-shadow-model.js: The aircraft's shadow on the water as numbers, pure (tests/unit/water-shadow-model
   .test.js). js/core/water-shadow.js draws the aircraft as seen from the sun into a small texture of its own every
   frame; the water shader (js/core/water.js) reads it back. This file says how big that texture's square is, how
   soft the shadow is, how the water reads it and when it is not worth drawing.

   The physics. The sun is a disc 0.53 degrees across, so an edge of a shadow is not sharp: it is smeared over a
   penumbra as wide as the distance from the edge to the ground times the sun's angular size (9.3 mm per metre),
   plus a little more for the bright aureole around the sun that haze scatters. A floatplane on the water casts a
   crisp shadow (a few centimetres of penumbra); at 30 m it is soft by a third of a metre; at 100 m the struts are
   gone and the wing is a soft band; a few hundred metres up only a faint smudge is left, and nothing is drawn at
   all once the smudge is too faint to see. Units: metres, radians. */

const WATER_SHADOW={
  sunDiameterRad:0.0093,     // the sun's disc
  aureoleRad:0.0035,         // the bright aureole round the sun on a clear day, added to the disc
  hazeAureoleMax:3,          // haze widens the aureole by its density over the clear day's, up to this many times more
  clearFogDensity:0.00017,   // the clear day's haze (High); Fast's 0.00022 counts as clear too
  blurReach:1.3,             // the square reaches this many blur radii past the aircraft
  marginM:0.5,               // and this much more
  dilateTexels:2,            // the scene's shadow is let off the aircraft within this many of its texels (water.js)
  faintCoverage:0.03,        // below this peak darkness the shadow is not drawn at all
  coverAreaShare:0.55,       // the share of the aircraft's bounding disc its silhouette covers, about (a Beaver: 0.5)
  minLightSin:0.10,          // the light never comes from lower than this (ENV_STATE.lightDir)
  bodyDirectShare:0.8,       // share of the light inside the water that comes straight from the sun on a clear day
};

// Distance (m) from a point at `heightM` above the water to its shadow, along the light; lightSin is the sine of the
// light's elevation (the y of the unit vector toward it).
function shadowLightDistance(heightM,lightSin,cfg=WATER_SHADOW){
  return Math.max(0,heightM)/Math.max(cfg.minLightSin,lightSin);
}

// The angle (rad) the light source subtends, aureole included: wider in haze.
function sunSpreadRad(fogDensity,cfg=WATER_SHADOW){
  const extra=Math.min(cfg.hazeAureoleMax,Math.max(0,fogDensity/cfg.clearFogDensity-1));
  return cfg.sunDiameterRad+cfg.aureoleRad*(1+extra);
}

// Full width (m) of the penumbra of an edge lightDistanceM from the water.
function penumbraWidth(lightDistanceM,spreadRad){
  return Math.max(0,lightDistanceM)*spreadRad;
}

// Half the side (m) of the square the aircraft is drawn into: the aircraft (radiusM about its centre), its blurred
// edge, and the band in which the scene's coarser shadow is let off it (dilateM).
function shadowBoxHalf(radiusM,penumbraM,dilateM,cfg=WATER_SHADOW){
  return radiusM+Math.max(cfg.blurReach*penumbraM*0.5,dilateM)+cfg.marginM;
}

// How the water reads the texture: four taps `tapUv` from the point (in texture units) at mip level `lod`, which
// spreads the edge over the penumbra. A penumbra under a texel reads level 0 with the taps on the point: crisp.
function shadowSampling(penumbraM,boxHalfM,sizePx){
  const texelM=2*boxHalfM/sizePx;
  const radiusM=penumbraM*0.5;
  const lod=Math.log2(Math.max(1,radiusM/texelM));
  return {lod,tapUv:0.5*radiusM/(2*boxHalfM)};
}

// Mip level whose texels are dilateM wide: there the average coverage of the aircraft is above 0 within about
// dilateM of its silhouette (bilinear filtering reaches one texel further).
function dilateLod(dilateM,boxHalfM,sizePx){
  const texelM=2*boxHalfM/sizePx;
  return Math.log2(Math.max(1,dilateM/texelM));
}

// The darkest the blurred shadow gets, roughly: 1 while the penumbra is narrower than the aircraft, then the
// silhouette's area spread over the penumbra's disc.
function peakShadow(radiusM,penumbraM,cfg=WATER_SHADOW){
  const blur=penumbraM*0.5;
  if(blur<=radiusM*0.5)return 1;
  const area=cfg.coverAreaShare*radiusM*radiusM;
  return Math.min(1,area/(blur*blur));
}

// Whether the shadow is worth drawing: the sun gives direct light and the smudge is still dark enough to see.
function shadowWorthDrawing(radiusM,penumbraM,directShare,cfg=WATER_SHADOW){
  return directShare>0.01&&peakShadow(radiusM,penumbraM,cfg)*directShare>=cfg.faintCoverage;
}

// Depth bias (m) of the scene's shadow on the water in a cascade of texels texelM wide: the water must lie this
// much farther from the sun than what the map holds to count as shaded (no speckle along the shores).
function sceneShadowBiasM(texelM){
  return 0.25+1.5*texelM;
}

// How much of the water body's own light a shadow takes away (0..1): the sun's direct share of the light inside the
// water, scaled by how strong the direct light is now (directShare: 1 on a clear day, less in haze, overcast and at
// dusk). The sky's light, and the sky the surface mirrors, stay.
function waterShadeDepth(directShare,cfg=WATER_SHADOW){
  return cfg.bodyDirectShare*Math.min(1,Math.max(0,directShare||0));
}

// The numbers above (for tests and tools).
function waterShadowConfig(){return WATER_SHADOW;}
