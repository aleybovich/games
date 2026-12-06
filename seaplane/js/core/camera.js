'use strict';
/* js/core/camera.js: Chase and menu-orbit cameras. */
/* ------------------------------ camera -------------------------------- */
const camPos=new THREE.Vector3(),camLook=new THREE.Vector3();let camInit=false;let orbitA=0;
// Follows the aircraft as drawn (RENDER_POSE, js/core/render-pose.js), not the stepped physics state, so the view moves
// evenly. The smoothing factors are 1-exp(-rate*dt): the same motion at any frame rate.
function updateCamera(dt){
  if(window.__camHold)return;
  const root=plane.root;const pose=RENDER_POSE;
  if(mode==='menu'||mode==='loading'){orbitA+=dt*0.08;const r=17;camPos.set(pose.pos.x+Math.sin(orbitA)*r,pose.pos.y+3.2,pose.pos.z+Math.cos(orbitA)*r);
    camera.position.copy(camPos);camera.up.set(0,1,0);camera.lookAt(pose.pos.x-2,pose.pos.y+1.2,pose.pos.z);camInit=false;return;}
  plane.pilot.visible=camMode!==1;
  if(camMode===1){
    root.updateMatrixWorld();
    // the pilot's eye in the model as it is scaled now (sim.aircraft.setLook); times 1 and plus MO for the original aircraft
    camera.position.copy(root.localToWorld(_tmp.set(-0.28,0.93,-1.02).multiply(plane.model.scale).add(plane.model.position)));
    camera.quaternion.copy(root.quaternion).multiply(_dq.setFromAxisAngle(_ax.set(1,0,0),-4*D2R));camera.up.set(0,1,0).applyQuaternion(root.quaternion);camInit=false;return;}
  const fwd=_f.set(0,0,-1).applyQuaternion(pose.q);const fh=_v.set(fwd.x,0,fwd.z);if(fh.lengthSq()<1e-4)fh.set(0,0,-1);fh.normalize();
  const dist=camMode===2?34:15.5,height=camMode===2?9:4.2;
  // blend toward velocity direction when flying fast
  const des=_pw.copy(pose.pos).addScaledVector(fh,-dist).add(_rw.set(0,height-fwd.y*dist*0.35,0));
  const wh=Math.max(waveHeight(des.x,des.z,pose.time),terrainHeight(des.x,des.z))+1.4;if(des.y<wh)des.y=wh;
  if(!camInit){camPos.copy(des);camLook.copy(pose.pos);camInit=true;}
  const k=1-Math.exp(-dt*(st.crashed?1.2:5));camPos.lerp(des,k);
  camLook.lerp(_rw.copy(pose.pos).addScaledVector(fwd,6).add(_ww.set(0,1.2,0)),1-Math.exp(-dt*10));
  camera.position.copy(camPos);
  const upB=_ww.set(0,1,0).lerp(_tmp.set(0,1,0).applyQuaternion(pose.q),0.18).normalize();camera.up.copy(upB);
  camera.lookAt(camLook);
}
