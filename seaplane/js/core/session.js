'use strict';
/* js/core/session.js: the screen comes back as the player left it (ARCHITECTURE 4.22). Saves the session (the camera
   view and the map panel's size) every few seconds of flying, when the menu opens, when a task starts and when the
   page is hidden or closed; brings it back at the next visit; and the Settings tab's "Reset saved data" and "Reset
   settings". The flight itself (where the aircraft is, its job, its money) is the work game's journey: the career
   feature saves it and puts the aircraft back (ARCHITECTURE 4.18). The logic is in session-model.js. */

const SESSION_CFG=defaultSessionConfig();
const SESSION_STORE_KEY='session';
const savedSession=readSession(SIM.store.get(SESSION_STORE_KEY,null),SESSION_CFG);
let sessionSavedMs=0;

/* ---- bringing it back ---- */
// The camera view at once (the menu's orbit does not show it); the map panel once the features are in.
if(savedSession.camera!=null)camMode=savedSession.camera;
function restoreMapPanel(){if(savedSession.mapBig&&!MAP.big)toggleBigMap();}
SIM.on('features:ready',restoreMapPanel);

/* ---- saving ---- */
function saveSession(){
  sessionSavedMs=performance.now();
  SIM.store.set(SESSION_STORE_KEY,sessionRecord({camera:camMode,mapBig:MAP.big}));
}
// Every few seconds of flying (real time, so Turbo does not make it save more often).
function saveNowAndThen(){
  if(mode!=='fly'||performance.now()-sessionSavedMs<SESSION_CFG.saveEveryMs)return;
  saveSession();
}
SIM.on('frame',saveNowAndThen);
SIM.on('menu:open',saveSession);
SIM.on('task:start',saveSession);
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
// The row at the foot of the Settings tab: the features' buttons (sim.ui.addSavedDataButton fills #sd-actions), the two
// reset buttons, and in their place a question with Erase / Cancel.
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
  row.append(label,$('sd-actions'),savedDataButton('Reset settings…',()=>showChoice('settings')),savedDataButton('Reset saved data…',()=>showChoice('all')));
  host.append(row,ask);
  SIM.on('menu:open',()=>showChoice(false)); // the question never waits in a menu opened later
}
buildSavedDataRow($('saved-data'));
