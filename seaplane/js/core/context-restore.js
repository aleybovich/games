'use strict';
/* js/core/context-restore.js: the picture after a lost WebGL context.
   A browser can take the WebGL context away and give it back: iOS does under memory pressure or after the page was
   in the background, and any browser does when its GPU process restarts. While it is lost nothing can be drawn (the
   canvas is blank). three.js r128 then sets itself up again by itself: buffers, textures made from images or data,
   render targets and programs are made again as they are needed. What was only ever drawn on the GPU is gone for
   good: the procedural textures (the noise of the clouds and foam, the water's ripples, the ground: textures.js) and
   the environment map (env-map.js). Without them the game went on with a blank sky, flat mirror water and dark
   metal until the page was loaded again. They are drawn again here, and the water's height map is sent again.
   CONTEXT_LOSS counts both events (the flash log shows them). */
const CONTEXT_LOSS={lost:0,restored:0};
function restoreGpuContent(){
  redrawGeneratedTextures();
  bakeEnvMap();
  sendHeightMap();
  renderer.shadowMap.needsUpdate=true;
}
// three.js listens on the canvas too, and was there first: it has its new context before restoreGpuContent runs.
canvas.addEventListener('webglcontextlost',()=>{CONTEXT_LOSS.lost++;});
canvas.addEventListener('webglcontextrestored',()=>{CONTEXT_LOSS.restored++;restoreGpuContent();});
