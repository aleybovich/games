'use strict';
/* js/core/trim.js: elevator trim in the cockpit (PLAN 1.7). The Trim setting (Auto / Manual), the trim wheel's
   keys and HUD buttons, the HUD indicator, and the hook through which the pilot's pitch input passes Auto trim.
   The logic is in trim-model.js; the flight physics reads trimState.position (through trimAlphaRad). */

const TRIM_CFG=defaultTrimConfig();
// When Auto may trim: in the air for a while (not on the take-off run or just after lift-off) and flying,
// not just hanging on the wing.
const TRIM_AUTO={
  minAirS:3,        // seconds since the floats left the water
  minSpeedMs:26,    // airspeed, m/s (about 50 kt: below every hands-off speed the trim can set)
  taxiBelowMs:8,    // back on the water and slower than this (taxiing, about 16 kt): Auto sets take-off trim again
};
const TRIM_KEYS={noseUp:'BracketRight',noseDown:'BracketLeft'}; // ] nose-up, [ nose-down (Manual)
const TRIM_HUD_STEPS=10; // the read-out shows the position in tenths: "▲ 3"

// The trim of the flight: wheel position and Auto's memory (createTrimState). Rewound with the flight.
const trimState=createTrimState(TRIM_CFG);
const trimButtons={held:0}; // the HUD button held down: +1 nose-up, -1 nose-down, 0 none

const trimSetting=SIM.ui.addSetting({id:'trim',label:'Trim',default:'auto',
  options:[{value:'auto',label:'Auto'},{value:'manual',label:'Manual'}],
  onChange:()=>{trimState.absorbed=0;showTrimControls();}});
function trimIsAuto(){return trimSetting.get()!=='manual';}

// Every reset (task start, placeAirborne, debug reset) starts with take-off trim.
SIM.on('reset',()=>{resetTrimState(trimState,TRIM_CFG);trimButtons.held=0;});

// The direction the pilot turns the wheel this frame (Manual): keys or the HUD buttons.
function manualTrimDirection(){
  const k=c=>keys[c]?1:0;
  return clamp(k(TRIM_KEYS.noseUp)-k(TRIM_KEYS.noseDown)+trimButtons.held,-1,1);
}

function autoTrimAllowed(){
  return !st.onWater&&!st.crashed&&st.airT>TRIM_AUTO.minAirS&&st.ias>=TRIM_AUTO.minSpeedMs;
}

const trimFacts={canTrim:false,alphaPerInput:0,alphaBeyondNeutralRad:0}; // what Auto needs from the physics
// Called by readInput once per frame with the pitch input of whoever flies; returns the input the controls
// get. flownByTask: a task's autopilot (the landing school instructor) flies and trims nothing.
function trimPitchInput(pitch,dt,flownByTask){
  if(!trimIsAuto()){
    turnTrimWheel(trimState,manualTrimDirection(),dt,TRIM_CFG);
    return manualTrimStep(trimState,pitch);
  }
  if(flownByTask)return manualTrimStep(trimState,pitch);
  if(st.onWater&&st.gs<TRIM_AUTO.taxiBelowMs){returnToTakeoffTrim(trimState,dt,TRIM_CFG);return pitch;}
  trimFacts.canTrim=autoTrimAllowed();
  trimFacts.alphaPerInput=pitchAlphaPerInput();
  trimFacts.alphaBeyondNeutralRad=alphaBeyondNeutralRad();
  return autoTrimStep(trimState,pitch,dt,trimFacts,TRIM_CFG);
}

/* ---- HUD: indicator in both modes, wheel buttons in Manual ---- */
const trimEl={box:$('trim'),up:$('b-trim-up'),down:$('b-trim-dn'),value:$('h-trim'),mark:$('trim-mark'),mode:$('trim-mode')};
const trimShown={text:'',markPct:NaN,auto:null};

function trimReadout(position){
  const steps=Math.round(position*TRIM_HUD_STEPS);
  if(steps===0)return 'T/O';
  return (steps>0?'▲ ':'▼ ')+Math.abs(steps);
}

function showTrimControls(){
  const auto=trimIsAuto();
  if(auto===trimShown.auto)return;
  trimShown.auto=auto;
  trimEl.up.hidden=auto;
  trimEl.down.hidden=auto;
  trimEl.mode.textContent=auto?'AUTO':'';
  trimEl.box.classList.toggle('auto',auto);
}

function updateTrimHud(){
  showTrimControls();
  const text=trimReadout(trimState.position);
  if(text!==trimShown.text){trimShown.text=text;trimEl.value.textContent=text;}
  const pct=Math.round((1-trimState.position)*50); // top of the bar is full nose-up
  if(pct!==trimShown.markPct){trimShown.markPct=pct;trimEl.mark.style.top=pct+'%';}
}
SIM.on('frame',updateTrimHud);

function holdTrimButton(el,direction){
  const release=e=>{if(trimButtons.held===direction)trimButtons.held=0;};
  el.addEventListener('pointerdown',e=>{e.preventDefault();trimButtons.held=direction;el.setPointerCapture(e.pointerId);});
  el.addEventListener('pointerup',release);
  el.addEventListener('pointercancel',release);
  el.addEventListener('lostpointercapture',release);
}
holdTrimButton(trimEl.up,1);
holdTrimButton(trimEl.down,-1);
