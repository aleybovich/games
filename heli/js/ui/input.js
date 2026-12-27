// Keyboard, mouse and touch. Fills game.input, which the simulation reads every step, and asks for everything else
// on the bus. Nothing else in the game looks at raw input.
//
// Easy control is the point of this file: THE STICK IS THE WHOLE VIEW. A thumb (or the mouse, with its button down)
// gets the stick under it wherever it lands; let go and it is centred. The arrow keys are the same stick. Two fingers
// on the view (or the mouse's right button) look around instead, and steer nothing.
import { IS_TOUCH } from '../engine/gfx.js';
import { AUTOLAND } from '../model/config.js';
import { nearestBase } from '../model/flight.js';
import { quiet } from '../model/sim.js';
import { awaitsFuel } from '../model/tanker.js';
import { rocketAirShot } from '../model/weapons.js';
import {
  createGlass, clearGlass, besideButton, fingerDown, fingerMove, fingerUp, mouseDown, mouseMove, mouseUp,
} from '../model/glass.js';
import { dragLook, canEaseBack } from '../model/look.js';
import { approach } from '../model/rng.js';
import { game, flying } from '../game/state.js';
import { on, emit } from '../game/bus.js';
import { audio } from '../game/audio.js';
import { $ } from './dom.js';
import { isMapOpen, cycleScopeRange } from './map-ui.js';
import { menuBack, syncMenu, rewindOnOffer, toggleReplay, seekReplay } from './menu-ui.js';

const KEY_RAMP_S = 0.15;             // a key reaches full stick in this long, so a tap is a small push
const SAME_TAP_MS = 700;
const MAX_QUEUED_COMMANDS = 8;
const REPLAY_KEY_STEP_S = 1;

const held = { gun: false, up: false, down: false };        // the hold buttons on the screen
const keys = game.input.keys;
const glass = createGlass();
let viewType = '';                   // what landed on the view last: 'touch', 'mouse', 'pen'
let layout = null;                   // the flight layout (ui/hud.js says so on the bus)
on('layout', next => { layout = next; });
const ramp = { x: 0, y: 0 };

function command(name) {
  if (flying() && game.input.cmd.length < MAX_QUEUED_COMMANDS) game.input.cmd.push(name);
}

/* ---------- the view under the fingers: the stick, and looking around (model/glass.js has the rules) ---------- */
/** Tells the game who has the stick. A stick let go is let go now: not a frame later, with the last push still on. */
function showStick() {
  const input = game.input, { stick } = glass;
  if (input.stick && stick.id === null) input.sx = input.sy = 0;
  input.stick = stick.id !== null;
  if (!input.stick) return;
  input.stickX = stick.x0;
  input.stickY = stick.y0;
  input.knobX = stick.knobX;
  input.knobY = stick.knobY;
}
function clearView() {
  clearGlass(glass);
  showStick();
}
function turnView(turn) {
  if (turn && flying()) dragLook(game.look, turn.dx, turn.dy, game.view === 'cockpit');
}
/** The buttons that are not on the screen now, by their names in the layout. */
function buttonsAway() {
  away.length = 0;
  if (!shown.ctx) away.push('ctx');
  if (!shown.wing) away.push('wing');
  return away;
}
const away = [];
/** A mouse tells of its second button only in its moves: the right one takes the view, whatever the left one held. */
function mouseButtons(e) {
  const left = e.buttons & 1, right = e.buttons & 2;
  if (right && glass.mouse.id === null) {
    fingerUp(glass, e.pointerId);
    mouseDown(glass, e.pointerId, e.clientX, e.clientY);
  } else if (!right) mouseUp(glass, e.pointerId);
  if (!left) fingerUp(glass, e.pointerId);
}
/** Makes `zone` a part of the view: a finger there is the stick, two look around; so does the mouse's right button. */
function viewOn(zone) {
  zone.addEventListener('pointerdown', e => {
    audio.init();
    const mouse = e.pointerType === 'mouse';
    if (!flying() || (mouse && e.button !== 0 && e.button !== 2)) return;
    if (e.cancelable) e.preventDefault();
    if (mouse && e.button === 2) {
      mouseDown(glass, e.pointerId, e.clientX, e.clientY);
    } else {
      viewType = e.pointerType;
      fingerDown(glass, e.pointerId, e.clientX, e.clientY, {
        first: e.pointerType === 'touch' && e.isPrimary, beside: !mouse && besideButton(layout, e.clientX, e.clientY, buttonsAway()), at: e.timeStamp,
      });
      showStick();
    }
    try { zone.setPointerCapture(e.pointerId); } catch (error) { /* the finger is already gone */ }
  });
  zone.addEventListener('pointermove', e => {
    if (e.pointerType === 'mouse') mouseButtons(e);
    turnView(fingerMove(glass, e.pointerId, e.clientX, e.clientY));
    turnView(mouseMove(glass, e.pointerId, e.clientX, e.clientY));
    showStick();
  });
  const gone = e => {
    fingerUp(glass, e.pointerId);
    mouseUp(glass, e.pointerId);
    showStick();
  };
  zone.addEventListener('pointerup', gone);
  zone.addEventListener('pointercancel', gone);
  zone.addEventListener('lostpointercapture', gone);
  // Safari scrolls or zooms the page with two fingers unless it is told not to; pointer events still come
  const cancel = e => { if (e.cancelable) e.preventDefault(); };
  zone.addEventListener('touchstart', cancel, { passive: false });
  zone.addEventListener('touchmove', cancel, { passive: false });
  zone.addEventListener('contextmenu', cancel);
}

