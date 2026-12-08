'use strict';
/* js/core/main.js: Main loop and boot. */
/* ------------------------------ main loop ----------------------------- */
/* The canvas covers the visible viewport. Its size is set here, in CSS pixels, from what the browser says is
   visible (innerWidth/innerHeight, or the visual viewport when it is larger), not left to CSS: on iPhones
   `height:100%` of a fixed element is the height with the browser's bars shown, so with the bars hidden the
   canvas stopped short and left a dark band at the bottom. The drawing buffer, the post-processing targets,
   FXAA's texel size and the reflection are all derived from the canvas's actual (whole-pixel) buffer size, so they
   always match, whatever the pixel ratio. Orientation changes and the bars showing or hiding do not always send
   a resize event at the right moment, so the frame loop also checks the size every VIEW.checkEveryFrames. */
const VIEW={w:0,h:0,innerW:0,innerH:0,checkEveryFrames:30,frames:0};
function measureViewport(){
  VIEW.innerW=innerWidth;VIEW.innerH=innerHeight;
  let w=innerWidth,h=innerHeight;
  const vv=window.visualViewport;
  if(vv&&Math.abs(vv.scale-1)<0.01){w=Math.max(w,Math.round(vv.width));h=Math.max(h,Math.round(vv.height));}
  VIEW.w=Math.max(1,w);VIEW.h=Math.max(1,h);
}
function resize(){
  measureViewport();
  const w=VIEW.w,h=VIEW.h,pr=renderPixelRatio;
  renderer.setPixelRatio(pr);renderer.setSize(w,h,true);
  const bw=renderer.domElement.width,bh=renderer.domElement.height; // whole device pixels
  camera.aspect=w/h;camera.fov=w<h?72:60;camera.updateProjectionMatrix();
  if(csm)csm.updateFrustums();
  if(composer){composer.setSize(bw,bh);fxaa.material.uniforms.resolution.value.set(1/bw,1/bh);} // composer's own ratio is 1
  if(reflRT)reflRT.setSize(Math.round(bw*0.5),Math.round(bh*0.5));
  const sc=bh/(2*Math.tan(camera.fov*D2R/2));[spray,foam,smoke,embers].forEach(p=>p.mat.uniforms.uScale.value=sc);}
function onViewportChange(){resize();placeNav();}
// Called every frame: a cheap look at the window size now and then, for the changes no event reported.
function checkViewport(){
  if(++VIEW.frames<VIEW.checkEveryFrames)return;
  VIEW.frames=0;
  if(innerWidth!==VIEW.innerW||innerHeight!==VIEW.innerH)onViewportChange();
}
addEventListener('resize',onViewportChange);
if(window.visualViewport)visualViewport.addEventListener('resize',onViewportChange);
// iOS reports the new size a little after the orientation change itself
addEventListener('orientationchange',()=>{onViewportChange();setTimeout(onViewportChange,150);setTimeout(onViewportChange,600);});
let last=performance.now(),acc=0;const FIXED=1/120;
const MAX_STEPS_PER_FRAME=16;   // a slow frame runs at most this many physics steps, then drops the backlog
const CRASH_RESULT_DELAY_S=1.8; // flying time between the crash and the result screen

// Switches for tests (sim.debug): with realtime off, real frames no longer advance the simulation and
// sim.debug.advance() is the only thing that does; with rendering off, nothing is drawn.
const loopControl={realtime:true,rendering:true};

// One fixed physics step while flying, announced to features. The pose before it is kept for drawing (render-pose.js).
function flyStep(){
  rememberPoseBeforeStep();
  physicsStep(FIXED);
  SIM.emit('physics',FIXED);
}

// Hands what the physics steps reported (take-off, touchdown, crash) to listeners.
function dispatchPhysicsEvents(){
  if(!events.length)return;
  const list=events;events=[];
  for(const ev of list){
    if(ev.type==='crash'&&mode==='fly')pendingCrash={reason:ev.reason,kt:Math.round(st.ias*1.944),t:CRASH_RESULT_DELAY_S};
    SIM.emit(ev.type,ev);
  }
}

// After a crash the wreck is left in view for a moment before the result screen comes up.
function tickPendingCrash(dt){
  if(!pendingCrash)return;
  pendingCrash.t-=dt;
  if(pendingCrash.t>0)return;
  const c=pendingCrash;pendingCrash=null;
  if(mode==='fly'&&st.crashed)crashTask(c.reason+'.',[['Airspeed at impact',c.kt+' kt']]);
}

