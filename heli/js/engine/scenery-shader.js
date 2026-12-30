// The materials of everything that stands on the ground: one small shader lit exactly like the terrain (the same
// sun, sky light, cloud shadows and haze), with windows drawn on walls, and a second one for lamps seen from afar.
// A building model (scenery-parts.js) has the same light and its own way in: every part comes in the colour it was
// made in, and the shader gives each building its wash, paints its balcony fronts and lights its glass.
import { THREE } from './three.js';
import { ENV_GLSL, CLOUD_GLSL, envUniform } from './env.js';
import { SHADOW_CASTER_M } from '../model/shadow-fit.js';
import { textures } from './textures.js';
import { SHADOW_GLSL, shadowUniforms } from './shadow.js';
import { CELL_RAND_GLSL, SEEDS, SEED_STEP, STOREY_STEP, BAY_STEP, BAYS_STEP, NEAR_DRAWN_IN_M, TOWN_VERTEX_HEAD, TOWN_VERTEX_TINT, TOWN_VERTEX_BODY, TOWN_FRAGMENT_HEAD, TOWN_FRAGMENT_BODY, TOWN_FRAGMENT_GILT } from './scenery-facade.js';
import { current } from '../model/region.js';
import { BODY_PLACE, BODY_NORMAL, BODY_VERTEX } from './scenery-bodies.js';
import { GROUP, NARROW_METRES } from '../model/parts.js';
import { WASHES, PAINTS } from '../model/buildings.js';

const LAMP_MIN_ANGLE = 0.0042;      // a lamp never looks smaller than this (radians, half its glow): about 2.5 pixels at 720p
const LAMP_FAR_FADE_M = 26000;      // lamps are gone by here
const LEAF_LIFT_TEXELS = 2.5, WALL_LIFT_TEXELS = 1.2;    // a crown is lumpy: its faces look for their shadow from farther out

// Where a corner lands on the screen is reckoned from the eye (modelViewMatrix), never from its place in the world: at
// the ends of the map, 100 km from its middle, a chip's number for a place is a whole centimetre coarse, and a pane that
// lies a centimetre before its wall would be cut to pieces by it.
const VERTEX = /* glsl */`
attribute vec3 aColor;
attribute vec3 aInfo;      // x: how much of the instance's colour it takes, y: how much of the wall palette, z: own light
#ifdef HAS_UV
attribute vec2 aUv;
varying vec2 vUv;
${TOWN_VERTEX_HEAD}
#endif
uniform vec4 uFade;        // grows in between x and y metres from the eye, shrinks away between z and w
uniform vec3 uShape;       // x: 1 shrinks only the height (a house sinks into its painted roof), y: sway in the wind
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vColor;
varying vec2 vExtra;       // x: own light, y: a number per instance
${ENV_GLSL}
void main(){
  vec3 p=position;
  vec3 n=normal;
  vec3 c=aColor;
  float seed=0.0;
  float sunk=0.0;
  float grid=0.0;
#ifdef USE_INSTANCING
  vec3 origin=(modelMatrix*vec4(instanceMatrix[3].xyz,1.0)).xyz;
  float d=distance(origin.xz,EYE.xz);
  float grown=clamp((d-uFade.x)/(uFade.y-uFade.x),0.0,1.0);
#ifdef BODIES
${BODY_PLACE}
#endif
  float k=grown*(1.0-clamp((d-uFade.z)/(uFade.w-uFade.z),0.0,1.0));
  k=k*k*(3.0-2.0*k);
  p*=mix(vec3(k),vec3(1.0,k,1.0),uShape.x);
  float s1=fract(origin.x*0.0731+origin.z*0.1173);
  float s2=fract(origin.x*0.2917-origin.z*0.0541);
  seed=s1;
  // a tree leans with the gusts: more the higher up, each tree in its own time
  float gust=sin(TIME*1.7+origin.x*0.13+origin.z*0.17)+0.5*sin(TIME*3.1+origin.z*0.31);
  p.xz+=vec2(0.8,0.6)*gust*uShape.y*p.y*p.y;
  vec3 wall=mix(vec3(0.74,0.71,0.62),vec3(0.86,0.80,0.64),s1);       // whitewash to cream
  wall=mix(wall,vec3(0.38,0.55,0.68),step(0.84,s2));                    // some are the pale blue of the south
  wall=mix(wall,vec3(0.62,0.47,0.30),step(0.92,s1));                    // some ochre
#ifdef USE_INSTANCING_COLOR
${TOWN_VERTEX_TINT}
  c*=mix(vec3(1.0),tint,aInfo.x);
#endif
  c*=mix(vec3(1.0),wall,aInfo.y);
#ifdef BODIES
${BODY_NORMAL}
#endif
  vec3 m0=instanceMatrix[0].xyz;
  vec3 m1=instanceMatrix[1].xyz;
  vec3 m2=instanceMatrix[2].xyz;
  // the normal of a stretched shape: divide each axis by its stretch twice (once to undo it, once to turn it over)
  n=m0*(n.x/max(dot(m0,m0),1e-6))+m1*(n.y/max(dot(m1,m1),1e-6))+m2*(n.z/max(dot(m2,m2),1e-6));
  vec4 local=instanceMatrix*vec4(p,1.0);
#else
  vec4 local=vec4(p,1.0);
#endif
  vec4 world=modelMatrix*local;
#ifdef HAS_UV
${TOWN_VERTEX_BODY}
#ifdef BODIES
${BODY_VERTEX}
#endif
${current().ruinedTowns ? '  if(seed>1.0)vUv=vec2(-1.0);' : ''}
#endif
  vNormal=normalize((modelMatrix*vec4(n,0.0)).xyz);
  vWorld=world.xyz;
  vColor=c;
  vExtra=vec2(aInfo.z,seed);
  gl_Position=projectionMatrix*(modelViewMatrix*local);
}`;

