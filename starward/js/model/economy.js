// Markets. A good's price in a system depends on what the system makes and what it lacks (ECONOMIES in
// galaxy.js), a fixed local quirk, a slow daily drift, whatever is going on there, and what the player's own
// trading has done to it lately. Pure.
import { hashf, clamp } from './rng.js';
import { LAWFUL_FROM, eventAt } from './galaxy.js';

/**
 * Goods. `m` is the price shift in each of the eight economies, in the order of ECONOMIES:
 * agrarian, mining, refinery, industrial, high-tech, resort, garrison, frontier.
 * Negative: made there, cheap and plentiful. Positive: wanted there.
 */
export const GOODS = [
  { id: 'grain', n: 'Grain', b: 18, m: [-0.45, 0.3, 0.15, 0.2, 0.25, 0.15, 0.25, 0.4] },
  { id: 'textiles', n: 'Textiles', b: 26, m: [-0.35, 0.15, 0.05, -0.05, 0.15, 0.2, 0.15, 0.35] },
  { id: 'spirits', n: 'Spirits', b: 36, m: [-0.35, 0.35, 0.15, 0.1, 0.1, 0.4, 0.25, 0.3] },
  { id: 'pelts', n: 'Pelts', b: 55, m: [-0.3, 0.05, 0.05, 0.1, 0.25, 0.45, 0, -0.2] },
  { id: 'ore', n: 'Ore', b: 14, m: [0.1, -0.45, 0.4, 0.25, 0.1, 0, 0.1, -0.25] },
  { id: 'alloys', n: 'Alloys', b: 42, m: [0.2, 0.1, -0.4, 0.25, 0.3, 0.1, 0.35, 0.35], tech: 2 },
  { id: 'machinery', n: 'Machinery', b: 68, m: [0.4, 0.35, 0.15, -0.4, -0.1, 0.1, 0.2, 0.45], tech: 4 },
  { id: 'medicine', n: 'Medicine', b: 64, m: [0.3, 0.3, 0.2, 0.15, -0.35, 0.2, 0.45, 0.5], tech: 3 },
  { id: 'electronics', n: 'Electronics', b: 86, m: [0.3, 0.25, 0.2, 0.05, -0.4, 0.25, 0.3, 0.45], tech: 6 },
  { id: 'luxuries', n: 'Luxuries', b: 98, m: [0.15, 0.25, 0.1, -0.25, -0.1, 0.45, 0.1, 0.3], tech: 5 },
  { id: 'robotics', n: 'Robotics', b: 140, m: [0.35, 0.4, 0.2, 0.1, -0.4, 0.1, 0.35, 0.4], tech: 8 },
  { id: 'weapons', n: 'Weapons', b: 112, m: [0.25, 0.2, 0.1, -0.35, -0.05, 0, 0.45, 0.45], tech: 7, restricted: true },
  { id: 'stims', n: 'Stims', b: 118, m: [-0.35, 0.3, 0.2, 0.25, 0.2, 0.45, 0.15, -0.1], restricted: true },
  { id: 'gold', n: 'Gold', b: 150, m: [0.05, -0.3, -0.1, 0.1, 0.15, 0.3, 0, -0.15] },
  { id: 'gems', n: 'Gemstones', b: 185, m: [0.1, -0.35, 0, 0.05, 0.2, 0.4, 0, -0.2] },
  { id: 'relics', n: 'Xeno Relics', b: 520, m: [0, 0, 0, 0, 0.25, 0.2, 0.1, -0.1], rare: true },
];
export const GOOD_INDEX = Object.fromEntries(GOODS.map((good, k) => [good.id, k]));

const LOCAL_QUIRK = 0.18;   // a system's fixed price habit, +-9 %
const DAILY_DRIFT = 0.16;   // day-to-day wobble, +-8 %
const SELL_SPREAD = 0.93;   // stations buy back a little under their asking price
const MAX_STOCK_T = 72;

export function isContraband(good, system) {
  return !!good.restricted && system.gov >= LAWFUL_FROM;
}

const MARKET_DEPTH_T = 160;  // how many tonnes of the player's own trading move a price by about a third
const MOVED_FLOOR = 0.6, MOVED_CEILING = 1.5;
/** How the player's own trading has moved a price: selling `moved` tonnes there (+) pushes it down, buying (-) up. */
export const movedFactor = moved => clamp(Math.exp(-moved / MARKET_DEPTH_T), MOVED_FLOOR, MOVED_CEILING);

