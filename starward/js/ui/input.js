// Keyboard, mouse and touch. Fills game.input and calls the commands.
import { IS_TOUCH } from '../engine/gfx.js';
import { clamp } from '../model/rng.js';
import { game, galaxyNow } from '../game/state.js';
import { audio } from '../game/audio.js';
import { toggleCruise, toggleDock, cycleTarget, cycleView, toggleRearView, massLock, centreAim } from '../game/player.js';
import { msg, on } from '../game/bus.js';
import { playerMissile, ecm, shockCharge } from '../game/weapons.js';
import { startJump } from '../game/travel.js';
import { AUTODOCK_RANGE } from '../model/station-model.js';
import { $ } from './dom.js';
import { openMap, closeMap, isMapOpen } from './map-ui.js';
import { openMenu, closeMenu, isMenuOpen } from './menu-ui.js';

const THROTTLE_KEYS = { Digit0: 0, Backquote: 0, Digit1: 0.25, Digit2: 0.5, Digit3: 0.75, Digit4: 1 };
const STICK_REACH = 55;
const STICK_DEADZONE = 0.1;
const HELD_KEYS = ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'];

function flightKey(code) {
  if (game.mode !== 'flight' || game.paused) return false;
  switch (code) {
    case 'KeyJ': toggleCruise(); return true;
    case 'KeyC': toggleDock(); return true;
    case 'KeyH': startJump(); return true;
    case 'KeyG': openMap(); return true;
    case 'KeyM': playerMissile(); return true;
    case 'KeyT': case 'Tab': cycleTarget(); return true;
    case 'KeyE': ecm(); return true;
    case 'KeyX': shockCharge(); return true;
    case 'KeyV': cycleView(); return true;
    case 'KeyB': toggleRearView(); return true;
    default:
      if (code in THROTTLE_KEYS) { game.player.throttle = THROTTLE_KEYS[code]; return true; }
      return false;
  }
}

function releaseAll() {
  const input = game.input;
  for (const key in input.keys) input.keys[key] = false;
  input.fire = false; input.mouseFire = false; input.stick = false; input.boost = false;
}

function initKeyboard() {
  addEventListener('keydown', e => {
    audio.init();
    if (e.code === 'Escape' || e.code === 'KeyP') {
      // a browser that also passes on the Esc which freed the mouse must not close the menu that Esc just opened
      if (e.code === 'Escape' && performance.now() - freedAt < 300) { e.preventDefault(); return; }
      if (isMapOpen()) closeMap(); else if (isMenuOpen()) closeMenu(); else openMenu();
      e.preventDefault();
      return;
    }
    if (isMapOpen() && e.code === 'KeyG') { closeMap(); return; }
    if (isMapOpen() && e.code === 'KeyH' && game.mode === 'flight') { closeMap(); startJump(); return; }
    if (game.mode === 'docked' && e.code === 'KeyG') { openMap(); return; }
    if (!e.repeat && flightKey(e.code)) e.preventDefault();
    game.input.keys[e.code] = true;
    if (HELD_KEYS.includes(e.code) && game.mode === 'flight') e.preventDefault();
  });
  addEventListener('keyup', e => { game.input.keys[e.code] = false; });
  addEventListener('blur', releaseAll);
  document.addEventListener('visibilitychange', () => { if (document.hidden && game.mode === 'flight' && !game.paused) openMenu(); });
}

