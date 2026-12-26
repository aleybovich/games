'use strict';
/* js/core/warmup.js: Shader programs are made before they are needed, not in the middle of a flight.
   Babylon.js makes a material's program the first time something is to be drawn with it, on the side where the browser
   can; until it is ready the thing is simply not drawn, so nothing stalls, but it would pop up late. The program also
   differs from pass to pass (the picture, the shadow maps, the water's mirror) and with what the points carry. So
   every model that can turn up later registers a stand-in here (sim.world.warmUp), and the stand-ins are really drawn,
   too small to see, until every program is there. The boot waits for that behind the loading screen, so the first
   flight starts with every program. */
const WARM_UP={waiting:[],shown:[],frames:0,scale:1e-4}; // nodes; shown: being drawn now, for so many frames

// Registers a node: a throwaway model that wears the real materials of one that will appear later.
function addWarmUpObject(node){node.setEnabled(false);WARM_UP.waiting.push(node);}
let WARM_UP_SHAPE=null;
// A stand-in for each material: a box with every kind of point a material may read.
function addWarmUpMaterials(materials){
  if(!WARM_UP_SHAPE)WARM_UP_SHAPE=Shape.box(1,1,1).paint(0xffffff);
  for(const material of materials)addWarmUpObject(addMesh(WARM_UP_SHAPE,material,null,{name:'standIn',cast:true,receive:true}));
}
function warmUpPending(){return WARM_UP.waiting.length+WARM_UP.shown.length>0;}

// Puts the waiting stand-ins into the next frames, at the camera, where every pass takes them.
function showStandIns(){
  for(const node of WARM_UP.waiting){
    if(node.isDisposed())continue;
    for(const mesh of meshesUnder(node)){mesh.alwaysSelectAsActiveMesh=true;mesh.standIn=true;}
    for(const child of node.getDescendants(false))child.setEnabled(true);
    node.scaling.scaleInPlace(WARM_UP.scale);placeNode(node,camera.position);node.setEnabled(true);
    WARM_UP.shown.push(node);
  }
  WARM_UP.waiting.length=0;WARM_UP.frames=0;
}
// Once per drawn frame, before the drawing. Returns whether there is more to wait for.
function runWarmUp(){
  if(WARM_UP.shown.length&&++WARM_UP.frames>2&&engine.areAllEffectsReady()){
    for(const node of WARM_UP.shown)if(!node.isDisposed())removeNode(node);
    WARM_UP.shown.length=0;
  }
  if(!WARM_UP.shown.length&&WARM_UP.waiting.length)showStandIns();
  return warmUpPending();
}
for(const system of [spray,foam,smoke,embers])addWarmUpObject(system.standIn());