// What a flying frame does after its physics steps: task logic, physics events, crash result.
function finishFlyFrame(dt){
  taskTime+=dt;
  if(activeTask&&activeTask.update&&!st.crashed){try{activeTask.update(ctx,dt);}catch(e){console.error(e);}}
  dispatchPhysicsEvents();
  tickPendingCrash(dt);
}

// A flying frame driven by the clock: as many fixed steps as the elapsed time holds.
function flyFrame(dt){
  recordRewindPoint();
  readInput(dt);acc+=dt;let n=0;
  while(acc>=FIXED&&n<MAX_STEPS_PER_FRAME){flyStep();acc-=FIXED;n++;}
  if(n>=MAX_STEPS_PER_FRAME)acc=0;
  setRenderPoseAlpha(acc/FIXED);
  finishFlyFrame(dt);
}

// A flying frame of exactly `steps` physics steps, independent of the clock (sim.debug.advance).
function flyFrameFixed(steps){
  const dt=steps*FIXED;
  recordRewindPoint();
  readInput(dt);
  for(let i=0;i<steps;i++)flyStep();
  setRenderPoseAlpha(1);
  finishFlyFrame(dt);
  SIM.emit('frame',dt);
  stepWorldMotion(dt);
}

// Advances the simulation by one real frame, whatever the mode. With Turbo (turbo.js) a flying real frame runs
// several simulation frames in a row, each exactly an ordinary one of dt (never a bigger step), as long as the CPU
// budget allows (runTurboFrames, turbo-model.js); the auto-off rules, checked on each one's `frame` event, and a
// release can stop it after any of them. Holding TURBO raises the rate with real time, once per real frame.
const turboFrameIo={
  now:()=>performance.now(),
  runFrame:dt=>simFrame(dt),
  keepGoing:()=>mode==='fly'&&!cinematicPlaying(), // a cinematic that starts pauses the flight at once (cinematic.js)
  rate:()=>turbo.rate,
  budgetMs:()=>turbo.budgetMs,
};
function updateSim(dt){
  // after a rewind the flight waits a moment, counting down: the flight does not move and features get frame(0)
  if(mode==='fly'&&holdAfterRewind(dt)){SIM.emit('frame',0);stepWorldMotion(dt);return;}
  if(mode!=='fly'){simFrame(dt);return;}
  // a cinematic (cinematic.js, the drop replay) takes the frame instead of the flight: nothing of the flight moves and
  // features get frame(0); when it ends the flight goes on with the next frame as if no time had passed (4.23)
  if(stepFlightOrCinematic(CINE,dt,cinematicIo)==='cinematic')SIM.emit('frame',0);
}
// One drawn frame of the flight: Turbo's hold steps, then its simulation frames (one at 1x).
function flyDrawnFrame(dt){
  turboHoldTick(dt);
  turboFramesRan(runTurboFrames(dt,turboFrameIo,TURBO_CFG),dt);
}
cinematicIo.fly=flyDrawnFrame;

// One simulation frame of dt, whatever the mode.
function simFrame(dt){
  if(mode==='fly'){
    flyFrame(dt);
  } else {
    forgetPreviousPose(); // outside flight the physics moves by whole frames: draw the state as it is
    if(mode==='menu'||mode==='result'||mode==='loading'){
      // idle bobbing while the menu is up
      if(!running&&!st.crashed&&mode!=='result'){const tmpT=st.throttle;st.throttle=0;physicsStep(Math.min(dt,1/60));st.throttle=tmpT;}
    }
  }
  if(mode==='result'&&st.crashed)physicsStep(dt);
  SIM.emit('frame',dt);
  stepWorldMotion(dt);
}

/* Everything on screen that moves by itself moves with SIMULATION time: it is stepped here, once per simulation
   frame with that frame's dt, after its `frame` event. Turbo runs N simulation frames per drawn frame, so the
   propeller, the clouds, the ripples, the shader clock (trees, strobes), the particles (spray, wake, smoke, embers)
   and the chase camera all go N times as fast together with the aircraft, the wind, the clock, the wildlife and the
   tasks (which follow `frame`). The chase camera in particular eases toward the aircraft by the same simulation time
   the aircraft flew, so the aircraft keeps its place and size on screen at any Turbo rate (4.21). The drawn frame
   (renderFrame) only shows the result. sim.debug.advance steps it as well. */
function stepWorldMotion(dt){
  updateRenderPose();
  plane.prop.rotation.z+=(st.crashed?0:st.rpm*95)*dt;
  U.uTime.value+=dt;driftClouds(dt);driftSeaRipples(SIM.env.sea,dt);
  driftSmokeWithWind();
  emitFireParticles();
  spray.update(dt);foam.update(dt);smoke.update(dt);embers.update(dt);
  stepChaseCamera(dt);
}

