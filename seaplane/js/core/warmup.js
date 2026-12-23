'use strict';
/* js/core/warmup.js: Shader programs are compiled before they are needed, not in the middle of a flight.
   WebGL compiles a program the first time something is drawn with it, which stalls that frame (tens to hundreds of
   ms on a phone). A cabin, a fishing boat or a whale that first comes into view in a turn did exactly that.
   Every model that can turn up later registers a stand-in here (sim.world.warmUp); the next drawn frame draws them
   all once, off screen, through every pass the game uses (mirrored reflection, shadow maps, the view itself), and
   then lets them go. The boot does this behind the loading screen, so the first flight starts with every program. */
const WARM_UP={queue:[],target:null,drawing:false,scissor:new THREE.Vector4()}; // drawing: while the stand-ins' view pass runs
// A box with every attribute a material may read (vertex colours included); shared by the core's stand-ins.
const WARM_UP_GEOMETRY=(()=>{
  const g=new THREE.BoxGeometry(1,1,1);
  g.setAttribute('color',new THREE.BufferAttribute(new Float32Array(g.attributes.position.count*3).fill(1),3));
  return g;
})();

// Registers an object to be drawn once off screen: a throwaway mesh, sprite or instanced mesh that uses the real
// materials of a model that will appear later. Its materials get the same shadow set-up as objects in the scene.
function addWarmUpObject(object){
  prepObj(object);
  WARM_UP.queue.push(object);
}

// A stand-in for each material: a sprite for sprite materials, a box mesh for the others.
function warmUpStandIn(material){
  if(material.isSpriteMaterial)return new THREE.Sprite(material);
  const mesh=new THREE.Mesh(WARM_UP_GEOMETRY,material);
  mesh.castShadow=true;mesh.receiveShadow=true;
  return mesh;
}
function addWarmUpMaterials(materials){
  for(let i=0;i<materials.length;i++)addWarmUpObject(warmUpStandIn(materials[i]));
}

function warmUpPending(){
  return WARM_UP.queue.length>0;
}

/* The view is drawn where the real frames draw it, so that the programs compiled are the ones they use: three.js
   builds a material's program for the tone curve and the output colour space of what it draws to, and those are the
   screen's only on the screen. With the post-processing the real frames go to a texture: so does the warm-up, a
   small one. Without it they go to the screen: the warm-up draws there too, cut down to one pixel (a scissor), which
   is cleared again, so nothing of the stand-ins is ever seen. */
function warmUpTarget(){
  if(!WARM_UP.target)WARM_UP.target=new THREE.WebGLRenderTarget(16,16);
  return WARM_UP.target;
}
function drawWarmUpView(){
  WARM_UP.drawing=true;
  try{
    if(POST){
      renderer.setRenderTarget(warmUpTarget());
      renderer.render(scene,camera);
    } else {
      const scissor=renderer.getScissor(WARM_UP.scissor),test=renderer.getScissorTest();
      renderer.setRenderTarget(null);
      renderer.setScissor(0,0,1,1);renderer.setScissorTest(true);
      try{renderer.render(scene,camera);renderer.clear();}
      finally{renderer.setScissor(scissor);renderer.setScissorTest(test);}
    }
  }finally{
    renderer.setRenderTarget(null);
    WARM_UP.drawing=false;
  }
}

// Everything inside `group` is drawn whatever its visibility or place: frustum culling and hidden materials off.
// Returns what was changed, to put back afterwards.
function exposeForWarmUp(group){
  const changed=[];
  group.traverse(o=>{
    changed.push([o,'frustumCulled',o.frustumCulled]);
    o.frustumCulled=false;
    const mats=o.material?[].concat(o.material):[];
    for(const m of mats){changed.push([m,'visible',m.visible]);m.visible=true;}
  });
  return changed;
}
function restoreAfterWarmUp(changed){
  for(let i=changed.length-1;i>=0;i--){const [o,key,value]=changed[i];o[key]=value;}
}

// The shadow cameras keep where they were: the cascades place themselves from their last position (snapped to whole
// shadow-map texels), so an extra shadow pass would shift every later shadow edge by a fraction of a texel.
function withShadowCamerasKept(fn){
  const kept=[];
  scene.traverse(o=>{if(o.isLight&&o.shadow&&o.shadow.camera)kept.push([o.shadow.camera,o.shadow.camera.position.clone(),o.shadow.camera.quaternion.clone()]);});
  try{fn();}
  finally{for(const [cam,p,q] of kept){cam.position.copy(p);cam.quaternion.copy(q);cam.updateMatrixWorld(true);}}
}

// The passes of a real frame, without the post-processing (compiled at start-up) and without touching the screen.
function drawWarmUpPasses(){
  if(POST)renderReflection();
  renderAircraftOnWater();
  withShadowCamerasKept(()=>{
    renderer.shadowMap.needsUpdate=true;
    drawWarmUpView();
  });
}

// Draws every registered object once (see the top of this file) and forgets them. Returns how many were drawn.
function runWarmUp(){
  if(!warmUpPending())return 0;
  const group=new THREE.Group();
  const objects=WARM_UP.queue.splice(0);
  for(const o of objects)group.add(o);
  group.position.copy(camera.position);
  scene.add(group);
  group.updateMatrixWorld(true);
  const changed=exposeForWarmUp(group);
  try{drawWarmUpPasses();}
  finally{
    restoreAfterWarmUp(changed);
    scene.remove(group);
    for(const o of objects)group.remove(o);
  }
  return objects.length;
}

// The core's own models that may first appear in flight: cabins (with their glowing windows and lamp halo).
addWarmUpMaterials([cabinMats.timber,cabinMats.roof,cabinMats.glass,cabinMats.halo]);
