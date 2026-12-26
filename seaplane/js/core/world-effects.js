'use strict';
/* js/core/world-effects.js: what the air does to every surface: haze between it and the eye, cloud shadows on the sun's
   light, and the fill light of sky and ground (ARCHITECTURE 4.4.2).

   Babylon.js lets a plugin add shader code to its own materials at named places. WorldEffects is one that every
   material is born with (RegisterMaterialPlugin), whoever makes it, so nothing drawn can miss the haze. SurfaceShader is
   another, added by hand to the few materials that work their surface out in the shader (the ground, the trees, the
   rocks, the water). envShader makes the materials that are the game's own from end to end (the sky, the particles).

   In all of them a "world position" is relative to the eye; add ENV_EYE for the true place. */

/* ---- haze: height fog with sun in-scatter (aerial perspective) ---- */
const FOG_GLSL=`
#ifndef HAZE_DEFINED
#define HAZE_DEFINED
${ENV_GLSL}
// 0..1, a wide lobe around the sun: 1 looking at it, 0 looking away
float wideSunward(vec3 rd){
  float toSun=0.5+0.5*dot(rd,ENV_SUN_DIR);
  return toSun*toSun*toSun;
}
// colour the haze scatters toward the eye along a view direction
vec3 hazeColor(vec3 rd){
  float sunward=max(dot(rd,ENV_SUN_DIR),0.0);
  float glow=pow(sunward,6.0)*0.5;
  if(ENV_HORIZON_GLOW>0.0)glow=min(glow+ENV_HORIZON_GLOW*wideSunward(rd),1.0);
  return mix(ENV_FOG_COLOR,ENV_SUN_HAZE,glow);
}
// optical depth of fog of the given sea-level density along the ray rd from a point at height fromY;
// the fog thins with height as exp(-y*ENV_FOG_FALLOFF)
float hazeOpticalDepth(float fromY,vec3 rd,float density){
  float eyeHeight=max(fromY,0.0);
  float rise=rd.y*ENV_FOG_FALLOFF; // height gained along the ray, in falloff lengths
  float atEye=exp(-eyeHeight*ENV_FOG_FALLOFF);
  float atPoint=exp(min(-eyeHeight*ENV_FOG_FALLOFF-rise,40.0));
  // mean of exp(-y*falloff) along the ray; the series covers level rays, where the quotient is 0/0
  float mean=abs(rise)<0.02?atEye*(1.0-0.5*rise+rise*rise/6.0):(atEye-atPoint)/rise;
  return max(density*length(rd)*mean,0.0);
}
// rel: the point, relative to the eye. On Fast the air is clearer by day, so that land far off keeps its shape without
// the fine detail of High, while thick fog is as thick
float hazeAmount(vec3 rel){
  float amount=1.0-exp(-hazeOpticalDepth(ENV_EYE.y,rel,ENV_FOG_DENSITY));
${HQ?'return amount;':'return pow(amount,1.8);'}
}
vec3 applyHaze(vec3 col,vec3 rel){
  return mix(col,hazeColor(normalize(rel)),hazeAmount(rel));
}
#endif
`;

/* ---- clouds: one layer at 1700 m, drawn in the sky and casting shadows on the world ---- */
const CLOUD_GLSL=`
#ifndef CLOUD_DEFINED
#define CLOUD_DEFINED
uniform sampler2D tNoise;
float cloudDensity(vec2 p){
  p-=ENV_CLOUD_SHIFT;
  return texture2D(tNoise,p*0.00011).r*0.55+texture2D(tNoise,p*0.00034+0.3).g*0.30+texture2D(tNoise,p*0.0011+0.7).b*0.15;
}
float cloudCover(float n){
  return smoothstep(ENV_CLOUD_EDGE,ENV_CLOUD_EDGE+0.17,n);
}
// share of the direct sunlight that reaches a true world position through the cloud layer: all of it above the clouds
float cloudShadow(vec3 wp){
  if(ENV_CLOUD_SHADOW<=0.0||wp.y>1700.0)return 1.0;
  vec2 p=wp.xz+ENV_CLOUD_SLANT*(1700.0-wp.y);
  return 1.0-cloudCover(cloudDensity(p))*ENV_CLOUD_SHADOW*(1.0-smoothstep(1500.0,1700.0,wp.y));
}
#endif
`;