function frame(now){
  requestAnimationFrame(frame);
  const deltaMs=now-last;
  let dt=Math.min(0.1,deltaMs/1000);last=now;
  if(loopControl.realtime&&loopControl.rendering){adaptResolution(deltaMs);notePerfFrame(deltaMs);}
  checkViewport();
  if(loopControl.realtime)updateSim(dt);
  if(loopControl.rendering)renderFrame(dt);
}

// Copies sim.env into the renderer, once per frame and without allocating: the uniform block every material
// reads, the lights, the sea surface and (rarely, when the sky has changed enough) the environment map.
function applyEnv(dt){
  applyEnvUniforms(SIM.env);
  applyEnvLights(SIM.env.sky);
  applySea(SIM.env.sea,RENDER_POSE.time);
  updateEnvMap(dt);
}

// The water mesh is centred on the aircraft and moves with it continuously. Its vertices grow farther apart away from
// the centre, so snapping it to a grid (as it once did, every 40 m) re-sampled the swell at new points and made the
// waves in the distance jump by up to half a metre each time; gliding with the aircraft changes them by millimetres
// per frame. The shading is computed from world positions, so the pattern on the water stays put either way.
function followWithWater(pos){
  water.position.set(pos.x,0,pos.z);
  seaFloor.position.x=pos.x;seaFloor.position.z=pos.z;
}

// The aircraft's soft shadow on open water: cast along the direct light, fainter with height and with a weaker sun.
const BLOB_SHADOW={opacity:0.55,maxHeightM:140,minLightElevation:0.15,minDirectShare:0.01};
function updateBlobShadow(){
  const light=ENV_STATE.lightDir,pos=RENDER_POSE.pos;
  const reach=Math.max(0,pos.y)/Math.max(BLOB_SHADOW.minLightElevation,light.y);
  const bx=pos.x-light.x*reach,bz=pos.z-light.z*reach;
  const overWater=terrainHeight(bx,bz)<-0.6;
  const agl=pos.y-2.2;
  blob.visible=overWater&&agl<BLOB_SHADOW.maxHeightM&&ENV_STATE.directShare>BLOB_SHADOW.minDirectShare;
  if(!blob.visible)return;
  blob.position.set(bx,waveHeight(bx,bz,RENDER_POSE.time)+0.22,bz);
  blob.rotation.y=-st.heading*D2R;
  blob.material.opacity=BLOB_SHADOW.opacity*(1-smooth(4,BLOB_SHADOW.maxHeightM,agl))*ENV_STATE.directShare;
  const grow=1+agl*0.006,look=plane.model.scale; // the shadow is as wide and long as the aircraft drawn (4.5)
  blob.scale.set(grow*look.x,grow,grow*look.z);
}

// Fire smoke (task fires) drifts with the wind: with a wind sampler in sim.env.wind it is carried by the air at the
// aircraft, as the clouds are (sky.js; sim.env.wind itself is sampled at the aircraft only). With the core's still air
// (Wind Off) it keeps the slow drift toward the east-south-east it always had, exactly.
const SMOKE_DRIFT={stillAirMs:[3,2],spreadMs:1}; // still-air drift (x, z) at the mean of its spread; spread of the puffs around it
function windOnSmoke(){return SIM.env.wind!==SeaplaneApi.calmWind;}
function driftSmokeWithWind(){
  const windy=windOnSmoke();
  smoke.airX=windy?st.wind.x:0;
  smoke.airZ=windy?st.wind.z:0;
}
function emitFireSmoke(x,y,z){
  const vx=SMOKE_DRIFT.stillAirMs[0]+(Math.random()-0.5)*2*SMOKE_DRIFT.spreadMs;
  const vy=5+Math.random()*4;
  const vz=SMOKE_DRIFT.stillAirMs[1]+(Math.random()-0.5)*2*SMOKE_DRIFT.spreadMs;
  const windy=windOnSmoke();
  const dx=windy?st.wind.x-SMOKE_DRIFT.stillAirMs[0]:0,dz=windy?st.wind.z-SMOKE_DRIFT.stillAirMs[1]:0;
  smoke.emit(x,y,z,vx+dx,vy,vz+dz,14,90,13+Math.random()*6,0.18,0.17,0.16,0.55,0,0.05);
}

// Smoke and embers rising from the task fires: once per simulation frame (stepWorldMotion).
function emitFireParticles(){
  for(const f of fires){if(f.strength>0.01&&Math.random()<f.strength*1.4){const r=()=>(Math.random()-0.5)*30;
      emitFireSmoke(f.x+r(),f.y+6,f.z+r());
      if(Math.random()<0.6)embers.emit(f.x+r()*0.6,f.y+2,f.z+r()*0.6,(Math.random()-0.5)*3,6+Math.random()*8,(Math.random()-0.5)*3,1.2,0.4,1.5+Math.random(),1.0,0.45,0.1,0.9,-1,0.2);}}
}

