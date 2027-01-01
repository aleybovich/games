'use strict';
/* js/core/nav-map.js: Moving nav map: the panel, terrain tiles and drawing. Gestures: js/core/nav-map-input.js. */
/* ------------------------------ nav map ------------------------------- */
// Heading-up moving map. The camera (js/core/map-view-model.js) follows the aircraft until the pilot pans or zooms
// about a point off centre. The map is as wide and as high as the pilot made its panel (js/core/map-panel-model.js);
// its radius is the distance from the centre to the nearer edge. Terrain tiles come from the terrain worker at five
// levels of detail (16.7 m to 0.8 m per pixel) and are cached; task objects register markers as they are created.
// Nothing is allocated per redraw.
const MAP_VIEW_CFG=defaultMapViewConfig();
const MAP_PANEL_CFG=defaultMapPanelConfig();
const MAP_TILE_CACHE={coarse:280,fine:220,base:96}; // tiles kept: of the coarsest level (more for a map that shows more: mapCoarseCache), of all finer levels together (a fine tile is 64 kB), and of the base
// tiles a level may show: a share of what is kept (js/core/map-view-model.js mapTileLevelFor)
const MAP_TILE_BUDGET=MAP_VIEW_CFG.tileLevels.map((lv,i)=>(i?MAP_TILE_CACHE.fine:MAP_TILE_CACHE.coarse)*MAP_VIEW_CFG.tileBudgetShare);
const MAP_BASE_LEVEL=MAP_VIEW_CFG.tileLevels.length; // the base's tiles (MAP_VIEW_CFG.baseTile) are kept as one level more
const MAP_TILE_PENDING=4;              // tile requests in the worker at once
const MAP_TILE_MARGIN=1.2;             // tiles are fetched this far beyond the map's edges (1: none), ready for a turn or a pan
const MAP_LEVEL_MAX_PX=600;            // the detail level is chosen as if the canvas' shorter side were at most this many pixels
const MAP_SMOOTH_HIGH_MAX_PX=350e3;     // a canvas with more pixels than this smooths its tiles the plain way: half the drawing time of a large map
const MAP_CANVAS_MAX_PX=2.4e6;         // the canvas holds at most this many pixels: a larger map is drawn less fine (never under 1 per CSS px)
// the navigation target's colours by its kind: yellow, where the task sends the pilot; green (css/base.css --picked), a
// place the pilot picked on the map
const MAP_TARGET_COLOR='#fde74c';
const MAP_TARGET_COLORS={'':{solid:MAP_TARGET_COLOR,line:'rgba(253,231,76,0.8)',fill:'rgba(253,231,76,0.35)',label:'#fff6c2'},
  picked:{solid:'#4dff6e',line:'rgba(77,255,110,0.85)',fill:'rgba(77,255,110,0.35)',label:'#d9ffe0'}};
function mapTargetColors(){const t=MAP.target;return MAP_TARGET_COLORS[t&&t.kind||''];}
const MAP_FONT_FAMILY='"Barlow Condensed","Arial Narrow",sans-serif';
// the zoom saved by earlier versions: an index into these radii
const MAP_OLD_ZOOMS=[800,1600,3200,6400];
function storedMapRadius(){
  const r=lsGet('ff.mapr',null);if(typeof r==='number')return r;
  const z=lsGet('ff.mapz',null);if(typeof z==='number')return MAP_OLD_ZOOMS[clamp(z|0,0,3)];
  return MAP_VIEW_CFG.defaultRadiusM;
}
const MAP={tiles:new Map(),tileCount:MAP_VIEW_CFG.tileLevels.map(()=>0).concat(0),level:0,pending:new Map(),marks:[],on:lsGet('ff.map',true)!==false,big:false,busy:false,cv:$('nav-c'),
  cam:createMapCamera(MAP_VIEW_CFG,storedMapRadius()),target:null,drawQueued:false,recentreShown:false,cornerPx:0};
MAP.g=MAP.cv.getContext('2d');
SIM.on('map:target',t=>{MAP.target=t;});
// a reset puts the aircraft somewhere else: the map goes with it at once
SIM.on('reset',()=>{recentreMapCamera(MAP.cam,0,false);});

