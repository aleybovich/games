'use strict';
/* js/core/lights.js: Sun light with cascaded shadows (High) or a single shadow map (Fast), ambient light, material prep.
   Colours, strengths and the sun's direction follow sim.env.sky (applyEnvLights, once per frame). */
/* ---- lights & shadows ---- */
const SUN_LIGHT_DISTANCE_M=400; // Fast graphics: how far from the aircraft the single shadow light sits
let csm=null,sun=null;
if(HQ&&THREE.CSM){
  csm=new THREE.CSM({maxFar:2600,cascades:3,mode:'practical',parent:scene,shadowMapSize:2048,lightDirection:ENV_STATE.lightDir.clone().negate(),camera,lightIntensity:1,lightFar:7000,lightMargin:700,shadowBias:-0.00015});
  csm.fade=true;csm.lights.forEach((l,i)=>{l.shadow.normalBias=[0.04,0.35,1.6][i]||1.6;});
} else {
  sun=new THREE.DirectionalLight(0xffffff,1);sun.castShadow=true;
  const s=HQ?60:45;sun.shadow.camera.left=-s;sun.shadow.camera.right=s;sun.shadow.camera.top=s;sun.shadow.camera.bottom=-s;
  sun.shadow.camera.near=1;sun.shadow.camera.far=800;sun.shadow.bias=-0.0004;sun.shadow.normalBias=0.04;sun.shadow.mapSize.set(HQ?2048:1024,HQ?2048:1024);
  scene.add(sun);scene.add(sun.target);
}
const hemi=new THREE.HemisphereLight(0xffffff,0xffffff,1);scene.add(hemi);

function setSunLight(light,sky,intensity){
  light.color.setRGB(sky.sunLightColor.r,sky.sunLightColor.g,sky.sunLightColor.b);
  light.intensity=intensity;
}
// Sets the direct light (every cascade on High) and the sky / ground fill light from sim.env.sky.
// The direct light fades out as the sun sets and never shines from below ENV_STATE.lightDir's lowest elevation.
function applyEnvLights(sky){
  const intensity=Math.max(finiteOr(sky.sunLightIntensity,0),0)*ENV_STATE.sunAbove;
  if(csm){
    csm.lightDirection.copy(ENV_STATE.lightDir).negate();
    for(let i=0;i<csm.lights.length;i++)setSunLight(csm.lights[i],sky,intensity);
  } else {
    setSunLight(sun,sky,intensity);
  }
  hemi.color.setRGB(sky.ambientSkyColor.r,sky.ambientSkyColor.g,sky.ambientSkyColor.b);
  hemi.groundColor.setRGB(sky.ambientGroundColor.r,sky.ambientGroundColor.g,sky.ambientGroundColor.b);
  hemi.intensity=Math.max(finiteOr(sky.ambient,0),0);
}
/* The far cascades (all but the first) may be redrawn only every CSM_LAZY.farEvery frames (the frame budget's
   farShadows rung, adaptive-resolution.js). A far cascade skipped in a frame keeps both its old map and its old
   light position (and so its old shadow matrix), so the two always match and nothing swims; the terrain it covers
   does not move, and it only lags the camera's view by a frame or two at a distance. farEvery 1: every cascade
   every frame, as always. Allocates nothing. */
const CSM_LAZY={farEvery:1,frame:0,held:[]};
if(csm)for(let i=0;i<csm.lights.length;i++)CSM_LAZY.held.push({pos:new THREE.Vector3(),target:new THREE.Vector3(),due:true});
function updateCascades(){
  const lights=csm.lights,every=CSM_LAZY.farEvery,frame=++CSM_LAZY.frame;
  for(let i=0;i<lights.length;i++){
    const h=CSM_LAZY.held[i];
    h.due=i===0||every<=1||(frame+i)%every===0;
    if(!h.due){h.pos.copy(lights[i].position);h.target.copy(lights[i].target.position);}
  }
  csm.update();
  for(let i=0;i<lights.length;i++){
    const h=CSM_LAZY.held[i],shadow=lights[i].shadow;
    if(!h.due){lights[i].position.copy(h.pos);lights[i].target.position.copy(h.target);}
    shadow.autoUpdate=h.due;shadow.needsUpdate=false;
  }
}
// Moves the shadow-casting light(s) with the view: the cascades follow the camera, the single light the aircraft.
function placeSunLight(center){
  if(csm){updateCascades();return;}
  sun.position.copy(center).addScaledVector(ENV_STATE.lightDir,SUN_LIGHT_DISTANCE_M);
  sun.target.position.copy(center);
}
applyEnvLights(SIM.env.sky);

const prepped=new WeakSet();
function prepMat(m){
  if(!csm||!m||prepped.has(m))return;if(!(m.isMeshStandardMaterial||m.isMeshLambertMaterial||m.isMeshPhongMaterial))return;
  prepped.add(m);const own=m.onBeforeCompile;const hasOwn=own&&own!==THREE.Material.prototype.onBeforeCompile;
  csm.setupMaterial(m);if(hasOwn){const c=m.onBeforeCompile;m.onBeforeCompile=(sh,r)=>{c(sh,r);own(sh,r);};}
  m.needsUpdate=true;
}
function prepObj(o){if(!csm)return;o.traverse(c=>{if(c.material)[].concat(c.material).forEach(prepMat);});}
