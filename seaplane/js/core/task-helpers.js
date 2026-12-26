'use strict';
/* js/core/task-helpers.js: World helpers for tasks: buoys, docks, rings, gates, fires, and searching for water or land. */
/* -------------------------- world task helpers ------------------------ */
const taskObjects=new Set();
function track(o){taskObjects.add(o);return o;}
function clearTaskObjects(){for(const o of taskObjects)removeNode(o);taskObjects.clear();bobbers.length=0;fires.length=0;MAP.marks.length=0;}
const bobbers=[];const fires=[];
const buoyMats={red:surface({name:'buoy',color:lin(0xd23a1e),roughness:0.5}),white:surface({name:'buoy',color:lin(0xeeeeea),roughness:0.5}),yellow:surface({name:'buoy',color:lin(0xf0b323),roughness:0.5}),dark:surface({name:'buoy',color:0x222222,roughness:0.6})};
function addBuoy(x,z,color='red',scale=1){const g=group(null,'buoy'),o={name:'buoy',cast:true};
  addMesh(Shape.merge([Shape.tube(0.55,0.7,1.1,16).translate(0,0.3,0),Shape.cone(0.45,0.9,14).translate(0,1.3,0)]),buoyMats[color],g,o);
  addMesh(Shape.tube(0.57,0.6,0.25,16).translate(0,0.55,0),buoyMats.white,g,o);
  addMesh(Shape.tube(0.04,0.04,1.2,6).translate(0,2.1,0),buoyMats.dark,g,o);
  scaleNode(g,scale);g.position.set(x,0,z);
  bobbers.push(g);MAP.marks.push({k:'buoy',x,z,c:color,o:g});return track(g);}
// An outpost pier (js/core/dock-view.js; the work game's supply run goes to one): local +z toward the shore, the aircraft berths off the -z end.
function addDock(x,z,facing){const g=buildMissionDock();
  g.position.set(x,0,z);g.rotation.y=facing;MAP.marks.push({k:'dock',x,z,o:g});return track(g);}
const _aimQ=new Quat(),_aimX=new Vec3(),_aimY=new Vec3(),_aimZ=new Vec3();
// Turns a node so that its +z looks along dir, upright.
function aimNode(node,dir){
  _aimZ.copy(dir).normalize();_aimX.set(0,1,0).cross(_aimZ);
  if(_aimX.lengthSq()<1e-9)_aimX.set(1,0,0);
  _aimX.normalize();_aimY.crossVectors(_aimZ,_aimX);
  return turnNode(node,_aimQ.setFromAxes(_aimX,_aimY,_aimZ));
}
/* A ring to fly through. glow(strength): how brightly it shines (its own to change). */
function addRing(pos,dir,radius){const g=group(null,'ring'),light=lin(0xff5a00);
  const m=surface({name:'ring',color:lin(0xff7a1a),roughness:0.4});
  g.glow=strength=>light.scaleToRef(strength,m.emissiveColor);g.glow(0.6);
  addMesh(Shape.torus(radius,0.9,12,48),m,g,{name:'ring',cast:true});g.onDisposeObservable.addOnce(()=>m.dispose());
  aimNode(placeNode(g,pos),dir);MAP.marks.push({k:'ring',x:pos.x,z:pos.z,o:g});return track(g);}
// A see-through frame of width w and height h (m) centred on pos, facing along dir: a gate to fly through.
let GATE_MAT=null;
function addGate(pos,dir,w,h){const g=group(null,'gate'),e=lin(0x2fb8e0);
  if(!GATE_MAT)GATE_MAT=surface({name:'gate',color:lin(0x6fe0ff),emissive:{r:e.r*0.9,g:e.g*0.9,b:e.b*0.9},opacity:0.75,roughness:0.4});
  const t=0.7;addMesh(Shape.merge([[0,h/2,w,t],[0,-h/2,w,t],[w/2,0,t,h],[-w/2,0,t,h]].map(([x,y,ww,hh])=>Shape.box(ww,hh,t).translate(x,y,0))),GATE_MAT,g,{name:'gate'});
  aimNode(placeNode(g,pos),dir);MAP.marks.push({k:'gate',x:pos.x,z:pos.z,o:g});return track(g);}
