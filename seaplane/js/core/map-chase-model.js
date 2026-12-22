'use strict';
/* js/core/map-chase-model.js: the other aircraft on the nav map and the chase, pure logic (no DOM, no THREE, no sim;
   unit-tested in Node). Where an aircraft's mark is on the map (on its place, or a tick on the rim when it is off the
   map), which mark a tap picks, and the words: the two lines in the map panel and the note when a chase ends by
   itself. The list of aircraft and the chase itself: js/api/map-aircraft.js. Drawn and wired by js/core/map-chase.js.
   Needs js/core/map-view-model.js (clipMapSegmentBox, mapEdgePointBox, the formats). */

// The constants, with units. A function so that Node tests see them too (top-level const is not global there).
function defaultMapChaseConfig(){
  return {
    hitRadiusPx:22,   // a tap this near an aircraft's mark (CSS px) picks it: a target 44 px across for a finger
    rimPx:10,         // the tick of an aircraft off the map is this far inside the map's edge (CSS px), as the target's arrow
    floatDepthM:2.2,  // an aircraft's height is counted from its floats, as the HUD's ALT
    altStepFt:10,     // the height told is rounded to this (ft)
  };
}

/* Where the mark of an aircraft at (px, py) is on a map `width` by `height` (all in the same pixels), `rim` inside
   its edge: its own place when that is on the map, else on the rim, where the line from the own aircraft (planeX,
   planeY) to it leaves the map (from the map's middle when the own aircraft is off the map too). out: [x, y, onRim
   (0 | 1), angle (rad, canvas: the way to it from where the line began)]. */
const MAP_SPOT_SEG=[0,0,0,0],MAP_SPOT_Q=[0,0];
function mapAircraftSpot(px,py,planeX,planeY,width,height,rim,out){
  const x1=width-rim,y1=height-rim;
  if(px>=rim&&px<=x1&&py>=rim&&py<=y1){out[0]=px;out[1]=py;out[2]=0;out[3]=0;return out;}
  if(clipMapSegmentBox(planeX,planeY,px,py,rim,rim,x1,y1,MAP_SPOT_SEG)){
    out[0]=MAP_SPOT_SEG[2];out[1]=MAP_SPOT_SEG[3];out[3]=Math.atan2(py-planeY,px-planeX);
  }else{
    mapEdgePointBox(width/2,height/2,px,py,rim,rim,x1,y1,MAP_SPOT_Q);
    out[0]=MAP_SPOT_Q[0];out[1]=MAP_SPOT_Q[1];out[3]=Math.atan2(py-height/2,px-width/2);
  }
  out[2]=1;
  return out;
}

/* The mark a tap at (x, y) picks: the index of the nearest of the n marks in `spots` (a flat array, `stride` numbers
   a mark, x and y first) within radius, or -1. */
function mapAircraftHit(spots,n,stride,x,y,radius){
  let best=-1,bestD=radius;
  for(let i=0;i<n;i++){
    const d=Math.hypot(spots[i*stride]-x,spots[i*stride+1]-y);
    if(d<=bestD){best=i;bestD=d;}
  }
  return best;
}

// What the aircraft is called in a note: a captain by name, else its registration, else its type.
function chaseLabel(a){return a.name||a.registration||a.type||'The aircraft';}

// The first line in the map panel: "Beaver LN-ABC", a captain's "Aino · Beaver C-GABC".
function chaseNameText(a){
  const craft=[a.type,a.registration].filter(Boolean).join(' ');
  return [a.name,craft].filter(Boolean).join(' · ')||'Aircraft';
}

// The height as the HUD tells it: feet over the water, from the floats, with a thousands comma.
function chaseAltText(yM,cfg){
  const c=cfg||defaultMapChaseConfig();
  const ft=Math.max(0,Math.round((yM-c.floatDepthM)*3.281/c.altStepFt)*c.altStepFt);
  return ft.toLocaleString('en-US')+' ft';
}

/* The second line, in two parts (a narrow panel breaks the line between them): where it is from the own aircraft,
   "2.4 km · 075°" (the bearing true), and how it flies, "1,200 ft · 95 kt"; on the water "on water" stands for the
   height. */
function chaseWhereText(distanceM,bearingDeg){
  return formatMapDistance(mapDistanceStep(distanceM))+' · '+formatMapBearing(bearingDeg);
}
function chaseFlightText(a,cfg){
  return (a.onWater?'on water':chaseAltText(a.y,cfg))+' · '+Math.round(a.speedKt)+' kt';
}

/* The short note when a chase ends by itself (reason: js/api/map-aircraft.js); '' when the pilot dropped it or the
   flight is over. */
function chaseEndNote(a,reason){
  const who=chaseLabel(a);
  if(reason==='wrecked')return who+' is wrecked. Chase ended.';
  if(reason==='moored')return who+' moored and went away. Chase ended.';
  if(reason==='left')return who+' flew out of range. Chase ended.';
  if(reason==='gone')return who+' is no longer on the map. Chase ended.';
  return '';
}
