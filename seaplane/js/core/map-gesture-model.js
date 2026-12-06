'use strict';
/* js/core/map-gesture-model.js: the nav map's gestures, pure logic (no DOM, no THREE, no sim; unit-tested in Node).
   A state machine fed with the pointers that went down on the map panel. It decides what they do:
   - one finger (or the left mouse button) anywhere on the panel moves the panel, once it has moved more than
     the tap slop; less than that is a tap (a button on the panel then gets its click);
   - two fingers pinch to zoom about their midpoint and drag to pan the map; which one starts is decided by
     what happens first (spread / close by pinchStartRatio, or the midpoint moving panStartPx); a two-finger
     pan turns into a pinch when the fingers spread or close by pinchFromPanRatio;
   - a mouse drag with the right or middle button, or with Shift, Alt, Ctrl or Cmd held, pans the map;
   - the mouse wheel zooms (wheelZoomFactor).
   A second finger cancels a panel move already begun (the panel goes back), and once two fingers were down
   the finger left behind does nothing until every finger is up: a two-finger gesture never moves the panel.
   Every event returns the same output object (no allocation): out.type is
   'none' | 'panel-move' (dx, dy: total since the press) | 'panel-end' | 'panel-cancel' | 'pan' (dx, dy since
   the last event) | 'zoom' (pan by dx, dy, then zoom by factor about ax, ay) | 'tap' (ax, ay, onButton) |
   'end' (a pan or zoom is over); out.capture asks the caller to capture the tracked pointers now.
   Wired by js/core/nav-map-input.js. */

// The constants, with units. A function so that Node tests see them too (top-level const is not global there).
function defaultMapGestureConfig(){
  return {
    tapSlopTouchPx:8,      // a finger moving less than this (CSS px) is a tap; beyond it, it moves the panel
    tapSlopMousePx:4,      // the same for a mouse
    pinchStartRatio:0.06,  // two fingers spreading or closing by this share of their distance start a pinch
    panStartPx:10,         // two fingers whose midpoint moves this far (CSS px) start a two-finger pan
    pinchFromPanRatio:0.15,// a two-finger pan becomes a pinch when the fingers spread or close by this share
    wheelZoomPerPx:0.0025, // mouse wheel: zoom factor exp(-deltaY * this); one notch (100 px) is about 1.28x
    wheelLinePx:40,        // wheel deltas given in lines and pages, in pixels
    wheelPagePx:400,
    wheelMaxPx:300,        // larger single wheel steps are capped
  };
}

function createGesturePointer(){return {active:false,id:-1,x:0,y:0,x0:0,y0:0};}

function createMapGesture(cfg){
  return {
    cfg:cfg||defaultMapGestureConfig(),
    mode:'idle',   // idle | press | panel | pan | two | pinch | pan2 | done
    count:0,       // pointers tracked (at most two)
    a:createGesturePointer(),b:createGesturePointer(),
    kind:'touch',  // pointer type of the first pointer
    intent:'panel',// what a one-pointer drag does: 'panel' or 'pan'
    onButton:false,// the first pointer went down on a button
    dist0:0,midX0:0,midY0:0,prevDist:0,prevMidX:0,prevMidY:0, // two fingers: at the start and at the last event
    prevX:0,prevY:0, // one-pointer pan: position at the last event
    out:{type:'none',capture:false,dx:0,dy:0,factor:1,ax:0,ay:0,onButton:false},
  };
}

function gestureOut(state,type){
  const o=state.out;
  o.type=type;o.capture=false;o.dx=0;o.dy=0;o.factor=1;o.ax=0;o.ay=0;o.onButton=state.onButton;
  return o;
}

function gesturePointerOf(state,id){
  if(state.a.active&&state.a.id===id)return state.a;
  if(state.b.active&&state.b.id===id)return state.b;
  return null;
}

function startGesturePointer(p,id,x,y){p.active=true;p.id=id;p.x=p.x0=x;p.y=p.y0=y;}

function gestureDistance(state){return Math.hypot(state.a.x-state.b.x,state.a.y-state.b.y);}

// Two fingers are down: remember where they started.
function startTwoFingers(state){
  state.mode='two';
  state.count=2;
  state.dist0=state.prevDist=Math.max(1,gestureDistance(state));
  state.midX0=state.prevMidX=(state.a.x+state.b.x)/2;
  state.midY0=state.prevMidY=(state.a.y+state.b.y)/2;
}

/** A pointer went down on the panel. kind: 'touch' | 'mouse' | 'pen'; button: 0 left, 1 middle, 2 right;
    modifier: Shift, Alt, Ctrl or Cmd held; onButton: it went down on one of the panel's buttons. */
