'use strict';
/* js/core/water-shadow.js: The aircraft's shadow on the water, cast by the model as it is drawn (ARCHITECTURE 4.4.6).
   Every frame the parts of the aircraft that cast shadows (castShadow, the same parts the sun's shadow maps take) are
   drawn white, seen from the sun, into a small square texture centred on the aircraft and cut at the water (a float's
   hull under the surface casts nothing on it). The water shader (water.js, WATER_SHADOW_GLSL) projects each of its
   points along the light into that square and reads how much of the sun the aircraft hides there, softened over the
   penumbra the sun's disc and its aureole make at that height (water-shadow-model.js). Any model under plane.root is
   drawn as it is: its proportions, its bank and pitch, a second type, the propeller when it stands still.
   The scene's own sun shadow maps hold the aircraft too, but as a blurred blob; the water lets the aircraft off in
   them (uAirCentre, uAirLight, uAirCsm) and keeps their docks, cliffs, trees and boats. The land does the same and
   takes the sharp shadow too (uAirLand, water.js landTakesAircraftShadow), so it does not change at the shore.
   Nothing is drawn when the sun gives no direct light, when the shadow is too faint to see or when it lies outside
   the view. */
const AIR_SHADOW={
  size:HQ?1024:512,
  scene:new THREE.Scene(),
  camera:new THREE.OrthographicCamera(-1,1,1,-1,0.1,100),
  material:new THREE.MeshBasicMaterial({color:0xffffff,side:THREE.DoubleSide,fog:false,toneMapped:false,depthTest:false,depthWrite:false}),
  proxies:[],
  clipPlanes:[new THREE.Plane(new THREE.Vector3(0,1,0),0)],
  belowWaterM:0.03,         // the cut lies this far under the water at the aircraft (a float lying in a trough)
  slabSpareM:2.0,           // the aircraft's depth along the light, give or take this, is the aircraft in the scene's maps
                            // (the far cascade's normal bias moves a land point's depth by up to 1.6 m)
  centre:new THREE.Vector3(),
  radius:0,
  drawn:false,              // whether the square holds this frame's aircraft
  reachSteps:12,            // the steps along the light in which land that takes the shadow first is looked for
  viewPlanes:Array.from({length:6},()=>new THREE.Plane()), // THREE.Frustum is the cascades' own class here (CSM's Frustum.js)
};
AIR_SHADOW.scene.autoUpdate=false;
AIR_SHADOW.rt=new THREE.WebGLRenderTarget(AIR_SHADOW.size,AIR_SHADOW.size,{minFilter:THREE.LinearMipmapLinearFilter,
  magFilter:THREE.LinearFilter,generateMipmaps:true,depthBuffer:false,stencilBuffer:false});
waterUniforms.tAirShadow.value=AIR_SHADOW.rt.texture;
const _asV=new THREE.Vector3(),_asW=new THREE.Vector3(),_asM=new THREE.Matrix4(),_asS=new THREE.Sphere(),_asC=new THREE.Color();
const AIR_SHADOW_BIAS=new THREE.Matrix4().set(0.5,0,0,0.5,0,0.5,0,0.5,0,0,0.5,0.5,0,0,0,1);

// The i-th stand-in of a part: a mesh in the shadow scene that shares the part's geometry and is drawn white.
function airShadowProxy(i){
  const list=AIR_SHADOW.proxies;
  while(list.length<=i){
    const m=new THREE.Mesh(undefined,AIR_SHADOW.material);
    m.matrixAutoUpdate=false;m.frustumCulled=false;
    AIR_SHADOW.scene.add(m);list.push(m);
  }
  return list[i];
}

// Puts a stand-in on every visible shadow-casting part of the aircraft and finds the sphere round them all (centre
// at the aircraft's origin). Returns how many parts there are.
function gatherAircraftCasters(){
  const root=plane.root,centre=AIR_SHADOW.centre;
  root.updateMatrixWorld();
  centre.setFromMatrixPosition(root.matrixWorld);
  let n=0,radius=0;
  root.traverseVisible(o=>{
    if(!o.isMesh||!o.castShadow||o.isInstancedMesh||o.isSkinnedMesh)return;
    const g=o.geometry;
    if(!g.boundingSphere)g.computeBoundingSphere();
    const p=airShadowProxy(n++);
    p.geometry=g;p.matrixWorld.copy(o.matrixWorld);p.visible=true;
    _asS.copy(g.boundingSphere).applyMatrix4(o.matrixWorld);
    radius=Math.max(radius,_asS.center.distanceTo(centre)+_asS.radius);
  });
  for(let i=n;i<AIR_SHADOW.proxies.length;i++)AIR_SHADOW.proxies[i].visible=false;
  AIR_SHADOW.radius=radius;
  return n;
}

