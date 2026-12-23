'use strict';
/* js/core/aircraft-copies.js: copies of the aircraft model for other aircraft (the air traffic feature,
   sim.world.aircraftCopy, ARCHITECTURE 4.26). A copy is of one model (the Beaver, or the Sea Eagle: its look's `model`, js/api/airframes.js) and shares that
   model's geometries, materials and textures, so it
   costs little memory and no shader program but the two of its lettering (compiled while the game loads); what it
   paints, scales or animates on its own is its own: the painted geometries and materials (its paint scheme), the
   propeller disc's and the beacon's materials (they fade and blink per aircraft), its moving parts and its lights,
   and its registration: a small texture of its letters, read with one clean atlas shared by every copy where the
   player's letters (C-GFLT) are on the player's textures (aircraft-registration.js). Looks only, as
   aircraft-look.js: nothing here is read by the physics. */

// Where the moving parts and the lights sit in a model, as child indices from the model's group: a copy made with
// clone(true) has the same tree, so the same paths find its own parts.
function aircraftPartPath(object,top){
  const path=[];
  for(let o=object;o&&o!==top;o=o.parent)path.unshift(o.parent.children.indexOf(o));
  return path;
}
function followPartPath(root,path){
  let o=root;
  for(let i=0;i<path.length;i++)o=o.children[path[i]];
  return o;
}
const AIRCRAFT_COPY_SINGLE_PARTS=['sFL','sFR','sAL','sAR','elevP','rudP'];
function aircraftCopyPaths(view){
  const at=o=>aircraftPartPath(o,view.model),light=l=>({m:at(l.m),sp:at(l.sp)});
  const paths={};
  for(const name of AIRCRAFT_COPY_SINGLE_PARTS)paths[name]=at(view[name]);
  for(const name of ['props','discs','blades'])paths[name]=view[name].map(at);
  paths.strobes=view.strobes.map(light);
  paths.beacon=light(view.beacon);
  return paths;
}
// What the copies of one model share, made at the first copy of it: the model (aircraft-look.js aircraftModel), the
// paths to its parts, the geometries and materials that carry its paint (a copy gets its own of these), where its
// registrations go (registrationLayout) and, once a copy wears letters, its clean atlas.
const AIRCRAFT_COPY_KITS={};
function aircraftCopyKit(id){
  const view=aircraftModel(id);
  if(!AIRCRAFT_COPY_KITS[view.id]){
    const painted={geometries:new Set(view.paintwork.geometries.map(e=>e.geometry)),materials:new Set(view.paintwork.materials.map(e=>e.material))};
    AIRCRAFT_COPY_KITS[view.id]={view,paths:aircraftCopyPaths(view),painted,layout:registrationLayout(view.registration),cleanAtlas:null};
  }
  return AIRCRAFT_COPY_KITS[view.id];
}

// Gives the copy under root its own painted geometries and materials (one copy of each, shared within the copy).
function ownPaintedParts(root,kit){
  const geometries=new Map(),materials=new Map(),AIRCRAFT_PAINTED=kit.painted,aircraftPaintwork=kit.view.paintwork;
  root.traverse(o=>{
    if(!o.isMesh)return;
    if(AIRCRAFT_PAINTED.geometries.has(o.geometry)){
      if(!geometries.has(o.geometry))geometries.set(o.geometry,o.geometry.clone());
      o.geometry=geometries.get(o.geometry);
    }
    if(AIRCRAFT_PAINTED.materials.has(o.material)){
      if(!materials.has(o.material))materials.set(o.material,o.material.clone());
      o.material=materials.get(o.material);
    }
  });
  // the paint the model was built with, whatever the player's own paint is now (the copy is cloned as it is)
  for(const e of aircraftPaintwork.geometries)if(geometries.has(e.geometry))geometries.get(e.geometry).attributes.color.array.set(e.original);
  for(const e of aircraftPaintwork.materials)if(materials.has(e.material))materials.get(e.material).color.copy(e.original);
  return {geometries:[...geometries.values()],materials:[...materials.values()],textures:[]};
}