/* ---------- buttons ---------- */
/** A button that works while it is held: calls set(true) and set(false). */
function hold(button, set) {
  let pointer = null;
  const release = e => {
    if (pointer === null || (e && e.pointerId !== pointer)) return;
    pointer = null;
    set(false);
    button.classList.remove('on');
  };
  button.addEventListener('pointerdown', e => {
    audio.init();
    if (!flying()) return;
    if (e.cancelable) e.preventDefault();
    pointer = e.pointerId;
    set(true);
    button.classList.add('on');
    try { button.setPointerCapture(e.pointerId); } catch (error) { /* already gone */ }
  });
  button.addEventListener('pointerup', release);
  button.addEventListener('pointercancel', release);
  button.addEventListener('lostpointercapture', release);
  releases.push(() => release(null));
}
const releases = [];
/** A button that acts the moment a finger lands on it: weapons cannot wait for the finger to lift. */
function strike(button, name) {
  button.addEventListener('pointerdown', e => {
    audio.init();
    if (e.cancelable) e.preventDefault();
    command(name);
    button.classList.add('on');
  });
  const end = () => button.classList.remove('on');
  button.addEventListener('pointerup', end);
  button.addEventListener('pointercancel', end);
  button.addEventListener('pointerleave', end);
  releases.push(end);
}
/**
 * A flight button that opens or changes something. A finger acts as it lifts off the button, not on the click that
 * follows: a browser can swallow the click of a tap made just after a flick of the stick. A mouse still clicks.
 */
function press(button, action) {
  let touchedAt = -1e9;
  const act = () => {
    button.blur();                   // or the next press of the space bar would press it again instead of firing
    action();
  };
  button.addEventListener('pointerup', e => {
    if (e.pointerType !== 'touch' || button.disabled) return;
    const box = button.getBoundingClientRect();
    if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) return;   // slid off: changed their mind
    touchedAt = performance.now();
    act();
  });
  button.addEventListener('click', () => {
    if (performance.now() - touchedAt > SAME_TAP_MS) act();
  });
  // that click must not happen at all: it would land on whatever the action just opened under the finger
  button.addEventListener('touchend', e => { if (e.cancelable) e.preventDefault(); });
  button.addEventListener('pointerdown', () => audio.init());
}

function releaseAll() {
  for (const code of Object.keys(keys)) keys[code] = false;
  clearView();
  for (const release of releases) release();
  held.gun = held.up = held.down = false;
  ramp.x = ramp.y = 0;
  const input = game.input;
  input.sx = input.sy = input.lift = 0;
  input.fireGun = false;
  input.cmd.length = 0;
}

/* ---------- keys ---------- */
const COMMAND_KEYS = { KeyM: 'missile', Enter: 'missile', NumpadEnter: 'missile', KeyG: 'rockets', KeyX: 'flare', KeyT: 'target', Tab: 'target', KeyL: 'land' };
const HELD_KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyR', 'KeyF', 'PageUp', 'PageDown', 'Space'];

