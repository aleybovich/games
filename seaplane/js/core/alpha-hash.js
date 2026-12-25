'use strict';
/* js/core/alpha-hash.js: Hashed alpha testing for cut-out textures (the tree cards): three.js's `material.alphaHash`.

   A plain alpha test (`alphaTest: 0.42`) keeps a texel or drops it with one hard cut. Where the texture is minified
   its mip levels average needles and gaps, the alpha falls under the cut, and a distant tree thins out to its trunk;
   near the cut its edge crawls as the view moves. A hashed test (Wyman and McGuire, "Hashed Alpha Testing", 2017)
   drops a fragment when its alpha is below a random threshold fixed to the surface: a texel of alpha 0.3 stays on
   30 % of the pixels it covers (60 % with the gain below), so a tree keeps its density at any distance. The noise is
   a function of the object-space position (before any vertex animation, so it stays put on a swaying tree),
   quantised at a scale that follows the pixel footprint, so a still view does not boil; a moving one redraws the
   dithered fringe (below). It needs no sorting, as the plain test.

   ALPHA_HASH.on: on High only. Without temporal anti-aliasing a hashed edge is redrawn at random as the view moves;
   measured on a slow sideways pan (4 cm a frame) over trees 110 m away, the share of tree pixels that change from one
   frame to the next went from 7.6 % to 11.3 % on Fast (MSAA does not smooth a discard) and from 1.1 % to 2.0 % on
   High (FXAA does), the same as the cut close up on both. So Fast keeps the plain cut, as it was, and High gets the
   soft edges and the trees that keep their body in the distance. ALPHA_HASH.gain doubles the alpha before the test,
   so a texel of alpha 0.5 or more always stays: the cards keep the body they had with the cut (the pure hash, gain 1,
   made near trees look thin and see-through) and only the soft fringe and the minified levels are dithered. The
   shadow depth material keeps the plain cut.
   The test itself is three.js's; alphaHashHook(shader), called in the material's onBeforeCompile, only adds the gain.
   The material's alphaTest is 0 while the hash is on. */
const ALPHA_HASH={on:HQ,gain:2.0};

// The gain, in front of three.js's hashed test (compiled in only while material.alphaHash is on).
function alphaHashHook(shader){
  shader.fragmentShader=shader.fragmentShader.replace('#include <alphahash_fragment>',
    '#ifdef USE_ALPHAHASH\ndiffuseColor.a=min(1.0,diffuseColor.a*'+ALPHA_HASH.gain.toFixed(3)+');\n#endif\n#include <alphahash_fragment>');
}
const alphaHashMaterials=[]; // { material, cut }
function applyAlphaHash(entry){
  entry.material.alphaHash=ALPHA_HASH.on;
  entry.material.alphaTest=ALPHA_HASH.on?0:entry.cut;
  entry.material.needsUpdate=true;
}
// A material that uses the hash where it is on and the plain test at `cut` where it is off. Its onBeforeCompile
// must call alphaHashHook.
function useAlphaHash(material,cut){
  const entry={material,cut};
  alphaHashMaterials.push(entry);
  applyAlphaHash(entry);
}
// Turns the hash on or off for every such material (the next frame draws them with the other program). For
// comparisons and tests.
function setAlphaHash(on){
  ALPHA_HASH.on=!!on;
  alphaHashMaterials.forEach(applyAlphaHash);
}
