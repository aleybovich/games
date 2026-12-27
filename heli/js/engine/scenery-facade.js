// What is drawn on a wall instead of being modelled: windows, balconies, doors, shop fronts, panel seams, garage
// doors, and by night the windows with a light behind them. A face of a building carries a style (STYLE, the vertex
// attribute aStyle) and window coordinates (aUv: bays across, storeys up, storey 0 standing on the ground); these
// pieces of shader text turn the two into the wall's colour. scenery-shader.js puts them into its material; the
// shapes that use them are in scenery-geo.js. No three.js here.

/** What a face is. 0 is the plain window grid every older shape has. */
export const STYLE = {
  plain: 0, house: 1, flats: 2, blank: 3, old: 4, shop: 5, works: 6, garage: 7, hall: 8, church: 9,
  roof: 10,       // no windows: an old-town roof, its colour picked for each house
  gold: 11,       // gilding: it flashes in the sun
};
/** An instance's colour carries, in its red, how many storeys the building is sunk: red + SINK_STEP for each. */
export const SINK_STEP = 4;
/** A building's own number is one of this many whole numbers: every pixel of the building reads exactly the same one. */
export const SEEDS = 1024;
/** A town building's and a far box's colour carries that number in its green: green + SEED_STEP for each. */
export const SEED_STEP = 4;
/**
 * A far box that stands for a block of flats carries the block's window grid in its blue, blue + GRID_STEP times
 * farGrid(...), so that its windows are the near shape's, bay for bay; 0 is a box with windows laid on by its size.
 */
export const GRID_STEP = 4;
const GRID_END = 64, GRID_BLANK = 512, GRID_TAR = 1024;
const TAR_ROOF = [0.055, 0.055, 0.060];        // scenery-town.js TAR: the flat roof of a block of flats
/**
 * baysLong: bays on each long wall (1..63); baysEnd: on each end (1..7); blankEnds: the ends have no windows;
 * tarRoof: the roof is flat and tarred, not the wall's colour darkened.
 */
export function farGrid(baysLong, baysEnd, blankEnds, tarRoof) {
  return baysLong + GRID_END * baysEnd + (blankEnds ? GRID_BLANK : 0) + (tarRoof ? GRID_TAR : 0);
}
/**
 * A building model's instance (scenery-parts.js) carries no colour in its colour: red is how much light its paint
 * keeps (1, or less for a burnt-out one) + STOREY_STEP times the storey this strip of it starts at; green its own
 * number as above; blue its washes (under BAY_STEP) + BAY_STEP times the bay this strip is + BAYS_STEP times the
 * bays the building has. Storey and bay are what its windows count their rooms by, as the far box counts them.
 */
export const STOREY_STEP = 2, BAY_STEP = 64, BAYS_STEP = 4096;
/** The far boxes start this far under the ground (scenery-plant.js puts them there; the shader counts storeys from the ground). */
export const FAR_FOOT_M = 1;
export const NEAR_DRAWN_IN_M = 0.6;      // a building going down draws its walls in by this (more than a far box's inset, scenery-plant.js)
const FAR_BAY_M = 3.1, FAR_STOREY_M = 2.9;     // the windows laid on a far box that has no grid of its own
const FLATS_STOREY_M = 2.9;                    // and the storey of every kind of flats (model/town.js SPEC)

/**
 * A number from 0 to 1 for a cell with whole-number coordinates and a whole-number salt, for any fragment shader
 * here. Whole-number sums only, so it is the same in every pixel of the cell and on every chip: the usual sine of
 * a big number is neither (chips disagree about it, and the last bit of what goes in changes all of what comes out).
 */
export const CELL_RAND_GLSL = /* glsl */`
float cellRand(vec2 cell,float salt){
  uvec3 q=uvec3(ivec3(int(cell.x),int(cell.y),int(salt)))*uvec3(0x9E3779B1u,0x85EBCA77u,0xC2B2AE3Du);
  uint h=q.x^q.y^q.z;
  h^=h>>15;h*=0x2C1B3C6Du;h^=h>>12;h*=0x297A2D39u;h^=h>>15;
  return float(h>>8)/16777216.0;
}
`;

