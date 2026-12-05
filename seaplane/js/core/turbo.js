'use strict';
/* js/core/turbo.js: Turbo, the time fast-forward (ARCHITECTURE 4.20). The Turbo setting, the TURBO button and
   its key, the auto-off rules checked on every simulation frame, and SIM.turbo. The logic is in turbo-model.js;
   the main loop (main.js, updateSim) asks turboFramesWanted() how many simulation frames to run per drawn frame. */

const TURBO_CFG=defaultTurboConfig();
const TURBO_KEY='KeyT';
const turbo={
  rate:1,          // simulation frames per drawn frame, as chosen (1: normal time)
  actual:1,        // measured: simulation frames per drawn frame, smoothed (TURBO_CFG.actualRateTauS)
  budgetMs:null,   // a fixed CPU budget per drawn frame (sim.debug.frame); null: a share of the frame time
  fuelLow:false,   // the aircraft feature said the fuel is low (aircraft:fuel-low) since the last reset
};
const turboFacts={crashed:false,inAir:false,engineOut:false,stall:false,fuelLow:false,aglM:0,aheadClearanceM:Infinity,aheadOverLand:false,targetDistM:Infinity,groundSpeedMs:0};
const turboAhead={clearanceM:Infinity,overLand:false};
const turboTarget={on:false,x:0,z:0}; // the navigation target shown (map:target), copied: the event's object is live

const turboSetting=SIM.ui.addSetting({id:'turbo',label:'Turbo',default:'on',
  options:[{value:'on',label:'On'},{value:'off',label:'Off'}],
  onChange:()=>{if(!turboEnabled())dropTurbo(null);showTurboButton();}});
function turboEnabled(){return turboSetting.get()!=='off';}

/* ---- the facts the auto-off rules look at ---- */
const TURBO_FLOAT_HEIGHT_M=2.2; // the aircraft's origin above the bottom of its floats (as the ALT read-out)
function aircraftEngineOut(){const e=SIM.aircraft.engine;return !!e&&e.running===false;}
function fuelIsLow(){
  const systems=SIM.service('aircraft');
  if(!systems||!systems.fuel)return turbo.fuelLow;
  const state=systems.fuel().state;
  return turbo.fuelLow||(state!=null&&state!=='ok');
}
function gatherTurboFacts(fuelLow){
  const f=turboFacts,p=st.pos;
  f.crashed=st.crashed;
  f.inAir=!st.onWater&&st.flying;
  f.engineOut=aircraftEngineOut();
  f.stall=st.stall;
  f.fuelLow=fuelLow;
  f.aglM=p.y-TURBO_FLOAT_HEIGHT_M-Math.max(0,terrainHeight(p.x,p.z));
  clearanceAhead(terrainHeight,p.x,p.y-TURBO_FLOAT_HEIGHT_M,p.z,st.vel.x,st.vel.y,st.vel.z,TURBO_CFG,turboAhead);
  f.aheadClearanceM=turboAhead.clearanceM;f.aheadOverLand=turboAhead.overLand;
  f.groundSpeedMs=Math.hypot(st.vel.x,st.vel.z);
  f.targetDistM=turboTarget.on?Math.hypot(turboTarget.x-p.x,turboTarget.z-p.z):Infinity;
  return f;
}
// Why Turbo may not run now, or null. fuelLow is asked of the aircraft feature only when engaging (it allocates).
function turboBlocked(engaging){
  if(mode!=='fly')return 'water';
  return turboBlockReason(gatherTurboFacts(engaging?fuelIsLow():turbo.fuelLow),TURBO_CFG);
}

/* ---- changing the rate ---- */
// Back to 1x. reason: a key of TURBO_OFF_NOTES for a note to the pilot, or null to drop silently.
function dropTurbo(reason){
  if(turbo.rate===1)return;
  turbo.rate=1;turbo.actual=1;
  if(reason)showToast(turboNote(reason,false)||String(reason)); // a reason of its own (SIM.turbo.off) is shown as given
  SIM.emit('turbo:changed',{rate:1,reason:reason||null});
  showTurboState();
}
// Sets the rate (one of TURBO_CFG.rates). Returns null when done, else the reason it may not run.
function setTurboRate(rate){
  const wanted=validTurboRate(rate,TURBO_CFG);
  if(wanted===1){dropTurbo(null);return null;}
  if(!turboEnabled())return 'off';
  const blocked=turboBlocked(true);
  if(blocked){dropTurbo(null);return blocked;}
  if(wanted===turbo.rate)return null;
  turbo.rate=wanted;turbo.actual=wanted; // shown as chosen; the measured rate falls only if the device cannot keep up
  SIM.emit('turbo:changed',{rate:wanted,reason:null});
  showTurboState();
  return null;
}
// The button and the T key: the next rate, or a note why Turbo cannot run.
function cycleTurbo(){
  if(mode!=='fly'||!turboEnabled())return;
  const blocked=setTurboRate(nextTurboRate(turbo.rate,TURBO_CFG));
  if(blocked&&blocked!=='off')showToast(turboNote(blocked,true));
}

