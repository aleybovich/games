'use strict';
/* js/core/env-map.js: What shiny and matt surfaces see of the sky: the cloudless sky, with a dark sea below, as a cube
   map blurred step by step from level to level (paint, glass and aluminium mirror the level that fits their roughness)
   and as nine numbers a colour (spherical harmonics) for the light it gives matt surfaces from all round.

   Each texel is worked out from the sky's own formula, sampled over the lobe a surface of that roughness mirrors, so
   there is no picture of the sky to draw first and blur afterwards. The harmonics are worked out here in JavaScript
   from the same formula (skyLightFrom), so nothing is ever read back from the GPU, which would stall it. It is
   done again only when the sky has changed visibly, and never more often than every ENV_MAP.minIntervalS seconds. */
const ENV_MAP={
  minIntervalS:HQ?4:8, // shortest time between two bakes (tests may change it)
  minChange:0.02,      // weighted change of the environment block that is worth a new bake
  rebuilds:0,          // bakes so far
  sinceBakeS:0,
  baked:new Float32Array(ENV_BLOCK.length), // the environment block as it was at the last bake
  size:HQ?128:64,      // texels along a face at the sharpest level
  samples:HQ?48:24,    // directions looked at per texel
  seaColor:{r:0.035,g:0.06,b:0.07}, // the lower half of the map stands for the sea
  target:null,texture:null,renderer:null,shader:null,
};
const ENV_MAP_LOD_SCALE=0.8; // how roughness maps to levels: Babylon.js's own rule for blurred environment maps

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

const ENV_SEA_BELOW=Math.cos(Math.PI*0.52); // the sea begins this little below the horizon
const ENV_MAP_GLSL=`precision highp float;
${FOG_GLSL}${SKY_GLSL}
varying vec2 vUV;
uniform vec2 face; // which side of the cube, and the roughness (alpha) of its level
#define SAMPLES ${ENV_MAP.samples}
vec3 skyMirrored(vec3 d){
  if(d.y<${ENV_SEA_BELOW.toFixed(5)})return vec3(${ENV_MAP.seaColor.r},${ENV_MAP.seaColor.g},${ENV_MAP.seaColor.b})*ENV_LIGHT;
  return skyThroughFog(skyUnderCloudDeck(skyWithSun(d),d),0.0,d);
}
vec3 faceDirection(vec2 uv){
  float s=uv.x*2.0-1.0,t=uv.y*2.0-1.0;
  if(face.x<0.5)return vec3(1.0,-t,-s);
  if(face.x<1.5)return vec3(-1.0,-t,s);
  if(face.x<2.5)return vec3(s,1.0,t);
  if(face.x<3.5)return vec3(s,-1.0,-t);
  if(face.x<4.5)return vec3(s,-t,1.0);
  return vec3(-s,-t,-1.0);
}
void main(){
  vec3 n=normalize(faceDirection(vUV));
  if(face.y<=0.0){gl_FragColor=vec4(skyMirrored(n),1.0);return;}
  vec3 side=normalize(cross(abs(n.y)<0.99?vec3(0.0,1.0,0.0):vec3(1.0,0.0,0.0),n)),up=cross(n,side);
  float a2=face.y*face.y,weight=0.0;
  vec3 sum=vec3(0.0);
  for(int i=0;i<SAMPLES;i++){
    // half directions spread evenly over the GGX lobe (a golden-angle spiral), the view taken along the normal
    float u=(float(i)+0.5)/float(SAMPLES),phi=float(i)*2.39996323;
    float cosH=sqrt((1.0-u)/(1.0+(a2-1.0)*u)),sinH=sqrt(1.0-cosH*cosH);
    vec3 h=side*(sinH*cos(phi))+up*(sinH*sin(phi))+n*cosH;
    vec3 l=2.0*cosH*h-n;
    float nl=dot(n,l);
    if(nl>0.0){sum+=skyMirrored(l)*nl;weight+=nl;}
  }
  gl_FragColor=vec4(sum/max(weight,0.0001),1.0);
}`;

