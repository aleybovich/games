'use strict';
/* js/core/aircraft-copies.js: copies of the aircraft model for other aircraft (the air traffic feature,
   sim.world.aircraftCopy, ARCHITECTURE 4.26). A copy shares the player's geometries and materials, so it costs little
   memory and no shader program but the two of its lettering (compiled while the game loads); what it paints, scales
   or animates on its own is its own: the painted geometries
   and materials (its paint scheme), the propeller disc's and the beacon's materials (they fade and blink per aircraft),
   its moving parts and its lights, and its registration: its own colour and bump textures for the fuselage and the
   wing, the player's without the player's registration (C-GFLT), with the copy's drawn where that was
   (aircraft-registration.js). Looks only, as aircraft-look.js: nothing here is read by the physics. */

// Where the moving parts and the lights sit in the player's model, as child indices from plane.root: a copy made with
// clone(true) has the same tree, so the same paths find its own parts.
function aircraftPartPath(object){
  const path=[];
  for(let o=object;o&&o!==plane.root;o=o.parent)path.unshift(o.parent.children.indexOf(o));
  return path;
}
function followPartPath(root,path){
  let o=root;
  for(let i=0;i<path.length;i++)o=o.children[path[i]];
  return o;
}
const AIRCRAFT_COPY_PATHS=(()=>{
  const light=l=>({m:aircraftPartPath(l.m),sp:aircraftPartPath(l.sp)});
  const paths={};
  for(const name of ['model','prop','disc','sFL','sFR','sAL','sAR','elevP','rudP'])paths[name]=aircraftPartPath(plane[name]);
  paths.blades=plane.blades.map(aircraftPartPath);
  paths.strobes=plane.strobes.map(light);
  paths.beacon=light(plane.beacon);
  return paths;
})();
// The geometries and materials that carry paint on the player's model: a copy gets its own of these.
const AIRCRAFT_PAINTED=(()=>{
  const geometries=new Set(aircraftPaintwork.geometries.map(e=>e.geometry));
  const materials=new Set(aircraftPaintwork.materials.map(e=>e.material));
  return {geometries,materials};
})();

