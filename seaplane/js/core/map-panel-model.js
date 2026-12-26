'use strict';
/* js/core/map-panel-model.js: the size and place of the nav map's panel, pure logic (no DOM, no BABYLON, no sim;
   unit-tested in Node). Boxes are { l, t, r, b } in CSS px. The pilot resizes the panel by a grip (a corner or a
   side); this file says what box that gives, inside the screen's safe area and never smaller than the title bar
   needs, how a box is brought back inside after the screen turned or shrank, and how the sizes the pilot chose
   are kept: one per way of holding the screen (upright, sideways).
   Wired by js/core/nav-map.js (the panel) and js/core/nav-map-input.js (the grips). */

// The constants, with units. A function so that Node tests see them too (top-level const is not global there).
function defaultMapPanelConfig(){
  return {
    marginPx:6,      // the panel keeps this far from the edge of the screen's safe area
    minMapPx:96,     // the map itself is never narrower or lower than this
    maxStoredPx:4096,// a stored size beyond this is not believed
  };
}

// The grips: which edges of the panel each one moves (the lower corners, the left, right and lower sides).
const MAP_PANEL_GRIP_EDGES={
  bl:{l:true,b:true},br:{r:true,b:true},l:{l:true},r:{r:true},b:{b:true},
};
function mapPanelGrips(){return MAP_PANEL_GRIP_EDGES;}

function mapPanelClamp(v,lo,hi){return v<lo?lo:v>hi?hi:v;}

/** Where the panel may be: the screen less the safe-area insets ({ top, right, bottom, left }) and the margin. */
function mapPanelBounds(viewW,viewH,safe,cfg){
  const m=(cfg||defaultMapPanelConfig()).marginPx,s=safe||{};
  return {l:(s.left||0)+m,t:(s.top||0)+m,r:viewW-(s.right||0)-m,b:viewH-(s.bottom||0)-m};
}

/** The smallest panel: the map at its smallest inside the frame (chrome: the panel's width and height less the
    map's), and never narrower than the title bar needs (barW, with the frame). */
function mapPanelMin(chromeW,chromeH,barW,cfg){
  const c=cfg||defaultMapPanelConfig();
  return {w:Math.max(c.minMapPx+chromeW,barW||0),h:c.minMapPx+chromeH};
}

/** The box after a grip was dragged by (dx, dy) from where the panel was (box0): the grip's edges follow the
    pointer, as far as the bounds and the smallest size let them; the other edges stay. grip: a key of
    mapPanelGrips(). Returns out (a box). */
function resizeMapPanel(box0,grip,dx,dy,bounds,min,out){
  const g=MAP_PANEL_GRIP_EDGES[grip]||MAP_PANEL_GRIP_EDGES.br,o=out||{l:0,t:0,r:0,b:0};
  o.l=g.l?mapPanelClamp(box0.l+dx,Math.min(bounds.l,box0.l),box0.r-min.w):box0.l;
  o.r=g.r?mapPanelClamp(box0.r+dx,box0.l+min.w,Math.max(bounds.r,box0.r)):box0.r;
  o.b=g.b?mapPanelClamp(box0.b+dy,box0.t+min.h,Math.max(bounds.b,box0.b)):box0.b;
  o.t=box0.t;
  return o;
}

/** A box brought inside the bounds: moved in first, and made smaller only when it is larger than the bounds (never
    below the smallest size, which wins over a screen that is smaller still: its top-left corner then stays on
    screen, where the title bar's buttons begin). Returns out (a box). */
function fitMapPanel(box,bounds,min,out){
  const o=out||{l:0,t:0,r:0,b:0};
  const w=Math.max(min.w,Math.min(box.r-box.l,bounds.r-bounds.l)),h=Math.max(min.h,Math.min(box.b-box.t,bounds.b-bounds.t));
  o.l=mapPanelClamp(box.l,bounds.l,Math.max(bounds.l,bounds.r-w));
  o.t=mapPanelClamp(box.t,bounds.t,Math.max(bounds.t,bounds.b-h));
  o.r=o.l+w;o.b=o.t+h;
  return o;
}

/** A panel that hangs from its top-right corner (its default place, set by the style sheet): the box made smaller
    until its left and bottom edges are inside the bounds. Returns out (a box). */
function fitDockedMapPanel(box,bounds,min,out){
  const o=out||{l:0,t:0,r:0,b:0};
  o.t=box.t;o.r=box.r;
  o.l=Math.min(box.r-min.w,Math.max(box.l,bounds.l));
  o.b=Math.max(box.t+min.h,Math.min(box.b,bounds.b));
  return o;
}

/** How the screen is held: 'p' upright (higher than wide), 'l' sideways (a desktop too). */
function mapPanelOrientation(viewW,viewH){return viewH>viewW?'p':'l';}

function validMapSize(size,cfg){
  const c=cfg||defaultMapPanelConfig();
  return !!size&&Number.isFinite(size.w)&&Number.isFinite(size.h)&&size.w>0&&size.h>0&&size.w<=c.maxStoredPx&&size.h<=c.maxStoredPx;
}

/** The map size ({ w, h }, CSS px) the pilot chose for this way of holding the screen, or null: the default. record:
    what is stored, { p: { w, h } | null, l: { w, h } | null }, or anything else (nothing stored, a damaged value). */
function storedMapSize(record,orientation,cfg){
  const size=record&&typeof record==='object'?record[orientation]:null;
  return validMapSize(size,cfg)?{w:Math.round(size.w),h:Math.round(size.h)}:null;
}

/** The record with this way of holding the screen set to size ({ w, h } or null: the default). A new object, or
    null when no size is left in it. */
function withMapSize(record,orientation,size,cfg){
  const next={p:storedMapSize(record,'p',cfg),l:storedMapSize(record,'l',cfg)};
  next[orientation]=validMapSize(size,cfg)?{w:Math.round(size.w),h:Math.round(size.h)}:null;
  return next.p||next.l?next:null;
}