/* A shader's code at Babylon.js's named places, and what it needs with it. */
class WorldEffects extends BABYLON.MaterialPluginBase{
  constructor(material){
    super(material,'WorldEffects',50,{WORLD_HAZE:true,WORLD_CLOUD:true,WORLD_FADES:false});
    this.haze=true;this.cloud=true;
    this.registerForExtraEvents=true;
    this._enable(true);
  }
  getClassName(){return 'WorldEffects';}
  // additive surfaces (glows) lose their light to the haze instead of taking on its colour
  prepareDefines(defines){
    defines.WORLD_HAZE=this.haze;defines.WORLD_CLOUD=this.cloud;
    defines.WORLD_FADES=this._material.alphaMode===BABYLON.Constants.ALPHA_ADD||this._material.alphaMode===BABYLON.Constants.ALPHA_ONEONE;
  }
  getUniformBuffersNames(list){list.push('EnvBlock');}
  getSamplers(list){if(!list.includes('tNoise'))list.push('tNoise');}
  hardBindForSubMesh(uniformBuffer,sceneOfIt,engineOfIt,subMesh){
    const effect=subMesh.effect;if(!effect)return;
    bindEnvBlock(effect);
    effect.setTexture('tNoise',TT.noise);
  }
  getCustomCode(shaderType){
    if(shaderType!=='fragment')return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS:`${FOG_GLSL}${CLOUD_GLSL}
#if defined(WORLD_CLOUD)
float worldSun=1.0; // share of the sun's light the clouds let through here
#endif
`,
      CUSTOM_FRAGMENT_BEFORE_LIGHTS:`
#if defined(WORLD_CLOUD) && !defined(UNLIT)
worldSun=cloudShadow(vPositionW+ENV_EYE);
#endif
`,
      CUSTOM_LIGHT0_COLOR:`
#if defined(WORLD_CLOUD)
diffuse0.rgb*=worldSun;
#endif
`,
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION:`
#if defined(PBR_FRAGMENT_SHADER) && !defined(UNLIT)
finalDiffuse+=surfaceAlbedo*mix(ENV_AMBIENT_GROUND,ENV_AMBIENT_SKY,0.5+0.5*normalW.y);
#endif
`,
      CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR:`
#ifdef WORLD_HAZE
#ifdef PBR_FRAGMENT_SHADER
#define WORLD_COLOR finalColor
#else
#define WORLD_COLOR color
#endif
#ifdef WORLD_FADES
WORLD_COLOR.rgb*=1.0-hazeAmount(vPositionW);
#else
WORLD_COLOR.rgb=applyHaze(WORLD_COLOR.rgb,vPositionW);
#endif
#endif
`,
    };
  }
}
BABYLON.RegisterMaterialPlugin('WorldEffects',material=>new WorldEffects(material));
// Which of the world's effects a material shows: haze, cloud (shadows).
function setWorldEffects(material,{haze=true,cloud=true}){
  const p=material.pluginManager&&material.pluginManager.getPlugin('WorldEffects');
  if(!p||(p.haze===haze&&p.cloud===cloud))return;
  p.haze=haze;p.cloud=cloud;p.markAllDefinesAsDirty();
}

/* A surface worked out in the shader, on top of one of Babylon.js's materials: its lights, shadows, reflections and
   haze stay the library's and the game's own common ones.
     name, defines: { NAME: true }
     vertex, fragment: { place: glsl }, the places named without their CUSTOM_VERTEX_ / CUSTOM_FRAGMENT_ start (a name
       that begins with ! is a pattern whose match is replaced)
     textures: { sampler name: () => texture }, uniforms: { name: [size, () => number or { x, y, z, w }] },
     matrices: { name: () => Matrix }, attributes: [names] */
