'use strict';
/* js/core/aircraft-reflection.js: The aircraft's own mirror image in the water wherever the whole mirrored scene is not
   drawn (ARCHITECTURE 4.4.6): always on Fast (it has no rendered reflection), and on High once the frame budget has
   shed the mirrored scene (adaptive-resolution.js, rung `reflection`), fading in as that fades out. Only the aircraft
   is drawn, from the mirrored camera (postfx.js placeMirrorCamera), into a texture at half the screen's size that is
   clear where the aircraft is not; the water lays it over the sky it mirrors there, broken by the ripples like the
   rest of its reflection. The texture holds linear light like the scene, on High and on Fast (three.js tone-maps and
   encodes only what it draws to the screen, and keeps a second program of a material for a pass like this one).
   The aircraft is found by a layer of its own (AIR_REFL.layer) that the lights carry too: the lights of the pass are
   the scene's, so no material is rebuilt between passes. */
const AIR_REFL={
  layer:6,
  lightsOnLayer:false,
  // half floats where the GPU can draw into them: sunlit white paint is brighter than 1 (bytes would clip it)
  rt:new THREE.WebGLRenderTarget(4,4,{type:renderer.extensions.has('EXT_color_buffer_float')||renderer.extensions.has('EXT_color_buffer_half_float')?THREE.HalfFloatType:THREE.UnsignedByteType,
    minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter,generateMipmaps:false,stencilBuffer:false}),
};
waterUniforms.tAirRefl.value=AIR_REFL.rt.texture;
const _arC=new THREE.Color(),_arV=new THREE.Vector3(),_arPlane=new THREE.Plane(),_arClip=new THREE.Vector4(),_arQ=new THREE.Vector4();
const AIR_REFL_SPARE_M=2; // the ripples carry the mirror image this far past the aircraft's bounds

// Half the drawing buffer, as the mirrored scene (main.js resize).
function resizeAircraftReflection(bufferW,bufferH){
  AIR_REFL.rt.setSize(Math.max(1,Math.round(bufferW*0.5)),Math.max(1,Math.round(bufferH*0.5)));
}

// How much of the aircraft's own image the water shows: all of it where the mirrored scene is not drawn.
function aircraftReflectionAmount(){
  if(!POST)return 1;
  const refl=typeof DETAIL!=='undefined'?DETAIL.reflection:null;
  return refl?1-refl.amount:0;
}

// Whether the aircraft's mirror image can be in view: its bounds (water-shadow.js, this frame) mirrored in the water
// under it. Up in the air it is out of view and the pass is skipped.
function aircraftMirrorInView(){
  if(!plane.root.visible||AIR_SHADOW.radius<=0)return false;
  const c=AIR_SHADOW.centre;
  _arV.set(c.x,2*waveHeight(c.x,c.z,RENDER_POSE.time)-c.y,c.z);
  return sphereInView(_arV,AIR_SHADOW.radius+AIR_REFL_SPARE_M);
}

// Fast: cuts the mirror camera's view at the water under the aircraft with its near plane (an oblique projection, as
// three's Reflector does), so that the floats' hulls under the surface are not seen from below in the mirror image,
// as High's clip plane keeps them out. A clip plane would give every material of the aircraft a second program (Fast draws the view with none); the
// projection's x, y and w rows, which place the image on the water (uTexMat), stay as they are.
function clipMirrorAtWater(waterY){
  if(camera.position.y<=waterY)return;
  _arPlane.normal.set(0,1,0);_arPlane.constant=-waterY;
  _arPlane.applyMatrix4(mirrorCam.matrixWorldInverse);
  const p=mirrorCam.projectionMatrix.elements;
  _arClip.set(_arPlane.normal.x,_arPlane.normal.y,_arPlane.normal.z,_arPlane.constant);
  _arQ.set((Math.sign(_arClip.x)+p[8])/p[0],(Math.sign(_arClip.y)+p[9])/p[5],-1,(1+p[10])/p[14]);
  _arClip.multiplyScalar(2/_arClip.dot(_arQ));
  p[2]=_arClip.x;p[6]=_arClip.y;p[10]=_arClip.z+1;p[14]=_arClip.w;
  mirrorCam.projectionMatrixInverse.copy(mirrorCam.projectionMatrix).invert();
}

// The aircraft and every light on the pass's layer (the lights once: they are made at start-up).
function putAircraftOnReflectionLayer(){
  if(!AIR_REFL.lightsOnLayer){
    scene.traverse(o=>{if(o.isLight)o.layers.enable(AIR_REFL.layer);});
    AIR_REFL.lightsOnLayer=true;
  }
  plane.root.traverse(o=>o.layers.enable(AIR_REFL.layer));
}

// Once per drawn frame, after the camera is placed and the aircraft's shadow pass has found its bounds.
function renderAircraftReflection(){
  const amount=aircraftMirrorInView()?aircraftReflectionAmount():0;
  waterUniforms.uAirRefl.value=amount;
  if(amount<=0)return;
  putAircraftOnReflectionLayer();
  placeMirrorCamera();
  const target=renderer.getRenderTarget(),clips=renderer.clippingPlanes,alpha=renderer.getClearAlpha();
  renderer.getClearColor(_arC);
  mirrorCam.layers.set(AIR_REFL.layer);
  try{
    if(POST)renderer.clippingPlanes=MIRROR_CLIP_PLANES; // as the mirrored scene: one plane, the same programs
    else clipMirrorAtWater(waveHeight(AIR_SHADOW.centre.x,AIR_SHADOW.centre.z,RENDER_POSE.time)-AIR_SHADOW.belowWaterM);
    renderer.setRenderTarget(AIR_REFL.rt);renderer.setClearColor(0x000000,0);renderer.clear();
    renderer.render(scene,mirrorCam);
  }finally{
    mirrorCam.layers.set(0);
    if(!POST){mirrorCam.projectionMatrix.copy(camera.projectionMatrix);mirrorCam.projectionMatrixInverse.copy(camera.projectionMatrixInverse);}
    renderer.setRenderTarget(target);renderer.clippingPlanes=clips;renderer.setClearColor(_arC,alpha);
  }
}

// The aircraft's passes over the water: its shadow, then its mirror image. Once per drawn frame (main.js), and in
// the warm-up (warmup.js) so their programs are compiled behind the loading screen.
function renderAircraftOnWater(){
  updateAircraftWaterShadow();
  renderAircraftReflection();
}
