'use strict';
/* js/core/physics.js: Flight and float physics: state, reset, crash, the fixed-step integrator. */
/* ------------------------------ physics ------------------------------- */
// mass is not here: it comes from sim.aircraft (empty + payload + fuel) every step, see aircraftMassKg()
const PHY={
  S:23.2,            // wing area, m^2
  CL0:0.28,          // lift coefficient at zero angle of attack, flaps up
  CLa:4.9,           // lift slope, per radian
  aStall:15*D2R,     // stalling angle of attack, flaps up, rad
  CD0:0.055,         // parasite drag coefficient: airframe with floats, struts and a radial engine
  K:0.048,           // induced drag factor: CD = CD0 + K * CL^2
  Tmax:8400,         // static thrust at full power, N
  I:new THREE.Vector3(6800,10500,7600), // moments of inertia (pitch, yaw, roll), kg m^2
  rho:1.225,         // air density, kg/m^3
  idleThrustShare:0.025,  // share of Tmax the idling propeller still pushes at taxi speeds
  idleThrustFullMs:10,    // airspeed up to which that idle push is whole, m/s (above any taxi speed)
  idleThrustGoneMs:25,    // airspeed from which the idling propeller no longer pushes at all, m/s
  propDragAreaM2:0.32,    // drag area of a windmilling propeller (idle or engine dead), m^2; fades out with power
};
const toBody=(x,y,z)=>new THREE.Vector3(x,y,z).add(MO);
/* What an airframe touches the world with, in body axes (js/api/airframes.js has the numbers by type, in model axes):
   floatPts (three a float: the water and the ground act on them), floatTipPts (the float tips touch only the ground:
   with them a float rides up a beach on its bow instead of pivoting about its first float point and digging the bow
   in), hardPts (must not meet the ground or the water), treeParts, dockProbes and strikePts (docks, below). Every
   airframe has as many float points and tips as the next, so a body's ground grips fit any of them. */
function buildAirframeShape(frame){
  const A=window.SeaplaneApi,sides=[-frame.floatTrackM,frame.floatTrackM];
  const floatPts=[];sides.forEach(x=>{for(const [y,z] of frame.floatPts)floatPts.push(toBody(x,y,z));});
  const floatTipPts=[];sides.forEach(x=>{for(const [y,z] of frame.floatTipPts)floatTipPts.push(toBody(x,y,z));});
  const hardPts=frame.hardPts.map(([x,y,z,n])=>({p:toBody(x,y,z),n}));
  const treeParts=frame.treeParts.map(part=>({a:toBody(...part.a),b:toBody(...part.b),reason:t=>A.treePartReason(part,t)}));
  // the floats, sliced along their length, then the fuselage: { p: body point, r: radius m, hh: half height m }
  const dockProbes=A.floatSlices(frame).map(s=>({p:toBody(s.x,s.y,s.z),r:s.r,hh:s.hh}));
  for(const [x,y,z,r,hh] of frame.bodyProbes)dockProbes.push({p:toBody(x,y,z),r,hh});
  // { p, reason }: points along the wing's chord line (its root height and dihedral as drawn), the top of the fin
  const strikePts=A.wingStrikePoints(frame).map(w=>({p:toBody(w.x,w.y,w.z),reason:w.tip?'Wingtip struck the dock':'Wing struck the dock'}));
  for(const [x,y,z,reason] of frame.strikePts)strikePts.push({p:toBody(x,y,z),reason});
  return {id:frame.id,floatPts,floatTipPts,hardPts,treeParts,dockProbes,strikePts,reachM:frame.treeReachM,searchM:frame.treeSearchM};
}
const AIRFRAME_SHAPES={};
for(const id of Object.keys(window.SeaplaneApi.AIRFRAMES))AIRFRAME_SHAPES[id]=buildAirframeShape(window.SeaplaneApi.AIRFRAMES[id]);
const DEFAULT_SHAPE=AIRFRAME_SHAPES[window.SeaplaneApi.DEFAULT_AIRFRAME];
// The shape of the airframe named id (the standard one for an unknown name).
function airframeShape(id){return AIRFRAME_SHAPES[id]||DEFAULT_SHAPE;}
// The player's: sim.aircraft.airframe, read every step (a feature may change the type between flights).
function playerShape(){return airframeShape(SIM.aircraft.airframe);}
// The flight state of one aircraft: the player's (st) or another one's (createAircraftBody, air traffic).
function newFlightState(){
  return {pos:new THREE.Vector3(),vel:new THREE.Vector3(),q:new THREE.Quaternion(),w:new THREE.Vector3(),
  throttle:0,rpm:0.12,flaps:0,flapPos:0,crashed:false,onWater:true,wet:0,airT:0,waterT:0,stall:false,alpha:0,beta:0,
  lastTouch:null,touchVS:0,airTLast:0,ay:0,time:0,ias:0,vs:0,agl:0,bank:0,pitch:0,heading:0,crashReason:'',maxG:1,g:1,
  // ias: speed through the air (m/s). gs: horizontal speed over the ground (m/s). wind: air velocity at the aircraft (m/s).
  gs:0,wind:new THREE.Vector3(),mass:1900,
  // flying: a take-off has been announced and no touchdown has followed yet. liftoff: where the floats last left the water.
  flying:false,liftoff:null};
}
const st=newFlightState();
const input={pitch:0,roll:0,yaw:0};
const ctrl={pitch:0,roll:0,yaw:0}; // smoothed
const _v=new THREE.Vector3(),_f=new THREE.Vector3(),_u=new THREE.Vector3(),_r=new THREE.Vector3(),_vb=new THREE.Vector3(),_qi=new THREE.Quaternion(),
  F=new THREE.Vector3(),T=new THREE.Vector3(),_va=new THREE.Vector3(),_pw=new THREE.Vector3(),_rw=new THREE.Vector3(),_ww=new THREE.Vector3(),_vp=new THREE.Vector3(),_tmp=new THREE.Vector3(),_dq=new THREE.Quaternion(),_ax=new THREE.Vector3();
