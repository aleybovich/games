'use strict';
/* js/core/flash-probe.js: a diagnostic for pictures that "flash" (a part of the screen, or all of it, turns white or
   blank for a moment and comes back). Off by default; nothing here runs and nothing is allocated while it is off.
   Switched on by the Flash log setting (the last row of the Settings) or by opening the game with ?flashlog=1
   (?flashlog=0 switches it off); remembered on this device.

   While it is on, after each drawn frame it reads the picture at a coarse grid (FLASH.cols x FLASH.rows pixels) and
   hands it to the detector (js/core/flash-probe-model.js). It also notes, frame by frame, what happened in the
   renderer and the game (the canvas resized, the pixel ratio or the frame budget's rung changed, the environment map
   was baked, terrain chunks joined, shader programs were compiled, a pass switched on or off, the WebGL context was
   lost), whether the renderer was in the state the main pass expects (render target, clear colour, clip planes,
   tone mapping, viewport: a pass that does not put back what it changed shows here even where the picture looks
   right), and whether a number that goes to a shader was not finite. On a hit it writes one line at the bottom of
   the screen and keeps the last FLASH_PROBE.keepHits in localStorage (ff.flashlog.hits): the time, how long, how
   much of the screen, and the events of those frames. The player reads that line out. */
const FLASH_PROBE={
  storeKey:'ff.flashlog',
  hitsKey:'ff.flashlog.hits',
  keepHits:8,
  everyFrames:1,     // the picture is read every this many drawn frames
  eventsKeptS:4,     // the events of the last seconds are kept, for the hit that is found a moment later
  leadS:0.35,        // events this long before a flash began still belong to it
  pointsChecked:300, // particles per system looked at for bad numbers, per frame
};
// How each value of the probe's snapshot shows when it changes (flashEventsBetween).
const FLASH_EVENT_LABELS={size:'change',ratio:'change',rung:'change',bake:'delta',chunks:'delta',prog:'delta',
  refl:'change',airShadow:'change',airRefl:'change',mode:'change',cam:'change',lost:'delta',restored:'delta',
  objects:'change',page:'change'};

let flashProbe=null;

function flashProbeWanted(){
  const flag=new URLSearchParams(location.search).get('flashlog');
  if(flag!==null)lsSet(FLASH_PROBE.storeKey,flag!=='0'&&flag!=='off'?'on':'off');
  return lsGet(FLASH_PROBE.storeKey,'off')==='on';
}

function createFlashProbe(){
  const cfg=defaultFlashConfig();
  const grid=document.createElement('canvas');grid.width=cfg.cols;grid.height=cfg.rows;
  const p={cfg,grid,g:grid.getContext('2d',{willReadFrequently:true}),tiles:flashTiles(cfg),detector:createFlashDetector(cfg),
    frames:0,lastMs:0,frameMs:0,seen:null,events:[],stateFaults:[],hits:[],
    clock:()=>performance.now()/1000, // tests put the simulation's time here
    onSample:null,                    // tests: (probe, frameStats) after each picture read
    expected:flashExpectedState(),line:document.createElement('div'),stops:[]};
  p.line.className='flash-log';p.line.textContent=flashProbeIntro();
  document.body.appendChild(p.line);
  p.stops.push(SIM.on('render',()=>flashProbeFrame(p)));
  const before=scene.onBeforeRender;
  scene.onBeforeRender=(r,s,cam,target)=>{before.call(scene,r,s,cam,target);flashCheckMainPass(p,cam,target);};
  p.stops.push(()=>{scene.onBeforeRender=before;});
  return p;
}
function removeFlashProbe(p){
  for(const stop of p.stops)stop();
  p.line.remove();
}
function setFlashProbe(on){
  lsSet(FLASH_PROBE.storeKey,on?'on':'off');
  if(on&&!flashProbe)flashProbe=createFlashProbe();
  if(!on&&flashProbe){removeFlashProbe(flashProbe);flashProbe=null;}
}

// "flash log on · Apple GPU · point 511 px · high 1.50": what the picture is drawn with, shown until the first hit.
function flashProbeIntro(){
  const gl=renderer.getContext(),info=gl.getExtension('WEBGL_debug_renderer_info');
  const gpu=info?String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)).slice(0,40):'gpu ?';
  const point=gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE);
  return 'flash log on · '+gpu+' · point '+(point?Math.round(point[1]):'?')+' px · '+settings.quality+' '+renderPixelRatio.toFixed(2);
}

