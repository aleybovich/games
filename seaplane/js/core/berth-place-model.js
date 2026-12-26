'use strict';
/* js/core/berth-place-model.js: where an aircraft is put at a dock, and how one that lies in a dock is got out of it.
   Pure logic (no DOM, no BABYLON, no sim; unit-tested in Node). js/core/berth-place.js wires it to the game.

   An aircraft that is "put" somewhere (a tow, a repair, a journey that goes on, a reset) is at rest and level, its
   centre restYM above the water (resetPlane in js/core/physics.js). What it meets a dock with is its footprint
   (SeaplaneApi.dockFootprint in js/api/airframes.js: the float slices and the fuselage as upright cylinders, the tips
   of the floats, the points of the wing, the fin and the propellers), in its own axes: x to the right, z aft.

   - berthPose() is where a type lies at a berth. Off a dock's head: nose out along the berth's lane to open water,
     so far ahead of the berth point that every part of it that is not higher than all that stands at a berth (its
     floats, its fuselage, the low end of its tail) is clear of the fender line whatever the angle between the lane
     and the dock (berthAheadM: a longer type lies further out). At the home pontoon: beside it, further to the right
     the wider its floats are.
   - footprintDepth() and footprintStruck() say how an aircraft put at a pose lies in the docks' solids (world
     solids: dockSolidToWorld in js/core/dock-collision-model.js); footprintInDock() is "in a dock, not against it".
   - clearPose() is the nearest place clear of them: straight ahead when that is about as near as any other way.
   - the placement watch follows an aircraft from the moment it is put somewhere until the pilot moves it: while it
     is watched, an aircraft found in a dock is moved clear (the docks of a place stream in after the aircraft is
     put there, and a journey may have been saved by a version that put a longer type into the dock). */

function defaultBerthPlaceConfig(){
  return {
    restYM:2.3,             // an aircraft put on the water: its centre this high above it (resetPlane)
    settleM:0.7,            // and it then settles onto its floats, up to this much lower (1.92 m light, 1.65 m at 4 t)
    // a dock's head (js/core/dock-model.js): its fender line lies this far behind the berth point (cabin-sites.js:
    // berthOffsetM 6, less half the head's depth 1.5 and the fender posts 0.19); a moored boat's side lies further back
    faceBehindM:4.31,
    sternClearM:0.4,        // put at a berth, the float sterns stay this far off the fender line
    laneMaxDeg:60,          // a berth's lane lies at most this far off its dock's line (cabin-sites.js laneFanDeg)
    laneStepDeg:1,          // the angles between lane and dock are tried this far apart
    // a part that reaches below this height once the aircraft has settled is beside a dock, not over it: what
    // stands on a head reaches 2.2 m above the water (js/core/dock-model.js), a moored boat's side 2.04 m
    lowBelowM:2.3,
    pontoonFloatOuterM:1.76, // the home pontoon lies beside floats that reach this far out (the standard airframe's)
    stuckDepthM:0.3,        // deeper in a dock than this the aircraft is in it, not against it (a fender gives 0.1 m)
    strikeDepthM:0.01,      // a wing point this far inside a solid is a strike (physics.js DOCK_SEARCH.strikeDepthM)
    clearM:0.15,            // an aircraft moved out of a dock is put this far clear of everything
    stepM:0.25,             // it is moved in steps of this
    aheadReachM:25,         // straight ahead it is moved at most this far
    aheadPreferM:4,         // and straight ahead is taken when no other way is shorter by more than this
    aroundReachM:40,        // any other way: at most this far
    aroundDirections:12,    // this many ways round the compass are tried
    floatDepthM:1.2,        // it is put only where the ground under its floats is this far below the sea
    searchM:16,             // docks whose solids come within this of the aircraft's centre are looked at
    restMs:1,               // slower than this over the water it is at rest
    idleThrottle:0.05,      // the watch ends when the pilot opens the throttle above this (SeaplaneApi.MOOR.letGoThrottle)
    watchM:6,               // or when the aircraft is this far from where it was put
    watchSteps:3600,        // or after this many steps of the flight (30 s: the docks of the place have streamed in)
  };
}

/* ---- where a type lies at a berth ---- */