/* ---------- the mouse ---------- */
// In flight the game captures the mouse (pointer lock), so that it moves the crosshair instead of a pointer and can
// never run out of screen. A click on the view captures it; so does any click that starts or resumes a flight.
// Esc frees it, as the browser insists, and that opens the menu. Where capture is refused the pointer itself is
// the crosshair, which also works.
let view = null;
/** True when the game should be holding the mouse right now. */
const wantsMouse = () => !IS_TOUCH && game.settings.mouse && game.mode === 'flight' && !game.paused && !isMapOpen() && !isMenuOpen();
let askedByClickOnView = false, freedAt = -1e9;
function captureMouse(byClickOnView = false) {
  if (!view || !view.requestPointerLock || game.input.locked || game.input.lockRefused || !wantsMouse()) return;
  askedByClickOnView = byClickOnView;
  try {
    const asked = view.requestPointerLock();
    if (asked && asked.catch) asked.catch(() => {});   // refused: the 'pointerlockerror' handler takes note
  } catch { if (byClickOnView && !game.input.everLocked) game.input.lockRefused = true; }
}
/** Hands the pointer back. `ownChoice` marks it as the game's doing, so that it is not taken for the player's Esc. */
let ownRelease = false;
function freeMouse() {
  if (!game.input.locked || !document.exitPointerLock) return;
  ownRelease = true;
  document.exitPointerLock();
}
/** Lets go of the mouse when the game no longer wants it (docked, map, menu, dead). Called every frame. */
function releaseMouse() { if (!wantsMouse()) freeMouse(); }
function initMouse(canvas) {
  const input = game.input;
  view = canvas;
  if (!canvas.requestPointerLock) input.lockRefused = true;   // no capture in this browser: the free pointer is the crosshair
  addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return;
    input.mouseOn = true;
    if (input.locked) {
      // some browsers report one wild jump when the capture starts or the window regains focus: no hand moves that far in a frame
      const dx = e.movementX || 0, dy = e.movementY || 0;
      if (Math.abs(dx) < 400 && Math.abs(dy) < 400) { input.dx += dx; input.dy += dy; }
      input.overUI = false;
      return;
    }
    input.mx = clamp((e.clientX / innerWidth) * 2 - 1, -1, 1);
    input.my = clamp((e.clientY / innerHeight) * 2 - 1, -1, 1);
    // the same offset in half-heights of the view: what steering goes by while the pointer is free
    input.px = (e.clientX - innerWidth / 2) / (innerHeight / 2); input.py = (e.clientY - innerHeight / 2) / (innerHeight / 2);
    input.overUI = !!(e.target.closest && e.target.closest('button,.panel,#mapov'));
  });
  document.addEventListener('mouseleave', () => { if (!input.locked) input.mouseOn = false; });
  document.addEventListener('pointerlockchange', () => {
    const was = input.locked;
    input.locked = document.pointerLockElement === canvas;
    input.dx = input.dy = 0;
    if (input.locked) { input.mouseOn = true; input.overUI = false; centreAim(); if (!input.everLocked) { input.everLocked = true; msg('Mouse captured: it moves the crosshair. Esc frees it.'); } }
    // the player pressed Esc (the browser keeps that key to itself while the mouse is held): that is the menu key
    else if (was && !ownRelease && wantsMouse()) { freedAt = performance.now(); openMenu(); }
    // freed: the pointer comes back wherever it was left. It steers nothing until it is actually moved
    if (!input.locked) { ownRelease = false; input.mouseOn = false; }
    if (!input.locked) input.mouseFire = false;
    // the capture can be granted a moment after it was asked for, by which time the ship may have docked
    if (input.locked && !wantsMouse()) freeMouse();
  });
  // a refusal straight after Esc, or of a request not made by a click, means "not now". Only a click on the view that
  // is refused before any capture ever worked means "not here": then the free pointer is the crosshair for good
  document.addEventListener('pointerlockerror', () => { if (askedByClickOnView && !input.everLocked) input.lockRefused = true; });
  canvas.addEventListener('pointerdown', e => {
    audio.init();
    if (e.pointerType !== 'mouse' || game.mode !== 'flight' || game.paused) return;
    // the first click on the view takes hold of the mouse; it does not also fire
    if (!input.locked && !input.lockRefused && wantsMouse() && canvas.requestPointerLock) { captureMouse(true); return; }
    if (e.button === 0) input.mouseFire = true;
    if (e.button === 2) playerMissile();
  });
  // docked or dead: hand the pointer back at once, without waiting for the next frame to notice
  on('docked', freeMouse); on('dead', freeMouse); on('openMap', freeMouse);
  addEventListener('keydown', () => releaseMouse());   // after the key has opened the map or the menu
  // a click on Launch, Resume, Close map: the flight is on again, take the mouse back
  addEventListener('click', () => setTimeout(captureMouse, 0));
  addEventListener('keyup', () => setTimeout(captureMouse, 0));   // and so does closing the map or the menu from the keyboard
  addEventListener('pointerup', e => { if (e.pointerType === 'mouse' && e.button === 0) input.mouseFire = false; });
  canvas.addEventListener('contextmenu', e => e.preventDefault());
}

