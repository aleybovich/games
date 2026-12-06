'use strict';
/* js/core/rewind.js: "Rewind 30 s" (PLAN 1.6). The flight is recorded twice a second into a ring of preallocated
   snapshots (rewind-history.js); a rewind puts the aircraft, the controls, the task clock and the camera back as they
   were, lets registered feature states restore themselves (sim.addRewindState), and emits `rewind`. The task is not
   restarted: the mission goes on from there. Offered on the crash screen and in the pause menu (key R in both). */

const REWIND={
  recordEveryS:0.5, // simulation seconds between two snapshots
  depthS:40,        // how far back the history reaches: the 30 s offered plus a margin
  defaultS:30,      // what the buttons and the R key rewind by
  holdS:3,          // real seconds the flight waits after a rewind, counting down, before it goes on
  countBannerS:60,  // the countdown banner outlasts any slow frame rate: the end of the wait closes it
};
const REWIND_TIME_EPS_S=1e-6; // simulation time is a sum of 1/120 s steps: compare with a little slack

// Fields of the flight state copied as they are. Vectors, the quaternion and the touchdown and lift-off records
// are copied apart; crashed and crashReason are not recorded (snapshots are taken only before a crash).
const REWIND_ST_FIELDS=['throttle','rpm','flaps','flapPos','onWater','wet','airT','waterT','stall','alpha','beta',
  'touchVS','airTLast','ay','time','ias','vs','agl','bank','pitch','heading','maxG','g','gs','mass','flying'];
const REWIND_TOUCH_FIELDS=['x','z','vs','ias','gs','time','pitch','bank'];
const REWIND_LIFTOFF_FIELDS=['x','z','time'];
const REWIND_TRIM_FIELDS=['position','absorbed','holdS','heldInput']; // the elevator trim (trim-model.js)

// States that features keep for rewinding: { create, capture, restore } (sim.addRewindState).
const rewindParts=[];
// Every snapshot slot ever made, so that a state registered later can get its own slot in each.
const flightSlots=[];

function fieldsObject(names){
  const out={};
  for(let i=0;i<names.length;i++)out[names[i]]=0;
  return out;
}

function copyFields(names,from,to){
  for(let i=0;i<names.length;i++)to[names[i]]=from[names[i]];
}

function createFlightSlot(){
  const slot={
    st:fieldsObject(REWIND_ST_FIELDS),
    pos:new THREE.Vector3(),vel:new THREE.Vector3(),q:new THREE.Quaternion(),w:new THREE.Vector3(),wind:new THREE.Vector3(),
    touch:fieldsObject(REWIND_TOUCH_FIELDS),hasTouch:false,
    liftoff:fieldsObject(REWIND_LIFTOFF_FIELDS),hasLiftoff:false,
    ctrl:{pitch:0,roll:0,yaw:0},
    trim:createTrimState(),
    taskTime:0,
    camPos:new THREE.Vector3(),camLook:new THREE.Vector3(),camInit:false,
    parts:rewindParts.map(part=>part.create()), // one per registered state, in the same order
  };
  flightSlots.push(slot);
  return slot;
}

const flightHistory=createRewindHistory(Math.ceil(REWIND.depthS/REWIND.recordEveryS)+1,createFlightSlot);
let rewindCrashTimeS=0; // simulation time of the last crash: a rewind from a crash counts back from there
const rewindHold={leftS:0,shown:0};

/* ---- recording ---- */

function captureAircraft(slot){
  copyFields(REWIND_ST_FIELDS,st,slot.st);
  slot.pos.copy(st.pos);slot.vel.copy(st.vel);slot.q.copy(st.q);slot.w.copy(st.w);slot.wind.copy(st.wind);
  slot.hasTouch=!!st.lastTouch;
  if(st.lastTouch)copyFields(REWIND_TOUCH_FIELDS,st.lastTouch,slot.touch);
  slot.hasLiftoff=!!st.liftoff;
  if(st.liftoff)copyFields(REWIND_LIFTOFF_FIELDS,st.liftoff,slot.liftoff);
  slot.ctrl.pitch=ctrl.pitch;slot.ctrl.roll=ctrl.roll;slot.ctrl.yaw=ctrl.yaw;
  copyFields(REWIND_TRIM_FIELDS,trimState,slot.trim);
}

function captureView(slot){
  slot.taskTime=taskTime;
  slot.camPos.copy(camPos);slot.camLook.copy(camLook);slot.camInit=camInit;
}

function captureParts(slot){
  for(let i=0;i<rewindParts.length;i++){
    try{rewindParts[i].capture(slot.parts[i]);}catch(err){console.error('[sim] rewind state capture failed:',err);}
  }
}

// Called at the start of every flying frame: the state then is complete, the last frame's listeners included.
function recordRewindPoint(){
  if(mode!=='fly'||st.crashed)return;
  const n=flightHistory.size();
  if(n>0&&st.time-flightHistory.timeAt(n-1)<REWIND.recordEveryS-REWIND_TIME_EPS_S)return;
  const slot=flightHistory.push(st.time);
  captureAircraft(slot);
  captureView(slot);
  captureParts(slot);
}

/* ---- restoring ---- */

