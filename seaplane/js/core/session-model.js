'use strict';
/* js/core/session-model.js: where the player left off, saved between visits, and what a reset clears. Pure logic
   (no DOM, no THREE, no sim; unit-tested in Node). Wired by js/core/session.js (ARCHITECTURE 4.22).
   The session record (store key `session`) holds the last task, the camera, the map panel's size and, in free
   flight, the flight itself: where the aircraft is, which way it points, how fast and high, the power, flaps, trim
   and fuel. A mission is not resumed mid-way: it starts again from its beginning. */

const SESSION_VERSION=1;

function defaultSessionConfig(){
  return {
    saveEveryMs:10000,     // a flight is saved this often (real time) while flying, besides pause, hide and close
    minClearanceM:60,      // a flight resumed in the air is never put lower than this above the ground or sea
    minAirspeedMs:33,      // ... nor slower than this (about 64 kt: clean, well clear of the stall)
    cameraModes:[0,2],     // the camera views there are (chase, wide)
    retiredCameraModes:{1:0}, // views removed, and what a saved one reads as: the cabin view (1) comes back as chase
  };
}

// Store keys that hold settings (every one a menu choice): Settings' own `set.<id>` (Text size is `set.textSize`),
// the three original settings under their old keys, Resolution (`res`), and the ?perf overlay switch. Everything
// else under the game's prefix is progress.
const SETTINGS_STORE_KEYS=['ctl','q','snd','res','perf'];
function isSettingsKey(key){
  return typeof key==='string'&&(key.indexOf('set.')===0||SETTINGS_STORE_KEYS.indexOf(key)>=0);
}

// The keys a reset removes: 'all' every one, 'settings' the settings only.
function keysToReset(keys,scope){
  const list=Array.isArray(keys)?keys:[];
  if(scope==='settings')return list.filter(isSettingsKey);
  return list.slice();
}

function finiteNumber(v){return typeof v==='number'&&isFinite(v);}
function wrapDeg(deg){return ((deg%360)+360)%360;}
function clampNumber(v,lo,hi,fallback){return finiteNumber(v)?Math.min(hi,Math.max(lo,v)):fallback;}

/* The flight as saved. facts: { x, y, z, headingDeg, airspeedMs, onWater, throttle, flaps, trim, fuelKg, engineOn }
   (fuelKg null: not known; engineOn false only when the pilot had the engine off, missing in older saves: on).
   On the water only the place and heading count: it is resumed at rest. */
function captureFlight(f){
  const base={x:f.x,z:f.z,headingDeg:wrapDeg(f.headingDeg),fuelKg:finiteNumber(f.fuelKg)?f.fuelKg:null};
  if(f.onWater)return Object.assign({kind:'water'},base);
  return Object.assign({kind:'air',y:f.y,airspeedMs:f.airspeedMs,throttle:clampNumber(f.throttle,0,1,0),
    flaps:Math.round(clampNumber(f.flaps,0,2,0)),trim:clampNumber(f.trim,-1,1,0),engineOn:f.engineOn!==false},base);
}

// A saved flight cleaned, or null when it cannot be used.
function validFlight(raw){
  if(!raw||typeof raw!=='object')return null;
  if(!finiteNumber(raw.x)||!finiteNumber(raw.z)||!finiteNumber(raw.headingDeg))return null;
  if(raw.kind==='water')return captureFlight({x:raw.x,z:raw.z,headingDeg:raw.headingDeg,onWater:true,fuelKg:raw.fuelKg});
  if(raw.kind!=='air'||!finiteNumber(raw.y)||!finiteNumber(raw.airspeedMs))return null;
  return captureFlight({x:raw.x,y:raw.y,z:raw.z,headingDeg:raw.headingDeg,airspeedMs:raw.airspeedMs,onWater:false,
    throttle:raw.throttle,flaps:raw.flaps,trim:raw.trim,fuelKg:raw.fuelKg,engineOn:raw.engineOn});
}

// A saved camera view: one there is, a removed one as what replaced it (an old cabin view as chase), else null.
function readCamera(camera,cfg){
  if(cfg.cameraModes.indexOf(camera)>=0)return camera;
  const retired=cfg.retiredCameraModes||{};
  return typeof camera==='number'&&Object.prototype.hasOwnProperty.call(retired,camera)?retired[camera]:null;
}

/* A saved session read back: { task, camera, mapBig, flight } with anything missing, damaged or from another
   version left at its default (null, false). Never throws. */
function readSession(raw,cfg){
  const empty={task:null,camera:null,mapBig:false,flight:null};
  if(!raw||typeof raw!=='object'||raw.v!==SESSION_VERSION)return empty;
  return {
    task:typeof raw.task==='string'&&raw.task?raw.task:null,
    camera:readCamera(raw.camera,cfg),
    mapBig:raw.mapBig===true,
    flight:validFlight(raw.flight),
  };
}

// The record to store: { v, task, camera, mapBig, flight }.
function sessionRecord(s){
  return {v:SESSION_VERSION,task:s.task||null,camera:s.camera==null?null:s.camera,mapBig:!!s.mapBig,flight:s.flight||null};
}

/* How to put a saved flight back: { kind: 'water', x, z, headingRad, fuelKg } or { kind: 'air', x, y, z, headingRad,
   airspeedMs, throttle, flaps, trim, fuelKg, engineOn }, level in the air; null when there is none. surfaceY: the ground (or
   the sea, 0) under it now. In the air it is never put lower than minClearanceM above that nor slower than
   minAirspeedMs. */
function resumeFlightPlan(flight,surfaceY,cfg){
  const f=validFlight(flight);
  if(!f)return null;
  const headingRad=f.headingDeg*Math.PI/180;
  if(f.kind==='water')return {kind:'water',x:f.x,z:f.z,headingRad,fuelKg:f.fuelKg};
  const floorY=Math.max(0,finiteNumber(surfaceY)?surfaceY:0)+cfg.minClearanceM;
  return {kind:'air',x:f.x,y:Math.max(f.y,floorY),z:f.z,headingRad,airspeedMs:Math.max(f.airspeedMs,cfg.minAirspeedMs),
    throttle:f.throttle,flaps:f.flaps,trim:f.trim,fuelKg:f.fuelKg,engineOn:f.engineOn};
}

// What the Start button offers for the selected task: 'continue' to fly on where the player left off.
function startOffer(selectedTask,pendingFlight){
  return selectedTask==='free'&&pendingFlight?'continue':'start';
}
