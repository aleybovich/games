'use strict';
/* js/core/camera.js: Chase and menu-orbit cameras, and the pilot looking around (ORBIT_CAM, js/core/orbit-cam.js). */
/* ------------------------------ camera -------------------------------- */
const camPos=new THREE.Vector3(),camLook=new THREE.Vector3();let camInit=false;
let orbitA=START.heading+2; // the menu first looks back from the water ahead of the aircraft: the home dock and the shore behind it
const CHASE_CAM={followRate:5,crashedFollowRate:1.2,lookRate:10}; // 1/s: how fast the camera and its aim point ease

function chaseCameraActive(){return mode!=='menu'&&mode!=='loading'&&camMode!==1;}

/* The chase camera eases toward a point behind the aircraft as drawn (RENDER_POSE, js/core/render-pose.js). The easing
   runs on SIMULATION time, one step per simulation frame (stepWorldMotion in main.js), not once per drawn frame on real
   time: the camera then trails the aircraft by the same distance whatever Turbo's rate (4.21). Easing on real time
   while Turbo moved the aircraft N simulation frames per drawn frame made it lag N times as far behind: the aircraft
   surged forward, shrank, and came back when Turbo let go. The smoothing factors are 1-exp(-rate*dt): the same motion
   at any frame rate. dt 0 only snaps a camera that has not been placed yet (camInit false). */
function stepChaseCamera(dt){
  if(!chaseCameraActive())return;
  const pose=RENDER_POSE;
  const fwd=_f.set(0,0,-1).applyQuaternion(pose.q);const fh=_v.set(fwd.x,0,fwd.z);if(fh.lengthSq()<1e-4)fh.set(0,0,-1);fh.normalize();
  const dist=camMode===2?34:15.5,height=camMode===2?9:4.2;
  const des=_pw.copy(pose.pos).addScaledVector(fh,-dist).add(_rw.set(0,height-fwd.y*dist*0.35,0));
  const wh=Math.max(waveHeight(des.x,des.z,pose.time),terrainHeight(des.x,des.z))+1.4;if(des.y<wh)des.y=wh;
  const aim=_rw.copy(pose.pos).addScaledVector(fwd,6).add(_ww.set(0,1.2,0)); // 6 m ahead of the aircraft, 1.2 m up
  // placed for the first time: at its place and aim point at once, as it would settle (it may get no step before it is
  // drawn: drawn frames do not move it)
  if(!camInit){camPos.copy(des);camLook.copy(aim);camInit=true;}
  const k=1-Math.exp(-dt*(st.crashed?CHASE_CAM.crashedFollowRate:CHASE_CAM.followRate));camPos.lerp(des,k);
  camLook.lerp(aim,1-Math.exp(-dt*CHASE_CAM.lookRate));
}

// The aircraft was put somewhere (a task start, sim.debug.reset): the chase camera jumps there instead of easing over.
SIM.on('reset',()=>{camInit=false;});

/* The pilot looking around (js/core/orbit-cam.js, 4.25): the chase or wide camera, where stepChaseCamera eased it,
   swung about the aircraft by the orbit's yaw and elevation change, at the same distance, and kept above the water
   and the ground. Its aim turns with it and moves onto the aircraft as the view turns away from behind. Drawn frames
   only: the eased camera (camPos, camLook) is left as it is, so the glide back lands exactly on the chase camera.
   Places the camera's position and fills ORBIT_AIM; returns how far it is turned (0..1). */
const ORBIT_OFFSET=[0,0,0],ORBIT_AIM=new THREE.Vector3(),ORBIT_PIVOT=new THREE.Vector3();
function orbitOutsideCamera(pose){
  const o=ORBIT_CAM,cfg=ORBIT_CAM_CFG,p=pose.pos;
  orbitOffset(camPos.x-p.x,camPos.y-p.y,camPos.z-p.z,o.yaw,o.pitch,cfg,ORBIT_OFFSET);
  camera.position.set(p.x+ORBIT_OFFSET[0],p.y+ORBIT_OFFSET[1],p.z+ORBIT_OFFSET[2]);
  const c=camera.position,floor=Math.max(waveHeight(c.x,c.z,pose.time),terrainHeight(c.x,c.z))+1.4;
  if(c.y<floor)c.y=floor;
  const amount=orbitCamAmount(o.yaw,o.pitch,cfg);
  orbitOffset(camLook.x-p.x,camLook.y-p.y,camLook.z-p.z,o.yaw,0,cfg,ORBIT_OFFSET);
  ORBIT_AIM.set(p.x+ORBIT_OFFSET[0],p.y+ORBIT_OFFSET[1],p.z+ORBIT_OFFSET[2]).lerp(ORBIT_PIVOT.set(p.x,p.y+1.2,p.z),amount);
  return amount;
}
// The pilot's head in the cabin: turned left or right about the aircraft's vertical, then tipped up or down.
const ORBIT_HEAD_Q=new THREE.Quaternion(),ORBIT_HEAD_AXIS=new THREE.Vector3();
function turnCabinHead(){
  if(!orbitCamActive(ORBIT_CAM))return;
  camera.quaternion.multiply(ORBIT_HEAD_Q.setFromAxisAngle(ORBIT_HEAD_AXIS.set(0,1,0),ORBIT_CAM.yaw));
  camera.quaternion.multiply(ORBIT_HEAD_Q.setFromAxisAngle(ORBIT_HEAD_AXIS.set(1,0,0),ORBIT_CAM.pitch));
}

// Once per drawn frame: puts the camera where the views say. The menu orbit turns with real time (dt); the chase
// camera only shows where stepChaseCamera has eased it to.
function updateCamera(dt){
  if(window.__camHold)return;
  if(cinematicCamera(camera))return; // a cinematic (cinematic.js) has the camera
  const root=plane.root;const pose=RENDER_POSE;
  if(mode==='menu'||mode==='loading'){orbitA+=dt*0.08;const r=17;camPos.set(pose.pos.x+Math.sin(orbitA)*r,pose.pos.y+3.2,pose.pos.z+Math.cos(orbitA)*r);
    camera.position.copy(camPos);camera.up.set(0,1,0);camera.lookAt(pose.pos.x-2,pose.pos.y+1.2,pose.pos.z);camInit=false;return;}
  plane.pilot.visible=camMode!==1;
  const turned=stepOrbitCam(dt);
  if(camMode===1){
    root.updateMatrixWorld();
    // the pilot's eye in the model as it is scaled now (sim.aircraft.setLook); times 1 and plus MO for the original aircraft
    camera.position.copy(root.localToWorld(_tmp.set(-0.28,0.93,-1.02).multiply(plane.model.scale).add(plane.model.position)));
    camera.quaternion.copy(root.quaternion).multiply(_dq.setFromAxisAngle(_ax.set(1,0,0),-4*D2R));turnCabinHead();camera.up.set(0,1,0).applyQuaternion(root.quaternion);camInit=false;return;}
  if(!camInit)stepChaseCamera(0); // moved (a reset, a new view) with no simulation frame since: jump there
  const amount=turned?orbitOutsideCamera(pose):0;
  if(!turned)camera.position.copy(camPos);
  // leans a little with the bank seen from behind; not when looking from the side or the front
  const upB=_ww.set(0,1,0).lerp(_tmp.set(0,1,0).applyQuaternion(pose.q),0.18*(1-amount)).normalize();camera.up.copy(upB);
  camera.lookAt(turned?ORBIT_AIM:camLook);
}
