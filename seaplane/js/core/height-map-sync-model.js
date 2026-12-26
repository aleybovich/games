'use strict';
/* js/core/height-map-sync-model.js: when the water's height map goes to the GPU, pure logic (no DOM, no BABYLON, no sim;
   unit-tested in Node). Wired in by js/core/chunks.js.

   The water shader reads terrain heights (the water's depth, the shore foam, the wind shelter) from one texture that
   covers the chunks around the aircraft. The uniform uHM places it in the world (its origin). Two things change it:
   - a chunk joins: its 64 x 64 heights are written into the data;
   - the aircraft crosses into another chunk: the window moves, so every height is written again at its new place and
     the origin moves by one chunk (1000 m).
   Sending the texture costs a little, so joins are sent together, at most every everyS. A move is sent at once, and
   the origin with it: the origin and the texture are a pair and reach the shader in the same frame.
   (Before, the origin moved at once and the texture up to 0.25 s later. For those frames the water read every height
   one chunk away from where it is, and wherever that put land under open water the water was drawn as shore foam: a
   lake, or the whole view over water, flashed white each time the aircraft crossed a chunk border.) */

// The constants, with units. A function so that Node tests see them too (top-level const is not global there).
function defaultHeightMapSync(){
  return {everyS:0.25}; // joined chunks are sent at most this often
}

function createHeightMapSyncState(){
  return {dirty:false,moved:false,waitedS:0};
}

// A chunk's heights were written into the data.
function heightMapJoined(state){state.dirty=true;}
// The window moved: the data was written again around a new origin.
function heightMapMoved(state){state.dirty=true;state.moved=true;}
// The data and its origin were sent (by the frame loop, or at once by a caller that cannot wait).
function heightMapSent(state){state.dirty=false;state.moved=false;state.waitedS=0;}

// One drawn frame of dtS seconds. True when the texture, and the origin that goes with it, must be sent with this
// frame; the caller then sends both and calls heightMapSent.
function heightMapSendDue(state,dtS,cfg){
  if(!state.dirty)return false;
  if(state.moved)return true;
  state.waitedS+=dtS;
  return state.waitedS>cfg.everyS;
}
