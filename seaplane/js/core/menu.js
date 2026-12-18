'use strict';
/* js/core/menu.js: Menu: the Lessons list, settings, help text, start and resume, flaps and camera buttons. */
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
// The game in a few lines, first in the Help tab.
const HELP_GAME='<b>The game.</b> You fly a floatplane for a living. Taxi up to a dock, press <b>BOARD</b> and take a job from its board: cargo and passengers, a scenic tour, a supply run to an outpost, a fire to put out. Fly it, press <b>UNLOAD</b> at the berth and you are paid. Money buys upgrades and a bigger aircraft in the <b>Hangar</b>. Your journey is saved as you go: <b>Continue</b> puts you back where you left off. Stuck on a beach or out of fuel? The <b>Work</b> tab has a <b>Tow</b> to the last dock.'
  +' <br><b>Engine.</b> A flight starts with the engine off: press <b>ENGINE START</b> under the power lever (or <kbd>I</kbd>). The same switch stops it, on the water or in the air. The <b>Engine at start</b> setting gives you a running engine instead.'
  +' <br><b>Distress calls.</b> Now and then somebody needs help: people adrift in a boat or stranded on a dock. In flight the radio asks; <b>TAKE</b> it (or press <kbd>Y</kbd>) and a red marker leads to them and then to where they go, beside your job, which waits. It is not paid, but it goes in your logbook. At a dock the same call is a paid job on the board. For a boat, land near it and stop: they row over. For a dock, lay a float against it: they step aboard.'
  +' <br><b>Trouble.</b> An engine may run rough (land, let it idle half a minute and it clears; fly on too long and it stops), and with Fuel &amp; weight Real a tank may leak: fly to any dock and press <b>REPAIR</b>, or land, stop the engine and press <b>CALL MECHANIC</b>: a boat comes out. With a leak the engine does not start again on the water until the leak is mended. The <b>Events</b> setting says how often all of this happens: Off, Rare or Normal.<br>';
function renderHelp(){const h=$('help');const c=settings.control;
  h.innerHTML=c==='keys'?'<b>Keyboard.</b> <kbd>↑</kbd><kbd>↓</kbd> pitch, <kbd>←</kbd><kbd>→</kbd> roll and water steering, <kbd>A</kbd><kbd>D</kbd> rudder, <kbd>W</kbd><kbd>S</kbd> throttle, <kbd>F</kbd> flaps, <kbd>C</kbd> camera, <kbd>M</kbd> map (<kbd>-</kbd><kbd>=</kbd> zoom), <kbd>Space</kbd> action, <kbd>T</kbd> turbo (hold), <kbd>I</kbd> engine start and stop, <kbd>Y</kbd> <kbd>N</kbd> take or pass a distress call, <kbd>Esc</kbd> menu, <kbd>R</kbd> rewind 30 s (after a crash or in the menu).'
  :c==='tilt'?'<b>Phone tilt.</b> Hold the phone like a yoke, sideways or upright. Tilt it like a steering wheel to bank and steer on the water; tip the top edge away to lower the nose, toward you to raise it. Drag the power lever on the left. The angle you hold the phone at when a flight starts or resumes counts as level, so hold it comfortably; tap <b>Level</b> to re-centre any time. If your browser blocks motion sensors the touch stick takes over.'
  :'<b>Touch stick.</b> Drag anywhere on the right half of the screen: left and right bank and steer, down raises the nose, up lowers it. Power lever on the left, flaps bottom right.';
  h.innerHTML=HELP_GAME+h.innerHTML;
  h.innerHTML+=c==='keys'
    ?' <b>Map.</b> Drag the map to move it; the mouse wheel zooms, a right-drag (or Shift + drag) looks around, and the ◎ button follows the aircraft again. The yellow line runs to where you are headed, with its bearing and distance.'
    :' <b>Map</b> (top right) shows or hides the moving map. Drag it with one finger to move it; pinch to zoom and drag with two fingers to look around, and tap ◎ to follow the aircraft again (it does so by itself after a few seconds). The yellow line runs to where you are headed, with its bearing and distance.';
  h.innerHTML+=' <b>Look around.</b> '+(c==='keys'?'Drag the view with the mouse':c==='tilt'?'Drag the view with a finger':'Slide two fingers on the view')
    +' to swing the camera around the aircraft; it glides back behind a few seconds after you let go.';
  h.innerHTML+=' <b>Target.</b> A solid yellow diamond means you can see it from here; a hollow one with a small mountain means high ground is in the way: climb above the height it shows, or fly round.';
  h.innerHTML+=' <br><b>Rewind.</b> Crashed a landing? <b>Rewind 30 s</b> on the crash screen puts you back where you were half a minute earlier, job and all, to fly it again: the flight goes on at once. It is in this menu too while you fly.';
  h.innerHTML+=' <br><b>Messages</b> are small lines at the top of the view; '+(c==='keys'?'click':'tap')+' one to close it.';
  h.innerHTML+=' <br><b>Turbo</b> (above the power read-out): hold it down, or hold <kbd>T</kbd>, to let time pass faster while you cruise somewhere: 2 times at once, 4 after a second, 8 after a few. The aircraft flies at its own speed, only the trip takes less of your time. Let go and time is normal again. It also stops by itself when you get low, near terrain or your target, or something needs you: let go and hold it again to carry on.';
  h.innerHTML+=' <br><b>Trim</b> sets the speed the aircraft flies with the stick centred. On <b>Auto</b> it takes over a pitch input you hold steady for a couple of seconds, so you can let go and keep that speed; on <b>Manual</b> use the ▲ ▼ buttons under the power read-out or <kbd>]</kbd> nose up and <kbd>[</kbd> nose down.';
  h.innerHTML+=' <br><b>Flaps</b> make the wing curve more, so it lifts more at low speed and adds drag. Use 15° for take-off, 30° to land, 0° to cruise. New to this? Open <b>Lessons</b> and start with <b>Landing school: watch</b>: the instructor flies a whole circuit and says what and why; touch any control to take over. Then <b>Landing school: fly it</b> yourself while the instructor coaches. <br><b>Flying tip.</b> Flaps 15 for take-off, full power, ease back at 55 kt. Land at 60 kt with flaps 30 and a slight nose-up attitude.';}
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
