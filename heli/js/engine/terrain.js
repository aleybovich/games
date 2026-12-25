// The ground and the water: nested square grids that travel with the camera (finest in the middle, each ring twice
// as coarse), lifted by the height picture in the vertex shader and painted in the fragment shader from the land
// cover pictures: fields, shelterbelts, forest, reeds, sand, towns with their lights, the sea and every river.
import { THREE } from './three.js';
import { gfx } from './gfx.js';
import { ENV_GLSL, CLOUD_GLSL, envUniform } from './env.js';
import { textures, mapTexture } from './textures.js';
import { SHADOW_GLSL, shadowUniforms } from './shadow.js';
import { GRID_W, GRID_H, WORLD_W_M, WORLD_H_M, CELL_X_M, CELL_Z_M } from '../model/geo.js';
import { HEIGHT_OFFSET_M, HEIGHT_STEPS_PER_M } from '../model/mapdata.js';
import { FIELD_M, BELT_HALF_M, BELT_WEST_MIN, BELT_NORTH_MIN, PLOT_M, HASH_SIZE } from '../model/pattern.js';

const LEVELS = { high: { cells: 128, finestM: 5, count: 10 }, low: { cells: 64, finestM: 10, count: 9 } };
const MORPH_START_CELLS = 10;     // from this many cells inside a ring's edge its odd vertices slide onto the even ones
const MORPH_SPAN_CELLS = 6;
const KEEP_INSIDE_CELLS = 2;      // a ring draws up to this many cells inside its edge; the next ring draws the rest
const SLOPE_RANGE = 0.6;          // the normal picture holds slopes up to this (rise over run)

const meshes = [];
let levelSpec = null;
const float = v => (Number.isInteger(v) ? v.toFixed(1) : String(v));

const VERTEX = /* glsl */`
uniform sampler2D tHeight;
uniform vec4 uGrid;      // cell size, origin x, origin z, half the cell count
varying vec3 vWorld;
const vec2 GRID=vec2(${float(GRID_W)},${float(GRID_H)});
const vec2 WORLD=vec2(${float(WORLD_W_M)},${float(WORLD_H_M)});
float texel(vec2 ij){
  vec4 t=texture2D(tHeight,(ij+0.5)/GRID);
  return (t.r*65280.0+t.g*255.0)/${float(HEIGHT_STEPS_PER_M)}-${float(HEIGHT_OFFSET_M)};
}
float heightAt(vec2 xz){
  vec2 f=clamp((xz/WORLD+0.5)*GRID-0.5,vec2(0.0),GRID-1.0);
  vec2 i=floor(f);vec2 t=f-i;vec2 j=min(i+1.0,GRID-1.0);
  return mix(mix(texel(i),texel(vec2(j.x,i.y)),t.x),mix(texel(vec2(i.x,j.y)),texel(j),t.x),t.y);
}
void main(){
  vec2 g=position.xz;
  float edge=max(abs(g.x),abs(g.y));
  float k=clamp((edge-(uGrid.w-${float(MORPH_START_CELLS)}))/${float(MORPH_SPAN_CELLS)},0.0,1.0);
  g-=fract(g*0.5)*2.0*k;
  vec2 xz=uGrid.yz+g*uGrid.x;
  vWorld=vec3(xz.x,heightAt(xz),xz.y);
  gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.0);
}`;