// A narrow face of a building model (a glazing bar, a roof's rib, a moulding) takes the colour and the light of what
// it lies on as it gets smaller than a pixel or two: whole while it is this many pixels wide, gone at this few. Any
// other way it is a row of dots that come and go as the eye moves.
const NARROW_WHOLE_PX = 1.1, NARROW_GONE_PX = 0.4;
const WASH_SLOTS = (GROUP.paint - GROUP.wash) * WASHES;
// Salts of the numbers a building model draws from its own number: one for a balcony's paint (the windows' are
// scenery-facade.js's, so a model and its far box light the same rooms).
const PAINT_SALT = 5 * SEEDS;

// A building model (scenery-parts.js). Each instance: a matrix that may mirror it (x scale -1), stretch it and
// squash it (a ruin), and whose last row is no matrix's: it says where this strip of the building stands in the
// building, along it and up (a building put together bay by bay is many instances with one place and one turn);
// and a colour that carries no colour (scenery-facade.js STOREY_STEP).
const PARTS_PLACE = /* glsl */`
  vec3 p=position;
  mat4 im=instanceMatrix;
  p.xy+=vec2(im[0].w,im[1].w);
  im[0].w=0.0;
  im[1].w=0.0;
  im[2].w=0.0;
  vec3 origin=(modelMatrix*vec4(im[3].xyz,1.0)).xyz;
  float d=distance(origin.xz,EYE.xz);
  float k=1.0-clamp((d-uFade.z)/(uFade.w-uFade.z),0.0,1.0);
  k=k*k*(3.0-2.0*k);
  // going under the horizon it is pressed down and drawn in a little, to stay inside the far box that takes over
  p.y*=k;
  p.xz-=clamp(p.xz,-${NEAR_DRAWN_IN_M.toFixed(1)},${NEAR_DRAWN_IN_M.toFixed(1)})*(1.0-smoothstep(0.90,0.98,k));
  vec4 local=im*vec4(p,1.0);
  vec4 world=modelMatrix*local;
`;
const PARTS_VERTEX = /* glsl */`
attribute vec4 aColor;     // rgb: the colour the part was made in, as the eye sees it; alpha: what it is (model/parts.js GROUP) / 255
attribute vec4 aBack;      // a narrow face (w: how narrow, 0: not): which way the surface it lies on looks
attribute vec4 aBackColor; // and that surface's colour, as aColor
attribute vec2 aRoom;      // glass and painted fronts: the bay and the storey of the room behind (a strip's bay: 0, or -1 on the back wall)
uniform vec4 uFade;
uniform vec3 uShape;
uniform vec3 uWash[${WASH_SLOTS}];
uniform vec3 uPaint[${PAINTS}];
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vColor;
varying vec2 vExtra;       // x: 1 unless burnt out, y: how much of it is glass (a bar that fades into its pane becomes glass)
flat varying vec3 vRoom;   // bay, storey, 1 on glass
flat varying float vSeed;  // the building's own number: a whole number and a half
${ENV_GLSL}
${CELL_RAND_GLSL}
/** Which way a face of a stretched, turned, mirrored building looks in the world. */
vec3 turned(mat4 im,vec3 n){
  vec3 m0=im[0].xyz;
  vec3 m1=im[1].xyz;
  vec3 m2=im[2].xyz;
  return normalize((modelMatrix*vec4(m0*(n.x/max(dot(m0,m0),1e-6))+m1*(n.y/max(dot(m1,m1),1e-6))+m2*(n.z/max(dot(m2,m2),1e-6)),0.0)).xyz);
}
/** A part's colour in this building: its own, washed, or a balcony front's paint. */
vec3 paintOf(vec4 made,vec2 room,float washes,float own){
  float group=floor(made.a*255.0+0.5);
  vec3 c=made.rgb*made.rgb;
  if(group>${(GROUP.wash - 0.5).toFixed(1)}&&group<${(GROUP.paint - 0.5).toFixed(1)}){
    float turn=group<${(GROUP.wash + 0.5).toFixed(1)}?1.0:group<${(GROUP.wash + 1.5).toFixed(1)}?${WASHES.toFixed(1)}:${(WASHES * WASHES).toFixed(1)};
    float pick=mod(floor(washes/turn+0.01),${WASHES.toFixed(1)});
    c*=uWash[int(group-${GROUP.wash.toFixed(1)})*${WASHES}+int(pick)];
  }else if(group>${(GROUP.paint - 0.5).toFixed(1)}&&group<${(GROUP.paint + 0.5).toFixed(1)}){
    c=uPaint[int(cellRand(room,own+${PAINT_SALT.toFixed(1)})*${(PAINTS - 0.001).toFixed(3)})];
  }
  return c;
}
void main(){
${PARTS_PLACE}
  float own=floor(instanceColor.g/${SEED_STEP.toFixed(1)});
  float storey=floor(instanceColor.r/${STOREY_STEP.toFixed(1)});
  float kept=instanceColor.r-storey*${STOREY_STEP.toFixed(1)};
  float bays=floor(instanceColor.b/${BAYS_STEP.toFixed(1)});
  float bay=floor((instanceColor.b-bays*${BAYS_STEP.toFixed(1)})/${BAY_STEP.toFixed(1)});
  float washes=instanceColor.b-bays*${BAYS_STEP.toFixed(1)}-bay*${BAY_STEP.toFixed(1)};
  // the room behind: a strip's own bay and storey, and where the strip stands (on the back wall the bays are
  // counted from the other end, as the far box counts them)
  vec2 room=vec2(aRoom.x<-0.5?bays+aRoom.x-bay:aRoom.x+bay,aRoom.y+storey);
  vec3 c=paintOf(aColor,room,washes,own);
  float glass=step(${(GROUP.glass - 0.5).toFixed(1)}/255.0,aColor.a),pane=glass;
  vec3 facing=turned(im,normal);
  if(aBack.w>0.0){
    float wide=aBack.w*${(127 * NARROW_METRES).toFixed(4)};
    float fade=1.0-smoothstep(${NARROW_GONE_PX.toFixed(2)},${NARROW_WHOLE_PX.toFixed(2)},wide/max(distance(world.xyz,EYE)*PIXEL_RAD,1e-5));
    // (single sheets are written either way round: of both faces, the side the eye sees)
    vec3 b=turned(im,aBack.xyz),toEye=EYE-world.xyz;
    if(dot(b,toEye)<0.0)b=-b;
    if(dot(facing,toEye)<0.0)facing=-facing;
    pane=step(${(GROUP.glass - 0.5).toFixed(1)}/255.0,aBackColor.a);
    glass=pane*fade;
    c=mix(c,paintOf(aBackColor,room,washes,own),fade);
    facing=mix(facing,b,fade);
  }
  vNormal=normalize(facing);
  vWorld=world.xyz;
  vColor=c*kept;
  vExtra=vec2(step(0.5,kept),glass);
  vRoom=vec3(room,pane);
  vSeed=own+0.5;
  gl_Position=projectionMatrix*(modelViewMatrix*local);
}`;
// The same for the shadow picture.
const PARTS_DEPTH_VERTEX = /* glsl */`
uniform vec4 uFade;
${ENV_GLSL}
void main(){
${PARTS_PLACE}
  gl_Position=projectionMatrix*viewMatrix*world;
}`;