// The parts of a footprint that are beside a dock, not over it: every float slice and tip, and each fuselage probe
// that reaches below lowBelowM once the aircraft has settled (a Beaver's whole tail; a Sea Eagle's but for the last
// of it). [{ x, z, r }]
function berthLowSpots(footprint,cfg){
  const spots=footprint.tips.map(t=>({x:t.x,z:t.z,r:0}));
  for(const p of footprint.probes){
    if(cfg.restYM-cfg.settleM+p.y-p.hh<cfg.lowBelowM)spots.push({x:p.x,z:p.z,r:p.r});
  }
  return spots;
}

// How far ahead of the berth point the centre must be for one low spot to stay sternClearM seaward of the fender line
// when the lane is turned by deg from the dock's line: the spot is z aft and |x| to the side of the centre.
function berthAheadForSpot(spot,deg,cfg){
  const a=deg*Math.PI/180,room=cfg.faceBehindM-cfg.sternClearM-spot.r;
  return spot.z-(room-Math.abs(spot.x)*Math.sin(a))/Math.cos(a);
}

/* How far ahead of a head's berth point an airframe is put (m), nose out along the lane: the least distance with
   which all its low parts are sternClearM seaward of the fender line at every angle between lane and dock. */
function berthAheadM(footprint,cfg){
  let ahead=0;
  for(const spot of berthLowSpots(footprint,cfg)){
    for(let deg=0;deg<=cfg.laneMaxDeg;deg+=cfg.laneStepDeg)ahead=Math.max(ahead,berthAheadForSpot(spot,deg,cfg));
  }
  return ahead;
}

// How far to the right of the home berth an airframe lies: what its floats reach further out than the standard ones.
function berthBesidePontoonM(footprint,cfg){
  const wider=footprint.floatOuterM-cfg.pontoonFloatOuterM;
  return Math.abs(wider)<1e-9?0:wider;
}

/* Where an airframe lies at a berth: { x, z, headingDeg }, at rest, its nose along the berth's heading.
   berth: { x, z, headingDeg (nose out to open water), kind }. kind 'pontoon' is the home berth (the pontoon lies
   along the aircraft's left float): beside it, moved to the right by berthBesidePontoonM. Every other berth lies off
   a dock's head (or a moored boat's side): ahead of the berth point by berthAheadM. */
function berthPose(berth,footprint,cfg){
  const h=berth.headingDeg*Math.PI/180,pontoon=berth.kind==='pontoon';
  const ahead=pontoon?0:berthAheadM(footprint,cfg),right=pontoon?berthBesidePontoonM(footprint,cfg):0;
  return {
    x:berth.x+Math.sin(h)*ahead+Math.cos(h)*right,
    z:berth.z-Math.cos(h)*ahead+Math.sin(h)*right,
    headingDeg:berth.headingDeg,
  };
}

/* ---- an aircraft put at a pose, against the docks' solids ---- */

const _berthAt={x:0,z:0},_berthWay={nx:0,nz:0};

// A point of the aircraft's own axes (x to the right, z aft) in the world, for an aircraft at pose. Writes out.x, out.z.
function berthToWorld(pose,x,z,out){
  const h=pose.headingDeg*Math.PI/180,c=Math.cos(h),s=Math.sin(h);
  out.x=pose.x+x*c-z*s;
  out.z=pose.z+x*s+z*c;
  return out;
}

/* How deep (m) the probes of an airframe put at pose ({ x, z, headingDeg }) are in the first `count` of the world
   solids; 0: clear of them all. marginM: every probe is taken that much wider and taller. A probe reaches from where
   it is when the aircraft is put there down to where it is once the aircraft has settled onto its floats: a tail
   that is over a boat's side at first is in it two seconds later. */
function footprintDepth(footprint,pose,solids,count,cfg,marginM){
  const m=marginM||0,down=cfg.settleM/2;
  let deepest=0;
  for(const p of footprint.probes){
    berthToWorld(pose,p.x,p.z,_berthAt);
    for(let k=0;k<count;k++){
      const depth=dockProbeDepth(solids[k],_berthAt.x,cfg.restYM+p.y-down,_berthAt.z,p.r+m,p.hh+down+m,_berthWay);
      if(depth>deepest)deepest=depth;
    }
  }
  return deepest;
}

// How deep a point at height y over _berthAt is in a solid (m); with marginM, a ball of that size about it.
function pointDepth(solid,y,marginM){
  return marginM>0?dockProbeDepth(solid,_berthAt.x,y,_berthAt.z,marginM,marginM,_berthWay):dockPointDepth(solid,_berthAt.x,y,_berthAt.z,_berthWay);
}