const FRAGMENT = /* glsl */`
uniform sampler2D tCover1,tCover2,tAux,tNormal,tNoise,tHash;
uniform vec4 uInner;     // the finer ring's kept square: centre x, z, half size (negative: none)
uniform vec4 uOuter;     // this ring's kept square
varying vec3 vWorld;
${ENV_GLSL}
${CLOUD_GLSL}
${SHADOW_GLSL}
const vec2 WORLD=vec2(${float(WORLD_W_M)},${float(WORLD_H_M)});
vec3 lin(vec3 c){return c*c;}
vec4 H(vec2 cell){return texture2D(tHash,(cell+0.5)/${float(HASH_SIZE)});}
// one noise picture laid down twice, the second time turned and at another size: neither grid of repeats survives
const mat2 TURN=mat2(0.788,0.616,-0.616,0.788);
vec4 twice(vec2 p,float a,float b){
  return clamp((texture2D(tNoise,p/a)+texture2D(tNoise,TURN*p/b+0.37)-1.0)*0.72+0.5,0.0,1.0);
}
float band(float d){return 1.0-smoothstep(${float(BELT_HALF_M - 2)},${float(BELT_HALF_M + 2)},d);}
vec3 cropColor(float h){
  vec3 c=lin(vec3(0.80,0.71,0.44));                         // wheat stubble
  c=mix(c,lin(vec3(0.62,0.58,0.26)),step(0.24,h));           // ripe sunflower
  c=mix(c,lin(vec3(0.33,0.47,0.19)),step(0.42,h));           // maize
  c=mix(c,lin(vec3(0.27,0.22,0.18)),step(0.58,h));           // ploughed black earth
  c=mix(c,lin(vec3(0.45,0.55,0.25)),step(0.72,h));           // soya
  c=mix(c,lin(vec3(0.60,0.60,0.36)),step(0.84,h));           // fallow
  c=mix(c,lin(vec3(0.86,0.76,0.22)),step(0.95,h));           // sunflower in bloom
  return c;
}
void main(){
  vec2 dI=abs(vWorld.xz-uInner.xy);
  if(max(dI.x,dI.y)<uInner.z)discard;
  vec2 dO=abs(vWorld.xz-uOuter.xy);
  if(max(dO.x,dO.y)>uOuter.z)discard;

  vec2 uv=clamp(vWorld.xz/WORLD+0.5,0.0008,0.9992);
  vec4 c1=texture2D(tCover1,uv);
  vec4 c2=texture2D(tCover2,uv);
  vec4 ax=texture2D(tAux,uv);
  vec4 nr=texture2D(tNormal,uv);
  vec3 toEye=EYE-vWorld;
  float dist=length(toEye);
  vec3 V=toEye/dist;
  vec4 n1=texture2D(tNoise,vWorld.xz/2100.0);
  vec4 n2=twice(vWorld.xz,260.0,410.0);
  vec4 n3=twice(vWorld.xz,31.0,53.0);
  vec4 n4=twice(vWorld.xz,5.3,8.7);

  // ---- water: the cover picture's water share, with a ragged edge only where it is in doubt
  float doubt=1.0-abs(c1.r-0.5)*2.0;
  float w=c1.r+(n2.r-0.5)*0.26*doubt+(n3.a-0.5)*0.07*doubt;
  float wEdge=max(fwidth(w),0.004);
  float water=smoothstep(0.5-wEdge,0.5+wEdge,w);

  // ---- land colour
  vec3 grass=mix(lin(vec3(0.50,0.52,0.27)),lin(vec3(0.66,0.61,0.36)),n1.g)*(0.80+0.40*n3.r);
  // fields: blocks of FIELD_M, each cut into one to three strips, each strip its own crop
  vec2 fp=vWorld.xz/${float(FIELD_M)};
  vec2 cell=floor(fp);vec2 f=fract(fp);
  vec4 hc=H(cell);
  float alongX=step(0.5,hc.r);
  float strips=1.0+floor(hc.g*2.99);
  float t=mix(f.y,f.x,alongX)*strips;
  float strip=floor(t);
  vec4 hs=H(cell+vec2(strip*37.0+11.0,strip*17.0+5.0));
  vec3 crop=cropColor(hs.r)*(0.86+0.28*hs.g);
  // furrows and tramlines run the length of a strip; they fade out before they could shimmer
  float across=mix(vWorld.z,vWorld.x,alongX);
  float rowsM=mix(4.0,11.0,hs.b);
  float rowPx=fwidth(across)/rowsM;
  float rows=sin(across*6.2831853/rowsM)*0.5+0.5;
  crop*=1.0-0.20*rows*(1.0-smoothstep(0.25,0.7,rowPx));
  crop*=0.90+0.20*n2.g;
  float stripEdge=min(fract(t),1.0-fract(t))/strips*${float(FIELD_M)};
  float blockEdge=min(min(f.x,1.0-f.x),min(f.y,1.0-f.y))*${float(FIELD_M)};
  float track=1.0-smoothstep(1.5,3.5,min(stripEdge,blockEdge));
  crop=mix(crop,grass*0.85,track*0.8);
  // far away a field is smaller than a pixel: settle on the average
  float fieldPx=max(fwidth(fp.x),fwidth(fp.y));
  crop=mix(crop,lin(vec3(0.63,0.60,0.33))*(0.9+0.2*n1.r),smoothstep(0.35,1.1,fieldPx));
  vec3 land=mix(grass,crop,smoothstep(0.25,0.6,c2.r));

  // shelterbelts: tree lines along some block edges (model/pattern.js decides which; the scenery plants them)
  float beltW=step(${float(BELT_WEST_MIN)},hc.b)*band(f.x*${float(FIELD_M)});
  float beltE=step(${float(BELT_WEST_MIN)},H(cell+vec2(1.0,0.0)).b)*band((1.0-f.x)*${float(FIELD_M)});
  float beltN=step(${float(BELT_NORTH_MIN)},hc.a)*band(f.y*${float(FIELD_M)});
  float beltS=step(${float(BELT_NORTH_MIN)},H(cell+vec2(0.0,1.0)).a)*band((1.0-f.y)*${float(FIELD_M)});
  float belt=max(max(beltW,beltE),max(beltN,beltS))*smoothstep(0.3,0.5,c2.r)*(1.0-smoothstep(0.5,1.4,fieldPx));
  vec3 canopy=mix(lin(vec3(0.20,0.33,0.15)),lin(vec3(0.31,0.42,0.18)),n3.g)*(0.70+0.6*n4.r);
  float forest=smoothstep(0.30,0.52,c1.g+(n2.g-0.5)*0.45);
  float wood=max(forest,belt);
  land=mix(land,canopy,wood);

  // reeds and marsh, sand
  vec3 reed=mix(lin(vec3(0.52,0.56,0.28)),lin(vec3(0.36,0.45,0.22)),n2.b)*(0.8+0.4*n3.r);
  float marsh=smoothstep(0.28,0.55,c2.g+(n2.a-0.5)*0.3)*(1.0-forest);
  land=mix(land,reed,marsh);
  vec3 sand=lin(vec3(0.90,0.84,0.66))*(0.88+0.24*n3.g);
  float sandy=smoothstep(0.25,0.5,c2.b+(n2.r-0.5)*0.3);
  land=mix(land,sand,sandy);
  // a strip of shore: sand on open coasts, mud and reed in the still waters
  float shore=smoothstep(0.30,0.47,w)*(1.0-water);
  land=mix(land,mix(sand*0.9,reed*0.8,smoothstep(0.1,0.4,c2.g+c1.g)),shore*0.85);

  // towns: plots of roofs and yards between streets; from far away, a grey-brown wash
  vec2 pp=vWorld.xz/${float(PLOT_M)};
  vec2 pcell=floor(pp);vec2 pf=fract(pp);
  vec4 hp=H(pcell);
  float plotPx=max(fwidth(pp.x),fwidth(pp.y));
  vec3 roof=mix(lin(vec3(0.62,0.34,0.26)),lin(vec3(0.70,0.69,0.66)),step(0.45,hp.g));
  roof=mix(roof,lin(vec3(0.33,0.34,0.37)),step(0.8,hp.g));
  vec2 pd=abs(pf-0.5-(hp.ba-0.5)*0.25);
  float house=(1.0-smoothstep(0.20,0.26,max(pd.x,pd.y*1.5)))*step(0.35,hp.r);
  float street=1.0-smoothstep(0.03,0.09,min(min(pf.x,1.0-pf.x)+step(0.5,fract(pcell.y*0.25))*9.0,min(pf.y,1.0-pf.y)+step(0.34,fract(pcell.x/3.0))*9.0));
  vec3 yard=mix(lin(vec3(0.42,0.48,0.25)),lin(vec3(0.58,0.55,0.46)),n3.b);
  vec3 townNear=mix(mix(yard,roof,house),lin(vec3(0.34,0.34,0.36)),street);
  vec3 townFar=lin(vec3(0.56,0.53,0.50))*(0.85+0.3*n2.r);
  vec3 town=mix(townNear,townFar,smoothstep(0.3,1.0,plotPx));
  float built=smoothstep(0.22,0.50,c1.b+(n2.b-0.5)*0.2);
  land=mix(land,town,built*(1.0-wood*0.6));

  // ---- light on the land
  vec2 slope=(nr.rg-0.5)*${float(SLOPE_RANGE * 2)};
  float nearK=1.0-smoothstep(300.0,2500.0,dist);
  vec3 N=normalize(vec3(-slope.x+(n3.g-0.5)*0.16*nearK+(n4.g-0.5)*0.12*nearK,1.0,-slope.y+(n3.b-0.5)*0.16*nearK+(n4.b-0.5)*0.12*nearK));
  float cloud=cloudField(vWorld.xz+SUN_DIR.xz/SUN_DIR.y*(CLOUD_ALT-vWorld.y));
  float sunlit=1.0-0.78*cloud;
  // real shadows near the camera (shadow.js)
  float cover;
  sunlit*=sunShadow(vWorld,vec3(0.0,1.0,0.0),0.0,0.03,cover);
  // beyond them the helicopter still has a shadow: a soft disc under the rotor, sharper the lower it flies
  vec3 toHeli=HELI_POS-vWorld;
  float up=dot(toHeli,SUN_DIR);
  float off=length(toHeli-SUN_DIR*up);
  float soft=HELI_R+up*0.035;
  float heliShade=step(0.0,up)*(1.0-smoothstep(soft*0.45,soft*1.15,off))*exp(-max(up,0.0)/900.0);
  sunlit*=1.0-0.72*heliShade*(1.0-cover);
  float nl=max(dot(N,SUN_DIR),0.0);
  // crowns shade one another: a wood is darker than a field under the same sun
  float canopyShade=mix(1.0,0.62+0.38*n4.a,wood);
  vec3 light=SUN_COL*nl*sunlit*canopyShade+AMB_SKY*(0.55+0.45*N.y)+AMB_GROUND;
  vec3 col=land*light;

  // ---- lights of the towns by night: one lamp on some plots, a faint glow where plots are smaller than a pixel
  float lamp=step(0.72,hp.a)*built;
  vec2 lo=pf-0.5-(hp.rg-0.5)*0.6;
  float lampSize=0.012+plotPx*plotPx*0.6;
  vec3 lampCol=mix(vec3(1.0,0.62,0.28),vec3(0.85,0.92,1.0),step(0.6,hp.b));
  float glowDot=exp(-dot(lo,lo)/lampSize)*0.012/lampSize;
  col+=lampCol*lamp*min(glowDot,4.0)*NIGHT*5.0*(1.0-0.55*ax.b);

  // ---- water
  if(water>0.001){
    vec2 flow=vec2(TIME*1.3,TIME*0.9);
    vec4 wa=texture2D(tNoise,(vWorld.xz+flow*3.0)/47.0)*0.5+texture2D(tNoise,TURN*(vWorld.xz-flow*2.0)/83.0)*0.5;
    vec4 wb=texture2D(tNoise,TURN*(vWorld.xz-flow*2.0)/13.0+0.31);
    vec4 wc=twice(vWorld.xz+flow.yx*9.0,370.0,1130.0);
    // gusts: patches of rougher and smoother water, kilometres across
    float gust=0.55+0.9*n1.r*wc.r;
    float chop=0.26*(0.35+0.65*smoothstep(0.0,0.12,nr.b))*gust;
    // each size of wave fades out before its repeats could draw a grid on the far water
    float fineK=1.0-smoothstep(120.0,700.0,dist),midK=1.0-smoothstep(500.0,3200.0,dist);
    vec2 ripple=(wa.gb-0.5)*midK+(wb.gb-0.5)*fineK;
    vec3 Nw=normalize(vec3(ripple.x*chop+(wc.g-0.5)*0.13,1.0,ripple.y*chop+(wc.b-0.5)*0.13));
    float fres=0.02+0.98*pow(1.0-max(dot(V,Nw),0.0),5.0);
    vec3 R=reflect(-V,Nw);
    R.y=abs(R.y);
    vec3 refl=skyBase(R)*(1.0-0.35*cloud);
    float depth=smoothstep(0.0,0.05,nr.b);
    vec3 shallow=mix(lin(vec3(0.28,0.42,0.34)),lin(vec3(0.20,0.47,0.50)),smoothstep(0.02,0.3,nr.b));
    vec3 body=mix(shallow,lin(vec3(0.05,0.17,0.27)),depth)*(AMB_SKY*1.4+SUN_COL*0.16*sunlit);
    vec3 Hh=normalize(V+SUN_DIR);
    // the glitter path; the moon's is fainter than its light would make it, or the night exposure burns it white
    float glint=(pow(max(dot(Nw,Hh),0.0),260.0)*9.0+pow(max(dot(Nw,Hh),0.0),40.0)*0.25)*mix(1.0,0.22,NIGHT);
    vec3 sea=mix(body,refl,fres)+SUN_COL*glint*sunlit;
    // a line of foam where waves meet the shore
    float lap=(1.0-smoothstep(0.5,0.5+wEdge*2.0+0.035,w))*smoothstep(0.35,0.75,wa.r+0.25*sin(TIME*0.7+wc.r*20.0));
    sea=mix(sea,vec3(0.85)*(AMB_SKY*1.6+SUN_COL*0.6*sunlit),lap*0.55*nearK);
    col=mix(col,sea,water);
  }
  col=applyHaze(col,vWorld);
  gl_FragColor=vec4(col,1.0);
}`;

