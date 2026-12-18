// The living galaxy as the game meets it: keeps the career's world on today's date, and tells it (and the
// player) what the player has just done. The rules themselves are in model/living.js.
import {
  newWorld, advanceWorld, factionsOf, ownerOf, siegeAt, conditionAt, piracyAt, standing, marketTerms,
  recordTrade, recordKill, recordSmuggling, recordContract, newsFor,
} from '../model/living.js';
import { game, galaxyNow } from './state.js';
import { msg } from './bus.js';

/** The career's world, in the galaxy the player is in and on today's date. */
export function worldNow() {
  const S = game.S, galaxy = galaxyNow();
  if (!S.world || S.world.gal !== S.gal) S.world = newWorld(galaxy, S.day);
  else if (S.world.day < S.day) advanceWorld(S.world, galaxy, S.day);
  return S.world;
}

export const factions = () => factionsOf(galaxyNow());
/** The power that holds a system (the unclaimed 'power' where nobody does). */
export const holderOf = systemIndex => factions()[ownerOf(worldNow(), systemIndex)];
export const standingWith = factionId => standing(worldNow(), factionId);
export const conditionOf = systemIndex => conditionAt(worldNow(), galaxyNow(), systemIndex, game.S.day);
export const siegeOf = systemIndex => siegeAt(worldNow(), systemIndex);
export const piracyOf = systemIndex => piracyAt(worldNow(), galaxyNow(), systemIndex, game.S.day);
/** What a market needs to know about a system today: pass it to economy.marketFor. Takes a system or its index. */
export const termsOf = system => marketTerms(worldNow(), galaxyNow(), typeof system === 'number' ? system : system.i, game.S.day);
export const newsHere = () => newsFor(worldNow(), galaxyNow(), game.S.sys, game.S.day, { count: 80 });

/**
 * Copies what the flight code asks about every frame onto game.world: what is going on here, who holds the
 * place, who is blockading it, and which of them will shoot at the player. Run on arrival and after anything
 * the player does that could change it.
 */
export function refreshSystem() {
  const world = game.world;
  if (!game.S || !world.sys || world.deep) { world.event = null; world.holder = null; world.siege = null; world.wardensHostile = false; world.navyHostile = false; return; }
  const index = world.sys.i;
  world.event = conditionOf(index);
  world.holder = holderOf(index);
  world.siege = siegeOf(index);
  world.wardensHostile = standingWith(world.holder.id).hostile;
  world.navyHostile = !!world.siege && standingWith(world.siege.by).value < NAVY_FIRES_BELOW;
}
const NAVY_FIRES_BELOW = -15;   // a blockading fleet fires on pilots its power distrusts: blockade runners, mostly

/** Pays and announces what came of something the player did. */
function announce(outcomes) {
  const S = game.S;
  for (const outcome of outcomes) {
    if (outcome.bonus) { S.credits += outcome.bonus; S.earned += outcome.bonus; }
    msg(outcome.text + (outcome.bonus ? ` · +${outcome.bonus.toLocaleString('en-US')} cr` : ''), outcome.kind === 'raiders' ? 'warn' : 'good');
  }
}

/** The player sold (`tonnes` > 0) or bought (< 0) a good at the station they are docked at, for `credits` in all. */
export function traded(goodIndex, tonnes, credits) {
  announce(recordTrade(worldNow(), galaxyNow(), game.S.sys, goodIndex, tonnes, credits, game.S.day));
  refreshSystem();
}
/** The player destroyed a ship in the system they are in. */
export function killed(ship) {
  if (game.world.deep || !game.world.sys) return;
  announce(recordKill(worldNow(), galaxyNow(), game.S.sys, ship.role, game.S.day, ship.faction || 0));
  refreshSystem();
}
export function smuggled(tonnes) { recordSmuggling(worldNow(), game.S.sys, tonnes); refreshSystem(); }
export function contractDone() { recordContract(worldNow(), game.S.sys); refreshSystem(); }
