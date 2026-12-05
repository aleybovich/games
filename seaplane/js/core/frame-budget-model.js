'use strict';
/* js/core/frame-budget-model.js: the frame budget ladder, pure logic (no DOM, no THREE, no sim; unit-tested in Node).
   Browsers say nothing about GPU temperature or clocks, so a slow frame is the signal that the device is throttling
   or simply cannot keep up. When frames run long the game climbs down a ladder: first it sheds details that cost a
   lot and are missed little, one rung at a time, and only after all of them (and only on Adaptive) does it lower the
   render resolution, never below a floor that still looks crisp. When frames are quick again it climbs back up in
   the reverse order. A level is a rung count: 0 is the full picture, 1..details.length shed that many details in
   the order of the config, the levels beyond lower the pixel ratio one step each.
   Wired into the game by js/core/adaptive-resolution.js. */

// The constants, with units. A function so that Node tests see them too (top-level const is not global there).
function defaultFrameBudgetConfig(){
  return {
    smoothingS:0.5,        // time constant of the smoothed frame time
    slowMs:20.5,           // smoothed frame time above which the frame rate counts as too low (below ~49 fps)
    quickMs:17.6,          // ... and below which it counts as a steady 60 fps (or better)
    slowForS:2.0,          // too low for this long: one rung down
    quickForS:3.0,         // steady for this long: one rung up (doubled after each step up that had to be undone)
    quickForMaxS:40,
    undoneWithinS:6,       // a step down this soon after a step up means the step up was too much
    settleS:1.5,           // after any change, wait this long before judging again (longer than a detail's fade)
    ignoreAboveMs:250,     // a gap this long is a pause (tab hidden, loading), not a slow frame
    fadeS:0.6,             // a detail fades out (and back in) over this long, so that no rung pops
    // The details, in the order they are shed: most saved for least missed first (measured: ARCHITECTURE 4.4.3).
    // `needs`: exists only with the post-processing chain ('post', High on WebGL 2) or cascaded shadows
    // ('cascades', High).
    details:[
      {id:'envMapRate',label:'sky map rate',needs:null},       // environment map baked a quarter as often
      {id:'farShadows',label:'far shadows',needs:'cascades'},  // far shadow cascades redrawn every third frame
      {id:'wakeFoam',label:'wake foam',needs:null},            // the foam sprites of the wake fade out
      {id:'bloom',label:'bloom',needs:'post'},                 // the glow around bright light fades out
      {id:'reflection',label:'reflection',needs:'post'},       // the water mirrors the sky only (no second scene pass)
    ],
    resolution:{
      step:0.9,            // each step multiplies the pixel ratio by this
      // the floor: never below minRatio device pixels per CSS pixel, nor below minShare of the setting's own ratio
      // (and never above the setting's own ratio). High on a 3x phone: 1.5 down to 1.125 at most.
      floors:{high:{minRatio:1.1,minShare:0.75},low:{minRatio:0.85,minShare:0.65}},
    },
  };
}

function createFrameBudgetState(cfg){
  return {smoothedMs:1000/60,slowS:0,quickS:0,sinceChangeS:0,sinceUpS:Infinity,quickForS:cfg.quickForS,level:0};
}

// The details that exist on this device, in shedding order. has: { post, cascades } (booleans).
function availableDetails(cfg,has){
  return cfg.details.filter(d=>!d.needs||!!has[d.needs]);
}

// Lowest pixel ratio resolution steps may reach for this quality ('high' | 'low') and setting's own ratio.
function resolutionFloor(cfg,quality,pixelRatio){
  const f=cfg.resolution.floors[quality==='high'?'high':'low'];
  return Math.min(pixelRatio,Math.max(f.minRatio,pixelRatio*f.minShare));
}

// Number of resolution steps from the setting's ratio down to the floor.
function resolutionSteps(cfg,quality,pixelRatio){
  const floor=resolutionFloor(cfg,quality,pixelRatio);
  let n=0;
  while(pixelRatio*Math.pow(cfg.resolution.step,n)>floor+1e-9)n++;
  return n;
}

/* The shape of the ladder. mode: 'sharp' (details only, resolution never lowered) | 'adaptive' (details, then
   resolution); has: { post, cascades }. Returns { details, resolutionSteps, top } where top is the deepest level. */
function frameBudgetLadder(cfg,{mode,quality,pixelRatio,has}){
  const details=availableDetails(cfg,has).length;
  const steps=mode==='adaptive'?resolutionSteps(cfg,quality,pixelRatio):0;
  return {details,resolutionSteps:steps,top:details+steps};
}

// How many details are shed at a level, and the pixel ratio drawn there.
function detailsShedAt(ladder,level){
  return Math.min(Math.max(level,0),ladder.details);
}
function pixelRatioAt(cfg,ladder,{quality,pixelRatio},level){
  const steps=Math.min(Math.max(level-ladder.details,0),ladder.resolutionSteps);
  if(steps===0)return pixelRatio;
  return Math.max(resolutionFloor(cfg,quality,pixelRatio),pixelRatio*Math.pow(cfg.resolution.step,steps));
}

/* Feeds one real-time frame (deltaMs since the previous one). Returns the change of level: -1 (one rung down,
   i.e. shed more), +1 (back up) or 0; state.level is updated. `top` is the deepest level allowed now. */
function frameBudgetStep(state,cfg,deltaMs,top){
  if(state.level>top){state.level=top;state.sinceChangeS=0;return 0;}
  if(!(deltaMs>0)||deltaMs>cfg.ignoreAboveMs)return 0;
  const s=deltaMs/1000,a=state;
  a.smoothedMs+=(deltaMs-a.smoothedMs)*(1-Math.exp(-s/cfg.smoothingS));
  a.sinceChangeS+=s;a.sinceUpS+=s;
  a.slowS=a.smoothedMs>cfg.slowMs?a.slowS+s:0;
  a.quickS=a.smoothedMs<cfg.quickMs?a.quickS+s:0;
  if(a.sinceChangeS<cfg.settleS)return 0;
  if(a.slowS>=cfg.slowForS&&a.level<top){
    if(a.sinceUpS<cfg.undoneWithinS){a.quickForS=Math.min(a.quickForS*2,cfg.quickForMaxS);a.sinceUpS=Infinity;}
    a.level++;a.slowS=a.quickS=a.sinceChangeS=0;
    return -1;
  }
  if(a.quickS>=a.quickForS&&a.level>0){
    a.sinceUpS=0;
    a.level--;a.slowS=a.quickS=a.sinceChangeS=0;
    return 1;
  }
  return 0;
}

// Moves a detail's amount (1 shown .. 0 shed) toward its target over cfg.fadeS.
function fadeToward(amount,target,dt,cfg){
  const stepBy=cfg.fadeS>0?dt/cfg.fadeS:1;
  return amount<target?Math.min(target,amount+stepBy):Math.max(target,amount-stepBy);
}
