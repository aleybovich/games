'use strict';
/* js/core/marker-place-model.js: where a HUD marker of a place in the world goes on the screen: the yellow target
   marker and the second mark (js/core/hud.js). Pure logic (no DOM, no BABYLON, no sim; unit-tested in Node).

   A target in view gets a pin whose stem ends on it. A target out of view (off the screen, within edgePx of its edge,
   or behind the camera) gets an arrow on the line from the screen's middle toward it, as far out as the screen
   allows. A marker never fades out and never sits on the HUD's boxes (the instruments, the panels, the nav map, the
   buttons, the throttle): a pin moves up or down just clear of a box in its way, keeping its place across the screen;
   an arrow moves in along its line, past every box, so that it still points the way to turn. On a phone held upright
   the foot of the screen is all throttle, WORK chip and FLAPS, and a target far below the view (an aircraft high over
   its dock) had its arrow there, faded under them.

   The HUD's boxes are a flat array, four numbers each: left, top, right, bottom (px, from the screen's top left). */

// The constants, with units. A function so that Node tests see them too (top-level const is not global there).
function defaultMarkerPlaceConfig(){
  return {
    edgePx:60,      // a target nearer than this to the screen's edge is shown by an arrow at the edge
    screenPx:8,     // a marker's box (its arrow or pin and its text) stays this far inside the screen
    gapPx:4,        // and this far from a HUD box it moved clear of
    minOutShare:0.3,// an arrow comes in toward the middle at most to this share of its way out to the edge
  };
}

/* The target's offset from the screen's middle, from its clip coordinates: the projection matrix times the point in the
   camera's frame (xc, yc) and w, the distance ahead of the camera, before the divide by w. W, H: the screen (px).
   out.dx, out.dy: px right and down from the middle; out.ahead: in front of the camera. A point behind the camera
   (w <= 0) has no place on the screen, only a direction: divided by its negative w it would come out mirrored (a
   target behind and to the left drawn on the right), so its clip coordinates give the direction as they are, and it
   is put far outside the screen that way; straight behind is straight down. */
function markerScreenOffset(xc,yc,w,W,H,out){
  if(w>1e-6){out.dx=xc/w*W/2;out.dy=-yc/w*H/2;out.ahead=true;return out;}
  let dx=xc*W/2,dy=-yc*H/2;const len=Math.hypot(dx,dy);
  if(len>1e-9){dx/=len;dy/=len;}else{dx=0;dy=1;}
  out.dx=dx*(W+H);out.dy=dy*(W+H);out.ahead=false;return out;
}

// In view: ahead of the camera and at least edgePx inside every edge of the screen.
function markerInView(off,W,H,cfg){
  return off.ahead&&Math.abs(off.dx)<=W/2-cfg.edgePx&&Math.abs(off.dy)<=H/2-cfg.edgePx;
}

// Does the box l..r, t..b overlap one of the n boxes?
function overBoxes(boxes,n,l,t,r,b){
  for(let i=0;i<4*n;i+=4)if(l<boxes[i+2]&&r>boxes[i]&&t<boxes[i+3]&&b>boxes[i+1])return true;
  return false;
}

/* The height for a marker w px wide at sx whose box reaches up and down from sy: sy itself when it covers no box, else
   the nearest height just above or below a box in its way (gapPx clear) that covers none and lies within lo..hi; NaN
   when there is none. */
function markerClearHeight(boxes,n,sx,sy,w,up,down,lo,hi,gapPx){
  const l=sx-w/2,r=sx+w/2;
  if(!overBoxes(boxes,n,l,sy-up,r,sy+down))return sy;
  let best=NaN;
  for(let i=0;i<4*n;i+=4){
    if(!(l<boxes[i+2]&&r>boxes[i]))continue;
    for(let k=0;k<2;k++){
      const y=k?boxes[i+1]-gapPx-down:boxes[i+3]+gapPx+up;
      if(y<lo||y>hi||Math.abs(y-sy)>=Math.abs(best-sy))continue;
      if(!overBoxes(boxes,n,l,y-up,r,y+down))best=y;
    }
  }
  return best;
}