/** Everything a key can do in flight. Returns true when the key is one of ours. */
function flightKey(code, repeat) {
  if (HELD_KEYS.includes(code)) {
    keys[code] = true;
    return true;
  }
  const name = COMMAND_KEYS[code];
  if (name) {
    if (!repeat) command(name);
    return true;
  }
  if (repeat) return false;
  if (code === 'KeyV') emit('cmd:view');
  else if (code === 'KeyN') emit('cmd:map');
  else if (code === 'KeyC') emit('cmd:fast');
  else if (code === 'KeyH') toggleWing();
  else if (code === 'KeyZ') cycleScopeRange();
  else return false;
  return true;
}
function replayKey(code) {
  if (code === 'Space') toggleReplay();
  else if (code === 'ArrowLeft') seekReplay(game.replay.t - REPLAY_KEY_STEP_S);
  else if (code === 'ArrowRight') seekReplay(game.replay.t + REPLAY_KEY_STEP_S);
  else if (code === 'Enter') emit('cmd:takeover');
  else return false;
  return true;
}
function onKeyDown(e) {
  audio.init();
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const code = e.code;
  const wantsOut = code === 'Escape' || code === 'KeyP';
  let ours = false;
  if (isMapOpen()) {
    ours = wantsOut || code === 'KeyN';
    if (ours && !e.repeat) emit('cmd:map');
  } else if (wantsOut) {
    ours = true;
    // Esc steps back out of whatever screen is up; in the open it pauses
    if (!e.repeat && !menuBack() && flying()) emit('cmd:pause');
  } else if (code === 'Backspace') {
    ours = true;
    if (!e.repeat && rewindOnOffer()) emit('cmd:rewind');
  } else if (game.mode === 'replay') {
    ours = replayKey(code);
  } else if (flying()) {
    ours = flightKey(code, e.repeat);
  }
  if (ours) e.preventDefault();
}
const pressed = (a, b) => !!(keys[a] || keys[b]);
/** The arrow keys as a stick: runs up to full over KEY_RAMP_S and back, and starts from the middle when reversed. */
function rampAxis(value, want, dt) {
  const from = value * want < 0 ? 0 : value;
  return approach(from, want, dt / KEY_RAMP_S);
}

/* ---------- every frame ---------- */
let lastFrameAt = 0;
function readControls() {
  const now = performance.now();
  const dt = Math.min(0.1, (now - lastFrameAt) / 1000);
  lastFrameAt = now;
  const input = game.input;
  ramp.x = rampAxis(ramp.x, (pressed('ArrowRight', 'KeyD') ? 1 : 0) - (pressed('ArrowLeft', 'KeyA') ? 1 : 0), dt);
  ramp.y = rampAxis(ramp.y, (pressed('ArrowUp', 'KeyW') ? 1 : 0) - (pressed('ArrowDown', 'KeyS') ? 1 : 0), dt);
  if (input.stick) {
    const { stick } = glass;
    input.sx = stick.sx;
    input.sy = game.settings && game.settings.invert ? -stick.sy : stick.sy;      // up the screen is forward
  } else {
    input.sx = ramp.x;
    input.sy = ramp.y;                 // "up" on the keyboard is always faster: only the stick can be inverted
  }
  const up = held.up || pressed('KeyR', 'PageUp'), down = held.down || pressed('KeyF', 'PageDown');
  input.lift = (up ? 1 : 0) - (down ? 1 : 0);
  input.fireGun = held.gun || !!keys.Space;
}

// what the page shows now, so that the DOM is touched only when something changes
const shown = { ui: null, turned: false, ctx: null, wing: null, done: -1, gun: -1, aam: -1, rkt: -1, flr: -1, heat: -1, locked: null, led: null, alarm: null, hot: null, cover: null };
const HEAT_STEPS = 20;               // the gun button's heat is redrawn in steps of a twentieth
let contextAction = '';
let missileKind = 'aam';

/**
 * What the context button offers now: 'rewind' (the helicopter is lost), 'busy' (rearming), 'cancel', 'land',
 * 'fast' (time x4, on a long quiet leg), 'faster' (x8, the second tap), 'slow' (the third) or nothing.
 */