/* ---- the main loop's side (main.js) ---- */
// May the drawn frame run another simulation frame? framesRun so far, taking elapsedMs; frameDtS: real frame time.
function turboFramesWanted(framesRun,elapsedMs,frameDtS){
  return turboWantsAnother(framesRun,turbo.rate,elapsedMs,frameDtS,TURBO_CFG,turbo.budgetMs);
}
// The drawn frame ran framesRun simulation frames: the measured rate follows.
function turboFramesRan(framesRun,frameDtS){
  turbo.actual=smoothTurboRate(turbo.actual,framesRun,frameDtS,TURBO_CFG);
}

// Checked after every simulation frame while Turbo runs: the first rule that holds drops it.
function checkTurboRules(){
  if(turbo.rate===1||mode!=='fly')return;
  const reason=turboBlocked(false);
  if(reason)dropTurbo(reason);
}
SIM.on('frame',checkTurboRules);

// Things that need the pilot's attention drop Turbo at once.
SIM.on('menu:open',()=>dropTurbo(null));
SIM.on('reset',()=>{turbo.fuelLow=false;dropTurbo(null);});
SIM.on('task:start',()=>dropTurbo(null));
SIM.on('task:end',()=>dropTurbo(null));
SIM.on('rewind',()=>dropTurbo(null));
SIM.on('crash',()=>dropTurbo('crash'));
SIM.on('touchdown',()=>dropTurbo('water'));
SIM.on('aircraft:fuel-low',()=>{turbo.fuelLow=true;dropTurbo('fuel');});
SIM.on('aircraft:engine',()=>{if(aircraftEngineOut())dropTurbo('engine');});
SIM.on('ui:banner',()=>dropTurbo('message'));
SIM.on('ui:action',()=>dropTurbo('action'));
SIM.on('map:target',t=>{turboTarget.on=!!t;if(t){turboTarget.x=t.x;turboTarget.z=t.z;}});

addEventListener('keydown',e=>{if(e.code===TURBO_KEY&&!e.repeat)cycleTurbo();});

/* ---- HUD: the TURBO button in the top-right row, which is also the indicator ---- */
const turboEl={button:$('b-turbo'),value:$('h-turbo'),label:$('h-turbo-l')};
const turboShown={value:'',label:'',on:null};
function showTurboButton(){turboEl.button.hidden=!turboEnabled();}
function showTurboState(){
  const label=turboLabel(turbo.rate,turbo.actual,TURBO_CFG);
  if(label.value!==turboShown.value){turboShown.value=label.value;turboEl.value.textContent=label.value;}
  if(label.label!==turboShown.label){turboShown.label=label.label;turboEl.label.textContent=label.label;}
  const on=turbo.rate>1;
  if(on!==turboShown.on){
    turboShown.on=on;
    turboEl.button.classList.toggle('on',on);
    turboEl.button.setAttribute('aria-pressed',String(on));
  }
}
let turboHudS=0;
// The measured rate changes smoothly: the read-out is refreshed a few times a second while Turbo runs.
SIM.on('render',dt=>{turboHudS+=dt;if(turboHudS<0.25)return;turboHudS=0;showTurboState();});
turboEl.button.addEventListener('click',cycleTurbo);
showTurboButton();
showTurboState();

/* ---- SIM.turbo ---- */
SIM.turbo={
  rate:()=>turbo.rate,
  actual:()=>turbo.actual,
  set:setTurboRate,
  cycle:cycleTurbo,
  off:reason=>dropTurbo(reason||null),
  blocked:()=>turboBlocked(true),
  enabled:turboEnabled,
  rates:TURBO_CFG.rates.slice(),
};
