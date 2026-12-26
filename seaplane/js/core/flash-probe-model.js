'use strict';
/* js/core/flash-probe-model.js: finds a "flash" in a run of coarse pictures of the screen, pure logic (no DOM, no
   BABYLON, no sim; unit-tested in Node). Wired into the game by js/core/flash-probe.js, off by default.

   A flash is a part of the picture (or all of it) that turns white, turns into one flat colour, or gets much
   brighter or darker, within a moment, stays so for between one frame and FLASH.maxS seconds, and then goes back to
   what it was. White scenery (snow, a cloud, the sun's glitter) is told apart by its time profile: it comes in
   slowly, or it stays.

   The picture is a small grid of pixels (FLASH.cols x FLASH.rows). It is cut into FLASH.tilesX x FLASH.tilesY tiles;
   each tile is watched by itself, so a quarter of the screen that flashes counts as much as the whole screen. */

// The constants, with units. A function so that Node tests see them too (top-level const is not global there).
function defaultFlashConfig(){
  return {
    cols:24,rows:24,        // the grid the screen is read at
    tilesX:4,tilesY:4,      // tiles the grid is cut into
    whiteLevel:232,         // a pixel is near-white when its darkest channel is at least this (0..255)
    flatSpread:3,           // a tile is flat (one colour) when its luminance spread (standard deviation) is below this
    texturedSpread:5,       // ... and it had a picture before when its spread was at least this
    whiteJump:0.4,          // a tile's share of near-white pixels rises by this much: a jump
    lumJump:30,             // a tile that goes flat must also change its mean luminance by this much (0..255)
    brightJump:60,          // a tile's mean luminance changes by this much, whatever its picture: a jump
    minBrightTiles:3,       // ... which counts only when this many tiles did so together (fewer: spray, the sun's glitter)
    riseS:0.3,              // the jump is measured against the picture this long ago (it may build up over a few frames)
    maxS:1.5,               // a jump that lasts longer is scenery, not a flash
    backShare:0.4,          // back: the white share (or luminance) is within this share of the jump from where it was
    historyS:2,             // per tile, this much of the past is kept
    mergeS:0.3,             // tiles that go back within this time of each other are one flash
  };
}

// Luminance (0..255) of an sRGB pixel as it is stored.
function flashLuminance(r,g,b){return 0.2126*r+0.7152*g+0.0722*b;}

// One tile of the grid: share of near-white pixels, mean luminance, luminance spread.
function flashTileStats(rgba,cfg,tx,ty,out){
  const w=cfg.cols/cfg.tilesX,h=cfg.rows/cfg.tilesY;
  let white=0,sum=0,sumSq=0;
  for(let y=ty*h;y<(ty+1)*h;y++)for(let x=tx*w;x<(tx+1)*w;x++){
    const i=(y*cfg.cols+x)*4,r=rgba[i],g=rgba[i+1],b=rgba[i+2];
    if(Math.min(r,g,b)>=cfg.whiteLevel)white++;
    const l=flashLuminance(r,g,b);sum+=l;sumSq+=l*l;
  }
  const n=w*h,mean=sum/n;
  out.white=white/n;out.lum=mean;out.spread=Math.sqrt(Math.max(sumSq/n-mean*mean,0));
  return out;
}

// Every tile of a grid of RGBA bytes (cfg.cols x cfg.rows, row by row), into `tiles` (made by flashTiles()).
function flashGridStats(rgba,cfg,tiles){
  for(let ty=0;ty<cfg.tilesY;ty++)for(let tx=0;tx<cfg.tilesX;tx++)flashTileStats(rgba,cfg,tx,ty,tiles[ty*cfg.tilesX+tx]);
  return tiles;
}
function flashTiles(cfg){
  return Array.from({length:cfg.tilesX*cfg.tilesY},()=>({white:0,lum:0,spread:0}));
}

