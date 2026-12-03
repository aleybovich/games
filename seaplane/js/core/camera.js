'use strict';
/* js/core/camera.js: Chase and menu-orbit cameras. */
/* ------------------------------ camera -------------------------------- */
const camPos=new THREE.Vector3(),camLook=new THREE.Vector3();let camInit=false;let orbitA=0;
function updateCamera(dt){
  if(window.__camHold)return;
  const root=plane.root;
  if(mode==='menu'||mode==='loading'){orbitA+=dt*0.08;const r=17;camPos.set(st.pos.x+Math.sin(orbitA)*r,st.pos.y+3.2,st.pos.z+Math.cos(orbitA)*r);
    camera.position.copy(camPos);camera.up.set(0,1,0);camera.lookAt(st.pos.x-2,st.pos.y+1.2,st.pos.z);camInit=false;return;}
  plane.pilot.visible=camMode!==1;
  if(camMode===1){
    root.updateMatrixWorld();
    camera.position.copy(root.localToWorld(_tmp.set(-0.28,0.93,-1.02).add(MO)));
    camera.quaternion.copy(root.quaternion).multiply(_dq.setFromAxisAngle(_ax.set(1,0,0),-4*D2R));camera.up.set(0,1,0).applyQuaternion(root.quaternion);camInit=false;return;}
  const fwd=_f.set(0,0,-1).applyQuaternion(st.q);const fh=_v.set(fwd.x,0,fwd.z);if(fh.lengthSq()<1e-4)fh.set(0,0,-1);fh.normalize();
  const dist=camMode===2?34:15.5,height=camMode===2?9:4.2;
  // blend toward velocity direction when flying fast
  const des=_pw.copy(st.pos).addScaledVector(fh,-dist).add(_rw.set(0,height-fwd.y*dist*0.35,0));
  const wh=Math.max(waveHeight(des.x,des.z,st.time),terrainHeight(des.x,des.z))+1.4;if(des.y<wh)des.y=wh;
  if(!camInit){camPos.copy(des);camLook.copy(st.pos);camInit=true;}
  const k=1-Math.exp(-dt*(st.crashed?1.2:5));camPos.lerp(des,k);
  camLook.lerp(_rw.copy(st.pos).addScaledVector(fwd,6).add(_ww.set(0,1.2,0)),1-Math.exp(-dt*10));
  camera.position.copy(camPos);
  const upB=_ww.set(0,1,0).lerp(_tmp.set(0,1,0).applyQuaternion(st.q),0.18).normalize();camera.up.copy(upB);
  camera.lookAt(camLook);
}
