'use strict';
/* js/core/berth-place.js: the aircraft put at a dock, wired to the game (the logic is js/core/berth-place-model.js).

   - berthPoseFor(berth, airframe) is sim.world.berthPose: where a type lies at a berth (the home berth beside its
     pontoon, any other off its dock's head). Whoever brings the aircraft to a dock (the work game's tow and repair)
     puts it there.
   - watchPlacement() / settlePlacement(): every time the aircraft is put somewhere on the water (resetPlane: a task
     start, placeOnWater, a debug reset; a rewind) it is watched until the pilot moves it. While it is watched, each
     step of the flight looks at the docks that have streamed in round it, before the physics does: an aircraft that
     lies in one (deeper than a fender gives, or with a wing inside a shed) is moved to the nearest clear place
     instead of being thrown out by the dock's push, and `placement:clear` is emitted. An aircraft that lies against
     a dock, as a pilot who taxied in leaves it, is not touched. */
const BERTH_PLACE_CFG=defaultBerthPlaceConfig();
const BERTH_HOME_WITHIN_M=1; // a berth this near the home berth is the home berth
const BERTH_FOOTPRINTS={};

// The footprint of an airframe (by name; the one flown when left out), worked out once.
function berthFootprint(airframe){
  const id=SeaplaneApi.airframeId(airframe==null?SIM.aircraft.airframe:airframe);
  if(!BERTH_FOOTPRINTS[id])BERTH_FOOTPRINTS[id]=SeaplaneApi.dockFootprint(SeaplaneApi.airframe(id));
  return BERTH_FOOTPRINTS[id];
}

// sim.world.berthPose(berth, airframe): where the airframe (a name; the one flown when left out) lies at the berth
// { x, z, headingDeg (nose out) }: { x, z, headingDeg }.
function berthPoseFor(berth,airframe){
  const home=Math.hypot(berth.x-START.x,berth.z-START.z)<=BERTH_HOME_WITHIN_M;
  const at=home?{x:START.x,z:START.z,headingDeg:START.heading/D2R,kind:'pontoon'}:{x:berth.x,z:berth.z,headingDeg:berth.headingDeg,kind:'head'};
  return berthPose(at,berthFootprint(airframe),BERTH_PLACE_CFG);
}

/* ---- the watch on the aircraft just put somewhere ---- */
const PLACEMENT_WATCH=createPlacementWatch();
const PLACEMENT_WORLD={solids:[],count:0,afloat:placementAfloat};
const _placedFacts={x:0,z:0,onWater:true,crashed:false,throttle:0},_placedPose={x:0,z:0,headingDeg:0},_placedAt={x:0,z:0};
const _placedUp=new THREE.Vector3(0,1,0);

// The aircraft has just been put where it is: watched until the pilot moves it.
function watchPlacement(){
  armPlacementWatch(PLACEMENT_WATCH,st.pos.x,st.pos.z);
}

// May the airframe flown be put at pose: is the ground under its middle and under the tips of its floats deep enough?
function placementAfloat(pose){
  const deep=-BERTH_PLACE_CFG.floatDepthM;
  if(terrainHeight(pose.x,pose.z)>deep)return false;
  for(const tip of berthFootprint().tips){
    berthToWorld(pose,tip.x,tip.z,_placedAt);
    if(terrainHeight(_placedAt.x,_placedAt.z)>deep)return false;
  }
  return true;
}

// The solids round the aircraft that hold their ground: a light thing that gives way (a skiff) is left out.
function collectPlacementSolids(){
  const solids=PLACEMENT_WORLD.solids,n=collectDockSolids(st.pos.x,st.pos.z,BERTH_PLACE_CFG.searchM,solids);
  let count=0;
  for(let k=0;k<n;k++){
    if(solids[k].soft<1)continue;
    const kept=solids[k];solids[k]=solids[count];solids[count++]=kept;
  }
  PLACEMENT_WORLD.count=count;
  return count;
}

// Puts the aircraft at rest at pose, level, as resetPlane does, and keeps everything else of the flight as it is.
function movePlacedAircraft(pose){
  const from={x:st.pos.x,z:st.pos.z};
  st.pos.set(pose.x,BERTH_PLACE_CFG.restYM,pose.z);st.vel.set(0,0,0);st.w.set(0,0,0);
  st.q.setFromAxisAngle(_placedUp,-pose.headingDeg*D2R);
  releaseFloatsFromGround();refreshDerivedState();
  armPlacementWatch(PLACEMENT_WATCH,pose.x,pose.z);
  SIM.emit('placement:clear',{x:pose.x,z:pose.z,headingDeg:pose.headingDeg,fromX:from.x,fromZ:from.z,movedM:pose.movedM});
}

// Before each step of the player's aircraft: while it is as it was put, an aircraft that lies in a dock is moved clear.
function settlePlacement(){
  if(!PLACEMENT_WATCH.armed)return;
  const f=_placedFacts;
  f.x=st.pos.x;f.z=st.pos.z;f.onWater=st.onWater;f.crashed=st.crashed;f.throttle=st.throttle;
  if(!stepPlacementWatch(PLACEMENT_WATCH,f,BERTH_PLACE_CFG))return;
  if(Math.hypot(st.vel.x,st.vel.z)>=BERTH_PLACE_CFG.restMs||!collectPlacementSolids())return;
  const pose=_placedPose,footprint=berthFootprint();
  pose.x=st.pos.x;pose.z=st.pos.z;pose.headingDeg=st.heading;
  if(!footprintInDock(footprint,pose,PLACEMENT_WORLD.solids,PLACEMENT_WORLD.count,BERTH_PLACE_CFG))return;
  const clear=clearPose(footprint,pose,PLACEMENT_WORLD,BERTH_PLACE_CFG);
  if(clear)movePlacedAircraft(clear);
  else PLACEMENT_WATCH.armed=false; // nowhere to put it: the dock's push is all there is
}