/* ---- the copy's registration ---- */
// A copy wears the player's own textures (no texture of that size is made again). Inside the rectangles the player's
// letters cover, its shader reads instead:
//   the clean atlas   one texture for every copy: what lies under the player's letters (the patches kept before they
//                     were drawn, aircraft-registration.js), colour and bump, at the full texture's resolution
//   its letters       a small texture of the copy's own: its registration as a mask (alpha), at lettersScale of that
// and puts the ink where the mask is, after the paint, so light letters show on a dark livery; on the fuselage the
// letters stand proud on the bump as the player's do.
const AIRCRAFT_COPY_LETTERS={
  keys:{fuselage:'fus-paint-reg',wing:'wing-reg'},  // one shader program each, shared by every copy
  fallback:0x1a283a,     // ink of a registration given none
  padPx:8,               // between the patches in an atlas, so that its mipmaps do not run one into the next
  lettersScale:0.5,      // a copy's letters at this share of the full texture's resolution
  maxWidthPx:2048,       // an atlas's widest
  bumpInk:140/255,       // AIRCRAFT_REGISTRATION.bumpInk as a texture value
  spots:2,               // registrations per surface (the fuselage's sides; on top of one wing and under the other)
};

// The smallest power of two at least n (mipmaps on WebGL 1 need one).
function powerOfTwoAtLeast(n){let p=1;while(p<n)p*=2;return p;}
// Packs rectangles { w, h } (pixels) in rows, pad apart, no wider than maxWidth: { width, height (powers of two),
// at: [{ x, y }] }.
function packRegistrationSlots(sizes,maxWidth,pad){
  const at=[];let x=pad,y=pad,rowH=0,width=0;
  for(const r of sizes){
    if(x+r.w+pad>maxWidth&&x>pad){x=pad;y+=rowH+pad;rowH=0;}
    at.push({x,y});
    x+=r.w+pad;rowH=Math.max(rowH,r.h);width=Math.max(width,x);
  }
  return {width:powerOfTwoAtLeast(width),height:powerOfTwoAtLeast(y+rowH+pad),at};
}
// A rectangle of a canvas (x, y, w, h pixels from the top) in the texture's uv (flipped: v counts from the bottom),
// as { x: u0, y: v0, z: du, w: dv }.
function uvRectOf(x,y,w,h,width,height){
  return new THREE.Vector4(x/width,1-(y+h)/height,w/width,h/height);
}

// Where everything goes, from the spots and patches of a model's registration (R): made once a model. -> { clean: { width, height,
// slots: [{ patch, x, y }] }, letters: { width, height, slots: [{ surface, spot, patch, x, y }] }, uniforms by
// surface: { regRect, regSlot, regBumpSlot, regLetterSlot } (arrays of Vector4, one a spot) }.
function registrationLayout(R){
  const L=AIRCRAFT_COPY_LETTERS,s=L.lettersScale;
  const clean=[],letters=[];
  for(const name of Object.keys(R)){
    const surface=R[name];
    surface.spots.forEach((spot,i)=>{
      clean.push({name,i,kind:'map',patch:surface.patches.map[i]});
      if(surface.bump)clean.push({name,i,kind:'bump',patch:surface.patches.bump[i]});
      letters.push({name,i,spot,patch:surface.patches.map[i]});
    });
  }
  const cleanPack=packRegistrationSlots(clean.map(e=>({w:e.patch.w,h:e.patch.h})),L.maxWidthPx,L.padPx);
  const lettersPack=packRegistrationSlots(letters.map(e=>({w:Math.ceil(e.patch.w*s),h:Math.ceil(e.patch.h*s)})),L.maxWidthPx,L.padPx);
  const uniforms={};
  for(const name of Object.keys(R))uniforms[name]={regRect:[],regSlot:[],regBumpSlot:[],regLetterSlot:[]};
  clean.forEach((e,k)=>{
    const p=e.patch,at=cleanPack.at[k],u=uniforms[e.name];
    if(e.kind==='map'){
      const image=R[e.name].map.image;
      u.regRect[e.i]=uvRectOf(p.x,p.y,p.w,p.h,image.width,image.height);
      u.regSlot[e.i]=uvRectOf(at.x,at.y,p.w,p.h,cleanPack.width,cleanPack.height);
    } else u.regBumpSlot[e.i]=uvRectOf(at.x,at.y,p.w,p.h,cleanPack.width,cleanPack.height);
  });
  letters.forEach((e,k)=>{
    const p=e.patch,at=lettersPack.at[k];
    uniforms[e.name].regLetterSlot[e.i]=uvRectOf(at.x,at.y,p.w*s,p.h*s,lettersPack.width,lettersPack.height);
  });
  for(const name of Object.keys(R)){
    const u=uniforms[name];
    if(u.regRect.length!==L.spots)throw new Error('aircraft-copies: '+L.spots+' registrations a surface expected');
    if(!u.regBumpSlot.length)u.regBumpSlot=u.regSlot; // no bump of its own (the wing's): never read
  }
  return {
    clean:{width:cleanPack.width,height:cleanPack.height,slots:clean.map((e,k)=>({patch:e.patch,x:cleanPack.at[k].x,y:cleanPack.at[k].y}))},
    letters:{width:lettersPack.width,height:lettersPack.height,slots:letters.map((e,k)=>({spot:e.spot,patch:e.patch,x:lettersPack.at[k].x,y:lettersPack.at[k].y}))},
    uniforms,
  };
}