let events=[];
// set when the aircraft crashes: {reason,kt,t}; the flight loop shows the result once t seconds of flying have passed
let pendingCrash=null;

// seconds the floats must stay clear of the water before a take-off is announced (a touchdown needs the same air time to count)
const TAKEOFF_CONFIRM_S=1.5;

// Puts the aircraft at rest on the water. heading in radians, clockwise from north.
function resetPlane(x,z,heading){
  st.pos.set(x,2.3,z);st.vel.set(0,0,0);st.w.set(0,0,0);st.q.setFromAxisAngle(new THREE.Vector3(0,1,0),-heading);
  st.throttle=0;st.rpm=0.12;st.flaps=0;st.flapPos=0;st.crashed=false;st.onWater=true;st.airT=0;st.waterT=5;st.airTLast=0;st.lastTouch=null;st.crashReason='';st.maxG=1;
  st.flying=false;st.liftoff=null;pendingCrash=null;events=[];releaseFloatsFromGround();
  refreshDerivedState();
  spray.clear();foam.clear();setThrottle(0);updateFlapsUI();adoptEngineState();
  watchPlacement(); // put somewhere: should it lie in a dock there, it is moved clear (js/core/berth-place.js)
  SIM.emit('reset',{x,z,headingDeg:heading/D2R,airborne:false});
}

// An aircraft in the air moves with the air around it. When the wind is chosen after the aircraft was put in the
// air (a task places it, then the wind feature picks this flight's wind on task:start), carry it along with the new
// air so it keeps its airspeed and heading instead of meeting a sudden crosswind. Nothing changes on the water.
const _windBefore=new THREE.Vector3();
function carryWithAirMass(){
  if(st.onWater||st.crashed)return;
  _windBefore.copy(st.wind);
  st.vel.add(sampleWind(st.wind)).sub(_windBefore);
  refreshDerivedState();
}

// Puts the aircraft in the air at pos, flying level along hdg (radians) at airspeed `speed` (m/s):
// its ground velocity is that airspeed plus the wind at pos.
function placeAirborne(pos,hdg,speed){
  st.pos.copy(pos);st.q.setFromAxisAngle(new THREE.Vector3(0,1,0),-hdg);
  st.vel.set(Math.sin(hdg),0,-Math.cos(hdg)).multiplyScalar(speed).add(sampleWind(st.wind));
  st.w.set(0,0,0);st.onWater=false;st.airT=10;st.airTLast=10;st.waterT=0;st.crashed=false;st.lastTouch=null;st.rpm=0.35;st.flaps=0;st.flapPos=0;updateFlapsUI();
  st.flying=true;st.liftoff=null;pendingCrash=null;releaseFloatsFromGround();
  refreshDerivedState();
  spray.clear();foam.clear();camInit=false;updateChunks(st.pos,40);adoptEngineState();
  SIM.emit('reset',{x:pos.x,z:pos.z,headingDeg:hdg/D2R,airborne:true});
}

// Puts the aircraft at rest on the water at pos ({ x, z }), its nose along hdg (radians): the water twin of
// placeAirborne, for a task that starts or resumes somewhere other than home. The same reset as a task start
// (the aircraft feature then gives the default load), with the camera and the terrain around the new place.
function placeOnWater(pos,hdg){
  resetPlane(pos.x,pos.z,hdg);
  camInit=false;updateChunks(st.pos);
}

// physicsStep derives read-outs (speeds, attitude angles) at the end of each step. After the state has been
// set by hand they are stale until the next step; this brings them in line at once, so task logic and
// pilots never see values left over from the previous flight.
function refreshDerivedState(){refreshFlightState(st);}
function refreshFlightState(s){
  _f.set(0,0,-1).applyQuaternion(s.q);_r.set(1,0,0).applyQuaternion(s.q);
  s.ias=_va.copy(s.vel).sub(sampleWindAt(s,s.wind)).length();
  s.gs=Math.hypot(s.vel.x,s.vel.z);s.vs=s.vel.y;
  s.pitch=Math.asin(clamp(_f.y,-1,1));s.bank=-Math.asin(clamp(_r.y,-1,1));
  s.heading=(Math.atan2(_f.x,-_f.z)/D2R+360)%360;
  s.alpha=0;s.beta=0;s.stall=false;s.g=1;
}

function crash(reason){if(st.crashed)return;st.crashed=true;st.crashReason=reason;
  events.push({type:'crash',reason,x:st.pos.x,y:st.pos.y,z:st.pos.z,ias:st.ias,gs:st.gs,vs:st.vel.y,time:st.time});
  for(let i=0;i<160;i++)spray.emit(st.pos.x+(Math.random()-0.5)*6,Math.max(st.pos.y,0.2),st.pos.z+(Math.random()-0.5)*6,(Math.random()-0.5)*14,4+Math.random()*12,(Math.random()-0.5)*14,1.2,4,1.6+Math.random(),0.92,0.95,0.97,0.8,9.8,0.6);
  sfx.splash(1);}

