// A column of smoke for the search and rescue party: billowing sprites that rise, grow, fade and drift with the wind,
// plus the glow of the fire at its foot. It is the pilot's only clue from afar, and it shows the wind like smoke does.
// update() allocates nothing.

const PUFF_COUNT = 18;
const RISE_MS = 2.2;
const COLUMN_HEIGHT_M = 110;
const PUFF_START_SIZE_M = 12;
const PUFF_END_SIZE_M = 70;
const PUFF_OPACITY = 0.8;
const DRIFT_PER_M_RISE = 0.06; // seconds of wind drift per metre risen: the column leans downwind
const PUFF_LOOK = [[0, 'rgba(214,214,210,1)'], [0.5, 'rgba(176,176,172,0.7)'], [1, 'rgba(160,160,156,0)']];
const GLOW_LOOK = [[0, 'rgba(255,226,150,1)'], [0.35, 'rgba(255,120,30,0.8)'], [1, 'rgba(255,60,0,0)']];
const GLOW_SIZE_M = 9;
const GLOW_FLICKER_RATE = 9;
const GLOW_FLICKER = 0.18;

/** A glowing sprite sizeM across on `parent` (a fire, a hand flare): added to what is behind it, so it shows from afar. */
export function createGlow(sizeM, parent = null) {
  const material = glow({ name: 'fireGlow', map: softDot(GLOW_LOOK) });
  const node = sprite(material, parent, { w: sizeM, h: sizeM, name: 'fireGlow' });
  node.onDisposeObservable.addOnce(() => material.dispose());
  return node;
}

/** The flicker of a flame at timeS, as an opacity. */
export function flicker(timeS) {
  return 1 - GLOW_FLICKER + Math.sin(timeS * GLOW_FLICKER_RATE) * GLOW_FLICKER;
}

function createPuff(parent) {
  const material = unlit({ name: 'smoke', map: softDot(PUFF_LOOK), seeThrough: true, twoSided: true, depthWrite: false });
  const puff = sprite(material, parent, { name: 'smoke' });
  puff.onDisposeObservable.addOnce(() => material.dispose());
  return puff;
}

/**
 * createSmokeColumn({ scale, glow, parent }) -> { object, update(timeS, windX, windZ) }
 * scale: 1 for a camp fire, less for a hand flare; glow: draw the fire at the foot.
 * The object's origin is the foot of the column.
 */
export function createSmokeColumn(options) {
  const scale = options.scale || 1;
  const object = group(options.parent, 'smokeColumn');
  const puffs = Array.from({ length: PUFF_COUNT }, () => createPuff(object));
  const fire = options.glow ? createGlow(GLOW_SIZE_M * scale, object) : null;
  if (fire) fire.position.y = (GLOW_SIZE_M * scale) / 3;
  const height = COLUMN_HEIGHT_M * scale;

  /** windX, windZ: the air's velocity at the foot (m/s), so the column leans downwind. */
  function update(timeS, windX, windZ) {
    for (let i = 0; i < PUFF_COUNT; i++) {
      const risen = (timeS * RISE_MS + (i / PUFF_COUNT) * height) % height;
      const share = risen / height;
      const puff = puffs[i];
      const drift = risen * DRIFT_PER_M_RISE;
      puff.position.set(windX * drift, risen, windZ * drift);
      scaleNode(puff, (PUFF_START_SIZE_M + (PUFF_END_SIZE_M - PUFF_START_SIZE_M) * share) * scale);
      setOpacity(puff.material, PUFF_OPACITY * (1 - share) * Math.min(1, share * 6));
    }
    if (fire) setOpacity(fire.material, flicker(timeS));
  }

  return { object, update };
}