// A model's clean atlas: made at its first copy, shared by all of them for the rest of the session.
function registrationCleanAtlas(kit){
  if(kit.cleanAtlas)return kit.cleanAtlas;
  const C=kit.layout.clean,canvas=document.createElement('canvas');
  canvas.width=C.width;canvas.height=C.height;
  const ctx=canvas.getContext('2d');
  for(const slot of C.slots)ctx.putImageData(slot.patch.image,slot.x,slot.y);
  kit.cleanAtlas=new THREE.CanvasTexture(canvas);
  kit.cleanAtlas.anisotropy=kit.view.registration.fuselage.map.anisotropy;
  return kit.cleanAtlas;
}

const REGISTRATION_SHADER={
  common:[
    '#define REG_SPOTS '+AIRCRAFT_COPY_LETTERS.spots,
    'uniform vec3 regInk;uniform sampler2D regClean;uniform sampler2D regLetters;',
    'uniform vec4 regRect[REG_SPOTS];uniform vec4 regSlot[REG_SPOTS];uniform vec4 regBumpSlot[REG_SPOTS];uniform vec4 regLetterSlot[REG_SPOTS];',
    'float regInside(vec2 uv,vec4 r){vec2 q=step(r.xy,uv)*step(uv,r.xy+r.zw);return q.x*q.y;}',
    'vec2 regAt(vec2 uv,vec4 r,vec4 s){return s.xy+(uv-r.xy)/r.zw*s.zw;}',
  ].join('\n'),
  // every texture read happens everywhere (no read inside a branch), so the mipmaps are right at the edges
  map:[
    'float regMask=0.0;',
    '#ifdef USE_MAP',
    // the map is an sRGB texture (read as linear light); the clean atlas holds bump patches too, so it is plain data
    // and its colour patches are decoded here
    'vec4 texelColor=texture2D(map,vMapUv);',
    'for(int i=0;i<REG_SPOTS;i++){',
    '  float inside=regInside(vMapUv,regRect[i]);',
    '  texelColor=mix(texelColor,sRGBTransferEOTF(texture2D(regClean,regAt(vMapUv,regRect[i],regSlot[i]))),inside);',
    '  regMask=max(regMask,inside*texture2D(regLetters,regAt(vMapUv,regRect[i],regLetterSlot[i])).a);',
    '}',
    'diffuseColor.rgb*=texelColor.rgb;',
    '#endif',
  ].join('\n'),
  bump:[
    'vec4 regBump(vec2 uv){',
    '  vec4 b=texture2D(bumpMap,uv);',
    '  for(int i=0;i<REG_SPOTS;i++){',
    '    float inside=regInside(uv,regRect[i]);',
    '    vec4 clean=texture2D(regClean,regAt(uv,regRect[i],regBumpSlot[i]));',
    '    float m=texture2D(regLetters,regAt(uv,regRect[i],regLetterSlot[i])).a;',
    '    b=mix(b,mix(clean,vec4('+AIRCRAFT_COPY_LETTERS.bumpInk.toFixed(6)+'),m),inside);',
    '  }',
    '  return b;',
    '}',
  ].join('\n'),
};
function withRegistrationLetters(fragmentShader,bump){
  let out=fragmentShader
    .replace('#include <common>','#include <common>\n'+REGISTRATION_SHADER.common)
    .replace('#include <map_fragment>',REGISTRATION_SHADER.map)
    .replace('#include <alphamap_fragment>','diffuseColor.rgb=mix(diffuseColor.rgb,regInk,regMask);\n#include <alphamap_fragment>');
  if(bump){
    const chunk=THREE.ShaderChunk.bumpmap_pars_fragment.split('texture2D( bumpMap, ').join('regBump( ')
      .replace('uniform float bumpScale;','uniform float bumpScale;\n'+REGISTRATION_SHADER.bump);
    out=out.replace('#include <bumpmap_pars_fragment>',chunk);
  }
  return out;
}
// A copy of a surface's material (the model's registration.fuselage or .wing) on the model's own textures, reading
// the clean atlas and the letters texture given inside the registrations' rectangles, in the ink uniform given.
function registrationMaterial(kit,name,clean,letters,ink){
  const surface=kit.view.registration[name],u=kit.layout.uniforms[name];
  const material=surface.material.clone();
  const uniforms={regInk:ink,regClean:{value:clean},regLetters:{value:letters},
    regRect:{value:u.regRect},regSlot:{value:u.regSlot},regBumpSlot:{value:u.regBumpSlot},regLetterSlot:{value:u.regLetterSlot}};
  const own=surface.hook,bump=!!surface.bump;
  material.onBeforeCompile=(shader,r)=>{
    if(own)own(shader,r);
    Object.assign(shader.uniforms,uniforms);
    shader.fragmentShader=withRegistrationLetters(shader.fragmentShader,bump);
  };
  material.customProgramCacheKey=()=>AIRCRAFT_COPY_LETTERS.keys[name];
  return material;
}

