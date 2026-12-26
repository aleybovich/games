'use strict';
/* js/core/aircraft-look.js: how the aircraft looks, changed at run time: which model is drawn (the Beaver or the
   Sea Eagle), its proportions (a wider span, a longer fuselage) and its paint (four colours). sim.aircraft.setLook(look) sets it,
   sim.aircraft.look() reads it; the look itself (what is allowed, the default) is js/api/aircraft.js.
   Looks only: the flight physics never reads any of this. The default look changes nothing at all: the scale
   stays exactly 1 and no colour is written, so the original aircraft is drawn bit for bit as before. */

const AIRCRAFT_LOOK={
  // the paint the Beaver is built with (js/core/aircraft-model.js): what each part of a paint scheme replaces. A
  // model built in other colours says which in model.metadata.basePaint (the Sea Eagle: SEA_EAGLE.paint).
  basePaint:{body:0xdcdeda,accent:0x9e1b1d,trim:0xd29a32,nose:0x1a283a},
  colorMatch:1e-4,  // a vertex or material colour this close to a base colour is that part of the scheme
  keelY:AIRFRAME_MODEL_KEEL_Y, // lowest point of the Beaver's floats in its model space (a model's own: model.metadata.keelY)
};

// Everything on a model that wears one of the four colours it is built with (its own basePaint, else the Beaver's):
// vertex colours (fuselage, wing, tail, propeller tips) and plain painted materials (control surfaces, tips, cowl
// lip, rudder band). Found once per model: the player's here, a copy's in aircraft-copies.js.
function findAircraftPaintwork(model){
  const keys=Object.keys(AIRCRAFT_LOOK.basePaint),own=model.metadata.basePaint||AIRCRAFT_LOOK.basePaint;
  const base=keys.map(key=>lin(own[key]));
  const near=(a,b)=>Math.abs(a-b)<AIRCRAFT_LOOK.colorMatch;
  // which part of the scheme the colour (r,g,b) is: an index into keys, or -1
  const partOf=(r,g,b)=>base.findIndex(c=>near(c.r,r)&&near(c.g,g)&&near(c.b,b));
  const geometries=[],materials=[];
  const seenGeometries=new Set(),seenMaterials=new Set();
  const noteGeometry=mesh=>{
    const geometry=mesh.geometry;
    if(!geometry||seenGeometries.has(geometry))return;
    seenGeometries.add(geometry);
    const colors=geometry.getVerticesData('color');
    if(!colors)return;
    const count=colors.length/4,parts=new Int8Array(count);let painted=0;
    for(let i=0;i<count;i++){parts[i]=partOf(colors[i*4],colors[i*4+1],colors[i*4+2]);if(parts[i]>=0)painted++;}
    if(painted)geometries.push({mesh,geometry,parts,original:new Float32Array(colors)});
  };
  const noteMaterial=(material,painted)=>{
    if(!material||painted||seenMaterials.has(material)||!material.albedoColor)return; // vertex colours carry the paint there
    seenMaterials.add(material);
    const c=material.albedoColor,part=partOf(c.r,c.g,c.b);
    if(part>=0)materials.push({material,part,original:c.clone()});
  };
  for(const mesh of meshesUnder(model)){
    noteGeometry(mesh);
    noteMaterial(mesh.material,mesh.isVerticesDataPresent('color'));
  }
  return {keys,geometries,materials};
}

/* ---- the models: one per airframe (js/api/airframes.js), the player's `plane` shows one of them ---- */
// What `plane` holds of the model it shows: the model and the parts the game drives by name.
const AIRCRAFT_VIEW_PARTS=['id','model','prop','props','blades','disc','discs','sFL','sFR','sAL','sAR','elevP','rudP','interior','strobes','beacon','registration','lettering'];
function aircraftViewOf(source){
  const view={};
  for(const name of AIRCRAFT_VIEW_PARTS)view[name]=source[name];
  view.paintwork=findAircraftPaintwork(view.model);
  return view;
}
const AIRCRAFT_MODELS={beaver:aircraftViewOf(plane)};
const AIRCRAFT_MODEL_BUILDERS={seaeagle:()=>buildSeaEagle(plane.kit,plane.root)};
// The model of an airframe: built when first wanted (a model nobody flies costs nothing), then kept.
function aircraftModel(id){
  const key=AIRCRAFT_MODEL_BUILDERS[id]?id:'beaver';
  if(!AIRCRAFT_MODELS[key]){
    const view=aircraftViewOf(AIRCRAFT_MODEL_BUILDERS[key]());
    view.model.setEnabled(false);
    AIRCRAFT_MODELS[key]=view;
  }
  return AIRCRAFT_MODELS[key];
}
// Shows the model of an airframe as the player's aircraft in place of the one shown, in the paint and at the
// size it was built with, and points `plane` at its parts.
function showAircraftModel(id){
  const view=aircraftModel(id);
  if(view.model===plane.model)return;
  paintAircraftWork(aircraftPaintwork,null);scaleAircraftModel(plane.model,1,1);
  plane.model.setEnabled(false);view.model.setEnabled(true);
  for(const name of AIRCRAFT_VIEW_PARTS)plane[name]=view[name];
  aircraftPaintwork=view.paintwork;
}
// The paintwork of the model the player's aircraft shows.
let aircraftPaintwork=AIRCRAFT_MODELS.beaver.paintwork;

