'use strict';
/* js/core/nav-map-input.js: the nav map's buttons and gestures (DOM). What a gesture does is decided by the pure
   state machine in js/core/map-gesture-model.js; this file feeds it the pointer events of the panel and applies
   what it says: pan or zoom the map (js/core/map-view-model.js), move the panel, resize it
   (js/core/map-panel-model.js), or let a tap reach a button.
   The whole panel takes its touches (touch-action: none, pointer capture), so none reaches the stick zone or the
   throttle under it, and none scrolls or zooms the page: on iOS the touch and gesture events are cancelled too.
   The panel is small: of two fingers put down side by side one often lands beside it, on the stick zone or the
   view. Such a finger is the map's too when the model says the two are a pair (the end of this file). */
const MAP_GESTURE=createMapGesture(defaultMapGestureConfig());
const NAV_EL=NAV_PANEL;
const NAV_INPUT={dragging:false,startLeft:0,startTop:0,startPos:null,zoomed:false,lastHeaderTap:0,suppressClick:false,
  grip:'br',      // the resize grip the first pointer went down on
  resizing:false, // a resize is under way; what it began from, to put back when it is cancelled:
  box0:{l:0,t:0,r:0,b:0},bounds:null,min:null,chrome:null,cut:0,startSizes:null,startBig:false};
const NAV_DOUBLE_TAP_MS=350;   // two taps on the title bar this close put the panel back at its place and size

/* ---- buttons ---- */
// The large map: as large as the screen's safe area. Pressed again: back to the pilot's own size and place.
function toggleBigMap(){MAP.big=!MAP.big;NAV_EL.classList.toggle('lg',MAP.big);placeNav();drawMap();}
function hideMap(){setMap(false);showToast(isTouch?'Map hidden. Tap MAP to bring it back':'Map hidden. Press M to bring it back');}
$('b-map').addEventListener('click',()=>setMap(!MAP.on));
$('nav-out').addEventListener('click',()=>zoomMap(1));
$('nav-in').addEventListener('click',()=>zoomMap(-1));
$('nav-big').addEventListener('click',toggleBigMap);
$('nav-x').addEventListener('click',hideMap);
$('nav-rc').addEventListener('click',recentreMap);