// A copy's own lettering: its letters canvas and texture, the ink, and its fuselage and wing materials, put on the
// meshes under root that wear the player's. -> { canvas, texture, ink, materials }.
function ownRegistration(root,kit){
  const Lt=kit.layout.letters,canvas=document.createElement('canvas');
  canvas.width=Lt.width;canvas.height=Lt.height;
  const texture=new THREE.CanvasTexture(canvas);
  const ink={value:lin(AIRCRAFT_COPY_LETTERS.fallback)},clean=registrationCleanAtlas(kit),R=kit.view.registration;
  const swap=new Map(Object.keys(R).map(name=>[R[name].material,registrationMaterial(kit,name,clean,texture,ink)]));
  root.traverse(o=>{if(o.isMesh&&swap.has(o.material))o.material=swap.get(o.material);});
  return {canvas,texture,ink,layout:Lt,materials:[...swap.values()]};
}

// Draws text (cleanRegistration's) as the copy's letters mask, in ink (0xRRGGBB).
function paintCopyRegistration(lettering,text,ink){
  const Lt=lettering.layout,s=AIRCRAFT_COPY_LETTERS.lettersScale,ctx=lettering.canvas.getContext('2d');
  lettering.ink.value.copy(lin(ink));
  ctx.clearRect(0,0,Lt.width,Lt.height);
  if(text){
    for(const slot of Lt.slots){
      ctx.save();
      ctx.translate(slot.x,slot.y);ctx.scale(s,s);ctx.translate(-slot.patch.x,-slot.patch.y);
      drawRegistration(ctx,slot.spot,text,'#fff',registrationStretch(ctx,slot.spot,text));
      ctx.restore();
    }
  }
  lettering.texture.needsUpdate=true;
}
// The registration a copy may be given: { text, ink } -> { text (cleanRegistration's), ink (0xRRGGBB) }.
function copyRegistration(spec){
  const ink=spec&&Number.isInteger(spec.ink)&&spec.ink>=0&&spec.ink<=0xffffff?spec.ink:AIRCRAFT_COPY_LETTERS.fallback;
  return {text:cleanRegistration(spec&&spec.text),ink};
}
// What the copies' lettering costs on the GPU, in bytes (RGBA, with mipmaps): { shared, eachCopy }, for the copies
// of one model (id; the Beaver's when left out).
function aircraftCopyLetteringBytes(id){
  const bytes=(w,h)=>Math.round(w*h*4*4/3),layout=aircraftCopyKit(id).layout;
  return {shared:bytes(layout.clean.width,layout.clean.height),eachCopy:bytes(layout.letters.width,layout.letters.height)};
}

// The copies' shader programs compile while the game loads (warmup.js), with the Beaver's own textures standing in
// (every model's lettering runs on the same two programs).
addWarmUpMaterials(Object.keys(plane.registration).map(name=>{
  const map=plane.registration[name].map;
  return registrationMaterial(aircraftCopyKit('beaver'),name,map,map,{value:lin(AIRCRAFT_COPY_LETTERS.fallback)});
}));