// The same shapes drawn from the sun for the shadow picture: where each point stands and nothing else. It repeats
// VERTEX's shrinking and swaying, but takes no notice of a layer's growing in: the near trees throw the shadows
// of the close ones too.
const DEPTH_VERTEX = /* glsl */`
uniform vec4 uFade;
uniform vec3 uShape;
${ENV_GLSL}
void main(){
  vec3 p=position;
#ifdef USE_INSTANCING
  vec3 origin=(modelMatrix*vec4(instanceMatrix[3].xyz,1.0)).xyz;
  float d=distance(origin.xz,EYE.xz);
#ifdef BODIES
  float grown=clamp((d-uFade.x)/(uFade.y-uFade.x),0.0,1.0);       // (nearer than that its model throws the shadow)
${BODY_PLACE}
#else
  float grown=1.0;
#endif
  float k=grown*(1.0-clamp((d-uFade.z)/(uFade.w-uFade.z),0.0,1.0));
  k=k*k*(3.0-2.0*k);
  p*=mix(vec3(k),vec3(1.0,k,1.0),uShape.x);
  float gust=sin(TIME*1.7+origin.x*0.13+origin.z*0.17)+0.5*sin(TIME*3.1+origin.z*0.31);
  p.xz+=vec2(0.8,0.6)*gust*uShape.y*p.y*p.y;
  vec4 world=modelMatrix*(instanceMatrix*vec4(p,1.0));
#else
  vec4 world=modelMatrix*vec4(p,1.0);
#endif
  gl_Position=projectionMatrix*viewMatrix*world;
}`;
const DEPTH_FRAGMENT = 'void main(){gl_FragColor=vec4(1.0);}';

