'use strict';
/* js/core/nav-map-input.js: the nav map's buttons and gestures (DOM). What a gesture does is decided by the pure
   state machine in js/core/map-gesture-model.js; this file feeds it the pointer events of the panel and applies
   what it says: move the panel, pan or zoom the map (js/core/map-view-model.js), or let a tap reach a button.
   The whole panel takes its touches (touch-action: none, pointer capture), so none reaches the stick zone or the
   throttle under it, and none scrolls or zooms the page: on iOS the touch and gesture events are cancelled too. */
const MAP_GESTURE=createMapGesture(defaultMapGestureConfig());
const NAV_EL=$('nav');
const NAV_INPUT={dragging:false,startLeft:0,startTop:0,startPos:null,zoomed:false,lastHeaderTap:0,suppressClick:false};
const NAV_DOUBLE_TAP_MS=350;   // two taps on the title bar this close put the panel back in its corner

/* ---- buttons ---- */
function toggleBigMap(){MAP.big=!MAP.big;NAV_EL.classList.toggle('lg',MAP.big);placeNav();drawMap();}
function hideMap(){setMap(false);showToast(isTouch?'Map hidden. Tap MAP to bring it back':'Map hidden. Press M to bring it back');}
$('b-map').addEventListener('click',()=>setMap(!MAP.on));
$('nav-out').addEventListener('click',()=>zoomMap(1));
$('nav-in').addEventListener('click',()=>zoomMap(-1));
$('nav-big').addEventListener('click',toggleBigMap);
$('nav-x').addEventListener('click',hideMap);
$('nav-rc').addEventListener('click',recentreMap);

/* ---- what a gesture does ---- */
function moveNavPanel(dx,dy){
  if(!NAV_INPUT.dragging){
    const r=NAV_EL.getBoundingClientRect();
    NAV_INPUT.dragging=true;NAV_INPUT.startLeft=r.left;NAV_INPUT.startTop=r.top;NAV_INPUT.startPos=MAP.pos;
    NAV_EL.classList.add('drag');
  }
  moveNavTo(NAV_INPUT.startLeft+dx,NAV_INPUT.startTop+dy);
}
// keep: the panel stays where it was dragged (and is remembered); else it goes back to where the drag began
function endNavPanel(keep){
  if(!NAV_INPUT.dragging)return;
  NAV_INPUT.dragging=false;NAV_EL.classList.remove('drag');
  if(keep){lsSet('ff.mappos',MAP.pos);return;}
  MAP.pos=NAV_INPUT.startPos;placeNav();
}
function touchNavMap(){touchMapCamera(MAP.cam,performance.now());requestMapDraw();}
function panNavMap(dx,dy){
  if(dx===0&&dy===0)return;
  panMapCamera(MAP.cam,dx,dy,MAP.cv.clientWidth);touchNavMap();
}
// Pans by (dx, dy), then zooms by factor about a point on screen (client px); about the centre when the point is not
// over the map. A zoom about the middle of a map that follows the aircraft keeps following (zoomMapCamera).
function zoomNavMapAt(factor,clientX,clientY,dx,dy){
  const r=MAP.cv.getBoundingClientRect();
  const over=clientX>=r.left&&clientX<=r.right&&clientY>=r.top&&clientY<=r.bottom;
  const ax=over?clientX-(r.left+r.width/2):0,ay=over?clientY-(r.top+r.height/2):0;
  panNavMap(dx||0,dy||0);
  if(zoomMapCamera(MAP.cam,MAP_VIEW_CFG,factor,ax,ay,r.width))NAV_INPUT.zoomed=true;
  touchNavMap();
}
function endNavMapGesture(){if(NAV_INPUT.zoomed){NAV_INPUT.zoomed=false;saveMapRadius();}}
function isOnNavHeader(x,y){const r=$('nav-h').getBoundingClientRect();return x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom;}
// A tap (not on a button): on an aircraft on the map it picks that aircraft; on the title bar a second one soon after
// puts the panel back in its corner.
function tapNav(o){
  if(o.onButton)return;
  if(tapMapAircraft(o.ax,o.ay))return; // on an aircraft's mark on the map: it is chased, or dropped (js/core/map-chase.js)
  if(!isOnNavHeader(o.ax,o.ay))return;
  const t=performance.now();
  if(t-NAV_INPUT.lastHeaderTap>=NAV_DOUBLE_TAP_MS){NAV_INPUT.lastHeaderTap=t;return;}
  NAV_INPUT.lastHeaderTap=0;MAP.pos=null;lsSet('ff.mappos',null);placeNav();showToast('Map back in its corner');
}
function captureNavPointers(){
  for(const p of [MAP_GESTURE.a,MAP_GESTURE.b]){
    if(!p.active)continue;
    try{NAV_EL.setPointerCapture(p.id);}catch(e){/* the pointer is already gone */}
  }
}
function applyNavGesture(o){
  if(o.capture)captureNavPointers();
  switch(o.type){
    case 'panel-move':moveNavPanel(o.dx,o.dy);break;
    case 'panel-end':endNavPanel(true);break;
    case 'panel-cancel':endNavPanel(false);break;
    case 'pan':panNavMap(o.dx,o.dy);break;
    case 'zoom':zoomNavMapAt(o.factor,o.ax,o.ay,o.dx,o.dy);break;
    case 'tap':tapNav(o);break;
    case 'end':endNavMapGesture();break;
  }
  // a drag that began on a button is not a press of it: the click that may follow its release is dropped
  if(o.type!=='none'&&o.type!=='tap'&&MAP_GESTURE.onButton)NAV_INPUT.suppressClick=true;
}