/* How far (px) along the ray from (cx, cy) in the unit direction (ux, uy) the ray enters the box l..r, t..b; the
   point at the far end is inside the box. */
function rayEntry(cx,cy,ux,uy,l,t,r,b){
  const tx=ux>0?(l-cx)/ux:ux<0?(r-cx)/ux:-Infinity;
  const ty=uy>0?(t-cy)/uy:uy<0?(b-cy)/uy:-Infinity;
  return Math.max(tx,ty);
}

/* The furthest point at or before tFrom px along the ray from (cx, cy) in the unit direction (ux, uy) where a box of
   half sizes hx, hy centred on it covers none of the n boxes; NaN when that is nearer than tMin. Each box can push the
   point back only once (it lands before the box and only goes further back), so n + 1 passes always settle. */
function clearAlongRay(cx,cy,ux,uy,tFrom,tMin,hx,hy,boxes,n){
  let t=tFrom;
  for(let pass=0;pass<=n;pass++){
    let moved=false;
    for(let i=0;i<4*n;i+=4){
      const l=boxes[i]-hx,top=boxes[i+1]-hy,r=boxes[i+2]+hx,b=boxes[i+3]+hy,x=cx+ux*t,y=cy+uy*t;
      if(x>l&&x<r&&y>top&&y<b){t=rayEntry(cx,cy,ux,uy,l,top,r,b)-0.01;moved=true;}
    }
    if(t<tMin)return NaN;
    if(!moved)return t;
  }
  return NaN;
}

/* The arrow for a target out of view (off: markerScreenOffset), w x h px with its text, centred on out.x, out.y: on
   the line from the screen's middle toward the target, as far out as keeps it whole on the screen and edgePx in, then
   in past the boxes it would cover (gapPx clear). out.angleDeg turns an arrow drawn pointing up to point that way.
   out.clear is false where no place on the line is clear before minOutShare of the way: the arrow then stays at the
   edge, over the box, rather than in the middle of the view. */
function placeEdgeArrow(off,W,H,w,h,boxes,n,cfg,out){
  const len=Math.hypot(off.dx,off.dy);let ux=0,uy=1;
  if(len>1e-9){ux=off.dx/len;uy=off.dy/len;}
  const hx=Math.max(0,W/2-Math.max(cfg.edgePx,w/2+cfg.screenPx)),hy=Math.max(0,H/2-Math.max(cfg.edgePx,h/2+cfg.screenPx));
  const tEdge=Math.min(Math.abs(ux)>1e-9?hx/Math.abs(ux):Infinity,Math.abs(uy)>1e-9?hy/Math.abs(uy):Infinity);
  const t=clearAlongRay(W/2,H/2,ux,uy,tEdge,tEdge*cfg.minOutShare,w/2+cfg.gapPx,h/2+cfg.gapPx,boxes,n);
  out.clear=!Number.isNaN(t);
  const at=out.clear?t:tEdge;
  out.x=W/2+ux*at;out.y=H/2+uy*at;out.edge=true;out.angleDeg=Math.atan2(uy,ux)*180/Math.PI+90;
  return out;
}

/* Where a marker goes (off: markerScreenOffset; W, H: the screen; w, h: the marker's box, px). In view: a pin, out.x,
   out.y the foot of its stem, on the target or moved up or down clear of the boxes. Out of view: an arrow
   (placeEdgeArrow), out.x, out.y its middle. out.edge tells which; out.clear is false where it covers a box after
   all (it still shows). */
function placeMarker(off,W,H,w,h,boxes,n,cfg,out){
  if(!markerInView(off,W,H,cfg))return placeEdgeArrow(off,W,H,w,h,boxes,n,cfg,out);
  const sx=W/2+off.dx,sy=H/2+off.dy;
  const y=markerClearHeight(boxes,n,sx,sy,w,h,0,cfg.screenPx+h,H-cfg.screenPx,cfg.gapPx);
  out.clear=!Number.isNaN(y);out.x=sx;out.y=out.clear?y:sy;out.edge=false;out.angleDeg=0;
  return out;
}
