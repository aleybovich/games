'use strict';
/* js/core/aircraft-registration.js: the registration an aircraft wears, the player's (C-GFLT) and every copy's
   (js/core/aircraft-copies.js), by the same code. The aircraft's own textures are plain; the letters are a small mask
   of each aircraft's own, laid over the paint by its shader (letteringShader), so an aircraft can change its letters
   and their ink at any time and a copy needs no large texture again. A spot is where one registration goes, in the
   pixels of the surface's own texture:
     { x, y }      its middle
     hpx           the height of the band it fills (pixels)
     turn          'mirrorX' (the fuselage's right side reads tail to nose), 'mirrorY' (its left side), 'half'
                   (under the left wing) or null (on top of the right wing)
     stretch       how much wider than the font's own the letters are drawn
     fontScale     the font's size as a share of hpx
     lift          where the line sits below the middle, as a share of hpx */
const AIRCRAFT_REGISTRATION={
  player:'C-GFLT',
  font:'Arial, Helvetica, sans-serif',
  ink:0x1a283a,                  // the player's letters
  marginPx:6,                    // the mask reaches this far beyond the letters on every side
  halfHeight:0.75,               // a mask's half height as a share of the font's size (the letters' tops and tails)
  maxLength:8,                   // a registration's longest text
  spots:2,                       // registrations per surface (the fuselage's sides; on one wing and under the other)
  padPx:8,                       // between the masks in one texture, so that its mipmaps do not run one into the next
  maxWidthPx:2048,               // the texture's widest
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

// The stretch that draws text no wider than the player's registration at that spot (so the wing's walkways and fuel
// caps stay clear of it).
function registrationStretch(ctx,spot,text){
  const width=registrationTextWidth(ctx,spot,text),room=registrationTextWidth(ctx,spot,AIRCRAFT_REGISTRATION.player);
  return width>room?spot.stretch*room/width:spot.stretch;
}

// The rectangle (whole pixels, inside the canvas) the player's registration covers at spot, with a margin.
function registrationRect(ctx,spot,canvasW,canvasH){
  const R=AIRCRAFT_REGISTRATION,fontPx=Math.round(spot.hpx*spot.fontScale);
  const halfW=Math.abs(spot.stretch)*registrationTextWidth(ctx,spot,R.player)/2+R.marginPx;
  const halfH=R.halfHeight*fontPx+Math.abs(spot.lift*spot.hpx)+R.marginPx;
  const x0=Math.max(0,Math.floor(spot.x-halfW)),y0=Math.max(0,Math.floor(spot.y-halfH));
  const x1=Math.min(canvasW,Math.ceil(spot.x+halfW)),y1=Math.min(canvasH,Math.ceil(spot.y+halfH));
  return {x:x0,y:y0,w:x1-x0,h:y1-y0};
}

// A registration a copy may wear: capitals, digits and dashes, at most maxLength; anything else is none ('').
function cleanRegistration(text){
  const s=typeof text==='string'?text.trim().toUpperCase():'';
  return /^[A-Z0-9-]+$/.test(s)&&s.length<=AIRCRAFT_REGISTRATION.maxLength?s:'';
}

/* ---- the masks of one model ---- */
// Packs rectangles { w, h } (pixels) in rows, pad apart, no wider than maxWidth: { width, height, at: [{ x, y }] }.
function packRegistrationSlots(sizes,maxWidth,pad){
  const at=[];let x=pad,y=pad,rowH=0,width=0;
  for(const r of sizes){
    if(x+r.w+pad>maxWidth&&x>pad){x=pad;y+=rowH+pad;rowH=0;}
    at.push({x,y});
    x+=r.w+pad;rowH=Math.max(rowH,r.h);width=Math.max(width,x);
  }
  return {width,height:y+rowH+pad,at};
}
// A rectangle of a canvas (x, y, w, h pixels from the top) in the texture's uv (v counts from the bottom).
function uvRectOf(x,y,w,h,width,height){return {x:x/width,y:1-(y+h)/height,z:w/width,w:h/height};}

/* Where every mask of a model goes. surfaces: { name: { width, height (its texture, pixels), spots } }. scale: the
   masks' size as a share of that texture's. -> { width, height, scale, slots: [{ spot, rect, x, y }],
   rects: { name: [{ rect, slot }] } (uv rectangles: on the surface, in the masks' texture) }. */
function registrationLayout(surfaces,scale){
  const R=AIRCRAFT_REGISTRATION,ctx=makeCanvas(1,1).getContext('2d'),list=[];
  for(const name in surfaces)for(const spot of surfaces[name].spots)
    list.push({name,spot,rect:registrationRect(ctx,spot,surfaces[name].width,surfaces[name].height)});
  const pack=packRegistrationSlots(list.map(e=>({w:Math.ceil(e.rect.w*scale),h:Math.ceil(e.rect.h*scale)})),R.maxWidthPx,R.padPx);
  const rects={};for(const name in surfaces)rects[name]=[];
  const slots=list.map((e,k)=>{
    const {x,y}=pack.at[k],r=e.rect,s=surfaces[e.name];
    rects[e.name].push({rect:uvRectOf(r.x,r.y,r.w,r.h,s.width,s.height),slot:uvRectOf(x,y,r.w*scale,r.h*scale,pack.width,pack.height)});
    return {spot:e.spot,rect:r,x,y};
  });
  for(const name in rects)if(rects[name].length!==R.spots)throw new Error('aircraft-registration: '+R.spots+' registrations a surface expected');
  return {width:pack.width,height:pack.height,scale,slots,rects};
}

// One aircraft's letters: { canvas, texture, ink (Color3), layout }. paintRegistration puts text on them.
function makeLettering(layout){
  const canvasEl=makeCanvas(layout.width,layout.height);
  return {canvas:canvasEl,texture:canvasTexture(canvasEl,{linear:true,anisotropy:Math.min(4,CAPS.maxAnisotropy||1),name:'letters'}),
    ink:lin(AIRCRAFT_REGISTRATION.ink),layout};
}
// text: cleanRegistration's ('' for none); ink: 0xRRGGBB, as it looks on screen.
function paintRegistration(lettering,text,ink){
  const L=lettering.layout,ctx=lettering.canvas.getContext('2d');
  lettering.ink.copyFrom(lin(ink));
  ctx.clearRect(0,0,L.width,L.height);
  if(text)for(const slot of L.slots){
    ctx.save();
    ctx.translate(slot.x,slot.y);ctx.scale(L.scale,L.scale);ctx.translate(-slot.rect.x,-slot.rect.y);
    drawRegistration(ctx,slot.spot,text,'#fff',registrationStretch(ctx,slot.spot,text));
    ctx.restore();
  }
  lettering.texture.update();
}
// Lays an aircraft's letters over the paint of one of its surfaces (a material with a texture).
function letteringShader(material,lettering,name){
  const rects=lettering.layout.rects[name],uniforms={regInk:[3,()=>({x:lettering.ink.r,y:lettering.ink.g,z:lettering.ink.b})]};
  let code='';
  rects.forEach((r,i)=>{
    uniforms['regRect'+i]=[4,()=>r.rect];uniforms['regSlot'+i]=[4,()=>r.slot];
    code+=`{vec2 q=(vAlbedoUV-regRect${i}.xy)/regRect${i}.zw;vec2 inside=step(vec2(0.0),q)*step(q,vec2(1.0));
regMask=max(regMask,inside.x*inside.y*texture2D(regLetters,regSlot${i}.xy+q*regSlot${i}.zw).a);}\n`;
  });
  return addSurfaceShader(material,{name:'Lettering',defines:{LETTERING:true},textures:{regLetters:()=>lettering.texture},uniforms,
    fragment:{DEFINITIONS:'#ifdef LETTERING\nuniform sampler2D regLetters;\n#endif\n',
      UPDATE_ALBEDO:`#ifdef LETTERING\nfloat regMask=0.0;\n${code}surfaceAlbedo=mix(surfaceAlbedo,regInk,regMask);\n#endif\n`}});
}
