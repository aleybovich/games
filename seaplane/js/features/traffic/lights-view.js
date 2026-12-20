// The light model's lights: red and green at the wing tips, white at the tail, white strobes at the tips and a red
// beacon on the fin, as the player's aircraft has (js/core/aircraft-model.js), blinking the same way. Sprites with
// a soft glow, kept a few pixels across far away so a strobe is seen from kilometres (as it is in life). The full
// model near by has its own lights (a copy of the player's).

import { LIGHTS, MODEL } from './config.js';

const THREE = globalThis.THREE;
const GLOW_PX = 64;
const D2R = Math.PI / 180;
const WING_Y = 1.08 + 7.3 * Math.tan(1.6 * D2R);

/** Where each light is in model space (as the player's model has them), its colour and size. */
const BEAVER_PLACES = [
  { id: 'navL', at: [-7.33, WING_Y, -0.75], colour: 'red', size: LIGHTS.NAV_SIZE_M, kind: 'nav' },
  { id: 'navR', at: [7.33, WING_Y, -0.75], colour: 'green', size: LIGHTS.NAV_SIZE_M, kind: 'nav' },
  { id: 'navT', at: [0, 0.58, 6.0], colour: 'white', size: LIGHTS.NAV_SIZE_M, kind: 'nav' },
  { id: 'strL', at: [-7.33, WING_Y, -0.55], colour: 'strobe', size: LIGHTS.STROBE_SIZE_M, kind: 'strobe' },
  { id: 'strR', at: [7.33, WING_Y, -0.55], colour: 'strobe', size: LIGHTS.STROBE_SIZE_M, kind: 'strobe' },
  { id: 'beacon', at: [0, 2.26, 5.38], colour: 'beacon', size: LIGHTS.BEACON_SIZE_M, kind: 'beacon' },
];

const EAGLE_TIP_Y = 1.33 + 0.59 + 9.9 * Math.tan(2 * D2R);

/** The Sea Eagle's (js/core/aircraft-model-seaeagle.js), in the same model space. */
const SEA_EAGLE_PLACES = [
  { id: 'navL', at: [-9.92, EAGLE_TIP_Y, -0.62], colour: 'red', size: LIGHTS.NAV_SIZE_M, kind: 'nav' },
  { id: 'navR', at: [9.92, EAGLE_TIP_Y, -0.62], colour: 'green', size: LIGHTS.NAV_SIZE_M, kind: 'nav' },
  { id: 'navT', at: [0, 1.43, 10.34], colour: 'white', size: LIGHTS.NAV_SIZE_M, kind: 'nav' },
  { id: 'strL', at: [-9.92, EAGLE_TIP_Y, -0.4], colour: 'strobe', size: LIGHTS.STROBE_SIZE_M, kind: 'strobe' },
  { id: 'strR', at: [9.92, EAGLE_TIP_Y, -0.4], colour: 'strobe', size: LIGHTS.STROBE_SIZE_M, kind: 'strobe' },
  { id: 'beacon', at: [0, 4.96, 9.45], colour: 'beacon', size: LIGHTS.BEACON_SIZE_M, kind: 'beacon' },
];

const PLACES = { beaver: BEAVER_PLACES, seaeagle: SEA_EAGLE_PLACES };

function glowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = GLOW_PX;
  canvas.height = GLOW_PX;
  const g = canvas.getContext('2d');
  const mid = GLOW_PX / 2;
  const fade = g.createRadialGradient(mid, mid, 0, mid, mid, mid);
  fade.addColorStop(0, 'rgba(255,255,255,1)');
  fade.addColorStop(0.2, 'rgba(255,255,255,0.55)');
  fade.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = fade;
  g.fillRect(0, 0, GLOW_PX, GLOW_PX);
  return new THREE.CanvasTexture(canvas);
}

/** Shared light materials (one per colour). */
export function createLightMaterials() {
  const map = glowTexture();
  const make = (r, g, b) => new THREE.SpriteMaterial({
    map, color: new THREE.Color(r, g, b), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: true,
  });
  return {
    red: make(4, 0.2, 0.15),
    green: make(0.15, 3.4, 0.5),
    white: make(3, 3, 3),
    strobe: make(8, 8, 8),
    beacon: make(6, 0.25, 0.15),
  };
}

/** The lights of one light model, added to `parent` (its root, the physics' centre): { sprites, update }. */
export function addLights(parent, materials, look) {
  const sprites = (PLACES[look.model] || BEAVER_PLACES).map(place => {
    const s = new THREE.Sprite(materials[place.colour]);
    s.position.set(
      MODEL.OFFSET[0] + place.at[0] * look.span,
      MODEL.OFFSET[1] + MODEL.KEEL_Y * (1 - look.span) + place.at[1] * look.span,
      MODEL.OFFSET[2] + place.at[2] * look.length,
    );
    s.userData.place = place;
    s.renderOrder = 4;
    parent.add(s);
    return s;
  });

  /**
   * timeS: the aircraft's own light clock; distanceM: from the camera; dark: 0 day .. 1 night. The strobes flash twice
   * every 1.3 s and the beacon pulses as the player's do; nav lights are drawn only where they can be seen.
   */
  function update(timeS, distanceM, dark) {
    const phase = timeS % 1.3;
    const flash = phase < 0.06 || (phase > 0.16 && phase < 0.2);
    const beat = Math.max(0, Math.sin(timeS * 5.5)) ** 8;
    const km = distanceM / 1000;
    for (const s of sprites) {
      const place = s.userData.place;
      // far away a light keeps a few pixels: a nav light MIN_SIZE_PER_KM_M across per km, a flash half as big again
      const grow = Math.max(1, (km * LIGHTS.MIN_SIZE_PER_KM_M * (place.kind === 'nav' ? 1 : 1.5)) / place.size);
      if (place.kind === 'strobe') {
        s.visible = flash;
        s.scale.setScalar(place.size * grow);
      } else if (place.kind === 'beacon') {
        s.visible = beat > 0.05;
        s.scale.setScalar(place.size * (0.3 + beat) * Math.max(1, grow * dark));
      } else {
        s.visible = dark > 0.15 || distanceM < 600;
        s.scale.setScalar(place.size * Math.max(1, grow * dark));
      }
    }
  }

  function setShown(on) {
    for (const s of sprites) if (!on) s.visible = false;
  }

  return { sprites, update, setShown };
}
