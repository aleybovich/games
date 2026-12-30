// A tiny event bus between the game and the screens, so game code never touches the DOM and the screens never
// call into the game. Two kinds of event travel on it; docs/ARCHITECTURE.md section 6 lists every one.
//   news      something happened: msg(text, kind, urgent) unmsg(text) banner(title, sub) flash(css, opacity) mode(mode) sim(event)
//   commands  a screen asks for something, named 'cmd:...': 'cmd:start'(missionId) 'cmd:pause' 'cmd:resume' ...
import { missionById } from '../model/missions.js';

const listeners = new Map();

export function on(name, handler) {
  if (!listeners.has(name)) listeners.set(name, []);
  listeners.get(name).push(handler);
}
export function emit(name, ...args) {
  // (a sortie that this region does not have is asked of nobody: no screen and no save has changed by then)
  if ((name === 'cmd:brief' || name === 'cmd:start') && !missionById(args[0])) return;
  for (const handler of listeners.get(name) || []) handler(...args);
}
export const msg = (text, kind = '', urgent = false) => emit('msg', text, kind, urgent);
export const banner = (title, sub = '') => emit('banner', title, sub);
export const flash = (css, opacity = 1) => emit('flash', css, opacity);