// The aircraft and the camera as this drawn frame shows them (RENDER_POSE and the chase camera's eased place).
function placeViewForFrame(dt){
  updateRenderPose();
  plane.root.position.copy(RENDER_POSE.pos);plane.root.quaternion.copy(RENDER_POSE.q);
  updateCamera(dt);
  sky.position.copy(camera.position);
  camera.updateMatrixWorld();
}

// Moves the visuals to the simulation state (as interpolated for this frame: RENDER_POSE) and draws the scene. dt is
// real time: here it only paces work (terrain uploads, the HUD, the frame budget, the menu orbit); what moves with
// the world was stepped by simulation frames (stepWorldMotion).
function renderFrame(dt){
  if(warmUpPending())runWarmUp(); // models registered since the last frame (sim.world.warmUp)
  updateRenderPose();
  const pose=RENDER_POSE;
  // aircraft visuals
  plane.root.position.copy(pose.pos);plane.root.quaternion.copy(pose.q);
  const blur=clamp((st.rpm-0.3)/0.4,0,1);plane.disc.material.opacity=blur*0.9;plane.blades.forEach(b=>b.visible=blur<0.85);
  const fd=st.flapPos/2*32*D2R;plane.sFL.rotation.x=fd+ctrl.roll*12*D2R*0;plane.sFR.rotation.x=fd;
  plane.sAL.rotation.x=ctrl.roll*14*D2R;plane.sAR.rotation.x=-ctrl.roll*14*D2R;
  plane.elevP.rotation.x=-ctrl.pitch*20*D2R;plane.rudP.rotation.y=clamp(ctrl.yaw+(st.onWater?ctrl.roll*0.9:ctrl.roll*0.22),-1,1)*22*D2R;
  // world following
  if((chunkTick++%8)===0)updateChunks(st.pos);
  integrateArrivedChunks(CHUNK_ARRIVALS.frameBudgetMs);
  if(HM.dirty){HM.t+=dt;if(HM.t>0.25){HM.tex.needsUpdate=true;HM.dirty=false;HM.t=0;}}
  followWithWater(pose.pos);
  applyEnv(dt);
  for(const b of bobbers){const h=waveHeight(b.position.x,b.position.z,pose.time);b.position.y=h-0.1;b.rotation.x=Math.sin(pose.time*1.3+b.position.x)*0.08;b.rotation.z=Math.cos(pose.time*1.1+b.position.z)*0.08;}
  for(const f of fires)f.glow.material.opacity=(f.shown!=null?f.shown:f.strength)*(0.75+Math.random()*0.25); // shown: a replay's own (drop-replay-view.js)
  // strobes and beacon
  {const tt=U.uTime.value;const fl=(tt%1.3)<0.06||((tt%1.3)>0.16&&(tt%1.3)<0.2);plane.strobes.forEach(s=>{s.m.visible=fl;s.sp.scale.setScalar(fl?1.0:0.01);});
   const bc=Math.max(0,Math.sin(tt*5.5))**8;plane.beacon.sp.scale.setScalar(0.12+bc*0.6);plane.beacon.m.material.color.copy(plane.beacon.base).multiplyScalar(0.15+bc);}
  updateBlobShadow();
  placeViewForFrame(dt);
  placeSunLight(pose.pos);
  if(mode==='fly')updateHUD(dt);
  sfx.update();
  applyFrameBudget(dt);
  if(POST&&reflectionShown())renderReflection();
  renderer.shadowMap.needsUpdate=true;
  if(composer)composer.render(dt);else renderer.render(scene,camera);
  SIM.emit('render',dt);
}

/* ------------------------------- boot --------------------------------- */
resize();resetPlane(START.x,START.z,START.heading);updateFlapsUI();
(function boot(){
  const t0=performance.now();
  const stepB=()=>{integrateArrivedChunks(CHUNK_ARRIVALS.bootBudgetMs);const r=updateChunks(st.pos);const done=r.total-r.missing;$('loadbar').style.width=(done/r.total*100)+'%';
    if((r.missing>0||chunkArrivalsWaiting()>0||photoSheetsPending())&&performance.now()-t0<60000){setTimeout(stepB,120);return;}
    HM.tex.needsUpdate=true;
    try{renderer.compile(scene,camera);}catch(e){}
    runWarmUp();
    $('loading').hidden=true;openMenu(false);requestAnimationFrame(t=>{last=t;frame(t);});};
  stepB();
})();
