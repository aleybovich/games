'use strict';
/* js/core/lights.js: Sun light with cascaded shadows (High) or a single shadow map (Fast), ambient light, material prep. */
/* ---- lights & shadows ---- */
let csm=null,sun=null;
if(HQ&&THREE.CSM){
  csm=new THREE.CSM({maxFar:2600,cascades:3,mode:'practical',parent:scene,shadowMapSize:2048,lightDirection:SUN_DIR.clone().negate(),camera,lightIntensity:2.8,lightFar:7000,lightMargin:700,shadowBias:-0.00015});
  csm.fade=true;csm.lights.forEach((l,i)=>{l.color.copy(SUN_LIGHT);l.shadow.normalBias=[0.04,0.35,1.6][i]||1.6;});
} else {
  sun=new THREE.DirectionalLight(SUN_LIGHT,2.8);sun.castShadow=true;
  const s=HQ?60:45;sun.shadow.camera.left=-s;sun.shadow.camera.right=s;sun.shadow.camera.top=s;sun.shadow.camera.bottom=-s;
  sun.shadow.camera.near=1;sun.shadow.camera.far=800;sun.shadow.bias=-0.0004;sun.shadow.normalBias=0.04;sun.shadow.mapSize.set(HQ?2048:1024,HQ?2048:1024);
  scene.add(sun);scene.add(sun.target);
}
const hemi=new THREE.HemisphereLight(new THREE.Color(0.52,0.64,0.85),new THREE.Color(0.27,0.25,0.20),0.52);scene.add(hemi);
const prepped=new WeakSet();
function prepMat(m){
  if(!csm||!m||prepped.has(m))return;if(!(m.isMeshStandardMaterial||m.isMeshLambertMaterial||m.isMeshPhongMaterial))return;
  prepped.add(m);const own=m.onBeforeCompile;const hasOwn=own&&own!==THREE.Material.prototype.onBeforeCompile;
  csm.setupMaterial(m);if(hasOwn){const c=m.onBeforeCompile;m.onBeforeCompile=(sh,r)=>{c(sh,r);own(sh,r);};}
  m.needsUpdate=true;
}
function prepObj(o){if(!csm)return;o.traverse(c=>{if(c.material)[].concat(c.material).forEach(prepMat);});}
