'use strict';
/* js/core/help-model.js: what the menu's Help tab says, as data. Pure (no DOM, no BABYLON, no sim; unit-tested in Node).
   helpSections(control) -> [{ id, title, open, items: [{ term, text }], keys? }] for the Controls setting
   ('keys' | 'tilt' | 'stick'). Every control gives the same sections in the same order; only the words change, and
   only the keyboard's 'controls' section has `keys`: [{ keys: ['↑', '↓'], text }] (a table of key caps).
   Text is plain, with two marks that helpRuns() splits out: `I` is a key cap and {BOARD} a button or label on the
   screen. Drawn by js/core/help-view.js; check every claim against the game when the game changes. */

// The keyboard, a row per key (js/core/input.js, trim.js, turbo.js, rewind.js; the engine switch, the radio call's
// keys and Complete are the aircraft and career features').
function helpKeyRows(){
  return [
    {keys:['↑','↓'],text:'Nose down, nose up'},
    {keys:['←','→'],text:'Bank; steer on the water'},
    {keys:['A','D'],text:'Rudder (Q E too)'},
    {keys:['W','S'],text:'Power up, down'},
    {keys:['F'],text:'Flaps 0°, 15°, 30°'},
    {keys:['Space'],text:'The action button'},
    {keys:['I'],text:'Engine start and stop'},
    {keys:['T'],text:'Turbo, held down'},
    {keys:[']','['],text:'Trim up, down (Manual)'},
    {keys:['C'],text:'Camera: chase or wide'},
    {keys:['M'],text:'Map on or off'},
    {keys:['-','='],text:'Map zoom out, in'},
    {keys:['Y','N'],text:'Take or pass a distress call'},
    {keys:['X'],text:'Complete: skip a boarding or loading'},
    {keys:['Esc'],text:'Menu and pause (P too)'},
    {keys:['R'],text:'Rewind 30 s (crash, menu)'},
  ];
}

// The words that differ by control: by({ keys, tilt, stick }) picks one (tilt falls back to stick), key(hint) adds
// ' (hint)' on the keyboard only.
function helpWords(control){
  const keys=control==='keys';
  return {
    keys,
    by:o=>control in o?o[control]:o.stick,
    key:hint=>keys?' ('+hint+')':'',
    tap:keys?'Click':'Tap',
  };
}

function helpStart(w){
  return {id:'start',title:'Getting started',open:true,items:[
    {term:'The game',text:'You fly a floatplane for a living. Take a job at a dock, fly it there and get paid.'},
    {term:'Engine',text:'A flight starts with the engine off. Press {START} under the power lever'+w.key('`I`')+'. The same box stops it.'},
    {term:'First job',text:'You start at the home dock. Press {BOARD}'+w.key('`Space`')+' and pick a job from its board.'},
    {term:'Pause',text:'{MENU}'+w.key('`Esc`')+' pauses the flight. {Resume} goes on.'},
    {term:'Saved',text:'Your journey is saved as you go. {Continue} picks up where you left off.'},
    {term:'New to flying?',text:'Open {Lessons} and start with Landing school: watch.'},
  ]};
}

function helpControls(w){
  const items=w.by({
    keys:[
      {term:'Power lever',text:'You can also drag it with the mouse.'},
      {term:'Other controls',text:'Settings, Controls: Phone tilt or Touch stick on a phone.'},
    ],
    tilt:[
      {term:'Hold',text:'Hold the phone like a yoke, sideways or upright.'},
      {term:'Bank',text:'Turn it like a steering wheel. This also steers on the water.'},
      {term:'Pitch',text:'Tip the top edge away to lower the nose, toward you to raise it.'},
      {term:'Level',text:'How you hold the phone when a flight starts or resumes counts as level. {Level} (top right) re-centres it.'},
      {term:'Power',text:'Drag the power lever on the left.'},
      {term:'Flaps',text:'{Flaps}, bottom right.'},
      {term:'No sensors?',text:'If the browser blocks motion sensors, the touch stick takes over.'},
    ],
    stick:[
      {term:'Bank',text:'Drag left or right on the right half of the screen. This also steers on the water.'},
      {term:'Pitch',text:'Drag down to raise the nose, up to lower it.'},
      {term:'Power',text:'Drag the power lever on the left.'},
      {term:'Flaps',text:'{Flaps}, bottom right.'},
      {term:'Other controls',text:'Settings, Controls: Phone tilt or Keyboard.'},
    ],
  });
  const title='Your controls: '+w.by({keys:'keyboard',tilt:'phone tilt',stick:'touch stick'});
  const section={id:'controls',title,open:true,items};
  if(w.keys)section.keys=helpKeyRows();
  return section;
}