// A copy of an aircraft model. look: { model, span, length, paint } (js/api/aircraft.js aircraftLook; the model is
// the copy's for good: a later setLook changes its paint and proportions only); registration:
// { text, ink } (copyRegistration; none: no letters). Returns
//   root           the THREE group to place (position and quaternion as the physics state's pos and q)
//   setLook(look)  another paint and proportions
//   setRegistration({ text, ink })   other letters (capitals, digits, dashes; at most 8) in ink 0xRRGGBB
//   animate(state, controls, timeS, dt)   propeller, control surfaces, flaps, strobes and beacon from a flight state
//   dispose()      frees what the copy owns (the shared geometries and materials stay)
function buildAircraftCopy(look,registration){
  const kit=aircraftCopyKit(window.SeaplaneApi.aircraftLook(look).model),view=kit.view;
  const root=new THREE.Group(),model=view.model.clone(true);
  root.add(model);
  const P=kit.paths,find=path=>followPartPath(model,path);
  const parts={model};
  // sFL..sAR are the inner groups the model deflects (aircraft-model.js deflect): the same here
  for(const name of AIRCRAFT_COPY_SINGLE_PARTS)parts[name]=find(P[name]);
  for(const name of ['props','discs','blades'])parts[name]=P[name].map(find);
  parts.strobes=P.strobes.map(l=>({m:find(l.m),sp:find(l.sp)}));
  parts.beacon={m:find(P.beacon.m),sp:find(P.beacon.sp),base:view.beacon.base};
  const own=ownPaintedParts(root,kit);
  const lettering=ownRegistration(root,kit);
  own.materials.push(...lettering.materials);own.textures.push(lettering.texture);
  const discMaterial=parts.discs[0].material.clone();own.materials.push(discMaterial);
  for(const disc of parts.discs)disc.material=discMaterial;
  parts.beacon.m.material=parts.beacon.m.material.clone();own.materials.push(parts.beacon.m.material);
  const work=findAircraftPaintwork(parts.model);
  prepObj(root);
  let lookKey='';
  function setLook(spec){
    const next=window.SeaplaneApi.aircraftLook(spec);
    const key=JSON.stringify(next);
    if(key===lookKey)return;
    lookKey=key;
    scaleAircraftModel(parts.model,next.span,next.length);
    paintAircraftWork(work,next.paint);
  }
  let registrationKey=null;
  function setRegistration(spec){
    const next=copyRegistration(spec),key=JSON.stringify(next);
    if(key===registrationKey)return;
    registrationKey=key;
    paintCopyRegistration(lettering,next.text,next.ink);
  }
  setLook(look);
  setRegistration(registration);
  return {root,setLook,setRegistration,registration:()=>JSON.parse(registrationKey),
    animate:(s,c,timeS,dt)=>animateAircraftCopy(parts,s,c,timeS,dt),dispose:()=>disposeAircraftCopy(root,own)};
}

// What renderFrame does for the player's aircraft (js/core/main.js), for a copy: s the flight state, c the controls
// ({ pitch, roll, yaw }), timeS the clock of its lights (an aircraft's own phase), dt the seconds since the last call.
function animateAircraftCopy(parts,s,c,timeS,dt){
  for(let i=0;i<parts.props.length;i++)parts.props[i].rotation.z+=(s.crashed?0:s.rpm*95)*dt;
  const blur=clamp((s.rpm-0.3)/0.4,0,1);
  parts.discs[0].material.opacity=blur*0.9; // one material for a copy's discs
  for(let i=0;i<parts.blades.length;i++)parts.blades[i].visible=blur<0.85;
  const fd=s.flapPos/2*32*D2R;
  parts.sFL.rotation.x=fd;parts.sFR.rotation.x=fd;
  parts.sAL.rotation.x=c.roll*14*D2R;parts.sAR.rotation.x=-c.roll*14*D2R;
  parts.elevP.rotation.x=-c.pitch*20*D2R;
  parts.rudP.rotation.y=clamp(c.yaw+(s.onWater?c.roll*0.9:c.roll*0.22),-1,1)*22*D2R;
  const phase=timeS%1.3,flash=phase<0.06||(phase>0.16&&phase<0.2);
  for(let i=0;i<parts.strobes.length;i++){const l=parts.strobes[i];l.m.visible=flash;l.sp.scale.setScalar(flash?1.0:0.01);}
  const beat=Math.max(0,Math.sin(timeS*5.5))**8;
  parts.beacon.sp.scale.setScalar(0.12+beat*0.6);
  parts.beacon.m.material.color.copy(parts.beacon.base).multiplyScalar(0.15+beat);
}

function disposeAircraftCopy(root,own){
  if(root.parent)root.parent.remove(root);
  for(const g of own.geometries)g.dispose();
  for(const m of own.materials)m.dispose();
  for(const t of own.textures)t.dispose();
}
