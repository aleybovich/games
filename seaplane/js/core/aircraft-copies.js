'use strict';
/* js/core/aircraft-copies.js: copies of the aircraft model for other aircraft (the air traffic feature,
   sim.world.aircraftCopy, ARCHITECTURE 4.26). A copy shares the player's geometries and materials, so it costs no new
   shader program and little memory; what it paints, scales or animates on its own is its own: the painted geometries
   and materials (its paint scheme), the propeller disc's and the beacon's materials (they fade and blink per aircraft),
   its moving parts and its lights. Looks only, as aircraft-look.js: nothing here is read by the physics. */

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
  return {geometries:[...geometries.values()],materials:[...materials.values()]};
}

// A copy of the aircraft model. look: { span, length, paint } (js/api/aircraft.js aircraftLook). Returns
//   root           the THREE group to place (position and quaternion as the physics state's pos and q)
//   setLook(look)  another paint and proportions
//   animate(state, controls, timeS, dt)   propeller, control surfaces, flaps, strobes and beacon from a flight state
//   dispose()      frees what the copy owns (the shared geometries and materials stay)
function buildAircraftCopy(look){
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
  setLook(look);
  return {root,setLook,animate:(s,c,timeS,dt)=>animateAircraftCopy(parts,s,c,timeS,dt),dispose:()=>disposeAircraftCopy(root,own)};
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
}