function contextState(sim) {
  const heli = sim.heli;
  if (!heli.alive) return rewindOnOffer() ? 'rewind' : '';
  if (heli.landed && (heli.serviceOn || !awaitsFuel(sim))) return heli.serviceOn ? 'busy' : '';
  if (heli.landing) return 'cancel';
  if (game.fast) return game.fast === 4 ? 'faster' : 'slow';
  if (heli.landed) return quiet(sim) ? 'fast' : '';           // (a fuel truck is awaited)
  const base = nearestBase(sim, heli.x, heli.z, true);
  if (base && Math.hypot(base.x - heli.x, base.z - heli.z) <= AUTOLAND.RANGE_M) return 'land';
  return quiet(sim) ? 'fast' : '';
}
const CONTEXT = {
  land: { text: 'Land', key: 'L', look: '' },
  cancel: { text: 'Cancel landing', key: 'L', look: 'warn' },
  busy: { text: 'Rearming', key: '', look: 'busy' },
  rewind: { text: 'Rewind 30 s', key: 'Bksp', look: 'on' },
  fast: { text: 'Time ×4', key: 'C', look: '' },
  faster: { text: 'Time ×8', key: 'C', look: 'on' },
  slow: { text: 'Normal time', key: 'C', look: 'on' },
};
function showContext(sim) {
  const state = contextState(sim);
  const button = $('#bCtx');
  if (state !== shown.ctx) {
    shown.ctx = state;
    shown.done = -1;
    contextAction = state;
    button.hidden = !state;
    if (state) {
      const look = CONTEXT[state];
      button.className = 'hbtn ctx ' + look.look;
      button.disabled = false;
      $('#bCtxText').textContent = look.text;
      button.querySelector('kbd').textContent = look.key;
    }
  }
  if (state !== 'busy') return;
  const done = Math.round(Math.min(1, Math.max(0, sim.heli.service)) * 100);
  if (done === shown.done) return;
  shown.done = done;
  $('#bCtxText').textContent = 'Rearming ' + done + '%';
  button.style.setProperty('--done', done + '%');
}
const WING_WORDS = { hunt: 'Two: hunt', stay: 'Two: stay', guard: 'Two: guard' };
/** The button of the second helicopter shows what it was told; none in a mission flown alone. */
function showWing(sim) {
  const order = sim.wing && sim.heli.alive ? sim.wing.order : '';
  if (order === shown.wing) return;
  shown.wing = order;
  $('#bWing').hidden = !order;
  if (order) $('#bWingText').textContent = WING_WORDS[order];
}
/** While the player looks around, the View button is the way back to the normal view (game/flow.js: cmd:view). */
function showView() {
  const turned = canEaseBack(game.look);
  if (turned === shown.turned) return;
  shown.turned = turned;
  const button = $('#bView');
  button.classList.toggle('back', turned);
  button.setAttribute('aria-label', turned ? 'Reset view' : 'View');
}
/** From hunting to staying beside the player and back; off a place it guards, back to the player. */
function toggleWing() {
  const wing = flying() && game.sim.wing;
  if (wing) emit('cmd:wing', wing.order === 'stay' ? 'hunt' : 'stay');
}
function toggleOnce(key, value, selector, name) {
  if (shown[key] === value) return;
  shown[key] = value;
  $(selector).classList.toggle(name, value);
}
function showCount(key, value, count, button) {
  if (shown[key] === value) return;
  shown[key] = value;
  $(count).textContent = value;
  $(button).classList.toggle('empty', value <= 0);
}
/** The weapon buttons carry everything there is to know about the weapons: there is no other weapons display under a thumb. */
function showThumbs(sim) {
  const heli = sim.heli;
  // the button counts the kind of missile it would fire: the one the target calls for, and with no target the kind
  // it counted last, or the other kind once that is spent (never a 0 while missiles remain)
  if (heli.lockKind) missileKind = heli.lockKind;
  else if (missileKind === 'atgm' ? heli.atgm <= 0 && heli.aam > 0 : heli.aam <= 0 && heli.atgm > 0) missileKind = missileKind === 'atgm' ? 'aam' : 'atgm';
  showCount('gun', heli.gun, '#gunCount', '#btnGun');
  showCount('aam', missileKind === 'atgm' ? heli.atgm : heli.aam, '#mslCount', '#btnMsl');
  showCount('rkt', heli.rockets, '#rktCount', '#btnRkt');
  showCount('flr', heli.flares, '#flrCount', '#btnFlr');
  toggleOnce('locked', heli.lock >= 1, '#btnMsl', 'locked');
  toggleOnce('led', heli.rockets > 0 && rocketAirShot(sim, game.map).ok, '#btnRkt', 'led');       // a salvo now would be led onto the marked aircraft
  toggleOnce('alarm', heli.warn.missiles > 0, '#btnFlr', 'alarm');
  toggleOnce('hot', !!heli.gunJam, '#btnGun', 'hot');
  toggleOnce('cover', heli.flareCover > 0, '#btnFlr', 'cover');
  // the gun's heat fills its button from the bottom
  const heat = Math.round(Math.min(1, Math.max(0, heli.gunHeat)) * HEAT_STEPS);
  if (heat === shown.heat) return;
  shown.heat = heat;
  $('#btnGun').style.setProperty('--heat', heat * 100 / HEAT_STEPS + '%');
}
/** Every frame: turns what is held into game.input, and keeps the buttons and the menus in step with the game. */
export function updateContext() {
  syncMenu();
  const inFlight = game.mode === 'flight' && !!game.sim;
  if (shown.ui !== inFlight) {
    shown.ui = inFlight;
    $('#flightui').hidden = !inFlight;
    $('#touch').hidden = !(inFlight && IS_TOUCH);
  }
  if (!inFlight) return;
  if (game.paused) lastFrameAt = performance.now();
  else readControls();
  showView();
  showContext(game.sim);
  showWing(game.sim);
  if (IS_TOUCH) showThumbs(game.sim);
}

