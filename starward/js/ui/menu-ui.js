// The pause menu, the how-to-fly sheet, settings switches, and the screen you see when the ship is lost.
import { IS_TOUCH, applyQuality } from '../engine/gfx.js';
import { saveSettings, loadCareer, newCareer, ejectCareer, saveCareer } from '../model/career.js';
import { DIFFICULTIES } from '../model/balance.js';
import { game } from '../game/state.js';
import { on, emit } from '../game/bus.js';
import { audio } from '../game/audio.js';
import { $, fmt } from './dom.js';
import { refreshLayout } from './hud.js';
import { isMapOpen } from './map-ui.js';
import { storage } from '../game/storage.js';
import { runningVersion } from '../pwa.js';

const toggle = (key, label, isOn) => `<div class="tog"><span>${label}</span><button class="sw ${isOn ? 'on' : ''}" data-set="${key}" aria-pressed="${isOn}" aria-label="${label}"></button></div>`;

export function settingsHTML() {
  const s = game.settings;
  const levels = Object.entries(DIFFICULTIES).map(([id, level]) => `<button class="seg ${s.difficulty === id ? 'on' : ''}" data-set="difficulty:${id}">${level.name}</button>`).join('');
  const steering = [['gentle', 'Gentle'], ['normal', 'Normal'], ['quick', 'Quick']].map(([id, name]) => `<button class="seg ${(s.steer || 'normal') === id ? 'on' : ''}" data-set="steer:${id}">${name}</button>`).join('');
  const sides = [['left', 'Left'], ['right', 'Right']].map(([id, name]) => `<button class="seg ${(s.fireSide || 'left') === id ? 'on' : ''}" data-set="fireSide:${id}">${name}</button>`).join('');
  return `<div class="tog"><span>Difficulty<small>How hard enemies hit, how well they aim, how many come.</small></span><div class="segs">${levels}</div></div>`
    + `<div class="tog"><span>Steering<small>How fast the ship turns for the same push on the controls.</small></span><div class="segs">${steering}</div></div>`
    + toggle('sound', 'Sound', s.sound) + toggle('music', 'Music', s.music)
    + toggle('quality', 'High graphics (bloom, sharper image)', s.quality === 'high')
    + toggle('invert', 'Invert pitch', s.invert)
    + (IS_TOUCH
      ? `<div class="tog"><span>Fire buttons<small>Left: fire with the left thumb, steer with the right. Left-handed? Pick Right. The stick works anywhere on the view, under either thumb.</small></span><div class="segs">${sides}</div></div>` + toggle('aimHelp', 'Aim help: the ship helps keep its nose on a pirate near the middle of the view', s.aimHelp !== false) + toggle('stickRoll', 'Stick left/right rolls instead of turning', s.stickRoll)
      : toggle('mouse', 'Aim and steer with the mouse', s.mouse));
}

export function toggleSetting(key) {
  const s = game.settings;
  if (key.includes(':')) { const [name, value] = key.split(':'); s[name] = value; if (name === 'fireSide') refreshLayout(); }
  else if (key === 'quality') { s.quality = s.quality === 'high' ? 'low' : 'high'; applyQuality(s.quality); emit('quality'); }
  else s[key] = !s[key];
  if (key === 'sound') audio.setSound(s.sound);
  if (key === 'music') audio.setMusic(s.music);
  saveSettings(storage, s);
}

function controlsHTML() {
  return IS_TOUCH
    ? `<div class="keys"><kbd>Stick</kbd><span>Put a thumb down anywhere on the view and drag: the stick appears under it</span><kbd>Fire</kbd><span>Hold to shoot lasers. Get a pirate near the middle of the view and the ship helps hold it there; the red arrow at the edge points to one you cannot see</span><kbd>THR bar</kbd><span>Slide to set speed</span><kbd>Burn</kbd><span>Hold for the afterburner. The button empties as the tank does</span><kbd>Msl</kbd><span>Fire a homing missile at your target. The number is how many are left</span><kbd>Scanner</kbd><span>You are the arrow in the middle and ahead is up. A stalk shows how far above or below. Red attacks, blue is the law, amber trades; the green diamond is the station</span><kbd>Tgt</kbd><span>Cycle targets</span><kbd>Cruise</kbd><span>Fast travel inside a system</span><kbd>Auto-dock</kbd><span>Docking computer flies you in</span><kbd>Map → Jump</kbd><span>Hyperspace to another star</span></div>`
    : `<div class="keys"><kbd>Mouse</kbd><span>Moves the crosshair. Guns fire at it and the ship turns to follow. Click the view to capture the mouse, Esc frees it</span><kbd>Click / Space</kbd><span>Fire lasers</span><kbd>W / S</kbd><span>Throttle up / down</span><kbd>Shift</kbd><span>Afterburner (hold)</span><kbd>A / D · ← →</kbd><span>Roll</span><kbd>↑ ↓</kbd><span>Pitch</span><kbd>Q / Z</kbd><span>Yaw</span><kbd>Right click / M</kbd><span>Missile</span><kbd>T / Tab</kbd><span>Cycle target</span><kbd>J</kbd><span>Cruise</span><kbd>C</kbd><span>Auto-dock near a station</span><kbd>G</kbd><span>Galaxy map</span><kbd>H</kbd><span>Hyperspace jump</span><kbd>E</kbd><span>ECM (if fitted)</span><kbd>X</kbd><span>Shock charge (if loaded)</span><kbd>V · B</kbd><span>Cockpit / chase view · rear view</span><kbd>Esc</kbd><span>Pause menu</span><kbd>Scanner</kbd><span>You are the arrow in the middle and ahead is up. A stalk shows how far above or below. Red attacks, blue is the law, amber trades; the green diamond is the station</span></div>`;
}
const HOW_TO = '<p class="note">You start docked with 100 credits. Buy goods that are made here, plot a course on the galaxy map, launch and jump. Dock at the other end and sell. Pirates attack in lawless systems; their bounties pay well. Asteroid fields can be mined with a mining laser. Stations sell better lasers and upgrades, and a galactic hyperdrive opens the next galaxy. There is no last galaxy.</p>';