/* ---- tiles ---- */
// a small integer (no string, no heap number per look-up): 3 bits of level, 13 bits each of tx and tz (+-4096 tiles)
function mapTileKey(level,tx,tz){return (level<<26)|(((tx+4096)&8191)<<13)|((tz+4096)&8191);}
// A level's tiles: side in metres and in pixels (the base is the level after the map's own).
function mapLevelCfg(level){return level===MAP_BASE_LEVEL?MAP_VIEW_CFG.baseTile:MAP_VIEW_CFG.tileLevels[level];}
function mapLevelOfSize(sizeM){
  if(sizeM===MAP_VIEW_CFG.baseTile.sizeM)return MAP_BASE_LEVEL;
  const L=MAP_VIEW_CFG.tileLevels;for(let i=0;i<L.length;i++)if(L[i].sizeM===sizeM)return i;return 0;
}
// The cache a level's tiles are kept in: 0 the coarsest level's, 1 the finer levels' (together), 2 the base's.
function mapTilePool(level){return level===MAP_BASE_LEVEL?2:level>0?1:0;}
function mapPoolCache(pool){return pool===2?MAP_TILE_CACHE.base:pool===1?MAP_TILE_CACHE.fine:mapCoarseCache();}
function onMapTile(d){
  const level=mapLevelOfSize(d.T||MAP_VIEW_CFG.tileLevels[0].sizeM),R=mapLevelCfg(level).px,k=mapTileKey(level,d.tx,d.tz);
  MAP.pending.delete(k);
  const c=document.createElement('canvas');c.width=c.height=R;c.getContext('2d').putImageData(new ImageData(d.px,R,R),0,0);
  if(!MAP.tiles.has(k))MAP.tileCount[level]++;
  MAP.tiles.set(k,{c,tx:d.tx,tz:d.tz,level});
  const pool=mapTilePool(level);
  if(mapTilesKept(pool)>mapPoolCache(pool))evictMapTiles(pool);
  // the next tiles are asked for as soon as these are in, not at the HUD's next redraw: a wide map fills as fast
  // as the worker makes its tiles
  if(MAP.pending.size===0)requestMapDraw();
}
// How many tiles of the coarsest level are kept: what the map shows now and a reserve (a tall or a wide large map
// at the widest zoom shows up to 300; with 280 kept, the tiles at its ends would be dropped and made again for ever).
function mapCoarseCache(){
  const v=mapView,k=MAP_TILE_MARGIN/(v.scale||1);
  return mapTileCacheFor(mapTileCount(v.width*k,v.height*k,MAP_VIEW_CFG.tileLevels[0].sizeM),MAP_TILE_CACHE.coarse,MAP_VIEW_CFG.tileKeepShare);
}
// How many tiles a cache holds now.
function mapTilesKept(pool){
  let n=0;for(let i=0;i<MAP.tileCount.length;i++)if(mapTilePool(i)===pool)n+=MAP.tileCount[i];return n;
}
// Drops a quarter of a cache's tiles: first those of a level the map does not draw now, then the farthest from the
// map centre (only when a tile arrives, never per redraw).
function evictMapTiles(pool){
  const cx=MAP.cam.cx,cz=MAP.cam.cz,list=[];
  for(const [k,t] of MAP.tiles){
    if(mapTilePool(t.level)!==pool)continue;
    const T=mapLevelCfg(t.level).sizeM;
    list.push([k,Math.hypot((t.tx+0.5)*T-cx,(t.tz+0.5)*T-cz)+(pool!==1||t.level===MAP.level?0:1e9),t.level]);
  }
  list.sort((a,b)=>b[1]-a[1]);
  const drop=Math.ceil(list.length/4);
  for(let i=0;i<drop;i++){MAP.tiles.delete(list[i][0]);MAP.tileCount[list[i][2]]--;}
}
function mapTileReq(level,tx,tz){
  const k=mapTileKey(level,tx,tz),lv=mapLevelCfg(level);
  if(MAP.tiles.has(k)||MAP.pending.has(k))return;
  if(worker){if(MAP.pending.size>=MAP_TILE_PENDING)return;MAP.pending.set(k,1);worker.postMessage({map:1,tx,tz,T:lv.sizeM,R:lv.px});}
  else if(!MAP.busy){MAP.busy=true;MAP.pending.clear();onMapTile({tx,tz,T:lv.sizeM,px:buildMapTile(tx,tz,lv.sizeM,lv.px)});}
}
// Missing tiles found while drawing, as candidates for the next requests (preallocated, nearest are asked for first).
const MAP_WANT={n:0,max:160,level:new Int8Array(160),tx:new Int32Array(160),tz:new Int32Array(160),d:new Float64Array(160)};
function wantMapTile(level,tx,tz,d){
  const w=MAP_WANT;if(w.n>=w.max)return;
  w.level[w.n]=level;w.tx[w.n]=tx;w.tz[w.n]=tz;w.d[w.n]=d;w.n++;
}
// The order tiles are asked for: the base first (it covers the whole map at once), then the coarsest level, then
// the finer ones; in a level the nearest first.
function mapWantRank(i){const w=MAP_WANT,level=w.level[i];return w.d[i]+(level===MAP_BASE_LEVEL?0:level+1)*1e9;}
function requestWantedMapTiles(){
  const w=MAP_WANT;
  for(let asked=0;asked<MAP_TILE_PENDING&&w.n>0;asked++){
    let best=0;
    for(let i=1;i<w.n;i++)if(mapWantRank(i)<mapWantRank(best))best=i;
    mapTileReq(w.level[best],w.tx[best],w.tz[best]);
    w.n--;w.level[best]=w.level[w.n];w.tx[best]=w.tx[w.n];w.tz[best]=w.tz[w.n];w.d[best]=w.d[w.n];
  }
  w.n=0;
}
// Draws the tiles of one level that the map shows, whatever its shape and rotation, and those within the margin
// around it (the context is in world metres); returns how many are missing.
function drawMapTileLevel(g,level,draw){
  const T=mapLevelCfg(level).sizeM,cx=MAP.cam.cx,cz=MAP.cam.cz,v=mapView;
  const halfW=v.width/(2*v.scale)*MAP_TILE_MARGIN,halfH=v.height/(2*v.scale)*MAP_TILE_MARGIN;
  // the box around the turned map, in world metres
  const ex=Math.abs(v.cosH)*halfW+Math.abs(v.sinH)*halfH,ez=Math.abs(v.sinH)*halfW+Math.abs(v.cosH)*halfH;
  const x0=Math.floor((cx-ex)/T),x1=Math.floor((cx+ex)/T),z0=Math.floor((cz-ez)/T),z1=Math.floor((cz+ez)/T);
  let missing=0;
  for(let tz=z0;tz<=z1;tz++)for(let tx=x0;tx<=x1;tx++){
    if(!mapTileShows(tx,tz,T,cx,cz,v.cosH,v.sinH,halfW,halfH))continue;
    const t=MAP.tiles.get(mapTileKey(level,tx,tz));
    if(t){if(draw)g.drawImage(t.c,tx*T,tz*T,T*1.012,T*1.012);continue;}
    missing++;
    if(draw)wantMapTile(level,tx,tz,Math.hypot((tx+0.5)*T-cx,(tz+0.5)*T-cz));
  }
  return missing;
}
// The level of detail to draw: by the metres a pixel shows, and coarser when the map would show more tiles than are kept.
function mapDrawLevel(){
  const v=mapView,k=MAP_TILE_MARGIN/v.scale;
  return mapTileLevelFor(MAP_VIEW_CFG.tileLevels,2*v.radiusM/Math.min(v.size,MAP_LEVEL_MAX_PX),MAP_VIEW_CFG.maxUpscale,v.width*k,v.height*k,MAP_TILE_BUDGET);
}
/* Each level is drawn over the next coarser one until all its tiles are in: the base under the coarsest level, the
   coarsest under a finer one. So a map of any size and zoom shows terrain everywhere half a second after it opens
   (the base: 35 tiles at most), and sharpens from its middle outward. */
function drawMapTerrain(g){
  const cam=MAP.cam,k=mapView.scale,level=MAP.level=mapDrawLevel();
  g.save();g.translate(mapView.width/2,mapView.height/2);g.rotate(-cam.rot);g.scale(k,k);g.translate(-cam.cx,-cam.cz);
  g.imageSmoothingEnabled=true;g.imageSmoothingQuality=mapView.width*mapView.height>MAP_SMOOTH_HIGH_MAX_PX?'low':'high';
  const coarse=level===0||drawMapTileLevel(g,level,false)>0;
  if(coarse&&drawMapTileLevel(g,0,false)>0)drawMapTileLevel(g,MAP_BASE_LEVEL,true);
  if(coarse)drawMapTileLevel(g,0,true);
  if(level>0)drawMapTileLevel(g,level,true);
  g.restore();
  requestWantedMapTiles();
}

