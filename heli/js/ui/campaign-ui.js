// The campaign's evening screen: what the last night did, a chart of what comes tonight, and the three things to
// choose (the base, where Two flies, what is repaired). It changes nothing itself: it says `cmd:campaign-...` on the
// bus and game/flow.js does it. The rules are model/campaign.js's.
import { ASSETS } from '../model/places.js';
import { CAMPAIGN, planNight, choices, basesFor, repairable, postsFor, goalName, goalAt, entryAt, lostPlaces, supplyOf, radarShare, assetOf, baseOf } from '../model/campaign.js';
import { place } from '../model/geo.js';
import { game } from '../game/state.js';
import { emit } from '../game/bus.js';
import { $, el, fill, fmt } from './dom.js';

const C = { land: '#1d2a20', sea: '#0a1a28', red: '#ff5a4d', amber: '#ffc04d', blue: '#8fc6ff', green: '#8dff9a', ink: '#e8f1f0', dim: '#7f9385' };
const SHORT = {
  'odesa-port': 'Odesa port', 'chornomorsk-port': 'Chornomorsk', 'pivdennyi-port': 'Pivdennyi', 'mykolaiv-port': 'Port', 'varvarivskyi-bridge': 'Bridge',
  'mykolaiv-power': 'Mykolaiv power', 'kherson-power': 'Kherson power', 'odesa-power': 'Odesa power', 'ochakiv-harbour': 'Ochakiv',
};
// where a place's word stands by its mark, so that neighbours keep out of each other's way: [right of it, under it, align]
const WORD_AT = {
  'mykolaiv-port': [-8, 12, 'right'], 'varvarivskyi-bridge': [-8, -3, 'right'], 'mykolaiv-power': [8, 4, 'left'], 'odesa-power': [8, -5, 'left'],
  'odesa-port': [8, 6, 'left'], 'chornomorsk-port': [8, 6, 'left'], 'kherson-power': [0, -9, 'center'],
};
const NORTH_WEST = place(47.14, 30.25), SOUTH_EAST = place(46.02, 33.1);

