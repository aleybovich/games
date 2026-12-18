// What a ship can be fitted with, and what the fitted ship can do. Pure.

export const FUEL_TANK_LY = 7;
export const FUEL_PRICE_PER_LY = 8;
export const HULL_REPAIR_PRICE = 3;       // credits per hull point
export const MISSILE_PRICE = 40;
export const MISSILE_RACK = 4;
export const GALACTIC_DRIVE_PRICE = 5000;
export const GALACTIC_DRIVE_TECH = 10;
export const SHOCK_CHARGE_PRICE = 900;
export const SHOCK_CHARGE_TECH = 7;

/** Lasers. `dmg` per bolt, `cd` seconds between bolts, `heat` per bolt (100 overheats), `rock` damage factor on asteroids. */
export const LASERS = {
  pulse: { name: 'Pulse Laser', dmg: 9, cd: 0.2, heat: 6, col: 0x47ffd6, price: 0, tech: 1, rock: 0.4, desc: 'Reliable twin bolts. Gets the job done.' },
  mining: { name: 'Mining Laser', dmg: 6, cd: 0.16, heat: 4.4, col: 0xffa23a, price: 800, tech: 3, rock: 3, desc: 'Cracks asteroids into ore you can scoop. Poor in a fight.' },
  burst: { name: 'Burst Laser', dmg: 8, cd: 0.1, heat: 4.6, col: 0x63b3ff, price: 1600, tech: 4, rock: 0.4, desc: 'Double the rate of fire, runs cooler per shot.' },
  beam: { name: 'Beam Laser', dmg: 12, cd: 0.085, heat: 4.2, col: 0xff5fd2, price: 4800, tech: 8, rock: 0.5, desc: 'A searing stream that shreds light fighters.' },
  lance: { name: 'Military Lance', dmg: 20, cd: 0.08, heat: 3.9, col: 0xffd45a, price: 13500, tech: 11, rock: 0.6, desc: 'Navy-grade. Nothing in the Black is safe.' },
};

export const UPGRADES = [
  { id: 'bay', name: 'Large Cargo Bay', desc: 'Hold grows from 20 t to 35 t.', price: 420, tech: 2 },
  { id: 'scoop', name: 'Fuel Scoop', desc: 'Skim close to a star to refuel for free. Watch the heat.', price: 650, tech: 3 },
  { id: 'pod', name: 'Escape Pod', desc: 'When the hull fails you eject. Insurance replaces the ship; the cargo is lost.', price: 1000, tech: 4 },
  { id: 'ecm', name: 'ECM Jammer', desc: 'Destroys incoming missiles on demand.', price: 900, tech: 5 },
  { id: 'aft', name: 'Aft Laser Mount', desc: 'A copy of your fitted laser facing backwards. Fires in the rear view.', price: 1500, tech: 5 },
  { id: 'shield', name: 'Shield Booster', desc: 'Shield capacity +60%.', price: 2600, tech: 6 },
  { id: 'engine', name: 'Thruster Overhaul', desc: 'Top speed +30%, sharper turning, longer afterburner.', price: 2900, tech: 7 },
  { id: 'hull', name: 'Reinforced Hull', desc: 'Hull strength +50%.', price: 3100, tech: 8 },
  { id: 'energy', name: 'Fusion Cell', desc: 'Shields recharge twice as fast and lasers cool quicker.', price: 3800, tech: 9 },
];

/** The numbers of the player's ship with its upgrades (`up` is the career's map of fitted upgrade ids). */
export function shipStats(up = {}) {
  return {
    maxShield: up.shield ? 160 : 100,
    maxHull: up.hull ? 150 : 100,
    maxSpeed: up.engine ? 430 : 330,
    turn: up.engine ? 1.15 : 1,
    regen: up.energy ? 17 : 8.5,      // shield points per second
    cool: up.energy ? 44 : 30,        // laser heat shed per second
    cap: up.bay ? 35 : 20,            // cargo hold, tonnes
    boost: up.engine ? 5 : 3.5,       // seconds of afterburner in a full tank
  };
}

/** Kill counts at which a combat rank is earned. */
export const RANKS = [[0, 'Rookie'], [4, 'Drifter'], [12, 'Gunhand'], [28, 'Wingman'], [55, 'Veteran'], [100, 'Ace'], [180, 'Hunter'], [320, 'Reaper'], [550, 'Starward']];
export function rankOf(kills) {
  let rank = 0;
  for (let i = 0; i < RANKS.length; i++) if (kills >= RANKS[i][0]) rank = i;
  return rank;
}

/** Legal standing: 0 clean; from WANTED_AT the wardens shoot on sight and stations refuse you. */
export const WANTED_AT = 40;
export const legalName = legal => (legal < 1 ? 'Clean' : legal < WANTED_AT ? 'Flagged' : 'Outlaw');