// All-up mass (kg) and thrust multiplier for this step, from the values features may change (sim.aircraft).
function aircraftMassKg(){return SeaplaneApi.aircraftTotalMassKg(SIM.aircraft);}
function engineThrustScale(){return SeaplaneApi.aircraftThrustScale(SIM.aircraft);}
// Lift and parasite-drag multipliers of the airframe (sim.aircraft.liftScale, dragScale): exactly 1 for the default aircraft.
function wingLiftScale(){return SeaplaneApi.aircraftLiftScale(SIM.aircraft);}
function airframeDragScale(){return SeaplaneApi.aircraftDragScale(SIM.aircraft);}
// The line a feature made fast to a dock (sim.aircraft.moor, ARCHITECTURE 4.5), or null: let go once the pilot opens
// the throttle above idle (the pilot is leaving), or once the aircraft is somewhere else (a reset, a placement, a rewind).
function playerMooring(){
  const moor=SeaplaneApi.aircraftMooring(SIM.aircraft);
  if(!moor)return null;
  if(st.throttle>SeaplaneApi.MOOR.letGoThrottle||Math.hypot(st.pos.x-moor.x,st.pos.z-moor.z)>SeaplaneApi.MOOR.letGoM){SIM.aircraft.moor=null;return null;}
  return moor;
}
const _moorSpeed={x:0,z:0};

// Air velocity at the aircraft, from the sampler in sim.env.wind. A sampler that throws
// or returns nonsense counts as still air (and is reported once), so it cannot wreck the flight.
let brokenWindSampler=null;
function sampleWind(out){return sampleWindAt(st,out);}
// The same at the aircraft whose state is s (its place and clock).
function sampleWindAt(s,out){
  const sampler=SIM.env.wind;
  try{
    sampler(s.pos.x,s.pos.y,s.pos.z,s.time,out);
  }catch(err){
    if(sampler!==brokenWindSampler){brokenWindSampler=sampler;console.error('[sim] sim.env.wind failed; using still air:',err);}
    out.x=NaN;
  }
  if(!Number.isFinite(out.x+out.y+out.z))out.set(0,0,0);
  return out;
}

// Wind on an aircraft that sits on the water. The flight aerodynamics are tuned for flying speeds and give next to
// nothing at taxi speeds, so two effects of the wind are added here:
//   dragAreaM2   the wind's push on floats, struts, fuselage and the idling propeller disc, as a drag area in m^2:
//                at idle the aircraft sails downwind once the wind passes about 12 kt
//   weathervane  yaw acceleration in rad/s^2 per (m/s)^2 of wind across the nose: the fin swings the tail downwind,
//                and at idle the water rudder alone cannot hold a heading across a strong wind
const WATER_WIND={dragAreaM2:8,weathervane:0.003};
// Adds the wind's push to the force F and returns the yaw acceleration (rad/s^2, positive = nose left) that turns
// the nose into the wind. wet: 0..1, the share of the float points in the water. Both effects are products of the
// wind vector, so they are exactly zero in still air.
function waterWindage(s,wet){
  const wx=s.wind.x,wz=s.wind.z;
  const speed=Math.hypot(wx,wz);
  const push=0.5*PHY.rho*WATER_WIND.dragAreaM2*speed*wet;
  F.x+=push*wx;
  F.z+=push*wz;
  const towardRight=wx*_r.x+wz*_r.z; // wind component blowing toward the aircraft's right: it comes from the left
  return WATER_WIND.weathervane*speed*towardRight*wet;
}

// Pitch control in the air (physicsStep, dpx): the stick commands a pitch rate, and an angle-of-attack stiffness
// pulls the nose back toward the stick-neutral angle of attack, so a steady stick holds a steady angle of attack.
const PITCH={
  fullControlQ:1200,  // dynamic pressure (Pa) at which the controls have their full authority
  controlMax:1.8,     // ... and the most authority they get at high speed (share of that)
  washPerRpm:0.38,    // extra elevator authority from the propeller slipstream at full engine speed (share)
  ratePerInput:0.42,  // pitch rate commanded by full stick, rad/s
  rateGain:5.5,       // how hard the elevator chases the commanded pitch rate, 1/s
  rateGainMax:1.2,    // the most of that the slipstream and speed can give (share)
  alphaStiffness:1.2, // pitching back toward the stick-neutral angle of attack, 1/s^2 per rad at full authority
  neutralAlphaRad:0.03,        // stick-neutral angle of attack with the flaps up at take-off trim, rad
  neutralAlphaPerFlapRad:0.035,// ... less this per unit of flap travel (0..2), rad
};

// The angle of attack the nose settles at with the stick centred, rad: flaps and the elevator trim (trim.js).
function stickNeutralAlphaRad(flapPos){
  return neutralAlphaRad(flapPos,trimAlphaRad(trimState.position,TRIM_CFG));
}
// ... for any aircraft: its flap travel and the angle of attack its trim adds (rad).
function neutralAlphaRad(flapPos,trimRad){
  return PITCH.neutralAlphaRad-flapPos*PITCH.neutralAlphaPerFlapRad+trimRad;
}

// How far the angle of attack is now beyond the stick-neutral one, rad (Auto trim: is the aircraft settled?).
function alphaBeyondNeutralRad(){
  return st.alpha-stickNeutralAlphaRad(st.flapPos);
}

// Angle of attack (rad) that one unit of steady pitch input holds in the air beyond the stick-neutral one: the
// commanded pitch rate balanced by the stiffness (dpx in physicsStep). From the state now; Auto trim needs it.
function pitchAlphaPerInput(){
  const qd=0.5*PHY.rho*st.ias*st.ias;
  const eff=Math.min(qd/PITCH.fullControlQ,PITCH.controlMax);
  if(!(eff>0))return 0;
  const r01=Math.max(0,(st.rpm-0.12)/0.88);
  const effT=eff+r01*PITCH.washPerRpm;
  return PITCH.ratePerInput*PITCH.rateGain*Math.min(effT,PITCH.rateGainMax)/(PITCH.alphaStiffness*eff);
}

