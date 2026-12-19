'use strict';
/* js/core/aircraft-look.js: how the aircraft looks, changed at run time: its proportions (another type on the
   same model: a wider span, a longer fuselage) and its paint (four colours). sim.aircraft.setLook(look) sets it,
   sim.aircraft.look() reads it; the look itself (what is allowed, the default) is js/api/aircraft.js.
   Looks only: the flight physics never reads any of this. The default look changes nothing at all: the scale
   stays exactly 1 and no colour is written, so the original aircraft is drawn bit for bit as before. */

const AIRCRAFT_LOOK={
  // the paint the model is built with (js/core/aircraft-model.js): what each part of a paint scheme replaces
  basePaint:{body:0xdcdeda,accent:0x9e1b1d,trim:0xd29a32,nose:0x1a283a},
  colorMatch:1e-4,  // a vertex or material colour this close to a base colour is that part of the scheme
  keelY:-2.33,      // lowest point of the floats in model space: the scaled model is lifted so that it stays where it was
};

// Everything on a model that wears one of the four paint colours: vertex colours (fuselage, wing, tail, propeller
// tips) and plain painted materials (control surfaces, tips, cowl lip, rudder band). Found once per model: the
// player's here, a copy's in aircraft-copies.js.
function findAircraftPaintwork(model){
  const keys=Object.keys(AIRCRAFT_LOOK.basePaint);
  const base=keys.map(key=>lin(AIRCRAFT_LOOK.basePaint[key]));
  const near=(a,b)=>Math.abs(a-b)<AIRCRAFT_LOOK.colorMatch;
  // which part of the scheme the colour (r,g,b) is: an index into keys, or -1
  const partOf=(r,g,b)=>base.findIndex(c=>near(c.r,r)&&near(c.g,g)&&near(c.b,b));
  const geometries=[],materials=[];
  const seenGeometries=new Set(),seenMaterials=new Set();
  const noteGeometry=geometry=>{
    const attribute=geometry.attributes.color;
    if(!attribute||seenGeometries.has(geometry))return;
    seenGeometries.add(geometry);
    const parts=new Int8Array(attribute.count);let painted=0;
    for(let i=0;i<attribute.count;i++){parts[i]=partOf(attribute.getX(i),attribute.getY(i),attribute.getZ(i));if(parts[i]>=0)painted++;}
    if(painted)geometries.push({geometry,attribute,parts,original:attribute.array.slice()});
  };
  const noteMaterial=material=>{
    if(seenMaterials.has(material)||material.vertexColors||!material.color)return;
    seenMaterials.add(material);
    const part=partOf(material.color.r,material.color.g,material.color.b);
    if(part>=0)materials.push({material,part,original:material.color.clone()});
  };
  model.traverse(object=>{
    if(!object.isMesh)return;
    noteGeometry(object.geometry);
    noteMaterial(object.material);
  });
  return {keys,geometries,materials};
}
const aircraftPaintwork=findAircraftPaintwork(plane.model);

// The colours of a paint scheme by part index (linear), null where the part keeps its own. paint: null or { body, ... }.
function aircraftPaintColors(paint){
  return aircraftPaintwork.keys.map(key=>(paint&&paint[key]!=null?lin(paint[key]):null));
}

// Writes a paint scheme onto the model (null: the paint it was built with).
function paintAircraft(paint){paintAircraftWork(aircraftPaintwork,paint);}
// ... onto the paintwork of any model (findAircraftPaintwork).
function paintAircraftWork(work,paint){
  const colors=aircraftPaintColors(paint);
  for(const entry of work.geometries){
    const array=entry.attribute.array;
    for(let i=0;i<entry.parts.length;i++){
      const color=entry.parts[i]>=0?colors[entry.parts[i]]:null;
      if(color){array[i*3]=color.r;array[i*3+1]=color.g;array[i*3+2]=color.b;}
      else{array[i*3]=entry.original[i*3];array[i*3+1]=entry.original[i*3+1];array[i*3+2]=entry.original[i*3+2];}
    }
    entry.attribute.needsUpdate=true;
  }
  for(const entry of work.materials)entry.material.color.copy(colors[entry.part]||entry.original);
}

// Sets the model's proportions: span scales it sideways and in height alike (so the propeller disc stays round),
// length along the fuselage. The floats keep their keel where it was, so the aircraft still sits on the water.
function scaleAircraft(span,length){scaleAircraftModel(plane.model,span,length);}
function scaleAircraftModel(model,span,length){
  model.scale.set(span,span,length);
  model.position.y=MO.y+AIRCRAFT_LOOK.keelY*(1-span);
}

let aircraftLookNow=window.SeaplaneApi.aircraftLook(null);
let aircraftLookKey=JSON.stringify(aircraftLookNow);

// Applies a look (js/api/aircraft.js aircraftLook: anything missing or bad is the default). Returns the look now.
// Asking for the look that is on already does nothing, so callers may set it as often as they like.
function setAircraftLook(spec){
  const next=window.SeaplaneApi.aircraftLook(spec);
  const key=JSON.stringify(next);
  if(key===aircraftLookKey)return aircraftLookNow;
  if(next.span!==aircraftLookNow.span||next.length!==aircraftLookNow.length)scaleAircraft(next.span,next.length);
  if(JSON.stringify(next.paint)!==JSON.stringify(aircraftLookNow.paint))paintAircraft(next.paint);
  aircraftLookNow=next;aircraftLookKey=key;
  return next;
}

SIM.aircraft.setLook=setAircraftLook;
SIM.aircraft.look=()=>JSON.parse(aircraftLookKey);
// The player's registration, painted on its fuselage and wings (aircraft-registration.js): other aircraft never wear it.
SIM.aircraft.registration=()=>AIRCRAFT_REGISTRATION.player;