const FRAGMENT = /* glsl */`
uniform sampler2D tNoise;
uniform vec4 uLook;        // x: how far the light wraps round a shape (leaves), y: share of windows lit by night, z: their light,
                           // w: how far (texels of the shadow picture) a point is lifted off its face before it looks for its shadow
#ifdef HAS_UV
varying vec2 vUv;
#endif
#ifdef APRON
uniform vec4 uApron;       // half width, half length (metres), 1 for a forward base's bare ground, radius of the pad's ring
#endif
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vColor;
varying vec2 vExtra;
${ENV_GLSL}
${CLOUD_GLSL}
${SHADOW_GLSL}
${CELL_RAND_GLSL}float line(float d,float halfWidth,float px){return 1.0-smoothstep(halfWidth-px,halfWidth+px,abs(d));}
#ifdef FACADE
${TOWN_FRAGMENT_HEAD}
#endif
#ifdef PARTS
uniform vec4 uParts;       // x: this shape's lit windows by night, against the usual share
flat varying vec3 vRoom;
flat varying float vSeed;
#endif
void main(){
  vec3 N=normalize(vNormal);
#ifdef DOUBLE_SIDED
  if(!gl_FrontFacing)N=-N;
#endif
  vec3 base=vColor;
  vec3 glow=vColor*vExtra.x;
  vec3 V=normalize(EYE-vWorld);
  float shine=0.0;
#ifdef PARTS
  // a model is built both ways round (some stand as their mirror image) and its roofs are single sheets: the
  // side that faces the eye is the one that is lit
  if(dot(N,V)<0.0)N=-N;
  glow=vec3(0.0);
  if(vRoom.z>0.5){
    // glass: curtains in some rooms, and by night a light behind some, the same rooms the far box lights
    // (scenery-facade.js: the same numbers from the same bay, storey and building)
    float seed=floor(vSeed);
    float h=cellRand(vRoom.xy,seed);
    float h2=cellRand(vRoom.xy,seed+${SEEDS.toFixed(1)});
    float own=cellRand(vec2(0.0),seed+${(3 * SEEDS).toFixed(1)});
    base=mix(base,vec3(0.17,0.16,0.13)*vExtra.x+base*(1.0-vExtra.x),step(0.74,h2)*0.55*vExtra.y);
    shine=vExtra.x*vExtra.y;
    float litShare=clamp(uLook.y*uParts.x*(0.5+1.2*own),0.0,0.95);
    float lit=step(1.0-litShare,h)*NIGHT*powerAt(vWorld.xz)*vExtra.x*vExtra.y;
    vec3 lamp=mix(vec3(1.0,0.58,0.26),vec3(1.0,0.80,0.52),h2);
    lamp=mix(lamp,vec3(0.66,0.80,1.0),step(0.90,h2));
    glow=lamp*lit*uLook.z*(0.45+0.55*cellRand(vRoom.xy,seed+${(4 * SEEDS).toFixed(1)}));
  }
#endif
#ifdef FACADE
${TOWN_FRAGMENT_BODY}
#endif
#ifdef APRON
  {
    vec2 q=vUv;
    float px=max(fwidth(q.x),fwidth(q.y));
    float far=smoothstep(0.6,2.5,px);
    if(uApron.z<0.5){
      // concrete slabs: each a shade of its own, tar in the joints, old stains
      vec2 slab=floor(q/6.0);
      vec2 js=abs(fract(q/6.0)-0.5)*6.0;
      float joint=line(3.0-max(js.x,js.y),0.07,px)*(1.0-far);
      base*=0.86+0.22*cellRand(slab,0.0);
      base*=0.80+0.40*texture2D(tNoise,q/37.0).r;
      base=mix(base,vec3(0.025),joint*0.8);
      // the helipad: a ring and an H, and a white line round the apron
      float r=length(q);
      float paint=line(r-uApron.w,0.45,px);
      float bars=line(abs(q.x)-3.0,0.5,px)*step(abs(q.y),5.0);
      bars=max(bars,line(q.y,0.5,px)*step(abs(q.x),3.0));
      paint=max(paint,bars);
      vec2 e=uApron.xy-abs(q);
      paint=max(paint,line(min(e.x,e.y)-2.0,0.12,px)*0.7);
      base=mix(base,vec3(0.72,0.72,0.68),paint*(0.75+0.25*texture2D(tNoise,q/3.0).g));
      // a yellow line from the pad to the hangars
      float taxi=line(q.x,0.10,px)*step(q.y,-uApron.w-2.0);
      base=mix(base,vec3(0.70,0.50,0.05),taxi*0.8);
    }else{
      // a forward base's ground: worn bare round the pad, in tracks between the tents, and grown over toward a ragged edge
      vec2 e=abs(q)/uApron.xy;
      float worn=1.0-length(e*e)*1.15;
      float rough=texture2D(tNoise,q/61.0).r*0.6+texture2D(tNoise,q/17.0).g*0.4;
      worn+=(rough-0.5)*0.9;
      if(worn<0.12)discard;
      float fine=mix(texture2D(tNoise,q/2.3).r,0.5,far);
      base*=0.62+0.5*rough+0.3*(fine-0.5);
      // wheel tracks: a loop past the stores and the tents, two ruts wide
      float loop=length(q*vec2(0.78,1.0)+vec2(0.0,2.0)*rough)-19.0;
      base*=1.0-0.24*line(abs(loop)-0.95,0.32,px+0.12);
      base=mix(vec3(0.115,0.155,0.045)*(0.6+0.8*rough),base,smoothstep(0.14,0.42,worn));
    }
  }
#endif
  float cloud=cloudField(vWorld.xz+SUN_DIR.xz/SUN_DIR.y*(CLOUD_ALT-vWorld.y));
  float sunlit=1.0-0.78*cloud;
  vec3 toHeli=HELI_POS-vWorld;
  float up=dot(toHeli,SUN_DIR);
  float off=length(toHeli-SUN_DIR*up);
  float soft=HELI_R+up*0.035;
  float cover;
  sunlit*=sunShadow(vWorld,N,uLook.w,0.12,cover);
  // (the real shadows reach up only so far: above that height the helicopter's is the disc again)
  float realHeli=cover*(1.0-smoothstep(${(SHADOW_CASTER_M * 0.8).toFixed(1)},${(SHADOW_CASTER_M * 0.97).toFixed(1)},toHeli.y));
  sunlit*=1.0-0.72*(1.0-realHeli)*step(0.0,up)*(1.0-smoothstep(soft*0.45,soft*1.15,off))*exp(-max(up,0.0)/900.0);
  float nl=max((dot(N,SUN_DIR)+uLook.x)/(1.0+uLook.x),0.0);
  vec3 light=SUN_COL*nl*sunlit+AMB_SKY*(0.55+0.45*N.y)+AMB_GROUND;
  vec3 col=base*light+glow;
#if defined(FACADE)||defined(PARTS)
  // glass shows the sky, and the low sun flashes in it
  vec3 R=reflect(-V,N);
  R.y=abs(R.y);
  col+=shine*(skyBase(R)*0.10+SUN_COL*sunlit*pow(max(dot(R,SUN_DIR),0.0),60.0)*0.8);
#endif
#ifdef FACADE
${TOWN_FRAGMENT_GILT}
#endif
  col=applyHaze(col,vWorld);
  gl_FragColor=vec4(col,1.0);
}`;