// Propeller push along the nose, N. uF: airspeed along the nose (m/s); r01: engine speed above idle, 0..1;
// power: the thrust multiplier of sim.aircraft. The small push of an idling propeller is kept only at taxi
// speeds: in flight an idling propeller does not pull, it drags (propellerDragAreaM2).
function propellerThrustN(uF,r01,power){
  const taxiShare=1-smooth(PHY.idleThrustFullMs,PHY.idleThrustGoneMs,uF);
  const share=r01+PHY.idleThrustShare*(1-r01)*taxiShare; // at full power the idle push makes no difference
  return PHY.Tmax*share*Math.max(0.12,1-Math.max(uF,0)/96)*power;
}

// Drag area (m^2) of the propeller disc: an idling or dead engine's propeller windmills in the airflow and
// brakes the aircraft. Under power it pulls instead, so the drag fades out as the engine speeds up.
function propellerDragAreaM2(r01){
  return PHY.propDragAreaM2*(1-r01);
}

// Floats on the ground (js/core/ground-contact-model.js): one grip per float point, and the run over dry ground.
const GROUND_CFG=defaultGroundContactConfig();
const GROUND_GRIPS=DEFAULT_SHAPE.floatPts.concat(DEFAULT_SHAPE.floatTipPts).map(createGroundGrip);
const groundRun={dryRunM:0,dryS:0};
const _groundForce={x:0,y:0,z:0,slipping:false,loadN:0};
// The ground lets go of every float (a reset, a placement, a rewind).
function releaseFloatsFromGround(){
  for(let i=0;i<GROUND_GRIPS.length;i++)releaseGroundGrip(GROUND_GRIPS[i]);
  groundRun.dryRunM=0;groundRun.dryS=0;
}
// Float point i (world position _pw, offset from the centre _rw, velocity _vp) touches the ground at height
// `ground`: adds the ground's push and friction to F and T. Returns the slope of the ground there (rise per metre).
function floatOnGround(B,i,ground){
  const e=GROUND_CFG.slopeProbeM;
  const slopeX=(terrainHeight(_pw.x+e,_pw.z)-ground)/e,slopeZ=(terrainHeight(_pw.x,_pw.z+e)-ground)/e;
  const f=groundContactForce(_pw,_vp,ground,slopeX,slopeZ,B.grips[i],GROUND_CFG,_groundForce);
  _tmp.set(f.x,f.y,f.z);
  F.add(_tmp);_tmp.crossVectors(_rw,_tmp);T.add(_tmp);
  return Math.hypot(slopeX,slopeZ);
}

// Trees (treesNear in js/core/scenery.js, js/core/tree-collision-model.js): the straight parts of the aircraft that
// can run into one, in body axes, and what the crash is called by where along the part it touched (0 at a, 1 at b).
// (a shape's treeParts; its reachM: no part of the aircraft is farther than this from its centre, the Beaver's
// wingtips 7.3 m; its searchM: trees whose trunk is within this of the centre can touch it)
const TREE_PROBE={
  maxTrees:64,  // trees looked at per step, at most
};
const TREE_NEAR=new Float64Array(TREE_PROBE.maxTrees*5);
const _ta=new THREE.Vector3(),_tb=new THREE.Vector3();
// The crash reason when a part of the aircraft is inside a tree, else null. Only trees near the aircraft and with
// their top above its lowest possible part are looked at, so in the air or over the water this is a map lookup.
function treeStrikeReason(S,pos,q){
  const n=treesNear(pos.x,pos.z,S.searchM,pos.y-S.reachM,TREE_NEAR,TREE_PROBE.maxTrees);
  for(let p=0;p<S.treeParts.length&&n>0;p++){
    const part=S.treeParts[p];
    _ta.copy(part.a).applyQuaternion(q).add(pos);_tb.copy(part.b).applyQuaternion(q).add(pos);
    for(let k=0;k<n;k++){
      const o=k*5;
      const t=segmentTreeHit(_ta,_tb,TREE_NEAR[o],TREE_NEAR[o+1],TREE_NEAR[o+2],TREE_NEAR[o+3],TREE_NEAR[o+4],TREE_CFG);
      if(t>=0)return part.reason(t);
    }
  }
  return null;
}