function helpScreen(w){
  return {id:'screen',title:'On the screen',open:false,items:[
    {term:'Yellow diamond',text:'Where to go next, with the distance. Hollow with a small mountain: high ground is in the way. Climb above the height it shows, or fly round.'},
    {term:'Red mark',text:'The people of a distress call you took. Pale blue: the mechanic\'s boat.'},
    {term:'Action',text:'The round button by {Flaps}'+w.key('`Space`')+' shows what you can do now: {BOARD}, {UNLOAD}, {DROP}, {REPAIR}.'},
    {term:'Map',text:'{Map}'+w.key('`M`')+' shows or hides it. The yellow line runs to the target, with bearing and distance. The arrows button fills the screen with it.'},
    w.by({
      keys:{term:'Map, mouse',text:'Drag to move the panel, a side or a lower corner to resize it. The wheel zooms. Right-drag or Shift + drag pans. ◎ follows the aircraft again.'},
      stick:{term:'Map, fingers',text:'One finger moves the panel, a lower corner resizes it. Two fingers pan and zoom. ◎ follows the aircraft again.'},
    }),
    {term:'Navigate here',text:'No job aboard? '+w.tap+' a dock on the map, then {Navigate here}: a green mark leads you there. '+w.tap+' the dock again to stop.'},
    {term:'Chase',text:w.tap+' another aircraft on the map: a blue marker follows it. '+w.tap+' it again to stop.'},
    {term:'Your captains',text:'The aircraft buttons at the top of the map: '+w.tap+' one and the map goes to that captain and follows it. '+w.tap+' it again, or ◎, to come back.'},
    {term:'Messages',text:'Short lines at the top. '+w.tap+' one to close it.'},
    {term:'Look around',text:w.by({keys:'Drag the view with the mouse',tilt:'Drag the view with one finger',stick:'Slide two fingers on the view'})
      +' to swing the camera round the aircraft. It stays where you put it, in both views. {↺}, the square button under {Map}, brings it back behind.'},
    {term:'Camera',text:'{Cam}'+w.key('`C`')+' switches between the chase and the wide view.'},
  ]};
}

function helpAids(w){
  return {id:'aids',title:'Flaps, trim and turbo',open:false,items:[
    {term:'Flaps',text:'More lift at low speed, and more drag. 0° to cruise, 15° to take off, 30° to land.'},
    {term:'Trim, Auto',text:'The default. Hold the nose steady for a couple of seconds and trim takes over: let go and the speed stays.'},
    {term:'Trim, Manual',text:'Choose it in Settings, Trim. Then trim with ▲ ▼ under the power read-out'+w.key('`]` up, `[` down')+'.'},
    {term:'Turbo',text:'Hold {Turbo}, above the power read-out'+(w.keys?', or hold `T`,':'')+' to make time pass faster: 2×, then 4×, then 8×. Let go for normal time.'},
    {term:'Turbo stops',text:'It works in the air only. It stops by itself near the ground, terrain or the target, or when something needs you. Let go and hold it again.'},
  ]};
}

function helpWork(w){
  return {id:'work',title:'Work and jobs',open:false,items:[
    {term:'Board',text:'Stop at a dock and press {BOARD}. Pick a job: freight, passengers, a scenic tour, a supply run, a fire to put out.'},
    {term:'Passengers',text:'They walk down to the dock. Lay a float against it and hold still. The engine stops while they climb in and starts again at idle when they are in.'},
    {term:'Freight',text:'Dock hands carry it aboard while a float lies against the dock. Hold still until the last piece is in.'},
    {term:'Moored',text:'While people or freight cross the float, the aircraft is held to the dock. Open the throttle to cast off.'},
    {term:'Unload',text:'At the destination, stop at the dock and press {UNLOAD}. Keep a float against it while they unload.'},
    {term:'Skip the wait',text:'While people or freight go on or off, or the mechanic works, a note at the bottom says how far it is. {Complete}'+w.key('`X`')+' finishes the rest at once. Nothing is lost: same load, same pay.'},
    {term:'Pay',text:'Good landings and jobs in a row pay more. With Fuel & weight Real, the fuel is taken off the pay.'},
    {term:'Hangar',text:'Money buys upgrades, paint and the Sea Eagle, a bigger twin: {Work} tab, {Hangar}, at a dock.'},
    {term:'Coast Air',text:'Give a spare aircraft to a captain: {Work} tab, {Company}. You keep 25 % of the pay. An aircraft a captain wrecks near you is lost.'},
    {term:'Tow',text:'Stuck on a beach or out of fuel? The {Work} tab has a {Tow} to the last dock. It costs money.'},
  ]};
}

