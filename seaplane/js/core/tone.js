'use strict';
/* js/core/tone.js: the tone curve, from scene light to screen colour; the Colour setting (ARCHITECTURE 4.4.5).

   'filmic' (the default, the look the game was tuned in) is the ACES curve. 'neutral' is the Khronos PBR Neutral curve:
   it keeps hues and saturation as they are and only compresses the top of the range, where ACES darkens the shadows,
   shifts hues and washes out bright colours (a blue sky goes grey). Both are Babylon.js's own (its image processing
   shader functions), applied by the last pass (postfx.js).

   TONE.neutralExposure puts Neutral's mid-grey where Filmic's is (0.18 in: Filmic 0.21 out, Neutral 0.14, Neutral after
   x1.33 0.20), so the two differ in colour and contrast, not in brightness. TONE.filmicExposure: Babylon.js's ACES
   curve is the bare fit; the look of the game was tuned with the usual 1/0.6 in front of it. */
const TONE={mode:lsGet('ff.set.tone','filmic')==='neutral'?'neutral':'filmic',neutralExposure:1.33,filmicExposure:1/0.6};
function toneNeutral(){return TONE.mode==='neutral';}
// The exposure the chosen curve is applied with.
function toneExposure(){return toneNeutral()?TONE.neutralExposure:TONE.filmicExposure;}
