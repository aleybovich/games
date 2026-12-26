'use strict';
/* js/core/lights.js: The sun and its shadows. Colours, strengths and the sun's direction follow sim.env.sky
   (applyEnvLights, once per frame). The fill light of sky and ground is not a light of the scene: the two colours are
   in the environment block and every surface adds them itself (world-effects.js), which costs a phone far less.

   Shadows: Babylon.js's cascaded shadow maps, the same for everything: the ground, the water, the docks, the aircraft
   and its own shadow on all of them. The view is cut into slices by distance and each gets a map of its own, so close
   to the aircraft a shadow is a few centimetres sharp and hills still throw theirs kilometres away. */
/* ---- lights & shadows ---- */
/* sim.env.sky gives the strength of the sun as the game was tuned: a surface facing a light of strength 1 comes out as
   bright as the light's colour. The materials are physical: the same surface comes out at 1/pi of that. So the light's
   strength is handed on times pi. */
const LIGHT_UNITS=Math.PI;
const sun=new BABYLON.DirectionalLight('sun',new BABYLON.Vector3(0,-1,0),scene);
sun.autoCalcShadowZBounds=false;
function setSunDirection(){const d=ENV_STATE.lightDir;sun.direction.set(-d.x,-d.y,-d.z);}
setSunDirection();

const SHADOWS={
  sizes:HQ?2048:1024,      // texels along each map
  slices:HQ?4:2,           // how many maps
  reachM:HQ?2600:420,      // how far from the camera things still take a shadow
  split:HQ?0.93:0.86,      // 0: slices of equal depth .. 1: each as many times deeper as the last
  reachShedM:HQ?700:420,   // the frame budget's farShadows rung (adaptive-resolution.js): the reach it is cut to
  smallestTexels:1.5,      // a thing smaller than this in a map is left out of it
  far:true,                // false once the farShadows rung is shed
};
const shadows=new BABYLON.CascadedShadowGenerator(SHADOWS.sizes,sun);
shadows.numCascades=SHADOWS.slices;
shadows.shadowMaxZ=SHADOWS.reachM;
shadows.lambda=SHADOWS.split;
shadows.stabilizeCascades=true;      // edges do not crawl as the view turns
shadows.cascadeBlendPercentage=0.08;
shadows.depthClamp=false;            // the maps reach every caster instead: no per-pixel depth to write
shadows.usePercentageCloserFiltering=true;
shadows.filteringQuality=HQ?BABYLON.ShadowGenerator.QUALITY_HIGH:BABYLON.ShadowGenerator.QUALITY_MEDIUM;
shadows.bias=0.0006;shadows.normalBias=0.012;
shadows.frustumEdgeFalloff=0;

/* Which casters go into which map: those that touch its box, and are not too small to show in it. Babylon.js would draw
   every caster into every map. */
const shadowMap=shadows.getShadowMap();
shadowMap.renderList=[];
const _slicePlanes=Array.from({length:6},()=>new BABYLON.Plane(0,0,0,0)),_sliceLists=[];
shadowMap.getCustomRenderList=(slice,list)=>{
  const out=_sliceLists[slice]||(_sliceLists[slice]=[]),m=shadows.getCascadeTransformMatrix(slice);
  out.length=0;
  if(!m)return out;
  BABYLON.Frustum.GetPlanesToRef(m,_slicePlanes,engine.isNDCHalfZRange);
  const min=shadows.getCascadeMinExtents(slice),max=shadows.getCascadeMaxExtents(slice);
  const least=(max.x-min.x)/SHADOWS.sizes*SHADOWS.smallestTexels;
  for(let i=0;i<list.length;i++){
    const mesh=list[i];
    if(mesh.standIn){out.push(mesh);continue;} // (warmup.js)
    if(mesh.getBoundingInfo().boundingSphere.radiusWorld*2<least)continue;
    if(mesh.isInFrustum(_slicePlanes))out.push(mesh);
  }
  return out;
};
// The casters that may show a shadow this frame. Once per drawn frame, before the scene is drawn.
function gatherShadowCasters(){
  const list=shadowMap.renderList,far=SHADOWS.reachM+400,c=camera.position;
  let n=0; // written by index: a push() onto this list would have Babylon.js work out every material's program again
  for(const mesh of SHADOW_CASTERS){
    if(!mesh.isEnabled()||!mesh.isVisible)continue;
    if(mesh.isWorldMatrixFrozen===false)mesh.computeWorldMatrix();
    const s=mesh.getBoundingInfo().boundingSphere,p=s.centerWorld,reach=far+s.radiusWorld;
    const dx=p.x-c.x,dz=p.z-c.z;
    if(dx*dx+dz*dz<reach*reach)list[n++]=mesh;
  }
  list.length=n;
}
// The frame budget's farShadows rung: shadows end closer to the camera, and the hills are drawn into fewer maps.
function setFarShadows(on){
  if(SHADOWS.far===on)return;
  SHADOWS.far=on;shadows.shadowMaxZ=on?SHADOWS.reachM:SHADOWS.reachShedM;
}

// Sets the sun's light from sim.env.sky. It fades out as the sun sets and never shines from below
// ENV_STATE.lightDir's lowest elevation.
function applyEnvLights(sky){
  const intensity=Math.max(finiteOr(sky.sunLightIntensity,0),0)*ENV_STATE.sunAbove;
  sun.diffuse.set(sky.sunLightColor.r,sky.sunLightColor.g,sky.sunLightColor.b);
  sun.specular.copyFrom(sun.diffuse);
  sun.intensity=intensity*LIGHT_UNITS;
  setSunDirection();
}
applyEnvLights(SIM.env.sky);
