'use strict';
/* js/core/env-map.js: The environment map: the cloudless sky, baked into a blurred cube map that paint, glass,
   aluminium and terrain reflect. Baking costs several render passes, so the map is baked again only when the sky
   has changed visibly since the last bake, and never more often than every ENV_MAP.minIntervalS seconds. */
const ENV_MAP={
  minIntervalS:HQ?4:8, // shortest time between two bakes (tests may change it)
  minChange:0.02,      // weighted change of the environment block that is worth a new bake
  rebuilds:0,          // bakes so far
  sinceBakeS:0,
  baked:new Float32Array(ENV_BLOCK.length), // the environment block as it was at the last bake
  generator:new THREE.PMREMGenerator(renderer),
  scene:new THREE.Scene(),
  seaColor:{r:0.035,g:0.06,b:0.07}, // the lower half of the map stands for the sea
  sea:null,
  target:null,
};
ENV_MAP.scene.add(new THREE.Mesh(new THREE.SphereGeometry(100,32,16),makeSkyMaterial(false)));
ENV_MAP.sea=new THREE.Mesh(new THREE.SphereGeometry(95,32,16,0,Math.PI*2,Math.PI*0.52,Math.PI*0.48),new THREE.MeshBasicMaterial({side:THREE.BackSide}));
ENV_MAP.scene.add(ENV_MAP.sea);

/* How much each value of the environment block matters to the baked sky. Values that are not listed (cloud
   shadows, the fog between objects) do not show in the map. Fog numbers are tiny, hence their large weights. */
const ENV_MAP_FIELD_WEIGHTS={
  SUN_DIR:1,SUN_COLOR:1,SKY_ZENITH:1,SKY_MID:1,SKY_HORIZON:1,SUN_HAZE:1,HORIZON_GLOW:1,
  OVERCAST:1,CLOUD_LIT:1,CLOUD_SHADE:1,LIGHT:1,FOG_COLOR:1,SKY_FOG:2000,FOG_FALLOFF:20,
};
const ENV_MAP_WEIGHTS=new Float32Array(ENV_BLOCK.length);
for(const name in ENV_MAP_FIELD_WEIGHTS){
  const size=ENV_FIELDS[name][1].length;
  for(let i=0;i<size;i++)ENV_MAP_WEIGHTS[ENV_AT[name]+i]=ENV_MAP_FIELD_WEIGHTS[name];
}

// Largest weighted difference between the environment block now and at the last bake.
function skyChangeSinceBake(){
  let change=0;
  for(let i=0;i<ENV_BLOCK.length;i++){
    const d=Math.abs(ENV_BLOCK[i]-ENV_MAP.baked[i])*ENV_MAP_WEIGHTS[i];
    if(d>change)change=d;
  }
  return change;
}

// Renders the sky of the current environment block into a new environment map and puts it on the scene.
function bakeEnvMap(){
  const light=ENV_STATE.light;
  ENV_MAP.sea.material.color.setRGB(ENV_MAP.seaColor.r*light.r,ENV_MAP.seaColor.g*light.g,ENV_MAP.seaColor.b*light.b);
  const previous=ENV_MAP.target;
  ENV_MAP.target=ENV_MAP.generator.fromScene(ENV_MAP.scene,0.02,0.1,500);
  scene.environment=ENV_MAP.target.texture;
  if(previous)previous.dispose();
  ENV_MAP.baked.set(ENV_BLOCK);
  ENV_MAP.sinceBakeS=0;
  ENV_MAP.rebuilds++;
}

// Once per frame, after applyEnvUniforms(): bakes a new map when it is due. Allocates nothing unless it bakes.
function updateEnvMap(dt){
  ENV_MAP.sinceBakeS+=dt;
  if(ENV_MAP.sinceBakeS<ENV_MAP.minIntervalS)return;
  if(skyChangeSinceBake()<ENV_MAP.minChange)return;
  bakeEnvMap();
}
bakeEnvMap();
