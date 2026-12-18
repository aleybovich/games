// Planets and moons. A world's surface is painted once into two cube maps when you arrive (colour + height,
// and clouds + city lights + water + lava), then drawn each frame by a cheap shader that lights it:
// relief from the height, sea glint, drifting clouds and their shadows, night lights, air glow, ring shadows.
import { THREE, disposeTree } from './three.js';
import { gfx, IS_TOUCH } from './gfx.js';
import { NOISE, WORLEY, RING_DENSITY } from './glsl.js';
import { clamp } from '../model/rng.js';

const TYPE_INDEX = { terran: 0, ocean: 1, desert: 2, ice: 3, lava: 4, toxic: 5, gas: 6, barren: 7 };
/** c: deep sea, shallows, lowland, highland, peaks. */
const PRESETS = {
  terran: { c: ['#06204f', '#1a6ba8', '#3b7434', '#7a6a47', '#f0f2f4'], atmo: '#5aa6ff', sea: 0.5, wet: 1, ice: 1, cloud: 0.85, lights: 1, air: 1, bump: 1 },
  ocean: { c: ['#051a45', '#1b78b5', '#c9b47e', '#5f8a4a', '#f2f2f2'], atmo: '#6ab8ff', sea: 0.6, wet: 1, ice: 0.8, cloud: 0.95, lights: 0.6, air: 1, bump: 0.8 },
  desert: { c: ['#6e3f22', '#9a5c33', '#d49d5c', '#b5703f', '#f3d9a8'], atmo: '#ffb46e', sea: 0.33, wet: 0, ice: 0.35, cloud: 0.2, lights: 0.8, air: 0.7, bump: 1.3 },
  ice: { c: ['#1f3f63', '#5e95ba', '#d2e6f2', '#a8c3d8', '#ffffff'], atmo: '#a6dcff', sea: 0.44, wet: 0.45, ice: 1, cloud: 0.5, lights: 0.4, air: 0.8, bump: 1 },
  lava: { c: ['#170806', '#2e0f08', '#2a1a17', '#45291f', '#6b4236'], atmo: '#ff6328', sea: 0.42, ice: 0, cloud: 0.15, lights: 0, air: 0.5, bump: 1.4 },
  toxic: { c: ['#1b3618', '#46752a', '#8c9b3b', '#5d6c2b', '#d0d877'], atmo: '#b9ff5e', sea: 0.5, wet: 0.5, ice: 0, cloud: 0.8, lights: 0.3, air: 1.1, bump: 0.8 },
  gas: { c: ['#c89a62', '#8a5a3a', '#efe1c2', '#000000', '#000000'], atmo: '#ffd59a', sea: 0, ice: 0, cloud: 0, lights: 0, air: 0.9, bump: 0 },
  barren: { c: ['#3a3836', '#4a4744', '#6f6a64', '#8b857c', '#b4aea4'], atmo: '#9aa0a8', sea: 0, ice: 0, cloud: 0, lights: 0.25, air: 0, bump: 1.8 },
};

