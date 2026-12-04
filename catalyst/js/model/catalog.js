// What exists in the cell: molecule kinds and enzyme kinds. Pure data, no three.js.
//
// The lock-and-key rule lives here: every enzyme's active site has a `shape` and a `charge`, and a
// molecule fits when both match. The `plain` strings are what a non-scientist reads on screen.

/** Molecule roles: substrate (an enzyme converts it), cofactor (a helper an enzyme loads first),
 *  decoy (fits nothing), product (made by a reaction, exported automatically). */
export const MOLECULES = {
  glucose: {
    role: 'substrate', shape: 'hex', charge: 0, color: 0x3fd8ff,
    name: 'Glucose', plain: 'Sugar ring: the cell\'s main fuel',
  },
  peroxide: {
    role: 'substrate', shape: 'pair', charge: 0, color: 0xff3f7a, toxic: true,
    name: 'Hydrogen peroxide', plain: 'Toxic waste: damages the cell while it floats around',
  },
  pyruvate: {
    role: 'substrate', shape: 'tri', charge: -1, color: 0xffb13b,
    name: 'Pyruvate', plain: 'Broken-down sugar, ready to burn for energy',
  },
  atp: {
    role: 'cofactor', shape: 'ion', charge: -1, color: 0x7dff8f,
    name: 'ATP', plain: 'Energy coin: some enzymes spend one per reaction',
  },
  ribose: {
    role: 'decoy', shape: 'pent', charge: 0, color: 0xb98cff,
    name: 'Ribose', plain: 'Look-alike sugar with a five-sided ring',
  },
  lactate: {
    role: 'decoy', shape: 'tri', charge: 0, color: 0xc9b98c,
    name: 'Lactate', plain: 'Same shape as pyruvate, but no charge',
  },
  // products
  g6p: { role: 'product', shape: 'hex', charge: -2, color: 0x6af0ff, name: 'Glucose-6-phosphate', plain: 'Tagged sugar, trapped in the cell for fuel' },
  water: { role: 'product', shape: 'bent', charge: 0, color: 0x9fd0ff, name: 'Water', plain: 'Harmless water' },
  oxygen: { role: 'product', shape: 'pair', charge: 0, color: 0xffffff, name: 'Oxygen', plain: 'Oxygen gas' },
  acetyl: { role: 'product', shape: 'tri', charge: 0, color: 0xffe08a, name: 'Acetyl-CoA', plain: 'Fuel for the cell\'s power plant' },
  co2: { role: 'product', shape: 'line', charge: 0, color: 0xd0d6e0, name: 'Carbon dioxide', plain: 'Exhaust gas' },
};

/** Enzymes. `optimum` drives the environment mechanic: speed falls off away from it.
 *  `catalysis` is seconds per reaction at full speed. `gain` is stability added per reaction. */
export const ENZYMES = {
  hexokinase: {
    name: 'Hexokinase', plain: 'Sugar tagger',
    site: { shape: 'hex', charge: 0 }, cofactor: 'atp',
    products: ['g6p'], catalysis: 0.9, gain: 14, points: 100,
    optimum: { temp: 37, pH: 7.4 },
    colors: [0x1a49a8, 0x2b8ae0],
    explain: 'Bound and converted! The enzyme clamped shut around the sugar and tagged it with a phosphate, so the cell can burn it.',
  },
  catalase: {
    name: 'Catalase', plain: 'Waste cleaner',
    site: { shape: 'pair', charge: 0 }, cofactor: null,
    products: ['water', 'water', 'oxygen'], catalysis: 0.5, gain: 6, points: 60,
    optimum: { temp: 37, pH: 7.4 },
    colors: [0x941c40, 0xd8434f],
    explain: 'Detoxed! Catalase split the peroxide into water and oxygen, one of the fastest enzymes known.',
  },
  pdh: {
    name: 'Pyruvate dehydrogenase', plain: 'Fuel maker',
    site: { shape: 'tri', charge: -1 }, cofactor: null,
    products: ['acetyl', 'co2'], catalysis: 1.1, gain: 18, points: 140,
    optimum: { temp: 37, pH: 7.4 },
    colors: [0xa0580c, 0xdc9a24],
    explain: 'Converted! The enzyme snipped a carbon off pyruvate, making fuel for the cell\'s power plant.',
  },
};

export function molecule(kind) {
  const def = MOLECULES[kind];
  if (!def) throw new Error(`unknown molecule kind "${kind}"`);
  return def;
}

export function enzyme(kind) {
  const def = ENZYMES[kind];
  if (!def) throw new Error(`unknown enzyme kind "${kind}"`);
  return def;
}