// Docks (js/core/dock-collision.js): the floats, sliced along their length, and the fuselage are upright cylinders
// the docks push out of (softly, like a fender, and with friction along the face); closing on a dock faster than
// DOCK_CONTACT_CFG.crashClosingMs is a crash. The wings and the fin pass over a deck and only meet the tall things
// on it (a shed, a lamp, a flagpole): that is a crash. Model axes, as the drawn floats (js/core/aircraft-model.js):
// z along the float, its half width, the height of its deck and of its keel.
const DOCK_SEARCH={
  maxHeightM:14, // a centre higher than this above the water is clear of every dock (sheds, flagpoles)
  clearM:4,      // and of anything taller that is solid (a lighthouse, a sea stack) this far above its top
  radiusM:12,    // docks whose solids come within this of the centre
  strikeDepthM:0.01, // a wing point this far inside a solid (the shortest way out) is a strike
};
const DOCK_NEAR=[];
const _dockWay={nx:0,nz:0},_dockForce={x:0,z:0,closingMs:0};
const dockHitWay={nx:0,nz:0}; // the way out of the dock at the last strike (dockContact)
// A strike's reason with what was struck in the dock's place: a lighthouse, rocks, a wreck (dock-collision.js).
function struckReason(reason,what){
  return what?reason.replace('the dock',what):reason;
}
// Pushes the aircraft out of the docks near it (adds to F and T). Returns the crash reason when it hit one, or null.
function dockContact(S,s,q){
  const DOCK_PROBES=S.dockProbes,DOCK_STRIKE_PTS=S.strikePts;
  if(s.pos.y>DOCK_SEARCH.maxHeightM&&s.pos.y>dockTallestM+DOCK_SEARCH.clearM)return null;
  const n=collectDockSolids(s.pos.x,s.pos.z,DOCK_SEARCH.radiusM,DOCK_NEAR);
  if(!n)return null;
  for(let i=0;i<DOCK_PROBES.length;i++){
    const probe=DOCK_PROBES[i];
    _rw.copy(probe.p).applyQuaternion(q);_pw.copy(_rw).add(s.pos);
    _vp.crossVectors(_ww,_rw).add(s.vel);
    for(let k=0;k<n;k++){
      const depth=dockProbeDepth(DOCK_NEAR[k],_pw.x,_pw.y,_pw.z,probe.r,probe.hh,_dockWay);
      if(depth<=0)continue;
      const w=DOCK_NEAR[k]; // a solid that is itself under way (sim.world.addSolid) is met at the speed the two close at
      const f=(w.vx||w.vz)?dockContactForce(depth,_dockWay.nx,_dockWay.nz,_vp.x-w.vx,_vp.z-w.vz,DOCK_CONTACT_CFG,_dockForce)
        :dockContactForce(depth,_dockWay.nx,_dockWay.nz,_vp.x,_vp.z,DOCK_CONTACT_CFG,_dockForce);
      if(f.closingMs>DOCK_CONTACT_CFG.crashClosingMs){dockHitWay.nx=_dockWay.nx;dockHitWay.nz=_dockWay.nz;return struckReason('Struck the dock',DOCK_NEAR[k].what);}
      _tmp.set(f.x,0,f.z);
      if(DOCK_NEAR[k].soft<1)_tmp.multiplyScalar(DOCK_NEAR[k].soft); // a light thing that gives way (sim.world.addSolid)
      F.add(_tmp);_tmp.crossVectors(_rw,_tmp);T.add(_tmp);
    }
  }
  for(let i=0;i<DOCK_STRIKE_PTS.length;i++){
    _pw.copy(DOCK_STRIKE_PTS[i].p).applyQuaternion(q).add(s.pos);
    for(let k=0;k<n;k++){
      if(dockPointDepth(DOCK_NEAR[k],_pw.x,_pw.y,_pw.z,_dockWay)>DOCK_SEARCH.strikeDepthM){dockHitWay.nx=_dockWay.nx;dockHitWay.nz=_dockWay.nz;return struckReason(DOCK_STRIKE_PTS[i].reason,DOCK_NEAR[k].what);}
    }
  }
  return null;
}

/* ---------------------------- aircraft bodies ----------------------------
   The flight model steps a body: one aircraft's state, controls and float grips, and where its mass, power, lift,
   drag and trim come from. The player's aircraft is PLAYER_BODY (st, ctrl, sim.aircraft, the elevator trim); other
   aircraft (the air traffic feature, through sim.world.createAircraftBody, ARCHITECTURE 4.26) are bodies of their own,
   stepped by the same stepAircraft. Only the player's body raises events, makes sound and crashes the flight. */
const PLAYER_BODY={st,ctrl,grips:GROUND_GRIPS,groundRun,player:true,effects:true,moor:playerMooring,shape:playerShape,
  massKg:aircraftMassKg,thrustScale:engineThrustScale,liftScale:wingLiftScale,dragScale:airframeDragScale,
  trimAlphaRad:()=>trimAlphaRad(trimState.position,TRIM_CFG),onCrash:null};

// Another aircraft: its own state (at rest at the origin), controls and float grips.
// spec: { massKg } (default 1900), { airframe } (js/api/airframes.js; default the standard one), { powerScale, liftScale,
// dragScale } (the type's fit; default 1). The body's power (0..1, 0 with the engine off) and mass may be changed later;
// effects: spray and foam from its floats (only worth it near the camera); onCrash(reason) when it crashes.
function createAircraftBody(spec){
  const o=spec||{};
  const shape=airframeShape(o.airframe);
  const B={st:newFlightState(),ctrl:{pitch:0,roll:0,yaw:0},grips:shape.floatPts.concat(shape.floatTipPts).map(createGroundGrip),
    groundRun:{dryRunM:0,dryS:0},player:false,effects:false,power:1,mass:o.massKg>0?o.massKg:1900,trim:0,onCrash:null};
  // the type's fit (4.13: more power, a bigger wing, less drag), exactly 1 when left out: the standard airframe
  const scale=v=>(v>0?v:1),powerScale=scale(o.powerScale),liftScale=scale(o.liftScale),dragScale=scale(o.dragScale);
  B.massKg=()=>B.mass;
  B.thrustScale=()=>B.power*powerScale;
  B.liftScale=()=>liftScale;
  B.dragScale=()=>dragScale;
  B.trimAlphaRad=()=>B.trim;
  B.moor=()=>null;
  B.shape=()=>shape;
  return B;
}

// A body that is not the player's crashes on its own: it stops flying and settles (stepAircraft's wreck branch).
function crashBody(B,reason){
  if(B.player){crash(reason);return;}
  if(B.st.crashed)return;
  B.st.crashed=true;B.st.crashReason=reason;
  if(B.onCrash)B.onCrash(reason);
}

// The floats of a body let go of the ground.
function releaseBodyFloats(B){
  for(let i=0;i<B.grips.length;i++)releaseGroundGrip(B.grips[i]);
  B.groundRun.dryRunM=0;B.groundRun.dryS=0;
}