/* ---- the renderer's state at the main pass ---- */
// What the main pass must find, taken when the probe starts (the game's own set-up).
function flashExpectedState(){
  const c=new THREE.Color();renderer.getClearColor(c);
  return {clear:c.getHex(),clearAlpha:renderer.getClearAlpha(),autoClear:renderer.autoClear,
    clip:renderer.clippingPlanes,encoding:renderer.outputEncoding,size:new THREE.Vector2(),viewport:new THREE.Vector4(),colour:c};
}
// Whether the main pass draws over the whole of its target: the canvas (the renderer's own viewport, CSS pixels) or
// the post-processing chain's buffer (the target's own viewport, device pixels), and no scissor on either.
function flashViewportWhole(expected,target){
  if(target)return !target.scissorTest&&target.viewport.x===0&&target.viewport.y===0&&target.viewport.z===target.width&&target.viewport.w===target.height;
  const v=renderer.getViewport(expected.viewport),size=renderer.getSize(expected.size);
  return !renderer.getScissorTest()&&v.x===0&&v.y===0&&v.z===size.x&&v.w===size.y;
}
// The faults of the renderer's state as the main pass of a frame begins: short words, pushed into `out`. With the
// post-processing chain the pass draws into one of its two buffers and three's RenderPass has switched autoClear off.
function flashStateFaults(expected,target,out){
  const mainTarget=composer?(target===composer.renderTarget1||target===composer.renderTarget2):target===null;
  if(!mainTarget)out.push('state:target');
  renderer.getClearColor(expected.colour);
  if(expected.colour.getHex()!==expected.clear||renderer.getClearAlpha()!==expected.clearAlpha)out.push('state:clear');
  if(renderer.autoClear!==(composer?false:expected.autoClear))out.push('state:autoClear');
  if(renderer.clippingPlanes!==expected.clip)out.push('state:clip');
  if(renderer.toneMapping!==rendererToneMapping())out.push('state:tone');
  if(renderer.outputEncoding!==expected.encoding)out.push('state:encoding');
  if(!flashViewportWhole(expected,target))out.push('state:viewport');
  return out;
}
// The faults of the renderer's state once the frame is drawn: what a pass changed and did not put back.
function flashEndFaults(expected,out){
  if(renderer.getRenderTarget()!==null)out.push('end:target');
  renderer.getClearColor(expected.colour);
  if(expected.colour.getHex()!==expected.clear||renderer.getClearAlpha()!==expected.clearAlpha)out.push('end:clear');
  if(renderer.autoClear!==expected.autoClear)out.push('end:autoClear');
  if(renderer.clippingPlanes!==expected.clip)out.push('end:clip');
  if(renderer.toneMapping!==rendererToneMapping())out.push('end:tone');
  if(renderer.outputEncoding!==expected.encoding)out.push('end:encoding');
  return out;
}
// Called by three.js as each render of the scene begins; only the main pass (the view camera, not the warm-up) counts.
function flashCheckMainPass(p,cam,target){
  if(cam!==camera||(WARM_UP.target&&target===WARM_UP.target))return;
  flashStateFaults(p.expected,target,p.stateFaults);
}

/* ---- numbers that go to the shaders ---- */
function flashParticlesFinite(system){
  const n=Math.min(system.n,FLASH_PROBE.pointsChecked);
  return allFinite(system.pos.subarray(0,n*3))&&allFinite(system.size.subarray(0,n))&&allFinite(system.alpha.subarray(0,n));
}
// Names of the inputs that hold a number that is not finite, pushed into `out` as "nan:name".
function flashBadNumbers(out){
  const u=waterUniforms,pose=RENDER_POSE;
  const checks=[['camera',camera.matrixWorld.elements],['projection',camera.projectionMatrix.elements],['env',ENV_BLOCK],
    ['pose',[pose.pos.x,pose.pos.y,pose.pos.z,pose.q.x,pose.q.y,pose.q.z,pose.q.w,pose.time]],
    ['uTexMat',u.uTexMat.value.elements],['uAirShadowMat',u.uAirShadowMat.value.elements],
    ['uAirShadow',u.uAirShadow.value.toArray()],['uAirCentre',u.uAirCentre.value.toArray()],['uAirLight',u.uAirLight.value.toArray()],
    ['uAirLand',u.uAirLand.value.toArray()],['uShadeDepth',[u.uShadeDepth.value]],['uHM',u.uHM.value.toArray()],
    ['sea',[...u.uSea.value.toArray(),...u.uSeaWind.value.toArray(),u.uSeaTime.value,u.uSwellScale.value,U.uTime.value]]];
  for(const [name,values] of checks)if(!allFinite(values))out.push('nan:'+name);
  if(!flashParticlesFinite(spray))out.push('nan:spray');
  if(!flashParticlesFinite(foam))out.push('nan:foam');
  return out;
}

