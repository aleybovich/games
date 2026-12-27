// The campaign: ten nights over the same coast, each starting with what the last one left. What is hit stays hit,
// missiles come out of one store, and there are three helicopters. Pure: plain data in, plain data out; the storage
// is passed in, and every night is worked out from the campaign's own seed, so it is the same after a reload.
//
//   ports     two standing bring in a missile a day
//   power     each one standing keeps its city lit, and Control's radar seeing far
//   bridge    while it stands the repair crews can work: one place a day
//   bases     one that is hit is closed the next night
import { ASSETS, BASES, ENTRIES } from './places.js';
import { AIR, LOAD } from './config.js';
import { makeRandom } from './rng.js';

export const CAMPAIGN_KEY = 'shahedhunter.campaign.v1';
const VERSION = 1;
export const CAMPAIGN = {
  NIGHTS: 10, PLACE_HP: 3, HELIS: 3,
  LOST_AT: 4,                          // so many places destroyed, and the coast cannot be held
  STOCK: 8, STOCK_MAX: 16,             // R-60 in the store on the first evening, and the most it holds
  UNFOUGHT_SHARE: 0.5,                 // of the drones still flying when the helicopter is lost, so many get through
  HELI_MS: 75, SPARE_S: 50,            // a group starts so far out that a helicopter from the base can be there first
  LEAST_KM: 17, MOST_KM: 36,           // and never so far that the night is spent waiting: what is too far to reach is a choice
  POST_SHARE: 0.7,                     // sent to a place alone, Two stops this share of what comes for it, at most
};
const ENTRY_OF = {
  'odesa-port': ['seaSouth'], 'chornomorsk-port': ['seaSouth'], 'pivdennyi-port': ['seaSouth', 'seaSouthEast'], 'odesa-power': ['seaSouth'],
  'ochakiv-harbour': ['seaSouth', 'seaSouthEast'], 'mykolaiv-port': ['seaSouthEast', 'east'], 'mykolaiv-power': ['seaSouthEast', 'east'],
  'varvarivskyi-bridge': ['seaSouthEast', 'crimea'], 'kherson-power': ['crimea', 'east'],
};
/**
 * The ten nights. groups: how many drones in each; together: the first two come at the same time, for places far
 * apart; mix: which kinds, the first of the list as often as it is named; alt: how high, in metres.
 */
export const NIGHTS = [
  { title: 'The first night', words: 'They are feeling out our defences. A small raid, but it will not be the last.', groups: [3, 3], mix: ['geran2', 'geran2', 'gerbera'], alt: [160, 300], sky: 'moonlit', hour: 22.5 },
  { title: 'Foam and tape', words: 'Half of what is coming is decoys. They want us to waste missiles: use the gun.', groups: [4, 5], mix: ['gerbera', 'geran2'], alt: [200, 450], sky: 'fair', hour: 21.2 },
  { title: 'Under the radar', words: 'They are coming in just above the water. Radar will see them late.', groups: [4, 4], mix: ['geran2', 'geran2', 'gerbera'], alt: [45, 70], sky: 'moonlit', hour: 0.5 },
  { title: 'Two places at once', words: 'Two groups at the same time, far apart. You cannot be at both.', groups: [4, 4, 3], together: true, mix: ['geran2', 'geran2', 'gerbera'], alt: [120, 300], sky: 'moonlit', hour: 23.4 },
  { title: 'Jets', words: 'Jets among them tonight. The gun rarely gets a second try at those: keep a missile for each.', groups: [4, 2, 4], jets: 1, mix: ['geran2', 'geran2', 'gerbera'], alt: [150, 400], sky: 'fair', hour: 4.9 },
  { title: 'They found the base', words: 'One group is coming for one of our own bases. If it is hit, it is closed tomorrow.', groups: [4, 4, 4], base: 1, mix: ['geran2', 'geran2', 'gerbera'], alt: [100, 300], sky: 'moonlit', hour: 1.5 },
  { title: 'Time to breathe', words: 'Only a few tonight. A good night to save missiles.', groups: [3, 3], mix: ['gerbera', 'geran2'], alt: [300, 600], sky: 'golden', hour: 19.4 },
  { title: 'Teeth', words: 'Some of these carry a missile that fires backwards. Do not sit behind them, and keep flares ready.', groups: [5, 5, 4], together: true, mix: ['geran2armed', 'geran2', 'geran2', 'gerbera'], alt: [120, 350], sky: 'moonlit', hour: 23.0 },
  { title: 'Everything fast', words: 'Jets and cruise missiles between the slow ones. Missiles for the fast, the gun for the rest.', groups: [4, 2, 4, 2], jets: 1, cruise: 3, mix: ['geran2', 'geran2armed', 'gerbera'], alt: [100, 300], sky: 'fair', hour: 3.8 },
  { title: 'The last night', words: 'Everything they have left. Hold until morning and the coast is ours.', groups: [6, 5, 2, 6, 5], together: true, jets: 2, mix: ['geran2', 'geran2armed', 'geran2', 'gerbera'], alt: [60, 350], sky: 'moonlit', hour: 2.2 },
];