class SurfaceShader extends BABYLON.MaterialPluginBase{
  constructor(material,code){
    super(material,code.name,100,Object.assign({},code.defines),false); // on the list once `code` is there
    this.code=code;
    this._pluginManager._addPlugin(this);this._enable(true);
  }
  getClassName(){return this.code.name;}
  prepareDefines(defines){Object.assign(defines,this.code.defines);}
  getAttributes(list){for(const a of this.code.attributes||[])list.push(a);}
  getSamplers(list){for(const n in this.code.textures||{})if(!list.includes(n))list.push(n);}
  getUniforms(){
    const ubo=[];
    for(const n in this.code.uniforms||{}){const size=this.code.uniforms[n][0];ubo.push({name:n,size,type:size===1?'float':'vec'+size});}
    for(const n in this.code.matrices||{})ubo.push({name:n,size:16,type:'mat4'});
    return {ubo};
  }
  bindForSubMesh(buffer){
    const u=this.code.uniforms||{},m=this.code.matrices||{},t=this.code.textures||{};
    for(const n in u){
      const [size,get]=u[n],v=get();
      if(size===1)buffer.updateFloat(n,v);
      else if(size===2)buffer.updateFloat2(n,v.x,v.y);
      else if(size===3)buffer.updateFloat3(n,v.x,v.y,v.z);
      else buffer.updateFloat4(n,v.x,v.y,v.z,v.w);
    }
    for(const n in m)buffer.updateMatrix(n,m[n]());
    for(const n in t)buffer.setTexture(n,t[n]());
  }
  getCustomCode(shaderType){
    const out={},code=this.code[shaderType];
    if(!code)return null;
    const prefix=shaderType==='vertex'?'CUSTOM_VERTEX_':'CUSTOM_FRAGMENT_';
    for(const place in code)out[place[0]==='!'||place.startsWith('CUSTOM_')?place:prefix+place]=code[place];
    return out;
  }
}
function addSurfaceShader(material,code){return new SurfaceShader(material,code);}

/* A material that is the game's own shader from end to end. It gets the environment block and the noise texture; its
   vertex shader finds `world`, `view`, `projection` and `viewProjection`, all relative to the eye.
     options: { vertex, fragment, attributes (['position']), uniforms: [names], textures: { name: () => texture },
       defines: [], blend (one of BABYLON.Constants.ALPHA_*, or null: solid), depthWrite, depthTest, bind(effect) } */
function envShader(name,o){
  BABYLON.ShaderStore.ShadersStore[name+'VertexShader']=o.vertex;
  BABYLON.ShaderStore.ShadersStore[name+'FragmentShader']=o.fragment;
  const textures=Object.assign({tNoise:()=>TT.noise},o.textures);
  const m=new BABYLON.ShaderMaterial(name,scene,{vertex:name,fragment:name},{
    attributes:o.attributes||['position'],
    uniforms:['world','view','projection','viewProjection'].concat(o.uniforms||[]),
    uniformBuffers:['EnvBlock'],samplers:Object.keys(textures),defines:o.defines||[],
    needAlphaBlending:o.blend!==undefined&&o.blend!==null,
  });
  m.backFaceCulling=false;
  if(m.needAlphaBlending())m.alphaMode=o.blend;
  if(o.depthWrite===false)m.disableDepthWrite=true;
  if(o.depthTest===false)m.depthFunction=BABYLON.Constants.ALWAYS;
  m.onBindObservable.add(()=>{
    const effect=m.getEffect();
    bindEnvBlock(effect);
    for(const n in textures)effect.setTexture(n,textures[n]());
    if(o.bind)o.bind(effect);
  });
  return m;
}
