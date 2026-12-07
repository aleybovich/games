'use strict';
/* js/core/session.js: the game picks up where the player left off (ARCHITECTURE 4.22). Saves the session (the last
   task, the camera, the map panel's size and, in free flight, the flight itself) every few seconds of flying, when
   the menu opens, when a task starts and when the page is hidden or closed; brings it back at the next visit; and
   the Settings tab's "Reset saved data" and "Reset settings". The logic is in session-model.js. */

const SESSION_CFG=defaultSessionConfig();
const SESSION_STORE_KEY='session';
const savedSession=readSession(SIM.store.get(SESSION_STORE_KEY,null),SESSION_CFG);
const session={
  pendingFlight:savedSession.task==='free'?savedSession.flight:null, // the free flight to continue, until a task starts
  lastSaveMs:0,
};

/* ---- bringing it back ---- */
// The camera view at once (the menu's orbit does not show it); the task and the map panel once the menu is up.
if(savedSession.camera!=null)camMode=savedSession.camera;
if(session.pendingFlight)selectedTask='free';

// The Work tab when the last thing flown was the work mode (its Start button says Continue work): once, as soon as
// both the menu is up and the features are in (either may come first at boot).
let lastTabPending=savedSession.task==='career';
function selectLastTab(){
  if(!lastTabPending||!SIM.features.ready||mode!=='menu')return;
  lastTabPending=false;
  if(!running&&SIM.service('career'))SIM.ui.selectMenuTab('career');
}
function restoreMapPanel(){if(savedSession.mapBig&&!MAP.big)toggleBigMap();}
SIM.on('features:ready',()=>{restoreMapPanel();selectLastTab();});
SIM.on('menu:open',selectLastTab);

// The Start button's text while a free flight can be continued (menu.js asks): 'Continue flight', or null.
function sessionStartLabel(){
  return !running&&startOffer(selectedTask,session.pendingFlight)==='continue'?'Continue flight':null;
}

// Free flight's start (tasks/free.js): the flight left off, if there is one to continue. Returns true when it did.
function resumeFreeFlight(ctx){
  const plan=resumeFlightPlan(session.pendingFlight,session.pendingFlight?terrainHeight(session.pendingFlight.x,session.pendingFlight.z):0,SESSION_CFG);
  session.pendingFlight=null;
  if(!plan)return false;
  if(plan.kind==='water'){ctx.placeOnWater({x:plan.x,z:plan.z},plan.headingRad);restoreFuel(plan.fuelKg);return true;}
  ctx.placeAirborne(new THREE.Vector3(plan.x,plan.y,plan.z),plan.headingRad,plan.airspeedMs);
  ctx.setThrottle(plan.throttle);
  st.flaps=plan.flaps;st.flapPos=plan.flaps;updateFlapsUI();
  trimState.position=clampTrimPosition(plan.trim);
  restoreFuel(plan.fuelKg);
  restoreEngineSwitch(plan.engineOn);
  return true;
}
// An aircraft put back in the air flies with its engine on (the aircraft feature starts it); one the pilot had
// switched off stays off.
function restoreEngineSwitch(engineOn){
  const systems=SIM.service('aircraft');
  if(engineOn===false&&systems&&systems.stopEngine)systems.stopEngine();
}
// After the reset that placing the aircraft is, the aircraft feature has filled the default fuel: put the saved back.
function restoreFuel(kg){
  const systems=SIM.service('aircraft');
  if(kg!=null&&systems&&systems.setFuel)systems.setFuel(kg);
}

/* ---- saving ---- */
// false only when the pilot has the engine switched off (a failure or an empty tank is not saved as off)
function engineSwitchedOn(){
  const systems=SIM.service('aircraft');
  const report=systems&&systems.engine?systems.engine():null;
  return !(report&&!report.running&&report.reason==='pilot');
}
function fuelAboard(){
  const systems=SIM.service('aircraft');
  return systems&&systems.level&&systems.level()!=='off'?SIM.aircraft.fuelKg:null;
}
function flyingFree(){
  return running&&activeTask&&activeTask.id==='free'&&!st.crashed&&(mode==='fly'||mode==='menu');
}
// The flight to save: this free flight, the one still waiting to be continued, or none.
function flightToSave(task){
  if(flyingFree())return captureFlight({x:st.pos.x,y:st.pos.y,z:st.pos.z,headingDeg:st.heading,airspeedMs:st.ias,
    onWater:st.onWater,throttle:st.throttle,flaps:st.flaps,trim:trimState.position,fuelKg:fuelAboard(),
    engineOn:engineSwitchedOn()});
  return task==='free'?session.pendingFlight:null;
}
function saveSession(){
  session.lastSaveMs=performance.now();
  const task=activeTask?activeTask.id:selectedTask;
  SIM.store.set(SESSION_STORE_KEY,sessionRecord({task,camera:camMode,mapBig:MAP.big,flight:flightToSave(task)}));
}
// Every few seconds of flying (real time, so Turbo does not make it save more often).
function saveNowAndThen(){
  if(mode!=='fly'||performance.now()-session.lastSaveMs<SESSION_CFG.saveEveryMs)return;
  saveSession();
}
SIM.on('frame',saveNowAndThen);
SIM.on('menu:open',saveSession);
SIM.on('task:start',()=>{session.pendingFlight=null;saveSession();});
SIM.on('crash',saveSession); // a crashed free flight is not continued: the next one starts at home
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')saveSession();});
addEventListener('pagehide',saveSession);

/* ---- Settings: reset saved data ---- */
const RESET_SCOPES={
  all:{ask:'Erase everything this game saved on this device: work and money, the logbook, cabins found, best times, where you left off and every setting? The game starts again fresh.',yes:'Erase all'},
  settings:{ask:'Put every setting back to its default? Your progress is kept. The game restarts.',yes:'Reset settings'},
};
// Removes the keys of the scope ('all' | 'settings'), stops every further write and loads the game again.
function resetSavedData(scope){
  const keys=keysToReset(SIM.store.keys(),scope);
  for(const key of keys)SIM.store.remove(key);
  SIM.store.lock();
  SIM.emit('session:reset',{scope,keys});
  location.reload();
  return keys;
}
function savedDataButton(text,onClick,className){
  const b=document.createElement('button');
  b.type='button';b.className=className||'btn';b.textContent=text;b.addEventListener('click',onClick);
  return b;
}
// The row at the foot of the Settings tab: two buttons, and in their place a question with Erase / Cancel.
function buildSavedDataRow(host){
  const row=document.createElement('div');row.className='row sd-row';
  const label=document.createElement('span');label.className='lab';label.textContent='Saved data';
  const ask=document.createElement('div');ask.className='sd-ask';ask.hidden=true;
  const question=document.createElement('p');question.className='sd-q';
  const confirm=savedDataButton('',()=>resetSavedData(ask.dataset.scope),'btn sd-yes');
  const cancel=savedDataButton('Cancel',()=>showChoice(false));
  ask.append(question,confirm,cancel);
  function showChoice(scope){
    ask.hidden=!scope;row.hidden=!!scope;
    if(!scope)return;
    ask.dataset.scope=scope;question.textContent=RESET_SCOPES[scope].ask;confirm.textContent=RESET_SCOPES[scope].yes;
    cancel.focus();
  }
  row.append(label,savedDataButton('Reset settings…',()=>showChoice('settings')),savedDataButton('Reset saved data…',()=>showChoice('all')));
  host.append(row,ask);
  SIM.on('menu:open',()=>showChoice(false)); // the question never waits in a menu opened later
}
buildSavedDataRow($('saved-data'));