/* ---- the panel ---- */
function setMap(on){MAP.on=!!on;lsSet('ff.map',MAP.on);$('nav').hidden=!MAP.on;MAP.vk='';$('b-map').setAttribute('aria-pressed',String(MAP.on));$('hud').classList.toggle('map-on',MAP.on);if(MAP.on){placeNav();drawMap();}}
function saveMapRadius(){lsSet('ff.mapr',Math.round(MAP.cam.radiusM*10)/10);}
// Sets the map radius (m, centre to edge), keeping the centre; clamped to the zoom range.
function setMapRadius(radiusM){if(!setMapCameraRadius(MAP.cam,MAP_VIEW_CFG,radiusM))return;saveMapRadius();requestMapDraw();}
// The - and + buttons and keys: d = +1 one step out (twice the radius), -1 one step in.
function zoomMap(d){setMapRadius(MAP.cam.radiusM*Math.pow(MAP_VIEW_CFG.buttonZoomFactor,d));}
// Back to following the aircraft (the re-centre button).
function recentreMap(){recentreMapCamera(MAP.cam,performance.now(),true);requestMapDraw();}
// Redraws the map on the next animation frame (gestures, the glide back), besides the HUD's own redraws.
function requestMapDraw(){
  if(MAP.drawQueued||!MAP.on)return;
  MAP.drawQueued=true;
  requestAnimationFrame(()=>{MAP.drawQueued=false;if(MAP.on)drawMap();});
}
// The panel's place is stored as a fraction of the free space, so it survives rotation and resizing; the size of the
// map as the pilot dragged it, one for the screen held upright and one for sideways (js/core/map-panel-model.js).
// Neither is part of the progress: they stay on the device.
MAP.pos=lsGet('ff.mappos',null);
MAP.sizes=lsGet('ff.mapsize',null);
const NAV_PANEL=$('nav'),NAV_BODY=NAV_PANEL.querySelector('.nav-m');
const NAV_BOX={l:0,t:0,r:0,b:0},NAV_FIT={l:0,t:0,r:0,b:0};
// The safe area's insets (the notch, the home bar): read from an element whose padding is env(safe-area-inset-*).
const NAV_SAFE_PROBE=document.body.appendChild(Object.assign(document.createElement('i'),{className:'safe-probe'}));
function navSafeInsets(){
  const s=getComputedStyle(NAV_SAFE_PROBE),px=v=>parseFloat(v)||0;
  return {top:px(s.paddingTop),right:px(s.paddingRight),bottom:px(s.paddingBottom),left:px(s.paddingLeft)};
}
function navBounds(){return mapPanelBounds(innerWidth,innerHeight,navSafeInsets(),MAP_PANEL_CFG);}
// The panel's frame: its width and height less the map's (padding, borders, the title bar).
function navChrome(){
  const r=NAV_PANEL.getBoundingClientRect();
  return {w:r.width-NAV_BODY.clientWidth,h:r.height-NAV_BODY.clientHeight};
}
// The narrowest panel its title bar fits in: the bar's parts side by side, and the frame around the bar. The
// buttons of the pilot's other aircraft (js/core/map-shortcuts.js) do not count: with no room in the bar they take a
// row of their own under it.
function navBarWidth(){
  const bar=$('nav-h'),cs=getComputedStyle(bar),gap=parseFloat(cs.columnGap)||0;
  let w=(parseFloat(cs.paddingLeft)||0)+(parseFloat(cs.paddingRight)||0)-gap;
  for(let i=0;i<bar.children.length;i++)if(bar.children[i]!==NAV_SC.el)w+=bar.children[i].getBoundingClientRect().width+gap;
  return Math.ceil(w+NAV_PANEL.getBoundingClientRect().width-bar.getBoundingClientRect().width);
}
function navMin(chrome){return mapPanelMin(chrome.w,chrome.h,navBarWidth(),MAP_PANEL_CFG);}
function navBox(out){const r=NAV_PANEL.getBoundingClientRect();out.l=r.left;out.t=r.top;out.r=r.right;out.b=r.bottom;return out;}
const navViewKey=()=>innerWidth+'x'+innerHeight+(MAP.big?'L':'');
/* The chase's lines under the map (js/core/map-chase.js) or a picked place's (js/core/map-places.js), and the row of
   the other aircraft's buttons over it
   (js/core/map-shortcuts.js, when the title bar has no room for them) are part of the panel's frame: the panel is
   taller by them. Not on a low screen (a phone held sideways, the style sheet's max-height: 430px): there the panel
   must not grow down over the flaps, so the map, at its default size or the pilot's own, gives them their height:
   this many CSS px (0 when neither shows or the screen is higher). */
const NAV_LOW_SCREEN=matchMedia('(max-height:430px)'),NAV_ROWS=[$('nav-ch'),$('nav-pl')];
function navRowCut(){
  if(!NAV_LOW_SCREEN.matches)return 0;
  const gap=parseFloat(getComputedStyle(NAV_PANEL).rowGap)||0;
  let lines=0;
  for(let i=0;i<NAV_ROWS.length;i++){const h=NAV_ROWS[i].offsetHeight;if(h)lines+=h+gap;} // (0 px: not shown)
  return lines+navShortcutRowHeight();
}
// The map itself w x h CSS px; without them, as large as the style sheet makes it (the default).
function setNavMapSize(w,h){
  const s=NAV_PANEL.style;
  if(!(w>0&&h>0)){s.removeProperty('--mw');s.removeProperty('--mh');return;}
  s.setProperty('--mw',Math.round(w)+'px');s.setProperty('--mh',Math.round(h)+'px');
}
function setNavCorner(left,top){NAV_PANEL.style.right='auto';NAV_PANEL.style.left=left+'px';NAV_PANEL.style.top=top+'px';}
function dockNav(){NAV_PANEL.style.left=NAV_PANEL.style.top=NAV_PANEL.style.right='';}
// The whole panel at this box.
function setNavBox(box,chrome){
  setNavMapSize(box.r-box.l-chrome.w,box.b-box.t-chrome.h);
  setNavCorner(box.l,box.t);
}
// The panel in its corner (the style sheet's place) with a size of the pilot's: made smaller where it would leave the
// screen. -> true when it was made smaller.
function fitDockedNav(bounds,chrome){
  const box=navBox(NAV_BOX),fit=fitDockedMapPanel(box,bounds,navMin(chrome),NAV_FIT);
  if(fit.l===box.l&&fit.b===box.b)return false;
  setNavMapSize(fit.r-fit.l-chrome.w,fit.b-fit.t-chrome.h);
  return true;
}
// The panel where it was dragged (a share of the free space), made smaller where the screen is. -> true when it was.
function placeMovedNav(bounds,chrome){
  const box=navBox(NAV_BOX),w=box.r-box.l,h=box.b-box.t;
  const fit=fitMapPanel(box,bounds,navMin(chrome),NAV_FIT),fw=fit.r-fit.l,fh=fit.b-fit.t,cut=fw!==w||fh!==h;
  if(cut)setNavMapSize(fw-chrome.w,fh-chrome.h);
  const freeW=Math.max(0,bounds.r-bounds.l-fw),freeH=Math.max(0,bounds.b-bounds.t-fh);
  setNavCorner(bounds.l+clamp(MAP.pos.fx,0,1)*freeW,bounds.t+clamp(MAP.pos.fy,0,1)*freeH);
  return cut;
}
/* The frame's height is not fixed: the chase's lines wrap by the panel's width, so a panel made wider or narrower has
   a lower or higher frame. Whatever sets the map's size by the frame therefore measures the frame again after it
   (once: the lines' height depends on the width only, and that is set by then). */