export function newCampaign(seed) {
  const places = {};
  for (const asset of ASSETS) places[asset.id] = CAMPAIGN.PLACE_HP;
  return {
    v: VERSION, seed: seed | 0, night: 1, places, closed: '', stock: CAMPAIGN.STOCK, helis: CAMPAIGN.HELIS,
    kills: 0, wingKills: 0, leaks: 0, over: '',
    base: '', two: 'with', repair: '',         // what was chosen for the night to come; '' is the first of the offered
    last: null,                                // what the last night did (applyNight)
  };
}
export const assetOf = id => ASSETS.find(asset => asset.id === id);
export const baseOf = id => BASES.find(base => base.id === id);
/** The name of what a group comes for: a place, or 'base:<id>'. */
export const goalName = goal => (goal.startsWith('base:') ? baseOf(goal.slice(5)) : assetOf(goal)).name;
export const goalAt = goal => (goal.startsWith('base:') ? baseOf(goal.slice(5)) : assetOf(goal));
const isUp = (campaign, id) => campaign.places[id] > 0;
const upOf = (campaign, kind) => ASSETS.filter(asset => asset.kind === kind && isUp(campaign, asset.id));
export const lostPlaces = campaign => ASSETS.filter(asset => !isUp(campaign, asset.id));
export const openBases = campaign => BASES.filter(base => base.id !== campaign.closed);
const away = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// ---- the night to come ------------------------------------------------------------------------------------------

/**
 * What comes tonight: { title, words, hour, sky, groups: [{ goal, kinds, from, alt, gapS }] }. gapS: seconds after the
 * group before it; the same every time it is asked for one night of one campaign with the same places standing.
 */