let FIRE_GLOW=null;
function fireGlowTexture(){
  if(FIRE_GLOW)return FIRE_GLOW;
  const c=makeCanvas(64),k=c.getContext('2d'),gr=k.createRadialGradient(32,32,2,32,32,32);
  gr.addColorStop(0,'rgba(255,220,150,1)');gr.addColorStop(0.3,'rgba(255,120,30,0.8)');gr.addColorStop(1,'rgba(255,60,0,0)');k.fillStyle=gr;k.fillRect(0,0,64,64);
  return FIRE_GLOW=canvasTexture(c,{linear:true,name:'fireGlow'});
}
function addFire(x,z){const h=terrainHeight(x,z);const g=group(null,'fire');g.position.set(x,h,z);
  const m=glow({name:'fireGlow',map:fireGlowTexture()});
  const lit=sprite(m,g,{w:60,h:40,name:'fireGlow'});lit.position.y=10;lit.onDisposeObservable.addOnce(()=>m.dispose());
  const f={x,z,y:h,group:g,glow:lit,strength:1};fires.push(f);MAP.marks.push({k:'fire',x,z,o:g,f});track(g);return f;}
function findWater(cx,cz,minR,maxR,clear,rnd){
  for(let t=0;t<400;t++){const a=rnd()*Math.PI*2,r=minR+rnd()*(maxR-minR);const x=cx+Math.cos(a)*r,z=cz+Math.sin(a)*r;
    if(terrainHeight(x,z)>-4)continue;let ok=true;for(let k=0;k<12&&ok;k++){const b=k/12*Math.PI*2;if(terrainHeight(x+Math.cos(b)*clear,z+Math.sin(b)*clear)>-1.5)ok=false;}
    if(ok)return new Vec3(x,0,z);}return null;}
function findShoreWater(cx,cz,minR,maxR,rnd){
  for(let t=0;t<600;t++){const a=rnd()*Math.PI*2,r=minR+rnd()*(maxR-minR);const x=cx+Math.cos(a)*r,z=cz+Math.sin(a)*r;
    if(terrainHeight(x,z)>-5)continue;let ok=true;for(let k=0;k<10&&ok;k++){const b=k/10*Math.PI*2;if(terrainHeight(x+Math.cos(b)*45,z+Math.sin(b)*45)>-2.5)ok=false;}if(!ok)continue;
    let best=null;for(let k=0;k<24;k++){const b=k/24*Math.PI*2;for(let d=70;d<=200;d+=26){const hx=x+Math.cos(b)*d,hz=z+Math.sin(b)*d;if(terrainHeight(hx,hz)>2){if(!best||d<best.d)best={d,b};break;}}}
    if(best){let open=0;const ob=best.b+Math.PI;for(let d=100;d<=700;d+=100)if(terrainHeight(x+Math.cos(ob)*d,z+Math.sin(ob)*d)<-2)open++;if(open>=6)return {pos:new Vec3(x,0,z),shoreAng:best.b,shoreDist:best.d};}}
  return null;}
function findLand(cx,cz,minR,maxR,hmin,hmax,rnd){
  for(let t=0;t<600;t++){const a=rnd()*Math.PI*2,r=minR+rnd()*(maxR-minR);const x=cx+Math.cos(a)*r,z=cz+Math.sin(a)*r;const h=terrainHeight(x,z);
    if(h>hmin&&h<hmax){const s=Math.abs(terrainHeight(x+20,z)-terrainHeight(x-20,z))+Math.abs(terrainHeight(x,z+20)-terrainHeight(x,z-20));if(s<25)return new Vec3(x,h,z);}}return null;}