/** Vertex shader, declarations. */
export const TOWN_VERTEX_HEAD = /* glsl */`
attribute float aStyle;
varying float vStyle;
flat varying float vSeed;   // the building's own number: a whole number and a half, not blended across a face
`;

/**
 * Vertex shader, before the instance's colour is used: `tint` is that colour, `sunk` (declared before this, 0) the
 * storeys under the ground, `grid` (declared before this, 0) a far box's window grid, `seed` the building's number.
 * A building with fewer storeys than its shape is the same shape stood lower; its windows are counted from the
 * ground all the same.
 */
export const TOWN_VERTEX_TINT = /* glsl */`
  vec3 tint=instanceColor;
#if defined(TOWN)||defined(SKYLINE)
  // the building's own number, the same for its near shape and for its far box
  float own=floor(tint.g/${SEED_STEP.toFixed(1)});
  tint.g-=own*${SEED_STEP.toFixed(1)};
  seed=(own+0.5)/${SEEDS.toFixed(1)};
#endif
#ifdef SKYLINE
  grid=floor(tint.b/${GRID_STEP.toFixed(1)});
  tint.b-=grid*${GRID_STEP.toFixed(1)};
#endif
#ifdef TOWN
  sunk=floor(tint.r/${SINK_STEP.toFixed(1)});
  tint.r-=sunk*${SINK_STEP.toFixed(1)};
  // while it is pressed down (k: 1 at full height) a building is also drawn in a little: it stays inside its far
  // box, which shows the same walls, and its roof's edge does not stand out of them on its way up or down
  p.xz-=clamp(p.xz,-${NEAR_DRAWN_IN_M.toFixed(1)},${NEAR_DRAWN_IN_M.toFixed(1)})*(1.0-smoothstep(0.90,0.98,k));
#endif
`;

/**
 * Vertex shader, after the colour: the roofs of the old town (s2 is a number per instance), the window
 * coordinates, and the building's own number (`seed`, 0..1) as the middle of one of SEEDS steps.
 */
export const TOWN_VERTEX_BODY = /* glsl */`
  vStyle=aStyle;
  vUv=aUv;
  vSeed=min(floor(seed*${SEEDS.toFixed(1)}),${(SEEDS - 1).toFixed(1)})+0.5;
#ifdef USE_INSTANCING
#ifdef TOWN
  if(aStyle>${(STYLE.roof - 0.5).toFixed(1)}&&aStyle<${(STYLE.roof + 0.5).toFixed(1)}){
    vec3 tile=mix(vec3(0.36,0.115,0.070),vec3(0.42,0.41,0.38),step(0.42,s2));   // terracotta, slate
    tile=mix(tile,vec3(0.105,0.110,0.130),step(0.66,s2));                        // tarred felt
    tile=mix(tile,vec3(0.24,0.105,0.062),step(0.82,s2));                         // rusty tin
    tile=mix(tile,vec3(0.080,0.190,0.130),step(0.93,s2));                        // green paint
    c*=tile;
  }
  // a building going under the horizon is pressed down (k): its windows stay where they are in the world and the
  // roof comes down over them, so they are the same windows its far box shows behind it
  if(aUv.x>-0.5)vUv.y=aUv.y*k-sunk;
#endif
#ifdef SKYLINE
  vec3 wide=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
  float up=position.y*k*wide.y-${FAR_FOOT_M.toFixed(1)};       // metres above the ground
  float lengthways=step(0.5,abs(normal.z));                    // 1: one of the two long walls
  if(grid>0.5){
    // the box stands for a block of flats: the block's own bays, numbered from the same corner of each wall as
    // scenery-geo.js numbers them (0 at the wall's left end, seen from outside)
    float baysEnd=mod(floor(grid/${GRID_END.toFixed(1)}),${(GRID_BLANK / GRID_END).toFixed(1)});
    float bays=mix(baysEnd,mod(grid,${GRID_END.toFixed(1)}),lengthways);
    float across=mix(-position.z*normal.x,position.x*normal.z,lengthways);
    vUv=vec2((across*0.5+0.5)*bays,up/${FLATS_STOREY_M.toFixed(1)});
    vStyle=mix(mix(${STYLE.flats.toFixed(1)},${STYLE.blank.toFixed(1)},step(${(GRID_BLANK - 0.5).toFixed(1)},mod(grid,${GRID_TAR.toFixed(1)}))),${STYLE.flats.toFixed(1)},lengthways);
    // a tarred roof where the building's own shape has just handed over; farther off, where a roof is a line a pixel
    // high, the wall's colour darkened, which does not speckle the skyline
    if(grid>${(GRID_TAR - 0.5).toFixed(1)}&&normal.y>0.5)c=mix(vec3(${TAR_ROOF.map(v => v.toFixed(3)).join(',')}),c,smoothstep(uFade.y,uFade.y*2.5,d));
  }else{
    // any other far box has no windows of its own: they are laid over it by its size
    vUv=vec2(mix(position.z*wide.z,position.x*wide.x,lengthways)/${FAR_BAY_M.toFixed(1)}+200.0,up/${FAR_STOREY_M.toFixed(1)});
  }
  // none on a roof, nor on what is slender both ways: a chimney, a dome, a mast
  if(normal.y>0.5||(min(wide.x,wide.z)<5.0&&max(wide.x,wide.z)<7.0))vUv=vec2(-1.0);
#endif
#endif
`;