export function planNight(campaign) {
  const night = NIGHTS[Math.min(campaign.night, NIGHTS.length) - 1];
  const random = makeRandom(campaign.seed + campaign.night * 7919);
  const pick = list => list[Math.floor(random() * list.length)];
  const standing = ASSETS.filter(asset => isUp(campaign, asset.id));
  const used = [], groups = [];
  night.groups.forEach((size, i) => {
    let goal;
    if (night.base === i) {
      goal = 'base:' + pick(openBases(campaign).filter(base => base.kind === 'farp' || base.id === 'shkilnyi')).id;
    } else {
      // not the same place twice while there are others; of two at once, the second is a long way from the first
      let choice = standing.filter(asset => !used.includes(asset.id));
      if (!choice.length) choice = standing;
      if (night.together && i === 1) {
        const first = goalAt(groups[0].goal), far = choice.filter(asset => away(asset, first) > 45000);
        if (far.length) choice = far;
      }
      const asset = pick(choice);
      goal = asset.id;
      used.push(goal);
    }
    const kinds = [];
    for (let k = 0; k < size; k++) kinds.push(night.jets === i ? 'geran3' : night.cruise === i ? 'kh101' : pick(night.mix));
    const fast = AIR[kinds[0]].speedMs > 100;
    if (!fast && kinds.every(kind => kind === 'gerbera')) kinds[0] = 'geran2';
    const [low, high] = night.jets === i ? [2300, 2900] : night.cruise === i ? [120, 180] : night.alt;
    groups.push({
      goal, kinds, from: goal.startsWith('base:') ? 'seaSouth' : pick(ENTRY_OF[goal]), alt: Math.round(low + random() * (high - low)),
      gapS: i === 0 || (night.together && i === 1) ? 0 : Math.round(120 + random() * 50),
    });
  });
  return { title: night.title, words: night.words, hour: night.hour, sky: night.sky, groups };
}
/** The open bases, the nearest to where the first group is going first. */
export function basesFor(campaign, plan) {
  const first = goalAt(plan.groups[0].goal);
  return openBases(campaign).map(base => ({ base, km: away(base, first) / 1000 })).sort((a, b) => a.km - b.km);
}
/** The places the repair crew could go to: hit but standing, the worst first. None with the bridge down. */
export function repairable(campaign) {
  if (!upOf(campaign, 'bridge').length) return [];
  return ASSETS.filter(asset => isUp(campaign, asset.id) && campaign.places[asset.id] < CAMPAIGN.PLACE_HP).sort((a, b) => campaign.places[a.id] - campaign.places[b.id]);
}
/** The places Two could be sent to alone: tonight's, one each. */
export const postsFor = plan => [...new Set(plan.groups.filter(group => AIR[group.kinds[0]].speedMs < 100).map(group => group.goal))];
/** What was chosen, or the first on offer where the choice is no longer there. */
export function choices(campaign, plan = planNight(campaign)) {
  const bases = basesFor(campaign, plan), repairs = repairable(campaign);
  return {
    base: bases.some(one => one.base.id === campaign.base) ? campaign.base : bases[0].base.id,
    two: postsFor(plan).includes(campaign.two) ? campaign.two : 'with',
    repair: repairs.some(asset => asset.id === campaign.repair) ? campaign.repair : repairs.length ? repairs[0].id : '',
  };
}
/** Control's radar reaches this share of its full range: a third for each power plant, and a little with none. */
export const radarShare = campaign => Math.max(0.2, upOf(campaign, 'power').length / 3);
export const supplyOf = campaign => Math.ceil(upOf(campaign, 'port').length / 2);

/** Everything createSim needs to fly the night (its option `night`): plain data. */
export function nightOf(campaign) {
  const plan = planNight(campaign), chosen = choices(campaign, plan), base = baseOf(chosen.base);
  const places = { ...campaign.places };
  if (chosen.repair) places[chosen.repair] += 1;
  const groups = plan.groups.map(group => {
    const goal = goalAt(group.goal), speed = AIR[group.kinds[0]].speedMs;
    const inTime = (away(goal, base) / CAMPAIGN.HELI_MS + CAMPAIGN.SPARE_S) * speed / 1000;
    const km = Math.min(CAMPAIGN.MOST_KM * Math.max(1, speed / 60), Math.max(CAMPAIGN.LEAST_KM, inTime));
    return { ...group, startKm: km };
  });
  const coming = groups.filter(group => group.goal === chosen.two).reduce((sum, group) => sum + group.kinds.length, 0);
  const post = chosen.two === 'with' ? null : { goal: chosen.two, x: goalAt(chosen.two).x, z: goalAt(chosen.two).z, most: Math.max(1, Math.round(coming * CAMPAIGN.POST_SHARE)), name: goalName(chosen.two) };
  return {
    number: campaign.night, title: plan.title, hour: plan.hour, sky: plan.sky, baseId: chosen.base, groups, places, placeHp: CAMPAIGN.PLACE_HP,
    closed: campaign.closed, stock: campaign.stock, radar: radarShare(campaign), post, repaired: chosen.repair,
  };
}

// ---- the morning after ------------------------------------------------------------------------------------------

