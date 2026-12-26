// The five-storey panel block as a parts-list module (model/parts.js): the owner's courtyard model taken over part
// for part: panels, window frames, balconies with their railings and glazing, stair windows, doors under
// canopies, roof vents and downpipes. What the game adds is size: the block is made of sections, one staircase each
// (five bays: flat, balcony, stairs, balcony, flat), a longer block is more of them and never a stretched one, and
// it can be built with fewer storeys. It stands on y = 0 with its doors to +z, its middle on the origin. Pure.

const WHITE = 0xf9f6eb, IRON = 0x405451, BASE = 0x77817b, CORE = 0xa19787;
const GLASS = [0x49606a, 0x66828b, 0x374e59, 0x92a6aa, 0x596e76];
const RAIL = [0x749399, 0xc8bbb0, 0xa86650, 0xf1ece0, 0x69857d];
const PLASTER = [0xd6ccba, 0xe6ddca, 0xdcd3c3, 0xe1d8c5, 0xd4c9b8];
export const BAY_M = 3.6, SECTION_BAYS = 5, STOREY_M = 2.8, STOREYS = 5, PLINTH_M = 0.6, HALF_Z = 5;
const FOOT_M = 3;                     // the plinth goes this far under the ground, so a slope shows no daylight

/** The colours that are the block's walls: what the game may wash differently on the next block. */
export const WASHES = [[CORE, ...PLASTER]];
/** The paints of its balcony fronts: the game paints each balcony one of them. */
export const BALCONY_PAINTS = RAIL;