/* ---------- the chart ---------- */
let ground = null;                        // the land and the sea, painted once
function paintGround() {
  const w = 220, h = Math.round(w * (SOUTH_EAST.z - NORTH_WEST.z) / (SOUTH_EAST.x - NORTH_WEST.x));
  ground = document.createElement('canvas');
  ground.width = w;
  ground.height = h;
  const g = ground.getContext('2d');
  g.fillStyle = C.land;
  g.fillRect(0, 0, w, h);
  g.fillStyle = C.sea;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = NORTH_WEST.x + (i + 0.5) / w * (SOUTH_EAST.x - NORTH_WEST.x), z = NORTH_WEST.z + (j + 0.5) / h * (SOUTH_EAST.z - NORTH_WEST.z);
    if (game.map.isWater(x, z)) g.fillRect(i, j, 1, 1);
  }
}
function paintChart(canvas, campaign, plan, chosen) {
  if (!ground) paintGround();
  const w = canvas.clientWidth || 340, h = Math.round(w * ground.height / ground.width), dpr = Math.min(3, window.devicePixelRatio || 1);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.height = h + 'px';
  const g = canvas.getContext('2d');
  g.scale(dpr, dpr);
  g.imageSmoothingEnabled = true;
  g.drawImage(ground, 0, 0, w, h);
  const at = p => [(p.x - NORTH_WEST.x) / (SOUTH_EAST.x - NORTH_WEST.x) * w, (p.z - NORTH_WEST.z) / (SOUTH_EAST.z - NORTH_WEST.z) * h];
  const inside = ([x, y]) => [Math.min(w - 6, Math.max(6, x)), Math.min(h - 6, Math.max(6, y))];
  g.font = '600 10.5px "IBM Plex Mono", monospace';
  if (plan) {
    plan.groups.forEach((group, i) => {
      const [ax, ay] = inside(at(entryAt(group.from))), [bx, by] = at(goalAt(group.goal));
      const turn = Math.atan2(by - ay, bx - ax), reach = Math.hypot(bx - ax, by - ay) - 10, bend = (i % 2 ? 1 : -1) * (6 + i * 4);
      const tx = ax + Math.cos(turn) * reach, ty = ay + Math.sin(turn) * reach;
      g.strokeStyle = C.red;
      g.fillStyle = C.red;
      g.lineWidth = 1 + Math.min(2, group.kinds.length / 3);
      g.globalAlpha = 0.85;
      g.beginPath();
      g.moveTo(ax, ay);
      g.quadraticCurveTo((ax + tx) / 2 - Math.sin(turn) * bend, (ay + ty) / 2 + Math.cos(turn) * bend, tx, ty);
      g.stroke();
      g.beginPath();
      g.moveTo(tx + Math.cos(turn) * 7, ty + Math.sin(turn) * 7);
      g.lineTo(tx + Math.cos(turn + 2.4) * 6, ty + Math.sin(turn + 2.4) * 6);
      g.lineTo(tx + Math.cos(turn - 2.4) * 6, ty + Math.sin(turn - 2.4) * 6);
      g.fill();
      g.globalAlpha = 1;
    });
  }
  const word = (text, x, y, color, align) => {
    g.textAlign = align;
    g.lineWidth = 3;
    g.strokeStyle = 'rgba(4,10,7,.85)';
    g.strokeText(text, x, y);
    g.fillStyle = color;
    g.fillText(text, x, y);
  };
  for (const asset of ASSETS) {
    const [x, y] = at(asset), hp = campaign.places[asset.id], color = hp <= 0 ? C.red : hp < CAMPAIGN.PLACE_HP ? C.amber : C.green;
    g.strokeStyle = color;
    g.fillStyle = color;
    g.lineWidth = 2;
    g.beginPath();
    if (hp <= 0) { g.moveTo(x - 4, y - 4); g.lineTo(x + 4, y + 4); g.moveTo(x + 4, y - 4); g.lineTo(x - 4, y + 4); g.stroke(); } else { g.arc(x, y, 3.8, 0, Math.PI * 2); g.fill(); }
    const [dx, dy, align] = WORD_AT[asset.id] || [0, -8, 'center'];
    word(SHORT[asset.id], x + dx, y + dy, hp <= 0 ? C.red : C.ink, align);
  }
  if (chosen) {
    const [x, y] = at(baseOf(chosen.base));
    g.fillStyle = C.blue;
    g.beginPath();
    g.arc(x, y, 7, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#06131f';
    g.textAlign = 'center';
    g.fillText('H', x, y + 3.8);
  }
}

/* ---------- the words ---------- */
const count = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
function whatComes(group) {
  const n = group.kinds.length;
  if (group.kinds[0] === 'geran3') return count(n, 'jet drone') + ', very high and fast';
  if (group.kinds[0] === 'kh101') return count(n, 'cruise missile');
  return count(n, 'drone') + (group.alt < 90 ? ', just above the ground' : group.alt < 260 ? ', low' : '');
}
const fact = (name, value, tone) => el('div', 'fact', [el('span', '', name), el('b', tone || '', value)]);
/** What the night that was just flown did, in sentences. */
export function nightReport(last) {
  const lines = [];
  const shot = `You shot down ${last.kills}` + (last.wingKills ? ` and Two ${last.wingKills}` : '') + '.';
  if (last.heliLost) lines.push(`The helicopter was lost. The crew is safe, but without you ${last.unfought ? count(last.unfought, 'more drone') : 'no more drones'} got through.`);
  lines.push(shot + (last.leaks + last.unfought ? '' : ' Nothing got through.'));
  for (const hit of last.hits) lines.push(hit.lost ? `${assetOf(hit.id).name} is destroyed.` : `${assetOf(hit.id).name} was hit, and still stands.`);
  if (last.closed) lines.push(`${baseOf(last.closed).name} was hit and is closed tonight.`);
  if (last.repaired) lines.push(`The crews repaired ${assetOf(last.repaired).name}.`);
  if (last.supply) lines.push(`${count(last.supply, 'new missile')} came in through the ports.`);
  return lines;
}
function endWords(campaign) {
  const lost = lostPlaces(campaign).length, up = ASSETS.length - lost;
  if (campaign.over === 'won') {
    const how = lost === 0 ? 'Every single place is still standing. That is as good as it gets.' : up >= 7 ? `${up} of ${ASSETS.length} places are still standing.` : `Only ${up} of ${ASSETS.length} places are left, but the coast held.`;
    return ['The coast held', `Ten nights, and it is morning. ${how}`];
  }
  if (campaign.over === 'helis') return ['No helicopters left', `The last one was lost on night ${campaign.night - 1}. Without you the coast cannot be held.`];
  return ['The coast is lost', `${CAMPAIGN.LOST_AT} places are gone. On night ${campaign.night - 1} it became too much.`];
}
function pickRow(name, note, key, options, value) {
  const list = options.map(([id, text, small]) => {
    const node = el('button', 'pick' + (id === value ? ' on' : ''), [el('b', '', text), small ? el('span', '', small) : null], { 'aria-pressed': id === value ? 'true' : 'false' });
    node.addEventListener('click', () => emit('cmd:campaign-choose', key, id));
    return node;
  });
  return el('div', 'pick-row', [el('h3', '', name), el('p', 'fine', note), el('div', 'picks', list)]);
}
function stateFacts(campaign) {
  const lost = lostPlaces(campaign), radar = radarShare(campaign);
  const rows = [
    fact('Helicopters', String(campaign.helis), campaign.helis === 1 ? 'bad' : ''),
    fact('R-60 missiles in store', `${campaign.stock}  (+${supplyOf(campaign)} a day)`, campaign.stock < 4 ? 'bad' : ''),
    fact('Places standing', `${ASSETS.length - lost.length} of ${ASSETS.length}`, lost.length ? 'bad' : ''),
  ];
  if (radar < 1) rows.push(fact('Radar', `sees only ${Math.round(radar * 90)} km`, 'bad'));
  return el('div', 'facts', rows);
}
const RULES = `Lose ${CAMPAIGN.LOST_AT} places or all ${CAMPAIGN.HELIS} helicopters and it is over. The ports bring in new missiles: the fewer still stand, the fewer come. Each power plant keeps its city lit and the radar seeing far. While the bridge stands, crews repair one place a day. Missiles are the only thing that runs out: gun and rockets do not.`;

export function renderCampaign() {
  const campaign = game.campaign;
  if (!campaign) return;
  const over = Boolean(campaign.over), body = [];
  const chart = el('canvas', 'camp-chart', null, { role: 'img', 'aria-label': 'Chart of the coast: what stands, and what comes tonight' });
  let plan = null, chosen = null;
  $('#cmFly').hidden = over;
  $('#cmNew').classList.toggle('primary', over);
  $('#cmNew').textContent = over ? 'New campaign' : 'Start over';
  $('#cmNew').hidden = !over && campaign.night === 1;
  if (over) {
    const [title, words] = endWords(campaign);
    $('#cmEyebrow').textContent = 'Campaign · ' + (campaign.over === 'won' ? 'won' : 'lost');
    $('#cmTitle').textContent = title;
    body.push(el('p', 'lead', words), chart, el('div', 'facts', [
      fact('Shot down by you', fmt(campaign.kills)), fact('Shot down by Two', fmt(campaign.wingKills)), fact('Got through', fmt(campaign.leaks)),
      fact('Places standing', `${ASSETS.length - lostPlaces(campaign).length} of ${ASSETS.length}`),
    ]));
    if (campaign.last) body.push(el('h3', '', 'The last night'), el('p', 'lead', nightReport(campaign.last).join(' ')));
  } else {
    plan = planNight(campaign);
    chosen = choices(campaign, plan);
    $('#cmEyebrow').textContent = `Campaign · night ${campaign.night} of ${CAMPAIGN.NIGHTS}`;
    $('#cmTitle').textContent = plan.title;
    if (campaign.last) body.push(el('div', 'camp-last', [el('h3', '', 'Last night'), el('p', '', nightReport(campaign.last).join(' '))]));
    body.push(el('p', 'lead', plan.words), chart);
    body.push(el('div', 'facts', plan.groups.map((group, i) => fact((i === 1 && !group.gapS ? 'At the same time: ' : i ? 'Then: ' : 'First: ') + goalName(group.goal), whatComes(group), group.kinds.length > 4 ? 'bad' : ''))));
    // the bases worth flying from: the nearest to each group, and the nearest few to the first
    const bases = basesFor(campaign, plan), near = [];
    for (const group of plan.groups) {
      const goal = goalAt(group.goal);
      near.push(bases.reduce((a, b) => (Math.hypot(b.base.x - goal.x, b.base.z - goal.z) < Math.hypot(a.base.x - goal.x, a.base.z - goal.z) ? b : a)));
    }
    const offered = [...new Set([...bases.filter(one => one.base.id === chosen.base), ...near, ...bases])].slice(0, 4).sort((a, b) => a.km - b.km);
    body.push(pickRow('Fly from', 'How far each one is from where the first group is going.', 'base', offered.map(({ base, km }) => [base.id, base.name, `${Math.max(1, Math.round(km))} km`]), chosen.base));
    body.push(pickRow('Your wingman', 'Beside you, or alone over one place, where Two stops most of what comes for it.', 'two',
      [['with', 'Two flies with you', ''], ...postsFor(plan).map(goal => [goal, 'Guard ' + goalName(goal), ''])], chosen.two));
    const repairs = repairable(campaign);
    if (repairs.length) body.push(pickRow('Repair today', 'One place gets one hit back before the night.', 'repair', repairs.map(asset => [asset.id, asset.name, `${campaign.places[asset.id]} of ${CAMPAIGN.PLACE_HP}`]), chosen.repair));
    else if (campaign.places['varvarivskyi-bridge'] <= 0) body.push(el('p', 'note', 'With the bridge gone the repair crews cannot get through.'));
    body.push(stateFacts(campaign), el('p', 'fine', RULES));
  }
  const scroll = $('#cmBody'), top = scroll.scrollTop;
  fill(scroll, body);
  scroll.scrollTop = top;
  requestAnimationFrame(() => paintChart(chart, campaign, plan, chosen));
}
/** For the debrief: what the night did so far, before it is booked. */
export function campaignFacts(sim) {
  const night = sim.mission.night;
  return sim.assets.filter(asset => asset.hp < night.places[asset.id]).map(asset => fact(asset.name, asset.hp > 0 ? 'hit, still stands' : 'destroyed', 'bad'));
}
export function initCampaign() {
  $('#cmFly').addEventListener('click', () => emit('cmd:start', 'campaign'));
  $('#cmBack').addEventListener('click', () => emit('cmd:title'));
  let asked = 0;
  $('#cmNew').addEventListener('click', event => {
    const node = event.currentTarget;
    if (game.campaign && !game.campaign.over && performance.now() - asked > 3500) {
      asked = performance.now();
      node.textContent = 'Press again: all is lost';
      setTimeout(() => { if (game.campaign && !game.campaign.over) node.textContent = 'Start over'; }, 3500);
      return;
    }
    asked = 0;
    emit('cmd:campaign-new');
  });
}