// The share of near-white pixels and the mean luminance of the whole grid, from its tiles.
function flashFrameStats(tiles){
  let white=0,lum=0;
  for(const t of tiles){white+=t.white;lum+=t.lum;}
  return {white:white/tiles.length,lum:lum/tiles.length};
}

function createFlashDetector(cfg){
  const n=cfg.tilesX*cfg.tilesY;
  return {
    cfg,
    tiles:Array.from({length:n},()=>({past:[],up:null})),
    open:null,   // tiles that went back a moment ago, waiting for the others of the same flash
    frames:0,
  };
}

// What a tile is compared with: its oldest sample of the last riseS seconds (a jump may take a few frames to
// build up), or its latest sample when the frames are further apart than that.
function flashReference(past,sinceT){
  for(const s of past)if(s.t>=sinceT)return s;
  return past.length?past[past.length-1]:null;
}

// Whether a tile has jumped away from `ref`: 'white' (far more near-white pixels), 'flat' (a picture turned into
// one colour of another brightness that is not white: a blank), 'bright' or 'dark' (much brighter or darker, e.g.
// water drawn as pale foam, or a frame that was not drawn) or null.
function flashJumpKind(cfg,ref,now){
  if(now.white-ref.white>=cfg.whiteJump)return 'white';
  const change=now.lum-ref.lum;
  const wentFlat=now.spread<cfg.flatSpread&&ref.spread>=cfg.texturedSpread&&now.white<0.5;
  if(wentFlat&&Math.abs(change)>=cfg.lumJump)return 'flat';
  if(Math.abs(change)>=cfg.brightJump)return change>0?'bright':'dark';
  return null;
}
// Which kind names a flash whose tiles jumped in different ways: the first of these that one of them has.
const FLASH_KINDS=['white','flat','bright','dark'];
function flashStrongerKind(a,b){return FLASH_KINDS.indexOf(b)<FLASH_KINDS.indexOf(a)?b:a;}

// Whether a tile that jumped is back to what it was before the jump.
function flashIsBack(cfg,up,now){
  if(up.kind==='white')return now.white-up.ref.white<=(up.peakWhite-up.ref.white)*cfg.backShare;
  const nearLum=Math.abs(now.lum-up.ref.lum)<=Math.abs(up.peakLum-up.ref.lum)*cfg.backShare;
  return nearLum&&now.spread>=up.ref.spread*0.5;
}

// One tile, one frame. Returns the finished flash of this tile ({kind, startT, endT, peakWhite}) or null.
function stepFlashTile(cfg,tile,t,now){
  const past=tile.past;
  let done=null;
  if(tile.up){
    const up=tile.up;
    if(flashIsBack(cfg,up,now)){done={kind:up.kind,startT:up.startT,endT:t,peakWhite:up.peakWhite};tile.up=null;}
    else if(t-up.startT>cfg.maxS)tile.up=null; // it stayed: scenery
    else{up.peakWhite=Math.max(up.peakWhite,now.white);if(Math.abs(now.lum-up.ref.lum)>Math.abs(up.peakLum-up.ref.lum))up.peakLum=now.lum;}
  }else{
    const ref=flashReference(past,t-cfg.riseS);
    const kind=ref?flashJumpKind(cfg,ref,now):null;
    if(kind)tile.up={kind,ref:{white:ref.white,lum:ref.lum,spread:ref.spread},startT:t,peakWhite:now.white,peakLum:now.lum};
  }
  // a tile that is up keeps its past as it was before the jump: the flash itself is not a calm moment
  if(!tile.up){past.push({t,white:now.white,lum:now.lum,spread:now.spread});while(past.length&&past[0].t<t-cfg.historyS)past.shift();}
  return done;
}

// Adds a tile's finished flash to the flash that is being put together.
function gatherFlash(detector,index,done){
  if(!detector.open)detector.open={kind:done.kind,startT:done.startT,endT:done.endT,peakWhite:0,tiles:[],starts:[]};
  const o=detector.open;
  o.startT=Math.min(o.startT,done.startT);o.endT=Math.max(o.endT,done.endT);
  o.peakWhite=Math.max(o.peakWhite,done.peakWhite);
  o.kind=flashStrongerKind(o.kind,done.kind);
  if(!o.tiles.includes(index)){o.tiles.push(index);o.starts.push(done.startT);}
}

