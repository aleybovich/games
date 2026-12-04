// The DOM layer: stability meter, score, objective, the "what just happened" banner, labels that
// follow molecules and enzymes, and the intro / result overlays. Reads game.state; never changes it
// except through the game's own methods (start, nextWave, restart, pause).
import * as THREE from 'three';
import { molecule, enzyme } from '../model/catalog.js';
import { LEVELS } from '../model/levels.js';
import { sitePosition } from '../model/fit.js';

const $ = sel => document.querySelector(sel);
const LABELS_KEY = 'cat.labels';

export function createHud(game, stage, input) {
  const el = {
    stabilityFill: $('#stability-fill'), stabilityValue: $('#stability-value'), stability: $('#stability'),
    score: $('#score'), streak: $('#streak'), wave: $('#wave-name'), waveNum: $('#wave-num'),
    goals: $('#goals'), env: $('#env'), banner: $('#banner'), bannerText: $('#banner-text'),
    labels: $('#labels'), intro: $('#intro'), result: $('#result'),
    resultTitle: $('#result-title'), resultText: $('#result-text'), resultGo: $('#result-go'), resultAgain: $('#result-again'),
    btnLabels: $('#btn-labels'), btnPause: $('#btn-pause'), btnRestart: $('#btn-restart'), btnNext: $('#btn-next'), btnStart: $('#btn-start'),
  };
  let showLabels = readLabels();
  const labelEls = new Map();
  const v = new THREE.Vector3();
  const site = { x: 0, y: 0, z: 0 };
  let lastMessageId = -1;
  let bannerTimer = 0;
  let resultShownFor = '';

  /* ---------- buttons ---------- */
  el.btnStart.addEventListener('click', () => { el.intro.hidden = true; game.start(0); });
  el.btnRestart.addEventListener('click', () => { hideResult(); game.restart(); });
  el.btnNext.addEventListener('click', () => { hideResult(); if (game.state.wave + 1 < LEVELS.length) game.nextWave(); });
  el.btnPause.addEventListener('click', () => {
    game.pause(game.state.status !== 'paused');
    el.btnPause.setAttribute('aria-pressed', String(game.state.status === 'paused'));
  });
  el.btnLabels.addEventListener('click', () => {
    showLabels = !showLabels;
    try { localStorage.setItem(LABELS_KEY, JSON.stringify(showLabels)); } catch { /* private mode */ }
    el.btnLabels.setAttribute('aria-pressed', String(showLabels));
  });
  el.btnLabels.setAttribute('aria-pressed', String(showLabels));
  el.resultGo.addEventListener('click', () => {
    hideResult();
    if (game.state.status === 'cleared') game.nextWave(); else game.restart();
  });
  el.resultAgain.addEventListener('click', () => { hideResult(); game.start(game.state.wave); });

  game.on('wave-start', () => { buildGoals(); resultShownFor = ''; });

  function readLabels() {
    try { const v = JSON.parse(localStorage.getItem(LABELS_KEY)); return v === null ? true : !!v; } catch { return true; }
  }

  function hideResult() { el.result.hidden = true; }

  /* ---------- objective ---------- */
  function buildGoals() {
    const { level, wave } = game.state;
    el.wave.textContent = level.name;
    el.waveNum.textContent = `Wave ${wave + 1} of ${LEVELS.length}`;
    el.goals.textContent = '';
    for (const [kind, n] of Object.entries(level.goal)) {
      const li = document.createElement('li');
      li.dataset.kind = kind;
      const def = enzyme(kind);
      const sw = document.createElement('i');
      const key = { hex: 'glucose', pair: 'peroxide', tri: 'pyruvate' }[def.site.shape];
      sw.style.setProperty('--c', '#' + molecule(key).color.toString(16).padStart(6, '0'));
      const name = document.createElement('span');
      name.textContent = def.plain;
      const count = document.createElement('b');
      count.textContent = `0 / ${n}`;
      const bar = document.createElement('em');
      li.append(sw, name, count, bar);
      el.goals.append(li);
    }
    const env = level.env;
    const speed = Math.round(game.state.speed * 100);
    el.env.textContent = '';
    for (const [label, value, warn] of [['Temp', `${env.temp}°C`, env.temp > 38.5], ['pH', env.pH.toFixed(1), Math.abs(env.pH - 7.4) > 0.5], ['Enzyme speed', `${speed}%`, speed < 90]]) {
      const chip = document.createElement('span');
      chip.className = warn ? 'chip warn' : 'chip';
      chip.textContent = `${label} ${value}`;
      el.env.append(chip);
    }
  }

  /* ---------- labels ---------- */
  function label(key, text, sub, cls) {
    let node = labelEls.get(key);
    if (!node) {
      node = document.createElement('div');
      node.className = 'tag ' + cls;
      node.innerHTML = '<b></b><small></small>';
      el.labels.append(node);
      labelEls.set(key, node);
    }
    if (node.dataset.text !== text) { node.firstChild.textContent = text; node.dataset.text = text; }
    if (node.dataset.sub !== sub) { node.lastChild.textContent = sub; node.dataset.sub = sub; }
    node.dataset.seen = '1';
    return node;
  }

  function place(node, x, y, z, w, h, dy = 0) {
    v.set(x, y, z).project(stage.camera);
    const sx = (v.x * 0.5 + 0.5) * w, sy = (-v.y * 0.5 + 0.5) * h + dy;
    node.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, 0)`;
  }

  function updateLabels() {
    const w = el.labels.clientWidth, h = el.labels.clientHeight;
    for (const node of labelEls.values()) node.dataset.seen = '';
    const playing = game.state.status !== 'intro';
    if (playing) {
      for (const enz of game.state.enzymes) {
        if (!showLabels) break;
        const def = enzyme(enz.kind);
        const need = enz.needsCofactor && !enz.cofactorLoaded && enz.phase === 'open' ? 'needs ATP first' : def.name;
        const node = label('e' + enz.id, def.plain, need, 'enzyme');
        sitePosition(enz, site);
        place(node, enz.pos.x, enz.pos.y - 1.75, enz.pos.z, w, h);
      }
      for (const m of game.state.molecules) {
        if (m.role === 'product' && !(showLabels && m.fade > 0.5)) continue;
        const focus = m.id === input.ui.hoverId || m.state === 'held';
        if (!focus && !showLabels) continue;
        if (!focus && (m.state === 'docking' || m.state === 'cofactor')) continue;
        const def = molecule(m.kind);
        const node = label('m' + m.id, def.name, focus ? def.plain : '', focus ? 'molecule focus' : 'molecule');
        node.style.opacity = m.role === 'product' ? m.fade.toFixed(2) : '';
        place(node, m.pos.x, m.pos.y - 0.72, m.pos.z, w, h);
      }
    }
    for (const [key, node] of labelEls) {
      if (!node.dataset.seen) { node.remove(); labelEls.delete(key); }
    }
  }

  /* ---------- per frame ---------- */
  function update(dt) {
    const s = game.state;
    const pct = Math.round(s.stability);
    el.stabilityFill.style.transform = `scaleX(${(s.stability / 100).toFixed(3)})`;
    el.stabilityValue.textContent = pct + '%';
    el.stability.dataset.level = pct < 25 ? 'low' : pct < 50 ? 'mid' : 'ok';
    el.score.textContent = s.score.toLocaleString('en-US');
    el.streak.textContent = s.streak > 1 ? `×${(1 + 0.5 * Math.min(s.streak - 1, 6)).toFixed(1)}` : '';
    for (const li of el.goals.children) {
      const kind = li.dataset.kind, n = s.level.goal[kind], made = Math.min(n, s.made[kind] || 0);
      const b = li.querySelector('b');
      const text = `${made} / ${n}`;
      if (b.textContent !== text) { b.textContent = text; li.classList.remove('bump'); void li.offsetWidth; li.classList.add('bump'); }
      li.querySelector('em').style.transform = `scaleX(${(made / n).toFixed(3)})`;
      li.classList.toggle('done', made >= n);
    }
    if (s.message.id !== lastMessageId) {
      lastMessageId = s.message.id;
      el.bannerText.textContent = s.message.text;
      el.banner.dataset.tone = s.message.tone;
      el.banner.classList.remove('show'); void el.banner.offsetWidth; el.banner.classList.add('show');
      bannerTimer = 0;
    }
    bannerTimer += dt;
    el.banner.classList.toggle('dim', bannerTimer > 7 && s.message.tone !== 'bad');
    el.btnNext.disabled = s.wave + 1 >= LEVELS.length;
    const key = s.status + ':' + s.wave;
    if ((s.status === 'cleared' || s.status === 'lost' || s.status === 'won') && resultShownFor !== key) {
      resultShownFor = key;
      showResult(s.status);
    }
    updateLabels();
  }

  function showResult(status) {
    const s = game.state;
    el.result.dataset.status = status;
    el.resultTitle.textContent = status === 'won' ? 'Cell stable!' : status === 'cleared' ? `${s.level.name}: done` : 'Cell collapsed';
    el.resultText.textContent = `${s.message.text} Score ${s.score.toLocaleString('en-US')}, best streak ${s.bestStreak}.`;
    el.resultGo.textContent = status === 'cleared' ? `Next: ${LEVELS[s.wave + 1].name}` : 'Play again';
    el.resultAgain.hidden = status !== 'lost';
    el.resultAgain.textContent = `Retry ${s.level.name}`;
    // let the reaction finish on screen before the card covers it
    setTimeout(() => { if (game.state.status === status) el.result.hidden = false; }, 900);
  }

  buildGoals();
  return { update, el };
}
