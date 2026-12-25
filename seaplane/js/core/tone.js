'use strict';
/* js/core/tone.js: the tone curve, from scene light to screen colour; the Colour setting (ARCHITECTURE 4.4.5).

   'filmic' (the default, the look the game was tuned in) is three.js's ACES Filmic curve. 'neutral' is its Khronos PBR
   Neutral curve (NeutralToneMapping): it keeps hues and saturation as they are and only compresses the top of the
   range, where ACES darkens the shadows, shifts hues and washes out bright colours (a blue sky goes grey).
   TONE.neutralExposure puts Neutral's mid-grey where Filmic's is (0.18 in: Filmic 0.21 out, Neutral 0.14, Neutral
   after x1.33 0.20), so the two differ in colour and contrast, not in brightness; the curve itself is Khronos's,
   unchanged. It is the renderer's exposure (toneMappingExposure) while Neutral is chosen, 1 with Filmic.

   Where it is applied: with the post-processing on (High), the grade pass tone-maps (postfx.js, with three.js's own
   curves and the renderer's exposure); without it (Fast) the renderer does. Either way a new choice shows at once
   (applyTone): the grade pass reads a uniform, and three.js keeps a program for each curve a material is drawn with. */
const TONE={mode:lsGet('ff.set.tone','filmic')==='neutral'?'neutral':'filmic',neutralExposure:1.33};

function toneNeutral(){return TONE.mode==='neutral';}

// The renderer's own tone mapping: none where the grade pass does it, else the chosen curve.
function rendererToneMapping(){
  if(POST)return THREE.NoToneMapping;
  return toneNeutral()?THREE.NeutralToneMapping:THREE.ACESFilmicToneMapping;
}
// The exposure the chosen curve is applied with, by the renderer and by the grade pass alike.
function toneExposure(){return toneNeutral()?TONE.neutralExposure:1;}
// Puts TONE.mode on the screen: the renderer's curve and exposure, and the grade pass's switch (postfx.js).
function applyTone(){
  renderer.toneMapping=rendererToneMapping();
  renderer.toneMappingExposure=toneExposure();
  if(typeof gradePass!=='undefined'&&gradePass)gradePass.uniforms.uNeutral.value=toneNeutral()?1:0;
}
applyTone();