// The sun's shadow maps: the cascades on High, the one light on Fast.
function sunShadowLights(){return csm?csm.lights:[sun];}

// Texel size (m) of the shadow map the water reads at a world point: the one serving its view depth (setShadowSplits).
function sceneShadowTexelAt(p){
  const lights=sunShadowLights(),splits=waterUniforms.uShadowSplit.value;
  const depth=-_asV.copy(p).applyMatrix4(camera.matrixWorldInverse).z;
  let i=0;
  while(i<lights.length-1&&i<splits.length-1&&depth>=splits[i].y)i++;
  const s=lights[i].shadow;
  return (s.camera.right-s.camera.left)/s.mapSize.x;
}

// The water's uniforms for the scene's maps: per map its depth units per metre, the mip level of the square at which
// the aircraft is looked for, the depth bias, and whether the aircraft is let off at all. The land's: the depth units
// per metre (the same in every map), and one mip level, that of the map at the shadow (dilateM there).
function setSceneShadowUniforms(boxHalf,on,dilateM){
  const lights=sunShadowLights(),out=waterUniforms.uAirCsm.value;
  for(let i=0;i<lights.length&&i<out.length;i++){
    const s=lights[i].shadow,cam=s.camera,perM=1/(cam.far-cam.near),texel=(cam.right-cam.left)/s.mapSize.x;
    const lod=boxHalf>0?dilateLod(WATER_SHADOW.dilateTexels*texel,boxHalf,AIR_SHADOW.size):0;
    out[i].set(perM,lod,sceneShadowBiasM(texel)*perM,on?1:0);
  }
  const cam=lights[0].shadow.camera;
  waterUniforms.uAirLand.value.set(1/(cam.far-cam.near),boxHalf>0?dilateLod(dilateM,boxHalf,AIR_SHADOW.size):0,on?1:0,0);
}

// The view depths each sun shadow map serves on the water: the cascades' own split of the view (CSM's linear depth,
// view depth over far - near), the last one open-ended; Fast's one map serves everything (the default).
const _asSplits=[];
function setShadowSplits(){
  if(!csm)return;
  const out=waterUniforms.uShadowSplit.value,span=Math.min(camera.far,csm.maxFar)-camera.near;
  csm.getExtendedBreaks(_asSplits);
  for(let i=0;i<out.length&&i<_asSplits.length;i++){
    out[i].set(_asSplits[i].x*span,i===out.length-1?1e9:_asSplits[i].y*span);
  }
}

// Draws the aircraft as the sun sees it into the square (half side boxHalf, centred on the aircraft), cut at waterY.
function drawAircraftSilhouette(L,boxHalf,waterY){
  const cam=AIR_SHADOW.camera,c=AIR_SHADOW.centre,r=AIR_SHADOW.radius,back=r+5;
  cam.left=-boxHalf;cam.right=boxHalf;cam.top=boxHalf;cam.bottom=-boxHalf;cam.near=1;cam.far=back+r+5;
  cam.position.copy(c).addScaledVector(L,back);
  cam.up.set(0,0,-1);cam.lookAt(c);
  cam.updateProjectionMatrix();cam.updateMatrixWorld();
  AIR_SHADOW.clipPlanes[0].constant=-(waterY-AIR_SHADOW.belowWaterM);
  const target=renderer.getRenderTarget(),clips=renderer.clippingPlanes,alpha=renderer.getClearAlpha();
  renderer.getClearColor(_asC);
  try{
    renderer.clippingPlanes=AIR_SHADOW.clipPlanes;
    renderer.setRenderTarget(AIR_SHADOW.rt);renderer.setClearColor(0x000000,0);renderer.clear();
    renderer.render(AIR_SHADOW.scene,cam);
  }finally{
    renderer.setRenderTarget(target);renderer.clippingPlanes=clips;renderer.setClearColor(_asC,alpha);
  }
  waterUniforms.uAirShadowMat.value.copy(AIR_SHADOW_BIAS).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
}