/* ---- what a gesture does: the panel ---- */
// The large map fills the screen: there is nowhere to move it.
function moveNavPanel(dx,dy){
  if(MAP.big)return;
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
// A resize begins: where the panel is now, and what to put back if it is cancelled. A large map that is resized
// is the pilot's own size from then on.
function beginNavResize(){
  const I=NAV_INPUT;
  I.resizing=true;I.startPos=MAP.pos;I.startSizes=MAP.sizes;I.startBig=MAP.big;
  I.chrome=navChrome();I.bounds=navBounds();I.min=navMin(I.chrome);I.cut=navRowCut();
  navBox(I.box0);
  if(MAP.big){MAP.big=false;NAV_EL.classList.remove('lg');MAP.pos=navPosOf(I.box0,I.bounds);}
  NAV_EL.classList.add('drag');
}
// The grip dragged by (dx, dy) since the press: the panel's new box, the map's new size for this way of holding the
// screen. A panel in its corner stays hung there unless its right edge is the one that moves.
function resizeNavPanel(dx,dy){
  const I=NAV_INPUT;
  if(!I.resizing)beginNavResize();
  resizeNavTo(dx,dy);
  // the chase's lines wrap by the panel's width: where the frame's height changed with it, once more by the new frame
  const chrome=navChrome(),cut=navRowCut();
  if(chrome.h-cut!==I.chrome.h-I.cut){I.chrome=chrome;I.cut=cut;I.min=navMin(chrome);resizeNavTo(dx,dy);}
  requestMapDraw();
}
function resizeNavTo(dx,dy){
  const I=NAV_INPUT,box=resizeMapPanel(I.box0,I.grip,dx,dy,I.bounds,I.min,NAV_BOX);
  const size={w:box.r-box.l-I.chrome.w,h:box.b-box.t-I.chrome.h+I.cut}; // the size kept is the map's with no chase's lines
  MAP.sizes=withMapSize(MAP.sizes,mapPanelOrientation(innerWidth,innerHeight),size,MAP_PANEL_CFG);
  if(MAP.pos||mapPanelGrips()[I.grip].r)MAP.pos=navPosOf(box,I.bounds);
  placeNav();
}
// keep: the size stays (and is remembered); else the panel is as it was when the resize began
function endNavResize(keep){
  const I=NAV_INPUT;
  if(!I.resizing)return;
  I.resizing=false;NAV_EL.classList.remove('drag');
  if(!keep){MAP.pos=I.startPos;MAP.sizes=I.startSizes;MAP.big=I.startBig;NAV_EL.classList.toggle('lg',MAP.big);}
  else{lsSet('ff.mapsize',MAP.sizes);lsSet('ff.mappos',MAP.pos);}
  placeNav();requestMapDraw();
}
// The panel back at its default place and size (a double tap on the title bar).
function resetNavPanel(){
  MAP.pos=null;MAP.sizes=null;MAP.big=false;NAV_EL.classList.remove('lg');
  lsSet('ff.mappos',null);lsSet('ff.mapsize',null);
  placeNav();requestMapDraw();
  showToast('Map back at its place and size');
}

/* ---- what a gesture does: the map ---- */
function panNavMap(dx,dy){
  if(dx===0&&dy===0)return;
  panMapCamera(MAP.cam,dx,dy,mapShortSidePx());requestMapDraw();
}
// Pans by (dx, dy), then zooms by factor about a point on screen (client px); about the centre when the point is not
// over the map. A zoom about the middle of a map that follows the aircraft keeps following (zoomMapCamera).
function zoomNavMapAt(factor,clientX,clientY,dx,dy){
  const r=MAP.cv.getBoundingClientRect();
  const over=clientX>=r.left&&clientX<=r.right&&clientY>=r.top&&clientY<=r.bottom;
  const ax=over?clientX-(r.left+r.width/2):0,ay=over?clientY-(r.top+r.height/2):0;
  panNavMap(dx||0,dy||0);
  if(zoomMapCamera(MAP.cam,MAP_VIEW_CFG,factor,ax,ay,Math.min(r.width,r.height)))NAV_INPUT.zoomed=true;
  requestMapDraw();
}
function endNavMapGesture(){if(NAV_INPUT.zoomed){NAV_INPUT.zoomed=false;saveMapRadius();}}

/* ---- taps ---- */
function isOnNavHeader(x,y){const r=$('nav-h').getBoundingClientRect();return x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom;}
// A tap on the title bar (not on a button); a second one soon after puts the panel back at its place and size.
function tapNavBar(){
  const t=performance.now();
  if(t-NAV_INPUT.lastHeaderTap>=NAV_DOUBLE_TAP_MS){NAV_INPUT.lastHeaderTap=t;return;}
  NAV_INPUT.lastHeaderTap=0;resetNavPanel();
}
/* A tap (a press let go within the tap slop) that was not on a button, by where it was (o.area, at o.ax, o.ay client
   px): 'map' the map itself: on an aircraft's mark it picks that aircraft, or drops it (js/core/map-chase.js), on a
   dock's it shows that dock's lines (js/core/map-places.js);
   'bar' the title bar (the panel's frame and the chase's lines are 'bar' too: they move the panel, and a tap on them
   does nothing); 'grip' a resize grip (nothing). */
function tapNav(o){
  if(o.onButton)return;
  if(o.area==='map'){tapNavMap(o.ax,o.ay);return;}
  if(o.area==='bar'&&isOnNavHeader(o.ax,o.ay))tapNavBar();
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
    case 'resize-move':resizeNavPanel(o.dx,o.dy);break;
    case 'resize-end':endNavResize(true);break;
    case 'resize-cancel':endNavResize(false);break;
    case 'pan':panNavMap(o.dx,o.dy);break;
    case 'zoom':zoomNavMapAt(o.factor,o.ax,o.ay,o.dx,o.dy);break;
    case 'tap':tapNav(o);break;
    case 'end':endNavMapGesture();break;
  }
  // a drag that began on a button is not a press of it: the click that may follow its release is dropped
  if(o.type!=='none'&&o.type!=='tap'&&MAP_GESTURE.onButton)NAV_INPUT.suppressClick=true;
}