export function initInput(canvas) {
  const input = game.input;
  input.stickX = input.stickY = input.knobX = input.knobY = 0;
  document.body.classList.toggle('touch', IS_TOUCH);

  viewOn(canvas);
  viewOn($('#stickZone'));
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(type, e => e.preventDefault(), { passive: false });    // Safari's pinch
  $('#touch').addEventListener('contextmenu', e => e.preventDefault());       // a long press is a hold, not a menu
  hold($('#liftUp'), value => { held.up = value; });
  hold($('#liftDown'), value => { held.down = value; });
  hold($('#btnGun'), value => { held.gun = value; });
  strike($('#btnMsl'), 'missile');
  strike($('#btnRkt'), 'rockets');
  strike($('#btnFlr'), 'flare');
  strike($('#btnTgt'), 'target');
  // the radar scope is the way to the map: the scope itself and MAP under it open it, the other small button steps
  // the scope's range. The HUD paints all three; these are clear buttons laid over them (ui/hud.js: refreshLayout)
  press($('#bScope'), () => emit('cmd:map'));
  press($('#bMapTag'), () => emit('cmd:map'));
  press($('#bRange'), cycleScopeRange);
  press($('#bWing'), toggleWing);
  press($('#bView'), () => emit('cmd:view'));
  press($('#bMenu'), () => emit('cmd:pause'));
  press($('#bCtx'), () => {
    if (contextAction === 'rewind') emit('cmd:rewind');
    else if (contextAction === 'fast' || contextAction === 'faster' || contextAction === 'slow') emit('cmd:fast');
    else if (contextAction === 'land' || contextAction === 'cancel') command('land');
  });

  // every finger is off the glass: nothing is held any more, even if the phone never said a finger was lifted
  const allLifted = e => {
    if (e.touches.length > 0) return;
    if (viewType === 'touch') clearView();
    for (const release of releases) release();
  };
  addEventListener('touchend', allLifted);
  addEventListener('touchcancel', allLifted);

  addEventListener('keydown', onKeyDown);
  addEventListener('keyup', e => { keys[e.code] = false; });
  addEventListener('pointerdown', () => audio.init());
  addEventListener('blur', releaseAll);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    releaseAll();
    if (flying()) emit('cmd:pause');
  });
  // no push survives a change of screen
  on('mode', () => {
    releaseAll();
    missileKind = 'aam';            // a new sortie does not remember the last one's target
  });
  on('paused', releaseAll);
}
