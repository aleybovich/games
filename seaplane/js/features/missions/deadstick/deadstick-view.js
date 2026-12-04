// Dead stick on the map: the marked safe water as a ring with a label, once the engine has quit.
import { drawLabel, drawWorldRing, projectOnMap } from '../shared/map-view.js';

const SAFE_COLOR = '#63e08a';
const MAP_MARGIN_PX = -40; // the ring may be partly off the map and still drawn

/** createSafeWaterLayer(sim, safe) -> { show(boolean), dispose() } */
export function createSafeWaterLayer(sim, safe) {
  let shown = false;
  const remove = sim.map.addLayer((g, view) => {
    if (!shown) return;
    const point = projectOnMap(view, safe.x, safe.z, MAP_MARGIN_PX);
    if (!point) return;
    drawWorldRing(g, view, point, safe.radiusM, SAFE_COLOR);
    drawLabel(g, view, point, 'Safe water', SAFE_COLOR);
  });
  return {
    show: value => {
      shown = value;
    },
    dispose: remove,
  };
}
