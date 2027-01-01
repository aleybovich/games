'use strict';
/* js/core/context-restore.js: the picture after a lost WebGL context.
   A browser can take the WebGL context away and give it back: iOS does under memory pressure or after the page was
   in the background, and any browser does when its GPU process restarts. While it is lost nothing can be drawn (the
   canvas is blank). Babylon.js then sets itself up again: points, textures, render targets, programs, and the
   generated textures (textures.js) are drawn again. What the game drew by itself it does again here: the environment
   map (env-map.js); and the water's height map is sent again. CONTEXT_LOSS counts both events (the flash log shows
   them).

   Every lit surface also reads a small table of Babylon.js's (how much a surface mirrors, by roughness and angle).
   Babylon.js unpacks it again from a PNG, which takes a few frames, and leaves out everything lit until it is there:
   the picture came back with no aircraft, dock or land. So its numbers are kept while the game loads (keepLightTable),
   and Babylon.js puts them back at once, with its other textures. */
const CONTEXT_LOSS={lost:0,restored:0};
const LIGHT_TABLE={kept:false,rawSource:3}; // rawSource: Babylon.js's InternalTextureSource.Raw (made from numbers in memory)

// A number from 0 up as a 16-bit float's bits.
function halfFloatBits(v){
  if(!(v>0))return 0;
  if(v>=65504)return 0x7bff;
  const e=Math.max(Math.floor(Math.log2(v)),-14);
  return Math.round(v*2**(10-e))+((e+14)<<10); // the leading 1 of a normal number adds the last 1 to the exponent
}
// Once, when everything is loaded, behind the loading screen (it reads from the GPU). Without 16-bit float textures
// the table stays packed, and comes back Babylon.js's way.
function keepLightTable(){
  const table=scene.environmentBRDFTexture,inner=table&&table.getInternalTexture();
  if(!inner||!inner.isReady||inner.type!==BABYLON.Constants.TEXTURETYPE_HALF_FLOAT)return;
  const numbers=engine._readTexturePixelsSync(inner,inner.width,inner.height);
  inner._bufferView=Uint16Array.from(numbers,halfFloatBits);
  inner._source=LIGHT_TABLE.rawSource;inner.invertY=false;
  LIGHT_TABLE.kept=true;
}

engine.onContextLostObservable.add(()=>{CONTEXT_LOSS.lost++;});
engine.onContextRestoredObservable.add(()=>{
  CONTEXT_LOSS.restored++;
  if(LIGHT_TABLE.kept)scene.environmentBRDFTexture.isRGBD=false; // it is unpacked already: Babylon.js must not do it again
  forgetEnvMap();bakeEnvMap();
  sendHeightMap();
});
