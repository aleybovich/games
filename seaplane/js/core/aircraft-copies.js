'use strict';
/* js/core/aircraft-copies.js: copies of the aircraft model for other aircraft (the air traffic feature,
   sim.world.aircraftCopy, ARCHITECTURE 4.26). A copy is of one model (the Beaver, or the Sea Eagle: its look's `model`,
   js/api/airframes.js) and shares that model's geometries, materials and textures, so it costs little memory and no
   shader program of its own; what it paints, scales or animates is its own: the painted geometries and materials (its
   paint scheme), the propeller disc's and the beacon's materials (they fade and blink per aircraft), its moving parts,
   its lights and its letters (aircraft-registration.js). Looks only, as aircraft-look.js: nothing here is read by the
   physics. */
const AIRCRAFT_COPY={
  lettersScale:0.5,      // a copy's letters at this share of the paint texture's resolution (the player's: 1)
};
// The place of the letters on each model, worked out at its first copy.
const AIRCRAFT_COPY_LAYOUTS={};
function aircraftCopyLayout(view){
  return AIRCRAFT_COPY_LAYOUTS[view.id]||(AIRCRAFT_COPY_LAYOUTS[view.id]=registrationLayout(view.registration,AIRCRAFT_COPY.lettersScale));
}

/* Gives the meshes of a copy their own painted geometries and materials (one of each, shared within the copy), in the
   paint the model was built with, whatever the player's own paint is now. -> { geometries, materials }: what it owns. */
function ownPaintedParts(meshes,work){
  const colors=new Map(work.geometries.map(e=>[e.geometry,e.original])),paint=new Map(work.materials.map(e=>[e.material,e.original]));
  const geometries=new Map(),materials=new Map();
  for(const mesh of meshes){
    const g=mesh.geometry,m=mesh.material;
    if(colors.has(g)){
      if(geometries.has(g))geometries.get(g).applyToMesh(mesh);
      else{mesh.makeGeometryUnique();mesh.geometry.setVerticesData('color',new Float32Array(colors.get(g)));geometries.set(g,mesh.geometry);}
    }
    if(paint.has(m)){
      if(!materials.has(m)){const own=m.clone(m.name);own.albedoColor=paint.get(m).clone();materials.set(m,own);}
      mesh.material=materials.get(m);
    }
  }
  return {materials:[...materials.values()]};
}

// The registration a copy may be given: { text, ink } -> { text (cleanRegistration's), ink (0xRRGGBB) }.
function copyRegistration(spec){
  const ink=spec&&Number.isInteger(spec.ink)&&spec.ink>=0&&spec.ink<=0xffffff?spec.ink:AIRCRAFT_REGISTRATION.ink;
  return {text:cleanRegistration(spec&&spec.text),ink};
}
// What a copy's letters cost on the GPU, in bytes (RGBA, with mipmaps), for the copies of one model (id; the
// Beaver's when left out).
function aircraftCopyLetteringBytes(id){
  const layout=aircraftCopyLayout(aircraftModel(id));
  return {shared:0,eachCopy:Math.round(layout.width*layout.height*4*4/3)};
}

// A copy of an aircraft model. look: { model, span, length, paint } (js/api/aircraft.js aircraftLook; the model is
// the copy's for good: a later setLook changes its paint and proportions only); registration:
// { text, ink } (copyRegistration; none: no letters). Returns
//   root           the node to place (placeNode, turnNode: the physics state's pos and q)
//   setLook(look)  another paint and proportions
//   setRegistration({ text, ink })   other letters (capitals, digits, dashes; at most 8) in ink 0xRRGGBB
//   animate(state, controls, timeS, dt)   propeller, control surfaces, flaps, strobes and beacon from a flight state
//   dispose()      frees what the copy owns (the shared geometries and materials stay)
function buildAircraftCopy(look,registration){
  const view=aircraftModel(window.SeaplaneApi.aircraftLook(look).model);
  const root=group(null,'aircraftCopy'),twins=new Map(),model=twinOf(view.model,root,twins);
  model.metadata=view.model.metadata;model.setEnabled(true);
  const twin=o=>twins.get(o),parts={model};
  for(const name of ['sFL','sFR','sAL','sAR','elevP','rudP'])parts[name]=twin(view[name]);
  for(const name of ['props','discs','blades'])parts[name]=view[name].map(twin);
  parts.strobes=view.strobes.map(l=>({m:twin(l.m),sp:twin(l.sp)}));
  parts.beacon={m:twin(view.beacon.m),sp:twin(view.beacon.sp),base:view.beacon.base};
  const meshes=meshesUnder(root),own=ownPaintedParts(meshes,view.paintwork);
  // its letters, on a paint of its own for the surfaces that carry them
  const lettering=makeLettering(aircraftCopyLayout(view)),R=view.registration;
  for(const name in R){const m=twin(R[name].mesh).material=R[name].paint(lettering);own.materials.push(m);}
  const discMaterial=propBlurMaterial(view.disc.material.albedoTexture);own.materials.push(discMaterial);
  for(const disc of parts.discs)disc.material=discMaterial;
  parts.beacon.m.material=unlit({name:'lamp',color:view.beacon.base});own.materials.push(parts.beacon.m.material);
  const work=findAircraftPaintwork(parts.model);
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
    paintRegistration(lettering,next.text,next.ink);
  }
  setLook(look);
  setRegistration(registration);
  return {root,setLook,setRegistration,registration:()=>JSON.parse(registrationKey),
    animate:(s,c,timeS,dt)=>animateAircraftCopy(parts,s,c,timeS,dt),dispose:()=>disposeAircraftCopy(root,own,lettering)};
}

// What renderFrame does for the player's aircraft (js/core/main.js), for a copy: s the flight state, c the controls
// ({ pitch, roll, yaw }), timeS the clock of its lights (an aircraft's own phase), dt the seconds since the last call.
function animateAircraftCopy(parts,s,c,timeS,dt){
  for(let i=0;i<parts.props.length;i++)parts.props[i].rotation.z+=(s.crashed?0:s.rpm*95)*dt;
  const blur=clamp((s.rpm-0.3)/0.4,0,1);
  setOpacity(parts.discs[0].material,blur*0.9); // one material for a copy's discs
  for(let i=0;i<parts.blades.length;i++)parts.blades[i].setEnabled(blur<0.85);
  const fd=s.flapPos/2*32*D2R;
  parts.sFL.rotation.x=fd;parts.sFR.rotation.x=fd;
  parts.sAL.rotation.x=c.roll*14*D2R;parts.sAR.rotation.x=-c.roll*14*D2R;
  parts.elevP.rotation.x=-c.pitch*20*D2R;
  parts.rudP.rotation.y=clamp(c.yaw+(s.onWater?c.roll*0.9:c.roll*0.22),-1,1)*22*D2R;
  const phase=timeS%1.3,flash=phase<0.06||(phase>0.16&&phase<0.2);
  for(let i=0;i<parts.strobes.length;i++){const l=parts.strobes[i];l.m.setEnabled(flash);scaleNode(l.sp,flash?1.0:0.01);}
  const beat=Math.max(0,Math.sin(timeS*5.5))**8;
  scaleNode(parts.beacon.sp,0.12+beat*0.6);
  parts.beacon.base.scaleToRef(0.15+beat,parts.beacon.m.material.albedoColor);
}

// Frees what the copy owns: its nodes (a shared geometry stays while another mesh shows it), materials and letters.
function disposeAircraftCopy(root,own,lettering){
  removeNode(root);
  for(const m of own.materials)m.dispose(false,false);
  lettering.texture.dispose();
}
