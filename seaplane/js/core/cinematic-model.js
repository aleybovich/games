'use strict';
/* js/core/cinematic-model.js: the cinematic pause, pure logic (no DOM, no BABYLON, no sim; unit-tested in Node).
   A cinematic is a short scene played over a paused flight: the flight does not run at all while it plays (no
   physics, no task update, no rewind recording, no wind or mission clock), and it has a clock of its own in real
   seconds. When it ends, or is skipped, the flight takes the next drawn frame as if no time had passed.

   The main loop (main.js, updateSim) hands every drawn frame of the flight to stepFlightOrCinematic: while a
   cinematic is playing the frame goes to it (io.show), otherwise to the flight (io.fly). The wiring is
   js/core/cinematic.js (sim.cinematic, ARCHITECTURE 4.23). */

function defaultCinematicConfig(){
  return {
    minS:1,          // a cinematic lasts at least this long (s, real time) ...
    maxS:12,         // ... and at most this long
    barsInS:0.45,    // the letterbox bars slide in over this long at the start ...
    barsOutS:0.45,   // ... and out over this long before the end
  };
}

function createCinematic(){
  return {active:false,clockS:0,durationS:0,ended:null};
}

/* Starts a cinematic of durationS (clamped to the config's limits). */
function beginCinematic(c,durationS,cfg){
  const d=Number(durationS)||0;
  c.active=true;c.clockS=0;c.durationS=Math.min(cfg.maxS,Math.max(cfg.minS,d));c.ended=null;
  return c;
}

/* Ends a playing cinematic: reason 'done' (played to its end), 'skip' (the player skipped it) or 'cancel' (the flight
   was taken elsewhere: a reset, a rewind, the menu). io.end(reason) is called once. Returns false when none played. */
function endCinematic(c,reason,io){
  if(!c.active)return false;
  c.active=false;c.ended=reason;
  io.end(reason);
  return true;
}

/* One drawn frame of dt real seconds for a playing cinematic: its clock moves on, io.show(clockS, dt) draws it, and
   at its end io.end('done'). Returns true when the frame was the cinematic's (the flight must not run). */
function cinematicFrame(c,dt,io){
  if(!c.active)return false;
  const step=Math.max(0,Number(dt)||0);
  c.clockS=Math.min(c.durationS,c.clockS+step);
  io.show(c.clockS,step);
  if(c.clockS>=c.durationS)endCinematic(c,'done',io);
  return true;
}

/* The main loop's gate: a drawn frame of the flight either plays the cinematic or flies (io.fly(dt)). Returns
   'cinematic' or 'fly'. A cinematic that starts during io.fly takes the next frame, never the rest of this one. */
function stepFlightOrCinematic(c,dt,io){
  if(cinematicFrame(c,dt,io))return 'cinematic';
  io.fly(dt);
  return 'fly';
}

/* How far the letterbox bars are in (0 out .. 1 in) at clockS of a cinematic of durationS: smooth in and out. */
function cinematicBars(clockS,durationS,cfg){
  const easeIn=cinematicSmooth(clockS/cfg.barsInS);
  const easeOut=cinematicSmooth((durationS-clockS)/cfg.barsOutS);
  return Math.min(easeIn,easeOut);
}

/* 0 .. 1 with zero slope at both ends (smootherstep), x clamped to 0..1. */
function cinematicSmooth(x){
  const t=x<0?0:x>1?1:x;
  return t*t*t*(t*(t*6-15)+10);
}
