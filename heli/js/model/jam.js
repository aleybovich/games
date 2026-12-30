// Jamming in the endless world: stations of ours (guard-posts.js: 'jammer') that take a drone's satellite navigation or its
// radio link from it. It shoots nothing down, and it works only on what flies by one of the two:
//
//   Geran-2, Gerbera   by satellites, with dead reckoning to fall back on. Without the satellites they drift, and come down
//                      hundreds of metres to some kilometres beside what they were sent for. The Gerans' newer aerials shut most jamming
//                      out, so most of them get through it; a decoy is built cheaper
//   Orlan, Lancet      small ones that somebody steers by radio. The Orlan turns for home by itself when it hears nothing
//                      more; the Lancet loses its target, unless it has locked on to it, and falls short
//   Geran-4, Kh-101    not at all here: a jet is through the station's reach before it has drifted far, and a cruise missile
//                      finds its way by the ground under it
//
// The chance grows with the time spent in reach and with how near the station is; a hill or a wood between them hides a
// drone from it. JAM in config.js has the numbers and where they are from. Pure.
import { AIR, JAM } from './config.js';
import { nextRandom } from './rng.js';

/** How much of its hold on a kind a station has at a distance, per second. The shares are for one flight from the edge of its reach to the station itself. */
export function jamPerS(kind, rangeM) {
  const hold = JAM.KINDS[kind];
  if (!hold || rangeM >= JAM.REACH_M) return 0;
  const crossS = 2 / 3 * JAM.REACH_M / AIR[kind].speedMs;                      // (the integral of 1 - (d / reach)^2 over the way in)
  return -Math.log(1 - hold.share) / crossS * (1 - (rangeM / JAM.REACH_M) ** 2);
}
/** Whether it is one a station can do something to, and still has its way. */
export const isJammable = ent => ent.alive && ent.cls === 'air' && Boolean(JAM.KINDS[ent.kind]) && !ent.ai.lost && !ent.ai.rack && ent.ai.mode !== 'dive' && ent.ai.mode !== 'home';

const between = (state, low, high) => low + (high - low) * nextRandom(state);
/** It has lost its way: what it does now is up to its kind. */
export function loseWay(state, ent) {
  const { ai } = ent;
  ai.lost = true;
  if (JAM.KINDS[ent.kind].by === 'link' && AIR[ent.kind].spotter) { ai.mode = 'home'; ent.goalAsset = ''; return; }
  // (it flies on by dead reckoning, farther out the farther it had still to go)
  const left = Math.hypot(ai.gx - ent.x, ai.gz - ent.z), off = Math.min(JAM.DRIFT_MOST_M, JAM.DRIFT_LEAST_M + left * between(state, ...JAM.DRIFT)), way = nextRandom(state) * 2 * Math.PI;
  ai.gx += Math.sin(way) * off;
  ai.gz -= Math.cos(way) * off;
  ent.route = [];
  ent.goalAsset = '';                                          // it goes for nothing any more: it hits what is there
}
