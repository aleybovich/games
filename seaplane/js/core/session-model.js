'use strict';
/* js/core/session-model.js: what the game remembers of the screen between visits (the camera view and the map
   panel's size), and what a reset clears. Pure logic (no DOM, no BABYLON, no sim; unit-tested in Node). Wired by
   js/core/session.js (ARCHITECTURE 4.22). The flight itself is the work game's journey, saved by the career feature
   (ARCHITECTURE 4.18): the game goes on where the journey stands. A record of an older version may also hold a
   `task` and a free flight's `flight`; both are ignored, so such a visitor comes back into the work game. */

const SESSION_VERSION=1;

function defaultSessionConfig(){
  return {
    saveEveryMs:10000,     // the session is saved this often (real time) while flying, besides pause, hide and close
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

// A saved camera view: one there is, a removed one as what replaced it (an old cabin view as chase), else null.
function readCamera(camera,cfg){
  if(cfg.cameraModes.indexOf(camera)>=0)return camera;
  const retired=cfg.retiredCameraModes||{};
  return typeof camera==='number'&&Object.prototype.hasOwnProperty.call(retired,camera)?retired[camera]:null;
}

/* A saved session read back: { camera, mapBig } with anything missing, damaged or from another version left at its
   default (null, false). Fields of older records (task, flight) are ignored. Never throws. */
function readSession(raw,cfg){
  const empty={camera:null,mapBig:false};
  if(!raw||typeof raw!=='object'||raw.v!==SESSION_VERSION)return empty;
  return {camera:readCamera(raw.camera,cfg),mapBig:raw.mapBig===true};
}

// The record to store: { v, camera, mapBig }.
function sessionRecord(s){
  return {v:SESSION_VERSION,camera:s.camera==null?null:s.camera,mapBig:!!s.mapBig};
}
