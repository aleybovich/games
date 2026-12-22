'use strict';
/* js/core/map-shortcuts.js: the buttons in the nav map's title bar that centre the map on another aircraft of the
   pilot's (DOM). The aircraft come from the features (an entry of sim.map.addAircraft with `shortcut`: a Coast Air
   captain's; js/api/map-aircraft.js); the traffic has none. Each button shows the outline of its aircraft's model in
   the entry's colour and its tag (the whole name where there is room). A tap makes the map's camera track that
   aircraft (js/core/map-view-model.js trackMapCamera) until the pilot pans away, presses the button again or the
   re-centre button. The buttons stand in the title bar where it has room for them, else in a row of their own under
   it (js/core/map-shortcut-model.js mapShortcutFit); the row is part of the panel's frame (navChrome, navRowCut). */
const MAP_SHORTCUT_ICON_PX=16;
const NAV_SC={
  el:$('nav-sc'),bar:$('nav-h'),
  key:'',buttons:[],ids:[],state:[], // the buttons built, their aircraft, and what each shows (bits: MAP_SHORTCUT_BIT)
  fit:{row:false,full:false},row:false,full:false,shortPx:0,fullPx:0,textPx:-1,
  x:NaN,z:NaN, // where the aircraft the map tracks is now (not finite: it has no place now)
};
const MAP_SHORTCUT_BIT={tracked:1,chased:2,away:4};

/* ---- the buttons ---- */
function mapShortcutIcon(model){
  const S=MAP_SHORTCUT_ICON_PX,ns='http://www.w3.org/2000/svg';
  const svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
  svg.setAttribute('viewBox','0 0 '+S+' '+S);svg.setAttribute('aria-hidden','true');
  path.setAttribute('d',mapShortcutIconPath(SIM.map.aircraftOutline(model).points,S,1.5));
  svg.appendChild(path);
  return svg;
}
function mapShortcutText(className,text){
  const el=document.createElement('b');el.className=className;el.textContent=text;return el;
}
function buildMapShortcut(a){
  const b=document.createElement('button');
  b.className='nav-sb';b.type='button';b.dataset.id=a.id;
  if(a.color)b.style.setProperty('--c',a.color);
  b.append(mapShortcutIcon(a.model),mapShortcutText('s',a.tag),mapShortcutText('f',a.name||a.tag));
  return b;
}
// The width of all the buttons side by side with their tags, and with their whole names (read once per list and
// Text size: both layouts are measured).
function measureMapShortcuts(){
  const S=NAV_SC,gaps=(parseFloat(getComputedStyle(S.el).columnGap)||0)*Math.max(0,S.buttons.length-1);
  const width=()=>S.buttons.reduce((sum,b)=>sum+b.getBoundingClientRect().width,gaps);
  S.el.classList.remove('full');S.shortPx=Math.ceil(width());
  S.el.classList.add('full');S.fullPx=Math.ceil(width());
  S.el.classList.toggle('full',S.full);
  S.textPx=SIM.ui.textPx(0);
}
function rebuildMapShortcuts(list,key){
  const S=NAV_SC;
  S.key=key;S.buttons.length=S.ids.length=S.state.length=0;
  for(let i=0;i<list.length;i++){S.buttons.push(buildMapShortcut(list[i]));S.ids.push(list[i].id);S.state.push(-1);}
  S.el.replaceChildren(...S.buttons);
  S.el.hidden=!S.buttons.length;
  if(S.buttons.length)measureMapShortcuts();
  placeNav(); // the panel's frame may have a row more or less now
}