/**
 * A scenery material. options: { facade, apron, doubleSided, fade: [in0, in1, out0, out1] metres, sinkOnly,
 * swayM, wrap, litShare, litPower, polygonOffset, apronBox: [halfW, halfL, bare ground, ring], town (the instances are
 * town buildings: scenery-facade.js), skyline (they are the far view's plain boxes), bodies (with skyline: the geometry is
 * scenery-bodies.js's and instances may be plain bodies), parts (the geometry is a
 * building model: scenery-parts.js; with look: its shapeLook, and depth: the shadow material of another such
 * material to share) }.
 * Its `userData.depth` is the material the same shapes are drawn with into the shadow picture.
 */
export function makeSceneryMaterial(options = {}) {
  const defines = {};
  if (options.facade) defines.FACADE = 1;
  if (options.apron) defines.APRON = 1;
  if (options.facade || options.apron) defines.HAS_UV = 1;
  if (options.doubleSided) defines.DOUBLE_SIDED = 1;
  if (options.town) defines.TOWN = 1;
  if (options.skyline) defines.SKYLINE = 1;
  if (options.parts) defines.PARTS = 1;
  if (options.bodies) defines.BODIES = 1;
  const fade = options.fade || [-2, -1, 1e8, 2e8];
  const uniforms = {
    uEnv: envUniform(),
    tNoise: { value: textures.noise },
    uFade: { value: new THREE.Vector4(fade[0], fade[1], fade[2], fade[3]) },
    uShape: { value: new THREE.Vector3(options.sinkOnly ? 1 : 0, options.swayM || 0, 0) },
    uLook: { value: new THREE.Vector4(options.wrap || 0, options.litShare || 0, options.litPower || 0, options.wrap ? LEAF_LIFT_TEXELS : WALL_LIFT_TEXELS) },
    ...shadowUniforms,
  };
  if (options.apron) uniforms.uApron = { value: new THREE.Vector4(...options.apronBox) };
  if (options.parts) {
    const look = options.look;
    uniforms.uWash = { value: look.wash };
    uniforms.uPaint = { value: look.paint };
    uniforms.uParts = { value: new THREE.Vector4(look.lights, 0, 0, 0) };
  }
  const material = new THREE.ShaderMaterial({
    defines, uniforms, vertexShader: options.parts ? PARTS_VERTEX : VERTEX, fragmentShader: FRAGMENT,
    side: options.doubleSided || options.parts ? THREE.DoubleSide : THREE.FrontSide,
  });
  // walls and roofs are single sheets: both their sides are drawn into the shadow picture, or a roof seen from the
  // sun would throw none. A crown is a closed lump: its far side is enough, and its near side cannot shade itself.
  if (options.facade || options.parts) material.shadowSide = THREE.DoubleSide;
  material.userData.depth = options.depth || new THREE.ShaderMaterial({
    defines: options.bodies ? { BODIES: 1 } : {}, uniforms: { uEnv: uniforms.uEnv, uFade: uniforms.uFade, uShape: uniforms.uShape }, vertexShader: options.parts ? PARTS_DEPTH_VERTEX : DEPTH_VERTEX, fragmentShader: DEPTH_FRAGMENT,
  });
  if (options.polygonOffset) {
    material.polygonOffset = true;
    material.polygonOffsetFactor = -2;
    material.polygonOffsetUnits = -options.polygonOffset;
  }
  return material;
}