function makeEnvMap(){
  BABYLON.ShaderStore.ShadersStore.envMapFragmentShader=ENV_MAP_GLSL;
  ENV_MAP.renderer=new BABYLON.EffectRenderer(engine);
  ENV_MAP.shader=new BABYLON.EffectWrapper({engine,name:'envMap',fragmentShader:'envMap',useShaderStore:true,uniformNames:['face'],uniformBuffers:['EnvBlock']});
  const C=BABYLON.Constants;
  ENV_MAP.target=engine.createRenderTargetCubeTexture(ENV_MAP.size,{format:C.TEXTUREFORMAT_RGBA,
    type:CAPS.textureHalfFloatRender?C.TEXTURETYPE_HALF_FLOAT:C.TEXTURETYPE_UNSIGNED_BYTE,createMipMaps:true,generateMipMaps:false,
    generateDepthBuffer:false,generateStencilBuffer:false,samplingMode:C.TEXTURE_TRILINEAR_SAMPLINGMODE,label:'envMap'});
  const inner=ENV_MAP.target.texture;
  engine.updateTextureWrappingMode(inner,C.TEXTURE_CLAMP_ADDRESSMODE,C.TEXTURE_CLAMP_ADDRESSMODE,C.TEXTURE_CLAMP_ADDRESSMODE);
  engine.updateTextureSamplingMode(C.TEXTURE_TRILINEAR_SAMPLINGMODE,inner,true);
  const t=ENV_MAP.texture=new BABYLON.BaseTexture(scene,inner);
  t.name='envMap';t.gammaSpace=false;t.invertZ=true; // its directions are the world's own
  t.coordinatesMode=BABYLON.Texture.CUBIC_MODE;
  t.lodGenerationOffset=0;t.lodGenerationScale=ENV_MAP_LOD_SCALE;t._prefiltered=true;
}

// After a lost graphics context: the map's texture is gone and has to be made again.
function forgetEnvMap(){ENV_MAP.texture=null;ENV_MAP.target=null;}

/* ---- the light of the same sky on matt surfaces ---- */
const _skyC=[0,0,0];
function envAt(name){const at=ENV_AT[name];return [ENV_BLOCK[at],ENV_BLOCK[at+1],ENV_BLOCK[at+2]];}
const mix3=(a,b,t)=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t];
/* skyMirrored() of the shader above, in JavaScript: the colour of the sky (or the sea) toward the unit vector x, y, z.
   A test holds the two against each other (sim.debug.skyLight). */