/* ---- pointer events ---- */
// Where on the panel a pointer went down: a resize grip (remembered: which), the map itself, else the title bar
// and the frame.
function navAreaOf(target){
  const grip=target.closest&&target.closest('.nav-rs');
  if(grip){NAV_INPUT.grip=grip.dataset.grip;return 'grip';}
  return NAV_BODY.contains(target)?'map':'bar';
}
function onNavPointerDown(e){
  e.stopPropagation();
  NAV_INPUT.suppressClick=false;
  const onButton=!!(e.target.closest&&e.target.closest('button'));
  if(!onButton)e.preventDefault(); // no text selection or focus change; a button keeps its press
  const modifier=e.shiftKey||e.altKey||e.ctrlKey||e.metaKey,now=performance.now();
  // (the area is read only for a first pointer: a second finger on a grip must not change the grip in use)
  const area=MAP_GESTURE.mode==='idle'||gesturePointerOf(MAP_GESTURE,e.pointerId)?navAreaOf(e.target):MAP_GESTURE.area;
  adoptOutsideFinger(e,area,onButton,now); // a finger that landed beside the panel a moment ago: the pair's first
  applyNavGesture(mapGestureDown(MAP_GESTURE,e.pointerId,e.clientX,e.clientY,e.pointerType,e.button,modifier,onButton,now,area));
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

/* ---- a finger that lands beside the panel ----
   Two fingertips side by side are 15 to 30 mm apart and the default map is about 25 mm wide, so one of them often
   lands beside the panel: on the stick zone or the bare view, never on a control (the throttle, the buttons and the
   other panels keep every touch). When the model says the two are one pair (js/core/map-gesture-model.js: near each
   other, landed together), that finger is the map's second finger: it is captured like one on the panel, and the
   stick and the camera do not have it. Any other finger beside the panel is theirs, as it always was, at once: no
   touch on the stick waits for anything. */
const NAV_OUTSIDE={id:-1,x0:0,y0:0,x:0,y:0,t:0}; // the last finger that landed on the stick zone or the view
function isFlightSurface(target){return target===ORBIT_VIEW.el||zone.contains(target);}
// The finger on the map landed first, this one beside the panel: taken before the stick and the camera see it.
function onOutsidePointerDown(e){
  if(e.pointerType!=='touch'||!MAP.on||!isFlightSurface(e.target))return;
  const now=performance.now();
  if(!mapGestureTakesOutside(MAP_GESTURE,e.clientX,e.clientY,e.pointerType,now)){
    const o=NAV_OUTSIDE;o.id=e.pointerId;o.x0=o.x=e.clientX;o.y0=o.y=e.clientY;o.t=now;
    return;
  }
  e.stopPropagation();e.preventDefault();
  applyNavGesture(mapGestureDown(MAP_GESTURE,e.pointerId,e.clientX,e.clientY,e.pointerType,0,false,false,now,MAP_GESTURE.area));
}
// A finger of the map gesture whose events do not come to the panel (the capture did not take: they still go to the
// element it landed on). The map gets them all the same, and the stick and the camera do not.
function isStrayGesturePointer(e){
  return e.pointerType==='touch'&&!NAV_EL.contains(e.target)&&!!gesturePointerOf(MAP_GESTURE,e.pointerId);
}
function onOutsidePointerMove(e){
  if(e.pointerId===NAV_OUTSIDE.id){NAV_OUTSIDE.x=e.clientX;NAV_OUTSIDE.y=e.clientY;}
  if(isStrayGesturePointer(e))onNavPointerMove(e);
}
function onOutsidePointerUp(e){
  if(e.pointerId===NAV_OUTSIDE.id)NAV_OUTSIDE.id=-1;
  if(isStrayGesturePointer(e))onNavPointerUp(e);
}
/* The other order: this finger lands on the map, the one beside the panel landed a moment before and has not moved.
   It is the stick's or the camera's by now: both let go of it (the stick is centred, the camera has not turned: the
   finger is inside its slop), and it becomes the map gesture's first finger, from when and where it landed. */
function adoptOutsideFinger(e,area,onButton,now){
  const o=NAV_OUTSIDE;
  if(o.id<0||o.id===e.pointerId)return;
  const moved=Math.hypot(o.x-o.x0,o.y-o.y0),dist=Math.hypot(e.clientX-o.x,e.clientY-o.y);
  if(!mapGestureAdoptsOutside(MAP_GESTURE,e.pointerType,area,onButton,now-o.t,moved,dist))return;
  if(stick.id===o.id)releaseStick();
  applyOrbitGesture(orbitGestureUp(ORBIT_GESTURE,o.id));
  applyNavGesture(mapGestureDown(MAP_GESTURE,o.id,o.x,o.y,'touch',0,false,false,o.t,'map'));
  o.id=-1;
}
// (capture: before the stick zone's and the view's own listeners)
document.addEventListener('pointerdown',onOutsidePointerDown,true);
document.addEventListener('pointermove',onOutsidePointerMove,true);
document.addEventListener('pointerup',onOutsidePointerUp,true);
document.addEventListener('pointercancel',onOutsidePointerUp,true);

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
