'use strict';
/* js/core/context-restore.js: the picture after a lost WebGL context.
   A browser can take the WebGL context away and give it back: iOS does under memory pressure or after the page was
   in the background, and any browser does when its GPU process restarts. While it is lost nothing can be drawn (the
   canvas is blank). Babylon.js then sets itself up again: points, textures, render targets, programs, and the
   generated textures (textures.js) are drawn again. What the game drew by itself it does again here: the environment
   map (env-map.js); and the water's height map is sent again. CONTEXT_LOSS counts both events (the flash log shows
   them). */
const CONTEXT_LOSS={lost:0,restored:0};
engine.onContextLostObservable.add(()=>{CONTEXT_LOSS.lost++;});
engine.onContextRestoredObservable.add(()=>{
  CONTEXT_LOSS.restored++;
  forgetEnvMap();bakeEnvMap();
  sendHeightMap();
});