// The most tiles of a flash that jumped together (within cfg.mergeS of each other).
function flashTilesTogether(cfg,starts){
  const sorted=starts.slice().sort((a,b)=>a-b);
  let most=0;
  for(let i=0,j=0;i<sorted.length;i++){
    while(sorted[i]-sorted[j]>cfg.mergeS)j++;
    most=Math.max(most,i-j+1);
  }
  return most;
}
// A flash of nothing but brighter or darker tiles, and few of them at a time, is scenery that moves (a plume of
// spray, a patch of the sun's glitter): not reported.
function flashTooSmall(cfg,flash){
  return (flash.kind==='bright'||flash.kind==='dark')&&flashTilesTogether(cfg,flash.starts)<cfg.minBrightTiles;
}

/* One frame: `t` its time (s, any clock that runs on), `tiles` its grid statistics (flashGridStats). Returns a
   finished flash or null: { kind 'white' | 'flat' | 'bright' | 'dark', startT, endT, durationS, peakWhite (the tiles' highest share of
   near-white), tiles (indices, row by row), share (of the screen's tiles) }. A flash is reported once every tile
   that took part has gone back, cfg.mergeS after the last of them. */
function flashDetectorStep(detector,t,tiles){
  const cfg=detector.cfg;
  detector.frames++;
  let anyUp=false;
  for(let i=0;i<detector.tiles.length;i++){
    const done=stepFlashTile(cfg,detector.tiles[i],t,tiles[i]);
    if(done)gatherFlash(detector,i,done);
    if(detector.tiles[i].up)anyUp=true;
  }
  const o=detector.open;
  if(!o||anyUp&&t-o.endT<=cfg.maxS||t-o.endT<cfg.mergeS)return null;
  detector.open=null;
  if(flashTooSmall(cfg,o))return null;
  o.tiles.sort((a,b)=>a-b);
  o.durationS=o.endT-o.startT;o.share=o.tiles.length/detector.tiles.length;delete o.starts;
  return o;
}

// "0110/1111/0110/0000": which tiles flashed, a row of the screen per group (top row first).
function flashTileMap(cfg,tiles){
  let text='';
  for(let ty=0;ty<cfg.tilesY;ty++){
    if(ty)text+='/';
    for(let tx=0;tx<cfg.tilesX;tx++)text+=tiles.includes(ty*cfg.tilesX+tx)?'1':'0';
  }
  return text;
}

// The line the player reads out: "12:04:31 white 0.4s 75% peak 96% [1111/1111/1111/0000] rung 2>3, bake".
function flashHitLine(cfg,hit,clockText,events){
  const head=clockText+' '+hit.kind+' '+hit.durationS.toFixed(1)+'s '+Math.round(hit.share*100)+'%'
    +' peak '+Math.round(hit.peakWhite*100)+'% ['+flashTileMap(cfg,hit.tiles)+']';
  return events&&events.length?head+' '+events.join(', '):head+' (no event)';
}

/* What changed between two frames, as short words. `before` and `now` are flat objects of numbers and strings (the
   probe's snapshot of the renderer and the game); `labels` says how each key is shown: 'delta' (a counter: "+3"),
   'change' ("a>b"). Keys that did not change give nothing. */
function flashEventsBetween(before,now,labels){
  const out=[];
  for(const key in labels){
    const a=before[key],b=now[key];
    if(a===b||a===undefined)continue;
    if(labels[key]==='delta'){if(b>a)out.push(key+' +'+(b-a));}
    else out.push(key+' '+a+'>'+b);
  }
  return out;
}

// Whether every number is finite; `values` is an array-like of numbers.
function allFinite(values){
  for(let i=0;i<values.length;i++)if(!Number.isFinite(values[i]))return false;
  return true;
}
