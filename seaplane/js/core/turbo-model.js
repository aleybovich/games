'use strict';
/* js/core/turbo-model.js: Turbo, the time fast-forward. Pure logic (no DOM, no THREE, no sim; unit-tested in Node).
   Turbo runs several ordinary simulation frames for every frame drawn: the aircraft flies at its real speed,
   only more of the flight passes per real second. Each of those frames is exactly a 1x frame (same input,
   same fixed physics steps, same task update, same events), so physics is unchanged step for step.
   This file decides how many frames to run (the rate and the CPU budget), when Turbo must drop back to 1x
   (the auto-off rules), and what the HUD says. Wired into the game by js/core/turbo.js and main.js. */

// The constants, with units. A function so that Node tests see them too (top-level const is not global there).
function defaultTurboConfig(){
  return {
    rates:[1,2,4,8],         // what the TURBO button cycles through: simulation frames per drawn frame
    lowAglM:91.44,           // below 300 ft above the ground or water under the aircraft: off
    aheadTimesS:[4,8,12,16,20], // look-ahead along the flight path: predicted points this many sim seconds ahead
    aheadClearanceM:91.44,   // ... any of them less than 300 ft above the ground or water: off
    targetNearM:1000,        // the navigation target within 1 km ...
    targetNearS:60,          // ... or within a minute at the present ground speed: off
    budgetShare:0.4,         // the extra frames may take at most this share of the real frame time ...
    minBudgetMs:4,           // ... but at least this much (ms), so a fast frame still gets its extra frames
    actualRateTauS:0.6,      // the measured rate on the HUD is smoothed over about this long (real seconds)
    cappedShare:0.9,         // the HUD shows the measured rate when it is below this share of the one chosen
  };
}

// Why Turbo cannot run, most urgent first. Each has a note for the pilot when Turbo drops back to 1x, and one
// for a press of the button that cannot engage it.
const TURBO_REASONS=['crash','water','engine','stall','fuel','low','terrain','descent','target'];
const TURBO_OFF_NOTES={
  crash:'Turbo off: crashed',water:'Turbo off: on the water',engine:'Turbo off: engine failure',stall:'Turbo off: stall warning',
  fuel:'Turbo off: low fuel',low:'Turbo off: below 300 ft',terrain:'Turbo off: terrain ahead',descent:'Turbo off: descending low',
  target:'Turbo off: approaching target',message:'Turbo off: new message',action:'Turbo off: action ready',
};
const TURBO_REFUSE_NOTES={
  crash:'Turbo: not after a crash',water:'Turbo works in the air only',engine:'Turbo: not with the engine out',stall:'Turbo: not in a stall',
  fuel:'Turbo: not on low fuel',low:'Turbo: climb above 300 ft first',terrain:'Turbo: terrain ahead',descent:'Turbo: descending low',
  target:'Turbo: too close to the target',
};
function turboNote(reason,engaging){
  const notes=engaging?TURBO_REFUSE_NOTES:TURBO_OFF_NOTES;
  return notes[reason]||'';
}

// The rate after this one on the button: 1 -> 2 -> 4 -> 8 -> 1. A rate not on the list goes back to 1.
function nextTurboRate(rate,cfg){
  const rates=cfg.rates;
  const i=rates.indexOf(rate);
  return i<0||i===rates.length-1?rates[0]:rates[i+1];
}

// A rate as asked for (a number, anything) made one of the configured rates: the largest at or below it, at least 1.
function validTurboRate(rate,cfg){
  const rates=cfg.rates;
  let best=rates[0];
  for(const r of rates)if(Number(rate)>=r)best=r;
  return best;
}

/* Look-ahead: the least height above the ground (or the sea, at 0) along the straight flight path, at the
   configured times ahead. heightAt(x, z) is the terrain height (negative under water). Writes into `out`
   { clearanceM, overLand } and returns it; allocates nothing. Positions in m, velocity in m/s. */
function clearanceAhead(heightAt,x,y,z,vx,vy,vz,cfg,out){
  out.clearanceM=Infinity;out.overLand=false;
  for(const t of cfg.aheadTimesS){
    const px=x+vx*t,pz=z+vz*t;
    const ground=heightAt(px,pz);
    const clearance=y+vy*t-Math.max(0,ground);
    if(clearance<out.clearanceM){out.clearanceM=clearance;out.overLand=ground>0;}
  }
  return out;
}

/* The auto-off rules. facts: { crashed, inAir, engineOut, stall, fuelLow, aglM, aheadClearanceM, aheadOverLand,
   targetDistM (Infinity: no target), groundSpeedMs }. Returns the most urgent reason from TURBO_REASONS, or null
   when Turbo may run. */
function turboBlockReason(f,cfg){
  if(f.crashed)return 'crash';
  if(!f.inAir)return 'water';
  if(f.engineOut)return 'engine';
  if(f.stall)return 'stall';
  if(f.fuelLow)return 'fuel';
  if(f.aglM<cfg.lowAglM)return 'low';
  if(f.aheadClearanceM<cfg.aheadClearanceM)return f.aheadOverLand?'terrain':'descent';
  if(targetIsNear(f.targetDistM,f.groundSpeedMs,cfg))return 'target';
  return null;
}

// Within targetNearM, or reached within targetNearS at the present ground speed.
function targetIsNear(distM,groundSpeedMs,cfg){
  if(!(distM<Infinity))return false;
  if(distM<cfg.targetNearM)return true;
  return groundSpeedMs>0&&distM/groundSpeedMs<cfg.targetNearS;
}

/* The CPU budget. After `framesRun` simulation frames of this drawn frame took `elapsedMs` in all: may one more
   run? Never beyond the rate; otherwise only when it is expected to finish inside the budget, a share of the real
   frame time `frameDtS` (so a slow phone gets fewer frames per drawn frame, and the game runs slower than the
   chosen rate rather than freezing). budgetMs (optional) replaces the computed budget. */
function turboWantsAnother(framesRun,rate,elapsedMs,frameDtS,cfg,budgetMs){
  if(framesRun>=rate)return false;
  if(framesRun<1)return true;
  const budget=budgetMs!=null?budgetMs:Math.max(cfg.minBudgetMs,cfg.budgetShare*frameDtS*1000);
  const perFrameMs=elapsedMs/framesRun;
  return elapsedMs+perFrameMs<budget;
}

// The measured rate (simulation frames per drawn frame), smoothed over actualRateTauS of real time.
function smoothTurboRate(previous,framesRun,frameDtS,cfg){
  const k=1-Math.exp(-Math.max(0,frameDtS)/cfg.actualRateTauS);
  return previous+(framesRun-previous)*k;
}

/* What the TURBO button shows: { label, value }. Normally 'TURBO' over the rate chosen ('4×'); when the device cannot
   keep up, the rate chosen moves up into the label and the value is the rate measured: 'TURBO 4×' over '2.6×'. */
function turboLabel(rate,actual,cfg){
  const chosen=rate+'×';
  if(rate<=1||actual>=rate*cfg.cappedShare)return {label:'TURBO',value:chosen};
  return {label:'TURBO '+chosen,value:(Math.round(actual*10)/10).toFixed(1)+'×'};
}