// Puts a body in the air at pos, flying level along hdg (radians) at airspeed speed (m/s) in the wind there, its
// engine at cruise speed: as placeAirborne does for the player. timeS: the world clock (the water and the wind).
function placeBodyAirborne(B,pos,hdg,speed,timeS){
  const s=B.st;
  s.time=timeS;s.pos.copy(pos);s.q.setFromAxisAngle(_ax.set(0,1,0),-hdg);
  s.vel.set(Math.sin(hdg),0,-Math.cos(hdg)).multiplyScalar(speed).add(sampleWindAt(s,s.wind));
  s.w.set(0,0,0);s.onWater=false;s.airT=10;s.airTLast=10;s.waterT=0;s.crashed=false;s.crashReason='';s.lastTouch=null;
  s.rpm=0.35;s.flaps=0;s.flapPos=0;s.flying=true;s.liftoff=null;
  B.ctrl.pitch=B.ctrl.roll=B.ctrl.yaw=0;releaseBodyFloats(B);
  refreshFlightState(s);
}

// Puts a body at rest on the water at (x, z), its nose along hdg (radians), engine idling: as resetPlane does.
function placeBodyOnWater(B,x,z,hdg,timeS){
  const s=B.st;
  s.time=timeS;s.pos.set(x,2.3,z);s.vel.set(0,0,0);s.w.set(0,0,0);s.q.setFromAxisAngle(_ax.set(0,1,0),-hdg);
  s.throttle=0;s.rpm=0.12;s.flaps=0;s.flapPos=0;s.crashed=false;s.crashReason='';s.onWater=true;s.airT=0;s.waterT=5;
  s.airTLast=0;s.lastTouch=null;s.flying=false;s.liftoff=null;
  B.ctrl.pitch=B.ctrl.roll=B.ctrl.yaw=0;releaseBodyFloats(B);
  refreshFlightState(s);
}

function physicsStep(dt){settlePlacement();stepAircraft(PLAYER_BODY,dt);}

