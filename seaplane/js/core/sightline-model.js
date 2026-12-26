'use strict';
/* js/core/sightline-model.js: can the pilot see the navigation target, or is there terrain in between? Pure logic
   (no DOM, no BABYLON, no sim; unit-tested in Node with made-up height functions).

   A ray is marched from the pilot's eye to a point a little above the target, sampling the terrain height function
   at most maxSamples times (no allocation). The target is hidden when the terrain anywhere along the line stands
   above it. The same pass works out how high the aircraft would have to be, where it is now, to see over the
   highest obstacle: the "clear above" hint. A hidden target shows again only once the line clears the terrain by a
   margin, so a line that grazes a ridge does not flicker. js/core/target-sight.js runs it a few times a second. */

// The constants, with units. A function so that Node tests see them too (top-level const is not global there).
function defaultSightConfig(){
  return {
    intervalS:0.25,     // how often the line is checked (and at once when the target changes)
    retargetM:25,       // a target that moves further than this counts as a new one (a target set every frame moves less)
    jumpM:150,          // so does an aircraft put somewhere else (a reset, a rewind): it never flies this far in one check
    minStepM:30,        // samples are at least this far apart ...
    maxSamples:64,      // ... and there are never more than this many (longer lines are sampled more coarsely)
    eyeAboveM:0.6,      // the pilot's eye above the aircraft's reference point
    targetRaiseM:2,     // a point this far above the target must be in view (a dock deck, a buoy, the water by a berth)
    endClearM:12,       // terrain this close to either end is not counted (the shore of the berth, the floats' own beach)
    hideAboveM:0.5,     // hidden when terrain stands this far above the line ...
    showBelowM:-1.5,    // ... and in view again only once the line clears all terrain by this much
    clearMarginM:20,    // the "clear above" height leaves this much room over the highest obstacle
  };
}

function createSightState(){
  return {
    hidden:false,
    excessM:-Infinity,  // highest terrain above the line (m; negative: the line clears everything by that much)
    blockAtM:0,         // distance from the eye to that highest point (m)
    clearAboveY:0,      // the eye would see the target from this height above the sea (m), where it is now
    timerS:0,
    tx:NaN,ty:NaN,tz:NaN, // the target last measured
    ex:NaN,ey:NaN,ez:NaN, // and the eye it was measured from
  };
}

/**
 * One march from the eye (ex, ey, ez) to the point (tx, ty, tz), every height in metres above the sea.
 * heightAt(x, z) -> terrain height. Writes excessM, blockAtM and clearAboveY into `out`; returns out.
 */
function measureSightLine(heightAt,ex,ey,ez,tx,ty,tz,cfg,out){
  const dx=tx-ex,dz=tz-ez,dist=Math.hypot(dx,dz);
  let excess=-Infinity,blockAt=0,clearAbove=-Infinity;
  const n=Math.min(cfg.maxSamples,Math.max(2,Math.ceil(dist/cfg.minStepM)));
  for(let i=1;i<n;i++){
    const t=i/n,along=t*dist;
    if(along<cfg.endClearM||dist-along<cfg.endClearM)continue;
    const h=heightAt(ex+dx*t,ez+dz*t);
    const line=ey+(ty-ey)*t;
    if(h-line>excess){excess=h-line;blockAt=along;}
    // the eye height y that puts the line through (h + margin) here: y + (ty - y) t = h + margin
    const need=(h+cfg.clearMarginM-ty*t)/(1-t);
    if(need>clearAbove)clearAbove=need;
  }
  out.excessM=excess;
  out.blockAtM=blockAt;
  out.clearAboveY=clearAbove;
  return out;
}

/**
 * Advances the state by dt seconds and measures again when it is time, or at once when the target moved.
 * eye: the aircraft position { x, y, z }; target: { x, y, z } (y 0: on the water). Returns true when `hidden` changed.
 */
function updateSight(state,dt,heightAt,eye,target,cfg){
  // NaN at first: moved
  const moved=!(Math.hypot(target.x-state.tx,target.z-state.tz)<=cfg.retargetM)||target.y!==state.ty
    ||!(Math.hypot(eye.x-state.ex,eye.y-state.ey,eye.z-state.ez)<=cfg.jumpM);
  state.timerS-=dt;
  if(!moved&&state.timerS>0)return false;
  state.timerS=cfg.intervalS;
  state.tx=target.x;state.ty=target.y;state.tz=target.z;
  state.ex=eye.x;state.ey=eye.y;state.ez=eye.z;
  const ey=eye.y+cfg.eyeAboveM,ty=Math.max(0,target.y)+cfg.targetRaiseM;
  measureSightLine(heightAt,eye.x,ey,eye.z,target.x,ty,target.z,cfg,state);
  const was=state.hidden;
  // a new target is judged afresh; a known one keeps its state inside the margin
  if(moved)state.hidden=state.excessM>cfg.hideAboveM;
  else if(state.hidden)state.hidden=state.excessM>cfg.showBelowM;
  else state.hidden=state.excessM>cfg.hideAboveM;
  return state.hidden!==was;
}

// Forget the target (none shown, or the flight ended): the next one is measured at once.
function resetSight(state){
  state.hidden=false;state.excessM=-Infinity;state.blockAtM=0;state.clearAboveY=0;state.timerS=0;
  state.tx=state.ty=state.tz=NaN;
  state.ex=state.ey=state.ez=NaN;
}

/**
 * The altitude the HUD would read (ft, as js/core/hud.js shows it: 2.2 m of the reference point is the floats)
 * at which the target comes into view from here, rounded up to stepFt; null when it is not hidden.
 */
function sightClearAboveFt(state,cfg,stepFt){
  if(!state.hidden||!Number.isFinite(state.clearAboveY))return null;
  const FT_PER_M=3.281,FLOAT_M=2.2;
  const ft=(state.clearAboveY-cfg.eyeAboveM-FLOAT_M)*FT_PER_M;
  return Math.max(stepFt,Math.ceil(ft/stepFt)*stepFt);
}
