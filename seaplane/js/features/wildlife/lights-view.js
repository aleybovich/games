// Navigation lights: a soft glow sprite per light, in shared materials whose brightness follows
// the daylight (faint by day, bright at dusk), the way the aircraft's own lights are drawn.
import { NAV_LIGHTS, RENDER_ORDER } from './config.js';

const GLOW_LOOK = [[0, 'rgba(255,255,255,1)'], [0.2, 'rgba(255,255,255,0.75)'], [1, 'rgba(255,255,255,0)']];

/**
 * Shared light materials: { red, green, white, update(daylight) }. update() changes them only
 * when the daylight has moved.
 */
export function createNavLightMaterials() {
  const make = color => glow({ name: 'navLight', map: softDot(GLOW_LOOK), color });
  const materials = {
    red: make(NAV_LIGHTS.redHex),
    green: make(NAV_LIGHTS.greenHex),
    white: make(NAV_LIGHTS.whiteHex),
  };
  let shownDaylight = -1;

  function update(daylight) {
    if (daylight === shownDaylight) return;
    shownDaylight = daylight;
    const dark = 1 - Math.max(0, Math.min(1, daylight));
    const opacity = NAV_LIGHTS.dayOpacity + (1 - NAV_LIGHTS.dayOpacity) * dark;
    for (const material of Object.values(materials)) setOpacity(material, opacity);
  }

  return { ...materials, update };
}

/** One light: a sprite of the given material at (x, y, z) in the parent's space. */
export function addNavLight(parent, material, x, y, z) {
  const light = sprite(material, parent, { w: NAV_LIGHTS.sizeM, h: NAV_LIGHTS.sizeM, order: RENDER_ORDER.glow, name: 'navLight' });
  light.position.set(x, y, z);
  return light;
}