function mapGestureDown(state,id,x,y,kind,button,modifier,onButton){
  // a pointer already tracked goes down again: its up was missed (a mouse released off the panel before it was
  // captured), so what was tracked is over and this press starts afresh
  if(state.mode!=='idle'&&gesturePointerOf(state,id)){state.a.active=state.b.active=false;state.count=0;state.mode='idle';}
  if(state.mode==='idle'){
    startGesturePointer(state.a,id,x,y);
    state.b.active=false;
    state.count=1;
    state.kind=kind||'touch';
    state.intent=state.kind==='mouse'&&(button===1||button===2||modifier)?'pan':'panel';
    state.onButton=!!onButton;
    state.mode='press';
    const o=gestureOut(state,'none');
    o.capture=!onButton; // a button is left alone until the pointer moves, so a tap reaches it as a click
    return o;
  }
  if(state.count>=2||state.kind==='mouse'||gesturePointerOf(state,id))return gestureOut(state,'none');
  // a second finger: a two-finger gesture from now on
  const wasPanel=state.mode==='panel';
  const free=state.a.active?state.b:state.a;
  startGesturePointer(free,id,x,y);
  startTwoFingers(state);
  const o=gestureOut(state,wasPanel?'panel-cancel':'none');
  o.capture=true;
  return o;
}

function slopOf(state){return state.kind==='mouse'?state.cfg.tapSlopMousePx:state.cfg.tapSlopTouchPx;}

function movePressed(state,p){
  const dx=p.x-p.x0,dy=p.y-p.y0;
  if(Math.hypot(dx,dy)<=slopOf(state))return gestureOut(state,'none');
  state.mode=state.intent;
  const o=gestureOut(state,state.intent==='pan'?'pan':'panel-move');
  o.capture=true;o.dx=dx;o.dy=dy;
  state.prevX=p.x;state.prevY=p.y;
  return o;
}

function moveOnePointer(state,p){
  if(state.mode==='panel'){
    const o=gestureOut(state,'panel-move');
    o.dx=p.x-p.x0;o.dy=p.y-p.y0;
    return o;
  }
  const o=gestureOut(state,'pan');
  o.dx=p.x-state.prevX;o.dy=p.y-state.prevY;
  state.prevX=p.x;state.prevY=p.y;
  return o;
}

// The zoom and pan since the last two-finger event, from (prevDist, prevMid) to now.
function zoomSinceLast(state,dist,mx,my,withZoom){
  const o=gestureOut(state,withZoom?'zoom':'pan');
  o.dx=mx-state.prevMidX;o.dy=my-state.prevMidY;
  if(withZoom){o.factor=dist/state.prevDist;o.ax=mx;o.ay=my;}
  state.prevDist=dist;state.prevMidX=mx;state.prevMidY=my;
  return o;
}

function moveTwoFingers(state){
  const c=state.cfg,dist=Math.max(1,gestureDistance(state));
  const mx=(state.a.x+state.b.x)/2,my=(state.a.y+state.b.y)/2;
  if(state.mode==='two'){
    if(Math.abs(dist/state.dist0-1)>c.pinchStartRatio){state.mode='pinch';return zoomSinceLast(state,dist,mx,my,true);}
    if(Math.hypot(mx-state.midX0,my-state.midY0)>c.panStartPx){state.mode='pan2';state.dist0=dist;return zoomSinceLast(state,dist,mx,my,false);}
    return gestureOut(state,'none');
  }
  if(state.mode==='pan2'&&Math.abs(dist/state.dist0-1)>c.pinchFromPanRatio)state.mode='pinch';
  return zoomSinceLast(state,dist,mx,my,state.mode==='pinch');
}

/** A tracked pointer moved. released: a mouse or pen moving with no button held, so its up was missed (it was let go
    off the panel before the pointer was captured): it ends like a cancelled pointer and never drags the panel. */
function mapGestureMove(state,id,x,y,released){
  const p=gesturePointerOf(state,id);
  if(!p)return gestureOut(state,'none');
  if(released)return mapGestureUp(state,id,true);
  p.x=x;p.y=y;
  switch(state.mode){
    case 'press':return movePressed(state,p);
    case 'panel':case 'pan':return moveOnePointer(state,p);
    case 'two':case 'pinch':case 'pan2':return moveTwoFingers(state);
    default:return gestureOut(state,'none');
  }
}

function releasePointer(state,p){
  p.active=false;
  state.count--;
  if(state.count<=0){state.count=0;state.mode='idle';}
}

/** A tracked pointer went up (cancelled: true for pointercancel, which never taps). */
function mapGestureUp(state,id,cancelled){
  const p=gesturePointerOf(state,id);
  if(!p)return gestureOut(state,'none');
  const mode=state.mode;
  let o;
  if(mode==='press'){
    o=gestureOut(state,cancelled?'none':'tap');
    o.ax=p.x;o.ay=p.y;
  }
  else if(mode==='panel')o=gestureOut(state,'panel-end');
  else if(mode==='pan'||mode==='pinch'||mode==='pan2')o=gestureOut(state,'end');
  else o=gestureOut(state,'none');
  releasePointer(state,p);
  if(state.count===1)state.mode='done'; // the finger left behind does nothing more
  return o;
}

/** Zoom factor (>1 closer) of one wheel event. deltaMode: 0 pixels, 1 lines, 2 pages. */
function mapWheelZoomFactor(cfg,deltaY,deltaMode){
  const c=cfg||defaultMapGestureConfig();
  const unit=deltaMode===1?c.wheelLinePx:deltaMode===2?c.wheelPagePx:1;
  const px=Math.max(-c.wheelMaxPx,Math.min(c.wheelMaxPx,deltaY*unit));
  return Math.exp(-px*c.wheelZoomPerPx);
}