// The colours of a paint scheme by part index (linear), null where the part keeps its own. paint: null or { body, ... }.
function aircraftPaintColors(paint){
  return Object.keys(AIRCRAFT_LOOK.basePaint).map(key=>(paint&&paint[key]!=null?lin(paint[key]):null));
}

// Writes a paint scheme onto the model (null: the paint it was built with).
function paintAircraft(paint){paintAircraftWork(aircraftPaintwork,paint);}
// ... onto the paintwork of any model (findAircraftPaintwork).
function paintAircraftWork(work,paint){
  const colors=aircraftPaintColors(paint);
  for(const entry of work.geometries){
    const list=new Float32Array(entry.original);
    for(let i=0;i<entry.parts.length;i++){
      const color=entry.parts[i]>=0?colors[entry.parts[i]]:null;
      if(color){list[i*4]=color.r;list[i*4+1]=color.g;list[i*4+2]=color.b;}
    }
    entry.geometry.setVerticesData('color',list);
  }
  for(const entry of work.materials)entry.material.albedoColor=(colors[entry.part]||entry.original).clone();
}

// Sets the model's proportions: span scales it sideways and in height alike (so the propeller disc stays round),
// length along the fuselage. The floats keep their keel where it was, so the aircraft still sits on the water.
function scaleAircraft(span,length){scaleAircraftModel(plane.model,span,length);}
function scaleAircraftModel(model,span,length){
  model.scaling.set(span,span,length);
  model.position.y=model.metadata.baseY+model.metadata.keelY*(1-span);
}

let aircraftLookNow=window.SeaplaneApi.aircraftLook(null);
let aircraftLookKey=JSON.stringify(aircraftLookNow);

// Applies a look (js/api/aircraft.js aircraftLook: anything missing or bad is the default). Returns the look now.
// Asking for the look that is on already does nothing, so callers may set it as often as they like.
function setAircraftLook(spec){
  const next=window.SeaplaneApi.aircraftLook(spec);
  const key=JSON.stringify(next);
  if(key===aircraftLookKey)return aircraftLookNow;
  if(next.model!==aircraftLookNow.model){
    showAircraftModel(next.model); // as built: scale 1, its own paint
    aircraftLookNow=window.SeaplaneApi.aircraftLook({model:next.model});
    SIM.emit('aircraft:model',{model:next.model});
  }
  if(next.span!==aircraftLookNow.span||next.length!==aircraftLookNow.length)scaleAircraft(next.span,next.length);
  if(JSON.stringify(next.paint)!==JSON.stringify(aircraftLookNow.paint))paintAircraft(next.paint);
  aircraftLookNow=next;aircraftLookKey=key;
  return next;
}

SIM.aircraft.setLook=setAircraftLook;
SIM.aircraft.look=()=>JSON.parse(aircraftLookKey);
// The shape of the airframe the physics flies (sim.aircraft.airframe; js/api/airframes.js): frozen numbers.
SIM.aircraft.shape=()=>window.SeaplaneApi.airframe(SIM.aircraft.airframe);
// How far back the cameras sit from the model drawn (camera.js).
function aircraftViewDistances(){return window.SeaplaneApi.airframe(aircraftLookNow.model).view;}
// The player's registration, painted on its fuselage and wings (aircraft-registration.js): other aircraft never wear it.
SIM.aircraft.registration=()=>AIRCRAFT_REGISTRATION.player;
