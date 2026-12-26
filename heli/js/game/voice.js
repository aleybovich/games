// The radio read aloud, by the voices the device itself has (the browser's speech synthesis): nothing is downloaded and
// nothing leaves the device. Each speaker has a pitch and a pace of its own. Where there is no such voice it is silent,
// and the words are on the screen either way.
import { game } from './state.js';

const SPEAKERS = { Control: { pitch: 1.05, rate: 1.12 }, Two: { pitch: 0.75, rate: 1.18 }, Gunner: { pitch: 1.3, rate: 1.22 } };
const VOLUME = 0.9;
const BEHIND_MS = 6000;                  // a line that would start later than this after it was said is not read
const speech = typeof window !== 'undefined' && window.speechSynthesis && window.SpeechSynthesisUtterance ? window.speechSynthesis : null;
let ready = false, freeAt = 0;

const english = () => speech.getVoices().filter(voice => /^en/i.test(voice.lang));
/** The device's own voices: another one for each speaker as far as there are any. */
function voiceFor(speaker) {
  const voices = english().filter(voice => voice.localService !== false);
  if (!voices.length) return null;
  return voices[Object.keys(SPEAKERS).indexOf(speaker) % Math.min(voices.length, 3)];
}
/** In the player's first touch: an iPhone lets a page speak only after it has spoken inside one. */
export function readyVoice() {
  if (ready || !speech || !game.settings || !game.settings.voice || !game.settings.sound) return;
  ready = true;
  try {
    const silence = new window.SpeechSynthesisUtterance(' ');
    silence.volume = 0;
    speech.speak(silence);
  } catch (error) { /* no voice here: the words are on the screen */ }
}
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
  if (!speech || !game.settings.voice || !game.settings.sound) return;
  const named = /^(Control|Two|Gunner): (.*)$/.exec(text);
  const speaker = named ? named[1] : 'Gunner', words = spoken(named ? named[2] : text);
  const now = performance.now();
  if (urgent) hush();
  else if (freeAt - now > BEHIND_MS) return;
  try {
    const line = new window.SpeechSynthesisUtterance(words), voice = voiceFor(speaker);
    if (voice) line.voice = voice;
    line.lang = voice ? voice.lang : 'en-GB';
    line.pitch = SPEAKERS[speaker].pitch;
    line.rate = SPEAKERS[speaker].rate;
    line.volume = VOLUME;
    line.onend = () => { freeAt = Math.min(freeAt, performance.now()); };
    freeAt = Math.max(freeAt, now) + words.length * 62;
    speech.speak(line);
  } catch (error) { /* as above */ }
}
