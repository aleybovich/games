// Windsocks at the cabin docks, so the pilot reads the wind where the job ends. Wiring only: the wind
// feature owns the windsocks (its service's addWindsock: the look, the turning, hidden with the wind off);
// this puts one on the dock of every cabin near the aircraft and takes it down when its terrain goes.
// dock-sock-model.js says where and which. The home dock needs none: the wind feature floats one beside the start.
// On a floating head (a pontoon) the sock rides up and down with the head (sim.world.dockHeave), as the head's own
// crates, bollards and fenders do.
import { DOCK_SOCK } from './config.js';
import { sockCabins, sockChanges, sockHeight, sockSpot } from './dock-sock-model.js';

const WIND = 'wind';

export function installDockSocks(sim) {
  /** cabin id -> the windsock on its dock: { sock (what addWindsock gave back), cabin, spot }. */
  const socks = new Map();
  /** Those of them on a floating head. */
  const riding = [];
  /** The loaded terrain changed, or the wind feature arrived: look again at the next frame. */
  let stale = true;

  function putUp(wind, cabin) {
    const spot = sockSpot(cabin);
    const sock = wind.addWindsock(spot);
    // a dock wants a smaller sock than the one that marks the start from afar
    sock.object.scale.setScalar(DOCK_SOCK.scale);
    const entry = { sock, cabin, spot };
    socks.set(cabin.id, entry);
    if (cabin.deckFloats) {
      riding.push(entry);
      ride(entry);
    }
  }

  function takeDown(id) {
    const entry = socks.get(id);
    entry.sock.remove();
    socks.delete(id);
    const index = riding.indexOf(entry);
    if (index >= 0) riding.splice(index, 1);
  }

  /** A sock on a floating head where the head is now: its post (and what the wind service lists) rides with it. */
  function ride(entry) {
    const y = sockHeight(entry.cabin, entry.spot, sim.world.dockHeave(entry.cabin));
    entry.sock.object.position.y = y;
    entry.sock.position.y = y;
  }

  // on 'render', as the core moves the heads (js/core/cabin-view.js), so a sock keeps to its head to the frame
  function rideTheHeads() {
    for (let i = 0; i < riding.length; i++) ride(riding[i]);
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
  sim.on('render', rideTheHeads);
}
