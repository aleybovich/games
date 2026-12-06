// A column of smoke for the search and rescue party: billowing sprites that rise, grow, fade and
// drift with the wind, plus the glow of the fire at its foot. THREE only (global THREE). It is
// the pilot's only clue from afar, and it shows the wind like smoke does.
// update() allocates nothing.

const PUFF_COUNT = 18;
const RISE_MS = 2.2;
const COLUMN_HEIGHT_M = 110;
const PUFF_START_SIZE_M = 12;
const PUFF_END_SIZE_M = 70;
const PUFF_OPACITY = 0.8;
const DRIFT_PER_M_RISE = 0.06; // seconds of wind drift per metre risen: the column leans downwind
const TEXTURE_PX = 64;
const GLOW_SIZE_M = 9;
const GLOW_FLICKER_RATE = 9;
const GLOW_FLICKER = 0.18;

function puffTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = TEXTURE_PX;
  canvas.height = TEXTURE_PX;
  const g = canvas.getContext('2d');
  const half = TEXTURE_PX / 2;
  const gradient = g.createRadialGradient(half, half, 2, half, half, half);
  gradient.addColorStop(0, 'rgba(214,214,210,1)');
  gradient.addColorStop(0.5, 'rgba(176,176,172,0.7)');
  gradient.addColorStop(1, 'rgba(160,160,156,0)');
  g.fillStyle = gradient;
  g.fillRect(0, 0, TEXTURE_PX, TEXTURE_PX);
  return new THREE.CanvasTexture(canvas);
}

function glowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = TEXTURE_PX;
  canvas.height = TEXTURE_PX;
  const g = canvas.getContext('2d');
  const half = TEXTURE_PX / 2;
  const gradient = g.createRadialGradient(half, half, 1, half, half, half);
  gradient.addColorStop(0, 'rgba(255,226,150,1)');
  gradient.addColorStop(0.35, 'rgba(255,120,30,0.8)');
  gradient.addColorStop(1, 'rgba(255,60,0,0)');
  g.fillStyle = gradient;
  g.fillRect(0, 0, TEXTURE_PX, TEXTURE_PX);
  return new THREE.CanvasTexture(canvas);
}

/** A glowing sprite sizeM across (a fire, a hand flare): additive, so it shows from afar. */
export function createGlow(sizeM) {
  const material = new THREE.SpriteMaterial({ map: glowTexture(), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false });
  const glow = new THREE.Sprite(material);
  glow.scale.setScalar(sizeM);
  return glow;
}

/** The flicker of a flame at timeS, as an opacity. */
export function flicker(timeS) {
  return 1 - GLOW_FLICKER + Math.sin(timeS * GLOW_FLICKER_RATE) * GLOW_FLICKER;
}

/**
 * createSmokeColumn({ scale, glow }) -> { object, update(timeS, windX, windZ) }
 * scale: 1 for a camp fire, less for a hand flare; glow: draw the fire at the foot.
 * The object's origin is the foot of the column.
 */
export function createSmokeColumn(options) {
  const scale = options.scale || 1;
  const group = new THREE.Group();
  const texture = puffTexture();
  const puffs = [];
  for (let i = 0; i < PUFF_COUNT; i++) {
    const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false, opacity: PUFF_OPACITY });
    const sprite = new THREE.Sprite(material);
    group.add(sprite);
    puffs.push(sprite);
  }
  let glow = null;
  if (options.glow) {
    glow = createGlow(GLOW_SIZE_M * scale);
    glow.position.y = (GLOW_SIZE_M * scale) / 3;
    group.add(glow);
  }
  const height = COLUMN_HEIGHT_M * scale;

  /** windX, windZ: the air's velocity at the foot (m/s), so the column leans downwind. */
  function update(timeS, windX, windZ) {
    for (let i = 0; i < PUFF_COUNT; i++) {
      const risen = (timeS * RISE_MS + (i / PUFF_COUNT) * height) % height;
      const share = risen / height;
      const sprite = puffs[i];
      const drift = risen * DRIFT_PER_M_RISE;
      sprite.position.set(windX * drift, risen, windZ * drift);
      sprite.scale.setScalar((PUFF_START_SIZE_M + (PUFF_END_SIZE_M - PUFF_START_SIZE_M) * share) * scale);
      sprite.material.opacity = PUFF_OPACITY * (1 - share) * Math.min(1, share * 6);
    }
    if (glow) glow.material.opacity = flicker(timeS);
  }

  return { object: group, update };
}
