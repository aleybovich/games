'use strict';
/* js/core/postfx.js: From the scene to the screen: the water's mirror, the picture the scene is drawn into, and the last
   pass that makes screen colours of it (bloom, tone curve, grade, vignette) (ARCHITECTURE 4.4.5). */

/* ---- the water's mirror ----
   Babylon.js's MirrorTexture draws the world as the sea's surface (y = 0) mirrors it. On High it holds the whole scene;
   on Fast, and once the frame budget has shed the mirrored scene (adaptive-resolution.js, rung `reflection`), only the
   aircraft, on a clear ground, which the water lays over the sky it works out by itself. */
// Sizes in pixels, given to Babylon.js as they are: a size given as a share of the canvas it would round to a power of two.
function canvasPixels(){return {width:engine.getRenderWidth(true),height:engine.getRenderHeight(true)};}
function halfOf(s){return {width:Math.max(1,s.width>>1),height:Math.max(1,s.height>>1)};}
const WATER_MIRROR=(()=>{
  const C=BABYLON.Constants;
  const texture=new BABYLON.MirrorTexture('waterMirror',halfOf(canvasPixels()),scene,false,CAPS.textureHalfFloatRender?C.TEXTURETYPE_HALF_FLOAT:C.TEXTURETYPE_UNSIGNED_BYTE,C.TEXTURE_BILINEAR_SAMPLINGMODE,true);
  texture.mirrorPlane=new BABYLON.Plane(0,-1,0,0);
  texture.clearColor=new BABYLON.Color4(0,0,0,0);
  texture.wrapU=texture.wrapV=BABYLON.Texture.CLAMP_ADDRESSMODE;
  texture.renderList=[];
  return {texture,scene:HQ,active:false,cutAtM:HQ?-0.4:-0.03}; // cutAtM: nothing below this height is mirrored
})();
const _mirrorPlanes=Array.from({length:6},()=>new BABYLON.Plane(0,0,0,0)),_mirrorList=[],_mirrorCut=new BABYLON.Plane(0,-1,0,0);
WATER_MIRROR.texture.onBeforeRenderObservable.add(()=>{
  // the clip plane is the mirror's own, a little lower
  _mirrorCut.d=WATER_MIRROR.cutAtM;scene.clipPlane=_mirrorCut;
  ENV_PASS.mirrored=true;
});
WATER_MIRROR.texture.onAfterRenderObservable.add(()=>{ENV_PASS.mirrored=false;});
WATER_MIRROR.texture.getCustomRenderList=()=>{
  _mirrorList.length=0;
  BABYLON.Frustum.GetPlanesToRef(scene.getTransformMatrix(),_mirrorPlanes,engine.isNDCHalfZRange);
  const all=WATER_MIRROR.scene?scene.meshes:aircraftMeshes();
  for(let i=0;i<all.length;i++){
    const m=all[i];
    if(m.inMirror===false||!m.isEnabled()||!m.isVisible||m.visibility===0)continue;
    if(m.alwaysSelectAsActiveMesh||m.isInFrustum(_mirrorPlanes))_mirrorList.push(m);
  }
  return _mirrorList;
};
// The meshes of the player's aircraft, as they are drawn now.
function aircraftMeshes(){return meshesUnder(plane.root);}

const _mirrorAt=new BABYLON.Vector3();
// Whether the aircraft's mirror image can be in view: up in the air it is not, and the pass is skipped.
function aircraftMirrorInView(){
  if(!plane.root.isEnabled())return false;
  const p=RENDER_POSE.pos;
  _mirrorAt.set(p.x,2*waveHeight(p.x,p.z,RENDER_POSE.time)-p.y,p.z);
  const r=aircraftViewDistances().chaseM; // farther than any part of it from its middle, with room for the ripples
  const t=camera.getTransformationMatrix();
  BABYLON.Frustum.GetPlanesToRef(t,_mirrorPlanes,engine.isNDCHalfZRange);
  for(let i=0;i<6;i++)if(_mirrorPlanes[i].dotCoordinate(_mirrorAt)<-r)return false;
  return true;
}
// Once per drawn frame, after the camera is placed: what the mirror draws this frame, if anything.
function prepareWaterMirror(){
  sizePicture();
  const share=HQ&&typeof DETAIL!=='undefined'&&DETAIL.reflection?DETAIL.reflection.amount:HQ?1:0;
  WATER_MIRROR.scene=share>0;
  const aircraft=share<=0&&aircraftMirrorInView();
  WATER.mirror.x=share;WATER.mirror.y=aircraft?1:0;
  WATER_MIRROR.active=share>0||aircraft;
  const list=scene.customRenderTargets,at=list.indexOf(WATER_MIRROR.texture);
  if(WATER_MIRROR.active&&at<0)list.push(WATER_MIRROR.texture);
  else if(!WATER_MIRROR.active&&at>=0)list.splice(at,1);
  if(WATER_MIRROR.active)sendEnvBlock(true,camera.position.x,-camera.position.y,camera.position.z);
}

