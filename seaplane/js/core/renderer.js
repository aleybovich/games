'use strict';
/* js/core/renderer.js: the Babylon.js engine, the scene, the camera and the quality switches (ARCHITECTURE 4.4.1). */
/* =============================== ENGINE =============================== */
const HQ=settings.quality==='high';
const canvas=document.getElementById('gl');
/* The scene is drawn into a texture (js/core/postfx.js), never straight to the canvas, so the canvas itself needs no
   depth and no smoothing. Three of the engine's options carry the endless world:
   - large world rendering: everything is drawn relative to the camera, with the sums done in double precision, so the
     aircraft is as steady a hundred kilometres from home as it is at the dock;
   - the depth of near and far turned round (1 near, 0 far) in a float depth buffer: millimetres at the wingtip and no
     flicker on a shore ten kilometres away, without the per-pixel cost of a logarithmic depth buffer, which stops a
     phone's GPU from skipping what is hidden. It needs EXT_clip_control; without it the depth runs the usual way, with
     the nearest visible distance farther out (camera.minZ below) to keep far shores steady. */
const engine=new BABYLON.Engine(canvas,false,{antialias:false,alpha:false,depth:false,stencil:false,powerPreference:'high-performance',
  useNDCHalfZRange:true,useLargeWorldRendering:true,useExactSrgbConversions:true,audioEngine:false,doNotHandleTouchAction:true},false);
/* Babylon.js turns uniform buffers off by the browser's name (every Chrome on a Mac, some on phones). The world's sky, light
   and haze travel in one (env-uniforms.js) and there is no other way for them, so they are on wherever WebGL 2 is. Before
   the scene is made: it and its materials look at this once. */
engine.disableUniformBuffers=false;
BABYLON.Effect.PersistentMode=true; // a shader program stays when the last thing drawn with it goes: it will be wanted again
const DEPTH={reversed:engine.isNDCHalfZRange};
engine.useReverseDepthBuffer=DEPTH.reversed;
const CAPS=engine.getCaps();
const PIXEL_RATIO=Math.min(window.devicePixelRatio||1,HQ?1.5:1.3);
let renderPixelRatio=PIXEL_RATIO; // what is drawn now: PIXEL_RATIO, or less while frames run long (adaptive-resolution.js)

const scene=new BABYLON.Scene(engine);
scene.useRightHandedSystem=true;
scene.clearColor=new BABYLON.Color4(0,0,0,0);
scene.skipPointerMovePicking=scene.skipPointerDownPicking=scene.skipPointerUpPicking=true;
scene.fogEnabled=false; // the haze is the game's own (js/core/world-effects.js)
scene.imageProcessingConfiguration.applyByPostProcess=true; // materials hand on scene light; js/core/postfx.js makes the picture

const _camF=new Vec3(),_camR=new Vec3(),_camU=new Vec3();
/* The camera: a place, a point it looks at and which way is up. */
class ViewCamera extends BABYLON.Camera{
  constructor(name,sceneOfIt){
    super(name,new BABYLON.Vector3(0,3,10),sceneOfIt);
    this.aim=new BABYLON.Vector3(0,0,0);this.lookMatrix=new BABYLON.Matrix();
  }
  lookAt(x,y,z){if(typeof x==='object')this.aim.set(x.x,x.y,x.z);else this.aim.set(x,y,z);return this;}
  setUp(x,y,z){if(typeof x==='object')this.upVector.set(x.x,x.y,x.z);else this.upVector.set(x,y,z);return this;}
  /* The view's height (radians) and its width as a share of it. (Babylon.js would take the shape of whatever is being
     drawn into at the time of asking: a shadow map is square.) */
  setLens(fov,aspect){
    const near=this.minZ,far=this.maxZ,r=DEPTH.reversed,m=new BABYLON.Matrix();
    this.fov=fov;this.aspect=aspect;
    BABYLON.Matrix.PerspectiveFovRHToRef(fov,aspect,r?far:near,r?near:far,m,true,engine.isNDCHalfZRange,0,r);
    this.freezeProjectionMatrix(m);this._refreshFrustumPlanes=true;
  }
  // Unit vector the camera looks along, into out (a Vec3).
  forward(out){return out.set(this.aim.x-this.position.x,this.aim.y-this.position.y,this.aim.z-this.position.z).normalize();}
  // The camera's axes in the world: { right, up, back } (Vec3), as it stands now.
  axes(out){
    const m=this.getViewMatrix(true).m;
    out.right.set(m[0],m[4],m[8]);out.up.set(m[1],m[5],m[9]);out.back.set(m[2],m[6],m[10]);
    return out;
  }
  // A world point as the camera sees it: x right, y up, -z ahead (m), into out (a Vec3).
  toEye(p,out){
    const m=this.getViewMatrix().m,x=p.x-this.position.x,y=p.y-this.position.y,z=p.z-this.position.z;
    return out.set(x*m[0]+y*m[4]+z*m[8],x*m[1]+y*m[5]+z*m[9],x*m[2]+y*m[6]+z*m[10]);
  }
  // Where a world point is on the screen: x and y -1..1, z 1 when it is behind the camera (a Vec3), else 0.
  // As the camera stands now: the transformation matrix alone would be the last drawn frame's.
  project(p,out){
    this.getViewMatrix(true);
    const m=this.getTransformationMatrix().m,w=p.x*m[3]+p.y*m[7]+p.z*m[11]+m[15];
    return out.set((p.x*m[0]+p.y*m[4]+p.z*m[8]+m[12])/w,(p.x*m[1]+p.y*m[5]+p.z*m[9]+m[13])/w,w>0?0:1);
  }
  // Turns the view a little where it stands: roll counter-clockwise, then pitch upward (radians).
  nudge(roll,pitch){
    const f=this.forward(_camF),r=_camR.crossVectors(f,_camU.set(this.upVector.x,this.upVector.y,this.upVector.z)).normalize(),u=_camU.crossVectors(r,f);
    const far=BABYLON.Vector3.Distance(this.aim,this.position)*Math.tan(pitch);
    this.aim.addInPlaceFromFloats(u.x*far,u.y*far,u.z*far);
    const c=Math.cos(roll),s=Math.sin(roll);
    this.upVector.set(u.x*c-r.x*s,u.y*c-r.y*s,u.z*c-r.z*s);
  }
  _isSynchronizedViewMatrix(){return false;}
  _getViewMatrix(){
    BABYLON.Matrix.LookAtRHToRef(this.position,this.aim,this.upVector,this.lookMatrix);
    return this.lookMatrix;
  }
}
const camera=new ViewCamera('view',scene);
camera.minZ=DEPTH.reversed?0.2:1;camera.maxZ=40000;camera.setLens(60*D2R,1);
scene.activeCamera=camera;
// Puts the camera somewhere, upright (tests and tools).
function placeCamera(x,y,z,atX,atY,atZ){camera.position.set(x,y,z);camera.setUp(0,1,0);camera.lookAt(atX,atY,atZ);}

/* What a mesh is drawn in (a mesh's layerMask against the camera's): everything by default. */
const LAYER={world:0x0FFFFFFF,hidden:0};

// What moves with simulation time in the shaders: their clock (s), and how far the clouds have drifted (m), sky.js.
const SHADER_CLOCK={timeS:0,cloudX:0,cloudZ:0};
