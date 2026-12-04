'use strict';
/* js/core/adaptive-resolution.js: Lowers the render resolution a little while frames run long, and raises it again
   when they are quick. The game measures the time between drawn frames (requestAnimationFrame), smoothed. When the
   smoothed time stays above SLOW for a while, the pixel ratio steps down (the scene, the post-processing chain and
   the reflection all follow); when it stays at a steady 60 fps, it steps back up, waiting longer each time a step
   up had to be taken back, so it does not swing to and fro. At full speed nothing changes: the picture is exactly
   the one of the graphics setting. Only real-time frames count (not the test harness's, nor long pauses). */
const ADAPTIVE_RES={
  smoothingS:0.5,        // time constant of the smoothed frame time
  slowMs:20.5,           // smoothed frame time above which the frame rate counts as too low (below ~49 fps)
  quickMs:17.6,          // ... and below which it counts as a steady 60 fps (or better)
  slowForS:1.0,          // too low for this long: one step down
  quickForS:3.0,         // steady for this long: one step up (doubled after each step up that had to be undone)
  quickForMaxS:40,
  undoneWithinS:6,       // a step down this soon after a step up means the step up was too much
  settleS:1.5,           // after any change, wait this long before judging again
  ignoreAboveMs:250,     // a gap this long is a pause (tab hidden, loading), not a slow frame
  step:0.85,             // each step multiplies the pixel ratio by this
  minRatio:0.75,         // never below this many device pixels per CSS pixel ...
  minShare:0.5,          // ... nor below this share of the setting's own pixel ratio
};
const adaptiveRes={
  smoothedMs:1000/60, slowS:0, quickS:0, sinceChangeS:0, sinceUpS:Infinity,
  quickForS:ADAPTIVE_RES.quickForS, level:0,
};
function adaptiveMinRatio(){
  return Math.min(PIXEL_RATIO,Math.max(ADAPTIVE_RES.minRatio,PIXEL_RATIO*ADAPTIVE_RES.minShare));
}
// The pixel ratio of a level: 0 is the setting's own, each level one step lower, down to the floor.
function pixelRatioOfLevel(level){
  return Math.max(adaptiveMinRatio(),PIXEL_RATIO*Math.pow(ADAPTIVE_RES.step,level));
}
function lowestLevel(){
  return pixelRatioOfLevel(adaptiveRes.level)<=adaptiveMinRatio();
}

function setResolutionLevel(level){
  adaptiveRes.level=level;
  adaptiveRes.slowS=adaptiveRes.quickS=adaptiveRes.sinceChangeS=0;
  renderPixelRatio=pixelRatioOfLevel(level);
  resize();
}
function stepResolutionDown(){
  if(adaptiveRes.sinceUpS<ADAPTIVE_RES.undoneWithinS){
    adaptiveRes.quickForS=Math.min(adaptiveRes.quickForS*2,ADAPTIVE_RES.quickForMaxS);
    adaptiveRes.sinceUpS=Infinity;
  }
  setResolutionLevel(adaptiveRes.level+1);
}
function stepResolutionUp(){
  adaptiveRes.sinceUpS=0;
  setResolutionLevel(adaptiveRes.level-1);
}

// Called once per real-time frame with the time since the previous one (ms).
function adaptResolution(deltaMs){
  if(!(deltaMs>0)||deltaMs>ADAPTIVE_RES.ignoreAboveMs)return;
  const s=deltaMs/1000,a=adaptiveRes;
  a.smoothedMs+=(deltaMs-a.smoothedMs)*(1-Math.exp(-s/ADAPTIVE_RES.smoothingS));
  a.sinceChangeS+=s;a.sinceUpS+=s;
  a.slowS=a.smoothedMs>ADAPTIVE_RES.slowMs?a.slowS+s:0;
  a.quickS=a.smoothedMs<ADAPTIVE_RES.quickMs?a.quickS+s:0;
  if(a.sinceChangeS<ADAPTIVE_RES.settleS)return;
  if(a.slowS>=ADAPTIVE_RES.slowForS&&!lowestLevel())stepResolutionDown();
  else if(a.quickS>=a.quickForS&&a.level>0)stepResolutionUp();
}
