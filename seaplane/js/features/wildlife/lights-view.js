// Navigation lights: a soft glow sprite per light, in shared materials whose brightness follows
// the daylight (faint by day, bright at dusk), the way the aircraft's own lights are drawn.
import { NAV_LIGHTS, RENDER_ORDER } from './config.js';

const THREE = globalThis.THREE;
const GLOW_TEXTURE_PX = 64;

function glowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = GLOW_TEXTURE_PX;
  canvas.height = GLOW_TEXTURE_PX;
  const g = canvas.getContext('2d');
  const middle = GLOW_TEXTURE_PX / 2;
  const fade = g.createRadialGradient(middle, middle, 0, middle, middle, middle);
  fade.addColorStop(0, 'rgba(255,255,255,1)');
  fade.addColorStop(0.2, 'rgba(255,255,255,0.75)');
  fade.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = fade;
  g.fillRect(0, 0, GLOW_TEXTURE_PX, GLOW_TEXTURE_PX);
  return new THREE.CanvasTexture(canvas);
}

/**
 * Shared light materials: { red, green, white, update(daylight) }. update() changes them only
 * when the daylight has moved.
 */
export function createNavLightMaterials() {
  const map = glowTexture();
  const make = hex => new THREE.SpriteMaterial({
    map,
    color: new THREE.Color(hex),
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    transparent: true,
    fog: true,
  });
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
    materials.red.opacity = opacity;
    materials.green.opacity = opacity;
    materials.white.opacity = opacity;
  }

  return { red: materials.red, green: materials.green, white: materials.white, update };
}

/** One light: a sprite of the given material at (x, y, z) in the parent's space. */
export function addNavLight(parent, material, x, y, z) {
  const sprite = new THREE.Sprite(material);
  sprite.position.set(x, y, z);
  sprite.scale.setScalar(NAV_LIGHTS.sizeM);
  sprite.renderOrder = RENDER_ORDER.glow;
  parent.add(sprite);
  return sprite;
}
