// Boots the game: model, stage, views, input, HUD, and the frame loop.
// Exposes window.Catalyst for tests and debugging (see docs/ARCHITECTURE.md).
import { createGame } from './model/game.js';
import { LEVELS, layoutFor } from './model/levels.js';
import { createStage } from './scene/stage.js';
import { createEnzymeLayer } from './scene/enzyme-view.js';
import { createMoleculeLayer } from './scene/molecule-view.js';
import { createEffects } from './scene/effects.js';
import { createInput } from './scene/input.js';
import { createHud } from './ui/hud.js';
import { createAudio } from './ui/audio.js';

const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed')) || 1;
const quality = params.get('q') === 'low' ? 'low' : 'high';

const canvas = document.getElementById('view');
const aspect = () => (canvas.clientWidth || innerWidth) / (canvas.clientHeight || innerHeight);
const game = createGame({ seed, layout: layoutFor(aspect()) });
const stage = createStage(canvas, { quality });
const enzymes = createEnzymeLayer(stage.scene, game);
const molecules = createMoleculeLayer(stage.scene, game);
const effects = createEffects(stage.scene, game);
const input = createInput(canvas, stage, game, molecules);
const hud = createHud(game, stage, input);
const audio = createAudio(game);
const soundButton = document.getElementById('btn-sound');
soundButton.setAttribute('aria-pressed', String(audio.enabled));
soundButton.addEventListener('click', () => soundButton.setAttribute('aria-pressed', String(audio.toggle())));

game.on('wave-start', () => { enzymes.reset(); molecules.reset(); });

// the intro shows the first wave's enzyme idling behind the card
game.start(0);
game.state.status = 'intro';
game.state.message = { text: 'Drag molecules into the matching enzyme pockets. Shape and colour tell you what fits.', tone: 'info', id: game.state.message.id + 1 };
const startWave = Number(params.get('wave'));
if (startWave > 0 && startWave <= LEVELS.length) { document.getElementById('intro').hidden = true; game.start(startWave - 1); }

let frozen = false;
let last = performance.now();
let time = 0;

function frame(dt) {
  time += dt;
  game.step(dt);
  input.update();
  stage.update(dt, time);
  enzymes.update(dt, time, input.ui);
  molecules.update(dt, time, input.ui);
  effects.update(dt, time, input.ui);
  hud.update(dt);
  stage.render();
}

function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!frozen) frame(dt);
}

function fitScreen() {
  game.setLayout(layoutFor(aspect()));
  document.documentElement.dataset.layout = game.state.layout;
  stage.frame(game.state.bounds, game.state.layout);
}
window.addEventListener('resize', fitScreen);
const KEYS = { r: 'btn-restart', p: 'btn-pause', l: 'btn-labels', n: 'btn-next', m: 'btn-sound' };
window.addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const id = KEYS[e.key.toLowerCase()];
  if (id) document.getElementById(id)?.click();
  if (e.key === 'Enter' && !document.getElementById('intro').hidden) document.getElementById('btn-start').click();
});
fitScreen();
requestAnimationFrame(loop);

window.Catalyst = {
  game, stage, input, hud, audio, levels: LEVELS, ready: true,
  debug: {
    /** Stops the real-time loop (tests drive time with advance). */
    freeze(on = true) { frozen = on; last = performance.now(); },
    /** Runs `seconds` of game time in frames of `dt`, rendering only the last frame. */
    advance(seconds, dt = 1 / 30) {
      const n = Math.max(1, Math.round(seconds / dt));
      for (let i = 0; i < n; i++) {
        time += dt;
        game.step(dt);
        input.update();
        stage.update(dt, time);
        enzymes.update(dt, time, input.ui);
        molecules.update(dt, time, input.ui);
        effects.update(dt, time, input.ui);
        hud.update(dt);
      }
      stage.render();
    },
    render() { stage.render(); },
    /** Screen position (CSS px) of a world point, for driving the pointer in tests. */
    toScreen(x, y, z) {
      const v = stage.camera.position.clone();
      v.set(x, y, z).project(stage.camera);
      const r = canvas.getBoundingClientRect();
      return { x: r.left + (v.x * 0.5 + 0.5) * r.width, y: r.top + (-v.y * 0.5 + 0.5) * r.height };
    },
  },
};
document.documentElement.dataset.ready = '1';
