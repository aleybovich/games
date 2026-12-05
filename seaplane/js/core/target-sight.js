'use strict';
/* js/core/target-sight.js: whether the navigation target is in the pilot's line of sight or behind terrain, for the
   HUD marker, the heading box and the nav map (docs/ARCHITECTURE.md 4.9). The logic is js/core/sightline-model.js;
   this keeps its state and runs it on the real terrain (terrainHeight) and the aircraft as it flies. */
const TARGET_SIGHT={
  cfg:defaultSightConfig(),
  state:createSightState(),
  clearFt:null,       // the altitude (ft, as the HUD reads) from which a hidden target comes into view, or null
  hintStepFt:100,     // that altitude is rounded up to this
};
// While a target shows: dt seconds since the last call, target { x, y, z }. Returns true when it is behind terrain.
function updateTargetSight(dt,target){
  const S=TARGET_SIGHT;
  updateSight(S.state,dt,terrainHeight,st.pos,target,S.cfg);
  S.clearFt=sightClearAboveFt(S.state,S.cfg,S.hintStepFt);
  return S.state.hidden;
}
// No target, or not flying: the next one is measured afresh.
function clearTargetSight(){
  resetSight(TARGET_SIGHT.state);
  TARGET_SIGHT.clearFt=null;
}
function targetHidden(){
  return TARGET_SIGHT.state.hidden;
}