// Whether a sphere is in the camera's view: the six planes of its projection (as THREE.Frustum would find them; the
// CSM add-on puts a class of its own under that name).
function sphereInView(centre,radius){
  const e=_asM.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).elements,pl=AIR_SHADOW.viewPlanes;
  pl[0].setComponents(e[3]-e[0],e[7]-e[4],e[11]-e[8],e[15]-e[12]);
  pl[1].setComponents(e[3]+e[0],e[7]+e[4],e[11]+e[8],e[15]+e[12]);
  pl[2].setComponents(e[3]+e[1],e[7]+e[5],e[11]+e[9],e[15]+e[13]);
  pl[3].setComponents(e[3]-e[1],e[7]-e[5],e[11]-e[9],e[15]-e[13]);
  pl[4].setComponents(e[3]-e[2],e[7]-e[6],e[11]-e[10],e[15]-e[14]);
  pl[5].setComponents(e[3]+e[2],e[7]+e[6],e[11]+e[10],e[15]+e[14]);
  for(let i=0;i<6;i++){pl[i].normalize();if(pl[i].distanceToPoint(centre)<-radius)return false;}
  return true;
}

// Turns the aircraft's sharp shadow off (the scene's maps keep letting the aircraft off where `letOff` says).
function airShadowOff(letOff){
  waterUniforms.uAirShadow.value.set(0,0,0,0);
  setSceneShadowUniforms(0,letOff,0);
  AIR_SHADOW.drawn=false;
}

// Distance (m) along the light from the aircraft's centre c to where its shadow falls: the water at waterY, or land
// that rises into the light's path before it (a coarse march: a hill, a shore under a low sun).
function shadowReachM(c,L,waterY){
  const full=shadowLightDistance(c.y-waterY,L.y),steps=AIR_SHADOW.reachSteps;
  for(let i=1;i<steps;i++){
    const t=full*i/steps;
    if(terrainHeight(c.x-L.x*t,c.z-L.z*t)>=c.y-L.y*t)return t;
  }
  return full;
}

// Once per drawn frame, after the camera and the sun's shadow cameras are placed and before the scene is drawn.
function updateAircraftWaterShadow(){
  const L=ENV_STATE.lightDir,uni=waterUniforms,direct=ENV_STATE.directShare;
  uni.uShadeDepth.value=waterShadeDepth(direct);
  setShadowSplits();
  if(!plane.root.visible||gatherAircraftCasters()===0||direct<=0.01){airShadowOff(false);return;}
  const c=AIR_SHADOW.centre,r=AIR_SHADOW.radius;
  const waterY=waveHeight(c.x,c.z,RENDER_POSE.time);
  const dist=shadowReachM(c,L,waterY);
  const penumbra=penumbraWidth(dist,sunSpreadRad(SIM.env.fog.density));
  const footprint=_asW.copy(c).addScaledVector(L,-dist);
  const dilate=WATER_SHADOW.dilateTexels*sceneShadowTexelAt(footprint);
  // the aircraft in the scene's maps: a cylinder along the light round it, and its depth along the light
  uni.uAirCentre.value.set(c.x,c.y,c.z,r+AIR_SHADOW.slabSpareM);
  uni.uAirLight.value.set(L.x,L.y,L.z,r+dilate+WATER_SHADOW.marginM);
  const boxHalf=shadowBoxHalf(r,penumbra,dilate);
  // in view: the light's path from the aircraft to the footprint, the square stretched on the ground round it
  const pathMid=_asV.copy(c).add(footprint).multiplyScalar(0.5);
  if(!shadowWorthDrawing(r,penumbra,direct)||!sphereInView(pathMid,dist*0.5+boxHalf/Math.max(L.y,0.1))){
    airShadowOff(true);return;
  }
  drawAircraftSilhouette(L,boxHalf,waterY);
  const s=shadowSampling(penumbra,boxHalf,AIR_SHADOW.size);
  uni.uAirShadow.value.set(s.lod,1,s.tapUv,1);
  setSceneShadowUniforms(boxHalf,true,dilate);
  AIR_SHADOW.drawn=true;
}