/**
 * What a flown night leaves behind. sim: the finished sortie. A helicopter that is lost leaves the drones still
 * flying, and the ones still to come, to the guns on the ground, who stop about half. Changes the campaign; its
 * `last` says what happened: { night, title, kills, wingKills, leaks, unfought, hits: [{ id, lost }], closed, heliLost, supply, used }.
 */
export function applyNight(campaign, sim) {
  if (campaign.over) return campaign;
  const random = makeRandom(campaign.seed + campaign.night * 104729);
  const night = sim.mission.night, before = { ...campaign.places };
  const heliLost = sim.mission.result !== 'won';
  for (const asset of sim.assets) campaign.places[asset.id] = Math.min(CAMPAIGN.PLACE_HP, Math.max(0, asset.hp));
  let closed = (sim.bases.find(base => base.id !== night.closed && base.closedUntil > sim.t) || { id: '' }).id, unfought = 0;
  if (heliLost) {
    const flying = sim.ents.filter(ent => ent.alive && ent.cls === 'air' && ent.goalAsset && AIR[ent.kind].warheadKg > 0).map(ent => ent.goalAsset);
    for (const group of night.groups.slice(sim.mission.spawnIndex)) for (const kind of group.kinds) if (AIR[kind].warheadKg > 0) flying.push(group.goal);
    for (const goal of flying) {
      if (random() >= CAMPAIGN.UNFOUGHT_SHARE) continue;
      unfought += 1;
      if (goal.startsWith('base:')) closed = goal.slice(5);
      else campaign.places[goal] = Math.max(0, campaign.places[goal] - 1);
    }
    campaign.helis -= 1;
  }
  const kills = Object.keys(sim.kills).reduce((sum, kind) => sum + (AIR[kind] ? sim.kills[kind] : 0), 0);
  const hits = ASSETS.filter(asset => campaign.places[asset.id] < (night.places[asset.id] || 0)).map(asset => ({ id: asset.id, lost: campaign.places[asset.id] === 0 }));
  const stockWas = campaign.stock, left = sim.store + (heliLost ? 0 : sim.heli.aam);
  const supply = Math.max(0, Math.min(supplyOf(campaign), CAMPAIGN.STOCK_MAX - left));       // what the store has room for
  campaign.stock = left + supply;
  campaign.closed = closed;
  campaign.kills += kills;
  campaign.wingKills += sim.wing ? sim.wing.kills : 0;
  campaign.leaks += sim.leaks + unfought;
  campaign.last = {
    night: campaign.night, title: night.title, kills, wingKills: sim.wing ? sim.wing.kills : 0, leaks: sim.leaks, unfought, hits, closed, heliLost, supply,
    used: Math.max(0, stockWas + supply - campaign.stock), repaired: night.places[night.repaired] > before[night.repaired] ? night.repaired : '',
  };
  campaign.night += 1;
  campaign.repair = '';
  campaign.two = 'with';
  if (lostPlaces(campaign).length >= CAMPAIGN.LOST_AT) campaign.over = 'places';
  else if (campaign.helis <= 0) campaign.over = 'helis';
  else if (campaign.night > CAMPAIGN.NIGHTS) campaign.over = 'won';
  return campaign;
}

// ---- kept between visits ----------------------------------------------------------------------------------------

export function loadCampaign(storage) {
  try {
    const saved = JSON.parse(storage.getItem(CAMPAIGN_KEY));
    const fine = saved && saved.v === VERSION && saved.places && ASSETS.every(asset => Number.isFinite(saved.places[asset.id])) && Number.isFinite(saved.night) && Number.isFinite(saved.stock) && saved.helis >= 0;
    return fine ? { ...newCampaign(saved.seed), ...saved } : null;
  } catch (error) { return null; }
}
export function saveCampaign(storage, campaign) {
  try { storage.setItem(CAMPAIGN_KEY, JSON.stringify(campaign)); } catch (error) { /* private mode or full: play on unsaved */ }
}
export const FULL_LOAD = LOAD.AAM;
/** The entry points by name, for the chart. */
export const entryAt = name => ENTRIES[name];
