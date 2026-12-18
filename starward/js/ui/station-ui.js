// The docked screens: market, shipyard, contracts, news, commander.
import { GOVERNMENTS, ECONOMIES, PLANET_NAMES, sysDist, genGalaxy } from '../model/galaxy.js';
import { GOODS, isContraband, marketFor, quote, affordable, movedFactor } from '../model/economy.js';
import { holdings, enemiesOf, piracyTrend } from '../model/living.js';
import { LASERS, UPGRADES, RANKS, rankOf, legalName, WANTED_AT, FUEL_TANK_LY, FUEL_PRICE_PER_LY, HULL_REPAIR_PRICE, MISSILE_PRICE, MISSILE_RACK, GALACTIC_DRIVE_PRICE, GALACTIC_DRIVE_TECH, SHOCK_CHARGE_PRICE, SHOCK_CHARGE_TECH } from '../model/equipment.js';
import { cargoUsed, MAX_CONTRACTS } from '../model/career.js';
import { contractTitle, describeContract } from '../model/contracts.js';
import { STATION_KINDS } from '../model/station-model.js';
import { game, galaxyNow, systemNow, stats } from '../game/state.js';
import { on, msg } from '../game/bus.js';
import { audio } from '../game/audio.js';
import { launch, save } from '../game/travel.js';
import { worldNow, factions, holderOf, standingWith, termsOf, newsHere, piracyOf, traded, smuggled } from '../game/living.js';
import { $, fmt, esc } from './dom.js';
import { settingsHTML, toggleSetting } from './menu-ui.js';
import { openMap } from './map-ui.js';

let tab = 'market';

export function initStation() {
  on('docked', showStation);
  $('#stTabs').addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.tab === 'map') { openMap(); return; }
    tab = button.dataset.tab;
    renderStation();
    $('#stBody').scrollTop = 0;
  });
  $('#stBody').addEventListener('click', onAction);
  $('#btnLaunch').addEventListener('click', () => { audio.init(); $('#station').hidden = true; launch(); });
}

export function showStation(which) {
  tab = which || tab;
  $('#station').hidden = false;
  renderStation();
}