// The large map: the panel fills the bounds.
function fillNav(bounds){
  const chrome=navChrome();
  setNavBox(bounds,chrome);
  fitNavShortcuts();
  const now=navChrome();
  if(now.h!==chrome.h)setNavBox(bounds,now);
}
// The map at the pilot's own size (none: the style sheet's default), less what the chase's lines take on a low screen.
function setOwnNavSize(size){
  setNavMapSize(size&&size.w,size&&size.h);
  fitNavShortcuts(); // by the width as it is now: in the bar, or a row of their own
  const cut=navRowCut(); // read after the width is set: the lines wrap by it
  if(!cut)return;
  const high=Math.max(MAP_PANEL_CFG.minMapPx,NAV_BODY.clientHeight-cut);
  NAV_PANEL.style.setProperty('--mh',Math.round(high)+'px');
}
// The panel on the screen where it stands: cut down to what fits (again when the cut changed the frame's height).
function fitNav(bounds,moved){
  const fit=moved?placeMovedNav:fitDockedNav;
  if(fit(bounds,navChrome()))fit(bounds,navChrome());
}
// Puts the panel in its place at its size, on the screen as it is now: after it was shown, moved, resized, enlarged,
// and after the screen turned or changed its size. The large map fills the safe area; else the size is the pilot's
// for this way of holding the screen (or the default), cut down to what fits, so the title bar's buttons always show.
function placeNav(){
  if(!MAP.on||!NAV_PANEL.getBoundingClientRect().width)return; // not on screen: nothing to measure; placed when it shows
  MAP.vk=navViewKey();
  placeNavOnce();
  // a panel cut down to the screen may have no room in its bar for the other aircraft's buttons any more: with
  // them in their row the frame is higher, and the panel is fitted once more
  if(fitNavShortcuts())placeNavOnce();
}
function placeNavOnce(){
  const bounds=navBounds();
  if(MAP.big){fillNav(bounds);return;}
  const size=storedMapSize(MAP.sizes,mapPanelOrientation(innerWidth,innerHeight),MAP_PANEL_CFG);
  setOwnNavSize(size);
  if(MAP.pos&&typeof MAP.pos.fx==='number'){fitNav(bounds,true);return;}
  dockNav();
  if(size)fitNav(bounds,false);
}
// The share of the free space at which a panel of this box stands (what is stored as its place).
function navPosOf(box,bounds){
  const freeW=Math.max(1,bounds.r-bounds.l-(box.r-box.l)),freeH=Math.max(1,bounds.b-bounds.t-(box.b-box.t));
  return {fx:clamp((box.l-bounds.l)/freeW,0,1),fy:clamp((box.t-bounds.t)/freeH,0,1)};
}
// Puts the panel's top-left corner at (left, top) CSS px, kept on screen.
function moveNavTo(left,top){
  const box=navBox(NAV_BOX),w=box.r-box.l,h=box.b-box.t;
  box.l=left;box.t=top;box.r=left+w;box.b=top+h;
  MAP.pos=navPosOf(box,navBounds());placeNav();
}
function showRecentre(on){
  if(on===MAP.recentreShown)return;
  const rc=$('nav-rc');
  MAP.recentreShown=on;rc.hidden=!on;
  MAP.cornerPx=on?rc.offsetLeft+rc.offsetWidth:0; // (the rim discs keep clear of it: map-chase.js)
}

