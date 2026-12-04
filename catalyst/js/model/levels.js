// The waves, from tutorial to hard. Pure data; tuned by hand.
//
//   enzymes   which enzymes, where (world units; the play area is BOUNDS), and whether each needs
//             an ATP loaded before every reaction
//   goal      reactions per enzyme kind to clear the wave (the cell's "pathway demand")
//   spawn     `script` comes first, in order, then weighted random picks from `mix`, one every
//             `every` seconds while fewer than `maxFree` molecules float free
//   decay     stability lost per second (cell upkeep); `toxicDrain` per free toxic molecule per second
//   env       temperature (deg C) and pH; away from an enzyme's optimum it slows down

/** The play area (half-sizes, world units) for wide and tall screens. Levels are written for
 *  landscape; on a tall screen the layout turns a quarter turn (see placeEnzyme). */
export const LAYOUTS = Object.freeze({
  landscape: Object.freeze({ x: 7.2, y: 3.9 }),
  portrait: Object.freeze({ x: 3.3, y: 6.2 }),
});
export const BOUNDS = LAYOUTS.landscape;

/** Where an enzyme written at landscape `at` goes in `layout`: left-to-right becomes top-to-bottom. */
export function placeEnzyme(at, layout = 'landscape') {
  const [x, y, z] = at;
  return layout === 'portrait' ? { x: -y, y: -x * 0.85, z } : { x, y, z };
}

/** Picks a layout for a screen of this aspect ratio (width / height). */
export function layoutFor(aspect) {
  return aspect < 0.85 ? 'portrait' : 'landscape';
}

export const LEVELS = [
  {
    id: 'first-fit',
    name: 'First Fit',
    brief: 'Fuel is low. Drag the blue sugar rings into the Sugar tagger\'s pocket.',
    enzymes: [{ kind: 'hexokinase', at: [0, -0.3, 0] }],
    goal: { hexokinase: 3 },
    spawn: { every: 2.6, maxFree: 4, life: 22, script: ['glucose', 'glucose', 'ribose', 'glucose'], mix: [['glucose', 3], ['ribose', 1]] },
    decay: 0.9, toxicDrain: 0, startStability: 70,
    env: { temp: 37, pH: 7.4 },
  },
  {
    id: 'two-jobs',
    name: 'Two Jobs',
    brief: 'Toxic peroxide (pink) is building up. Keep fuelling the cell and feed the peroxide to the Waste cleaner.',
    enzymes: [{ kind: 'hexokinase', at: [-3.4, -0.2, 0] }, { kind: 'catalase', at: [3.4, -0.2, 0] }],
    goal: { hexokinase: 4, catalase: 3 },
    spawn: { every: 2.2, maxFree: 6, life: 20, script: ['peroxide', 'glucose'], mix: [['glucose', 3], ['peroxide', 2], ['ribose', 1]] },
    decay: 1.2, toxicDrain: 0.9, startStability: 70,
    env: { temp: 37, pH: 7.4 },
  },
  {
    id: 'look-alikes',
    name: 'Look-alikes',
    brief: 'Same shape is not enough: the Fuel maker\'s pocket is charged, so it wants charged pyruvate, not neutral lactate.',
    enzymes: [
      { kind: 'hexokinase', at: [-4.2, -0.6, 0] },
      { kind: 'pdh', at: [0, 1.0, -0.4] },
      { kind: 'catalase', at: [4.2, -0.6, 0] },
    ],
    goal: { hexokinase: 3, pdh: 3, catalase: 2 },
    spawn: { every: 1.9, maxFree: 7, life: 18, script: ['pyruvate', 'lactate'], mix: [['glucose', 3], ['pyruvate', 3], ['lactate', 2], ['peroxide', 2], ['ribose', 1]] },
    decay: 1.4, toxicDrain: 1.0, startStability: 70,
    env: { temp: 37, pH: 7.4 },
  },
  {
    id: 'energy-coin',
    name: 'Energy Coin',
    brief: 'The Sugar tagger now spends one ATP (green) per sugar. Load an ATP into it first, then the sugar.',
    enzymes: [{ kind: 'hexokinase', at: [-3.0, -0.2, 0], needsCofactor: true }, { kind: 'pdh', at: [3.0, -0.2, 0] }],
    goal: { hexokinase: 4, pdh: 3 },
    spawn: { every: 1.9, maxFree: 7, life: 20, script: ['atp', 'glucose'], mix: [['glucose', 3], ['atp', 3], ['pyruvate', 2], ['lactate', 1]] },
    decay: 1.4, toxicDrain: 1.0, startStability: 70,
    env: { temp: 37, pH: 7.4 },
  },
  {
    id: 'fever',
    name: 'Fever',
    brief: 'Fever! At 41 degrees the enzymes start to unfold and slow down. Every reaction counts.',
    enzymes: [
      { kind: 'hexokinase', at: [-4.2, -0.5, 0], needsCofactor: true },
      { kind: 'pdh', at: [0, 1.0, -0.4] },
      { kind: 'catalase', at: [4.2, -0.5, 0] },
    ],
    goal: { hexokinase: 3, pdh: 3, catalase: 3 },
    spawn: { every: 1.7, maxFree: 8, life: 18, script: ['peroxide', 'atp'], mix: [['glucose', 3], ['atp', 2], ['pyruvate', 2], ['peroxide', 3], ['lactate', 1], ['ribose', 1]] },
    decay: 1.3, toxicDrain: 1.1, startStability: 75,
    env: { temp: 41, pH: 7.3 },
  },
];