const LAMP_VERTEX = /* glsl */`
attribute vec2 aCorner;
attribute vec4 aLamp;      // colour (HDR) and the glow's real half size in metres
attribute vec2 aBlink;     // x: flashes a second (0: steady), y: 1 burns by day too
varying vec2 vCorner;
varying vec3 vLamp;
${ENV_GLSL}
void main(){
  vec4 world=modelMatrix*vec4(position,1.0);
  vec4 mv=viewMatrix*world;
  float dist=max(-mv.z,1.0);
  float size=max(aLamp.a,dist*${LAMP_MIN_ANGLE});
  // pull the glow toward the eye by its own size so the ground it stands on does not cut it in half
  mv.xyz*=1.0-min(size*1.5/dist,0.5);
  mv.xy+=aCorner*size;
  // a lamp kept bigger than life would be brighter than life: take some of that back
  float kept=aLamp.a/size;
  float dark=mix(1.0-smoothstep(0.02,0.20,REAL_SUN.y),1.0,aBlink.y);
  float flash=aBlink.x>0.0?smoothstep(0.55,0.75,sin(TIME*6.2832*aBlink.x+world.x*0.7)*0.5+0.5):1.0;
  float haze=1.0-hazeAmount(world.xyz);
  float gone=1.0-smoothstep(${(LAMP_FAR_FADE_M * 0.6).toFixed(1)},${LAMP_FAR_FADE_M.toFixed(1)},dist);
  vLamp=aLamp.rgb*mix(1.0,0.25,NIGHT)*dark*flash*haze*haze*gone*mix(0.45,1.0,sqrt(kept));
  vCorner=aCorner;
  gl_Position=projectionMatrix*mv;
}`;