/* ---- drawing ---- */
const MAP_COL={red:'#e8482c',yellow:'#f5c02e',white:'#f2f2ee'};
// What feature layers (sim.map.addLayer) get besides the 2D context; refreshed on every redraw.
const mapView={
  width:0,height:0, // the canvas in canvas pixels (the map is as wide and high as the pilot made its panel)
  size:0,       // the shorter of the two: the radius is measured along it
  unit:1,       // canvas pixels per CSS pixel: multiply line widths and marker sizes by this
  scale:1,      // canvas pixels per metre
  radiusM:0,    // world distance from the centre to the nearer edge of the map
  centerX:0,centerZ:0, // world position at the centre (the aircraft, unless the pilot has panned the map)
  headingRad:0, // the heading that points up: the aircraft's heading while the map follows it
  cosH:1,sinH:0,
  following:true, // the map is centred on the aircraft and turns with it
  planeX:0,planeY:0, // where the aircraft is on the canvas (it may be off the map when panned)
  // world x,z -> [px,py] in canvas pixels; pass an array to reuse it
  project(wx,wz,out){
    const q=out||[0,0],dx=wx-this.centerX,dz=wz-this.centerZ;
    q[0]=this.width/2+this.scale*(dx*this.cosH+dz*this.sinH);q[1]=this.height/2+this.scale*(-dx*this.sinH+dz*this.cosH);
    return q;
  },
  // is the projected point on the map, at least margin canvas pixels from its edge?
  inside(q,margin){const m=margin||0;return q[0]>m&&q[0]<this.width-m&&q[1]>m&&q[1]<this.height-m;},
  // font size in canvas pixels for map text that is px CSS pixels at Small (follows the Text size setting)
  fontPx(px){return SIM.ui.textPx(px)*this.unit;}
};
const mapProject=(wx,wz,out)=>mapView.project(wx,wz,out);
const mapInside=(q,m)=>mapView.inside(q,m);
// scratch points, reused on every redraw
const MAP_Q=[0,0],MAP_Q2=[0,0],MAP_SEG=[0,0,0,0];
function setMapView(W,H,u){
  const cam=MAP.cam,S=Math.min(W,H);
  mapView.width=W;mapView.height=H;mapView.size=S;mapView.unit=u;mapView.scale=S/(2*cam.radiusM);mapView.radiusM=cam.radiusM;
  mapView.centerX=cam.cx;mapView.centerZ=cam.cz;mapView.headingRad=cam.rot;mapView.cosH=Math.cos(cam.rot);mapView.sinH=Math.sin(cam.rot);
  mapView.following=cam.follow&&cam.easeStartMs<0;
  mapView.project(st.pos.x,st.pos.z,MAP_Q);mapView.planeX=MAP_Q[0];mapView.planeY=MAP_Q[1];
}
// Fonts by size, rebuilt only when the canvas pixel ratio or the Text size setting changes (sim.ui.textPx).
const MAP_FONTS={unit:-1,tx:-1,small:'',label:'',north:'',info:''};
function mapFonts(u){
  const tx=SIM.ui.textPx(0);
  if(MAP_FONTS.unit===u&&MAP_FONTS.tx===tx)return MAP_FONTS;
  MAP_FONTS.unit=u;MAP_FONTS.tx=tx;const f=px=>SIM.ui.textPx(px)*u;
  MAP_FONTS.small=`600 ${f(10)}px ${MAP_FONT_FAMILY}`;MAP_FONTS.label=`700 ${f(10)}px ${MAP_FONT_FAMILY}`;
  MAP_FONTS.north=`700 ${f(12)}px ${MAP_FONT_FAMILY}`;MAP_FONTS.info=`700 ${f(11)}px ${MAP_FONT_FAMILY}`;
  return MAP_FONTS;
}
// Range ring around the aircraft at a round distance.
const MAP_RING={m:0,text:''};
const MAP_DASH_RING=[0,0],MAP_DASH_COURSE=[0,0],MAP_NO_DASH=[];
function drawMapRing(g,u){
  const ringM=mapRingM(mapView.radiusM,MAP_VIEW_CFG);
  if(ringM!==MAP_RING.m){MAP_RING.m=ringM;MAP_RING.text=formatMapMetres(ringM);}
  const r=ringM*mapView.scale,x=mapView.planeX,y=mapView.planeY;
  if(x+r<0||x-r>mapView.width||y+r<0||y-r>mapView.height)return;
  MAP_DASH_RING[0]=3*u;MAP_DASH_RING[1]=4*u;
  g.strokeStyle='rgba(238,244,246,0.30)';g.lineWidth=u;g.setLineDash(MAP_DASH_RING);g.beginPath();g.arc(x,y,r,0,6.2832);g.stroke();g.setLineDash(MAP_NO_DASH);
  g.font=mapFonts(u).small;g.textAlign='left';g.textBaseline='middle';
  g.fillStyle='rgba(238,244,246,0.62)';g.fillText(MAP_RING.text,x+r*0.72+3*u,y+r*0.72+5*u);
}
// Shoreline cabins of the loaded chunks: a small square on the cabin and a tick along its dock; zoomed in far
// enough, the cabin, its walk and dock head at their real size (cabin 6 x 5 m; walk and head as drawn in 3D,
// js/core/dock-model.js: walk 1.8 m wide, head 9.6 x 3 m).
const MAP_CABIN_HALF_PX=2.5; // half the side of the square, in CSS pixels
const MAP_CABIN_SIZE={widthM:6,depthM:5,walkM:DOCK_CFG.deck.widthM,headWidthM:DOCK_CFG.head.widthM,headDepthM:DOCK_CFG.head.depthM};
const MAP_CABIN_A=[0,0],MAP_CABIN_B=[0,0];
// what the per-chunk callback needs (Map.forEach with one function made at load: no allocation per redraw)
const MAP_CABIN_PASS={g:null,project:null,inside:null,unit:1,scale:0,half:0,real:false};
// scale: canvas pixels per metre (optional: without it, always the small square)
function drawMapCabins(g,project,inside,unit,scale){
  const p=MAP_CABIN_PASS;
  p.g=g;p.project=project;p.inside=inside;p.unit=unit;p.scale=scale||0;p.half=MAP_CABIN_HALF_PX*unit;
  p.real=scale>0&&scale*MAP_CABIN_SIZE.depthM>2*p.half; // real size once it is larger than the square
  g.fillStyle='rgba(244,232,206,0.95)';
  g.strokeStyle='rgba(20,24,28,0.85)';
  g.lineWidth=unit;
  chunks.forEach(drawMapChunkCabin);
  p.g=p.project=p.inside=null;
}
function drawMapChunkCabin(rec){
  const p=MAP_CABIN_PASS,g=p.g,cabin=rec.cabin;
  if(!cabin)return;
  const q=p.project(cabin.x,cabin.z,MAP_CABIN_A);
  const dockEnd=p.project(cabin.dockX,cabin.dockZ,MAP_CABIN_B);
  if(!p.inside(q,0)&&!p.inside(dockEnd,0))return;
  if(cabin.kind==='boat'){drawMapBoat(g,cabin,q,p);return;}
  if(cabin.lots&&cabin.lots.length)drawMapLots(g,cabin,p);
  if(p.real){drawMapCabinReal(g,q,dockEnd,p.scale,p.unit);return;}
  g.beginPath();
  g.moveTo(q[0],q[1]);
  g.lineTo(dockEnd[0],dockEnd[1]);
  g.stroke();
  g.beginPath();
  g.rect(q[0]-p.half,q[1]-p.half,2*p.half,2*p.half);
  g.fill();
  g.stroke();
}
// The buildings of a settlement (a village, a lighthouse station, a camp, a station; js/core/cabin-sites.js): a
// small square on every lot, at its real size once that is larger.
function drawMapLots(g,cabin,p){
  const half=Math.max(p.half*0.6,p.scale*cabinSites.rule.lotHalfM*0.75);
  g.beginPath();
  for(const lot of cabin.lots){
    const at=p.project(lot.x,lot.z,MAP_CABIN_B);
    g.rect(at[0]-half,at[1]-half,2*half,2*half);
  }
  g.fill();
  g.stroke();
}
// An anchored fishing boat: a hull, pointed at the bow, at its real size once that is larger than the mark.
function drawMapBoat(g,cabin,q,p){
  const R=cabinSites.rule,length=Math.max(p.half*3.2,p.scale*R.boatLengthM),beam=Math.max(p.half*1.3,p.scale*R.boatBeamM);
  // the hull lies along the shore: across the way to the water
  const out=p.project(cabin.x+Math.cos(cabin.waterAngle)*10,cabin.z+Math.sin(cabin.waterAngle)*10,MAP_CABIN_B);
  g.save();g.translate(q[0],q[1]);g.rotate(Math.atan2(out[1]-q[1],out[0]-q[0])+Math.PI/2);
  g.beginPath();
  g.moveTo(length/2,0);g.lineTo(length*0.22,beam/2);g.lineTo(-length/2,beam*0.42);g.lineTo(-length/2,-beam*0.42);g.lineTo(length*0.22,-beam/2);
  g.closePath();g.fill();g.stroke();
  g.restore();
}
function drawMapCabinReal(g,q,dockEnd,scale,unit){
  const S=MAP_CABIN_SIZE,len=Math.hypot(dockEnd[0]-q[0],dockEnd[1]-q[1]);
  g.save();g.translate(q[0],q[1]);g.rotate(Math.atan2(dockEnd[1]-q[1],dockEnd[0]-q[0]));g.scale(scale,scale);
  const L=len/scale; // metres from the cabin centre to the dock end, along +x
  g.lineWidth=unit/scale;
  g.fillStyle='rgba(176,132,86,0.95)';
  g.beginPath();g.rect(S.depthM/2,-S.walkM/2,L-S.depthM/2,S.walkM);g.rect(L-S.headDepthM/2,-S.headWidthM/2,S.headDepthM,S.headWidthM);g.fill();g.stroke();
  g.fillStyle='rgba(244,232,206,0.95)';
  g.beginPath();g.rect(-S.depthM/2,-S.widthM/2,S.depthM,S.widthM);g.fill();g.stroke();
  g.restore();
}
// The home dock at its real size, once it is larger than a few pixels (js/core/home-site.js, dock-model.js): the
// pontoon beside the berth, the gangway and the pier to the platform on the shore.
function drawMapHomeDock(g,u){
  const H=DOCK_CFG.home,P=HOME_PLAN,scale=mapView.scale;
  if(scale*H.widthM<2*MAP_CABIN_HALF_PX*u)return;
  const q=mapView.project(START.x,START.z,MAP_Q);
  g.save();g.translate(q[0],q[1]);g.rotate(START.heading-mapView.headingRad);g.scale(scale,scale);
  g.lineWidth=u/scale;g.fillStyle='rgba(176,132,86,0.95)';g.strokeStyle='rgba(20,24,28,0.85)';
  g.beginPath();
  g.rect(H.innerXM-H.widthM,H.z0,H.widthM,H.z1-H.z0);
  if(P){
    const halfPier=DOCK_CFG.deck.widthM/2,halfWay=H.gangway.widthM/2;
    g.rect(P.pierX1,P.lineZ-halfWay,P.pontoonX0-P.pierX1,2*halfWay);
    g.rect(P.pierX0,P.lineZ-halfPier,P.pierX1-P.pierX0,2*halfPier);
    g.rect(P.platformX0,P.platformZ0,P.platformX1-P.platformX0,P.platformZ1-P.platformZ0);
  }
  g.fill();g.stroke();
  g.restore();
}
function drawMapHome(g,u){
  const q=mapView.project(START.x,START.z,MAP_Q);if(!mapView.inside(q,0))return;
  drawMapHomeDock(g,u);
  g.strokeStyle='rgba(111,224,255,0.95)';g.lineWidth=1.5*u;g.beginPath();g.arc(q[0],q[1],4.5*u,0,6.2832);g.stroke();
  g.beginPath();g.moveTo(q[0],q[1]-2.5*u);g.lineTo(q[0],q[1]+2.5*u);g.moveTo(q[0]-2.5*u,q[1]);g.lineTo(q[0]+2.5*u,q[1]);g.stroke();
}
function drawMapMark(g,m,q,u){
  g.lineWidth=u;g.strokeStyle='rgba(12,16,20,0.85)';
  if(m.k==='buoy'){g.fillStyle=MAP_COL[m.c]||MAP_COL.red;g.beginPath();g.arc(q[0],q[1],2.6*u,0,6.2832);g.fill();g.stroke();}
  else if(m.k==='dock'){g.fillStyle='#c9925a';g.beginPath();g.rect(q[0]-3.5*u,q[1]-3.5*u,7*u,7*u);g.fill();g.strokeStyle='#fff';g.stroke();}
  else if(m.k==='ring'){g.strokeStyle='#ff8a2a';g.lineWidth=1.6*u;g.beginPath();g.arc(q[0],q[1],3.4*u,0,6.2832);g.stroke();}
  else if(m.k==='gate'){g.fillStyle='#6fe0ff';g.beginPath();g.rect(q[0]-2.5*u,q[1]-2.5*u,5*u,5*u);g.fill();g.stroke();}
  else if(m.k==='fire'){if(m.f&&m.f.strength<0.02)return;const s=(4.5+Math.sin(SHADER_CLOCK.timeS*6)*0.8)*u;g.fillStyle='#ff6a1e';g.beginPath();g.moveTo(q[0],q[1]-s*1.2);g.lineTo(q[0]+s,q[1]+s*0.8);g.lineTo(q[0]-s,q[1]+s*0.8);g.closePath();g.fill();g.strokeStyle='#ffe08a';g.stroke();}
}
function drawMapMarks(g,u){
  for(let i=0;i<MAP.marks.length;i++){const m=MAP.marks[i];if(!m.o.parent||!m.o.visible)continue;
    const q=mapView.project(m.x,m.z,MAP_Q);if(mapView.inside(q,0))drawMapMark(g,m,q,u);}
}
// An arrow on the map's rim at (x, y) pointing along angle (rad, canvas: 0 = right).
function drawMapEdgeArrow(g,x,y,angle,size,fill){
  g.save();g.translate(x,y);g.rotate(angle+Math.PI/2);g.fillStyle=fill;g.strokeStyle='rgba(8,14,18,0.8)';
  g.beginPath();g.moveTo(0,-size*1.2);g.lineTo(size,size);g.lineTo(-size,size);g.closePath();g.fill();g.stroke();g.restore();
}
function drawMapCourse(g,x0,y0,x1,y1,u){
  MAP_DASH_COURSE[0]=5*u;MAP_DASH_COURSE[1]=3.5*u;
  g.lineCap='round';g.setLineDash(MAP_DASH_COURSE);
  g.strokeStyle='rgba(8,14,18,0.55)';g.lineWidth=3.6*u;g.beginPath();g.moveTo(x0,y0);g.lineTo(x1,y1);g.stroke();
  g.strokeStyle=mapTargetColors().line;g.lineWidth=2*u;g.stroke();g.setLineDash(MAP_NO_DASH);
}
// Hollow (no fill) while the target is behind terrain (js/core/target-sight.js).
function drawMapTargetDiamond(g,q,u){
  const C=mapTargetColors();
  g.save();g.translate(q[0],q[1]);g.rotate(Math.PI/4);
  g.fillStyle=C.fill;g.strokeStyle='rgba(8,14,18,0.8)';g.lineWidth=4*u;g.beginPath();g.rect(-4.5*u,-4.5*u,9*u,9*u);g.stroke();
  g.strokeStyle=C.solid;g.lineWidth=2*u;if(!targetHidden())g.fill();g.stroke();g.restore();
  g.fillStyle=C.solid;g.beginPath();g.arc(q[0],q[1],1.6*u,0,6.2832);g.fill();
}
// An arrow on the rim, mg canvas px in, toward q (a projected point off the map): where the line from the aircraft
// leaves the map, else (the aircraft off the map too) on the line from the map's centre.
function drawMapRimArrow(g,q,mg,size,fill){
  const W=mapView.width,H=mapView.height,ax=mapView.planeX,ay=mapView.planeY;
  if(clipMapSegmentBox(ax,ay,q[0],q[1],mg,mg,W-mg,H-mg,MAP_SEG))drawMapEdgeArrow(g,MAP_SEG[2],MAP_SEG[3],Math.atan2(q[1]-ay,q[0]-ax),size,fill);
  else{mapEdgePointBox(W/2,H/2,q[0],q[1],mg,mg,W-mg,H-mg,MAP_Q);drawMapEdgeArrow(g,MAP_Q[0],MAP_Q[1],Math.atan2(q[1]-H/2,q[0]-W/2),size,fill);}
}
// The navigation target: the course line from the aircraft, a diamond on it, or an arrow on the rim when it is off the map.
function drawMapTarget(g,u){
  const t=MAP.target;if(!t)return;
  const W=mapView.width,H=mapView.height,mg=10*u,ax=mapView.planeX,ay=mapView.planeY,q=mapView.project(t.x,t.z,MAP_Q2);
  if(clipMapSegmentBox(ax,ay,q[0],q[1],mg,mg,W-mg,H-mg,MAP_SEG))drawMapCourse(g,MAP_SEG[0],MAP_SEG[1],MAP_SEG[2],MAP_SEG[3],u);
  if(mapView.inside(q,mg))drawMapTargetDiamond(g,q,u);
  else drawMapRimArrow(g,q,mg,5.5*u,mapTargetColors().solid);
}
// The second mark (sim.map.setMark, the HUD's MARK2) off the map: an arrow on the rim in its colour, a little inside
// the target's so that both show when they lie the same way. On the map its feature draws it (a ring, 4.9).
const MAP_MARK2_COLOR={alert:'#ff5347',help:'#8fd8ff'};
function drawMapMark2(g,u){
  const m=MARK2.pos;if(!m)return;
  const mg=10*u,q=mapView.project(m.x,m.z,MAP_Q2);if(mapView.inside(q,mg))return;
  drawMapRimArrow(g,q,mg+9*u,5.5*u,MAP_MARK2_COLOR[m.kind]||MAP_MARK2_COLOR.alert);
}
// Label, bearing and distance of the target in the map's lower-left corner. The text is rebuilt only when it changes.
const MAP_INFO={label:null,brg:-1,step:-1,line:'',labelW:0,lineW:0,font:''};
function updateMapInfoText(g,t,u){
  const brg=Math.round(mapBearingDeg(st.pos.x,st.pos.z,t.x,t.z))%360,step=mapDistanceStep(Math.hypot(t.x-st.pos.x,t.z-st.pos.z));
  const font=mapFonts(u).info; // changes with the pixel ratio and the Text size setting
  if(brg===MAP_INFO.brg&&step===MAP_INFO.step&&t.label===MAP_INFO.label&&font===MAP_INFO.font)return;
  g.font=font;
  if(brg!==MAP_INFO.brg||step!==MAP_INFO.step||font!==MAP_INFO.font){MAP_INFO.line=formatMapBearing(brg)+'  '+formatMapDistance(step);MAP_INFO.lineW=g.measureText(MAP_INFO.line).width;}
  if(t.label!==MAP_INFO.label||font!==MAP_INFO.font)MAP_INFO.labelW=t.label?g.measureText(t.label).width:0;
  MAP_INFO.brg=brg;MAP_INFO.step=step;MAP_INFO.label=t.label;MAP_INFO.font=font;
}
function drawMapTargetInfo(g,t,u){
  updateMapInfoText(g,t,u);
  const W=mapView.width,H=mapView.height,pad=5*u,lh=SIM.ui.textPx(13)*u,lines=t.label?2:1,maxW=W*0.62*SIM.ui.textPx(11)/11;
  const hidden=targetHidden(),glyphW=hidden?MAP_SIGHT_GLYPH.w*u+5*u:0;
  const w=Math.min(maxW,Math.max(MAP_INFO.labelW,MAP_INFO.lineW+glyphW)+2*pad+10*u),h=lines*lh+pad*1.2,x=4*u,y=H-4*u-h;
  g.fillStyle='rgba(8,14,18,0.72)';g.beginPath();g.rect(x,y,w,h);g.fill();
  const C=mapTargetColors();g.fillStyle=C.solid;g.fillRect(x,y,2.5*u,h);
  g.font=mapFonts(u).info;g.textAlign='left';g.textBaseline='middle';
  g.save();g.beginPath();g.rect(x,y,w-2*u,h);g.clip();
  let ty=y+pad*0.6+lh/2;
  if(t.label){g.fillStyle=C.label;g.fillText(t.label,x+pad+3*u,ty);ty+=lh;}
  g.fillStyle='#ffffff';g.fillText(MAP_INFO.line,x+pad+3*u,ty);
  if(hidden)drawMapSightGlyph(g,x+pad+3*u+MAP_INFO.lineW+5*u,ty,u);
  g.restore();
}
// The "behind terrain" mountain after the bearing and distance: two peaks, as on the HUD.
const MAP_SIGHT_GLYPH={w:12,h:8,peaks:[[0,1],[0.34,0.22],[0.5,0.52],[0.68,0],[1,1]]};
function drawMapSightGlyph(g,x,y,u){
  const G=MAP_SIGHT_GLYPH,w=G.w*u,h=G.h*u,top=y-h/2;
  g.fillStyle=mapTargetColors().solid;g.beginPath();
  for(let i=0;i<G.peaks.length;i++){const p=G.peaks[i];if(i)g.lineTo(x+p[0]*w,top+p[1]*h);else g.moveTo(x+p[0]*w,top+p[1]*h);}
  g.closePath();g.fill();
}
// Compass letters on the rim, turned with the map: on the oval that touches the middle of each side.
const MAP_COMPASS=[['N',0],['E',Math.PI/2],['S',Math.PI],['W',Math.PI*1.5]];
function drawMapCompass(g,u){
  const W=mapView.width,H=mapView.height,rx=W/2-9*u,ry=H/2-9*u,f=mapFonts(u);g.textAlign='center';g.textBaseline='middle';
  for(let i=0;i<MAP_COMPASS.length;i++){const t=MAP_COMPASS[i][0],an=MAP_COMPASS[i][1]-mapView.headingRad,x=W/2+Math.sin(an)*rx,y=H/2-Math.cos(an)*ry,n=i===0;
    g.font=n?f.north:f.small;g.lineWidth=3*u;g.strokeStyle='rgba(8,14,18,0.7)';g.strokeText(t,x,y);g.fillStyle=n?'#ffb23e':'rgba(238,244,246,0.8)';g.fillText(t,x,y);}
}
function drawMapPlaneSymbol(g){
  g.beginPath();g.moveTo(0,-9);g.lineTo(1.7,-3.4);g.lineTo(9,-1.2);g.lineTo(9,1.2);g.lineTo(1.7,1.4);g.lineTo(1.2,6);g.lineTo(4,7.4);g.lineTo(4,8.8);g.lineTo(0,8.2);g.lineTo(-4,8.8);g.lineTo(-4,7.4);g.lineTo(-1.2,6);g.lineTo(-1.7,1.4);g.lineTo(-9,1.2);g.lineTo(-9,-1.2);g.lineTo(-1.7,-3.4);g.closePath();g.stroke();g.fill();
}
// The own aircraft, turned by its heading against the map's; an arrow on the rim when the map is panned away from it.
function drawMapAircraft(g,u){
  const W=mapView.width,H=mapView.height,x=mapView.planeX,y=mapView.planeY;
  if(x<-4*u||x>W+4*u||y<-4*u||y>H+4*u){mapEdgePointBox(W/2,H/2,x,y,7*u,7*u,W-7*u,H-7*u,MAP_Q);drawMapEdgeArrow(g,MAP_Q[0],MAP_Q[1],Math.atan2(y-H/2,x-W/2),5*u,'#ffffff');return;}
  g.save();g.translate(x,y);g.rotate(st.heading*D2R-mapView.headingRad);g.scale(u,u);g.fillStyle='#fff';g.strokeStyle='rgba(8,14,18,0.9)';g.lineWidth=1.4;g.lineJoin='round';
  drawMapPlaneSymbol(g);g.restore();
}
// The canvas as large as the map on screen (cw x ch CSS px) at the screen's pixel ratio (2 at most), so the map is
// sharp at any size; a map with more pixels than MAP_CANVAS_MAX_PX is drawn less fine. Returns canvas pixels per CSS pixel.
function mapCanvasSize(cv,cw,ch){
  const dpr=Math.min(window.devicePixelRatio||1,2),u=Math.max(1,Math.min(dpr,Math.sqrt(MAP_CANVAS_MAX_PX/(cw*ch))));
  const W=Math.round(cw*u),H=Math.round(ch*u);
  if(cv.width!==W)cv.width=W;
  if(cv.height!==H)cv.height=H;
  return u;
}
// A panel far from square has a widest zoom of its own (mapMaxRadiusFor): the radius is held to it.
function limitMapRadius(cw,ch){
  const max=mapMaxRadiusFor(MAP_VIEW_CFG,cw,ch);
  if(MAP.cam.radiusM>max)MAP.cam.radiusM=max;
}
// The map's shorter side on screen (CSS px): what a pan and a zoom are measured against (js/core/map-view-model.js).
function mapShortSidePx(){return Math.min(MAP.cv.clientWidth,MAP.cv.clientHeight);}
function drawMap(){
  const cv=MAP.cv,g=MAP.g;if(!cv.clientWidth||!cv.clientHeight)return;
  syncMapShortcuts(); // the other aircraft's buttons (they may change the panel's frame), and where the one the map tracks is now
  const cw=cv.clientWidth,ch=cv.clientHeight,u=mapCanvasSize(cv,cw,ch),W=cv.width,H=cv.height;
  if(updateMapCamera(MAP.cam,MAP_VIEW_CFG,st.pos.x,st.pos.z,st.heading*D2R,performance.now(),NAV_SC.x,NAV_SC.z))requestMapDraw();
  limitMapRadius(cw,ch);
  MAP.busy=false;
  setMapView(W,H,u);
  g.setTransform(1,0,0,1,0,0);g.clearRect(0,0,W,H);g.fillStyle='rgba(20,52,74,0.5)';g.fillRect(0,0,W,H);
  drawMapTerrain(g);
  drawMapRing(g,u);
  drawMapCabins(g,mapProject,mapInside,u,mapView.scale);
  drawMapHome(g,u);
  drawMapMarks(g,u);
  drawMapCompass(g,u); // under the features' layers: a compass letter never covers an aircraft's name
  SIM.map.drawLayers(g,mapView);
  drawMapPickedPlace(g,u); // the place picked by a tap: a ring (js/core/map-places.js)
  drawMapChase(g,u); // over the features' aircraft: the rim ticks and the chase's ring (js/core/map-chase.js)
  drawMapTarget(g,u);
  if(MAP.target)drawMapTargetInfo(g,MAP.target,u); // over the compass letters: a turned map puts one in that corner
  drawMapMark2(g,u); // over the target's box: survivors behind are at the foot of the map
  drawMapAircraft(g,u);
  showRecentre(!MAP.cam.follow);
}
setMap(MAP.on);