/** Fragment shader, declarations. */
export const TOWN_FRAGMENT_HEAD = /* glsl */`
varying float vStyle;
flat varying float vSeed;
float inBox(vec2 w,vec4 b,vec2 fw){
  return smoothstep(b.x-fw.x,b.x+fw.x,w.x)*(1.0-smoothstep(b.y-fw.x,b.y+fw.x,w.x))*smoothstep(b.z-fw.y,b.z+fw.y,w.y)*(1.0-smoothstep(b.w-fw.y,b.w+fw.y,w.y));
}
vec3 pickOf5(float h,vec3 a,vec3 b,vec3 c,vec3 d,vec3 e){
  return h<0.2?a:h<0.4?b:h<0.6?c:h<0.8?d:e;
}
`;

/**
 * Fragment shader: the wall. Reads vUv, vStyle, vSeed (the building's number), uLook (y: the share of windows
 * lit by night, z: their light); writes base (the wall's colour), glow (light of its own), shine (glass, 0..1)
 * and gilt (gilding, 0..1). Everything melts into the wall's average where a window is smaller than a pixel.
 * Every random number comes from cellRand of whole numbers: the window's bay and storey (id), the building's
 * number (seed) and a salt, so all the pixels of one window get the same one.
 */
export const TOWN_FRAGMENT_BODY = /* glsl */`
  float gilt=0.0;
  float st=floor(vStyle+0.5);
  if(st>${(STYLE.gold - 0.5).toFixed(1)}){
    gilt=1.0;
  }else if(vUv.x>-0.5){
    vec2 fw=max(fwidth(vUv),vec2(0.0005));
    float melt=smoothstep(0.35,1.0,max(fw.x,fw.y));
    vec2 w=fract(vUv);
    vec2 id=floor(vUv);
    float seed=floor(vSeed);                                 // a whole number, 0 to SEEDS-1
    float h=cellRand(id,seed);                               // two numbers per window of this building
    float h2=cellRand(id,seed+${SEEDS.toFixed(1)});
    float bay=cellRand(vec2(id.x,0.0),seed+${(2 * SEEDS).toFixed(1)});       // a number per bay of this building
    float own=cellRand(vec2(0.0),seed+${(3 * SEEDS).toFixed(1)});            // two per building
    float own2=cellRand(vec2(1.0,0.0),seed+${(3 * SEEDS).toFixed(1)});
    float shift=mod(seed,5.0);
    float above=step(-0.5,id.y);                             // walls go on under the ground: nothing is drawn there
    float ground=above*step(id.y,0.5);
    vec4 box=vec4(0.24,0.76,0.30,0.78);                      // the window in its bay: from x, to x, from y, to y
    float share=0.25;                                        // how much of the wall is glass, for the far view
    float lights=1.0;                                        // lit windows, against the usual
    vec3 glass=vec3(0.030,0.040,0.055);
    float frame=0.0;                                         // a lighter surround
    vec3 frameCol=base*1.28+0.03;
    float paint=0.0;                                         // something painted: a door, a balcony front, a sign
    vec3 paintCol=vec3(0.1);
    float seam=0.0;
    float glassOn=1.0;
    if(st<0.5){
    }else if(st<1.5){
      // a village house: a few windows in white frames, a door, a dark plinth
      float has=step(0.36,bay);
      box=vec4(0.29,0.71,0.36,0.80);
      frame=inBox(w,vec4(0.23,0.77,0.30,0.86),fw)*has;
      frameCol=vec3(0.72,0.72,0.70);
      paint=inBox(w,vec4(0.30,0.70,-0.2,0.74),fw)*step(bay,0.13);
      paintCol=vec3(0.085,0.050,0.030);
      glassOn=has;
      base*=1.0-0.30*ground*(1.0-smoothstep(0.13,0.17,w.y));
      share=0.10;
      lights=1.7;
    }else if(st<2.5){
      // flats: panel seams, a balcony stack in every third bay with each balcony its owner's colour, doors below
      float bal=step(mod(id.x+shift,3.0),0.5)*(1.0-ground);
      float edge=min(min(w.x,1.0-w.x),min(w.y,1.0-w.y)*0.9);
      seam=(1.0-smoothstep(0.012,0.030,edge))*0.5;
      box=mix(vec4(0.22,0.78,0.34,0.80),vec4(0.09,0.91,0.42,0.88),bal);
      float front=inBox(w,vec4(0.05,0.95,0.03,0.42),fw)*bal;
      vec3 frontCol=pickOf5(h,vec3(0.26,0.27,0.27),vec3(0.50,0.50,0.48),vec3(0.11,0.22,0.34),vec3(0.085,0.045,0.025),base*0.85);
      float door=step(mod(id.x+shift+1.0,5.0),0.5)*ground;
      paint=max(front,inBox(w,vec4(0.28,0.72,-0.2,0.74),fw)*door);
      paintCol=mix(frontCol,vec3(0.030,0.026,0.024),door);
      glassOn=1.0-door;
      glass=mix(glass,vec3(0.060,0.075,0.085),bal*step(0.45,h2));      // a glazed-in balcony
      share=0.24;
    }else if(st<3.5){
      // the blind end of a block: only the seams between its panels
      float edge=min(min(w.x,1.0-w.x),min(w.y,1.0-w.y)*0.9);
      seam=(1.0-smoothstep(0.012,0.030,edge))*0.5;
      glassOn=0.0;
      share=0.0;
    }else if(st<4.5){
      // the old town: tall windows in stucco surrounds, a cornice at every floor, shops and gateways on the street
      float shop=ground*step(0.42,bay);
      float gate=ground*step(mod(id.x+shift,6.0),0.5);
      box=mix(vec4(0.31,0.69,0.17,0.75),vec4(0.10,0.90,0.07,0.70),shop);
      frame=inBox(w,vec4(0.24,0.76,0.11,0.82),fw)*(1.0-ground);
      base*=1.0+0.20*smoothstep(0.90,0.93,w.y)*above-0.16*ground;
      float sign=inBox(w,vec4(0.06,0.94,0.75,0.90),fw)*shop*(1.0-gate);
      paint=max(sign,inBox(w,vec4(0.16,0.84,-0.2,0.80),fw)*gate);
      paintCol=mix(pickOf5(h,vec3(0.035,0.13,0.070),vec3(0.20,0.030,0.035),vec3(0.030,0.060,0.17),vec3(0.42,0.38,0.27),vec3(0.10,0.10,0.10)),vec3(0.012),gate);
      glassOn=1.0-gate;
      share=0.20;
    }else if(st<5.5){
      // a shop: glass from end to end under a coloured sign
      box=vec4(0.04,0.96,0.10,0.60);
      paint=step(0.68,w.y)*(1.0-step(0.93,w.y));
      paintCol=pickOf5(own2,vec3(0.035,0.11,0.36),vec3(0.42,0.040,0.030),vec3(0.040,0.24,0.085),vec3(0.55,0.33,0.020),vec3(0.50,0.50,0.47));
      glow+=paintCol*0.35*NIGHT*paint*(1.0-melt);
      share=0.45;
      lights=3.2;
    }else if(st<6.5){
      // a works: a band of small panes high on the wall, a big door here and there
      box=vec4(0.05,0.95,0.52,0.86);
      glass=vec3(0.085,0.115,0.115)*(0.75+0.25*step(0.12,fract(w.x*7.0))*step(0.2,fract(w.y*8.8)));
      paint=inBox(w,vec4(0.18,0.82,-0.2,0.44),fw)*ground*step(mod(id.x+shift,4.0),0.5);
      paintCol=mix(vec3(0.050,0.075,0.10),vec3(0.16,0.070,0.040),step(0.5,h));
      share=0.28;
      lights=0.45;
    }else if(st<7.5){
      // garages: a steel door a bay, every one painted when its owner last had paint
      paint=inBox(w,vec4(0.10,0.90,-0.2,0.84),fw)*above;
      paintCol=pickOf5(h,vec3(0.17,0.060,0.032),vec3(0.050,0.11,0.075),vec3(0.085,0.11,0.15),vec3(0.075,0.045,0.028),vec3(0.26,0.26,0.25));
      glassOn=0.0;
      share=0.0;
    }else if(st<8.5){
      // a school, an office, a house of culture: wide windows with a post down the middle
      box=vec4(0.13,0.87,0.24,0.80);
      frame=inBox(w,vec4(0.47,0.53,0.24,0.80),fw);
      frameCol=vec3(0.62,0.62,0.60);
      share=0.34;
      lights=0.45;
    }else{
      // a church: narrow windows high in a white wall
      box=vec4(0.40,0.60,0.34,0.72);
      share=0.06;
      lights=0.7;
    }
    float win=inBox(w,box,fw)*glassOn*above;
    float detail=1.0-melt;
    base*=1.0-seam*detail*above;
    base=mix(base,frameCol,frame*(1.0-win)*detail*above);
    base=mix(base,paintCol,paint*detail*above);
    win=mix(win*(1.0-paint),share,melt);
    // some rooms have their curtains drawn
    glass=mix(glass,vec3(0.17,0.16,0.13),step(0.74,h2)*0.55);
    base=mix(base,glass,win);
    shine=win;
    // by night some windows have a light behind them: more in one building than in the next, warm, a few cold
    float litShare=clamp(uLook.y*lights*(0.5+1.2*own),0.0,0.95);
    float lit=mix(step(1.0-litShare,h),litShare,melt)*NIGHT*powerAt(vWorld.xz);
    vec3 lamp=mix(vec3(1.0,0.58,0.26),vec3(1.0,0.80,0.52),h2);
    lamp=mix(lamp,vec3(0.66,0.80,1.0),step(0.90,h2));
    glow+=lamp*lit*win*uLook.z*(0.45+0.55*cellRand(id,seed+${(4 * SEEDS).toFixed(1)}));
  }
`;

/** Fragment shader, with the light: what gilding adds. `R` is the mirrored view, `sunlit` the sun reaching it. */
export const TOWN_FRAGMENT_GILT = /* glsl */`
  col+=gilt*vec3(1.0,0.70,0.24)*(skyBase(R)*0.35+SUN_COL*sunlit*pow(max(dot(R,SUN_DIR),0.0),14.0)*1.6);
`;