const BAKE_VS = 'varying vec3 vDir;void main(){vDir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}';
const BAKE_FS = /* glsl */`
uniform vec3 c1;uniform vec3 c2;uniform vec3 c3;uniform vec3 c4;uniform vec3 c5;
uniform float seed;uniform float sea;uniform float iceAmt;uniform float wet;uniform int ptype;uniform int pass;varying vec3 vDir;
${NOISE}${WORLEY}
float craterField(vec3 p,float scale,float s){vec2 w=worley(p*scale+s);float size=0.22+0.2*w.y;float d=w.x/size;
  float bowl=smoothstep(0.0,0.85,d)-1.0;float rim=smoothstep(0.75,1.0,d)*(1.0-smoothstep(1.0,1.45,d));return bowl*0.55+rim*0.4;}
void main(){
  vec3 p=normalize(vDir);
  vec3 col=vec3(0.0);float h=0.5;float water=0.0;float land=1.0;float lava=0.0;float cloud=0.0;float city=0.0;
  if(ptype==6){
    float w=fbm(p*vec3(2.0,7.0,2.0)+seed);
    float lat=p.y*5.0+w*2.2+0.7*fbm(p*vec3(3.0,3.0,3.0)+seed*0.7);
    float s=sin(lat*3.3)*0.5+0.5;
    col=mix(c1,c2,s);
    col=mix(col,c3,smoothstep(0.55,0.85,vnoise(vec3(p.x*3.0,p.y*16.0,p.z*3.0)+seed*1.3)));
    float storm=smoothstep(0.8,0.95,fbm(p*vec3(4.0,9.0,4.0)+seed*2.0));col=mix(col,c3*1.12,storm);
    col*=0.86+0.28*fbm(p*vec3(10.0,46.0,10.0)+seed+w*3.0);
    land=0.0;
  }else if(ptype==7){
    float base=fbm(p*2.4+seed);
    float cr=craterField(p,3.0,seed)+craterField(p,7.0,seed+9.0)*0.55+craterField(p,17.0,seed+21.0)*0.28;
    h=clamp(0.5+(base-0.5)*0.5+cr*0.22,0.0,1.0);
    float mare=smoothstep(0.42,0.3,fbm(p*1.3+seed*1.9));
    col=mix(c3,c4,smoothstep(0.3,0.75,h));col=mix(col,c5,smoothstep(0.72,0.95,h));
    col=mix(col,c1,mare*0.6);col*=0.82+0.3*vnoise(p*60.0+seed);
  }else{
    vec3 q=p+0.13*vec3(fbm3(p*2.0+seed+11.0),fbm3(p*2.0+seed+23.0),fbm3(p*2.0+seed+37.0));
    float cont=fbm(q*1.7+seed);float det=fbm(q*6.0+seed*1.7);
    float ridge=1.0-abs(2.0*fbm(q*3.4+seed*2.3)-1.0);
    h=cont*0.66+det*0.26;
    h+=ridge*ridge*0.16*smoothstep(sea,sea+0.12,h);
    h=clamp(h,0.0,1.0);
    if(h<sea){float d=clamp((sea-h)/0.13,0.0,1.0);col=mix(c2,c1,d);water=wet;land=0.0;}
    else{float t=clamp((h-sea)/0.24,0.0,1.0);
      col=mix(c3,c4,smoothstep(0.05,0.55,t));col=mix(col,c5,smoothstep(0.62,0.95,t));
      // drier, paler ground away from the sea and toward the tropics' edges
      float dry=fbm3(q*2.6+seed*4.1);col=mix(col,mix(col,c4,0.7),smoothstep(0.5,0.75,dry)*(1.0-smoothstep(0.6,0.9,t)));
      col*=0.84+0.32*vnoise(p*46.0+seed);}
    float ice=smoothstep(0.74,0.9,abs(p.y)+(h-0.5)*0.7+0.06*fbm3(p*9.0+seed))*iceAmt;
    col=mix(col,vec3(0.9,0.94,0.98),ice);water*=1.0-ice;
    if(ptype==4){
      float crack=1.0-smoothstep(0.0,0.045,abs(fbm(q*5.0+seed*3.0)-0.5));
      // molten seas are a dark crust shot through with bright seams, not a solid glow
      float seam=1.0-smoothstep(0.0,0.1,abs(fbm(q*9.0+seed*5.0)-0.5));
      float sunk=1.0-land;
      lava=clamp(crack*land*0.9+sunk*(0.16+0.84*seam),0.0,1.0);
      col=mix(col,vec3(0.05,0.02,0.02),sunk);water=0.0;
    }
    vec3 cq=p+0.2*vec3(fbm3(p*1.5+seed+71.0),fbm3(p*1.5+seed+83.0),fbm3(p*1.5+seed+97.0));
    float bandC=0.75+0.25*sin(p.y*7.0+fbm3(p*2.0+seed)*4.0);
    cloud=smoothstep(0.46,0.74,fbm(cq*3.1+seed*0.5)*bandC+0.08);
    cloud*=0.55+0.45*fbm3(cq*11.0+seed);
    city=smoothstep(0.82,0.95,vnoise(p*110.0+seed))*smoothstep(0.52,0.68,vnoise(p*13.0+seed*3.0))*land*(1.0-ice)*smoothstep(0.75,0.25,clamp((h-sea)/0.24,0.0,1.0));
  }
  if(pass==0)gl_FragColor=vec4(col,h);
  else gl_FragColor=vec4(cloud,city,water,lava);
}`;

