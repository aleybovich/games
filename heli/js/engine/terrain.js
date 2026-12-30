// The ground and the water: nested square grids that travel with the camera (finest in the middle, each ring twice
// as coarse), lifted by the height picture in the vertex shader and painted in the fragment shader from the land
// cover pictures: fields, shelterbelts, forest, reeds, sand, towns with their lights, the sea and every river.
import { THREE } from './three.js';
import { gfx } from './gfx.js';
import { ENV_GLSL, CLOUD_GLSL, envUniform } from './env.js';
import { textures, mapTexture } from './textures.js';
import { SHADOW_GLSL, shadowUniforms } from './shadow.js';
import { WATER_GLSL, waterUniforms, initWater, updateWater, inlandBytes } from './water.js';
import { SHADOW_CASTER_M } from '../model/shadow-fit.js';
import { GRID_W, GRID_H, WORLD_W_M, WORLD_H_M, CELL_X_M, CELL_Z_M } from '../model/geo.js';
import { HEIGHT_OFFSET_M, HEIGHT_STEPS_PER_M, COVER } from '../model/mapdata.js';
import {
  ROAD_GRID_W, ROAD_GRID_H, ROAD_LIST_W, ROAD_REACH_M, ROAD_HALF_M, ROAD_SHOULDER_M, ROAD_VERGE_M, RAIL_BED_HALF_M, RAIL_VERGE_M,
  RAIL_GAUGE_HALF_M, ROADSIDE_M, ROADSIDE_HALF_M, ROADSIDE_CHUNK_M, ROADSIDE_SHARE, ROADS_GLSL,
} from '../model/roads.js';
import { BELT_HALF_M, BELT_WEST_MIN, BELT_NORTH_MIN, BELT_TREE_M, HASH_SIZE, SEAM_HALF_M, PIVOT_RADIUS, PATTERN_GLSL } from '../model/pattern.js';
import { streetsGlsl, LAMP_ROUND_M, STREET_HALF_M, STREET_PAVEMENT_M } from '../model/osm-streets.js';
import { STREET_MAP, initStreetMap, updateStreetMap } from './street-map.js';
import { CROPS, CROPS_GLSL, TRAM_WHEEL_M, TRAM_HALF_M, STUBBLE, BALED, PLANT } from '../model/crops.js';
import { makeCropAtlas, MEAN } from './crop-atlas.js';

const LEVELS = { high: { cells: 128, finestM: 5, count: 10 }, low: { cells: 64, finestM: 10, count: 9 } };
const MORPH_START_CELLS = 10;     // from this many cells inside a ring's edge its odd vertices slide onto the even ones
const MORPH_SPAN_CELLS = 6;
const KEEP_INSIDE_CELLS = 2;      // a ring draws up to this many cells inside its edge; the next ring draws the rest
const SLOPE_RANGE = 0.6;          // the normal picture holds slopes up to this (rise over run)
const DETAIL_ROWS_M = 24, DETAIL_WIDE_M = 71;     // the detail picture's size on the ground, laid along the rows and across the country

const TROD_MOST = 12, TROD_M = 7, TROD_NEAR_M = 1600;
const TROD_MOST_M = 45, CROP_OVER_M = 1.4;      // seen low from afar the flat place is wider: a crop this much higher than a vehicle's middle must not stand in the line of sight
// (so many flattened places at the most, this wide at least, no further from the eye than TROD_NEAR_M)
const trodden = { value: Array.from({ length: TROD_MOST }, () => new THREE.Vector4()) };
const FALLOW = CROPS.length - 1;
const STREET_TILE_M = 880;            // data/towns.bin's tiles

const meshes = [];
const LAMP_KERB_M = 0.9;               // a street lamp stands this far outside the roadway
const LAMP_GLOW_M2 = 8.1, LAMP_LIGHT_M2 = 6.5;    // a lamp's pool of light: its size, and how much light is in it
const LAMPS_LIT = 180;                 // of 256 lamps of a main road, this many burn
const STREETS_TO_M = 3400;             // beyond this a town is a wash without streets (inside engine/street-map.js's square)
const groundPlants = { value: new THREE.Vector3(1, 1600, 0) };    // the shader's uPlants
const groundDetail = { value: 1 };     // the shader's uDetail, shared by every ring
let shared = null;                     // every ring's uniforms, and the standing crops' (canopyMaterial)
let levelSpec = null;
const float = v => (Number.isInteger(v) ? v.toFixed(1) : String(v));

const VERTEX = /* glsl */`
uniform sampler2D tHeight;
uniform vec4 uGrid;      // cell size, origin x, origin z, half the cell count
uniform vec2 uWaveFrom;  // the point near the eye that the water's waves are counted from (water.js)
varying vec3 vWorld;
varying vec2 vWave;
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
  // the same point counted from near the eye. Both origins are whole numbers of metres, so their difference is
  // exact, and what is left is small: 100 km from the map's middle a world coordinate is good to a centimetre,
  // which is a whole texel of the finest ripples
  vWave=(uGrid.yz-uWaveFrom)+g*uGrid.x;
  gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.0);
}`;

// The standing crops from the air (model/canopy.js, drawn by scenery-canopy.js): a surface at the crop's height, painted by the
// same shader as the ground under it. It rises out of the ground where the plants near the eye thin out, and sinks
// into it again at the end of its range.
const CANOPY_VERTEX = /* glsl */`
attribute vec2 aStand;     // 0 at the foot of a side, 1 on top; the crop's height, metres
uniform vec2 uWaveFrom;
uniform vec3 uPlants;
uniform vec4 uCanopy;      // x, y: it sinks into the ground between these distances from the eye, metres; z: how much taller than life it is far off
varying vec3 vWorld;
varying vec2 vWave;
varying vec3 vStand;       // how far up the crop (0..1), how high the crop is here (m), and as a share of its whole height
${ENV_GLSL}
void main(){
  vec3 p=(modelMatrix*vec4(position,1.0)).xyz;
  float d=distance(p,EYE);
  float rise=(1.0-smoothstep(uCanopy.x,uCanopy.y,d))*(uPlants.z>1.0?smoothstep(0.25*uPlants.z,0.50*uPlants.z,d):1.0);
  float high=aStand.y*rise*(1.0+uCanopy.z*smoothstep(150.0,700.0,d));
  vStand=vec3(aStand.x,high,rise);
  vWorld=vec3(p.x,p.y+aStand.x*high,p.z);
  vWave=position.xz+(modelMatrix[3].xz-uWaveFrom);
  gl_Position=projectionMatrix*(modelViewMatrix*vec4(position.x,position.y+aStand.x*high,position.z,1.0));
}`;

// Water a dam holds level (held-water.js): the ground's own water on a flat sheet.
const HELD_VERTEX = /* glsl */`
uniform vec2 uWaveFrom;
varying vec3 vWorld;
varying vec2 vWave;
void main(){
  vWorld=position+modelMatrix[3].xyz;
  vWave=position.xz+(modelMatrix[3].xz-uWaveFrom);
  gl_Position=projectionMatrix*(modelViewMatrix*vec4(position,1.0));
}`;