/**
 * The whole market of a system on a day: one { price, sell, qty, shift, event, moved } per good, in GOODS order.
 * `opts` carries what a living galaxy knows (see living.js: marketTerms):
 *   event  what is going on there, in place of the system's own eventAt (null: nothing);
 *   moved  tonnes per good the player has sold (+) or bought (-) there and that the market still feels;
 *   terms  what the player pays, as a multiplier, from their standing with whoever holds the system.
 */
export function marketFor(galaxy, system, day, opts = {}) {
  const event = opts.event !== undefined ? opts.event : eventAt(galaxy.index, system.i, day);
  const terms = opts.terms || 1;
  return GOODS.map((good, k) => {
    const shift = good.m[system.econ];
    const quirk = (hashf(galaxy.index, system.i, k, 999) - 0.5) * LOCAL_QUIRK;
    const drift = (hashf(galaxy.index, system.i, k, day) - 0.5) * DAILY_DRIFT;
    const eventPrice = event && event.price[good.id] ? event.price[good.id] : 1;
    const moved = opts.moved ? opts.moved[k] || 0 : 0;
    const base = good.b * (1 + shift) * (1 + quirk + drift) * eventPrice * movedFactor(moved);
    const price = Math.max(2, Math.round(base * terms));
    // stock follows production: plenty where it is made, a trickle where it is wanted
    let qty = clamp((0.42 - shift) * 46 + hashf(galaxy.index, system.i, k, day + 7) * 14, 0, MAX_STOCK_T);
    if (event) qty *= event.stock;
    if (good.tech && system.tech < good.tech) qty = 0;
    if (isContraband(good, system)) qty = 0;
    if (good.rare) qty = 0;
    // what the player sold here is on the shelves; what they bought is gone until the market recovers
    qty = clamp(qty + moved, 0, MAX_STOCK_T * 2);
    return { price, sell: Math.max(1, Math.round(base * SELL_SPREAD * (2 - terms))), qty: Math.round(qty), shift, event: eventPrice !== 1, moved };
  });
}

/**
 * What trading `tonnes` of one good costs (side 'buy') or pays (side 'sell') in all, when every tonne moves the
 * price for the next. No money is to be made buying and selling back: each tonne bought dearer, each sold cheaper.
 */
export function quote(galaxy, system, day, opts, goodIndex, tonnes, side) {
  const moved = (opts.moved ? opts.moved.slice() : new Array(GOODS.length).fill(0));
  let total = 0;
  for (let n = 0; n < tonnes; n++) {
    const line = marketFor(galaxy, system, day, { ...opts, moved })[goodIndex];
    total += side === 'buy' ? line.price : line.sell;
    moved[goodIndex] += side === 'buy' ? -1 : 1;
  }
  return total;
}
/** The most tonnes of a good that `credits` buys, given stock and hold space: { tonnes, total }. */
export function affordable(galaxy, system, day, opts, goodIndex, credits, limit) {
  const moved = (opts.moved ? opts.moved.slice() : new Array(GOODS.length).fill(0));
  let total = 0, tonnes = 0;
  while (tonnes < limit) {
    const line = marketFor(galaxy, system, day, { ...opts, moved })[goodIndex];
    if (total + line.price > credits) break;
    total += line.price; tonnes++;
    moved[goodIndex] -= 1;
  }
  return { tonnes, total };
}

/** Rough profit per tonne of carrying `good` from one system to another on a day (ignores stock). */
export function routeMargin(galaxy, from, to, day, goodIndex, optsOf = () => ({})) {
  const here = marketFor(galaxy, from, day, optsOf(from))[goodIndex];
  const there = marketFor(galaxy, to, day, optsOf(to))[goodIndex];
  return here.qty > 0 ? there.sell - here.price : -Infinity;
}

/** The best few things to carry from `from` to `to`: [{ good, margin }], most profitable first. */
export function bestCargoes(galaxy, from, to, day, count = 3, optsOf = () => ({})) {
  const buy = marketFor(galaxy, from, day, optsOf(from));
  const sell = marketFor(galaxy, to, day, optsOf(to));
  return GOODS
    .map((good, k) => ({ good, margin: buy[k].qty > 0 && !isContraband(good, to) ? sell[k].sell - buy[k].price : -Infinity }))
    .filter(row => row.margin > 0)
    .sort((a, b) => b.margin - a.margin)
    .slice(0, count);
}