export function renderStation() {
  if ($('#station').hidden) return;
  const S = game.S, galaxy = galaxyNow(), system = systemNow(), st = stats();
  const event = game.world.event, holder = holderOf(S.sys);
  $('#stGal').textContent = `${galaxy.name} · Galaxy ${galaxy.index + 1}`;
  $('#stName').textContent = `${system.name} ${STATION_KINDS[system.stationKind].name.split(' ').pop()}`;
  $('#stSub').textContent = `${ECONOMIES[system.econ].name} · ${GOVERNMENTS[system.gov]} · Tech ${system.tech} · ${PLANET_NAMES[system.ptype]} world · ${holder.id ? 'Held by the ' + holder.name : 'Unclaimed space'}`;
  $('#stCr').textContent = fmt(S.credits) + ' cr';
  $('#stHold').textContent = cargoUsed(S) + ' / ' + st.cap + ' t';
  $('#stFuel').textContent = S.fuel.toFixed(1) + ' LY';
  document.querySelectorAll('#stTabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  const target = S.target != null && S.target !== S.sys ? galaxy.systems[S.target] : null;
  $('#stHint').textContent = target ? `Course set: ${target.name}, ${sysDist(system, target).toFixed(1)} LY. Launch, then Jump.` : 'No course set. Open the galaxy map to plot one.';
  const news = event ? `<div class="news"><b>${esc(event.name)}</b> ${esc(event.desc)} <span>Until day ${event.endsDay}.</span></div>` : '';
  const body = $('#stBody');
  if (tab === 'market') body.innerHTML = news + marketHTML();
  else if (tab === 'news') body.innerHTML = newsHTML();
  else if (tab === 'outfit') body.innerHTML = outfitHTML();
  else if (tab === 'contracts') body.innerHTML = contractsHTML();
  else body.innerHTML = commanderHTML();
}

const row = (name, desc, price, action) => `<div class="row"><div class="nm"><b>${name}</b><small>${desc}</small></div><div class="pr">${price}</div><div class="act">${action}</div></div>`;

function marketHTML() {
  const S = game.S, system = systemNow();
  const free = stats().cap - cargoUsed(S);
  let html = '<div class="note" style="margin:10px 0 4px">Every world makes some things and lacks others: farms sell food cheap, mines sell ore, labs sell tech. Buy where it is made, sell where it is wanted. Prices move as you trade and take days to settle, so one route will not pay forever.</div>';
  const holder = holderOf(S.sys), favour = standingWith(holder.id);
  const edge = Math.round((1 - favour.terms) * 100);
  if (holder.id && edge) html += `<div class="note" style="margin:4px 0">${esc(holder.name)} standing: <b style="color:${edge > 0 ? 'var(--green)' : 'var(--red)'}">${favour.tier.name}</b>. Prices here are ${Math.abs(edge)}% ${edge > 0 ? 'in your favour' : 'against you'}.</div>`;
  GOODS.forEach((good, k) => {
    const line = game.market[k], have = S.cargo[good.id] || 0;
    if (good.rare && !have) return;
    const made = line.shift <= -0.2, wanted = line.shift >= 0.25;
    const trend = line.event ? '<span class="hi">● in the news</span>' : made ? '<span class="lo">▼ made here</span>' : wanted ? '<span class="hi">▲ wanted here</span>' : '<span style="color:var(--muted)">◆ average</span>';
    const canBuy = line.qty > 0 && S.credits >= line.price && free > 0;
    // what the player's own trading has done to this price, while the market still feels it
    const swing = Math.round((movedFactor(line.moved) - 1) * 100);
    const yours = swing ? ` · <span class="${swing < 0 ? 'lo' : 'hi'}">your trading ${swing > 0 ? '+' : '−'}${Math.abs(swing)}%</span>` : '';
    html += `<div class="row"><div class="nm"><b>${good.n}</b>${isContraband(good, system) ? '<span class="tag bad">Contraband</span>' : good.restricted ? '<span class="tag amb">Restricted</span>' : ''}<small>Stock ${line.qty} t · In hold ${have} t${yours}</small></div>
    <div class="pr">Buy ${line.price} · Sell ${line.sell}<br>${trend}</div>
    <div class="act"><button data-buy="${k}" data-n="1" ${canBuy ? '' : 'disabled'}>+1</button><button data-buy="${k}" data-n="max" ${canBuy ? '' : 'disabled'}>Max</button><button class="sell" data-sell="${k}" data-n="1" ${have ? '' : 'disabled'}>−1</button><button class="sell" data-sell="${k}" data-n="all" ${have ? '' : 'disabled'}>Sell all</button></div></div>`;
  });
  return html;
}

const TREND_WORDS = { falling: ', and getting rarer', rising: ', and gathering', steady: '' };
const piracyWord = level => (level < 0.2 ? 'rare' : level < 0.45 ? 'about' : level < 0.7 ? 'common' : 'everywhere');
const DISPATCHES_SHOWN = 12, NEARBY_SHOWN = 8;
const daysAgo = days => (days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : `${days} days ago`);

/** The news screen: where you stand with the powers, the state of the lanes here, and what has been happening. */
function newsHTML() {
  const S = game.S, galaxy = galaxyNow(), world = worldNow(), powers = factions();
  const held = holdings(world), here = holderOf(S.sys);
  let html = `<div class="note" style="margin:10px 0 4px">Five powers hold most of ${esc(galaxy.name)}. They go to war, blockade each other's worlds and take them. What you carry, who you shoot and where you sell all count: with them, and with the pirates who follow the money.</div>`;
  html += `<div class="sect">${esc(systemNow().name)} today</div><div class="note" style="padding:6px 0">${here.id ? 'Held by the ' + esc(here.name) : 'Nobody holds this system'}. Pirates are ${piracyWord(piracyOf(S.sys))} here${TREND_WORDS[piracyTrend(world, S.sys, S.day)]}.</div>`;
  html += '<div class="sect">The powers and your standing</div>';
  for (const power of powers.slice(1)) {
    const favour = standingWith(power.id), enemies = enemiesOf(world, power.id).map(id => powers[id].short);
    const color = favour.value >= 15 ? 'var(--green)' : favour.value < -15 ? 'var(--red)' : 'var(--muted)';
    const capital = galaxy.systems[power.capital];
    html += row(`<i class="dot" style="background:${power.color}"></i>${esc(power.name)}${enemies.length ? `<span class="tag bad">At war</span>` : ''}`,
      `Capital ${esc(capital.name)} · ${held[power.id]} systems${enemies.length ? ' · fighting the ' + enemies.map(esc).join(' and the ') : ' · at peace'}`,
      `<span style="color:${color}">${favour.tier.name}</span><br><span style="color:var(--muted)">${favour.value > 0 ? '+' : ''}${Math.round(favour.value)}</span>`,
      power.capital === S.sys ? '' : `<button data-course="${power.capital}">Set course</button>`);
  }
  // two columns of the same wire: what the powers and the player have been doing, then today's troubles close by
  const items = newsHere();
  const story = item => {
    const system = galaxy.systems[item.sys];
    return row(`${esc(system.name)}${item.you ? '<span class="tag">You</span>' : ''}`, esc(item.text),
      `${daysAgo(S.day - item.day)}<br><span style="color:var(--muted)">${item.distance < 0.05 ? 'here' : item.distance.toFixed(1) + ' LY'}</span>`,
      item.sys === S.sys ? '' : `<button data-course="${item.sys}">Set course</button>`);
  };
  const dispatches = items.filter(item => item.kind !== 'event').slice(0, DISPATCHES_SHOWN);
  const nearby = items.filter(item => item.kind === 'event').sort((a, b) => a.distance - b.distance).slice(0, NEARBY_SHOWN);
  html += '<div class="sect">Dispatches</div>';
  if (!dispatches.length) html += '<div class="note" style="padding:10px 0">Nothing to report.</div>';
  html += dispatches.map(story).join('');
  html += '<div class="sect">Nearby today</div>';
  if (!nearby.length) html += '<div class="note" style="padding:10px 0">All quiet within reach.</div>';
  html += nearby.map(story).join('');
  return html;
}

function outfitHTML() {
  const S = game.S, system = systemNow(), st = stats();
  let html = '<div class="sect">Services</div>';
  const fuelNeed = FUEL_TANK_LY - S.fuel, fuelCost = Math.ceil(fuelNeed * FUEL_PRICE_PER_LY);
  html += row('Refuel', `Fill the tank to ${FUEL_TANK_LY} LY. ${fuelNeed > 0.05 ? fuelNeed.toFixed(1) + ' LY missing.' : 'Tank is full.'}`, fuelNeed > 0.05 ? fuelCost + ' cr' : '—', `<button data-act="fuel" ${fuelNeed > 0.05 && S.credits >= 1 ? '' : 'disabled'}>Refuel</button>`);
  const damage = st.maxHull - S.hull, repairCost = Math.ceil(damage * HULL_REPAIR_PRICE);
  html += row('Hull repair', damage > 0.5 ? `Hull at ${Math.round(S.hull)} of ${st.maxHull}.` : 'Hull is pristine.', damage > 0.5 ? repairCost + ' cr' : '—', `<button data-act="repair" ${damage > 0.5 && S.credits >= 1 ? '' : 'disabled'}>Repair</button>`);
  html += row('Seeker missile', `Homing missile. Lock a target ahead and fire. ${S.missiles}/${MISSILE_RACK} loaded.`, MISSILE_PRICE + ' cr', `<button data-act="missile" ${S.missiles < MISSILE_RACK && S.credits >= MISSILE_PRICE ? '' : 'disabled'}>Buy</button>`);
  const shockOK = system.tech >= SHOCK_CHARGE_TECH;
  html += row('Shock charge' + (S.shocks ? '<span class="tag amb">Loaded</span>' : ''), 'One blast that wrecks every small ship and missile within 2 km. For when you are surrounded.' + (shockOK ? '' : ` Needs tech level ${SHOCK_CHARGE_TECH}.`), fmt(SHOCK_CHARGE_PRICE) + ' cr', `<button data-act="shock" ${shockOK && !S.shocks && S.credits >= SHOCK_CHARGE_PRICE ? '' : 'disabled'}>Buy</button>`);
  html += '<div class="sect">Lasers</div>';
  for (const id in LASERS) {
    const laser = LASERS[id], owned = S.lasers[id], fitted = S.laser === id, available = system.tech >= laser.tech;
    html += row(laser.name + (fitted ? '<span class="tag">Fitted</span>' : ''), laser.desc + (available || owned ? '' : ` Needs tech level ${laser.tech}.`), owned ? 'Owned' : fmt(laser.price) + ' cr',
      fitted ? '' : owned ? `<button data-laser="${id}">Fit</button>` : `<button data-laser="${id}" ${available && S.credits >= laser.price ? '' : 'disabled'}>Buy</button>`);
  }
  html += '<div class="sect">Upgrades</div>';
  for (const upgrade of UPGRADES) {
    const owned = S.up[upgrade.id], available = system.tech >= upgrade.tech;
    html += row(upgrade.name + (owned ? '<span class="tag">Installed</span>' : ''), upgrade.desc + (owned || available ? '' : ` Needs tech level ${upgrade.tech}.`), owned ? '—' : fmt(upgrade.price) + ' cr', owned ? '' : `<button data-up="${upgrade.id}" ${available && S.credits >= upgrade.price ? '' : 'disabled'}>Buy</button>`);
  }
  const driveOK = system.tech >= GALACTIC_DRIVE_TECH;
  html += row('Galactic hyperdrive' + (S.galDrives ? `<span class="tag amb">${S.galDrives} fitted</span>` : ''), 'Single-use drive that throws you into the next galaxy. Fire it from the galaxy map. There is always another one.' + (driveOK ? '' : ` Needs tech level ${GALACTIC_DRIVE_TECH}.`), fmt(GALACTIC_DRIVE_PRICE) + ' cr', `<button data-act="galdrive" ${driveOK && S.credits >= GALACTIC_DRIVE_PRICE ? '' : 'disabled'}>Buy</button>`);
  return html;
}

function contractsHTML() {
  const S = game.S;
  let html = '<div class="sect">Active contracts</div>';
  if (!S.missions.length) html += '<div class="note" style="padding:10px 0">None yet. Pick one below.</div>';
  for (const mission of S.missions) {
    const elsewhere = mission.gal !== S.gal ? ` (${genGalaxy(mission.gal).name})` : '';
    const have = mission.type === 'supply' ? ` You hold ${S.cargo[mission.good] || 0} of ${mission.tonnes} t.` : '';
    html += row(esc(mission.type === 'bounty' ? 'Wanted: ' + mission.name : contractTitle(mission)), esc(describeContract(mission, S.day) + elsewhere + have), fmt(mission.reward) + ' cr', mission.gal === S.gal ? `<button data-course="${mission.sys}">Set course</button>` : '');
  }
  html += '<div class="sect">Station board</div>';
  const open = game.offers.filter(offer => !S.missions.some(m => m.id === offer.id));
  if (!open.length) html += '<div class="note" style="padding:10px 0">The board is empty. New work appears every day.</div>';
  for (const offer of open) {
    const kind = offer.type === 'bounty' ? '<span class="tag bad">Dangerous</span>' : '';
    html += row(esc(contractTitle(offer)) + kind, esc(describeContract(offer, S.day)) + ` ${offer.dist.toFixed(1)} LY away.`, fmt(offer.reward) + ' cr', `<button data-accept="${offer.id}" ${S.missions.length >= MAX_CONTRACTS ? 'disabled' : ''}>Accept</button>`);
  }
  return html;
}

function commanderHTML() {
  const S = game.S, st = stats();
  const rank = rankOf(S.kills), next = RANKS[rank + 1];
  const progress = next ? (S.kills - RANKS[rank][0]) / (next[0] - RANKS[rank][0]) : 1;
  const legalColor = S.legal >= WANTED_AT ? 'var(--red)' : S.legal > 0 ? 'var(--amber)' : 'var(--green)';
  let html = `<div class="kv"><div><span>Rank</span><b>${RANKS[rank][1]}</b><div class="bar"><i style="width:${Math.round(progress * 100)}%"></i></div></div><div><span>Kills</span><b>${S.kills}${next ? ' / ' + next[0] + ' for ' + next[1] : ''}</b></div>
  <div><span>Legal status</span><b style="color:${legalColor}">${legalName(S.legal)}</b></div><div><span>Bounties & contract pay</span><b>${fmt(S.earned)}</b></div>
  <div><span>Systems visited</span><b>${Object.keys(S.visited).length}</b></div><div><span>Ore mined</span><b>${S.mined} t</b></div><div><span>Galaxy</span><b>${S.gal + 1}</b></div><div><span>Day</span><b>${S.day}</b></div></div>`;
  html += `<div class="sect">Kestrel Mk II loadout</div><div class="kv"><div><span>Laser</span><b>${LASERS[S.laser].name}</b></div><div><span>Shield</span><b>${st.maxShield}</b></div><div><span>Hull</span><b>${Math.round(S.hull)} / ${st.maxHull}</b></div><div><span>Top speed</span><b>${st.maxSpeed} m/s</b></div><div><span>Cargo bay</span><b>${st.cap} t</b></div><div><span>Missiles</span><b>${S.missiles}</b></div></div>`;
  const fitted = UPGRADES.filter(u => S.up[u.id]).map(u => u.name);
  html += `<div class="note">${fitted.length ? 'Installed: ' + fitted.join(', ') + '.' : 'No upgrades installed yet.'}</div>`;
  if (cargoUsed(S)) html += '<div class="sect">Cargo</div><div class="note">' + GOODS.filter(g => S.cargo[g.id]).map(g => `${S.cargo[g.id]} t ${g.n}`).join(' · ') + '</div>';
  html += '<div class="sect">Settings</div>' + settingsHTML();
  return html;
}

function onAction(event) {
  const button = event.target.closest('button');
  if (!button || button.disabled) return;
  const S = game.S, st = stats(), data = button.dataset;
  let changed = true;
  if (data.buy != null) {
    // every tonne bought makes the next one dearer, so the bill is worked out tonne by tonne
    const k = +data.buy, line = game.market[k], good = GOODS[k];
    const free = st.cap - cargoUsed(S);
    const deal = affordable(galaxyNow(), systemNow(), S.day, termsOf(S.sys), k, S.credits, Math.min(line.qty, free, data.n === 'max' ? Infinity : 1));
    if (deal.tonnes > 0) {
      S.credits -= deal.total; S.cargo[good.id] = (S.cargo[good.id] || 0) + deal.tonnes;
      traded(k, -deal.tonnes, deal.total);
      audio.cash(true);
    }
  } else if (data.sell != null) {
    const k = +data.sell, good = GOODS[k], have = S.cargo[good.id] || 0;
    const n = data.n === 'all' ? have : Math.min(1, have);
    if (n > 0) {
      const total = quote(galaxyNow(), systemNow(), S.day, termsOf(S.sys), k, n, 'sell');
      S.credits += total;
      S.cargo[good.id] = have - n;
      if (!S.cargo[good.id]) delete S.cargo[good.id];
      if (isContraband(good, systemNow())) { S.legal += n; smuggled(n); msg('Selling contraband here was noticed. Legal +' + n, 'warn'); }
      traded(k, n, total);
      audio.cash(false);
    }
  } else if (data.act === 'fuel') {
    const need = FUEL_TANK_LY - S.fuel, cost = Math.ceil(need * FUEL_PRICE_PER_LY);
    if (S.credits >= cost) { S.credits -= cost; S.fuel = FUEL_TANK_LY; } else { S.fuel += S.credits / FUEL_PRICE_PER_LY; S.credits = 0; }
    audio.beep();
  } else if (data.act === 'repair') {
    const damage = st.maxHull - S.hull, cost = Math.ceil(damage * HULL_REPAIR_PRICE);
    if (S.credits >= cost) { S.credits -= cost; S.hull = st.maxHull; } else { S.hull += S.credits / HULL_REPAIR_PRICE; S.credits = 0; }
    audio.beep();
  } else if (data.act === 'missile') {
    if (S.credits >= MISSILE_PRICE && S.missiles < MISSILE_RACK) { S.credits -= MISSILE_PRICE; S.missiles++; }
  } else if (data.act === 'shock') {
    if (S.credits >= SHOCK_CHARGE_PRICE && !S.shocks) { S.credits -= SHOCK_CHARGE_PRICE; S.shocks = 1; msg('Shock charge loaded. Press X in a tight spot.', 'good'); }
  } else if (data.act === 'galdrive') {
    if (S.credits >= GALACTIC_DRIVE_PRICE) { S.credits -= GALACTIC_DRIVE_PRICE; S.galDrives++; msg('Galactic hyperdrive fitted. Use it from the galaxy map.', 'good'); }
  } else if (data.laser) {
    const laser = LASERS[data.laser];
    if (S.lasers[data.laser]) S.laser = data.laser;
    else if (S.credits >= laser.price) { S.credits -= laser.price; S.lasers[data.laser] = 1; S.laser = data.laser; msg(laser.name + ' fitted', 'good'); }
  } else if (data.up) {
    const upgrade = UPGRADES.find(u => u.id === data.up);
    if (upgrade && S.credits >= upgrade.price && !S.up[upgrade.id]) {
      S.credits -= upgrade.price; S.up[upgrade.id] = 1;
      if (upgrade.id === 'hull') S.hull = stats().maxHull;
      if (upgrade.id === 'shield') S.shield = stats().maxShield;
      msg(upgrade.name + ' installed', 'good');
    }
  } else if (data.accept) {
    const offer = game.offers.find(o => o.id === data.accept);
    if (offer && S.missions.length < MAX_CONTRACTS) {
      S.missions.push(offer);
      if (S.target == null || S.target === S.sys) S.target = offer.sys;
      msg(`Contract accepted. Course set for ${offer.destName}.`, 'good');
    }
  } else if (data.course) { S.target = +data.course; msg('Course set'); }
  else if (data.set) toggleSetting(data.set);
  else changed = false;
  // the market as it stands after whatever was just done to it
  if (changed) { game.market = marketFor(galaxyNow(), systemNow(), S.day, termsOf(S.sys)); save(); renderStation(); }
}
