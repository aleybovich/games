// The line of messages, the big banner, and the full-screen flash. All driven by bus news (`msg`, `banner`, `flash`).
// The flight screen has one line for words (the layout's `log`: ui/hud.js: refreshLayout puts #log there) and it
// shows one message at a time: a new one waits its turn, and a waiting one hurries the one that is up. An urgent
// message (engines out, a missile at us) does not wait: it takes the line at once and what was waiting is dropped.
// The line's clock stands still while the game is paused or the map is open, and a new sortie starts with nothing
// said. While no message is up the HUD paints the objective in the same place (`messageShowing` tells it), so
// words never stack up over the view.
import { $ } from './dom.js';
import { on } from '../game/bus.js';

const LINE_SECONDS = 4.5;
const RADIO_SECONDS = 7;            // someone speaking takes longer to read
const HURRY_SECONDS = 1.6;          // with another message waiting, a line stays this long at least
const RADIO_HURRY_SECONDS = 3.2;
const MAX_WAITING = 5;              // more than this waiting: the oldest are dropped unread (an urgent one never waits)
const BANNER_MS = 3200;
let bannerTimer = 0;

const waiting = [];                 // { text, kind }, the oldest first; never an urgent one
const up = { line: null, seen: 0, since: 0, radio: false, urgent: false, timer: 0 };   // seen: ms shown before `since`
let held = false;                   // the game is paused (the map too): the line stays as it is

/** True while a message is on the line. */
export const messageShowing = () => up.line !== null;

/** Sets the clock for the line that is up: its full time, or less when others are waiting (nothing hurries an urgent one). */
function schedule() {
  clearTimeout(up.timer);
  if (held || !up.line) return;
  const hurried = waiting.length > 0 && !up.urgent;
  const seconds = up.radio ? (hurried ? RADIO_HURRY_SECONDS : RADIO_SECONDS) : (hurried ? HURRY_SECONDS : LINE_SECONDS);
  up.timer = setTimeout(next, Math.max(0, seconds * 1000 - up.seen - (performance.now() - up.since)));
}
function show(message) {
  const line = document.createElement('div');
  line.className = 'm ' + message.kind + (message.urgent ? ' urgent' : '');
  line.textContent = message.text;
  $('#log').appendChild(line);
  up.line = line;
  up.seen = 0;
  up.since = performance.now();
  up.radio = message.kind === 'radio';
  up.urgent = !!message.urgent;
  schedule();
}
/** Takes the line that is up away and puts up the one that has waited longest, if any. */
function next() {
  clearTimeout(up.timer);
  if (up.line) up.line.remove();
  up.line = null;
  const message = waiting.shift();
  if (message) show(message);
}
function forget() {
  waiting.length = 0;
  next();
}
/** Stops the line's clock (paused, the map) or lets it run on from where it stood. */
function hold(stop) {
  if (held === stop) return;
  held = stop;
  if (stop) up.seen += performance.now() - up.since;
  else up.since = performance.now();
  schedule();
}

export function initMessages() {
  on('msg', (text, kind, urgent) => {
    const message = { text, kind: kind || '', urgent: !!urgent };
    if (message.urgent) {
      forget();
      show(message);
      return;
    }
    if (waiting.length >= MAX_WAITING) waiting.shift();
    waiting.push(message);
    if (up.line) schedule();
    else next();
  });
  // (what it says is no longer to the point: off the line, or out of the queue)
  on('unmsg', text => {
    const at = waiting.findIndex(message => message.text === text);
    if (at >= 0) waiting.splice(at, 1);
    else if (up.line && up.line.textContent === text) next();
  });
  on('banner', (title, sub) => {
    $('#bnT').textContent = title;
    $('#bnS').textContent = sub || '';
    const banner = $('#banner');
    banner.classList.add('show');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => banner.classList.remove('show'), BANNER_MS);
  });
  on('flash', (css, opacity) => {
    const flash = $('#flash');
    flash.style.transition = 'none';
    flash.style.background = css;
    flash.style.opacity = opacity;
    requestAnimationFrame(() => {
      flash.style.transition = 'opacity .45s';
      flash.style.opacity = 0;
    });
  });
  on('paused', hold);
  // every change of screen starts with nothing said: a sortie begun again, or taken over from a rewind, does not
  // open with what was waiting in the one that was left
  on('mode', mode => {
    forget();
    if (mode !== 'flight' && mode !== 'replay') $('#banner').classList.remove('show');
  });
}