/** The parts of a block. sections: how many staircases long (2: the 36 m block as it was made); floors: 5 or fewer. */
export function build(add, { sections = 2, floors = STOREYS } = {}) {
  const glass = new Set(GLASS);
  const box = (x, y, z, w, h, d, c, tag) => add.box(x, y, z, w, h, d, c, tag || (glass.has(c) ? 'glass' : 'fine'));
  const bays = sections * SECTION_BAYS, half = bays * BAY_M / 2, top = PLINTH_M + floors * STOREY_M;
  box(0, -FOOT_M / 2, 0, 2 * half + 0.2, FOOT_M, 10.2, BASE, 'body');
  box(0, (top + 0.6) / 2, 0, 2 * half, top - 0.6, 10, CORE, 'body');
  box(0, 0.32, 0, 2 * half + 0.2, 0.66, 10.2, BASE, 'body');
  for (let floor = 0; floor < floors; floor++) {
    const y = 2 + STOREY_M * floor;
    for (const side of [-1, 1]) {
      for (let bay = 0; bay < bays; bay++) {
        const x = (bay + 0.5) * BAY_M - half, inSection = bay % SECTION_BAYS;
        const variant = (bay * 7 + floor * 3 + (side + 1) * 2) % 13;
        const panelBox = (dx, dy, z, w, h, d, c, tag) => box(x + dx, y + dy, side * (5 + z), w, h, d, c, tag);
        panelBox(0, 0, 0, 3.565, 2.76, 0.16, PLASTER[variant % 5], 'open');
        // the stairs: a door under a canopy at the ground, a window at every landing
        if (side === 1 && inSection === 2) {
          if (!floor) {
            panelBox(0, -0.27, 0.14, 1.65, 2.2, 0.18, IRON, 'open');
            panelBox(-0.3, -0.28, 0.25, 0.78, 1.92, 0.05, 0x264c49, 'open');
            panelBox(0.18, -0.26, 0.3, 0.06, 0.42, 0.08, WHITE);
            panelBox(0, 1, 0.72, 2.9, 0.19, 1.63, BASE, 'open');
            for (let n = 0; n < 3; n++) panelBox(0, -1.5 - n * 0.2, 1 + n * 0.29, 2.55, 0.2, 2 + n * 0.58, 0xada99e);
            panelBox(1.21, 0.37, 0.12, 0.59, 0.36, 0.1, 0x245584);
            continue;
          }
          panelBox(0, -0.6, 0.12, 1.55, 1.22, 0.1, WHITE, 'open');
          panelBox(0, -0.6, 0.18, 1.4, 1.06, 0.05, GLASS[variant % 5]);
          panelBox(0, -0.6, 0.22, 0.06, 1.1, 0.05, WHITE);
          continue;
        }
        // a flat's window: its frame, its panes, its sill
        const hasBalcony = floor > 0 && (inSection === 1 || inSection === 3), w = hasBalcony ? 2.31 : 1.86;
        panelBox(0, 0.08, 0.1, w + 0.19, 1.74, 0.09, 0x897f71, 'open');
        panelBox(0, 0.08, 0.16, w, 1.6, 0.1, WHITE, 'open');
        panelBox(0, 0.08, 0.22, w - 0.16, 1.45, 0.04, GLASS[variant % 5]);
        for (const a of [-1, 1]) panelBox((a * w) / 6, 0.08, 0.26, 0.065, 1.5, 0.055, WHITE);
        panelBox(0, 0.5, 0.26, w, 0.055, 0.055, WHITE);
        panelBox(0, -0.76, 0.25, w + 0.2, 0.09, 0.38, WHITE);
        // an air conditioner under some windows
        if (!hasBalcony && variant % 4 === 0) {
          panelBox(1.35, -0.66, 0.29, 0.7, 0.46, 0.42, WHITE);
          for (let a = -2; a <= 2; a++) panelBox(1.4 + a * 0.075, -0.66, 0.51, 0.032, 0.33, 0.04, BASE);
        }
        if (!hasBalcony) continue;
        // a balcony: its slab, its painted front, some glazed in
        panelBox(0, -1.29, 0.69, 2.97, 0.18, 1.42, BASE, 'open');
        const c = RAIL[variant % 5];
        panelBox(0, -0.72, 1.33, 2.88, 1, 0.09, c, 'open');
        for (let n = -6; n <= 6; n++) panelBox(n * 0.21, -0.72, 1.39, 0.025, 0.96, 0.03, variant % 2 ? WHITE : BASE);
        panelBox(0, -0.18, 1.35, 2.95, 0.08, 0.15, IRON);
        for (const a of [-1, 1]) panelBox(a * 1.4, -0.72, 0.73, 0.09, 1, 1.24, c);
        if (variant % 3) {
          panelBox(0, 0.55, 1.32, 2.89, 1.44, 0.1, GLASS[(variant + 1) % 5]);
          for (let n = -2; n <= 2; n++) panelBox(n * 0.7, 0.55, 1.4, 0.075, 1.49, 0.08, WHITE);
          for (const a of [-1, 1]) panelBox(a * 1.4, 0.55, 0.73, 0.09, 1.44, 1.18, GLASS[variant % 5]);
          panelBox(0, 1.3, 0.74, 3, 0.12, 1.46, WHITE);
          panelBox(0, -0.16, 1.41, 2.9, 0.09, 0.07, WHITE);
        } else if (variant === 3) {
          // a flag hung over the rail
          panelBox(0, -0.5, 1.46, 1.46, 0.4, 0.04, 0x2261ad);
          panelBox(0, -0.9, 1.46, 1.46, 0.4, 0.04, 0xffce35);
        }
      }
    }
    // the blind ends: three panels a storey
    for (const a of [-1, 1]) for (let n = -1; n <= 1; n++) box(a * half, y, n * 3.33, 0.15, 2.76, 3.3, PLASTER[(floor + n + 2) % 5], 'open');
  }
  // the roof, vents along it, a downpipe at every joint
  box(0, top + 0.13, 0, 2 * half + 0.65, 0.33, 10.57, 0xebe5d6, 'body');
  box(0, top + 0.36, 0, 2 * half + 0.73, 0.15, 10.65, IRON, 'body');
  for (let k = 0; k < sections; k++) {
    const cx = (k + 0.5) * SECTION_BAYS * BAY_M - half;
    for (const dx of [-5, 0, 5]) {
      box(cx + dx, top + 0.95, 0, 1.48, 1.1, 1, BASE);
      box(cx + dx, top + 1.53, 0, 1.7, 0.12, 1.23, IRON);
    }
  }
  for (let k = 0; k <= sections; k++) {
    const x = k === 0 ? 0.25 - half : k === sections ? half - 0.25 : k * SECTION_BAYS * BAY_M - half;
    box(x, top / 2 + 0.3, 5.25, 0.14, top - 0.2, 0.15, BASE);
  }
}