function helpCalls(w){
  return {id:'calls',title:'Distress calls and traffic',open:false,items:[
    {term:'Radio call',text:'In flight the radio may ask for help. {TAKE}'+w.key('`Y`')+' or {PASS}'+w.key('`N`')+'. If you wait, another crew takes it.'},
    {term:'Red mark',text:'It leads to the people, then to where they go. Your job stays aboard and waits.'},
    {term:'Pick up',text:'A boat adrift: land near it and stop; they row over. People on a dock: lay a float against it.'},
    {term:'Reward',text:'A call in flight is not paid, but it goes in your logbook. At a dock, a call is a paid Rescue job on the board.'},
    {term:'Other aircraft',text:'Now and then a floatplane flies by, lands or takes off. It tries to keep clear, but a touch in the air is a crash. How often: Settings, Air traffic.'},
  ]};
}

function helpTrouble(){
  return {id:'trouble',title:'Trouble and repair',open:false,items:[
    {term:'Rough engine',text:'A third of the power is gone. Land and let it idle for half a minute; it clears. Fly on too long and it stops.'},
    {term:'Fuel leak',text:'Only with Fuel & weight Real. At any dock press {REPAIR}. On open water, stop the engine and come to rest, then press {CALL MECHANIC}: a boat comes out.'},
    {term:'After a leak',text:'An engine stopped on the water will not start until the leak is mended.'},
    {term:'How often',text:'The {Events} setting: Off, Rare or Normal. It counts for distress calls too.'},
    {term:'Crash',text:'Rewind (below), or start again at the last dock: the job is lost and the repair is charged.'},
  ]};
}

function helpRewind(w){
  return {id:'rewind',title:'Rewind',open:false,items:[
    {term:'After a crash',text:'{Rewind 30 s} on the crash screen puts you back half a minute earlier. The flight goes on at once.'},
    {term:'While flying',text:'Open the menu: {Rewind 30 s} is next to {Resume}'+w.key('or press `R`')+'.'},
    {term:'What goes back',text:'Everything: your money, your job, the boards, Coast Air and the other aircraft are as they were at that moment. What came after it did not happen.'},
    {term:'The cost',text:'A job flown with a rewind gets no landing tip, and a crash ends your streak.'},
  ]};
}

function helpTips(){
  return {id:'tips',title:'Flying tips and lessons',open:false,items:[
    {term:'Take off',text:'Flaps 15, full power, ease back at 55 kt.'},
    {term:'Land',text:'Land at 60 kt with flaps 30 and a slight nose-up attitude.'},
    {term:'Cruise',text:'Flaps up. Trim for the speed you want.'},
    {term:'Watch',text:'In {Lessons}, start with Landing school: watch. The instructor flies a whole circuit and says what and why. Touch any control to take over.'},
    {term:'Fly it',text:'Landing school: fly it. You fly the circuit and the instructor coaches.'},
    {term:'Ridge run',text:'Fly through marker rings along the coast, as fast as you can.'},
  ]};
}

/** The Help tab for a Controls setting: every section, in order, with empty variants left out. */
function helpSections(control){
  const w=helpWords(control);
  return [helpStart(w),helpControls(w),helpScreen(w),helpAids(w),helpWork(w),helpCalls(w),helpTrouble(w),helpRewind(w),helpTips(w)]
    .map(s=>Object.assign(s,{items:s.items.filter(Boolean)}));
}

/** Splits a line into runs: [{ kind: 'text' | 'key' | 'button', text }]. `X` is a key cap, {X} a button or label. */
function helpRuns(line){
  const runs=[];const re=/`([^`]+)`|\{([^}]+)\}/g;let at=0,m;
  while((m=re.exec(line))){
    if(m.index>at)runs.push({kind:'text',text:line.slice(at,m.index)});
    runs.push(m[1]!=null?{kind:'key',text:m[1]}:{kind:'button',text:m[2]});
    at=re.lastIndex;
  }
  if(at<line.length)runs.push({kind:'text',text:line.slice(at)});
  return runs;
}