function initTouch() {
  const input = game.input;
  // The stick: put a thumb down anywhere on the view that is not a button and it appears under it. Either thumb,
  // any height: nothing to find or to miss. The ring at rest in the corner only shows where a thumb usually sits.
  const zone = $('#stickZone'), live = $('#stickLive'), knob = $('#stickKnob'), rest = $('#stickRest');
  let stickId = null, ox = 0, oy = 0;
  const releaseStick = () => { stickId = null; input.stick = false; input.sx = input.sy = 0; live.style.display = 'none'; rest.classList.remove('away'); };
  zone.addEventListener('pointerdown', e => {
    audio.init();
    if (stickId !== null) return;          // a thumb already on the stick keeps it
    stickId = e.pointerId;
    try { zone.setPointerCapture(e.pointerId); } catch { /* the finger is already gone */ }
    ox = e.clientX; oy = e.clientY;
    live.style.display = 'block'; live.style.left = ox + 'px'; live.style.top = oy + 'px';
    knob.style.transform = 'translate(0,0)';
    input.stick = true; input.sx = 0; input.sy = 0;
    rest.classList.add('away');
  });
  zone.addEventListener('pointermove', e => {
    if (e.pointerId !== stickId) return;
    let dx = e.clientX - ox, dy = e.clientY - oy;
    const length = Math.hypot(dx, dy);
    if (length > STICK_REACH) { dx *= STICK_REACH / length; dy *= STICK_REACH / length; }
    knob.style.transform = `translate(${dx}px,${dy}px)`;
    // dead centre, then a curve that is gentle near the middle
    const shape = v => { const a = Math.abs(v) < STICK_DEADZONE ? 0 : (v - Math.sign(v) * STICK_DEADZONE) / (1 - STICK_DEADZONE); return Math.sign(a) * a * a * 0.35 + a * 0.65; };
    input.sx = shape(dx / STICK_REACH); input.sy = shape(dy / STICK_REACH);
  });
  const endStick = e => { if (e.pointerId === stickId) releaseStick(); };
  zone.addEventListener('pointerup', endStick); zone.addEventListener('pointercancel', endStick);
  // every finger is off the glass: the stick is free again, even if the phone never said its finger was lifted
  addEventListener('touchend', e => { if (e.touches.length === 0 && stickId !== null) releaseStick(); });
  addEventListener('touchcancel', e => { if (e.touches.length === 0 && stickId !== null) releaseStick(); });

  const hold = (el, flag) => {
    el.addEventListener('pointerdown', e => { audio.init(); el.setPointerCapture(e.pointerId); input[flag] = true; el.classList.add('on'); });
    const end = () => { input[flag] = false; el.classList.remove('on'); };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  };
  hold($('#btnFire'), 'fire');
  hold($('#btnBoost'), 'boost');
  $('#btnMsl').addEventListener('pointerdown', () => playerMissile());
  $('#btnTgt').addEventListener('pointerdown', () => cycleTarget());

  const throttle = $('#throttle');
  let dragging = false;
  const setThrottle = e => {
    const box = throttle.getBoundingClientRect();
    game.player.throttle = clamp(1 - (e.clientY - box.top) / box.height, 0, 1);
    if (game.cruise && game.player.throttle < 0.05) game.cruise = false;
    updateContext();
  };
  throttle.addEventListener('pointerdown', e => { throttle.setPointerCapture(e.pointerId); dragging = true; setThrottle(e); });
  throttle.addEventListener('pointermove', e => { if (dragging) setThrottle(e); });
  throttle.addEventListener('pointerup', () => { dragging = false; });
  throttle.addEventListener('pointercancel', () => { dragging = false; });
}

