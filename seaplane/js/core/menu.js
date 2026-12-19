'use strict';
/* js/core/menu.js: Menu: the Lessons list, settings, start and resume, flaps and camera buttons. The Help tab is
   js/core/help-model.js (the words) and help-view.js (renderHelp). */
// The Lessons list: the tasks a player can pick (the landing school, the ridge run). Hidden tasks (the work game,
// which has the first tab, and the test flight) are not in it.
function listedTasks(){return TASKS.filter(t=>!t.hidden);}
function pickedLesson(){const list=listedTasks();return list.find(t=>t.id===selectedTask)||list[0]||null;}
function renderMissions(){const box=$('missions');if(!box)return;box.innerHTML='';const picked=pickedLesson();
  listedTasks().forEach(t=>{const b=document.createElement('button');b.className='mis';b.setAttribute('aria-pressed',String(t===picked));
    const h=document.createElement('div');h.className='h';const n=document.createElement('span');n.textContent=t.title;const em=document.createElement('em');em.textContent=t.tag||'';h.append(n,em);
    const p=document.createElement('div');p.className='p';p.textContent=t.brief||'';b.append(h,p);
    b.onclick=()=>{selectedTask=t.id;renderMissions();updateStartButton();};b.ondblclick=()=>go(t.id);box.append(b);});}
SIM.on('tasks:changed',renderMissions);
// The three original settings use the same extension point as feature settings (sim.ui.addSetting).
// They keep their old storage keys, so existing players keep their choices.
SIM.ui.addSetting({id:'controls',label:'Controls',storeKey:'ctl',default:settings.control,
  options:[{value:'tilt',label:'Phone tilt'},{value:'stick',label:'Touch stick'},{value:'keys',label:'Keyboard'}],
  onChange:v=>{settings.control=v;renderHelp();}});
SIM.ui.addSetting({id:'graphics',label:'Graphics',storeKey:'q',default:settings.quality,
  options:[{value:'high',label:'High'},{value:'low',label:'Fast'}],
  onChange:v=>{settings.quality=v;showToast('Restarting with new graphics…');setTimeout(()=>location.reload(),350);}});
SIM.ui.addSetting({id:'sound',label:'Sound',storeKey:'snd',default:settings.sound,
  options:[{value:true,label:'On'},{value:false,label:'Off'}],
  onChange:v=>{settings.sound=v;sfx.setOn(v);}});
// Text size: Small is the original look, Medium adds 2 px to all UI text (js/api/text-size.js, ARCHITECTURE 4.8).
// sim.ui put the saved size on the page before the core loaded; this is its row in Settings.
SIM.ui.addSetting({id:'textSize',label:'Text size',storeKey:SIM.ui.textSizeStoreKey,default:'small',
  options:[{value:'small',label:'Small'},{value:'medium',label:'Medium'}],
  onChange:v=>{SIM.ui.setTextSize(v);SIM.emit('ui:text-size',{size:SIM.ui.textSize()});}});
// Colour: the tone curve (js/core/tone.js, ARCHITECTURE 4.4.5). Filmic is the look the game was tuned in; High
// switches at once, Fast reloads.
SIM.ui.addSetting({id:'tone',label:'Colour',default:'filmic',
  options:[{value:'filmic',label:'Filmic (ACES)'},{value:'neutral',label:'Neutral'}],
  onChange:v=>{TONE.mode=v;if(applyToneLive())return;showToast('Restarting with new colour…');setTimeout(()=>location.reload(),350);}});

function openMenu(paused){mode='menu';$('menu').hidden=false;$('hud').hidden=true;$('b-resume').hidden=!running;updateStartButton();renderMissions();renderHelp();
  SIM.emit('menu:open',{paused:running});}
// The Start button: the Start of the tab showing when it has one (sim.ui.addMenuSection's `start`); on the Lessons tab
// the lesson picked; on every other tab the main section's (the work game: "Start flying" / "Continue"), hidden while
// its label is null (the work game is the flight paused behind the menu: Resume is the way back).
function updateStartButton(){
  const b=$('b-go'),lesson=pickedLesson();
  if(SIM.ui.activeMenuTab()==='lessons'&&lesson){b.hidden=false;b.textContent='Start lesson';b.onclick=()=>go(lesson.id);return;}
  const start=SIM.ui.menuStart()||SIM.ui.mainMenuStart();
  if(!start){b.hidden=true;return;}
  const label=start.label();b.hidden=!label;b.textContent=label||'';b.onclick=()=>start.run();
}
SIM.on('menu:tab',updateStartButton);
// Leaves the menu for the cockpit; announces it only when the menu was actually showing.
function closeMenu(){
  const wasOpen=!$('menu').hidden;
  $('menu').hidden=true;$('hud').hidden=false;mode='fly';
  if(wasOpen)SIM.emit('menu:close');
}
// Back to the flight. Steering is set up again, so a control scheme changed in the menu takes effect now and the
// tilt-only parts (Level button, sensor messages, re-centring) appear only when tilt is the chosen scheme.
function resume(){applyControlScheme();closeMenu();sfx.resume();placeNav();}
// Requests fullscreen on phones (it needs a user gesture; a refusal is fine).
function enterFullscreenOnTouch(){
  if(!isTouch||!document.documentElement.requestFullscreen||document.fullscreenElement)return;
  try{document.documentElement.requestFullscreen().catch(()=>{});}catch(e){}
}
// Sets up steering as chosen in the settings: tilt (asks for the motion sensors the first time), the touch stick, or keys.
async function applyControlScheme(){
  tilt.on=false;$('b-cal').hidden=true;$('stickzone').hidden=true;
  if(settings.control==='tilt'){const ok=tilt.got||await enableTilt();if(ok){tilt.on=true;recentreTilt();$('b-cal').hidden=false;}else{showToast('Motion sensors are blocked here — using the touch stick');$('stickzone').hidden=false;}}
  else if(settings.control==='stick'||isTouch)$('stickzone').hidden=false;
}
// What the Start button and sim.startTask do: sound on, steering set up, into the cockpit, task started.
// Everything happens before this returns unless tilt steering has to ask for permission first.
async function go(taskId){
  sfx.init();sfx.resume();
  const tiltNeedsPermission=settings.control==='tilt'&&!tilt.got;
  const controlsReady=applyControlScheme();
  if(tiltNeedsPermission)await controlsReady;
  running=true;$('result').hidden=true;closeMenu();startTask(taskId);
  enterFullscreenOnTouch();
}
$('b-resume').onclick=resume;$('b-menu').onclick=()=>openMenu(true);
$('b-cal').onclick=()=>{calibrate();showToast('Tilt re-centred');};
function cycleFlaps(){if(autopilot)notePilotInput('flaps');if(autopilot){showToast('The autopilot has the controls');return;}st.flaps=(st.flaps+1)%3;updateFlapsUI();
  showToast(['Flaps up: clean wing for cruise','Flaps 15°: extra lift for take-off and slowing down','Flaps 30°: slowest flying, steep landing approach'][st.flaps]);}
function updateFlapsUI(){$('h-flaps').textContent=['0°','15°','30°'][st.flaps];}
$('b-flaps').addEventListener('click',cycleFlaps);
// The view: 0 chase, 2 wide (saved in the session record; 1 was a cabin view, removed: session-model.js reads a saved 1
// as chase).
let camMode=0;const CAMS={0:'Chase',2:'Wide'};
function cycleCam(){camMode=camMode===0?2:0;showToast(CAMS[camMode]+' view');}
$('b-cam').addEventListener('click',cycleCam);