/* Is a point of the airframe (the wing, the fin, a propeller) inside one of the solids, or within marginM of one?
   Asked where the point is when the aircraft is put there and where it is once the aircraft has settled. */
function footprintStruck(footprint,pose,solids,count,cfg,marginM){
  const m=marginM||0,limit=m>0?0:cfg.strikeDepthM;
  for(const p of footprint.points){
    berthToWorld(pose,p.x,p.z,_berthAt);
    const y=cfg.restYM+p.y;
    for(let k=0;k<count;k++){
      if(pointDepth(solids[k],y,m)>limit||pointDepth(solids[k],y-cfg.settleM,m)>limit)return true;
    }
  }
  return false;
}

// Put at pose, is the airframe in a dock (not just against its fenders), or a wing of it inside something on one?
function footprintInDock(footprint,pose,solids,count,cfg){
  return footprintDepth(footprint,pose,solids,count,cfg,0)>cfg.stuckDepthM||footprintStruck(footprint,pose,solids,count,cfg,0);
}

// Put at pose, is the airframe clear of every solid by clearM?
function footprintClear(footprint,pose,solids,count,cfg){
  return footprintDepth(footprint,pose,solids,count,cfg,cfg.clearM)===0&&!footprintStruck(footprint,pose,solids,count,cfg,cfg.clearM);
}

/* ---- the way out of a dock ---- */

// The first clear place along one way (offDeg from the nose) within reachM, where the aircraft may float, or null.
function clearAlong(footprint,pose,offDeg,reachM,world,cfg){
  const a=(pose.headingDeg+offDeg)*Math.PI/180,dx=Math.sin(a),dz=-Math.cos(a);
  const at={x:pose.x,z:pose.z,headingDeg:pose.headingDeg,movedM:0};
  for(let d=cfg.stepM;d<=reachM;d+=cfg.stepM){
    at.x=pose.x+dx*d;at.z=pose.z+dz*d;at.movedM=d;
    if(footprintClear(footprint,at,world.solids,world.count,cfg)&&(!world.afloat||world.afloat(at)))return at;
  }
  return null;
}

/* The nearest place clear of the solids for an airframe put at pose, the nose as it was: { x, z, headingDeg, movedM },
   or null when there is none in reach. world: { solids, count, afloat(pose) -> may it be put there? (optional) }.
   Straight ahead is taken when no other way is shorter by more than aheadPreferM: an aircraft at a berth points to
   open water, and the way it would taxi off is the way it is moved. */
function clearPose(footprint,pose,world,cfg){
  const ahead=clearAlong(footprint,pose,0,cfg.aheadReachM,world,cfg);
  let best=null;
  for(let i=1;i<cfg.aroundDirections;i++){
    const reach=Math.min(cfg.aroundReachM,(ahead?ahead.movedM-cfg.aheadPreferM:Infinity),(best?best.movedM-cfg.stepM:Infinity));
    const found=reach>0?clearAlong(footprint,pose,i*360/cfg.aroundDirections,reach,world,cfg):null;
    if(found)best=found;
  }
  return best||ahead;
}

/* ---- the watch on an aircraft that has just been put somewhere ---- */

function createPlacementWatch(){
  return {armed:false,x:0,z:0,steps:0};
}

// The aircraft has just been put at x, z (a reset, a placement, a rewind): watched from now.
function armPlacementWatch(watch,x,z){
  watch.armed=true;watch.x=x;watch.z=z;watch.steps=0;
}

/* One step of the flight. facts: { x, z, onWater, crashed, throttle }. Returns whether the aircraft is still as it
   was put: afloat, in one piece, the throttle at idle, near that place, and not for longer than watchSteps. Once it
   is not, the watch is over until the aircraft is put somewhere again. */
function stepPlacementWatch(watch,facts,cfg){
  if(!watch.armed)return false;
  watch.steps++;
  const moved=Math.hypot(facts.x-watch.x,facts.z-watch.z);
  if(facts.crashed||!facts.onWater||facts.throttle>cfg.idleThrottle||moved>cfg.watchM||watch.steps>cfg.watchSteps)watch.armed=false;
  return watch.armed;
}
