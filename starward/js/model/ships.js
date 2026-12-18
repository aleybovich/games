// The ships other pilots fly, as numbers. Pure.

/**
 * hp/sh: hull and shield. speed m/s, turn rad/s. dmg per bolt, rate seconds between bolts in a burst.
 * bounty [min, max] credits. r: hit radius, m. skill 0..1: how well the pilot aims and flies.
 * ecm: chance per second to jam an incoming missile. missiles: chance to carry one.
 */
export const SHIPS = {
  wasp: { label: 'Wasp', hp: 40, sh: 16, speed: 345, turn: 1.9, dmg: 4, rate: 0.28, bounty: [20, 45], r: 11, col: 0xffe06a, skill: 0.2 },
  jackal: { label: 'Jackal', hp: 90, sh: 45, speed: 270, turn: 1.35, dmg: 6, rate: 0.3, bounty: [40, 95], r: 18, col: 0xff5a3c, skill: 0.35 },
  talon: { label: 'Talon', hp: 170, sh: 90, speed: 240, turn: 1.05, dmg: 8, rate: 0.34, bounty: [90, 190], r: 24, col: 0xff7a2a, skill: 0.5, missiles: 0.5, ecm: 0.25 },
  mule: { label: 'Mule Freighter', hp: 200, sh: 60, speed: 190, turn: 0.7, dmg: 5, rate: 0.6, bounty: [0, 0], r: 32, col: 0xffc35a, skill: 0.2 },
  drover: { label: 'Drover Hauler', hp: 420, sh: 120, speed: 150, turn: 0.42, dmg: 5, rate: 0.7, bounty: [0, 0], r: 56, col: 0xffc35a, skill: 0.2 },
  warden: { label: 'System Warden', hp: 220, sh: 130, speed: 330, turn: 1.5, dmg: 9, rate: 0.26, bounty: [0, 0], r: 22, col: 0x58a6ff, skill: 0.7 },
  lancer: { label: 'Lancer', hp: 200, sh: 160, speed: 350, turn: 1.6, dmg: 12, rate: 0.5, bounty: [150, 260], r: 22, col: 0xc08aff, skill: 0.8, missiles: 0.7, ecm: 0.5 },
  kryl: { label: 'Kryl Seeker', hp: 300, sh: 200, speed: 360, turn: 1.7, dmg: 11, rate: 0.28, bounty: [380, 520], r: 24, col: 0x8dff5a, skill: 0.85, ecm: 0.6 },
  spore: { label: 'Kryl Spore', hp: 22, sh: 0, speed: 390, turn: 2.3, dmg: 4, rate: 0.4, bounty: [20, 35], r: 9, col: 0x8dff5a, skill: 0.45 },
  boss: { label: 'Wanted', hp: 480, sh: 240, speed: 280, turn: 1.15, dmg: 10, rate: 0.3, bounty: [0, 0], r: 30, col: 0xffcf40, skill: 0.75, missiles: 1, ecm: 0.4 },
};

/** Roles that shoot at the player on sight. */
export const HOSTILE_ROLES = new Set(['pirate', 'kryl', 'wanted']);
/** Roles that the wardens and bounty hunters shoot at. */
export const OUTLAW_ROLES = new Set(['pirate', 'kryl', 'wanted']);

export function isHostile(ship) {
  return ship.target === 'player' || HOSTILE_ROLES.has(ship.role);
}

/** A ship's numbers scaled for a galaxy: later galaxies are tougher and pay more. */
export function scaledStats(type, galaxyIndex) {
  const base = SHIPS[type];
  const tough = 1 + galaxyIndex * 0.12;
  return { ...base, hp: base.hp * tough, sh: base.sh * tough, dmg: base.dmg * (1 + galaxyIndex * 0.08) };
}

export function bountyFor(type, galaxyIndex, roll, eventBonus = 1) {
  const [low, high] = SHIPS[type].bounty;
  if (!high) return 0;
  return Math.round((low + (high - low) * roll) * (1 + galaxyIndex * 0.15) * eventBonus);
}

/** What a destroyed ship leaves behind: the chance of cargo, how many canisters, and of what. */
export function lootFor(role) {
  if (role === 'kryl') return { chance: 0.85, cans: 2, tonnes: 2, goods: ['relics'] };
  if (role === 'wanted') return { chance: 1, cans: 2, tonnes: 2, goods: ['gold', 'gems'] };
  if (role === 'trader') return { chance: 0.75, cans: 3, tonnes: 4, goods: null };
  return { chance: 0.45, cans: 2, tonnes: 2, goods: null };
}
