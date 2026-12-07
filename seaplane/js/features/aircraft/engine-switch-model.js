// The pilot's engine switch: what the button shows and what a press does. Pure: no DOM, no sim.
// report: { running, reason } (engineReport). The pilot can stop a running engine and start one that
// they stopped themselves (reason 'pilot'); an engine stopped for another reason (no fuel, a failure, a
// mission holding it while people board) stays stopped: the press only says why.
import { ENGINE_REASON_PILOT } from './config.js';

/** 'stop' | 'start' | 'refuse': what pressing the switch does now. */
export function switchAction(report) {
  if (report.running) return 'stop';
  return report.reason === ENGINE_REASON_PILOT ? 'start' : 'refuse';
}

/** { label, ready }: STOP while it runs, START while it is off; ready is false while START would be refused. */
export function switchFace(report) {
  const action = switchAction(report);
  return { label: action === 'stop' ? 'STOP' : 'START', ready: action !== 'refuse' };
}

/** Does a flight that starts on the water start with the engine off? (the "Engine at start" setting) */
export function startsCold(settingValue, offValue) {
  return settingValue === offValue;
}