function ringGeometry(cells) {
  const side = cells + 1, half = cells / 2;
  const positions = new Float32Array(side * side * 3);
  for (let z = 0, i = 0; z < side; z++) {
    for (let x = 0; x < side; x++, i += 3) { positions[i] = x - half; positions[i + 1] = 0; positions[i + 2] = z - half; }
  }
  const index = new Uint32Array(cells * cells * 6);
  for (let z = 0, i = 0; z < cells; z++) {
    for (let x = 0; x < cells; x++, i += 6) {
      const a = z * side + x, b = a + 1, c = a + side, d = c + 1;
      index[i] = a; index[i + 1] = c; index[i + 2] = b; index[i + 3] = b; index[i + 4] = c; index[i + 5] = d;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(new THREE.BufferAttribute(side * side > 65535 ? index : new Uint16Array(index), 1));
  return geometry;
}

/** Slopes of the ground (and how far each water cell is from the shore) as a smooth picture for the lighting. */
function normalBytes(map) {
  const bytes = new Uint8Array(GRID_W * GRID_H * 4);
  const h = map.h;
  for (let z = 0; z < GRID_H; z++) {
    const zn = z > 0 ? z - 1 : z, zs = z < GRID_H - 1 ? z + 1 : z;
    for (let x = 0; x < GRID_W; x++) {
      const xw = x > 0 ? x - 1 : x, xe = x < GRID_W - 1 ? x + 1 : x;
      const sx = (h[z * GRID_W + xe] - h[z * GRID_W + xw]) / ((xe - xw) * CELL_X_M);
      const sz = (h[zs * GRID_W + x] - h[zn * GRID_W + x]) / ((zs - zn) * CELL_Z_M);
      const i = (z * GRID_W + x) * 4;
      bytes[i] = Math.max(0, Math.min(255, Math.round((sx / (SLOPE_RANGE * 2) + 0.5) * 255)));
      bytes[i + 1] = Math.max(0, Math.min(255, Math.round((sz / (SLOPE_RANGE * 2) + 0.5) * 255)));
      bytes[i + 2] = map.shoreDepth[z * GRID_W + x];
      bytes[i + 3] = 255;
    }
  }
  return bytes;
}

export function initTerrain(map, quality) {
  levelSpec = LEVELS[quality] || LEVELS.high;
  const pictures = map.pictures;
  const shared = {
    tHeight: { value: mapTexture(pictures.height, GRID_W, GRID_H, false) },
    tCover1: { value: mapTexture(pictures.cover1, GRID_W, GRID_H, true) },
    tCover2: { value: mapTexture(pictures.cover2, GRID_W, GRID_H, true) },
    tAux: { value: mapTexture(pictures.aux, GRID_W, GRID_H, true) },
    tNormal: { value: mapTexture(normalBytes(map), GRID_W, GRID_H, true) },
    tNoise: { value: textures.noise }, tHash: { value: textures.hash }, uEnv: envUniform(), ...shadowUniforms,
  };
  const geometry = ringGeometry(levelSpec.cells);
  for (let level = 0; level < levelSpec.count; level++) {
    const material = new THREE.ShaderMaterial({
      uniforms: { ...shared, uGrid: { value: new THREE.Vector4() }, uInner: { value: new THREE.Vector4(0, 0, -1, 0) }, uOuter: { value: new THREE.Vector4() } },
      vertexShader: VERTEX, fragmentShader: FRAGMENT,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = level;      // near rings first: they hide most of the far ones
    gfx.scene.add(mesh);
    meshes.push(mesh);
  }
}

/** Centres every ring on the camera, each snapped to its own grid so the ground never swims. */
export function updateTerrain() {
  const eye = gfx.camera.position;
  const { cells, finestM, count } = levelSpec;
  const half = cells / 2;
  let innerX = 0, innerZ = 0, innerHalf = -1;
  for (let level = 0; level < count; level++) {
    const size = finestM * 2 ** level;
    const snap = size * 2;
    const ox = Math.floor(eye.x / snap) * snap, oz = Math.floor(eye.z / snap) * snap;
    const uniforms = meshes[level].material.uniforms;
    uniforms.uGrid.value.set(size, ox, oz, half);
    uniforms.uInner.value.set(innerX, innerZ, innerHalf, 0);
    const keep = level === count - 1 ? 1e9 : (half - KEEP_INSIDE_CELLS) * size;
    uniforms.uOuter.value.set(ox, oz, keep, 0);
    innerX = ox; innerZ = oz; innerHalf = keep - size * 0.04;
  }
}