/* ---- pointer events ---- */
function onNavPointerDown(e){
  e.stopPropagation();
  NAV_INPUT.suppressClick=false;
  const onButton=!!(e.target.closest&&e.target.closest('button'));
  if(!onButton)e.preventDefault(); // no text selection or focus change; a button keeps its press
  const modifier=e.shiftKey||e.altKey||e.ctrlKey||e.metaKey;
  applyNavGesture(mapGestureDown(MAP_GESTURE,e.pointerId,e.clientX,e.clientY,e.pointerType,e.button,modifier,onButton,performance.now()));
}
function onNavPointerMove(e){
  if(!gesturePointerOf(MAP_GESTURE,e.pointerId))return;
  e.stopPropagation();
  applyNavGesture(mapGestureMove(MAP_GESTURE,e.pointerId,e.clientX,e.clientY,e.pointerType!=='touch'&&e.buttons===0));
}
function onNavPointerUp(e){
  if(!gesturePointerOf(MAP_GESTURE,e.pointerId))return;
  e.stopPropagation();
  applyNavGesture(mapGestureUp(MAP_GESTURE,e.pointerId,e.type==='pointercancel'));
}
NAV_EL.addEventListener('pointerdown',onNavPointerDown);
NAV_EL.addEventListener('pointermove',onNavPointerMove);
NAV_EL.addEventListener('pointerup',onNavPointerUp);
NAV_EL.addEventListener('pointercancel',onNavPointerUp);
// No finger left on the screen: whatever the panel still tracks lost its up (iOS can drop one); start afresh. Pointer
// events come before the touch events of the same touch, so normally there is nothing left by now.
function onNavTouchEnd(e){if(e.touches.length===0&&MAP_GESTURE.mode!=='idle')applyNavGesture(mapGestureReset(MAP_GESTURE));}
addEventListener('touchend',onNavTouchEnd);
addEventListener('touchcancel',onNavTouchEnd);

/* ---- wheel, and what the browser would otherwise do with the panel's touches ---- */
NAV_EL.addEventListener('wheel',e=>{
  e.preventDefault();e.stopPropagation(); // no page scroll, no browser zoom (Ctrl + wheel, a trackpad pinch)
  zoomNavMapAt(mapWheelZoomFactor(MAP_GESTURE.cfg,e.deltaY,e.deltaMode),e.clientX,e.clientY);
  endNavMapGesture();
},{passive:false});
// iOS Safari: scrolling and pinch-zooming the page are cancelled on the touch events (pointer events still flow).
// A lone touch on a button is left alone while it is still a tap (a cancelled touch never clicks).
const navTapOnButton=()=>MAP_GESTURE.mode==='press'&&MAP_GESTURE.onButton;
// (Chrome makes them uncancelable under touch-action: none and warns about a cancel: only a cancelable one is cancelled.)
NAV_EL.addEventListener('touchstart',e=>{if(e.targetTouches.length>1&&e.cancelable)e.preventDefault();},{passive:false});
NAV_EL.addEventListener('touchmove',e=>{if(!navTapOnButton()&&e.cancelable)e.preventDefault();},{passive:false});
for(const type of ['gesturestart','gesturechange','gestureend'])NAV_EL.addEventListener(type,e=>e.preventDefault());
NAV_EL.addEventListener('contextmenu',e=>e.preventDefault()); // right-drag pans
NAV_EL.addEventListener('click',e=>{
  if(!NAV_INPUT.suppressClick)return;
  NAV_INPUT.suppressClick=false;e.stopPropagation();e.preventDefault();
},true);