// One fixed step of the flight model for one aircraft (B: PLAYER_BODY or a body from createAircraftBody). The model
// is the same for every aircraft; what differs is in B: its state and controls, its float grips, its mass, power and
// trim, and whether it is the player's (events, sound) and shows its spray (effects).
function stepAircraft(B,dt){
  const st=B.st,ctrl=B.ctrl; // this body's state and controls (the player's: the globals of the same names)
  st.time+=dt;
  if(st.crashed){st.vel.multiplyScalar(Math.exp(-2*dt));st.w.multiplyScalar(Math.exp(-3*dt));st.pos.addScaledVector(st.vel,dt);
    const wh=waveHeight(st.pos.x,st.pos.z,st.time);st.pos.y=lerp(st.pos.y,Math.max(wh-0.6,terrainHeight(st.pos.x,st.pos.z)+0.5),1-Math.exp(-1.5*dt));return;}
  const q=st.q;_qi.copy(q).invert();
  _f.set(0,0,-1).applyQuaternion(q);_u.set(0,1,0).applyQuaternion(q);_r.set(1,0,0).applyQuaternion(q);
  // aerodynamics work on velocity through the air; water and terrain contact below stay ground-relative
  _va.copy(st.vel).sub(sampleWindAt(st,st.wind));
  _vb.copy(_va).applyQuaternion(_qi);
  const V=_va.length(),Vg=st.vel.length(),uF=-_vb.z;
  const mass=B.massKg();st.mass=mass;
  const alpha=V>2?Math.atan2(-_vb.y,Math.max(uF,0.5)):0;
  const beta=V>2?Math.atan2(_vb.x,Math.max(Math.abs(uF),1)):0;
  st.alpha=alpha;st.beta=beta;
  const qd=0.5*PHY.rho*V*V;
  st.flapPos+=clamp(st.flaps-st.flapPos,-dt*0.6,dt*0.6);
  const fp=st.flapPos;
  const flapCL=fp<=1?fp*0.38:0.38+(fp-1)*0.27;
  const a=alpha+2*D2R;const aS=PHY.aStall-fp*1.2*D2R;
  const CLlin=PHY.CL0+flapCL+PHY.CLa*a;const CLmax=PHY.CL0+flapCL+PHY.CLa*aS;
  let CL=CLlin;const stalled=a>aS;
  if(stalled)CL=Math.max(CLmax-(a-aS)*3.4,0.85*Math.sin(2*a));
  else if(a<-12*D2R)CL=Math.min(-0.6,0.85*Math.sin(2*a));
  CL*=B.liftScale();
  st.stall=a>aS-2.5*D2R;
  const CD=PHY.CD0*B.dragScale()+PHY.K*CL*CL+fp*0.022+(stalled?0.9*Math.sin(a)**2:0);
  F.set(0,-mass*9.81,0);T.set(0,0,0);
  if(V>0.5){
    _v.copy(_va).divideScalar(V);
    _tmp.crossVectors(_r,_v).normalize();
    F.addScaledVector(_tmp,qd*PHY.S*CL);
    F.addScaledVector(_v,-qd*PHY.S*CD);
    F.addScaledVector(_r,-qd*PHY.S*0.85*beta);
  }
  // engine
  const power=B.thrustScale(); // 0 when the engine is not running: the propeller winds down and there is no thrust
  const rpmT=power>0?0.12+0.88*st.throttle:0;st.rpm+=(rpmT-st.rpm)*(1-Math.exp(-dt/(rpmT>st.rpm?0.9:0.6)));
  const r01=Math.max(0,(st.rpm-0.12)/0.88);
  F.addScaledVector(_f,propellerThrustN(uF,r01,power));
  if(V>0.5)F.addScaledVector(_v,-qd*propellerDragAreaM2(r01)); // _v: unit air velocity, set with the aerodynamics above

  // water contact (floats)
  let wetPts=0;const t=st.time;
  _ww.copy(st.w).applyQuaternion(q);
  let maxDepth=0,groundPts=0,groundSlope=0;
  const S=B.shape(),FLOAT_PTS=S.floatPts,FLOAT_TIP_PTS=S.floatTipPts;
  for(let i=0;i<FLOAT_PTS.length;i++){
    _rw.copy(FLOAT_PTS[i]).applyQuaternion(q);_pw.copy(_rw).add(st.pos);
    const h=waveHeight(_pw.x,_pw.z,t);const depth=h-_pw.y;
    const ground=terrainHeight(_pw.x,_pw.z);
    _vp.crossVectors(_ww,_rw).add(st.vel);
    if(ground>_pw.y-GROUND_CFG.skinM){ // touching ground / beach
      const sp=_vp.length();
      if(sp>4.5){crashBody(B,ground>h?'Ran aground at speed':'Floats struck the bottom');return;}
      groundPts++;
      const slope=floatOnGround(B,i,ground);
      if(slope>groundSlope)groundSlope=slope;
    }else releaseGroundGrip(B.grips[i]);
    if(depth>0){
      wetPts++;if(depth>maxDepth)maxDepth=depth;
      const d=Math.min(depth,0.75);const sub=d/0.3;
      const vf=_vp.dot(_f),vl=_vp.dot(_r);
      let fy=14000*d-3000*_vp.y;
      if(vf>0)fy+=sub*0.85*vf*vf*Math.min(1,0.4+vf/25);
      const df=-Math.sign(vf)*sub*(14*Math.abs(vf)+6.5*vf*vf*Math.exp(-Math.abs(vf)/10))*(1+1.6*(1-r01));
      const dl=-sub*(900*vl+350*vl*Math.abs(vl));
      _tmp.set(0,fy,0).addScaledVector(_f,df).addScaledVector(_r,dl);
      F.add(_tmp);
      const tq=_v.crossVectors(_rw,_tmp);T.add(tq);
      // spray & wake
      if(B.effects&&Math.random()<0.5&&Math.abs(vf)>3){
        const sp=Math.abs(vf);const sideX=_r.x*(i<3?-1:1),sideZ=_r.z*(i<3?-1:1);
        const k=Math.random();
        if(sp>6&&(i%3)<2)spray.emit(_pw.x,h+0.05,_pw.z,sideX*sp*0.22+st.vel.x*0.35,1.5+sp*0.18*k,sideZ*sp*0.22+st.vel.z*0.35,0.5,2.2,0.7+k*0.6,0.95,0.97,1.0,0.55*Math.min(1,sp/18),9.8,1.2);
        if((i%3)===2)foam.emit(_pw.x+(Math.random()-0.5),h+0.08,_pw.z+(Math.random()-0.5),sideX*0.6,0,sideZ*0.6,1.4,4.5+sp*0.15,6+Math.random()*4,0.92,0.95,0.97,0.30,0,0.5);
      }
    }
  }
  for(let k=0;k<FLOAT_TIP_PTS.length;k++){
    const i=FLOAT_PTS.length+k;
    _rw.copy(FLOAT_TIP_PTS[k]).applyQuaternion(q);_pw.copy(_rw).add(st.pos);
    const ground=terrainHeight(_pw.x,_pw.z);
    if(ground>_pw.y-GROUND_CFG.skinM){
      _vp.crossVectors(_ww,_rw).add(st.vel);
      if(_vp.length()>4.5){crashBody(B,ground>waveHeight(_pw.x,_pw.z,t)?'Ran aground at speed':'Floats struck the bottom');return;}
      groundPts++;
      const slope=floatOnGround(B,i,ground);
      if(slope>groundSlope)groundSlope=slope;
    }else releaseGroundGrip(B.grips[i]);
  }
  // airframe strike detection
  for(const hp of S.hardPts){_rw.copy(hp.p).applyQuaternion(q);_pw.copy(_rw).add(st.pos);
    const g=terrainHeight(_pw.x,_pw.z);if(g>_pw.y){crashBody(B,hp.n==='wingtip'?'Wingtip hit the terrain':'Collided with terrain');return;}
    const h=waveHeight(_pw.x,_pw.z,t);if(h>_pw.y+0.05&&Vg>6){crashBody(B,hp.n==='wingtip'?'Wingtip caught the water':hp.n==='propeller'?'Propeller struck the water':'Nosed into the water');return;}}
  const treeHit=treeStrikeReason(S,st.pos,q);
  if(treeHit){crashBody(B,treeHit);return;}
  const dockHit=dockContact(S,st,q);
  if(dockHit){
    crashBody(B,dockHit);
    // the wreck stops at the dock instead of coasting on through it (the crash has its speeds already)
    const into=st.vel.x*dockHitWay.nx+st.vel.z*dockHitWay.nz;
    if(into<0){st.vel.x-=into*dockHitWay.nx;st.vel.z-=into*dockHitWay.nz;}
    return;
  }

  if(groundPts>0||B.groundRun.dryS>0){
    const aground=agroundReason(B.groundRun,groundPts>0&&wetPts===0,Math.hypot(st.vel.x,st.vel.z),groundSlope,dt,GROUND_CFG);
    if(aground){crashBody(B,aground);return;}
  }
  const windYaw=wetPts>0?waterWindage(st,wetPts/FLOAT_PTS.length):0;
  const wasAir=!st.onWater;
  st.onWater=wetPts>0;
  if(st.onWater){st.waterT+=dt;st.airT=0;}else{st.airT+=dt;st.waterT=0;}
  if(!st.onWater&&!wasAir)st.liftoff={x:st.pos.x,z:st.pos.z,time:st.time};
  if(!st.onWater&&!st.flying&&st.airT>TAKEOFF_CONFIRM_S){
    st.flying=true;
    const lift=st.liftoff||{x:st.pos.x,z:st.pos.z,time:st.time};
    if(B.player)events.push({type:'takeoff',x:lift.x,z:lift.z,time:lift.time,ias:V,gs:Math.hypot(st.vel.x,st.vel.z)});
  }
  if(st.onWater&&wasAir&&st.airTLast>TAKEOFF_CONFIRM_S){
    st.flying=false;
    st.touchVS=st.vel.y;st.lastTouch={x:st.pos.x,z:st.pos.z,vs:st.vel.y,ias:V,gs:Math.hypot(st.vel.x,st.vel.z),time:st.time,pitch:st.pitch,bank:st.bank};
    if(B.player){events.push({type:'touchdown',...st.lastTouch});sfx.splash(Math.min(1,-st.vel.y/3+0.3));}
    if(st.vel.y<-4.2){crashBody(B,'Hard landing — '+Math.round(-st.vel.y*196.85)+' ft/min');return;}
    if(st.pitch<-5*D2R&&Vg>18){crashBody(B,'Floats dug in — nose-down touchdown');return;}
    if(B.effects)for(let k=0;k<40;k++){const a=Math.random()*6.28;spray.emit(st.pos.x+Math.cos(a)*2,0.2,st.pos.z+Math.sin(a)*2,Math.cos(a)*3+st.vel.x*0.3,2+Math.random()*3,Math.sin(a)*3+st.vel.z*0.3,0.8,3,1.2,0.95,0.97,1,0.5,9.8,0.8);}
  }
  if(!st.onWater&&st.airT>0.02)st.airTLast=st.airT;
  if(st.onWater&&st.waterT>2)st.airTLast=0;

  // angular dynamics (body frame)
  const eff=Math.min(qd/PITCH.fullControlQ,PITCH.controlMax);
  const wash=r01*PITCH.washPerRpm;const effT=eff+wash;
  const effD=Math.min(Math.sqrt(qd)/35,1.6)+0.06;
  const onW=st.onWater?1:0;
  const pc=ctrl.pitch,rc=ctrl.roll;let yc=ctrl.yaw;
  if(!st.onWater)yc+=rc*0.22;
  const w=st.w;
  const bankR=-Math.asin(clamp(_r.y,-1,1));
  let dpx;
  const trimA=neutralAlphaRad(fp,B.trimAlphaRad());
  if(st.onWater){dpx=pc*3.75*effT-7.0*(alpha-trimA)*eff-3.4*w.x*effD;}
  else{
    // in the air the stick commands pitch rate (holds attitude when centred), with turn compensation and a real stall break
    const bk=clamp(bankR,-1.2,1.2);
    const qT=pc*PITCH.ratePerInput+9.81/Math.max(V,20)*Math.sin(bk)*Math.tan(bk);
    const aOver=a-(aS-0.5*D2R),aUnder=-12*D2R-a;
    dpx=(qT-w.x)*PITCH.rateGain*Math.min(effT,PITCH.rateGainMax)-PITCH.alphaStiffness*(alpha-trimA)*eff-(aOver>0?14*aOver*eff:0)+(aUnder>0?10*aUnder*eff:0)-0.6*w.x*effD;
  }
  // roll: stick/tilt commands a bank angle (assisted), physics does the rest
  const bankT=st.onWater?0:rc*60*D2R;
  let dpz=-(bankT-bankR)*4.0*Math.min(eff,1.2)-4.6*w.z*effD+0.8*beta*eff;

  let dpy=-yc*1.5*effT-3.6*beta*eff-2.6*w.y*effD;
  if(st.onWater){const steer=clamp(ctrl.yaw+ctrl.roll*0.9,-1,1);const gsp=Math.hypot(st.vel.x,st.vel.z);dpy+=-steer*0.95*Math.min(1,0.25+gsp/6)*(gsp<20?1:0.4);}
  dpy+=windYaw;
  // torques from water / ground
  _tmp.copy(T).applyQuaternion(_qi);
  dpx+=_tmp.x/PHY.I.x;dpy+=_tmp.y/PHY.I.y;dpz+=_tmp.z/PHY.I.z;
  w.x+=dpx*dt;w.y+=dpy*dt;w.z+=dpz*dt;
  // moored to a dock: the line holds the heading it was made fast at (a positive yaw rate turns the heading down)
  const moor=st.onWater?B.moor():null;
  if(moor)w.y=-SeaplaneApi.aircraftMooringTurn(moor,st.heading,-w.y,dt);
  const wl=w.length();if(wl>1e-6){_ax.copy(w).divideScalar(wl);_dq.setFromAxisAngle(_ax,wl*dt);q.multiply(_dq).normalize();}
  // linear
  const acc=_tmp.copy(F).divideScalar(mass);
  st.g=(acc.dot(_u)+9.81*_u.y)/9.81;st.ay+=(acc.y-st.ay)*Math.min(1,dt*20);
  st.vel.addScaledVector(acc,dt);
  if(moor){SeaplaneApi.aircraftMooringSpeed(moor,st.pos.x,st.pos.z,st.vel.x,st.vel.z,dt,_moorSpeed);st.vel.x=_moorSpeed.x;st.vel.z=_moorSpeed.z;}
  st.pos.addScaledVector(st.vel,dt);
  if(st.pos.y>9000){st.pos.y=9000;st.vel.y=Math.min(0,st.vel.y);}
  // derived
  st.ias=V;st.gs=Math.hypot(st.vel.x,st.vel.z);st.vs=st.vel.y;st.bank=bankR;st.pitch=Math.asin(clamp(_f.y,-1,1));
  st.heading=(Math.atan2(_f.x,-_f.z)/D2R+360)%360;
}
