'use strict';
/* js/core/aircraft-registration.js: the registration painted on an aircraft, the player's (C-GFLT, drawn into the
   model's textures by js/core/aircraft-model.js) and every copy's (js/core/aircraft-copies.js), by the same code:
   the same font, size and places on the fuselage and the wings. A spot is where one registration goes on a canvas:
     { x, y }      its middle, canvas pixels
     hpx           the height of the band it fills (pixels)
     turn          'mirrorX' (the fuselage's right side reads tail to nose), 'mirrorY' (its left side), 'half'
                   (under the left wing) or null (on top of the right wing)
     stretch       how much wider than the font's own the letters are drawn
     fontScale     the font's size as a share of hpx
     lift          where the line sits below the middle, as a share of hpx
   Before the player's registration is drawn, the canvas under each spot is kept (a patch), so a copy can start from
   the same canvas without it and draw its own. */
const AIRCRAFT_REGISTRATION={
  player:'C-GFLT',
  font:'Arial, Helvetica, sans-serif',
  ink:'rgb(26,40,58)',           // the player's letters on the colour texture
  bumpInk:'rgb(140,140,140)',    // the letters stand proud of the paint on the bump texture
  patchMarginPx:6,               // a patch reaches this far beyond the letters on every side
  patchHalfHeight:0.75,          // a patch's half height as a share of the font's size (the letters' tops and tails)
  maxLength:8,                   // a registration's longest text
};

function registrationFont(spot){
  return `bold ${Math.round(spot.hpx*spot.fontScale)}px ${AIRCRAFT_REGISTRATION.font}`;
}

// Draws text at spot on ctx in fill; stretch: the spot's own, or narrower to fit (registrationStretch).
function drawRegistration(ctx,spot,text,fill,stretch){
  ctx.save();ctx.translate(spot.x,spot.y);
  if(spot.turn==='mirrorX')ctx.scale(-1,1);else if(spot.turn==='mirrorY')ctx.scale(1,-1);else if(spot.turn==='half')ctx.rotate(Math.PI);
  ctx.scale(stretch==null?spot.stretch:stretch,1);
  ctx.font=registrationFont(spot);ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.fillStyle=fill;ctx.fillText(text,0,spot.hpx*spot.lift);ctx.restore();
}

// How wide text is drawn at spot, in canvas pixels before the spot's stretch.
function registrationTextWidth(ctx,spot,text){
  ctx.save();ctx.font=registrationFont(spot);const width=ctx.measureText(text).width;ctx.restore();
  return width;
}

// The stretch that draws text no wider than the player's registration at that spot (so it covers what that covered
// and nothing more: the wing's walkways and fuel caps stay clear of it).
function registrationStretch(ctx,spot,text){
  const width=registrationTextWidth(ctx,spot,text),room=registrationTextWidth(ctx,spot,AIRCRAFT_REGISTRATION.player);
  return width>room?spot.stretch*room/width:spot.stretch;
}

// The rectangle (whole pixels, inside the canvas) the player's registration covers at spot, with a margin.
function registrationPatchRect(ctx,spot){
  const R=AIRCRAFT_REGISTRATION,fontPx=Math.round(spot.hpx*spot.fontScale);
  const halfW=Math.abs(spot.stretch)*registrationTextWidth(ctx,spot,R.player)/2+R.patchMarginPx;
  const halfH=R.patchHalfHeight*fontPx+Math.abs(spot.lift*spot.hpx)+R.patchMarginPx;
  const x0=Math.max(0,Math.floor(spot.x-halfW)),y0=Math.max(0,Math.floor(spot.y-halfH));
  const x1=Math.min(ctx.canvas.width,Math.ceil(spot.x+halfW)),y1=Math.min(ctx.canvas.height,Math.ceil(spot.y+halfH));
  return {x:x0,y:y0,w:x1-x0,h:y1-y0};
}

// Keeps the canvas under spot as it is now, before a registration is drawn there: { x, y, w, h, image }.
function keepRegistrationPatch(ctx,spot){
  const r=registrationPatchRect(ctx,spot);
  r.image=ctx.getImageData(r.x,r.y,r.w,r.h);
  return r;
}

// A registration a copy may wear: capitals, digits and dashes, at most maxLength; anything else is none ('').
function cleanRegistration(text){
  const s=typeof text==='string'?text.trim().toUpperCase():'';
  return /^[A-Z0-9-]+$/.test(s)&&s.length<=AIRCRAFT_REGISTRATION.maxLength?s:'';
}
