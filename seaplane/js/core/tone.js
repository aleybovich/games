'use strict';
/* js/core/tone.js: the tone curve, from scene light to screen colour; the Colour setting (ARCHITECTURE 4.4.5).

   'filmic' (the default, the look the game was tuned in) is three.js's ACES Filmic curve. 'neutral' is Khronos PBR
   Neutral (three.js r162 NeutralToneMapping), written again for r128: it keeps hues and saturation as they are and only
   compresses the top of the range, where ACES darkens the shadows, shifts hues and washes out bright colours (a blue
   sky goes grey). TONE.neutralExposure puts Neutral's mid-grey where Filmic's is (0.18 in: Filmic 0.21 out, Neutral
   0.14, Neutral after x1.33 0.20), so the two differ in colour and contrast, not in brightness; the curve itself is
   Khronos's, unchanged.

   Where it is applied: with the post-processing on (High), the grade pass tone-maps (postfx.js: uNeutral, switched at
   once); without it (Fast) the renderer does, Neutral as r128's CustomToneMapping, whose empty body is replaced here
   before any shader is built. r128 does not rebuild a program when renderer.toneMapping changes, so on Fast a new
   choice reloads the page, as the Graphics setting does. */
const TONE={mode:lsGet('ff.set.tone','filmic')==='neutral'?'neutral':'filmic',neutralExposure:1.33};

// neutralTone: three.js r162 NeutralToneMapping without its exposure; neutralLook: Neutral as the game applies it.
const NEUTRAL_TONE_GLSL=`
vec3 neutralTone(vec3 color){
  const float startCompression=0.8-0.04;
  const float desaturation=0.15;
  float x=min(color.r,min(color.g,color.b));
  float offset=x<0.08?x-6.25*x*x:0.04;
  color-=offset;
  float peak=max(color.r,max(color.g,color.b));
  if(peak<startCompression)return color;
  float d=1.0-startCompression;
  float newPeak=1.0-d*d/(peak+d-startCompression);
  color*=newPeak/peak;
  float g=1.0-1.0/(desaturation*(peak-newPeak)+1.0);
  return mix(color,vec3(newPeak),g);
}
vec3 neutralLook(vec3 color){
  return neutralTone(color*${TONE.neutralExposure.toFixed(3)});
}
`;

// Writes Neutral into r128's CustomToneMapping (an empty body until now). False where the chunk is not as expected
// (another three.js): Neutral is then not offered to the renderer and Filmic is drawn.
function installNeutralToneMapping(){
  const stub='vec3 CustomToneMapping( vec3 color ) { return color; }';
  const chunk=THREE.ShaderChunk.tonemapping_pars_fragment;
  if(!chunk.includes(stub))return false;
  THREE.ShaderChunk.tonemapping_pars_fragment=chunk.replace(stub,
    NEUTRAL_TONE_GLSL+'vec3 CustomToneMapping( vec3 color ) { return neutralLook( color * toneMappingExposure ); }');
  return true;
}
const neutralToneReady=installNeutralToneMapping();

function toneNeutral(){return TONE.mode==='neutral'&&neutralToneReady;}

// The renderer's own tone mapping: none where the grade pass does it, else the chosen curve.
function rendererToneMapping(){
  if(POST)return THREE.NoToneMapping;
  return toneNeutral()?THREE.CustomToneMapping:THREE.ACESFilmicToneMapping;
}
renderer.toneMapping=rendererToneMapping();