/* ---- where they stand ---- */
// The free width of the title bar beside its other parts (the grip and its four buttons).
function navBarFree(){
  const bar=NAV_SC.bar,cs=getComputedStyle(bar),gap=parseFloat(cs.columnGap)||0;
  let free=bar.clientWidth-(parseFloat(cs.paddingLeft)||0)-(parseFloat(cs.paddingRight)||0);
  for(let i=0;i<bar.children.length;i++){
    if(bar.children[i]!==NAV_SC.el)free-=bar.children[i].getBoundingClientRect().width+gap;
  }
  return free;
}
function setMapShortcutRow(row){
  const S=NAV_SC;
  S.row=row;NAV_PANEL.classList.toggle('scr',row);
  if(row)NAV_PANEL.insertBefore(S.el,NAV_BODY);
  else S.bar.insertBefore(S.el,$('nav-out'));
}
/* Puts the buttons where they fit at the panel's width as it is now: in the bar, or in their row. Called by
   placeNav whenever the panel's width is set. -> true when they changed place (the frame's height changed). */
function fitNavShortcuts(){
  const S=NAV_SC;
  if(!S.buttons.length){if(!S.row)return false;setMapShortcutRow(false);return true;}
  const fit=mapShortcutFit(navBarFree(),S.bar.clientWidth,S.shortPx,S.fullPx,S.fit),moved=fit.row!==S.row;
  if(moved)setMapShortcutRow(fit.row);
  if(fit.full!==S.full){S.full=fit.full;S.el.classList.toggle('full',fit.full);}
  return moved;
}
// The height the row of buttons adds to the panel's frame (0: none, or they are in the bar).
function navShortcutRowHeight(){
  if(!NAV_SC.row||NAV_SC.el.hidden)return 0;
  return NAV_SC.el.offsetHeight+(parseFloat(getComputedStyle(NAV_PANEL).rowGap)||0);
}

/* ---- what they show ---- */
function markMapShortcut(i,a,tracked,chased){
  const S=NAV_SC,B=MAP_SHORTCUT_BIT,on=a.id===tracked;
  const state=(on?B.tracked:0)|(a.id===chased?B.chased:0)|(a.placed?0:B.away);
  if(state===S.state[i])return;
  S.state[i]=state;
  const b=S.buttons[i],label=mapShortcutLabel(a,on);
  b.setAttribute('aria-pressed',String(on));b.setAttribute('aria-label',label);b.title=label;
  b.classList.toggle('ch',a.id===chased);b.classList.toggle('away',!a.placed);
}
/* Once per redraw, before the camera moves: the buttons are those of the aircraft that have one now (built again
   only when the list changes, measured again when the Text size does), each shows whether the map follows its
   aircraft and whether it is chased, and the place of the one the map tracks is read. When that aircraft has no
   button any more (the captain was taken off, the work is over) the map goes back to the pilot's own. */
function syncMapShortcuts(){
  const S=NAV_SC,list=SIM.map.aircraftShortcuts(),key=mapShortcutKey(list);
  if(key!==S.key)rebuildMapShortcuts(list,key);
  else if(S.buttons.length&&S.textPx!==SIM.ui.textPx(0)){measureMapShortcuts();placeNav();}
  const tracked=MAP.cam.track,chased=SIM.map.chasedId();
  let found=false;
  S.x=S.z=NaN;
  for(let i=0;i<list.length;i++){
    const a=list[i];
    markMapShortcut(i,a,tracked,chased);
    if(a.id!==tracked)continue;
    found=true;
    if(a.placed){S.x=a.x;S.z=a.z;}
  }
  if(tracked!=null&&!found)recentreMapCamera(MAP.cam,performance.now(),true);
}

/* ---- a tap ---- */
/* The button of aircraft `id`: the map goes to it and follows it, at a zoom that shows it in its surroundings (the
   radius is kept, like any zoom); on the one followed already, the map goes back to the pilot's own aircraft. */
function tapMapShortcut(id){
  if(mapShortcutTap(id,MAP.cam.track)==='home'){recentreMap();return;}
  const radiusM=trackMapCamera(MAP.cam,MAP_VIEW_CFG,id,performance.now());
  lsSet('ff.mapr',Math.round(radiusM*10)/10);
  requestMapDraw();
}
NAV_SC.el.addEventListener('click',e=>{
  const b=e.target.closest&&e.target.closest('.nav-sb');
  if(b)tapMapShortcut(b.dataset.id);
});