const SURFACE_VS = /* glsl */`
uniform vec3 sunDir;varying vec3 vObj;varying vec3 vSun;varying vec3 vView;
void main(){
  vObj=position;
  vec4 w=modelMatrix*vec4(position,1.0);
  // light in the planet's own frame: a rotation and uniform scale, so the transpose brings directions home
  mat3 m=mat3(modelMatrix);
  vSun=normalize(sunDir*m);vView=(cameraPosition-w.xyz)*m;
  gl_Position=projectionMatrix*viewMatrix*w;
}`;
const SURFACE_FS = /* glsl */`
uniform samplerCube tSurf;uniform samplerCube tAux;uniform vec3 atmo;uniform vec3 sunCol;
uniform float time;uniform float cloudAmt;uniform float lightsAmt;uniform float bump;uniform float air;uniform float gas;
uniform vec3 ring;  // inner, outer (planet radii), seed; outer 0 = no ring
uniform vec3 ringAxis;
varying vec3 vObj;varying vec3 vSun;varying vec3 vView;
${RING_DENSITY}
vec3 spinY(vec3 p,float a){float c=cos(a),s=sin(a);return vec3(c*p.x+s*p.z,p.y,-s*p.x+c*p.z);}
void main(){
  vec3 p=normalize(vObj);vec3 L=normalize(vSun);vec3 V=normalize(vView);
  vec4 s=textureCube(tSurf,p);vec4 a=textureCube(tAux,p);
  // relief from the painted height
  vec3 up=abs(p.y)>0.98?vec3(1.0,0.0,0.0):vec3(0.0,1.0,0.0);
  vec3 t1=normalize(cross(up,p));vec3 t2=cross(p,t1);
  const float e=0.004;
  float h1=textureCube(tSurf,normalize(p+t1*e)).a;float h2=textureCube(tSurf,normalize(p+t2*e)).a;
  vec3 grad=((h1-s.a)*t1+(h2-s.a)*t2)/e;
  vec3 n=normalize(p-grad*bump*0.035*(1.0-a.b));
  float geo=dot(p,L);
  float hard=max(dot(n,L),0.0)*smoothstep(-0.02,0.08,geo);
  float soft=smoothstep(-0.1,0.45,dot(n,L)*0.7+geo*0.3);
  float lit=mix(hard,soft,clamp(air,0.0,1.0)*0.75+gas*0.25);
  float day=smoothstep(-0.12,0.2,geo);
  // clouds drift over the surface, and shade the ground toward the sun
  float ca=time*0.004;
  float cl=textureCube(tAux,spinY(p,ca)).r*cloudAmt;
  float shade=textureCube(tAux,spinY(normalize(p+L*0.018),ca)).r*cloudAmt;
  vec3 albedo=s.rgb*(1.0-0.5*shade*(1.0-cl));
  vec3 col=albedo*lit*sunCol;
  // the sun's glint on open water
  vec3 H=normalize(L+V);
  float glint=pow(max(dot(n,H),0.0),120.0)*a.b*(1.0-cl)*lit;
  float sheen=pow(max(dot(n,H),0.0),14.0)*a.b*(1.0-cl)*lit*0.12;
  col+=sunCol*(glint*1.3+sheen*0.6);
  // clouds on top, warm near the terminator
  vec3 cloudCol=mix(vec3(1.0,0.55,0.32),vec3(1.0),smoothstep(0.0,0.3,geo))*smoothstep(-0.14,0.25,geo);
  col=mix(col,cloudCol*sunCol*0.82,cl*0.92);
  // a planet's rings cast a shadow across it
  if(ring.y>0.0){float dn=dot(L,ringAxis);float t=-dot(p,ringAxis)/(abs(dn)<1e-4?1e-4:dn);
    if(t>0.0){vec3 hit=p+L*t;float rr=length(hit-ringAxis*dot(hit,ringAxis));col*=1.0-0.75*ringDensity(rr,ring.x,ring.y,ring.z);}}
  // night side: cities and molten rock
  float night=1.0-day;
  col+=vec3(1.0,0.72,0.38)*a.g*lightsAmt*night*(1.0-cl)*1.8;
  float pulse=0.75+0.25*sin(time*0.6+p.x*9.0+p.z*7.0);
  col+=vec3(1.0,0.3,0.05)*a.a*a.a*pulse*(1.1+1.5*night);
  // air: haze over the lit disc, a bright limb, and a sunset band along the terminator
  float fr=pow(1.0-max(dot(p,V),0.0),3.2);
  col=mix(col,atmo*sunCol*lit,0.1*air);
  col+=atmo*fr*smoothstep(-0.22,0.5,geo)*1.15*air;
  col+=vec3(1.0,0.42,0.16)*fr*exp(-geo*geo*26.0)*0.55*air;
  gl_FragColor=vec4(col,1.0);
}`;
const AIR_VS = /* glsl */`
uniform vec3 sunDir;varying vec3 vN;varying vec3 vSun;varying vec3 vView;
void main(){vec4 w=modelMatrix*vec4(position,1.0);mat3 m=mat3(modelMatrix);vN=normalize(position);vSun=normalize(sunDir*m);vView=(cameraPosition-w.xyz)*m;gl_Position=projectionMatrix*viewMatrix*w;}`;
const AIR_FS = /* glsl */`
uniform vec3 atmo;uniform float air;varying vec3 vN;varying vec3 vSun;varying vec3 vView;
void main(){vec3 n=normalize(vN);vec3 V=normalize(vView);vec3 L=normalize(vSun);
  float k=abs(dot(n,V));float a=pow(smoothstep(0.0,0.4,k),2.2);
  float geo=dot(n,L);float lit=smoothstep(-0.3,0.45,geo);
  vec3 col=atmo*lit+vec3(1.0,0.4,0.15)*exp(-geo*geo*18.0)*0.5;
  // looking toward the sun through the limb, the air lights up
  float forward=pow(max(dot(-V,L),0.0),6.0);col+=atmo*forward*0.6;
  gl_FragColor=vec4(col*a*0.9*air,1.0);}`;