/**
 * A flight button. A finger acts as it lifts off the button, not on the click that follows: a browser can swallow
 * the click of a tap made just after a flick of the stick, and ECM must not be lost to that. A mouse still clicks.
 */
function press(button, action) {
  let touched = -1e9;
  button.addEventListener('pointerup', e => {
    if (e.pointerType !== 'touch') return;
    const box = button.getBoundingClientRect();
    if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) return;   // slid off: changed their mind
    touched = performance.now();
    action();
  });
  button.onclick = () => { if (performance.now() - touched > 700) action(); };   // within that, it is the same tap's click
  // and that click must not happen at all: it would land on whatever the action just opened under the finger
  button.addEventListener('touchend', e => { if (e.cancelable) e.preventDefault(); });
}

function initButtons() {
  press($('#bView'), () => cycleView());
  press($('#bRear'), () => toggleRearView());
  press($('#bMap'), () => openMap());
  press($('#bMenu'), () => openMenu());
  press($('#bCruise'), () => toggleCruise());
  press($('#bDock'), () => toggleDock());
  press($('#bEcm'), () => ecm());
  press($('#bShock'), () => shockCharge());
  press($('#bJump'), () => { if (!game.hyper) startJump(); });
  document.querySelectorAll('.hbtn').forEach(b => b.addEventListener('pointerdown', e => e.stopPropagation()));
}

/** Keeps the context buttons (cruise, dock, jump, ECM) in step with what is possible right now. */
const shown = { missiles: -1, tank: -1 };
export function updateContext() {
  releaseMouse();
  if (game.mode !== 'flight') return;
  const S = game.S, player = game.player;
  const cruise = $('#bCruise');
  cruise.classList.toggle('on', game.cruise);
  cruise.classList.toggle('warn', !game.cruise && !!massLock());
  const station = game.world.station;
  const dock = $('#bDock');
  dock.hidden = !(station && player.obj.position.distanceTo(station.pos) < AUTODOCK_RANGE);
  dock.classList.toggle('on', game.autopilot);
  dock.firstChild.textContent = game.autopilot ? 'Cancel dock' : 'Auto-dock';
  const jump = $('#bJump');
  const canJump = game.world.deep || (S.target != null && S.target !== S.sys);
  jump.hidden = !canJump;
  jump.firstChild.textContent = game.world.deep ? (game.deepRecharge > 0 ? 'Recharge ' + Math.ceil(game.deepRecharge) : 'Resume jump') : game.hyper ? 'Charging' : 'Jump · ' + (S.target != null ? galaxyNow().systems[S.target].name : '');
  $('#bEcm').hidden = !S.up.ecm;
  $('#bShock').hidden = !S.shocks;
  $('#bView').classList.toggle('on', player.view === 'chase');
  $('#bRear').classList.toggle('on', player.view === 'rear');
  const fill = $('#thrFill');
  if (fill) fill.style.height = (player.throttle * 100) + '%';
  if (IS_TOUCH) {
    // a phone has no room for a missile rack or a burn gauge: the buttons carry them
    if (shown.missiles !== S.missiles) { shown.missiles = S.missiles; $('#mslCount').textContent = S.missiles; $('#btnMsl').classList.toggle('empty', !S.missiles); }
    const tank = Math.round(player.boost * 20) * 5;
    if (shown.tank !== tank) { shown.tank = tank; $('#btnBoost').style.setProperty('--tank', tank + '%'); $('#btnBoost').classList.toggle('low', tank < 20); }
  }
}

export function initInput(canvas) {
  if (IS_TOUCH) document.body.classList.add('touch');
  initKeyboard();
  initMouse(canvas);
  initTouch();
  initButtons();
}
