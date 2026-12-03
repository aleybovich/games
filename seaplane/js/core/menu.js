'use strict';
/* js/core/menu.js: Menu: mission list, settings, help text, start and resume, flaps and camera buttons. */
function renderMissions(){const box=$('missions');if(!box)return;box.innerHTML='';
  TASKS.forEach(t=>{const b=document.createElement('button');b.className='mis';b.setAttribute('aria-pressed',String(t.id===selectedTask));
    const h=document.createElement('div');h.className='h';const n=document.createElement('span');n.textContent=t.title;const em=document.createElement('em');em.textContent=t.tag||'';h.append(n,em);
    const p=document.createElement('div');p.className='p';p.textContent=t.brief||'';b.append(h,p);
    b.onclick=()=>{selectedTask=t.id;renderMissions();};b.ondblclick=()=>go();box.append(b);});}
SIM.on('tasks:changed',renderMissions);
function segInit(id,key,onChange){const seg=$(id);const upd=()=>seg.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.v===String(settings[key]===true?'on':settings[key]===false?'off':settings[key]))));
  seg.querySelectorAll('button').forEach(b=>b.onclick=()=>{let v=b.dataset.v;if(key==='sound')v=(v==='on');settings[key]=v;lsSet('ff.'+(key==='quality'?'q':key==='control'?'ctl':'snd'),v);upd();onChange&&onChange(v);});upd();}
function renderHelp(){const h=$('help');const c=settings.control;
  h.innerHTML=c==='keys'?'<b>Keyboard.</b> <kbd>↑</kbd><kbd>↓</kbd> pitch, <kbd>←</kbd><kbd>→</kbd> roll and water steering, <kbd>A</kbd><kbd>D</kbd> rudder, <kbd>W</kbd><kbd>S</kbd> throttle, <kbd>F</kbd> flaps, <kbd>C</kbd> camera, <kbd>M</kbd> map (<kbd>-</kbd><kbd>=</kbd> zoom), <kbd>Space</kbd> action, <kbd>Esc</kbd> menu.'
  :c==='tilt'?'<b>Phone tilt.</b> Hold the phone sideways like a yoke. Tilt it like a steering wheel to bank and steer on the water; tip the top edge away to lower the nose, toward you to raise it. Drag the power lever on the left. Tap <b>Level</b> to re-centre. If your browser blocks motion sensors the touch stick takes over.'
  :'<b>Touch stick.</b> Drag anywhere on the right half of the screen: left and right bank and steer, down raises the nose, up lowers it. Power lever on the left, flaps bottom right.';
  if(c!=='keys')h.innerHTML+=' <b>Map</b> (top right) shows or hides the moving map; drag its title bar to move it. The magenta diamond is where you are headed.';
  h.innerHTML+=' <br><b>Flaps</b> make the wing curve more, so it lifts more at low speed and adds drag. Use 15° for take-off, 30° to land, 0° to cruise. New to this? Start with <b>Landing school</b>. <br><b>Flying tip.</b> Flaps 15 for take-off, full power, ease back at 55 kt. Land at 60 kt with flaps 30 and a slight nose-up attitude.';}
segInit('seg-ctl','control',()=>renderHelp());
segInit('seg-q','quality',()=>{showToast('Restarting with new graphics…');setTimeout(()=>location.reload(),350);});
segInit('seg-snd','sound',v=>sfx.setOn(v));

function openMenu(paused){mode='menu';$('menu').hidden=false;$('hud').hidden=true;$('b-resume').hidden=!running;$('b-go').textContent=running?'Start mission':'Start engine';renderMissions();renderHelp();}
function resume(){$('menu').hidden=true;$('hud').hidden=false;mode='fly';sfx.resume();placeNav();}
async function go(){
  sfx.init();sfx.resume();
  tilt.on=false;$('b-cal').hidden=true;$('stickzone').hidden=true;
  if(settings.control==='tilt'){const ok=tilt.got||await enableTilt();if(ok){tilt.on=true;tilt.zPitch=null;$('b-cal').hidden=false;}else{showToast('Motion sensors are blocked here — using the touch stick');$('stickzone').hidden=false;}}
  else if(settings.control==='stick'||isTouch)$('stickzone').hidden=false;
  running=true;$('menu').hidden=true;$('hud').hidden=false;mode='fly';startTask(selectedTask);
  try{if(isTouch&&document.documentElement.requestFullscreen&&!document.fullscreenElement)document.documentElement.requestFullscreen().catch(()=>{});}catch(e){}
}
$('b-go').onclick=go;$('b-resume').onclick=resume;$('b-menu').onclick=()=>openMenu(true);
$('b-cal').onclick=()=>{calibrate();showToast('Tilt re-centred');};
function cycleFlaps(){if(autopilot){showToast('Instructor has control. Tap HELP to take it back');return;}st.flaps=(st.flaps+1)%3;updateFlapsUI();
  showToast(['Flaps up: clean wing for cruise','Flaps 15°: extra lift for take-off and slowing down','Flaps 30°: slowest flying, steep landing approach'][st.flaps]);}
function updateFlapsUI(){$('h-flaps').textContent=['0°','15°','30°'][st.flaps];}
$('b-flaps').addEventListener('click',cycleFlaps);
let camMode=0;const CAMS=['Chase','','Wide']; // outside views only
function cycleCam(){camMode=camMode===0?2:0;showToast(CAMS[camMode]+' view');}
$('b-cam').addEventListener('click',cycleCam);