/* ---- the picture ----
   The scene is drawn with its true light (colours above 1 included) into a texture of its own, its edges smoothed by
   the GPU's own multisampling, and one pass makes the screen's colours of it. One pass, whatever is switched on: on a
   phone every pass over the whole screen costs. */
const PICTURE=(()=>{
  const C=BABYLON.Constants;
  // Fast: three small floats in four bytes, half the memory traffic; High: half floats
  const compact=!HQ&&CAPS.colorBufferFloat;
  const type=compact?C.TEXTURETYPE_UNSIGNED_INT_10F_11F_11F_REV:CAPS.textureHalfFloatRender?C.TEXTURETYPE_HALF_FLOAT:C.TEXTURETYPE_UNSIGNED_BYTE;
  const target=new BABYLON.RenderTargetTexture('picture',canvasPixels(),scene,{generateMipMaps:false,type,format:compact?C.TEXTUREFORMAT_RGB:C.TEXTUREFORMAT_RGBA,
    samplingMode:C.TEXTURE_BILINEAR_SAMPLINGMODE,generateDepthBuffer:true,generateStencilBuffer:false});
  const samples=target.samples=Math.min(4,CAPS.maxMSAASamples||1);
  target.wrapU=target.wrapV=BABYLON.Texture.CLAMP_ADDRESSMODE;
  target.ignoreCameraViewport=true;
  camera.outputRenderTarget=target;
  return {target,samples,renderer:new BABYLON.EffectRenderer(engine)};
})();

// The picture and the mirror follow the canvas (a turned phone, the Resolution setting, the frame budget).
function sizePicture(){
  const s=canvasPixels(),t=PICTURE.target;
  if(t.getRenderWidth()===s.width&&t.getRenderHeight()===s.height)return;
  t.resize(s);t.samples=PICTURE.samples; // (a new size starts with one)
  WATER_MIRROR.texture.resize(halfOf(s));
}

/* Bloom (High): what is far brighter than white (the sun, its glints on the water) spreads a soft light. The picture is
   halved step by step, only the bright part of it from the first step on, and then added up again from the smallest:
   wide and smooth for a fraction of a screenful of pixels. What blooms is capped, so that a glint one pixel wide
   spreads as much light as a white one and no more. */
const BLOOM=HQ&&CAPS.textureHalfFloatRender?{strength:0.38,shown:0.38,threshold:3,levels:5,maps:[],width:0,height:0}:null;
BABYLON.ShaderStore.ShadersStore.bloomDownFragmentShader=`precision highp float;
varying vec2 vUV; uniform sampler2D source; uniform vec4 step_; // xy one texel of the source, z the threshold (first step only)
vec3 bright(vec2 uv){
  vec3 c=texture2D(source,uv).rgb;
  if(step_.z<=0.0)return c;
  float l=dot(c,vec3(0.299,0.587,0.114));
  return min(c*smoothstep(step_.z,step_.z+0.01,l),vec3(1.0));
}
void main(){
  vec2 d=step_.xy;
  vec3 c=bright(vUV)*4.0+bright(vUV+d)+bright(vUV-d)+bright(vUV+vec2(d.x,-d.y))+bright(vUV+vec2(-d.x,d.y));
  gl_FragColor=vec4(c/8.0,1.0);
}`;
BABYLON.ShaderStore.ShadersStore.bloomUpFragmentShader=`precision highp float;
varying vec2 vUV; uniform sampler2D source; uniform sampler2D wider; uniform vec4 step_; // xy one texel of the wider one
void main(){
  vec2 d=step_.xy;
  vec3 c=(texture2D(wider,vUV+vec2(d.x,0.0)).rgb+texture2D(wider,vUV-vec2(d.x,0.0)).rgb+texture2D(wider,vUV+vec2(0.0,d.y)).rgb+texture2D(wider,vUV-vec2(0.0,d.y)).rgb)*2.0
    +texture2D(wider,vUV+d).rgb+texture2D(wider,vUV-d).rgb+texture2D(wider,vUV+vec2(d.x,-d.y)).rgb+texture2D(wider,vUV+vec2(-d.x,d.y)).rgb;
  gl_FragColor=vec4(texture2D(source,vUV).rgb+c/12.0,1.0);
}`;
/* The last pass: bloom, exposure, the tone curve (Babylon.js's own two, js/core/tone.js), then saturation, warm
   highlights, cool shadows and a vignette, in sRGB for the screen, with a grain finer than one step of the screen's
   colours so that the sky shows no bands. */