const LAMP_FRAGMENT = /* glsl */`
varying vec2 vCorner;
varying vec3 vLamp;
void main(){
  float r2=dot(vCorner,vCorner);
  float core=exp(-r2*9.0);
  float halo=max(1.0-sqrt(r2),0.0);
  gl_FragColor=vec4(vLamp*(core+0.10*halo*halo),1.0);
}`;

/** Lamps: little glows that face the eye, added to the picture, never smaller than a couple of pixels. */
export function makeLampMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uEnv: envUniform() }, vertexShader: LAMP_VERTEX, fragmentShader: LAMP_FRAGMENT,
    blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
  });
}

/** Lamp geometry from a flat list: [x, y, z, r, g, b, sizeM, flashesPerS, byDay] for each lamp. */
export function lampGeometry(lamps) {
  const STRIDE = 9;
  const count = lamps.length / STRIDE;
  const position = new Float32Array(count * 12), corner = new Float32Array(count * 8);
  const lamp = new Float32Array(count * 16), blink = new Float32Array(count * 8);
  const index = new Uint16Array(count * 6);
  const CORNERS = [-1, -1, 1, -1, 1, 1, -1, 1];
  for (let i = 0; i < count; i++) {
    const from = i * STRIDE;
    for (let v = 0; v < 4; v++) {
      position.set([lamps[from], lamps[from + 1], lamps[from + 2]], i * 12 + v * 3);
      corner.set([CORNERS[v * 2], CORNERS[v * 2 + 1]], i * 8 + v * 2);
      lamp.set([lamps[from + 3], lamps[from + 4], lamps[from + 5], lamps[from + 6]], i * 16 + v * 4);
      blink.set([lamps[from + 7], lamps[from + 8]], i * 8 + v * 2);
    }
    index.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('aCorner', new THREE.BufferAttribute(corner, 2));
  geometry.setAttribute('aLamp', new THREE.BufferAttribute(lamp, 4));
  geometry.setAttribute('aBlink', new THREE.BufferAttribute(blink, 2));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.computeBoundingSphere();
  geometry.boundingSphere.radius += 150;
  return geometry;
}