const RING_VS = /* glsl */`
uniform vec3 sunDir;varying vec3 vObj;varying vec3 vSun;
void main(){vObj=position;vec4 w=modelMatrix*vec4(position,1.0);vSun=normalize(sunDir*mat3(modelMatrix));gl_Position=projectionMatrix*viewMatrix*w;}`;
const RING_FS = /* glsl */`
uniform vec3 ring;uniform vec3 tint;uniform vec3 sunCol;uniform float radius;varying vec3 vObj;varying vec3 vSun;
${RING_DENSITY}
void main(){
  vec3 q=vObj/radius;float r=length(q.xz);
  float d=ringDensity(r,ring.x,ring.y,ring.z);if(d<0.01)discard;
  vec3 L=normalize(vSun);
  // the planet's shadow falls across the far side of the rings
  float along=dot(q,L);vec3 perp=q-L*along;float shadow=along<0.0?smoothstep(0.96,1.03,length(perp)):1.0;
  float t=(r-ring.x)/(ring.y-ring.x);
  vec3 col=tint*(0.75+0.35*sin(t*23.0+ring.z))*sunCol*(0.12+0.88*shadow);
  gl_FragColor=vec4(col*0.9,d*0.85);
}`;

function bakeSize() {
  if (gfx.quality !== 'high') return 256;
  return IS_TOUCH ? 512 : 1024;
}

/** Paints a world's two cube maps. Returns { surface, aux } render targets (the caller disposes them). */
function bakeWorld(ptype, colors, seed, preset, size) {
  const { renderer } = gfx;
  const uniforms = {
    c1: { value: colors[0] }, c2: { value: colors[1] }, c3: { value: colors[2] }, c4: { value: colors[3] }, c5: { value: colors[4] },
    seed: { value: seed }, sea: { value: preset.sea }, wet: { value: preset.wet || 0 }, iceAmt: { value: preset.ice }, ptype: { value: TYPE_INDEX[ptype] }, pass: { value: 0 },
  };
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader: BAKE_VS, fragmentShader: BAKE_FS, side: THREE.BackSide, depthTest: false, depthWrite: false });
  const bakeScene = new THREE.Scene();
  const ball = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), material);
  bakeScene.add(ball);
  // RGBA spelled out: r128 gives cube targets an RGB texture by default, and the alpha channels carry height and lava
  const options = { format: THREE.RGBAFormat, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter };
  const surface = new THREE.WebGLCubeRenderTarget(size, options);
  const aux = new THREE.WebGLCubeRenderTarget(Math.max(128, size / 2), options);
  const surfaceCamera = new THREE.CubeCamera(1, 1000, surface);
  surfaceCamera.update(renderer, bakeScene);
  uniforms.pass.value = 1;
  const auxCamera = new THREE.CubeCamera(1, 1000, aux);
  auxCamera.update(renderer, bakeScene);
  ball.geometry.dispose();
  material.dispose();
  return { surface, aux };
}

