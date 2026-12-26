'use strict';
/* js/core/water-shadow-model.js: How much of the light in the water a shadow takes away, as a number, pure
   (tests/unit/water-shadow-model.test.js). The shadow itself is the sun's shadow maps' (js/core/lights.js), read by
   the water's shader (js/core/water.js). */
const WATER_SHADOW={
  bodyDirectShare:0.8, // share of the light inside the water that comes straight from the sun on a clear day
};

// How much of the water body's own light a shadow takes away (0..1): the sun's direct share of the light inside the
// water, scaled by how strong the direct light is now (directShare: 1 on a clear day, less in haze, overcast and at
// dusk). The sky's light, and the sky the surface mirrors, stay.
function waterShadeDepth(directShare,cfg=WATER_SHADOW){
  return cfg.bodyDirectShare*Math.min(1,Math.max(0,directShare||0));
}
