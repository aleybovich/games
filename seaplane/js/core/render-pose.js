'use strict';
/* js/core/render-pose.js: The aircraft pose a frame shows, interpolated between the last two fixed physics steps.
   Physics runs in fixed steps (FIXED, 1/120 s) while frames come at whatever rate the screen gives; a frame
   therefore holds one, two or three steps depending on timing. Drawing the plain physics state would make the
   aircraft, the camera that follows it and the waves (whose clock is the physics clock) move in uneven jumps.
   Instead every visual reads RENDER_POSE: the state blended between the step before and the step after the
   frame's moment. Only copies are made here: the physics state and its results are never touched. */
const RENDER_POSE={pos:new THREE.Vector3(),q:new THREE.Quaternion(),time:0};
// Farther than this between two consecutive steps is a jump (reset, rewind, a task moving the aircraft), not motion.
const RENDER_POSE_MAX_STEP_M=5;

const previousPose={pos:new THREE.Vector3(),q:new THREE.Quaternion(),time:0,valid:false};
let renderPoseAlpha=1; // where the frame lies between the previous step (0) and the latest one (1)

// Called by the frame loop just before each fixed physics step.
function rememberPoseBeforeStep(){
  previousPose.pos.copy(st.pos);
  previousPose.q.copy(st.q);
  previousPose.time=st.time;
  previousPose.valid=true;
}

// alpha: the share of a step that has elapsed since the latest step (accumulator / step). 1 shows the latest step.
function setRenderPoseAlpha(alpha){
  renderPoseAlpha=clamp(alpha,0,1);
}

// The aircraft was put somewhere else, or moved without fixed steps: show the state as it is.
function forgetPreviousPose(){
  previousPose.valid=false;
  renderPoseAlpha=1;
}

function canInterpolatePose(){
  return previousPose.valid&&renderPoseAlpha<1&&previousPose.pos.distanceToSquared(st.pos)<RENDER_POSE_MAX_STEP_M*RENDER_POSE_MAX_STEP_M;
}

// Fills RENDER_POSE for this frame. Allocates nothing.
function updateRenderPose(){
  if(!canInterpolatePose()){
    RENDER_POSE.pos.copy(st.pos);
    RENDER_POSE.q.copy(st.q);
    RENDER_POSE.time=st.time;
    return;
  }
  const a=renderPoseAlpha;
  RENDER_POSE.pos.copy(previousPose.pos).lerp(st.pos,a);
  RENDER_POSE.q.copy(previousPose.q).slerp(st.q,a);
  RENDER_POSE.time=previousPose.time+(st.time-previousPose.time)*a;
}

SIM.on('reset',forgetPreviousPose);
SIM.on('rewind',forgetPreviousPose);
updateRenderPose();
