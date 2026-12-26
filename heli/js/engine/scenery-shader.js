// The materials of everything that stands on the ground: one small shader lit exactly like the terrain (the same
// sun, sky light, cloud shadows and haze), with windows drawn on walls, and a second one for lamps seen from afar.
import { THREE } from './three.js';
import { ENV_GLSL, CLOUD_GLSL, envUniform } from './env.js';
import { SHADOW_CASTER_M } from '../model/shadow-fit.js';
import { textures } from './textures.js';
import { SHADOW_GLSL, shadowUniforms } from './shadow.js';

const LAMP_MIN_ANGLE = 0.0042;      // a lamp never looks smaller than this (radians, half its glow): about 2.5 pixels at 720p
const LAMP_FAR_FADE_M = 26000;      // lamps are gone by here
const LEAF_LIFT_TEXELS = 2.5, WALL_LIFT_TEXELS = 1.2;    // a crown is lumpy: its faces look for their shadow from farther out

const VERTEX = /* glsl */`
attribute vec3 aColor;
attribute vec3 aInfo;      // x: how much of the instance's colour it takes, y: how much of the wall palette, z: own light
#ifdef HAS_UV
attribute vec2 aUv;
varying vec2 vUv;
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
#ifdef USE_INSTANCING
  vec3 origin=(modelMatrix*vec4(instanceMatrix[3].xyz,1.0)).xyz;
  float d=distance(origin.xz,EYE.xz);
  float k=clamp((d-uFade.x)/(uFade.y-uFade.x),0.0,1.0)*(1.0-clamp((d-uFade.z)/(uFade.w-uFade.z),0.0,1.0));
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
  c*=mix(vec3(1.0),instanceColor,aInfo.x);
#endif
  c*=mix(vec3(1.0),wall,aInfo.y);
  vec3 m0=instanceMatrix[0].xyz;
  vec3 m1=instanceMatrix[1].xyz;
  vec3 m2=instanceMatrix[2].xyz;
  // the normal of a stretched shape: divide each axis by its stretch twice (once to undo it, once to turn it over)
  n=m0*(n.x/max(dot(m0,m0),1e-6))+m1*(n.y/max(dot(m1,m1),1e-6))+m2*(n.z/max(dot(m2,m2),1e-6));
  vec4 world=modelMatrix*(instanceMatrix*vec4(p,1.0));
#else
  vec4 world=modelMatrix*vec4(p,1.0);
#endif
  vNormal=normalize((modelMatrix*vec4(n,0.0)).xyz);
  vWorld=world.xyz;
  vColor=c;
  vExtra=vec2(aInfo.z,seed);
#ifdef HAS_UV
  vUv=aUv;
#endif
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
  float k=1.0-clamp((d-uFade.z)/(uFade.w-uFade.z),0.0,1.0);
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
uniform vec4 uApron;       // half width, half length (metres), 1 for steel planking, radius of the pad's ring
#endif
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vColor;
varying vec2 vExtra;
${ENV_GLSL}
${CLOUD_GLSL}
${SHADOW_GLSL}
float hash2(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
float line(float d,float halfWidth,float px){return 1.0-smoothstep(halfWidth-px,halfWidth+px,abs(d));}
void main(){
  vec3 N=normalize(vNormal);
#ifdef DOUBLE_SIDED
  if(!gl_FrontFacing)N=-N;
#endif
  vec3 base=vColor;
  vec3 glow=vColor*vExtra.x;
  vec3 V=normalize(EYE-vWorld);
  float shine=0.0;
#ifdef FACADE
  if(vUv.x>-0.5){
    // windows: a grid in window widths and storeys; they melt into the wall's average when smaller than a pixel
    vec2 fw=max(fwidth(vUv),vec2(0.0005));
    vec2 w=fract(vUv);
    vec2 id=floor(vUv);
    float wx=smoothstep(0.24-fw.x,0.24+fw.x,w.x)*(1.0-smoothstep(0.76-fw.x,0.76+fw.x,w.x));
    float wy=smoothstep(0.30-fw.y,0.30+fw.y,w.y)*(1.0-smoothstep(0.78-fw.y,0.78+fw.y,w.y));
    float win=mix(wx*wy,0.25,smoothstep(0.35,1.0,max(fw.x,fw.y)));
    float h=hash2(id+vExtra.y*91.0);
    base=mix(base,vec3(0.030,0.040,0.055),win);
    shine=win;
    // blackout: only a few windows show a light, and dimly
    float lit=step(1.0-uLook.y,h)*NIGHT;
    glow+=vec3(1.0,0.62,0.30)*lit*win*uLook.z*(0.4+0.6*hash2(id.yx+3.7));
  }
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
      base*=0.86+0.22*hash2(slab);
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
      // steel planking: long plates laid in courses, each a little different, rust at the laps
      vec2 plank=vec2(floor(q.x/3.0+0.5*mod(floor(q.y/0.45),2.0)),floor(q.y/0.45));
      base*=0.80+0.30*hash2(plank);
      float lap=line(fract(q.y/0.45)-0.5,0.42,px/0.45);
      base=mix(base*vec3(0.55,0.42,0.34),base,mix(lap,0.9,far));
      float r=length(q);
      float paint=line(r-uApron.w,0.30,px);
      paint=max(paint,line(abs(q.x)-2.0,0.35,px)*step(abs(q.y),3.5));
      paint=max(paint,line(q.y,0.35,px)*step(abs(q.x),2.0));
      base=mix(base,vec3(0.70,0.62,0.20),paint*0.8);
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
#ifdef FACADE
  // glass shows the sky, and the low sun flashes in it
  vec3 R=reflect(-V,N);
  R.y=abs(R.y);
  col+=shine*(skyBase(R)*0.10+SUN_COL*sunlit*pow(max(dot(R,SUN_DIR),0.0),60.0)*0.8);
#endif
  col=applyHaze(col,vWorld);
  gl_FragColor=vec4(col,1.0);
}`;

/**
 * A scenery material. options: { facade, apron, doubleSided, fade: [in0, in1, out0, out1] metres, sinkOnly,
 * swayM, wrap, litShare, litPower, polygonOffset, apronBox: [halfW, halfL, steel, ring] }.
 * Its `userData.depth` is the material the same shapes are drawn with into the shadow picture.
 */
export function makeSceneryMaterial(options = {}) {
  const defines = {};
  if (options.facade) defines.FACADE = 1;
  if (options.apron) defines.APRON = 1;
  if (options.facade || options.apron) defines.HAS_UV = 1;
  if (options.doubleSided) defines.DOUBLE_SIDED = 1;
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
  const material = new THREE.ShaderMaterial({
    defines, uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT,
    side: options.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
  });
  // walls and roofs are single sheets: both their sides are drawn into the shadow picture, or a roof seen from the
  // sun would throw none. A crown is a closed lump: its far side is enough, and its near side cannot shade itself.
  if (options.facade) material.shadowSide = THREE.DoubleSide;
  material.userData.depth = new THREE.ShaderMaterial({
    uniforms: { uEnv: uniforms.uEnv, uFade: uniforms.uFade, uShape: uniforms.uShape }, vertexShader: DEPTH_VERTEX, fragmentShader: DEPTH_FRAGMENT,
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
