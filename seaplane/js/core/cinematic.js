'use strict';
/* js/core/cinematic.js: the cinematic pause, sim.cinematic (ARCHITECTURE 4.23). A short scene played over a paused
   flight: the flight stops exactly where it is (no physics, no task update, no rewind recording, no wind, sea or
   mission clock: the main loop does not run it at all), the scene runs on a clock of its own in real seconds, takes
   the camera over, shows letterbox bars and a label, and any key, tap or click skips it. When it ends the flight
   goes on with the next drawn frame as if no time had passed: the same state, the same camera, the same particles.
   The logic is in cinematic-model.js; the main loop (main.js, updateSim) hands it the flight's frames through
   stepFlightOrCinematic; camera.js asks cinematicCamera() first. Used by the water bomber's drop replay
   (drop-replay-view.js); a feature may use it through sim.cinematic. */

const CINE_CFG=defaultCinematicConfig();
const CINE=createCinematic();
// The cinematic playing: its spec, whether it has begun drawing, the view it started from, and its handle.
const cine={spec:null,handle:null,started:false,from:{pos:[0,0,0],look:[0,0,0],up:[0,1,0]},cam:{px:0,py:0,pz:0,lx:0,ly:0,lz:0,ux:0,uy:1,uz:0}};
// The particle systems a cinematic may use: what the flight had in them is put back when it ends.
const CINE_PARTICLES=[spray,smoke,embers];
let cineSaved=null; // one saved copy per system, made the first time it is needed
const cineEl={root:$('cine'),label:$('cine-label'),cap:$('cine-cap'),mark:$('cine-mark'),text:$('cine-text'),layer:$('cine-layer')};
const CINE_SKIP_SWALLOW_MS=700; // after a tap skips, the overlay takes that touch's release too (no click lands under it)
const cineSkip={pointerId:null,timer:null};

/* ---- starting ---- */

/* spec: {
     durationS                  real seconds (CINE_CFG.minS .. maxS)
     label                      the small label in the top bar (default 'REPLAY')
     begin(from)                at its first frame: from = { pos, look, up } ([x, y, z] arrays), the view the player had
     update(clockS, dtS)        every frame: draw the scene at clockS; returns the seconds the scene moved (the
                                particles are stepped by that: slow motion), or nothing for dtS
     camera(clockS, out)        every drawn frame: fills out { px, py, pz, lx, ly, lz, ux, uy, uz } (where the camera is,
                                what it aims at, its up); returns false to leave the camera alone
     end(reason)                once: 'done', 'skip' or 'cancel' (a reset, a rewind or a new task took the flight)
   }
   Returns the handle { caption(mark, text), layer (an element for the scene's own marks), skip() }, or null when no
   cinematic can play now (not flying, or one is playing already). */
function playCinematic(spec){
  if(mode!=='fly'||CINE.active||!spec)return null;
  cine.spec=spec;cine.started=false;
  beginCinematic(CINE,spec.durationS,CINE_CFG);
  cine.handle={caption:showCinematicCaption,layer:cineEl.layer,skip:skipCinematic};
  SIM.emit('cinematic:start',{label:spec.label||'REPLAY',durationS:CINE.durationS});
  return cine.handle;
}

// Its first frame: the view as the player saw it last, the flight's particles put aside, the overlay up.
function startCinematicScene(){
  cine.started=true;
  captureCinematicFrom();
  saveFlightParticles();
  openCinematicOverlay(cine.spec.label||'REPLAY');
  callCinematic('begin',cine.from);
}

// The camera as last drawn: where it is, a point it aims at (far enough for a blend to swing smoothly) and its up.
function captureCinematicFrom(){
  const f=cine.from,p=camera.position;
  const fwd=_tmp.set(0,0,-1).applyQuaternion(camera.quaternion);
  const reach=120;
  f.pos[0]=p.x;f.pos[1]=p.y;f.pos[2]=p.z;
  f.look[0]=p.x+fwd.x*reach;f.look[1]=p.y+fwd.y*reach;f.look[2]=p.z+fwd.z*reach;
  const up=_tmp.set(0,1,0).applyQuaternion(camera.quaternion);
  f.up[0]=up.x;f.up[1]=up.y;f.up[2]=up.z;
}

const CINE_SMOKE_NEAR_M=70; // smoke this close to the cinematic's camera fades: it may fly through a column
function saveFlightParticles(){
  if(!cineSaved)cineSaved=CINE_PARTICLES.map(p=>p.savedParticles());
  CINE_PARTICLES.forEach((p,i)=>p.saveTo(cineSaved[i]));
  spray.clear();            // the falling water and the splash are the scene's to draw again
  smoke.cullOlderThan(0.5); // the faded top of a smoke column makes room for the scene's own
  smoke.mat.uniforms.uNear.value=CINE_SMOKE_NEAR_M;
}
function restoreFlightParticles(){
  CINE_PARTICLES.forEach((p,i)=>p.restoreFrom(cineSaved[i]));
  smoke.mat.uniforms.uNear.value=0;
}

/* ---- every frame (stepFlightOrCinematic in main.js) ---- */

