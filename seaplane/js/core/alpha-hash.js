'use strict';
/* js/core/alpha-hash.js: Hashed alpha testing for cut-out textures (the tree cards), three.js r154's
   `material.alphaHash` written again for r128.

   A plain alpha test (`alphaTest: 0.42`) keeps a texel or drops it with one hard cut. Where the texture is minified
   its mip levels average needles and gaps, the alpha falls under the cut, and a distant tree thins out to its trunk;
   near the cut its edge crawls as the view moves. A hashed test (Wyman and McGuire, "Hashed Alpha Testing", 2017)
   drops a fragment when its alpha is below a random threshold fixed to the surface: a texel of alpha 0.3 stays on
   30 % of the pixels it covers (60 % with the gain below), so a tree keeps its density at any distance. The noise is
   a function of the object-space position, quantised at a scale that follows the pixel footprint, so a still view
   does not boil; a moving one redraws the dithered fringe (below). It needs no sorting, as the plain test.

   ALPHA_HASH.on: on High only. Without temporal anti-aliasing a hashed edge is redrawn at random as the view moves;
   measured on a slow sideways pan (4 cm a frame) over trees 110 m away, the share of tree pixels that change from one
   frame to the next went from 7.6 % to 11.3 % on Fast (MSAA does not smooth a discard) and from 1.1 % to 2.0 % on
   High (FXAA does), the same as the cut close up on both. So Fast keeps the plain cut, as it was, and High gets the
   soft edges and the trees that keep their body in the distance. ALPHA_HASH.gain doubles the alpha before the test,
   so a texel of alpha 0.5 or more always stays: the cards keep the body they had with the cut (the pure hash, gain 1,
   made near trees look thin and see-through) and only the soft fringe and the minified levels are dithered. The
   shadow depth material keeps the plain cut.
   alphaHashHook(shader) patches a built-in material's shader in its onBeforeCompile; the material's alphaTest is 0
   while the hash is on, and its customProgramCacheKey adds alphaHashKey(). */
const ALPHA_HASH={on:HQ,gain:2.0};

// three.js r154 alphahash_pars_fragment (ALPHA_HASH_SCALE, hash2D, hash3D, getAlphaHashThreshold), renamed.
const ALPHA_HASH_PARS=`
varying vec3 vAlphaHashPos;
const float ALPHA_HASH_SCALE=0.05;
float alphaHash2D(vec2 value){
  return fract(1.0e4*sin(17.0*value.x+0.1*value.y)*(0.1+abs(sin(13.0*value.y+value.x))));
}
float alphaHash3D(vec3 value){
  return alphaHash2D(vec2(alphaHash2D(value.xy),value.z));
}
float alphaHashThreshold(vec3 position){
  float maxDeriv=max(length(dFdx(position.xyz)),length(dFdy(position.xyz)));
  float pixScale=1.0/(ALPHA_HASH_SCALE*maxDeriv);
  vec2 pixScales=vec2(exp2(floor(log2(pixScale))),exp2(ceil(log2(pixScale))));
  vec2 alpha=vec2(alphaHash3D(floor(pixScales.x*position.xyz)),alphaHash3D(floor(pixScales.y*position.xyz)));
  float lerpFactor=fract(log2(pixScale));
  float x=(1.0-lerpFactor)*alpha.x+lerpFactor*alpha.y;
  float a=min(lerpFactor,1.0-lerpFactor);
  vec3 cases=vec3(x*x/(2.0*a*(1.0-a)),(x-0.5*a)/(1.0-a),1.0-((1.0-x)*(1.0-x)/(2.0*a*(1.0-a))));
  float threshold=(x<(1.0-a))?((x<a)?cases.x:cases.y):cases.z;
  return clamp(threshold,1.0e-6,1.0);
}
`;

// The object-space position (before any vertex animation, so the pattern stays put on a swaying tree) to the fragment.
function alphaHashHook(shader){
  if(!ALPHA_HASH.on)return;
  shader.vertexShader=shader.vertexShader
    .replace('#include <common>','#include <common>\nvarying vec3 vAlphaHashPos;')
    .replace('#include <begin_vertex>','#include <begin_vertex>\nvAlphaHashPos=position;');
  shader.fragmentShader=shader.fragmentShader
    .replace('#include <common>','#include <common>\n'+ALPHA_HASH_PARS)
    .replace('#include <alphatest_fragment>','#include <alphatest_fragment>\nif(min(1.0,diffuseColor.a*'+ALPHA_HASH.gain.toFixed(3)+')<alphaHashThreshold(vAlphaHashPos))discard;');
}
// What a hashed material's customProgramCacheKey adds, so that a program built with the hash is never reused without.
function alphaHashKey(){
  return ALPHA_HASH.on?'-ahash'+ALPHA_HASH.gain:'';
}
const alphaHashMaterials=[]; // { material, cut }
function applyAlphaHash(entry){
  entry.material.alphaTest=ALPHA_HASH.on?0:entry.cut;
  entry.material.needsUpdate=true;
}
// A material that uses the hash where it is on and the plain test at `cut` where it is off. Its onBeforeCompile
// must call alphaHashHook and its customProgramCacheKey must add alphaHashKey().
function useAlphaHash(material,cut){
  material.extensions=Object.assign(material.extensions||{},{derivatives:true}); // dFdx on WebGL 1
  const entry={material,cut};
  alphaHashMaterials.push(entry);
  applyAlphaHash(entry);
}
// Turns the hash on or off for every such material (the next frame recompiles them). For comparisons and tests.
function setAlphaHash(on){
  ALPHA_HASH.on=!!on;
  alphaHashMaterials.forEach(applyAlphaHash);
}
