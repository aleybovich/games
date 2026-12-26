// The help's pictures as they are really painted (js/ui/help-picture.js: paintHelpPicture, with the flight screen's
// own painter inside), against a canvas that only keeps count of its transform: on every shape of screen every
// numbered callout finds the thing it names. A callout that the HUD stopped drawing a mark for, or that a changed
// layout moved out of its close-up, comes back in `missing`, and this is where that fails.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { useThreeInNode } from '../harness/three-cache.mjs';

useThreeInNode();                          // js/ui/hud.js imports the engine's three.js for its vector maths

// the page's colour tokens, as css/base.css has them: the painter finds a mark by the colour the HUD drew it in
const CSS = fs.readFileSync(new URL('../../css/base.css', import.meta.url), 'utf8');
const token = name => (new RegExp(name + '\\s*:\\s*([^;]+);').exec(CSS) || ['', ''])[1].trim();
globalThis.document = { documentElement: {} };
globalThis.getComputedStyle = () => ({ getPropertyValue: token });
globalThis.window = { devicePixelRatio: 2 };

const { paintHelpPicture, paintStagedScope } = await import('../../js/ui/help-picture.js');
const { setScopePainter } = await import('../../js/ui/hud.js');
const { helpPages, shownCallouts } = await import('../../js/ui/help-pages.js');
const { helpScreen, wholeScale } = await import('../../js/ui/help-scenes.js');

const LETTER_SHARE = 0.56;                 // a letter's width as a share of the font's size: near enough for both faces

/** A canvas whose 2D context draws nothing, measures words by their length and keeps its transform, as a real one does. */
function countingCanvas() {
  let matrix = [1, 0, 0, 1, 0, 0];
  const saved = [];
  const state = { font: '10px x', textAlign: 'left', fillStyle: '#000', strokeStyle: '#000', lineWidth: 1 };
  const fontPx = () => Number((/([\d.]+)px/.exec(state.font) || [0, 10])[1]);
  const does = {
    save() { saved.push({ matrix: matrix.slice(), state: { ...state } }); },
    restore() {
      const was = saved.pop();
      if (!was) return;
      matrix = was.matrix;
      Object.assign(state, was.state);
    },
    setTransform(a, b, c, d, e, f) { matrix = [a, b, c, d, e, f]; },
    getTransform: () => ({ a: matrix[0], b: matrix[1], c: matrix[2], d: matrix[3], e: matrix[4], f: matrix[5] }),
    translate(x, y) {
      matrix[4] += matrix[0] * x + matrix[2] * y;
      matrix[5] += matrix[1] * x + matrix[3] * y;
    },
    scale(x, y) { matrix = [matrix[0] * x, matrix[1] * x, matrix[2] * y, matrix[3] * y, matrix[4], matrix[5]]; },
    rotate(angle) {
      const cos = Math.cos(angle), sin = Math.sin(angle), [a, b, c, d] = matrix;
      matrix = [a * cos + c * sin, b * cos + d * sin, c * cos - a * sin, d * cos - b * sin, matrix[4], matrix[5]];
    },
    measureText: str => ({ width: String(str).length * fontPx() * LETTER_SHARE }),
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
  };
  const context = new Proxy(state, {
    get: (target, name) => (name in does ? does[name] : name in target ? target[name] : () => {}),
    set: (target, name, value) => { target[name] = value; return true; },
  });
  return { width: 0, height: 0, style: {}, getContext: () => context };
}

// the windows the help is read in, and about the room its sheet (css/menu.css) leaves a picture in each: `whole` is
// how wide the picture of the whole screen is, `close` a close-up, `viewH` how much of the page shows at once
const WINDOWS = [
  { name: 'phone upright', W: 402, H: 750, touch: true, whole: 402, close: 402, viewH: 600 },
  { name: 'small phone upright', W: 360, H: 640, touch: true, whole: 360, close: 360, viewH: 490 },
  { name: 'smallest phone upright', W: 320, H: 568, touch: true, whole: 320, close: 320, viewH: 420 },
  { name: 'phone on its side', W: 750, H: 402, touch: true, whole: 714, close: 328, viewH: 300 },
  { name: 'desktop', W: 1280, H: 720, touch: false, whole: 1036, close: 476, viewH: 520 },
  // phones with a notch and a home bar: the layout keeps its instruments off them, and the pictures follow
  { name: 'notched phone upright', W: 402, H: 874, touch: true, whole: 402, close: 402, viewH: 640, safe: { top: 59, bottom: 34 } },
  { name: 'notched phone on its side', W: 874, H: 402, touch: true, whole: 760, close: 350, viewH: 290, safe: { left: 59, right: 59, bottom: 21 } },
];
const MIN_CLOSE_UP_PX = 180;               // as ui/help-ui.js

function paintOne(picture, win, leftHand) {
  const whole = picture.frame === 'screen';
  const room = whole ? win.whole : win.close;
  const screen = whole ? helpScreen(room, win.viewH, win.W, win.H) : { W: win.W, H: win.H };
  const wide = whole ? Math.round(room * wholeScale(screen, win.viewH)) : room;
  return paintHelpPicture(countingCanvas(), picture, { wide, screen, touch: win.touch, leftHand, safe: win.safe, most: Math.max(MIN_CLOSE_UP_PX, win.viewH) });
}

test('every callout of every picture is on its picture, whatever the screen', () => {
  setScopePainter((g, box, host) => paintStagedScope(g, box, host), () => '20');     // as main.js does while the help paints
  let painted = 0;
  for (const win of WINDOWS) {
    for (const leftHand of win.touch ? [false, true] : [false]) {
      for (const page of helpPages(win.touch)) {
        for (const block of page.blocks) {
          if (!block.picture) continue;
          const { missing } = paintOne(block.picture, win, leftHand);
          const names = missing.map(n => n + ' "' + shownCallouts(block.picture, win.touch)[n - 1].name + '"');
          assert.deepEqual(names, [], `${win.name}${leftHand ? ', left-handed' : ''}, page ${page.tab}, picture "${block.picture.scene}": the HUD drew nothing for callout ${names.join(', ')}`);
          painted += 1;
        }
      }
    }
  }
  assert.ok(painted > 120, 'the pictures were painted at all');
  setScopePainter(null);
});