function variedColors(preset, ptype, rand) {
  const colors = preset.c.map(hex => new THREE.Color(hex).offsetHSL((rand() - 0.5) * 0.06, (rand() - 0.5) * 0.1, (rand() - 0.5) * 0.06));
  if (ptype === 'gas') {
    const hue = rand();
    colors[0].setHSL(hue, 0.45, 0.62);
    colors[1].setHSL((hue + 0.06) % 1, 0.5, 0.36);
    colors[2].setHSL((hue + 0.95) % 1, 0.35, 0.86);
  }
  return colors;
}

/**
 * Builds a world: { group, mesh, uniforms, R, pos, ring, update(dt), dispose() }.
 * `spec`: { ptype, radius, seed, pop, ringed }.
 */
export function buildWorld(spec, rand, sunDir, sunColor, detail = 1) {
  const preset = PRESETS[spec.ptype];
  const R = spec.radius;
  const colors = variedColors(preset, spec.ptype, rand);
  const atmo = new THREE.Color(preset.atmo).offsetHSL((rand() - 0.5) * 0.05, 0, 0);
  const baked = bakeWorld(spec.ptype, colors, spec.seed, preset, Math.max(128, Math.round(bakeSize() * detail)));
  const ringSpec = new THREE.Vector3(0, 0, 0);
  if (spec.ringed) ringSpec.set(1.35 + rand() * 0.25, 2.1 + rand() * 0.5, rand() * 20);
  const uniforms = {
    tSurf: { value: baked.surface.texture }, tAux: { value: baked.aux.texture },
    sunDir: { value: sunDir.clone() }, sunCol: { value: new THREE.Vector3(sunColor.r, sunColor.g, sunColor.b) }, atmo: { value: atmo },
    time: { value: 0 }, cloudAmt: { value: preset.cloud * (0.6 + rand() * 0.5) }, lightsAmt: { value: preset.lights * clamp((spec.pop || 0) / 5, 0, 1.2) },
    bump: { value: preset.bump }, air: { value: preset.air }, gas: { value: spec.ptype === 'gas' ? 1 : 0 },
    ring: { value: ringSpec }, ringAxis: { value: new THREE.Vector3(0, 1, 0) },
  };
  const segments = detail >= 1 ? 128 : 48;
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(R, segments, Math.round(segments * 0.6)), new THREE.ShaderMaterial({ uniforms, vertexShader: SURFACE_VS, fragmentShader: SURFACE_FS }));
  const group = new THREE.Group();
  group.rotation.z = (rand() - 0.5) * 0.6;
  group.rotation.x = (rand() - 0.5) * 0.3;
  group.add(mesh);

  if (preset.air > 0) {
    const shell = new THREE.Mesh(new THREE.SphereGeometry(R * 1.075, 96, 48), new THREE.ShaderMaterial({
      uniforms: { atmo: { value: atmo }, sunDir: uniforms.sunDir, air: { value: preset.air } },
      vertexShader: AIR_VS, fragmentShader: AIR_FS, side: THREE.BackSide, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
    }));
    group.add(shell);
  }
  let ring = null;
  if (spec.ringed) {
    const geometry = new THREE.RingGeometry(R * ringSpec.x, R * ringSpec.y, 160, 1);
    geometry.rotateX(-Math.PI / 2);
    const tint = new THREE.Color().setHSL(rand() * 0.12 + 0.06, 0.25 + rand() * 0.2, 0.72);
    ring = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      uniforms: { ring: uniforms.ring, tint: { value: tint }, sunDir: uniforms.sunDir, sunCol: uniforms.sunCol, radius: { value: R } },
      vertexShader: RING_VS, fragmentShader: RING_FS, side: THREE.DoubleSide, transparent: true, depthWrite: false,
    }));
    ring.renderOrder = 2;
    group.add(ring);
  }
  return {
    group, mesh, uniforms, R, pos: group.position, ring, spin: 0.004,
    ringInner: R * ringSpec.x, ringOuter: R * ringSpec.y,
    update(dt) { mesh.rotation.y += dt * this.spin; uniforms.time.value += dt; },
    dispose() { baked.surface.dispose(); baked.aux.dispose(); disposeTree(group); },
  };
}