function skyLightFrom(x,y,z,out=_skyC){
  const B=ENV_BLOCK,A=ENV_AT;
  if(y<ENV_SEA_BELOW){const L=envAt('LIGHT'),S=ENV_MAP.seaColor;out[0]=S.r*L[0];out[1]=S.g*L[1];out[2]=S.b*L[2];return out;}
  const toSun=x*B[A.SUN_DIR]+y*B[A.SUN_DIR+1]+z*B[A.SUN_DIR+2],sunward=Math.max(toSun,0);
  const horizon=envAt('SKY_HORIZON'),haze=envAt('SUN_HAZE'),sun=envAt('SUN_COLOR'),fogColor=envAt('FOG_COLOR');
  const glow=B[A.HORIZON_GLOW],wide=Math.pow(0.5+0.5*toSun,3);
  const dusk=low=>Math.min(glow*low*low*low*low*wide,1);
  let c;
  if(y<0){
    c=horizon;
    if(glow>0)c=mix3(c,haze,dusk(1));
    c=mix3(c,c.map(v=>v*0.72),clamp(-y*2.5,0,1));
  } else {
    const low=1-y;
    c=mix3(horizon,envAt('SKY_MID'),Math.sqrt(y));
    c=mix3(c,envAt('SKY_ZENITH'),smooth(0.3,1,y));
    c=mix3(c,haze,Math.pow(low,6)*Math.pow(sunward,5)*0.55);
    if(glow>0)c=mix3(c,haze,dusk(low));
    const bright=Math.pow(sunward,10)*0.2+Math.pow(sunward,250)*1.4;
    c=[c[0]+sun[0]*bright,c[1]+sun[1]*bright,c[2]+sun[2]*bright];
  }
  const overcast=B[A.OVERCAST];
  if(overcast>0)c=mix3(c,mix3(envAt('CLOUD_SHADE'),envAt('CLOUD_LIT'),0.3),overcast*smooth(0,0.2,y));
  const fog=B[A.SKY_FOG];
  if(fog>0){
    const rise=y*SKY_RADIUS_M*B[A.FOG_FALLOFF];
    const mean=Math.abs(rise)<0.02?1-0.5*rise+rise*rise/6:(1-Math.exp(Math.min(-rise,40)))/rise;
    let g=Math.pow(sunward,6)*0.5;
    if(glow>0)g=Math.min(g+glow*wide,1);
    c=mix3(c,mix3(fogColor,haze,g),1-Math.exp(-Math.max(fog*SKY_RADIUS_M*mean,0)));
  }
  out[0]=c[0];out[1]=c[1];out[2]=c[2];
  return out;
}
const SKY_LIGHT_DIRECTIONS=400;
function skyLightHarmonics(){
  const sh=new BABYLON.SphericalHarmonics(),dir=new BABYLON.Vector3(),color=new BABYLON.Color3(),share=4*Math.PI/SKY_LIGHT_DIRECTIONS;
  for(let i=0;i<SKY_LIGHT_DIRECTIONS;i++){ // evenly over the sphere
    const y=1-(i+0.5)*2/SKY_LIGHT_DIRECTIONS,r=Math.sqrt(1-y*y),phi=i*2.39996323;
    dir.set(r*Math.cos(phi),y,r*Math.sin(phi));
    const c=skyLightFrom(dir.x,dir.y,dir.z);
    color.set(c[0],c[1],c[2]);
    sh.addLight(dir,color,share);
  }
  sh.convertIncidentRadianceToIrradiance();sh.convertIrradianceToLambertianRadiance();
  return BABYLON.SphericalPolynomial.FromHarmonics(sh);
}

// Works out the sky of the current environment block: every level of every face, and the harmonics.
function bakeEnvMap(){
  if(!ENV_MAP.texture)makeEnvMap();
  const {renderer:draw,shader,target,size}=ENV_MAP,effect=shader.effect;
  ENV_MAP.texture.sphericalPolynomial=skyLightHarmonics();
  ENV_MAP.baked.set(ENV_BLOCK);ENV_MAP.sinceBakeS=0;ENV_MAP.rebuilds++;
  if(!effect.isReady()){effect.executeWhenCompiled(()=>{ENV_MAP.baked.fill(0);ENV_MAP.sinceBakeS=Infinity;});return;}
  sendEnvBlock(false,0,0,0);
  draw.saveStates();draw.setViewport();
  const levels=Math.log2(size)+1;
  for(let face=0;face<6;face++){
    for(let level=0;level<levels;level++){
      engine.bindFramebuffer(target,face,undefined,undefined,true,level);
      draw.applyEffectWrapper(shader);
      bindEnvBlock(effect);
      effect.setFloat2('face',face,level===0?0:Math.min(1,Math.pow(2,level/ENV_MAP_LOD_SCALE)/size));
      draw.draw();
    }
  }
  draw.restoreStates();
  engine.unBindFramebuffer(target,true);engine.restoreDefaultFramebuffer();engine.wipeCaches(true);
  scene.environmentTexture=ENV_MAP.texture;
}

// Once per frame, after applyEnvUniforms(): bakes a new map when it is due. Allocates nothing unless it bakes.
function updateEnvMap(dt){
  ENV_MAP.sinceBakeS+=dt;
  if(ENV_MAP.sinceBakeS<ENV_MAP.minIntervalS)return;
  if(skyChangeSinceBake()<ENV_MAP.minChange)return;
  bakeEnvMap();
}
bakeEnvMap();