export function isMenuOpen() { return !$('#menu').hidden; }

export function openMenu() {
  if (game.mode === 'docked') { emit('docked', 'commander'); return; }
  if (game.mode !== 'flight') return;
  game.paused = true;
  game.input.fire = false; game.input.mouseFire = false;
  $('#menuBody').innerHTML = `<div class="eyebrow">Paused</div><h2>Flight menu</h2><div class="menu-actions top"><button class="btn primary" data-m="resume">Resume</button><button class="btn" data-m="title">Save & quit to title</button></div>${settingsHTML()}<div class="sect">Controls</div>${controlsHTML()}<div class="app-version">Version ${runningVersion()}</div>`;
  $('#menu').hidden = false;
}
export function closeMenu() {
  $('#menu').hidden = true;
  if (game.mode === 'flight' && !isMapOpen()) game.paused = false;
}
export function showHowTo() {
  $('#menuBody').innerHTML = `<div class="eyebrow">Flight school</div><h2>How to fly</h2>${HOW_TO}<div class="sect">Controls</div>${controlsHTML()}<div class="menu-actions"><button class="btn primary" data-m="close">Got it</button></div>`;
  $('#menu').hidden = false;
}

/** An iPhone's way of putting the game on the Home Screen: `help` comes from `iosInstallSteps`. */
export function showInstall(help) {
  $('#menuBody').innerHTML = `<div class="eyebrow">Full screen, and with no internet</div><h2>Add to Home Screen</h2><p class="lead">An iPhone keeps this in ${help.browser}'s own menu, not on the page:</p><ol class="steps">${help.steps.map(step => `<li>${step}</li>`).join('')}</ol>${help.note ? `<p class="lead">${help.note}</p>` : ''}<div class="menu-actions"><button class="btn primary" data-m="close">Got it</button></div>`;
  $('#menu').hidden = false;
}

export function initMenu(flow) {
  $('#menuBody').addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.set) {
      toggleSetting(button.dataset.set);
      if (button.classList.contains('seg')) { button.parentNode.querySelectorAll('.seg').forEach(b => b.classList.toggle('on', b === button)); return; }
      button.classList.toggle('on');
      button.setAttribute('aria-pressed', button.classList.contains('on'));
      return;
    }
    if (button.dataset.m === 'resume' || button.dataset.m === 'close') closeMenu();
    if (button.dataset.m === 'title') { saveCareer(storage, game.S); closeMenu(); flow.toTitle(); }
  });
  on('dead', info => {
    const lost = `Rank ${info.rank}, ${info.kills} kills, ${fmt(info.earned)} credits earned along the way.`;
    $('#deadEyebrow').textContent = info.ejected ? 'Escape pod away' : 'Signal lost';
    $('#deadT').textContent = info.ejected ? 'You ejected' : 'Ship destroyed';
    $('#deadS').textContent = info.ejected
      ? `${info.reason} The pod carried you back to port. Your insurer replaces the Kestrel; the cargo is gone and the pod is spent.`
      : `${info.reason} ${lost}`;
    $('#dRestore').textContent = info.ejected ? 'Wake up in port' : 'Restore last save';
    $('#dRestore').dataset.ejected = info.ejected ? '1' : '';
    setTimeout(() => { $('#dead').hidden = false; }, 2000);
  });
  $('#dRestore').onclick = () => {
    $('#dead').hidden = true;
    if ($('#dRestore').dataset.ejected) { ejectCareer(game.S); saveCareer(storage, game.S); flow.startCareer(game.S); return; }
    const saved = loadCareer(storage);
    if (saved) flow.startCareer(saved); else flow.toTitle();
  };
  $('#dNew').onclick = () => { const career = newCareer(); saveCareer(storage, career); $('#dead').hidden = true; flow.startCareer(career); };
}
