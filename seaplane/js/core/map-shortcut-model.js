'use strict';
/* js/core/map-shortcut-model.js: the buttons in the nav map's title bar that centre the map on another aircraft of
   the pilot's (a Coast Air captain's), pure logic (no DOM, no BABYLON, no sim; unit-tested in Node). Where the buttons
   go (in the bar, or in a row of their own under it when the bar has no room) and how they are labelled, what a tap
   on one does, the icon's shape, and the words. Which aircraft have a button: js/api/map-aircraft.js (`shortcut`).
   Built and wired by js/core/map-shortcuts.js; the camera that follows the aircraft: js/core/map-view-model.js. */

/* Where the buttons go and what they say. barFreePx: the free width of the title bar (beside its grip and its four
   buttons); rowPx: the width of a row of their own; shortPx, fullPx: the width of all the buttons side by side, gaps
   included, with their tag (a letter) and with their whole name. They stay in the bar when they fit there with their
   tags, else they take a row under it; in either place they show the whole names when those fit.
   out: { row, full }. */
function mapShortcutFit(barFreePx,rowPx,shortPx,fullPx,out){
  const o=out||{row:false,full:false};
  o.row=shortPx>barFreePx;
  o.full=fullPx<=(o.row?rowPx:barFreePx);
  return o;
}

/* What a tap on the button of `id` does, with `tracked` the id the map follows now (or null): 'track' (the map goes
   to that aircraft and follows it), or 'home' for a tap on the one followed (the button is a switch: the map goes
   back to the pilot's own aircraft). */
function mapShortcutTap(id,tracked){return tracked===id?'home':'track';}

/* The list of buttons as one string: the buttons are built again only when it changes. list: the records of
   sim.map.aircraftShortcuts(). */
function mapShortcutKey(list){
  let key='';
  for(let i=0;i<list.length;i++){
    const a=list[i];
    key+=a.id+'\u0001'+a.name+'\u0001'+a.tag+'\u0001'+a.model+'\u0001'+a.color+'\u0001'+a.type+'\u0001'+a.registration+'\u0002';
  }
  return key;
}

// An outline of sim.map.aircraftOutline ([[x, y]], nose up, half a span 0.5 across) as an SVG path in a box of
// size by size, with `pad` kept free on every side.
function mapShortcutIconPath(points,size,pad){
  const k=size-2*pad,at=v=>Math.round((pad+(v+0.5)*k)*100)/100;
  let d='';
  for(let i=0;i<points.length;i++)d+=(i?'L':'M')+at(points[i][0])+' '+at(points[i][1]);
  return d+'Z';
}

// What the aircraft is: "Beaver C-GFLT".
function mapShortcutCraft(a){return [a.type,a.registration].filter(Boolean).join(' ');}

/* The button's words for a screen reader and its tooltip: "Show Jonas on the map (Beaver C-GFLT)"; of the one the
   map follows: "The map follows Jonas (Beaver C-GFLT). Press to go back to your aircraft". */
function mapShortcutLabel(a,tracked){
  const craft=mapShortcutCraft(a),who=(a.name||craft||'the aircraft')+(a.name&&craft?' ('+craft+')':'');
  return tracked?'The map follows '+who+'. Press to go back to your aircraft':'Show '+who+' on the map';
}