// Gives the copy under root its own painted geometries and materials (one copy of each, shared within the copy).
function ownPaintedParts(root){
  const geometries=new Map(),materials=new Map();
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
// A copy's letters are not painted into the colour texture but cut out of its alpha: its shader puts the ink there,
// after the paint, so a registration can be lighter than the paint under it (cream letters on a dark green aircraft).
const AIRCRAFT_COPY_INK={
  keys:{fuselage:'fus-paint-reg',wing:'wing-reg'},  // one shader program each, shared by every copy
  fallback:0x1a283a,                                // ink of a registration given none
};
function withRegistrationInk(fragmentShader){
  return fragmentShader
    .replace('#include <common>','#include <common>\nuniform vec3 regInk;')
    .replace('#include <map_fragment>',[
      'float regMask=0.0;',
      '#ifdef USE_MAP',
      'vec4 texelColor=texture2D(map,vUv);',
      'regMask=1.0-texelColor.a;',
      'texelColor=mapTexelToLinear(texelColor);',
      'diffuseColor.rgb*=texelColor.rgb;',
      '#endif',
    ].join('\n'))
    .replace('#include <alphamap_fragment>','diffuseColor.rgb=mix(diffuseColor.rgb,regInk,regMask);\n#include <alphamap_fragment>');
}
// A copy of a surface's material (plane.registration.fuselage or .wing) on the given textures, with the ink:
// { material, ink (its uniform) }.
function registrationMaterial(surface,map,bump,key){
  const material=surface.material.clone();
  material.map=map;
  if(bump)material.bumpMap=bump;
  const ink={value:lin(AIRCRAFT_COPY_INK.fallback)};
  const own=surface.hook;
  material.onBeforeCompile=(shader,r)=>{
    if(own)own(shader,r);
    shader.uniforms.regInk=ink;
    shader.fragmentShader=withRegistrationInk(shader.fragmentShader);
  };
  material.customProgramCacheKey=()=>key;
  return {material,ink};
}

// The player's textures without the player's registration (the patches kept under it put back): made at the first
// copy, the image every copy's own textures start from.
let aircraftRegistrationBlanks=null;
function registrationBlankCanvas(source,patches){
  const canvas=document.createElement('canvas');
  canvas.width=source.width;canvas.height=source.height;
  const ctx=canvas.getContext('2d');
  ctx.drawImage(source,0,0);
  for(const p of patches)ctx.putImageData(p.image,p.x,p.y);
  return canvas;
}
function registrationBlanks(){
  if(aircraftRegistrationBlanks)return aircraftRegistrationBlanks;
  const R=plane.registration,blanks={};
  for(const name of Object.keys(R)){
    const surface=R[name];
    blanks[name]={
      map:registrationBlankCanvas(surface.map.image,surface.patches.map),
      bump:surface.bump?registrationBlankCanvas(surface.bump.image,surface.patches.bump):null,
    };
  }
  aircraftRegistrationBlanks=blanks;
  return blanks;
}
// A texture of the copy's own on canvas, set up as the player's texture `like` is.
function ownTexture(like,canvas){
  const texture=new THREE.CanvasTexture(canvas);
  texture.encoding=like.encoding;texture.anisotropy=like.anisotropy;
  return texture;
}

// Gives the copy under root its own registration textures and materials: [{ surface, material, ink, map, bump }].
function ownRegistration(root){
  const R=plane.registration,blanks=registrationBlanks(),parts=[];
  for(const name of Object.keys(R)){
    const surface=R[name],blank=blanks[name];
    const map=ownTexture(surface.map,blank.map),bump=blank.bump?ownTexture(surface.bump,blank.bump):null;
    const {material,ink}=registrationMaterial(surface,map,bump,AIRCRAFT_COPY_INK.keys[name]);
    parts.push({surface,material,ink,map,bump});
  }
  root.traverse(o=>{
    if(!o.isMesh)return;
    for(const part of parts)if(o.material===part.surface.material)o.material=part.material;
  });
  return parts;
}

// The canvas of one patch: what lies under the registration at spot, and text on it (fill null: cut out of the
// alpha, for the ink; otherwise drawn in fill).
function registrationPatchCanvas(patch,spot,text,fill){
  const canvas=document.createElement('canvas');
  canvas.width=patch.w;canvas.height=patch.h;
  const ctx=canvas.getContext('2d');
  ctx.putImageData(patch.image,0,0);
  if(text){
    ctx.save();ctx.translate(-patch.x,-patch.y);
    if(fill===null)ctx.globalCompositeOperation='destination-out';
    drawRegistration(ctx,spot,text,fill||'#000',registrationStretch(ctx,spot,text));
    ctx.restore();
  }
  return canvas;
}
// Writes the patches' canvases into the texture on the GPU (only those pixels: no whole texture is sent again; its
// mipmaps are made again once, after the last).
function uploadRegistrationPatches(texture,patches,canvases){
  const height=texture.image.height,mipmaps=texture.generateMipmaps;
  for(let i=0;i<patches.length;i++){
    const p=patches[i];
    texture.generateMipmaps=mipmaps&&i===patches.length-1;
    // the texture is flipped (flipY): its rows count from the canvas's bottom
    renderer.copyTextureToTexture(new THREE.Vector2(p.x,height-p.y-p.h),new THREE.CanvasTexture(canvases[i]),texture);
  }
  texture.generateMipmaps=mipmaps;
}
// Paints text (cleanRegistration's) in ink (0xRRGGBB) on the copy's own registration parts.
function paintCopyRegistration(parts,text,ink){
  for(const part of parts){
    part.ink.value.copy(lin(ink));
    const {spots,patches}=part.surface;
    uploadRegistrationPatches(part.map,patches.map,spots.map((spot,i)=>registrationPatchCanvas(patches.map[i],spot,text,null)));
    if(part.bump)uploadRegistrationPatches(part.bump,patches.bump,spots.map((spot,i)=>registrationPatchCanvas(patches.bump[i],spot,text,AIRCRAFT_REGISTRATION.bumpInk)));
  }
}
// The registration a copy may be given: { text, ink } -> { text (cleanRegistration's), ink (0xRRGGBB) }.
function copyRegistration(spec){
  const ink=spec&&Number.isInteger(spec.ink)&&spec.ink>=0&&spec.ink<=0xffffff?spec.ink:AIRCRAFT_COPY_INK.fallback;
  return {text:cleanRegistration(spec&&spec.text),ink};
}

// The copies' shader programs compile while the game loads (warmup.js), on the player's own textures.
addWarmUpMaterials(Object.keys(plane.registration).map(name=>{
  const surface=plane.registration[name];
  return registrationMaterial(surface,surface.map,surface.bump,AIRCRAFT_COPY_INK.keys[name]).material;
}));

// A copy of the aircraft model. look: { span, length, paint } (js/api/aircraft.js aircraftLook); registration:
// { text, ink } (copyRegistration; none: no letters). Returns
//   root           the THREE group to place (position and quaternion as the physics state's pos and q)
//   setLook(look)  another paint and proportions
//   setRegistration({ text, ink })   other letters (capitals, digits, dashes; at most 8) in ink 0xRRGGBB
//   animate(state, controls, timeS, dt)   propeller, control surfaces, flaps, strobes and beacon from a flight state
//   dispose()      frees what the copy owns (the shared geometries and materials stay)
function buildAircraftCopy(look,registration){
  const root=plane.root.clone(true);
  root.position.set(0,0,0);root.quaternion.identity();
  const P=AIRCRAFT_COPY_PATHS,find=path=>followPartPath(root,path);
  const parts={};
  for(const name of ['model','prop','disc','sFL','sFR','sAL','sAR','elevP','rudP'])parts[name]=find(P[name]);
  // sFL..sAR are the inner groups the player's model deflects (aircraft-model.js deflect): the same here
  parts.blades=P.blades.map(find);
  parts.strobes=P.strobes.map(l=>({m:find(l.m),sp:find(l.sp)}));
  parts.beacon={m:find(P.beacon.m),sp:find(P.beacon.sp),base:plane.beacon.base};
  const own=ownPaintedParts(root);
  const lettering=ownRegistration(root);
  for(const part of lettering){own.materials.push(part.material);own.textures.push(part.map);if(part.bump)own.textures.push(part.bump);}
  parts.disc.material=parts.disc.material.clone();own.materials.push(parts.disc.material);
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
  parts.prop.rotation.z+=(s.crashed?0:s.rpm*95)*dt;
  const blur=clamp((s.rpm-0.3)/0.4,0,1);
  parts.disc.material.opacity=blur*0.9;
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