/* ---- one frame ---- */
// The renderer and the game as this frame was drawn: what flashEventsBetween compares from frame to frame.
function flashSnapshot(){
  return {size:canvas.width+'x'+canvas.height,ratio:renderPixelRatio.toFixed(2),rung:frameBudget.state.level,
    bake:ENV_MAP.rebuilds,chunks:CHUNK_ARRIVALS.joined,prog:renderer.info.programs.length,
    refl:POST&&reflectionShown()?1:0,airShadow:AIR_SHADOW.drawn?1:0,airRefl:waterUniforms.uAirRefl.value>0?1:0,
    mode,cam:camMode,lost:CONTEXT_LOSS.lost,restored:CONTEXT_LOSS.restored,objects:scene.children.length,page:document.visibilityState};
}
// The events of this frame: what changed since the last one, state faults at the main pass, bad numbers.
function flashFrameEvents(p){
  const now=flashSnapshot(),out=p.seen?flashEventsBetween(p.seen,now,FLASH_EVENT_LABELS):[];
  p.seen=now;
  for(const fault of p.stateFaults)if(!out.includes(fault))out.push(fault);
  p.stateFaults.length=0;
  flashEndFaults(p.expected,out);
  flashBadNumbers(out);
  if(renderer.getContext().isContextLost())out.push('context lost');
  return out;
}
// The picture of this frame at the grid. In the same task as the draw: the drawing buffer still holds it.
function flashReadPicture(p){
  p.g.drawImage(canvas,0,0,p.cfg.cols,p.cfg.rows);
  return flashGridStats(p.g.getImageData(0,0,p.cfg.cols,p.cfg.rows).data,p.cfg,p.tiles);
}
// The game as it was when a flash was found: for the record (localStorage, tests).
function flashGameState(p){
  const h=st.pos.y-Math.max(terrainHeight(st.pos.x,st.pos.z),0);
  return {x:Math.round(st.pos.x),z:Math.round(st.pos.z),heightM:Math.round(h),kt:Math.round(st.ias*1.944),onWater:!!st.onWater,
    mode,cam:camMode,sunDeg:Math.round(Math.asin(clamp(ENV_STATE.sunDir.y,-1,1))/D2R),rung:frameBudget.state.level,
    ratio:+renderPixelRatio.toFixed(2),frameMs:Math.round(p.frameMs),spray:spray.n,foam:foam.n,quality:settings.quality};
}
function flashEventsOf(p,hit){
  const out=[];
  for(const e of p.events){
    if(e.t<hit.startT-FLASH_PROBE.leadS||e.t>hit.endT)continue;
    for(const tag of e.tags)if(!out.includes(tag))out.push(tag);
  }
  return out;
}
function flashStateLine(s){
  return s.heightM+' m '+s.kt+' kt'+(s.onWater?' water':'')+' cam'+s.cam+' sun '+s.sunDeg+'° rung '+s.rung
    +' '+s.frameMs+' ms spray '+s.spray+' foam '+s.foam;
}
function flashRecordHit(p,hit){
  const events=flashEventsOf(p,hit),state=flashGameState(p);
  const line=flashHitLine(p.cfg,hit,new Date().toTimeString().slice(0,8),events);
  const record={line,state,events,hit};
  p.hits.push(record);
  p.line.textContent='#'+p.hits.length+' '+line+'\n'+flashStateLine(state);
  const kept=lsGet(FLASH_PROBE.hitsKey,[]);
  lsSet(FLASH_PROBE.hitsKey,(Array.isArray(kept)?kept:[]).concat([line+' | '+flashStateLine(state)]).slice(-FLASH_PROBE.keepHits));
  return record;
}
// After each drawn frame.
function flashProbeFrame(p){
  const t=p.clock(),ms=performance.now();
  p.frameMs=p.lastMs?ms-p.lastMs:0;p.lastMs=ms;
  const tags=flashFrameEvents(p);
  if(tags.length)p.events.push({t,tags});
  while(p.events.length&&p.events[0].t<t-FLASH_PROBE.eventsKeptS)p.events.shift();
  if(++p.frames%FLASH_PROBE.everyFrames!==0)return;
  const tiles=flashReadPicture(p);
  const hit=flashDetectorStep(p.detector,t,tiles);
  const record=hit?flashRecordHit(p,hit):null;
  if(p.onSample)p.onSample(p,tiles,tags,record);
}

if(flashProbeWanted())flashProbe=createFlashProbe();
// The row is made once every feature has made its own, so that it is the last row of the Settings tab. It shows what
// ?flashlog set.
SIM.on('features:ready',()=>{
  SIM.ui.addSetting({id:'flashlog',label:'Flash log',storeKey:'flashlog',default:'off',
    options:[{value:'off',label:'Off'},{value:'on',label:'On'}],onChange:v=>setFlashProbe(v==='on')});
});