function restoreAircraft(slot){
  copyFields(REWIND_ST_FIELDS,slot.st,st);
  st.pos.copy(slot.pos);st.vel.copy(slot.vel);st.q.copy(slot.q);st.w.copy(slot.w);st.wind.copy(slot.wind);
  st.crashed=false;st.crashReason='';
  // fresh objects: listeners may have kept the ones of the flight that is being undone
  st.lastTouch=slot.hasTouch?Object.assign({},slot.touch):null;
  st.liftoff=slot.hasLiftoff?Object.assign({},slot.liftoff):null;
  ctrl.pitch=input.pitch=slot.ctrl.pitch;ctrl.roll=input.roll=slot.ctrl.roll;ctrl.yaw=input.yaw=slot.ctrl.yaw;
  copyFields(REWIND_TRIM_FIELDS,slot.trim,trimState);
  events=[];pendingCrash=null;acc=0;releaseFloatsFromGround();
}

// The cockpit and the scene follow the restored state: throttle lever, flaps button, no spray left from the crash.
function restoreCockpit(slot){
  setThrottle(st.throttle);updateFlapsUI();adoptEngineState();
  spray.clear();foam.clear();
  taskTime=slot.taskTime;
  camPos.copy(slot.camPos);camLook.copy(slot.camLook);camInit=slot.camInit;
  updateChunks(st.pos);
}

function restoreParts(slot){
  for(let i=0;i<rewindParts.length;i++){
    try{rewindParts[i].restore(slot.parts[i]);}catch(err){console.error('[sim] rewind state restore failed:',err);}
  }
}

// From the crash screen or the pause menu back into the cockpit.
function returnToFlight(){
  if(mode==='result')withdrawCrashResult();
  else if(mode==='menu')resume();
  recentreTilt();
}

/* ---- the countdown after a rewind ---- */

function showHoldCountdown(){
  const count=Math.ceil(rewindHold.leftS);
  if(count===rewindHold.shown)return;
  rewindHold.shown=count;
  SIM.ui.banner('Resuming in '+count+'…',{kind:'info',seconds:REWIND.countBannerS,onTap:endRewindHold});
}

function startRewindHold(){
  rewindHold.leftS=REWIND.holdS;
  rewindHold.shown=0;
  showHoldCountdown();
}

// The wait is over: the countdown banner goes and the flight goes on from a clean step.
function finishRewindHold(){
  rewindHold.leftS=0;
  acc=0;
  SIM.ui.banner(null);
}

// Ends the wait early (a tap on the countdown banner, sim.debug.advance); nothing to do when there is none.
function endRewindHold(){
  if(rewindHold.leftS>0)finishRewindHold();
}

// Called by the frame loop while flying: true while the flight still waits after a rewind (nothing moves).
function holdAfterRewind(dt){
  if(rewindHold.leftS<=0)return false;
  rewindHold.leftS-=dt;
  if(rewindHold.leftS<=0)finishRewindHold();
  else showHoldCountdown();
  return true;
}

/* ---- the public part: sim.rewind, sim.canRewind, sim.addRewindState ---- */

// A rewind is possible during a task with something recorded: flying, on the crash screen or paused.
function canRewind(){
  if(!activeTask||flightHistory.size()===0)return false;
  if(mode==='fly')return true;
  if(mode==='result')return crashResult!==null;
  return mode==='menu'&&running;
}

// Puts the flight back `seconds` (default 30) before the crash, or before now when there was none; as far back as
// the recording goes when the flight is shorter. Returns { fromTime, toTime, seconds, crashed }, or null.
function rewindFlight(seconds){
  if(!canRewind())return null;
  const back=seconds==null?REWIND.defaultS:Math.max(0,Number(seconds)||0);
  const crashed=st.crashed;
  const fromTime=crashed?rewindCrashTimeS:st.time;
  const index=flightHistory.indexAtOrBefore(fromTime-back);
  const slot=flightHistory.slotAt(index);
  const toTime=flightHistory.timeAt(index);
  flightHistory.dropAfter(index);
  restoreAircraft(slot);
  restoreCockpit(slot);
  restoreParts(slot);
  returnToFlight();
  startRewindHold();
  const info={fromTime,toTime,seconds:fromTime-toTime,crashed};
  SIM.emit('rewind',info);
  return info;
}

// part: { create() -> slot, capture(slot), restore(slot) }. Returns a function that removes it.
function addRewindState(part){
  if(!part||typeof part.create!=='function'||typeof part.capture!=='function'||typeof part.restore!=='function'){
    throw new TypeError('sim.addRewindState needs { create, capture, restore } functions');
  }
  rewindParts.push(part);
  for(const slot of flightSlots)slot.parts.push(part.create());
  flightHistory.clear(); // the snapshots taken so far have nothing of this state
  return function removeRewindState(){
    const index=rewindParts.indexOf(part);
    if(index<0)return;
    rewindParts.splice(index,1);
    for(const slot of flightSlots)slot.parts.splice(index,1);
  };
}

// A new start (task, reset, placement in the air) begins a new history.
function forgetFlightHistory(){
  flightHistory.clear();
  if(rewindHold.leftS>0)SIM.ui.banner(null);
  rewindHold.leftS=0;
}

/* ---- wiring ---- */

function rewindFromScreen(){
  rewindFlight(REWIND.defaultS);
}

SIM.on('reset',forgetFlightHistory);
SIM.on('task:start',forgetFlightHistory);
SIM.on('crash',info=>{rewindCrashTimeS=info.time;});
SIM.on('menu:open',()=>{$('b-rewind').hidden=!canRewind();});
$('r-rewind').onclick=rewindFromScreen;
$('b-rewind').onclick=rewindFromScreen;
addEventListener('keydown',e=>{
  if(e.code!=='KeyR'||e.repeat)return;
  if(mode==='result'||mode==='menu')rewindFromScreen();
});