const FRAGMENT = /* glsl */`
uniform sampler2D tCover1,tCover2,tAux,tNormal,tNoise,tHash,tDetail;
uniform highp usampler2D tStreetCells,tStreetList;   // the streets round the eye (engine/street-map.js)
uniform ivec2 uStreetTile;
uniform highp usampler2D tRoadCells;
uniform highp sampler2D tRoadList;
uniform vec3 uPlants;    // the Plants setting (setGroundPlants): x: 1 with the designer's plants, 0 plain; y: how far off the last trees are drawn, metres; z: and the last of a field's plants
uniform float uDetail;   // 1: everything; 0: the lite ground (setGroundDetail)
uniform vec4 uInner;     // the finer ring's kept square: centre x, z, half size (negative: none)
uniform vec4 uOuter;     // this ring's kept square
varying vec3 vWorld;
varying vec2 vWave;
uniform mediump sampler2DArray tCrops;   // every crop from above (crop-atlas.js)
uniform float uCropHigh[${CROPS.length}];           // the mean height of each picture
#ifdef CANOPY
varying vec3 vStand;
uniform vec4 uTrod[${TROD_MOST}];     // the crop is flat within z metres of x, y: a vehicle or a crew stands there (setTrodden); z 0: no more of them
#ifdef CANOPY
uniform vec4 uFlat[FLAT_MOST];     // and along strips from x, y to z, w (scenery-flora.js: layCropsFlat)
uniform float uFlatR[FLAT_MOST];
uniform int uFlats;
#endif
#endif
${ENV_GLSL}
${CLOUD_GLSL}
${SHADOW_GLSL}
${PATTERN_GLSL}
const vec2 WORLD=vec2(${float(WORLD_W_M)},${float(WORLD_H_M)});
vec3 lin(vec3 c){return c*c;}
// the ground is mostly seen at a low angle: the detail picture is read this many times sharper than its footprint's
// long side asks for, or the small things blur long before they are small (lookIn)
const float DETAIL_SHARP=1.5;
${ROADS_GLSL}
// (the hash picture has one size only: asked for by level, it can be looked at inside any branch)
vec4 H(vec2 cell){return textureLod(tHash,(cell+0.5)/${float(HASH_SIZE)},0.0);}
// one noise picture laid down twice, the second time turned and at another size: neither grid of repeats survives
const mat2 TURN=mat2(0.788,0.616,-0.616,0.788);
${streetsGlsl(STREET_MAP, STREET_TILE_M)}vec4 twice(vec2 p,float a,float b){
  return clamp((texture2D(tNoise,p/a)+texture2D(tNoise,TURN*p/b+0.37)-1.0)*0.72+0.5,0.0,1.0);
}
// A look at a picture from inside a branch only some pixels take. There the chip cannot work out how sharp a copy
// of the picture to read (it does that by comparing with the next pixel, which may not have come this way), so
// the footprint is handed over: gx and gy are what one pixel right and one pixel down move uv by, size is the
// picture's side in texels. sharp 1 reads the copy as blurred as the footprint's long side asks for; more reads
// up to that many times sharper where the footprint is long and thin (ground seen at a low angle).
vec4 lookIn(sampler2D picture,vec2 uv,vec2 gx,vec2 gy,float size,float sharp){
  float a=dot(gx,gx),b=dot(gy,gy);
  return textureLod(picture,uv,0.5*log2(max(max(min(a,b),max(a,b)/(sharp*sharp)),1e-12))+log2(size));
}
vec4 twiceIn(vec2 p,float a,float b,vec2 gx,vec2 gy){
  return clamp((lookIn(tNoise,p/a,gx/a,gy/a,256.0,1.0)+lookIn(tNoise,TURN*p/b+0.37,gx/b,gy/b,256.0,1.0)-1.0)*0.72+0.5,0.0,1.0);
}
${WATER_GLSL}
${CROPS_GLSL}
// the fields as they are painted with the Plants setting on Plain
vec3 cropColor(float h){
  vec3 c=lin(vec3(0.79,0.71,0.47));                         // wheat stubble
  c=mix(c,lin(vec3(0.56,0.51,0.28)),step(0.24,h));           // ripe sunflower
  c=mix(c,lin(vec3(0.41,0.45,0.24)),step(0.42,h));           // maize
  c=mix(c,lin(vec3(0.26,0.22,0.18)),step(0.58,h));           // ploughed black earth
  c=mix(c,lin(vec3(0.48,0.50,0.29)),step(0.72,h));           // soya
  c=mix(c,lin(vec3(0.59,0.58,0.38)),step(0.84,h));           // fallow
  c=mix(c,lin(vec3(0.78,0.70,0.27)),step(0.96,h));           // sunflower in bloom
  return c;
}
// the rows of each crop: x: how far apart (m), y: how dark between them, z: how deep the furrow is to the light,
// w: how much bare soil shows through a thin stand
vec4 cropRows(float h){
  vec4 r=vec4(0.9,0.05,0.10,0.18);                           // stubble: drill rows, straw between
  r=mix(r,vec4(1.4,0.16,0.20,0.45),step(0.24,h));            // sunflower: wide rows, soil between
  r=mix(r,vec4(1.4,0.14,0.20,0.30),step(0.42,h));            // maize
  r=mix(r,vec4(1.8,0.10,0.36,0.00),step(0.58,h));            // plough furrows
  r=mix(r,vec4(0.9,0.08,0.12,0.25),step(0.72,h));            // soya
  r=mix(r,vec4(2.6,0.03,0.05,0.60),step(0.84,h));            // fallow: weeds in clumps
  r=mix(r,vec4(1.4,0.14,0.20,0.20),step(0.96,h));
  return r;
}
// how much of a pixel (px metres wide) a line covers that reaches halfWidth metres either side of where d is 0:
// a line thinner than a pixel fades instead of flickering
float cover1(float d,float halfWidth,float px){
  return clamp((halfWidth-d)/px+0.5,0.0,1.0)-clamp((-halfWidth-d)/px+0.5,0.0,1.0);
}
vec4 cover4(vec4 d,float halfWidth,vec4 px){
  return clamp((halfWidth-d)/px+0.5,0.0,1.0)-clamp((-halfWidth-d)/px+0.5,0.0,1.0);
}
// A crop from above at a place in its field (p: metres across the rows and along them; gx, gy: what a pixel moves it by):
// its colour as a share of the crop's mean, and how high it stands there. Every eight rows or so the picture is shifted
// along the rows, and turned end for end, by the stretch's own number: nothing repeats that the eye could catch.
vec4 cropTexel(float crop,float tile,vec2 p,vec2 gx,vec2 gy){
  float band=floor(p.x/tile);
  uint own=ihash(ivec2(int(band),int(crop)+31));
  vec2 flip=vec2(1.0,(own&256u)>0u?-1.0:1.0);
  vec4 t=textureGrad(tCrops,vec3((p*flip)/tile+vec2(0.0,float(own&255u)/255.0),crop),gx*flip/tile,gy*flip/tile);
  return vec4(t.rgb*${float(1 / MEAN)},t.a);
}
// How high a crop stands at a place on the district's axes, metres (0 on a track, in a field that has none).
float standAt(vec2 q,vec2 block,vec2 salt,float pivots,float px,vec2 mid,vec2 turn){
  vec2 fp=q/block,cell=floor(fp)+salt,f=fract(fp);
  vec4 h=H(cell);
  float stackU=step(0.5,h.r),strips=mix(1.0+floor(h.g*2.99),1.0,pivots),t=mix(f.y,f.x,stackU)*strips,strip=floor(t);
  float side=pivots>0.5?block.x*${float(PIVOT_RADIUS)}-length((f-0.5)*block)
    :min(min(min(f.x,1.0-f.x)*block.x,min(f.y,1.0-f.y)*block.y)-2.6,min(fract(t),1.0-fract(t))/strips*mix(block.y,block.x,stackU)-0.9);
  // (nothing stands on a field that is not cropland, which is asked at its middle as everywhere)
  vec2 midQ=mix((floor(fp)+mix(vec2(0.5,(strip+0.5)/strips),vec2((strip+0.5)/strips,0.5),stackU))*block,(floor(fp)+0.5)*block,pivots);
  vec2 midW=mid+vec2(turn.x*midQ.x-turn.y*midQ.y,turn.y*midQ.x+turn.x*midQ.y);
  float grows=smoothstep(0.36,0.44,textureLod(tCover2,clamp(midW/WORLD+0.5,0.0008,0.9992),0.0).r);
  return fieldStand(cropAt(H(cell+vec2(strip*37.0+11.0,strip*17.0+5.0)).r,pivots)).x*smoothstep(-px,px,side)*grows;
}
void main(){
#ifdef CANOPY
  if(vStand.z<0.04)discard;
  for(int i=0;i<${TROD_MOST};i++){
    if(uTrod[i].z<=0.0)break;
    if(distance(vWorld.xz,uTrod[i].xy)<uTrod[i].z)discard;
  }
  for(int i=0;i<FLAT_MOST;i++){
    if(i>=uFlats)break;
    vec2 fq=vWorld.xz-uFlat[i].xy,fs=uFlat[i].zw-uFlat[i].xy;
    if(length(fq-fs*clamp(dot(fq,fs)/max(dot(fs,fs),0.01),0.0,1.0))<uFlatR[i])discard;
  }
#else
  vec2 dI=abs(vWorld.xz-uInner.xy);
  if(max(dI.x,dI.y)<uInner.z)discard;
  vec2 dO=abs(vWorld.xz-uOuter.xy);
  if(max(dO.x,dO.y)>uOuter.z)discard;
#endif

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
  bool full=uDetail>0.5;

  // ---- water: the cover picture's water share, with a ragged edge only where it is in doubt
  float doubt=1.0-abs(c1.r-0.5)*2.0;
  float w=c1.r+(n2.r-0.5)*0.26*doubt+(n3.a-0.5)*0.07*doubt;
  float wEdge=max(fwidth(w),0.004);
  float water=smoothstep(0.5-wEdge,0.5+wEdge,w);
#ifdef CANOPY
  water=0.0;
#endif
#ifdef HELD
  water=1.0;w=max(w,0.8);
#endif

  // ---- what land and water both need. Everything the chip must compare with the next pixel (how much ground a
  // pixel covers, the looks at pictures with automatic sharpness) is done here, before the branches.
  vec2 wx=dFdx(vWave),wy=dFdy(vWave);
  float nearK=1.0-smoothstep(300.0,2500.0,dist);
  vec2 underCloud=vWorld.xz+SUN_DIR.xz/SUN_DIR.y*(CLOUD_ALT-vWorld.y);
  float cloud;
  if(full)cloud=cloudField(underCloud);else cloud=cloudFieldCoarse(underCloud);
  float sunlit=1.0-0.78*cloud;
  // real shadows near the camera (shadow.js)
  float cover;
  float unshaded=sunShadow(vWorld,vec3(0.0,1.0,0.0),0.0,0.03,cover);
  sunlit*=unshaded;
  // beyond them the helicopter still has a shadow: a soft disc under the rotor, sharper the lower it flies. So it
  // has above the height the shadow picture reaches up to, where the real one stops.
  vec3 toHeli=HELI_POS-vWorld;
  float up=dot(toHeli,SUN_DIR);
  float off=length(toHeli-SUN_DIR*up);
  float soft=HELI_R+up*0.035;
  float heliShade=step(0.0,up)*(1.0-smoothstep(soft*0.45,soft*1.15,off))*exp(-max(up,0.0)/900.0);
  float realHeli=cover*(1.0-smoothstep(${float(SHADOW_CASTER_M * 0.8)},${float(SHADOW_CASTER_M * 0.97)},toHeli.y));
  sunlit*=1.0-0.72*heliShade*(1.0-realHeli);
  vec3 col=vec3(0.0);

  // ---- the land. Under solid water none of it is worked out.
  if(water<0.999){
  // the small things are looked at only where they can be seen: near, and on the full ground
  float fine=1.0-smoothstep(1800.0,2500.0,dist);
  vec4 n4=vec4(0.5);
  if(full&&fine>0.0)n4=mix(n4,twiceIn(vWorld.xz,5.3,8.7,wx,wy),fine);

  // the pattern of the country (model/pattern.js): the district this pixel lies in, and its block of fields
  vec2 mid,turn,block,salt;
  float pivots,seamM;
  districtAt(vWorld.xz,mid,turn,block,salt,pivots,seamM);
  vec2 fromD=vWorld.xz-mid;
  vec2 q=vec2(turn.x*fromD.x+turn.y*fromD.y,-turn.y*fromD.x+turn.x*fromD.y);
  // how many metres one pixel covers along each of the district's two axes: a line that runs away from the eye
  // stays sharp to the horizon, one that lies across the view melts into the field first
  vec2 qx=vec2(turn.x*wx.x+turn.y*wx.y,-turn.y*wx.x+turn.x*wx.y),qy=vec2(turn.x*wy.x+turn.y*wy.y,-turn.y*wy.x+turn.x*wy.y);
  vec2 px=abs(qx)+abs(qy);
  px=max(px,vec2(0.02));
  float pxM=max(px.x,px.y);
  vec2 fp=q/block;
  vec2 cell=floor(fp)+salt;vec2 f=fract(fp);
  vec4 hc=H(cell);
  // the block is cut into one to three strips, each its own crop; an irrigated block is one circle
  float stackU=step(0.5,hc.r);
  float strips=mix(1.0+floor(hc.g*2.99),1.0,pivots);
  float t=mix(f.y,f.x,stackU)*strips;
  float strip=floor(t);
  vec4 hs=H(cell+vec2(strip*37.0+11.0,strip*17.0+5.0));
  vec2 fromMid=(f-0.5)*block;
  float ring=length(fromMid);
  float inCircle=pivots*(1.0-smoothstep(-1.5,1.5,ring-block.x*${float(PIVOT_RADIUS)}));
  // (under a sprinkler it is green crops: maize or soya, and now and then a circle just ploughed)
  float kind=mix(hs.r,mix(mix(0.44+0.12*hs.r,0.74+0.08*hs.r,step(0.5,hs.r)),0.62,step(0.86,hs.r)),pivots);
  // rows run the length of a strip, or round a circle
  float across=mix(mix(q.y,q.x,stackU),ring,pivots);
  float along=mix(mix(q.x,q.y,stackU),atan(fromMid.y,fromMid.x)*block.x*0.3,pivots);
  float pxAcross=mix(mix(px.y,px.x,stackU),pxM,pivots);
  vec2 rowAxis=mix(mix(vec2(-turn.y,turn.x),turn,stackU),normalize(fromMid.x*turn+fromMid.y*vec2(-turn.y,turn.x)+1e-4),pivots);
  // the small things: one generated picture laid along the rows, and again across the country at another size
  // (what one pixel right and one pixel down move the point by, across the rows and along them)
  vec2 rowX=mix(mix(qx.yx,qx,stackU),vec2(pxM,0.0),pivots),rowY=mix(mix(qy.yx,qy,stackU),vec2(0.0,pxM),pivots);
  vec4 d1=vec4(0.5),d2=vec4(0.5);
  if(fine>0.0){
    d1=mix(d1,lookIn(tDetail,vec2(across,along)/${float(DETAIL_ROWS_M)},rowX/${float(DETAIL_ROWS_M)},rowY/${float(DETAIL_ROWS_M)},256.0,DETAIL_SHARP),fine);
    if(full)d2=mix(d2,lookIn(tDetail,TURN*vWorld.xz/${float(DETAIL_WIDE_M)}+0.19,wx/${float(DETAIL_WIDE_M)},wy/${float(DETAIL_WIDE_M)},256.0,DETAIL_SHARP),fine);
  }

  // ---- land colour
  vec3 soil=lin(vec3(0.30,0.25,0.20))*(0.85+0.3*n3.r);
  vec3 dust=lin(vec3(0.63,0.56,0.43));
  vec3 grass=mix(lin(vec3(0.47,0.50,0.27)),lin(vec3(0.66,0.61,0.38)),n1.g)*(0.80+0.40*n3.r);
  // steppe close up: clumps, dry patches where the soil shows
  grass*=1.0+(d1.r-0.5)*0.55+(d2.b-0.5)*0.45;
  grass=mix(grass,dust*(0.8+0.4*d1.a),smoothstep(0.60,0.80,d2.b+(d1.r-0.5)*0.35)*0.55);
  vec4 rowsOf;
  vec3 crop;
  float underPlants=0.0,grown=0.0;
  if(uPlants.x>0.5){
    grown=cropAt(hs.r,pivots);
    rowsOf=fieldRows(grown);
    crop=fieldColor(grown);
    // where the plants themselves stand the paint between them is the shade they throw
#ifndef CANOPY
    underPlants=fieldShade(grown)*(1.0-smoothstep(0.35*uPlants.z,uPlants.z+0.01,dist));
#endif
  }else{
    rowsOf=cropRows(kind);
    crop=cropColor(kind);
  }
  crop*=(1.0-underPlants)*(0.86+0.28*hs.g)*mix(vec3(1.05,1.0,0.90),vec3(0.96,1.0,1.08),hs.a);
  // a whole field is cropland or it is not: the land cover is asked at the field's middle, so a field ends at its
  // own edge and not in a smudge (where there is no cropland at all under the pixel, a town or a wood, it still gives way)
  vec2 midQ=mix((floor(fp)+mix(vec2(0.5,(strip+0.5)/strips),vec2((strip+0.5)/strips,0.5),stackU))*block,(floor(fp)+0.5)*block,pivots);
  vec2 midW=mid+vec2(turn.x*midQ.x-turn.y*midQ.y,turn.y*midQ.x+turn.x*midQ.y);
  float cropMid=textureLod(tCover2,clamp(midW/WORLD+0.5,0.0008,0.9992),0.0).r;
  float cropland=smoothstep(0.36,0.44,cropMid)*smoothstep(0.06,0.20,c2.r);
#ifndef CANOPY
  if(uPlants.x>0.5&&dist<1500.0&&(cropland<0.99||seamM<12.0)){
    // the tufts and weeds of rough grass one by one: the picture of a fallow field, laid across the country
    vec4 tufts=cropTexel(${float(FALLOW)},${float(CROPS[FALLOW].tileM)},TURN*vWorld.xz,TURN*wx,TURN*wy);
    grass*=mix(vec3(1.0),tufts.rgb*(0.85+0.4*tufts.a),0.75*(1.0-smoothstep(900.0,1500.0,dist)));
  }
#endif
  // the marks of the last pass of the machines: broad swaths, and the rows themselves from close by
  float swathM=mix(5.0,11.0,hs.b);
  float swath=sin(across*6.2831853/swathM)*(1.0-smoothstep(0.15,0.45,pxAcross/swathM));
  float rowWave=across*6.2831853/rowsOf.x;
  float rowsSeen=1.0-smoothstep(0.15,0.45,pxAcross/rowsOf.x);
  float row=sin(rowWave)*rowsSeen;
  float worn=rowsOf.w,combed=1.0;
  if(uPlants.x>0.5&&cropland>0.0){
    // the crop itself, from above
    vec4 stand=fieldStand(grown);
    // the two axes of the rows in the world, and the same point in metres of the rows (round a circle every stretch of
    // eight rows is measured along its own middle)
    vec2 alongAxis=vec2(-rowAxis.y,rowAxis.x);
    if(stackU<0.5&&pivots<0.5)alongAxis=turn;
    float alongM=mix(along,atan(fromMid.y,fromMid.x)*(floor(ring/stand.y)+0.5)*stand.y,pivots);
    vec2 p=vec2(across,alongM);
    vec2 gx=vec2(dot(wx,rowAxis),dot(wx,alongAxis)),gy=vec2(dot(wy,rowAxis),dot(wy,alongAxis));
    // how much of the single plants a pixel can still show
    float told=1.0-smoothstep(0.30,0.95,pxAcross/rowsOf.x);
    float tramNear=1.0-smoothstep(0.4,3.0,pxAcross);
    float tram=0.0;
#ifdef CANOPY
    float high=vStand.x;
    // (a side less than a pixel or two high is not told from the top: it would only flicker)
    float sideSeen=smoothstep(0.8,2.5,vStand.y/(dist*PIXEL_RAD));
    if(full&&told>0.0&&dist<900.0){
      // down along the look through the crop to the first plant that stands in its way
      vec2 run=-vec2(dot(V.xz,rowAxis),dot(V.xz,alongAxis))/max(V.y,0.02)*vStand.y;     // (over the whole height of the crop)
      float deep=min(0.85,2.6/max(length(run),1e-3));
      float stepH=deep/${float(8)};
      float was=high,wasT=1.0,at=high;
      vec4 tx=vec4(0.0);
      for(int i=0;i<8;i++){
        at=high-stepH*float(i);
        tx=cropTexel(grown,stand.y,p+run*(high-at),gx,gy);
        if(tx.a>=at||at<=0.0)break;
        was=at;wasT=tx.a;
      }
      // (between the last two looks, where the line of sight and the plants' tops cross)
      float over=max(was-wasT,1e-3),under=max(tx.a-at,0.0);
      float meet=tx.a>=at?mix(was,at,over/(over+under)):at;
      p+=run*(high-meet)*told;
      // the crop's own edge is ragged: a side is seen through where nothing stands
      if(vStand.x<0.999&&tx.a<at&&vStand.x>0.45&&sideSeen>0.5)discard;
    }
#endif
    vec4 plant=cropTexel(grown,stand.y,p,gx,gy);
    float mean=uCropHigh[int(grown+0.5)];
    // the side of a row toward the sun, and the shade it throws on the next
    vec2 sunP=vec2(dot(SUN_DIR.xz,rowAxis),dot(SUN_DIR.xz,alongAxis));
    float low=length(sunP);
    if(told>0.0){
      vec4 sunward=cropTexel(grown,stand.y,p+sunP/max(low,0.01)*0.22*rowsOf.x,gx,gy);
      combed=1.0+clamp((plant.a-sunward.a)*1.5*low*(1.0-0.8*cloud),-0.55,0.75)*told;
    }
    combed*=1.0+(plant.a-mean)*0.6*told;
#ifdef CANOPY
    // (the look through the crop stops at the tallest and brightest of it: the mean stays the field's own colour)
    combed*=1.0-stand.w*told;
#endif
    if(stand.z>0.0){
      // the sprayer's wheel tracks: pairs of bare lines the length of the field
      float off=abs(abs(mod(p.x,stand.z)-stand.z*0.5)-${float(TRAM_WHEEL_M)});
      tram=cover1(off,${float(TRAM_HALF_M)},max(pxAcross,0.02))*mix(0.55,1.0,tramNear);
    }
    // where the straw has been baled its lines are gone
    if(grown==${float(STUBBLE)}&&hs.b<${float(BALED)})plant.rgb=min(plant.rgb,vec3(1.12));
    crop*=plant.rgb*(1.0-0.05*swath);
    // the wind runs over ripe wheat in waves
    if(grown<0.5&&fine>0.0)crop*=1.0+(lookIn(tNoise,(vWorld.xz-vec2(0.8,0.6)*TIME*5.0)/74.0,wx/74.0,wy/74.0,256.0,1.0).g-0.5)*0.34*fine;
    crop=mix(crop,soil*0.9,tram*0.75);
    // thicker here, thinner there; blotches of better and poorer ground
    crop*=0.90+0.20*n2.g+(d1.g-0.5)*0.14+(d2.b-0.5)*0.14;
    worn*=grown>5.5?0.9:0.35;
#ifdef CANOPY
    // a side of the crop is stalks and shade below, leaves and heads above
    vec3 stalks=vec3(0.36);
    if(abs(grown-${float(PLANT.sunflower)})<0.5)stalks=vec3(0.12,0.24,0.20);     // (its yellow is all on top)
    crop*=mix(vec3(1.0),mix(stalks,vec3(1.0),smoothstep(0.35,0.95,vStand.x)),sideSeen);
#endif
  }else{
    crop*=1.0-0.09*swath-rowsOf.y*row*(0.6+0.8*d1.g);
    // streaks along the rows, blotches across them, bare soil where the stand is thin
    crop*=0.92+0.16*n2.g+(d1.g-0.5)*0.30+(d2.b-0.5)*0.16;
  }
  // and the passes of the combine: long bands a header wide, each a little off the next, that show from far off
  if(full)crop*=0.91+0.18*lookIn(tNoise,vec2(across/190.0,along/2300.0)+hs.rg,rowX/vec2(190.0,2300.0),rowY/vec2(190.0,2300.0),256.0,1.0).a;
  crop=mix(crop,soil*1.5,(1.0-smoothstep(0.14,0.36,0.5+(d1.g-0.5)*0.9+(d2.b-0.5)*0.7))*worn);
  crop*=combed;
  // damp hollows and dry rises take no notice of whose field they lie in
  crop*=0.92+0.16*n1.b-0.10*smoothstep(0.62,0.85,n2.a);
  // the corners an irrigation circle leaves are rough grass; so is the margin between two strips
  float margin=mix(cover1(min(fract(t),1.0-fract(t))/strips*mix(block.y,block.x,stackU),0.6,pxAcross),1.0-inCircle,pivots);
#ifndef CANOPY
  crop=mix(crop,grass*mix(0.9,0.5,uPlants.x*(1.0-pivots)),margin*0.8);
#endif
  // far away a field is smaller than a pixel: settle on the average
  float fieldPx=max(px.x/block.x,px.y/block.y);
  crop=mix(crop,mix(lin(vec3(0.61,0.58,0.34)),FIELD_MEAN,uPlants.x)*(0.9+0.2*n1.r),smoothstep(0.35,1.1,fieldPx));

  // shelterbelts stand on some edges of a block (the scenery plants the trees); a track runs along every edge,
  // beside the belt where there is one; between two districts lies a strip of grass with a track down it
  vec4 edgeD=vec4(f.x*block.x,(1.0-f.x)*block.x,f.y*block.y,(1.0-f.y)*block.y);
  vec4 edgePx=vec4(px.x,px.x,px.y,px.y);
  vec4 hasBelt=vec4(step(${float(BELT_WEST_MIN)},hc.b),step(${float(BELT_WEST_MIN)},H(cell+vec2(1.0,0.0)).b),
    step(${float(BELT_NORTH_MIN)},hc.a),step(${float(BELT_NORTH_MIN)},H(cell+vec2(0.0,1.0)).a))*(1.0-pivots);
  float openLand=smoothstep(0.3,0.5,c2.r)*smoothstep(${float(SEAM_HALF_M)},${float(SEAM_HALF_M + 6)},seamM);
  vec4 belts=hasBelt*cover4(edgeD,${float(BELT_HALF_M)},edgePx);
  float belt=max(max(belts.x,belts.y),max(belts.z,belts.w))*openLand;
  // (the block on the far side of a belt paints the track there)
  vec4 trackD=abs(edgeD-hasBelt*${float(BELT_HALF_M + 4)})+hasBelt*vec4(0.0,1e3,0.0,1e3);
  vec4 tracks=cover4(trackD,1.7,edgePx);
  float seamTrack=cover1(seamM,1.7,pxM);
  float track=max(max(max(tracks.x,tracks.y),max(tracks.z,tracks.w)),seamTrack);
#ifdef CANOPY
  belt=0.0;track=0.0;
#endif
  // two ruts and the grass between them, from close by
  float nearest=min(min(min(trackD.x,trackD.y),min(trackD.z,trackD.w)),seamM);
  float ruts=mix(0.35,smoothstep(0.35,0.65,abs(nearest-0.9)+0.25*d1.r),1.0-smoothstep(0.2,0.6,pxM));
  vec3 trackCol=mix(dust*(0.85+0.3*d2.r),grass*0.9,ruts*0.5);
  float seamGrass=cover1(seamM,${float(SEAM_HALF_M)},pxM);
#ifndef CANOPY
  crop=mix(crop,grass,seamGrass);
#else
  cropland=1.0;
#endif
  vec3 land=mix(grass,crop,cropland);
  land=mix(land,trackCol,track*smoothstep(0.2,0.4,c2.r)*0.85);

  // the long shadow a belt throws across its field: painted here for the belts too far off for real shadows
  vec2 sunQ=vec2(turn.x*SUN_DIR.x+turn.y*SUN_DIR.z,-turn.y*SUN_DIR.x+turn.x*SUN_DIR.z)/SUN_DIR.y*${float(BELT_TREE_M)}*(0.75+0.5*n3.g);
  vec4 reach=min(max(vec4(-sunQ.x,sunQ.x,-sunQ.y,sunQ.y),0.0),vec4(block.xx,block.yy)*0.9);
  vec4 shadeOf=hasBelt*(1.0-smoothstep(reach*0.7,reach+0.5,edgeD));
  float beltShade=max(max(shadeOf.x,shadeOf.y),max(shadeOf.z,shadeOf.w))*openLand;

  vec3 canopy=mix(lin(vec3(0.20,0.33,0.15)),lin(vec3(0.31,0.42,0.18)),n3.g)*(0.70+0.6*n4.r);
  float forest=smoothstep(0.30,0.52,c1.g+(n2.g-0.5)*0.45);
#ifdef CANOPY
  forest=0.0;
#endif
  float wood=max(forest,belt);
  // under drawn trees whose crowns touch the ground is in their shade; beyond the last of them the paint is the crowns themselves
  float drawn=uPlants.x*(1.0-smoothstep(uPlants.y*0.80,uPlants.y,dist));
  canopy=mix(canopy,mix(lin(vec3(0.17,0.23,0.09)),lin(vec3(0.24,0.31,0.13)),n3.g)*(0.75+0.5*n4.r),drawn*forest);
  // (the paint of the crowns is their own colour, seen with the shade between them)
  canopy=mix(canopy,mix(lin(vec3(0.23,0.31,0.14)),lin(vec3(0.29,0.37,0.17)),n3.g)*(0.80+0.4*n4.r),(uPlants.x-drawn)*forest);
  land=mix(land,canopy*mix(1.0,0.8,belt),wood);

  float paved=0.0,lineShade=0.0;
  vec3 lamps=vec3(0.0);
#ifndef CANOPY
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

  // towns: yards and gardens between the houses; from far away, a grey-brown wash. The streets come after the main
  // roads, below
  float built=smoothstep(0.22,0.50,c1.b+(n2.b-0.5)*0.2);
  vec2 streetDir;
  float urban=0.0;
  vec4 street=vec4(-1e4,1e4,0.0,0.0);
  float streetsSeen=1.0-smoothstep(${float(STREETS_TO_M - 700)},${float(STREETS_TO_M)},dist);
  if(streetsSeen>0.0)street=streetAt(vWorld.xz,streetDir,urban);
  if(built>0.0){
    vec3 garden=mix(lin(vec3(0.36,0.43,0.23)),lin(vec3(0.52,0.49,0.36)),n3.b);
    // (dug beds, paths and trodden earth in a village's gardens; asphalt and dust in a town's courtyards)
    garden=mix(garden,soil*1.15,smoothstep(0.45,0.85,n4.g)*0.35);
    vec3 court=mix(lin(vec3(0.38,0.43,0.27)),lin(vec3(0.55,0.53,0.48)),smoothstep(0.10,0.80,n3.b));
    vec3 yard=mix(garden,court,urban)*(0.88+0.24*d2.r);
    vec3 townFar=lin(mix(vec3(0.50,0.50,0.38),vec3(0.56,0.53,0.50),smoothstep(0.55,0.95,c1.b)))*(0.85+0.3*n2.r);
    vec3 town=mix(townFar,yard,streetsSeen*(1.0-smoothstep(6.0,30.0,max(length(wx),length(wy)))));
    land=mix(land,town,built*(1.0-wood*0.6));
  }

  // ---- roads and railways (model/roads.js): painted over whatever they cross, and they end at the water
  vec3 road,rail;
  vec2 roadDir,railDir;
  roadsAt(vWorld.xz,road,roadDir,rail,railDir);
  float tarred=0.0;
  float dry=1.0-smoothstep(0.42,0.5,w);
  float lineside=dry*(1.0-smoothstep(0.4,0.6,built));
  if(abs(rail.x)<${float(ROAD_REACH_M)}){
    float d=abs(rail.x);
    vec2 nrm=vec2(-railDir.y,railDir.x);
    float pxA=max(abs(dot(wx,nrm))+abs(dot(wy,nrm)),0.02),pxL=max(abs(dot(wx,railDir))+abs(dot(wy,railDir)),0.02);
    // a line of trees on some stretches of either side, as the scenery plants them
    float side=step(0.0,rail.x);
    float stands=step(float(ihash(ivec2(int(rail.z)*2+int(side),int(floor(rail.y/${float(ROADSIDE_CHUNK_M)}))))&255u),${float(ROADSIDE_SHARE - 0.5)})*lineside;
    float trees=stands*cover1(d-${float(ROADSIDE_M)},${float(ROADSIDE_HALF_M)},min(pxA,${float(2 * (ROAD_REACH_M - ROADSIDE_M - ROADSIDE_HALF_M))}));
    land=mix(land,canopy*0.62,trees);
    paved=trees;
    float sunA=-dot(SUN_DIR.xz,nrm)/SUN_DIR.y*${float(BELT_TREE_M)}*(rail.x<0.0?-1.0:1.0);
    lineShade=max(lineShade,stands*step(0.0,(d-${float(ROADSIDE_M)})*sunA)*(1.0-smoothstep(abs(sunA)*0.7,abs(sunA)+0.5,abs(d-${float(ROADSIDE_M)})))*(1.0-smoothstep(${float(ROAD_REACH_M - 9)},${float(ROAD_REACH_M - 1)},d)));
    // the bank: rough grass and cinders; then the ballast, its sleepers, and the two rails
    float bank=cover1(d+(n3.b-0.5)*1.4,${float(RAIL_VERGE_M)},min(pxA,${float(2 * (ROAD_REACH_M - RAIL_VERGE_M))}))*dry;
    land=mix(land,mix(grass*0.8,soil*1.3,0.35+0.3*d2.g),bank*0.9);
    float bed=cover1(d+(d2.a-0.5)*0.5,${float(RAIL_BED_HALF_M)},pxA)*dry;
    vec3 ballast=lin(vec3(0.43,0.40,0.37))*(0.75+0.5*d2.b)*(0.9+0.2*n3.r);
    float sleeper=cover1(d,1.3,pxA)*mix(0.42,step(fract(rail.y/0.6),0.42),1.0-smoothstep(0.12,0.4,pxL));
    ballast=mix(ballast,lin(vec3(0.60,0.58,0.54))*(0.85+0.3*d2.r),sleeper*0.8);
    land=mix(land,ballast,bed);
    paved=max(paved,bank);
  }
  if(abs(road.x)<${float(ROAD_REACH_M)}){
    float d=abs(road.x);
    vec2 nrm=vec2(-roadDir.y,roadDir.x);
    float pxA=max(abs(dot(wx,nrm))+abs(dot(wy,nrm)),0.02),pxL=max(abs(dot(wx,roadDir))+abs(dot(wy,roadDir)),0.02);
    float side=step(0.0,road.x);
    float stands=step(float(ihash(ivec2(int(road.z)*2+int(side),int(floor(road.y/${float(ROADSIDE_CHUNK_M)}))))&255u),${float(ROADSIDE_SHARE - 0.5)})*lineside;
    float trees=stands*cover1(d-${float(ROADSIDE_M)},${float(ROADSIDE_HALF_M)},min(pxA,${float(2 * (ROAD_REACH_M - ROADSIDE_M - ROADSIDE_HALF_M))}));
    land=mix(land,canopy*0.62,trees);
    paved=max(paved,trees);
    float sunA=-dot(SUN_DIR.xz,nrm)/SUN_DIR.y*${float(BELT_TREE_M)}*(road.x<0.0?-1.0:1.0);
    lineShade=max(lineShade,stands*step(0.0,(d-${float(ROADSIDE_M)})*sunA)*(1.0-smoothstep(abs(sunA)*0.7,abs(sunA)+0.5,abs(d-${float(ROADSIDE_M)})))*(1.0-smoothstep(${float(ROAD_REACH_M - 9)},${float(ROAD_REACH_M - 1)},d)));
    // the wear of the road runs along it: one look at the detail picture, stretched the way the traffic goes
    vec2 ruv=vec2(road.x/9.0,road.y/41.0);
    vec4 worn=lookIn(tDetail,ruv,vec2(dot(wx,nrm)/9.0,dot(wx,roadDir)/41.0),vec2(dot(wy,nrm)/9.0,dot(wy,roadDir)/41.0),256.0,DETAIL_SHARP);
    // each stretch was laid in its own year
    float laid=float(ihash(ivec2(int(road.z)+977,int(floor(road.y/340.0))))&255u)/255.0;
    // in a town the verge is the pavement and the front yards, a little wider than its kerbs
    float vergeM=mix(${float(ROAD_VERGE_M)},9.0,smoothstep(0.3,0.7,built));
    float verge=cover1(d+(n3.b-0.5)*1.6,vergeM,min(pxA,${float(2 * (ROAD_REACH_M - ROAD_VERGE_M))}))*dry;
    land=mix(land,mix(mix(grass*0.92,dust,0.10+0.22*d2.g),lin(vec3(0.50,0.48,0.44))*(0.85+0.3*d2.b),smoothstep(0.3,0.7,built)*0.7),verge*0.9);
    float gravel=cover1(d+(d2.a-0.5)*0.9,${float(ROAD_SHOULDER_M)},pxA)*dry;
    land=mix(land,lin(vec3(0.58,0.54,0.47))*(0.8+0.4*d2.b),gravel);
    float asphalt=cover1(d,${float(ROAD_HALF_M)},pxA)*dry;
    vec3 tar=lin(vec3(0.30,0.30,0.31))*(0.80+0.24*laid)*(0.88+0.24*worn.g)*(0.92+0.16*n3.r);
    // the wheels polish two paths in each lane; patches and seams show close up
    float nearRoad=1.0-smoothstep(0.25,0.9,pxA);
    float wheel=1.0-smoothstep(0.2,0.75,abs(abs(d-${float(ROAD_HALF_M / 2)})-0.9));
    tar*=1.0+0.13*wheel*nearRoad;
    tar*=1.0-0.22*smoothstep(0.66,0.74,worn.a+(laid-0.5)*0.2)*nearRoad;
    // a line at each edge and dashes down the middle, as far as the paint has lasted
    float paint=smoothstep(0.30,0.55,worn.r+(laid-0.5)*0.6);
    float edgeLine=cover1(d-${float(ROAD_HALF_M - 0.45)},0.09,pxA);
    float dash=cover1(d,0.08,pxA)*mix(cover1(abs(mod(road.y,12.0)-6.0),2.0,pxL),0.33,smoothstep(3.0,9.0,pxL));
    tar=mix(tar,lin(vec3(0.84,0.84,0.80)),min(edgeLine+dash,1.0)*paint*0.8);
    land=mix(land,tar,asphalt);
    paved=max(paved,verge);
    tarred=asphalt;
    if(NIGHT>0.01&&built>0.0){
      // in a town a lamp every ${float(LAMP_ROUND_M / 2)} m, the sides in turn
      vec2 post=vec2(floor(road.y/${float(LAMP_ROUND_M / 2)}),int(road.z));
      vec2 to=vec2(road.x-(${float(ROAD_HALF_M + LAMP_KERB_M)})*(mod(post.x,2.0)*2.0-1.0),road.y-(post.x+0.5)*${float(LAMP_ROUND_M / 2)});
      float size=${float(LAMP_GLOW_M2)}+pxA*pxA*0.6;
      float burns=step(${float(256 - LAMPS_LIT)},float(ihash(ivec2(int(post.x),int(road.z)+7001))&255u));
      lamps+=vec3(1.0,0.62,0.28)*min(exp(-dot(to,to)/size)*${float(LAMP_LIGHT_M2)}/size,4.0)*burns*built*NIGHT*5.0*(1.0-0.55*ax.b);
    }
  }
  // the streets (model/osm-streets.js): in a town grey asphalt between pavements, in a village a lane of pale earth
  // and old tar between grass verges, over the fields two wheel tracks; a main road crosses over them
  if(street.w>0.5){
    float d=abs(street.y),halfM=street.x+d;
    vec2 nrm=vec2(-streetDir.y,streetDir.x);
    float pxA=max(abs(dot(wx,nrm))+abs(dot(wy,nrm)),0.02);
    float shown=streetsSeen*dry*(1.0-tarred)*(1.0-water);
    float through=1.0-smoothstep(3.5,4.5,street.w);          // the streets that lead somewhere are tarred in a village too
    float alley=step(5.5,street.w);
    float roadway=cover1(d+(n4.g-0.5)*1.2*(1.0-urban)*nearK,halfM,pxA);
    float kerbs=cover1(d,halfM+${float(STREET_PAVEMENT_M)},pxA);
    vec3 paving=lin(vec3(0.60,0.59,0.55))*(0.88+0.24*n2.r);
    land=mix(land,paving,kerbs*urban*built*(1.0-alley)*shown*0.9);
    // trodden and driven on beside the lane
    land=mix(land,mix(grass,dust*0.85,0.45),kerbs*(1.0-urban)*(1.0-alley)*shown*0.6);
    vec3 asphalt=lin(mix(vec3(0.40,0.39,0.37),vec3(0.31,0.31,0.33),urban))*(0.84+0.32*n3.b)*(0.94+0.12*d2.g);
    vec3 earth=dust*(0.78+0.30*n3.r)*(0.90+0.2*d2.g);
    // (two wheel tracks and what grows between them, close enough to be told apart)
    float tracks=1.0-smoothstep(0.25,0.75,abs(d-0.95));
    earth=mix(earth,mix(grass,earth,max(tracks,0.35)),(1.0-smoothstep(0.3,1.0,pxA))*0.8*(1.0-0.6*built));
    vec3 lane=mix(earth,asphalt,max(urban,through*0.9));
    land=mix(land,lane,roadway*shown*mix(0.72,1.0,max(built,through)));
    paved=max(paved,roadway*shown);
    if(NIGHT>0.01&&built>0.0){
      // lamps every ${float(LAMP_ROUND_M / 2)} m, the sides in turn; in a village one side only, and not on every lane
      float at=mod(street.z,${float(LAMP_ROUND_M)}),kerb=halfM+${float(LAMP_KERB_M)};
      vec2 a=vec2(street.y-kerb,at-${float(LAMP_ROUND_M / 4)}),b=vec2(street.y+kerb,at-${float(LAMP_ROUND_M * 3 / 4)});
      float size=${float(LAMP_GLOW_M2)}+pxA*pxA*0.6;
      vec2 glowDot=min(exp(-vec2(dot(a,a),dot(b,b))/size)*${float(LAMP_LIGHT_M2)}/size,vec2(4.0));
      vec3 tint=mix(vec3(1.0,0.62,0.28),vec3(0.85,0.92,1.0),step(0.62,n1.g));
      lamps+=tint*(glowDot.x+glowDot.y*urban)*(1.0-alley)*mix(0.55,1.0,urban)*built*streetsSeen*NIGHT*5.0*(1.0-0.55*ax.b);
    }
  }
  if(abs(rail.x)<${float(RAIL_GAUGE_HALF_M + 1)}){
    // the rails lie on top of everything, a level crossing included: rust on the sides, a polished head
    vec2 nrm=vec2(-railDir.y,railDir.x);
    float pxA=max(abs(dot(wx,nrm))+abs(dot(wy,nrm)),0.02);
    float steel=cover1(abs(rail.x)-${float(RAIL_GAUGE_HALF_M)},0.075,pxA)*dry;
    land=mix(land,mix(lin(vec3(0.33,0.22,0.17)),lin(vec3(0.62,0.62,0.64)),0.55),steel);
  }

  // the last metres before the water are wet: sand and mud are darker where the waves reach
  land*=1.0-0.42*smoothstep(0.41,0.5,w);
#endif

  // light on the land
  vec2 slope=(nr.rg-0.5)*${float(SLOPE_RANGE * 2)};
  // furrows turn their sides to a low sun
  vec2 furrow=vec2(0.0);
  if(full&&uPlants.x<0.5)furrow=rowAxis*cos(rowWave)*rowsOf.z*rowsSeen*cropland*(1.0-wood)*(1.0-paved);
  vec3 N=normalize(vec3(-slope.x+(n3.g-0.5)*0.16*nearK+(n4.g-0.5)*0.12*nearK-furrow.x,1.0,-slope.y+(n3.b-0.5)*0.16*nearK+(n4.b-0.5)*0.12*nearK-furrow.y));
  // the painted shadows of the belts too far off for real ones
  float landSun=sunlit*(1.0-0.75*max(beltShade*(1.0-paved),lineShade)*(1.0-cover));
  if(uPlants.x>0.5&&dist<1300.0&&cropland>0.0){
    // a tall crop throws its shade on the track, the stubble or the lower crop beside it
    float edge=min(min(min(edgeD.x,edgeD.y),min(edgeD.z,edgeD.w)),min(fract(t),1.0-fract(t))/strips*mix(block.y,block.x,stackU));
    if(edge<9.0||pivots>0.5&&abs(ring-block.x*${float(PIVOT_RADIUS)})<7.0){
      vec2 toSun=vec2(turn.x*SUN_DIR.x+turn.y*SUN_DIR.z,-turn.y*SUN_DIR.x+turn.x*SUN_DIR.z)/SUN_DIR.y;
      toSun*=min(1.0,4.0/max(length(toSun),1e-3));
      float base=0.0;
#ifdef CANOPY
      base=vStand.x*vStand.y;
#endif
      float a=standAt(q+toSun*0.45,block,salt,pivots,pxM,mid,turn)-base,b=standAt(q+toSun*1.1,block,salt,pivots,pxM,mid,turn)-base,c=standAt(q+toSun*1.9,block,salt,pivots,pxM,mid,turn)-base;
      float shade=max(max(smoothstep(0.3,0.6,a),smoothstep(0.95,1.25,b)),smoothstep(1.75,2.05,c));
      landSun*=1.0-0.72*shade*(1.0-paved)*(1.0-smoothstep(900.0,1300.0,dist));
    }
  }
  float nl=max(dot(N,SUN_DIR),0.0);
  // crowns shade one another: a wood is darker than a field under the same sun
  float canopyShade=mix(1.0,0.62+0.38*n4.a,wood*(1.0-paved));
  vec3 light=SUN_COL*nl*landSun*canopyShade+AMB_SKY*(0.55+0.45*N.y)+AMB_GROUND;
  col=land*light+lamps*powerAt(vWorld.xz);
  }

  // ---- water (water.js)
  float mist=0.5;
#ifndef CANOPY
  if(water>0.001)col=mix(col,waterAt(vWorld,vWave,V,dist,wx,wy,uv,w,nr,n1,n2,n3,sunlit,unshaded,cloud,mist),water);
#endif
  col=applyHaze(col,vWorld);
  // on a misty morning the mist lies on the water in banks, thicker than over the land
  if(MIST_DENSITY>0.0&&water>0.001){
    float bank=smoothstep(0.40,0.68,mist)*water*min(MIST_DENSITY*${float(900)},1.0)*(1.0-exp(-dist*0.0011));
    col=mix(col,hazeColor(-V),bank*0.6);
  }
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

/**
 * Slopes of the ground as a smooth picture for the lighting, and for the water how far each cell is from the shore
 * (blue) and how far from the open sea by water (alpha: water.js).
 */
function normalBytes(map) {
  const bytes = new Uint8Array(GRID_W * GRID_H * 4);
  const h = map.h;
  const inland = inlandBytes(map.layers[COVER.water], map.shoreDepth);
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
      bytes[i + 3] = inland[z * GRID_W + x];
    }
  }
  return bytes;
}

/** The roads' table as two pictures the shader reads with whole-number addresses (model/roads.js: ROADS_GLSL). */
function roadTextures(roads) {
  const cells = new THREE.DataTexture(roads.cells, ROAD_GRID_W, ROAD_GRID_H, THREE.RGBAIntegerFormat, THREE.UnsignedShortType);
  cells.internalFormat = 'RGBA16UI';
  const list = new THREE.DataTexture(roads.list, ROAD_LIST_W, roads.listRows, THREE.RGBAFormat, THREE.FloatType);
  for (const texture of [cells, list]) {
    texture.minFilter = texture.magFilter = THREE.NearestFilter;
    texture.generateMipmaps = false;
    texture.needsUpdate = true;
  }
  return { cells, list };
}

/** streets: the real streets (model/osm-streets.js), the ones the buildings keep off; left out, none are painted. */
export function initTerrain(map, quality, streets = null) {
  levelSpec = LEVELS[quality] || LEVELS.high;
  const pictures = map.pictures;
  const roads = roadTextures(map.roads);
  initWater();
  const atlas = makeCropAtlas();
  shared = {
    tCrops: { value: atlas.texture }, uCropHigh: { value: atlas.meanHigh },
    tRoadCells: { value: roads.cells }, tRoadList: { value: roads.list }, uDetail: groundDetail, uPlants: groundPlants, ...initStreetMap(streets),
    tHeight: { value: mapTexture(pictures.height, GRID_W, GRID_H, false) },
    tCover1: { value: mapTexture(pictures.cover1, GRID_W, GRID_H, true) },
    tCover2: { value: mapTexture(pictures.cover2, GRID_W, GRID_H, true) },
    tAux: { value: mapTexture(pictures.aux, GRID_W, GRID_H, true) },
    tNormal: { value: mapTexture(normalBytes(map), GRID_W, GRID_H, true) },
    tNoise: { value: textures.noise }, tHash: { value: textures.hash }, tDetail: { value: textures.detail }, uEnv: envUniform(), ...shadowUniforms, ...waterUniforms,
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

/** The material of a level sheet of water: the ground's own, water all over. */
export function heldWaterMaterial() {
  return new THREE.ShaderMaterial({
    defines: { HELD: 1 },
    uniforms: { ...shared, uInner: { value: new THREE.Vector4(0, 0, -1, 0) }, uOuter: { value: new THREE.Vector4(0, 0, 1e9, 0) } },
    vertexShader: HELD_VERTEX, fragmentShader: FRAGMENT,
  });
}
/** The material of the standing crops (scenery-canopy.js): the ground's own, on a surface at the crop's height. `range` is its uCanopy. */
export function canopyMaterial(range, flat, flatMost) {
  return new THREE.ShaderMaterial({ defines: { CANOPY: 1, FLAT_MOST: flatMost }, uniforms: { ...shared, ...flat, uCanopy: { value: range }, uTrod: trodden }, vertexShader: CANOPY_VERTEX, fragmentShader: FRAGMENT, side: THREE.DoubleSide });
}

/**
 * How much the ground shader works out for each pixel, without making the shader again. level 1: everything.
 * level 0, the lite ground for a chip that cannot keep up: no finest noise, no second look at the detail picture,
 * no combine bands, the cloud shadows without their finest pattern, no furrows turned to the light.
 */
export function setGroundDetail(level) {
  groundDetail.value = level > 0 ? 1 : 0;
}

/** What the ground is painted for: the designer's plants (true: shade under the woods, fields in their crops' colours) out to farM, or the plain ones. */
export function setGroundPlants(detailed, farM) {
  groundPlants.value.x = detailed ? 1 : 0;
  groundPlants.value.y = farM;
}
/** Every frame: how far from the eye the plants of the fields are drawn now, metres (0: none are). */
export function setGroundCropRange(m) {
  groundPlants.value.z = m;
}

/** Every frame: what stands on the ground (the simulation's units) presses the crop flat round itself, so nothing hides in it that did not before. */
export function setTrodden(units) {
  const eye = gfx.camera.position;
  let n = 0;
  for (let i = 0; i < units.length && n < TROD_MOST; i++) {
    const unit = units[i];
    if (unit.cls !== 'ground' || Math.abs(unit.x - eye.x) > TROD_NEAR_M || Math.abs(unit.z - eye.z) > TROD_NEAR_M) continue;
    const sightM = CROP_OVER_M * Math.hypot(unit.x - eye.x, unit.z - eye.z) / Math.max(eye.y - unit.y, 1);
    trodden.value[n++].set(unit.x, unit.z, Math.min(TROD_MOST_M, Math.max(TROD_M, sightM)), 0);
  }
  if (n < TROD_MOST) trodden.value[n].z = 0;
}

/** Centres every ring on the camera, each snapped to its own grid so the ground never swims. */
export function updateTerrain() {
  const eye = gfx.camera.position;
  updateWater(eye);
  updateStreetMap(eye.x, eye.z);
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
