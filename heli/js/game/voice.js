// The radio read aloud, by the voices the device itself has (the browser's speech synthesis): nothing is downloaded and
// nothing leaves the device. Each speaker has a pitch and a pace of its own. Where there is no such voice it is silent,
// and the words are on the screen either way.
import { game } from './state.js';

const SPEAKERS = { Control: { pitch: 1.05, rate: 1.12 }, Two: { pitch: 0.75, rate: 1.18 }, Gunner: { pitch: 1.3, rate: 1.22 } };
const VOLUME = 0.9;
const BEHIND_MS = 6000;                  // a line that would start later than this after it was said is not read
const speech = typeof window !== 'undefined' && window.speechSynthesis && window.SpeechSynthesisUtterance ? window.speechSynthesis : null;
// Apple's lists have voices that are jokes, and some that sing
const JOKES = /albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|fred|junior|ralph|kathy|grandma|grandpa|rocko|shelley|sandy|flo|eddy|reed/i;
const GOOD = /daniel|samantha|karen|moira|tessa|rishi|arthur|martha|catherine|gordon|aaron|nicky/i;
let ready = false, askedAt = -1e9, freeAt = 0;

/** The device's own English voices, the plain good ones first. One that would send the words away is never used. */
function voices() {
  const own = speech.getVoices().filter(voice => /^en/i.test(voice.lang) && voice.localService !== false && !JOKES.test(voice.name));
  return own.sort((a, b) => Number(GOOD.test(b.name)) - Number(GOOD.test(a.name)));
}
const wanted = () => Boolean(speech && game.settings && game.settings.voice && game.settings.sound);
/**
 * An iPhone lets a page speak only after it has spoken inside a tap, so something silent is said in one. Tried
 * again with every tap until it is known to have been let through.
 */
export function readyVoice() {
  if (ready || !wanted() || performance.now() - askedAt < 700) return;
  askedAt = performance.now();
  try {
    const silence = new window.SpeechSynthesisUtterance(' ');
    silence.volume = 0;
    silence.onstart = silence.onend = () => { ready = true; };
    speech.speak(silence);
  } catch (error) { /* no voice here: the words are on the screen */ }
}
if (speech) for (const name of ['click', 'touchend']) window.addEventListener(name, readyVoice, { capture: true, passive: true });
export function hush() {
  freeAt = 0;
  try { if (speech) speech.cancel(); } catch (error) { /* nothing was being said */ }
}
/** Numbers as they are said on the radio: a bearing digit by digit, km in full. */
export const spoken = text => text
  .replace(/bearing (\d)(\d)(\d)/g, 'bearing $1 $2 $3')
  .replace(/(\d+) km\b/g, '$1 kilometres')
  .replace(/R-60/g, 'R 60');
export function say(text, urgent) {
  if (!wanted() || game.mode !== 'flight' || game.paused) return;         // (a replay is watched, not talked through)
  // "Control: ...", "Two: ...", a base by its name (Control's voice), or the crew, who say no name
  const named = /^([A-Z][^:.]{1,28}): (.*)$/.exec(text);
  const speaker = !named ? 'Gunner' : SPEAKERS[named[1]] ? named[1] : 'Control';
  const words = spoken(named ? named[2] : text), now = performance.now();
  if (urgent) hush();
  else if (freeAt - now > BEHIND_MS) return;
  try {
    const choice = voices();
    if (!choice.length) return;
    const line = new window.SpeechSynthesisUtterance(words), voice = choice[Object.keys(SPEAKERS).indexOf(speaker) % Math.min(choice.length, 3)];
    line.voice = voice;
    line.lang = voice.lang;
    line.pitch = SPEAKERS[speaker].pitch;
    line.rate = SPEAKERS[speaker].rate;
    line.volume = VOLUME;
    freeAt = Math.max(freeAt, now) + words.length * 62;                    // about how long it takes to say
    speech.speak(line);
  } catch (error) { /* as above */ }
}