const cinematicIo={
  fly:null, // set by main.js: one drawn frame of the flight
  show(clockS,dt){
    if(!cine.started)startCinematicScene();
    const moved=callCinematic('update',clockS,dt);
    const sceneDt=typeof moved==='number'&&moved>=0?moved:dt;
    spray.update(sceneDt);smoke.update(sceneDt);embers.update(sceneDt);
    showCinematicBars(clockS);
  },
  end(reason){
    const spec=cine.spec,started=cine.started;
    cine.spec=null;cine.handle=null;cine.started=false;
    if(started){restoreFlightParticles();closeCinematicOverlay(reason==='skip');}
    SIM.emit('cinematic:end',{reason});
    if(spec&&spec.end){try{spec.end(reason);}catch(err){console.error('[sim] cinematic end failed:',err);}}
  },
};

function callCinematic(name,a,b){
  const spec=cine.spec;
  if(!spec||typeof spec[name]!=='function')return undefined;
  try{return spec[name](a,b);}catch(err){console.error('[sim] cinematic '+name+' failed:',err);return undefined;}
}

/* Called by updateCamera (camera.js) every drawn frame: true when the cinematic placed the camera. */
function cinematicCamera(cam){
  if(!CINE.active||!cine.started||mode!=='fly')return false;
  const c=cine.cam;
  if(callCinematic('camera',CINE.clockS,c)===false)return false;
  cam.position.set(c.px,c.py,c.pz);
  cam.up.set(c.ux,c.uy,c.uz);
  cam.lookAt(c.lx,c.ly,c.lz);
  return true;
}

function cinematicPlaying(){return CINE.active;}

/* ---- ending ---- */

function skipCinematic(){return endCinematic(CINE,'skip',cinematicIo);}
function cancelCinematic(){return endCinematic(CINE,'cancel',cinematicIo);}

SIM.on('reset',cancelCinematic);
SIM.on('rewind',cancelCinematic);
SIM.on('task:start',cancelCinematic);
SIM.on('menu:open',cancelCinematic);

/* ---- the overlay: letterbox bars, the label, the caption ---- */

function openCinematicOverlay(label){
  clearTimeout(cineSkip.timer);cineSkip.pointerId=null;
  cineEl.label.textContent=label;
  cineEl.cap.hidden=true;cineEl.cap.className='cine-cap';
  cineEl.layer.textContent='';
  cineEl.root.classList.remove('closing');
  cineEl.root.style.setProperty('--cine-bars','0');
  cineEl.root.hidden=false;
  document.body.classList.add('cine-on');
}

// swallowTouch: the tap that skipped is still down; the overlay stays (invisible) to take its release.
function closeCinematicOverlay(swallowTouch){
  document.body.classList.remove('cine-on');
  cineEl.layer.textContent='';
  if(swallowTouch&&cineSkip.pointerId!==null){
    cineEl.root.classList.add('closing');
    cineSkip.timer=setTimeout(hideCinematicOverlay,CINE_SKIP_SWALLOW_MS);
    return;
  }
  hideCinematicOverlay();
}
function hideCinematicOverlay(){
  clearTimeout(cineSkip.timer);cineSkip.pointerId=null;
  cineEl.root.hidden=true;cineEl.root.classList.remove('closing');
}

function showCinematicBars(clockS){
  cineEl.root.style.setProperty('--cine-bars',cinematicBars(clockS,CINE.durationS,CINE_CFG).toFixed(3));
}

/* The big line in the bottom bar: mark 'ok' (a green tick), 'miss' (a red cross) or null, and the text. */
function showCinematicCaption(mark,text){
  cineEl.mark.textContent=mark==='miss'?'✗':mark==='ok'?'✓':'';
  cineEl.mark.hidden=!mark;
  cineEl.text.textContent=text||'';
  cineEl.cap.className='cine-cap '+(mark==='miss'?'miss':mark==='ok'?'ok':'');
  void cineEl.cap.offsetWidth; // restart the pop when a caption follows another
  cineEl.cap.classList.add('on');
  cineEl.cap.hidden=false;
}

/* ---- skipping: any key, a tap or a click ---- */

// Capture phase on the window: the key that skips does nothing else (no flaps, no menu, no Turbo). Held keys and
// their repeats pass, and so does every key's release, so the controls are as the player holds them afterwards.
addEventListener('keydown',e=>{
  if(!CINE.active||e.repeat)return;
  if(e.key==='Shift'||e.key==='Control'||e.key==='Alt'||e.key==='Meta'||e.ctrlKey||e.metaKey||e.altKey)return;
  e.preventDefault();e.stopImmediatePropagation();
  skipCinematic();
},true);
cineEl.root.addEventListener('pointerdown',e=>{
  e.preventDefault();
  if(cineEl.root.classList.contains('closing'))return;
  cineSkip.pointerId=e.pointerId;
  try{cineEl.root.setPointerCapture(e.pointerId);}catch(err){/* already gone: its release follows */}
  if(CINE.active)skipCinematic();else hideCinematicOverlay();
});
for(const type of ['pointerup','pointercancel']){
  cineEl.root.addEventListener(type,e=>{
    if(e.pointerId!==cineSkip.pointerId)return;
    cineSkip.pointerId=null;
    if(!CINE.active)hideCinematicOverlay();
  });
}
cineEl.root.addEventListener('contextmenu',e=>e.preventDefault());

/* ---- sim.cinematic ---- */
SIM.cinematic={
  play:playCinematic,
  active:cinematicPlaying,
  skip:skipCinematic,
  clock:()=>CINE.active?CINE.clockS:0,
  durationS:()=>CINE.active?CINE.durationS:0,
};
