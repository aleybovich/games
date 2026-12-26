'use strict';
/* js/core/trim-model.js: elevator trim, pure logic (no DOM, no BABYLON, no sim; unit-tested in Node).
   The trim wheel sets where the elevator rests with the stick centred, i.e. the angle of attack the
   aircraft settles at hands-off, and so the speed it flies hands-off. Its position is -1 (full nose-down)
   .. 0 (take-off) .. +1 (full nose-up). Auto trim plays the pilot who trims off the stick pressure: while
   the pitch input is held steady, the wheel runs that way and takes over the input bit by bit, so the
   stick can go back to centre and the aircraft keeps flying the speed it was held at.
   Wired into the game by js/core/trim.js; the flight physics reads trimAlphaRad(). */

// The constants, with units. A function so that Node tests see them too (top-level const is not global there).
function defaultTrimConfig(){
  return {
    takeoffPosition:0,     // where every flight starts: the trim the original aircraft flew with (about 78 kt hands-off, flaps 15)
    noseUpAlphaRad:0.15,   // stick-neutral angle of attack added at full nose-up trim (hands-off about 61 kt clean, stall + 5 kt)
    noseDownAlphaRad:0.04, // ... taken away at full nose-down trim (hands-off about 110 kt clean, fast cruise)
    ratePerS:0.2,          // trim wheel speed, positions per second: neutral to a stop in 5 s
    autoMinInput:0.02,     // Auto: a pitch input smaller than this is "stick centred" and is not trimmed
    autoSteadyBand:0.04,   // Auto: the input counts as held while it stays this close to where the hold began
    autoHoldS:1.6,         // Auto: held this long before the wheel starts to run (quick inputs are never trimmed)
    autoSettledAlphaRad:0.015, // Auto: trims only while the angle of attack is this close to what the stick holds
                               // (the aircraft has settled; not in a zoom, a pull-up or the stall)
  };
}

// The trim's own state: the wheel position and what Auto remembers. Plain numbers (copied by the rewind).
function createTrimState(cfg){
  const c=cfg||defaultTrimConfig();
  return {position:c.takeoffPosition,absorbed:0,holdS:0,heldInput:0};
}

// Back to take-off trim, Auto's memory cleared.
function resetTrimState(state,cfg){
  const c=cfg||defaultTrimConfig();
  state.position=c.takeoffPosition;
  state.absorbed=0;
  state.holdS=0;
  state.heldInput=0;
}

// Angle of attack (rad) the trim adds to the stick-neutral angle of attack: + nose-up, - nose-down.
function trimAlphaRad(position,cfg){
  const c=cfg||defaultTrimConfig();
  return position>=0?position*c.noseUpAlphaRad:position*c.noseDownAlphaRad;
}

// Stick-neutral angle of attack per trim position at this position, rad per position (the slope of trimAlphaRad).
function trimAlphaSlope(position,direction,cfg){
  const c=cfg||defaultTrimConfig();
  const upSide=position>0||(position===0&&direction>0);
  return upSide?c.noseUpAlphaRad:c.noseDownAlphaRad;
}

function clampTrimPosition(position){
  return position<-1?-1:position>1?1:position;
}

// Manual: the wheel turned for dt seconds; direction +1 nose-up, -1 nose-down, 0 not at all.
function turnTrimWheel(state,direction,dt,cfg){
  const c=cfg||defaultTrimConfig();
  if(!direction)return state.position;
  state.position=clampTrimPosition(state.position+Math.sign(direction)*c.ratePerS*dt);
  return state.position;
}

// What Auto has taken over never exceeds the pilot's input and never points the other way: as the stick
// comes back toward centre, the share already trimmed out comes back with it.
function followStickBack(absorbed,input){
  if(input>0)return absorbed>input?input:absorbed>0?absorbed:0;
  if(input<0)return absorbed<input?input:absorbed<0?absorbed:0;
  return 0;
}

// Restarts the hold timer whenever the input leaves the band around where the hold began.
function trackHold(state,input,dt,cfg){
  if(Math.abs(input-state.heldInput)>cfg.autoSteadyBand){
    state.heldInput=input;
    state.holdS=0;
  } else {
    state.holdS+=dt;
  }
}

// The aircraft has settled on the stick: its angle of attack beyond the stick-neutral one is what the input the
// controls get holds. Not so in a manoeuvre (a zoom, a pull-up) or at the stall, and Auto then does not trim.
function settledOnStick(state,input,facts,cfg){
  const commandedRad=(input-state.absorbed)*facts.alphaPerInput;
  return Math.abs(facts.alphaBeyondNeutralRad-commandedRad)<=cfg.autoSettledAlphaRad;
}

// One step of Auto: runs the wheel toward the held input, at most at the wheel's rate and no further than
// the input not yet trimmed out. facts: see autoTrimStep. Returns how far the input moved (input units).
function runAutoWheel(state,input,dt,facts,cfg){
  const remaining=input-state.absorbed;
  if(remaining===0||!(facts.alphaPerInput>0))return 0;
  const direction=Math.sign(remaining);
  const slope=trimAlphaSlope(state.position,direction,cfg);
  const atStop=direction>0?state.position>=1:state.position<=-1;
  if(atStop)return 0;
  const wantedPositions=Math.abs(remaining)*facts.alphaPerInput/slope;
  const positions=Math.min(cfg.ratePerS*dt,wantedPositions);
  const before=state.position;
  state.position=clampTrimPosition(state.position+direction*positions);
  const moved=Math.abs(state.position-before)*slope/facts.alphaPerInput;
  state.absorbed+=direction*moved;
  return moved;
}

// Auto trim for one frame. input: the pilot's pitch input (-1..1). facts, from the flight physics:
//   canTrim               the aircraft is flying (not on the water, the take-off run or too slow)
//   alphaPerInput         rad of angle of attack one unit of steady pitch input holds
//   alphaBeyondNeutralRad the angle of attack now beyond the stick-neutral one, rad
// Returns the pitch input the controls get: the pilot's input less what the trim has taken over.
function autoTrimStep(state,input,dt,facts,cfg){
  const c=cfg||defaultTrimConfig();
  state.absorbed=followStickBack(state.absorbed,input);
  trackHold(state,input,dt,c);
  const held=state.holdS>=c.autoHoldS&&Math.abs(input)>=c.autoMinInput;
  if(facts.canTrim&&held&&settledOnStick(state,input,facts,c))runAutoWheel(state,input,dt,facts,c);
  return input-state.absorbed;
}

// Auto, back on the water at taxi speed: the wheel runs back to take-off trim at its own rate, as a pilot sets it
// before the next take-off. Nothing is taken over meanwhile.
function returnToTakeoffTrim(state,dt,cfg){
  const c=cfg||defaultTrimConfig();
  state.absorbed=0;
  state.holdS=0;
  const away=state.position-c.takeoffPosition;
  if(away===0)return state.position;
  const step=Math.min(Math.abs(away),c.ratePerS*dt);
  state.position-=Math.sign(away)*step;
  return state.position;
}

// Manual trim (or Auto switched off mid-flight): nothing is taken over; the controls get the input as it is.
function manualTrimStep(state,input){
  state.absorbed=0;
  state.holdS=0;
  state.heldInput=input;
  return input;
}
