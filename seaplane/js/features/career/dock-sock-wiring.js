// Windsocks at the cabin docks, so the pilot reads the wind where the job ends. Wiring only: the wind
// feature owns the windsocks (its service's addWindsock: the look, the turning, hidden with the wind off);
// this puts one on the dock of every cabin near the aircraft and takes it down when its terrain goes.
// dock-sock-model.js says where and which. The home dock needs none: the wind feature floats one beside the start.
import { DOCK_SOCK } from './config.js';
import { sockCabins, sockChanges, sockSpot } from './dock-sock-model.js';

const WIND = 'wind';

export function installDockSocks(sim) {
  /** cabin id -> the windsock on its dock (what addWindsock gave back). */
  const socks = new Map();
  /** The loaded terrain changed, or the wind feature arrived: look again at the next frame. */
  let stale = true;

  function putUp(wind, cabin) {
    const sock = wind.addWindsock(sockSpot(cabin));
    // a dock wants a smaller sock than the one that marks the start from afar
    sock.object.scale.setScalar(DOCK_SOCK.scale);
    socks.set(cabin.id, sock);
  }

  function takeDown(id) {
    socks.get(id).remove();
    socks.delete(id);
  }

  /** Brings the windsocks in line with the cabins of the detailed chunks loaded now. */
  function refresh() {
    const wind = sim.service(WIND);
    if (!wind || typeof wind.addWindsock !== 'function') return;
    const near = sockCabins(sim.world.cabins(DOCK_SOCK.minChunkSegs), sim.plane.pos.x, sim.plane.pos.z, DOCK_SOCK.max);
    const changes = sockChanges(Array.from(socks.keys()), near);
    changes.remove.forEach(takeDown);
    for (const cabin of changes.add) putUp(wind, cabin);
  }

  function markStale() {
    stale = true;
  }

  // chunks come and go in bursts (a ring at a time): one look per frame covers them all
  function onFrame() {
    if (!stale) return;
    stale = false;
    refresh();
  }

  sim.on('chunk:add', markStale);
  sim.on('chunk:remove', markStale);
  sim.on('service:added', markStale);
  sim.on('frame', onFrame);
}