BABYLON.ShaderStore.ShadersStore.gradeFragmentShader=`precision highp float;
varying vec2 vUV; uniform sampler2D picture; uniform sampler2D bloom; uniform vec4 look; // x exposure, y 1 for the neutral curve, z bloom strength
#include<helperFunctions>
#define TONEMAPPING 2
#include<imageProcessingFunctions>
${/* the neutral curve of the same file, which only compiles one of them at a time */''}
vec3 neutralCurve(vec3 color){
  float x=min(color.r,min(color.g,color.b));
  float offset=x<0.08?x-6.25*x*x:0.04;
  color-=offset;
  float peak=max(color.r,max(color.g,color.b));
  if(peak<0.76)return color;
  float d=0.24,newPeak=1.0-d*d/(peak+d-0.76);
  color*=newPeak/peak;
  return mix(color,vec3(newPeak),1.0-1.0/(0.15*(peak-newPeak)+1.0));
}
void main(){
  vec3 c=texture2D(picture,vUV).rgb;
  ${BLOOM?'if(look.z>0.0)c+=texture2D(bloom,vUV).rgb*look.z;':''}
  c*=look.x;
  c=look.y>0.5?neutralCurve(c):ACESFitted(c);
  float l=dot(c,vec3(0.2126,0.7152,0.0722));
  c=mix(vec3(l),c,1.10);
  c=mix(c,c*vec3(1.04,1.0,0.95),smoothstep(0.45,1.0,l));
  c=mix(c,c*vec3(0.95,1.0,1.05),1.0-smoothstep(0.0,0.30,l));
  vec2 q=vUV-0.5;
  c*=1.0-dot(q,q)*0.38;
  c=clamp(c,0.0,1.0);
  c=mix(c*12.92,1.055*pow(c,vec3(1.0/2.4))-0.055,step(0.0031308,c));
  c+=(getRand(vUV*vec2(37.0,61.0))-0.5)/255.0;
  gl_FragColor=vec4(c,1.0);
}`;
const PASS={
  down:BLOOM?new BABYLON.EffectWrapper({engine,name:'bloomDown',fragmentShader:'bloomDown',useShaderStore:true,uniformNames:['step_'],samplerNames:['source']}):null,
  up:BLOOM?new BABYLON.EffectWrapper({engine,name:'bloomUp',fragmentShader:'bloomUp',useShaderStore:true,uniformNames:['step_'],samplerNames:['source','wider']}):null,
  grade:new BABYLON.EffectWrapper({engine,name:'grade',fragmentShader:'grade',useShaderStore:true,uniformNames:['look'],samplerNames:['picture','bloom']}),
};

function sizeBloom(){
  const w=PICTURE.target.getRenderWidth(),h=PICTURE.target.getRenderHeight();
  if(BLOOM.width===w&&BLOOM.height===h)return;
  BLOOM.width=w;BLOOM.height=h;
  const C=BABYLON.Constants;
  for(const m of BLOOM.maps){m.down.dispose();if(m.up)m.up.dispose();}
  BLOOM.maps=[];
  const make=(i,name)=>engine.createRenderTargetTexture({width:Math.max(1,w>>i+1),height:Math.max(1,h>>i+1)},{generateMipMaps:false,generateDepthBuffer:false,
    type:C.TEXTURETYPE_HALF_FLOAT,format:C.TEXTUREFORMAT_RGBA,samplingMode:C.TEXTURE_BILINEAR_SAMPLINGMODE,label:name+i});
  for(let i=0;i<BLOOM.levels;i++)BLOOM.maps.push({down:make(i,'bloomDown'),up:i<BLOOM.levels-1?make(i,'bloomUp'):null});
}
function drawPass(wrapper,target,set){
  const r=PICTURE.renderer;
  if(target)engine.bindFramebuffer(target);
  r.setViewport();
  r.applyEffectWrapper(wrapper);
  set(wrapper.effect);
  r.draw();
  if(target)engine.unBindFramebuffer(target);
}
function drawBloom(){
  sizeBloom();
  const maps=BLOOM.maps,n=maps.length;
  for(let i=0;i<n;i++){
    const from=i===0?PICTURE.target.renderTarget:maps[i-1].down;
    drawPass(PASS.down,maps[i].down,e=>{e._bindTexture('source',from.texture);e.setFloat4('step_',1/from.width,1/from.height,i===0?BLOOM.threshold:0,0);});
  }
  let wider=maps[n-1].down;
  for(let i=n-2;i>=0;i--){
    const w=wider;
    drawPass(PASS.up,maps[i].up,e=>{e._bindTexture('source',maps[i].down.texture);e._bindTexture('wider',w.texture);e.setFloat4('step_',1/w.width,1/w.height,0,0);});
    wider=maps[i].up;
  }
  return wider;
}

// Draws the scene and makes the picture of it on the canvas. Once per drawn frame.
function drawPicture(){
  engine.beginFrame();
  sendEnvBlock(false,camera.position.x,camera.position.y,camera.position.z);
  scene.render();
  if(PASS.grade.effect.isReady()){
    PICTURE.renderer.saveStates();
    const spread=BLOOM&&BLOOM.shown>0&&PASS.down.effect.isReady()&&PASS.up.effect.isReady()?drawBloom():null;
    engine.restoreDefaultFramebuffer();
    drawPass(PASS.grade,null,e=>{
      e._bindTexture('picture',PICTURE.target.getInternalTexture());
      if(spread)e._bindTexture('bloom',spread.texture);
      e.setFloat4('look',toneExposure(),toneNeutral()?1:0,spread?BLOOM.shown/BLOOM.levels*1.6:0,0);
    });
    PICTURE.renderer.restoreStates();
  }
  engine.endFrame();
}
