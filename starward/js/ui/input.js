// Keyboard, mouse and touch. Fills game.input and calls the commands.
import { IS_TOUCH } from '../engine/gfx.js';
import { clamp } from '../model/rng.js';
import { game, galaxyNow } from '../game/state.js';
import { audio } from '../game/audio.js';
import { toggleCruise, toggleDock, cycleTarget, cycleView, toggleRearView, massLock } from '../game/player.js';
import { playerMissile, ecm, shockCharge } from '../game/weapons.js';
import { startJump } from '../game/travel.js';
import { AUTODOCK_RANGE } from '../model/station-model.js';
import { $ } from './dom.js';
import { openMap, closeMap, isMapOpen } from './map-ui.js';
import { openMenu, closeMenu, isMenuOpen } from './menu-ui.js';
import { scannerRadius } from './hud.js';

const THROTTLE_KEYS = { Digit0: 0, Backquote: 0, Digit1: 0.25, Digit2: 0.5, Digit3: 0.75, Digit4: 1 };
const STICK_REACH = 54;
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

function initMouse(canvas) {
  const input = game.input;
  addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return;
    input.mouseOn = true;
    input.mx = clamp((e.clientX / innerWidth) * 2 - 1, -1, 1);
    input.my = clamp((e.clientY / innerHeight) * 2 - 1, -1, 1);
    input.overUI = !!(e.target.closest && e.target.closest('button,.panel,#mapov'));
  });
  document.addEventListener('mouseleave', () => { input.mouseOn = false; });
  canvas.addEventListener('pointerdown', e => {
    audio.init();
    if (e.pointerType !== 'mouse' || game.mode !== 'flight' || game.paused) return;
    if (e.button === 0) input.mouseFire = true;
    if (e.button === 2) playerMissile();
  });
  addEventListener('pointerup', e => { if (e.pointerType === 'mouse' && e.button === 0) input.mouseFire = false; });
  canvas.addEventListener('contextmenu', e => e.preventDefault());
}

function initTouch() {
  const input = game.input;
  const zone = $('#stickZone'), live = $('#stickLive'), knob = $('#stickKnob'), rest = $('#stickRest');
  let stickId = null, ox = 0, oy = 0;
  zone.addEventListener('pointerdown', e => {
    audio.init();
    if (stickId !== null) return;
    stickId = e.pointerId; zone.setPointerCapture(e.pointerId);
    ox = e.clientX; oy = e.clientY;
    live.style.display = 'block'; live.style.left = ox + 'px'; live.style.top = oy + 'px';
    knob.style.transform = 'translate(0,0)';
    input.stick = true; input.sx = 0; input.sy = 0;
    rest.style.opacity = 0;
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
  const endStick = e => { if (e.pointerId !== stickId) return; stickId = null; input.stick = false; input.sx = input.sy = 0; live.style.display = 'none'; rest.style.opacity = 0.55; };
  zone.addEventListener('pointerup', endStick); zone.addEventListener('pointercancel', endStick);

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

function initButtons() {
  $('#bView').onclick = () => cycleView();
  $('#bRear').onclick = () => toggleRearView();
  $('#bMap').onclick = () => openMap();
  $('#bMenu').onclick = () => openMenu();
  $('#bCruise').onclick = () => toggleCruise();
  $('#bDock').onclick = () => toggleDock();
  $('#bEcm').onclick = () => ecm();
  $('#bShock').onclick = () => shockCharge();
  $('#bJump').onclick = () => { if (!game.hyper) startJump(); };
  document.querySelectorAll('.hbtn').forEach(b => b.addEventListener('pointerdown', e => e.stopPropagation()));
}

/** Keeps the context buttons (cruise, dock, jump, ECM) in step with what is possible right now. */
export function updateContext() {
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
  document.documentElement.style.setProperty('--ctxb', (scannerRadius() * 0.68 + (IS_TOUCH ? 72 : 90)) + 'px');
}

export function initInput(canvas) {
  if (IS_TOUCH) document.body.classList.add('touch');
  initKeyboard();
  initMouse(canvas);
  initTouch();
  initButtons();
}
