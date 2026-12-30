// Paints one picture of the help on a canvas: a staged moment (ui/help-scenes.js) seen through the flight screen
// itself. The HUD is the game's own painter (ui/hud.js: paintHud) working from the game's own layout
// (model/hud-layout.js: flightLayout), so a picture shows what the flight screen shows and changes when it does.
// Round it this file paints what a flight has and the painter has not: a plain sky and ground, a silhouette where
// the helicopter stands (the layout's own box for it), stand-ins for the DOM buttons, a stand-in for the inside of
// the radar scope (the real one keeps tracks of the live flight), and the numbered callouts.
//
// Nothing about a callout is a pixel written down. The HUD is painted twice: first through a context that notes
// what is drawn where (every stroke, fill and word), then for the eye. A callout names a thing (a box of the
// layout, the mark on a thing of the scene, words the HUD wrote: ui/help-pages.js lists the kinds) and is put on what
// the first pass found there; a close-up is cropped round what its picture names the same way. A callout whose
// thing the HUD did not draw is left out and reported (`missing`), so a check can see that a mark went away.
import { paintHud, leadPoint } from './hud.js';
import { flightLayout, arrowPlace } from '../model/hud-layout.js';
import { rocketImpactPoint, rocketAirShot, rocketGroundShot, entityById } from '../model/weapons.js';
import { STICK } from '../model/stick.js';
import { SCENES, INSTRUMENTS, stage, farPoint } from './help-scenes.js';
import { shownCallouts } from './help-pages.js';
import { scopeRangeM } from './map-ui.js';

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const DISPLAY = '"Chakra Petch","Segoe UI",system-ui,sans-serif', MONO = '"IBM Plex Mono",ui-monospace,Menlo,Consolas,monospace';
const MAX_RATIO = 3;
const NARROW_W = 900;                // as css: a window narrower than this drops the key hints on the buttons
const CROP_PAD_PX = 30;              // room round what a close-up shows, for the callouts
const NEAR_PX = 17;                  // a mark belongs to a point when its middle is this near
const WORDS_GAP_PX = 16;             // words belong to a mark when they are this near it
const ARROW_WORDS_GAP_PX = 36;       // an arrow's words stand further from it
const ARROW_SIZE_PX = 12, ARROW_MAX_PX = 40;       // about what an arrow to something out of view measures, and the most
const ARROW_ASIDE_PX = 40;           // how far from its own place another arrow can have pushed it
const BADGE_R = 10.5;
const STICK_KNOB_PX = 21;
const KEY_OF = { gun: 'SPACE', msl: 'M', rkt: 'G', flr: 'X' };

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/* ---------- while a help picture is being painted ---------- */
let painting = false;
/** True while the HUD is painting a help picture, not the flight: main.js hands the HUD a scope and a message probe that ask. */
export const paintingHelp = () => painting;

/* ---------- colours: the page's own tokens (css/base.css) ---------- */
let tokens = null;
function colours() {
  if (tokens) return tokens;
  const style = getComputedStyle(document.documentElement);
  const token = name => style.getPropertyValue(name).trim();
  tokens = { green: token('--hud'), amber: token('--amber'), red: token('--red'), blue: token('--blue'), ink: token('--ink'), muted: token('--muted') };
  return tokens;
}
/** A colour as 'r,g,b' whatever way it is written and however clear it is: '#ffc04d', 'rgba(255, 192, 77, 0.6)'. */
function rgbOf(colour) {
  const text = String(colour).trim();
  if (text[0] === '#') {
    const hex = text.length === 4 ? text.replace(/[0-9a-f]/gi, ch => ch + ch) : text;
    return parseInt(hex.slice(1, 3), 16) + ',' + parseInt(hex.slice(3, 5), 16) + ',' + parseInt(hex.slice(5, 7), 16);
  }
  const parts = text.match(/[\d.]+/g) || [];
  return parts.slice(0, 3).map(Number).join(',');
}

/* ---------- the first pass: a context that notes what is drawn where ---------- */
/**
 * Wraps a 2D context. Everything is drawn as usual, and every stroke, fill and piece of text is also noted in
 * `marks` as { kind 'line' | 'fill' | 'text', x, y, w, h, rgb, text }, in the picture's own pixels (`unit` device
 * pixels each), whatever transform the painter had set.
 */
function recorder(g, unit) {
  const marks = [];
  const path = { open: false, x0: 0, y0: 0, x1: 0, y1: 0 };
  const grow = (box, x, y) => {
    const m = g.getTransform();
    const px = (m.a * x + m.c * y + m.e) / unit, py = (m.b * x + m.d * y + m.f) / unit;
    if (!box.open) {
      box.open = true;
      box.x0 = box.x1 = px;
      box.y0 = box.y1 = py;
      return;
    }
    box.x0 = Math.min(box.x0, px);
    box.x1 = Math.max(box.x1, px);
    box.y0 = Math.min(box.y0, py);
    box.y1 = Math.max(box.y1, py);
  };
  const note = (kind, box, colour, text) => {
    if (box.open) marks.push({ kind, x: box.x0, y: box.y0, w: box.x1 - box.x0, h: box.y1 - box.y0, rgb: rgbOf(colour), text: text || '' });
  };
  const whole = (kind, colour, x, y, w, h, text) => {
    const box = { open: false, x0: 0, y0: 0, x1: 0, y1: 0 };
    grow(box, x, y);
    grow(box, x + w, y + h);
    note(kind, box, colour, text);
  };
  const seen = {
    beginPath() { path.open = false; },
    moveTo(x, y) { grow(path, x, y); },
    lineTo(x, y) { grow(path, x, y); },
    arcTo(xa, ya, xb, yb) { grow(path, xa, ya); grow(path, xb, yb); },
    arc(x, y, r) { grow(path, x - r, y - r); grow(path, x + r, y + r); },
    ellipse(x, y, rx, ry) { grow(path, x - rx, y - ry); grow(path, x + rx, y + ry); },
    rect(x, y, w, h) { grow(path, x, y); grow(path, x + w, y + h); },
    stroke() { note('line', path, g.strokeStyle); },
    fill() { note('fill', path, g.fillStyle); },
    fillRect(x, y, w, h) { whole('fill', g.fillStyle, x, y, w, h); },
    strokeRect(x, y, w, h) { whole('line', g.strokeStyle, x, y, w, h); },
    fillText(str, x, y) {
      const size = parseFloat((/([\d.]+)px/.exec(g.font) || [0, 10])[1]);
      const wide = g.measureText(str).width;
      const left = g.textAlign === 'center' ? x - wide / 2 : g.textAlign === 'right' || g.textAlign === 'end' ? x - wide : x;
      whole('text', g.fillStyle, left, y - size * 0.78, wide, size, String(str));
    },
  };
  const context = new Proxy(g, {
    get(target, key) {
      const value = target[key];
      if (typeof value !== 'function') return value;
      const watch = seen[key];
      if (!watch) return value.bind(target);
      return (...args) => {
        watch(...args);
        return value.apply(target, args);
      };
    },
    set(target, key, value) {
      target[key] = value;
      return true;
    },
  });
  return { context, marks };
}

/* ---------- finding the thing a callout names ---------- */
const middle = m => ({ x: m.x + m.w / 2, y: m.y + m.h / 2 });
const area = m => m.w * m.h;
function union(list) {
  if (!list.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const m of list) {
    x0 = Math.min(x0, m.x);
    y0 = Math.min(y0, m.y);
    x1 = Math.max(x1, m.x + m.w);
    y1 = Math.max(y1, m.y + m.h);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
/** How far apart two boxes are (0 when they touch or overlap). */
function gapBetween(a, b) {
  const dx = Math.max(0, a.x - (b.x + b.w), b.x - (a.x + a.w)), dy = Math.max(0, a.y - (b.y + b.h), b.y - (a.y + a.h));
  return Math.hypot(dx, dy);
}
/** A box and the words the HUD wrote beside it (a name, a distance under the name). */
function withWords(box, marks, gap) {
  let out = box;
  for (let pass = 0; pass < 2; pass++) {
    out = union([out, ...marks.filter(m => m.kind === 'text' && gapBetween(out, m) <= (pass ? WORDS_GAP_PX : gap))]);
  }
  return out;
}
const P = { x: 0, y: 0, behind: false };
function seenAt(view, point) {
  view.project(point.x, point.y, point.z, P);
  return P.behind ? null : { x: P.x, y: P.y };
}
/** What was drawn (not written) with its middle within `reach` of a point, in the colours asked for, smallest first. */
function inkAt(view, at, reach, wanted) {
  if (!at) return [];
  const rgbs = wanted ? [].concat(wanted).map(name => rgbOf(colours()[name])) : null;
  return view.marks.filter(m => {
    if (m.kind === 'text' || (rgbs && !rgbs.includes(m.rgb))) return false;
    const c = middle(m);
    return Math.hypot(c.x - at.x, c.y - at.y) <= reach;
  }).sort((a, b) => area(a) - area(b));
}
function nosePoint(view) {
  const heli = view.game.sim.heli;
  return seenAt(view, farPoint(heli, heli.yaw, heli.pitch));
}
/** The rockets' ring as the HUD decides it: on the marked aircraft while a salvo would be led, else where they fall. */
function ringPoint(view) {
  const sim = view.game.sim, heli = sim.heli;
  const target = heli.targetId ? entityById(sim, heli.targetId) : null;
  const at = target && target.cls === 'air' ? rocketAirShot(sim, view.game.map) : rocketImpactPoint(sim, view.game.map);
  return at && at.ok ? seenAt(view, at) : null;
}
const MARKS = {
  nose: view => union(inkAt(view, nosePoint(view), 8, 'green').filter(m => m.w < 50)),
  threat: view => union(inkAt(view, nosePoint(view), 6).filter(m => m.w >= 50)),
  path(view) {
    const heli = view.game.sim.heli;
    return union(inkAt(view, seenAt(view, farPoint(heli, heli.yaw, Math.atan2(heli.vs, Math.abs(heli.speed) || 1))), 6));
  },
  lead(view) {
    const sim = view.game.sim, target = sim.heli.targetId ? entityById(sim, sim.heli.targetId) : null;
    return target ? union(inkAt(view, seenAt(view, leadPoint(sim.heli, target)), 4, 'green')) : null;
  },
  ring: view => union(inkAt(view, ringPoint(view), 7, 'amber')),
};
function thingBox(view, at) {
  const point = view.points[at.thing];
  const ink = point ? inkAt(view, seenAt(view, point), NEAR_PX, at.colour) : [];
  if (!ink.length) return null;
  const box = at.pick === 'inner' ? ink[0] : at.pick === 'outer' ? ink[ink.length - 1] : union(ink);
  return { x: box.x, y: box.y, w: box.w, h: box.h };
}
/** A line of the pitch ladder: the flat strokes level with that many degrees over the horizon, either side of the nose. */
function rungBox(view, degrees) {
  const heli = view.game.sim.heli;
  const level = seenAt(view, farPoint(heli, heli.yaw, degrees * DEG));
  if (!level) return null;
  const strokes = view.marks.filter(m => m.kind === 'line' && m.h < 4 && m.w > 8 && Math.abs(middle(m).y - level.y) < 3 && Math.abs(middle(m).x - level.x) < view.layout.W / 3);
  strokes.sort((a, b) => b.w - a.w || a.x - b.x);
  return strokes[0] || null;           // one of its two halves: a callout's line then ends on the line, not in the gap
}
function wordsBox(view, at) {
  const near = at.near && view.points[at.near] ? seenAt(view, view.points[at.near]) : null;
  const found = view.marks.filter(m => m.kind === 'text' && m.text.startsWith(at.words));
  if (!found.length) return null;
  if (near) found.sort((a, b) => Math.hypot(middle(a).x - near.x, middle(a).y - near.y) - Math.hypot(middle(b).x - near.x, middle(b).y - near.y));
  let box = found[0];
  for (let line = 1; line < (at.lines || 1); line++) {
    const under = view.marks.find(m => m.kind === 'text' && m.y > box.y + box.h * 0.5 && m.y - (box.y + box.h) < 6 && m.x < box.x + box.w && m.x + m.w > box.x);
    if (under) box = union([box, under]);
  }
  return { x: box.x, y: box.y, w: box.w, h: box.h };
}
/**
 * The arrow to a thing that is out of view: the small filled dart nearest the place the layout gives such an arrow
 * (model/hud-layout.js: arrowPlace, the rule the HUD itself places it by; an arrow painted before it may have made
 * it stand a little aside).
 */
function arrowBox(view, at) {
  const point = view.points[at.arrow];
  if (!point) return null;
  view.project(point.x, point.y, point.z, P);
  const want = arrowPlace(view.layout, P, ARROW_SIZE_PX, [], {});
  let best = null, nearest = ARROW_ASIDE_PX;
  for (const m of view.marks) {
    if (m.kind !== 'fill' || m.w > ARROW_MAX_PX || m.h > ARROW_MAX_PX) continue;
    const c = middle(m), away = Math.hypot(c.x - want.x, c.y - want.y);
    if (away >= nearest) continue;
    nearest = away;
    best = m;
  }
  return best ? { x: best.x, y: best.y, w: best.w, h: best.h } : null;
}
function stickBox(view) {
  const input = view.game.input, reach = STICK.REACH_PX;
  if (!input.stick) return null;
  return union([
    { x: input.stickX - reach, y: input.stickY - reach, w: reach * 2, h: reach * 2 },
    { x: input.knobX - STICK_KNOB_PX, y: input.knobY - STICK_KNOB_PX, w: STICK_KNOB_PX * 2, h: STICK_KNOB_PX * 2 },
  ]);
}
/** Where the thing a callout names is on the picture, as a box in the picture's own pixels; null when it is not there. */
function find(view, at) {
  let box = null, shape = 'box';
  if (at.box) {
    box = union(at.box.map(name => view.layout[name]).filter(Boolean));
    shape = 'frame';
  } else if (at.thing) {
    box = thingBox(view, at);
    shape = at.pick === 'outer' ? 'diamond' : at.pick === 'inner' ? 'box' : 'round';
  } else if (at.mark) {
    box = MARKS[at.mark](view);
    shape = 'round';
  } else if (at.rung !== undefined) {
    box = rungBox(view, at.rung);
  } else if (at.arrow) {
    box = arrowBox(view, at);
    shape = 'round';
  } else if (at.words && at.words !== true) {
    box = wordsBox(view, at);
  } else if (at.stick) {
    box = stickBox(view);
    shape = 'frame';
  }
  if (box && at.words === true) box = withWords(box, view.marks, at.arrow ? ARROW_WORDS_GAP_PX : WORDS_GAP_PX);
  return box ? { x: box.x, y: box.y, w: box.w, h: box.h, shape } : null;
}

/* ---------- the world behind the HUD ---------- */
const FIELDS = ['#8a8a52', '#6f7a44', '#a39760', '#5f6d3d', '#93875a', '#787f4a', '#b3a76e'];
const HAZE = [203, 205, 190];
const FIELD_NEAR_M = 70, FIELD_STEP = 1.32, FIELD_ROWS = 18, FIELD_W_M = 240, FIELD_COLS = 16, FIELD_HAZE_M = 9000;
const hexRgb = hex => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
const FIELD_RGB = FIELDS.map(hexRgb);
const A = { x: 0, y: 0, behind: false }, B = { x: 0, y: 0, behind: false }, C = { x: 0, y: 0, behind: false }, D = { x: 0, y: 0, behind: false };
/** Sky over a patchwork of fields that runs to a hazy horizon: plain, but it lies as the camera sees it. */
function paintWorld(g, view) {
  const { W, H } = view.layout, heli = view.game.sim.heli;
  const horizon = clamp(view.horizonY, 0, H);
  const sky = g.createLinearGradient(0, 0, 0, Math.max(1, horizon));
  sky.addColorStop(0, '#3d5d92');
  sky.addColorStop(0.55, '#7f9cc4');
  sky.addColorStop(1, '#d3dbe0');
  g.fillStyle = sky;
  g.fillRect(-W, -H, W * 3, horizon + H);
  const land = g.createLinearGradient(0, horizon, 0, H);
  land.addColorStop(0, 'rgb(' + HAZE.join(',') + ')');
  land.addColorStop(0.2, '#8f8d62');
  land.addColorStop(1, '#646c3e');
  g.fillStyle = land;
  g.fillRect(-W, horizon, W * 3, H * 2 - horizon);
  // fields: a grid along the heading, each row further off and deeper than the last, fading into the haze
  const fx = Math.sin(heli.yaw), fz = -Math.cos(heli.yaw), rx = Math.cos(heli.yaw), rz = Math.sin(heli.yaw);
  const at = (out, ahead, right) => view.project(heli.x + fx * ahead + rx * right, 0, heli.z + fz * ahead + rz * right, out);
  let near = FIELD_NEAR_M;
  for (let row = 0; row < FIELD_ROWS; row++) {
    const far = near * FIELD_STEP;
    const haze = Math.min(1, Math.pow(near / FIELD_HAZE_M, 0.55));
    for (let col = -FIELD_COLS; col < FIELD_COLS; col++) {
      at(A, near, col * FIELD_W_M);
      at(B, near, (col + 1) * FIELD_W_M);
      at(C, far, (col + 1) * FIELD_W_M);
      at(D, far, col * FIELD_W_M);
      if (A.behind || B.behind || C.behind || D.behind) continue;
      if (Math.max(A.x, B.x, C.x, D.x) < -W || Math.min(A.x, B.x, C.x, D.x) > W * 2 || Math.min(C.y, D.y) > H * 2) continue;
      const rgb = FIELD_RGB[((row * 7 + col * 13) % FIELD_RGB.length + FIELD_RGB.length) % FIELD_RGB.length];
      g.fillStyle = 'rgb(' + rgb.map((v, i) => Math.round(v + (HAZE[i] - v) * haze)).join(',') + ')';
      g.beginPath();
      g.moveTo(A.x, A.y);
      g.lineTo(B.x, B.y);
      g.lineTo(C.x, C.y);
      g.lineTo(D.x, D.y);
      g.closePath();
      g.fill();
    }
    near = far;
  }
}
/** A helicopter seen from behind, filling the place the layout keeps for it: rotor head at the top, the tail's end at the bottom. */
function paintHelicopter(g, layout) {
  const b = layout.heli, cx = b.x + b.w / 2, w = b.w, h = b.h;
  const body = '#2c3529', edge = 'rgba(214,226,208,.34)';
  // the rotor: a blur, much wider than the box
  g.beginPath();
  g.ellipse(cx, b.y + h * 0.03, w * 0.98, Math.max(2, h * 0.05), 0, 0, TAU);
  g.fillStyle = 'rgba(30,36,30,.2)';
  g.fill();
  g.lineWidth = 1;
  g.strokeStyle = 'rgba(30,36,30,.4)';
  g.stroke();
  g.fillStyle = body;
  g.fillRect(cx - w * 0.02, b.y, w * 0.04, h * 0.2);                  // the mast
  // stub wings, drooping, with a pod under each end
  g.beginPath();
  g.moveTo(cx - w * 0.5, b.y + h * 0.56);
  g.lineTo(cx - w * 0.1, b.y + h * 0.4);
  g.lineTo(cx + w * 0.1, b.y + h * 0.4);
  g.lineTo(cx + w * 0.5, b.y + h * 0.56);
  g.lineTo(cx + w * 0.5, b.y + h * 0.61);
  g.lineTo(cx + w * 0.1, b.y + h * 0.5);
  g.lineTo(cx - w * 0.1, b.y + h * 0.5);
  g.lineTo(cx - w * 0.5, b.y + h * 0.61);
  g.closePath();
  g.fill();
  for (const side of [-1, 1]) {
    g.fillRect(cx + side * w * 0.42 - w * 0.045, b.y + h * 0.58, w * 0.09, h * 0.09);
    g.fillRect(cx + side * w * 0.27 - w * 0.04, b.y + h * 0.52, w * 0.08, h * 0.08);
  }
  // the body, and the tail boom coming toward the eye
  g.beginPath();
  g.ellipse(cx, b.y + h * 0.38, w * 0.13, h * 0.2, 0, 0, TAU);
  g.fill();
  g.strokeStyle = edge;
  g.stroke();
  g.beginPath();
  g.moveTo(cx - w * 0.06, b.y + h * 0.5);
  g.lineTo(cx + w * 0.06, b.y + h * 0.5);
  g.lineTo(cx + w * 0.025, b.y + h);
  g.lineTo(cx - w * 0.025, b.y + h);
  g.closePath();
  g.fill();
  g.fillRect(cx - w * 0.012, b.y + h * 0.66, w * 0.024, h * 0.34);    // the fin
  g.fillRect(cx - w * 0.16, b.y + h * 0.84, w * 0.32, h * 0.035);     // the tailplane
}

/* ---------- stand-ins for what the page draws with the DOM (css/flight.css has the looks) ---------- */
function roundPath(g, b, r) {
  g.beginPath();
  g.moveTo(b.x + r, b.y);
  g.arcTo(b.x + b.w, b.y, b.x + b.w, b.y + b.h, r);
  g.arcTo(b.x + b.w, b.y + b.h, b.x, b.y + b.h, r);
  g.arcTo(b.x, b.y + b.h, b.x, b.y, r);
  g.arcTo(b.x, b.y, b.x + b.w, b.y, r);
  g.closePath();
}
function spaced(g, px) { if ('letterSpacing' in g) g.letterSpacing = px + 'px'; }
function shadowed(g, str, x, y, colour) {
  g.lineJoin = 'round';
  g.lineWidth = 3;
  g.strokeStyle = 'rgba(0,0,0,.55)';
  g.strokeText(str, x, y);
  g.fillStyle = colour;
  g.fillText(str, x, y);
}
/** A flat button of the flight screen (View, Menu, the context button): its word, and on a wide keyboard screen its key. */
function flatButton(g, layout, b, word, key, bars) {
  const c = colours();
  roundPath(g, b, 4);
  g.fillStyle = 'rgba(5,12,8,.3)';
  g.fill();
  g.lineWidth = 1;
  g.strokeStyle = 'rgba(141,255,154,.4)';
  g.stroke();
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  if (bars) {
    g.fillStyle = c.green;
    for (let i = 0; i < 3; i++) g.fillRect(cx - 9, cy - 7 + i * 6, 18, 2);
    return;
  }
  const hint = !layout.touch && layout.W >= NARROW_W && key ? key : '';
  g.font = '600 ' + (layout.touch ? 12.5 : 12) + 'px ' + DISPLAY;
  spaced(g, 1.2);
  const wide = g.measureText(word).width;
  g.font = '500 10px ' + MONO;
  spaced(g, 0);
  const hintWide = hint ? g.measureText(hint).width + 6 : 0;
  g.textAlign = 'left';
  g.font = '600 ' + (layout.touch ? 12.5 : 12) + 'px ' + DISPLAY;
  spaced(g, 1.2);
  shadowed(g, word, cx - (wide + hintWide) / 2, cy + 4.5, c.green);
  spaced(g, 0);
  if (!hint) return;
  g.font = '500 10px ' + MONO;
  g.fillStyle = c.muted;
  g.fillText(hint, cx - (wide + hintWide) / 2 + wide + 6, cy + 4);
}
const CONTEXT = { land: ['LAND', 'L'], fast: ['TIME ×4', 'C'] };
/** What the thumb buttons show now, by the same rules as ui/input.js: showThumbs. */
function thumbState(game) {
  const sim = game.sim, heli = sim.heli;
  return {
    gun: { word: 'GUN', count: heli.gun, hot: !!heli.gunJam, heat: clamp(heli.gunHeat, 0, 1), on: !!heli.firing },
    msl: { word: 'MSL', count: heli.lockKind === 'atgm' ? heli.atgm : heli.aam, locked: heli.lock >= 1 },
    rkt: { word: 'RKT', count: heli.rockets, led: heli.rockets > 0 && (rocketAirShot(sim, game.map).ok || rocketGroundShot(sim, game.map).ok) },
    flr: { word: 'FLR', count: heli.flares, alarm: heli.warn.missiles > 0, cover: heli.flareCover > 0 },
    tgt: { word: 'TGT' },
  };
}
/** One round thumb button, middle cx, cy and radius r, as css/flight.css draws it in the state given. */
function thumbButton(g, name, state, cx, cy, r) {
  const c = colours();
  const gun = name === 'gun', amber = name === 'msl' || name === 'rkt', blue = name === 'flr';
  let line = 'rgba(141,255,154,.46)', back = 'rgba(5,12,8,.2)', words = c.green, ring = '';
  if (gun) {
    line = state.hot ? c.amber : state.on ? c.red : 'rgba(255,90,77,.85)';
    back = state.hot ? 'rgba(255,192,77,.2)' : state.on ? 'rgba(255,90,77,.5)' : 'rgba(255,90,77,.1)';
    words = state.hot ? c.amber : '#ffd9d4';
  } else if (amber) {
    line = state.locked ? c.red : state.led ? c.amber : 'rgba(255,192,77,.72)';
    back = state.led ? 'rgba(255,192,77,.24)' : 'rgba(255,192,77,.07)';
    words = state.locked ? '#ffd9d4' : c.amber;
    ring = state.locked ? 'rgba(255,90,77,.55)' : state.led ? 'rgba(255,192,77,.6)' : '';
  } else if (blue) {
    line = state.alarm ? c.red : 'rgba(156,210,255,.72)';
    back = state.cover ? 'rgba(156,210,255,.22)' : 'rgba(156,210,255,.06)';
    words = c.blue;
    ring = state.alarm ? 'rgba(255,90,77,.6)' : '';
  }
  g.save();
  if (state.count !== undefined && state.count <= 0) g.globalAlpha = 0.4;
  g.beginPath();
  g.arc(cx, cy, r, 0, TAU);
  g.fillStyle = back;
  g.fill();
  if (gun && state.heat > 0) {
    g.save();
    g.clip();
    g.fillStyle = 'rgba(255,170,60,.45)';
    g.fillRect(cx - r, cy + r - 2 * r * state.heat, r * 2, 2 * r * state.heat);
    g.restore();
  }
  g.lineWidth = gun ? 2 : 1;
  g.strokeStyle = line;
  g.stroke();
  if (ring) {
    g.beginPath();
    g.arc(cx, cy, r - 2, 0, TAU);
    g.lineWidth = 2;
    g.strokeStyle = ring;
    g.stroke();
  }
  const counted = state.count !== undefined;
  g.textAlign = 'center';
  g.font = '700 ' + (gun ? 15 : 11) + 'px ' + DISPLAY;
  spaced(g, gun ? 1.2 : 0.9);
  shadowed(g, state.word, cx, cy + (counted ? (gun ? -1 : -1.5) : 4), words);
  spaced(g, 0);
  if (counted) {
    g.font = (gun ? '500 11.5px ' : '600 12.5px ') + MONO;
    shadowed(g, String(state.count), cx, cy + (gun ? 14 : 12), words);
  }
  g.restore();
}
function liftButton(g, b, up) {
  roundPath(g, b, 14);
  g.fillStyle = 'rgba(5,12,8,.22)';
  g.fill();
  g.lineWidth = 1;
  g.strokeStyle = 'rgba(141,255,154,.46)';
  g.stroke();
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2, dir = up ? -1 : 1;
  g.beginPath();
  g.moveTo(cx, cy + dir * 8);
  g.lineTo(cx - 11, cy - dir * 8);
  g.lineTo(cx + 11, cy - dir * 8);
  g.closePath();
  g.fillStyle = colours().green;
  g.fill();
}
/** Every button the page lays over the HUD, on its box from the layout, but those named in `hidden`. */
function paintControls(g, layout, game, hidden = []) {
  const shown = name => layout[name] && !hidden.includes(name);
  if (shown('bView')) flatButton(g, layout, layout.bView, 'VIEW', 'V', false);
  if (shown('wing')) flatButton(g, layout, layout.wing, 'TWO: HUNT', 'H', false);
  if (shown('bMenu')) flatButton(g, layout, layout.bMenu, 'MENU', 'Esc', layout.touch);
  const context = CONTEXT[game.context];
  if (context && shown('ctx')) flatButton(g, layout, layout.ctx, context[0], context[1], false);
  if (shown('liftUp')) liftButton(g, layout.liftUp, true);
  if (shown('liftDown')) liftButton(g, layout.liftDown, false);
  const state = thumbState(game);
  for (const name of ['tgt', 'flr', 'rkt', 'msl', 'gun']) {
    const b = layout[name];
    if (shown(name)) thumbButton(g, name, state[name], b.x + b.w / 2, b.y + b.h / 2, b.w / 2);
  }
}

/**
 * The inside of the radar scope for a staged scene: the helicopter in the middle, nose up, bases and contacts round
 * it. A stand-in: the flight's own scope (ui/map-ui.js: paintScope) keeps tracks of the live flight as it paints.
 * The same arguments as that one; main.js hands the HUD whichever fits.
 */
export function paintStagedScope(g, box, host) {
  const sim = host.sim, heli = sim.heli, c = colours();
  const cx = box.x + box.w / 2, cy = box.y + box.h / 2, R = Math.min(box.w, box.h) / 2 - 1;
  const k = R / scopeRangeM(), cos = Math.cos(heli.yaw), sin = Math.sin(heli.yaw);
  const put = (x, z) => ({ x: cx + ((x - heli.x) * cos + (z - heli.z) * sin) * k, y: cy - ((x - heli.x) * sin - (z - heli.z) * cos) * k });
  g.beginPath();
  g.arc(cx, cy, R, 0, TAU);
  g.fillStyle = 'rgba(8,20,22,.84)';
  g.fill();
  g.lineWidth = 1;
  g.strokeStyle = 'rgba(141,255,154,.55)';
  g.stroke();
  g.save();
  g.clip();
  g.beginPath();
  g.arc(cx, cy, R / 2, 0, TAU);
  g.strokeStyle = 'rgba(141,240,200,.2)';
  g.stroke();
  g.textAlign = 'center';
  g.font = '700 8px ' + DISPLAY;
  for (const base of sim.bases) {
    const at = put(base.x, base.z);
    g.beginPath();
    g.arc(at.x, at.y, 5.5, 0, TAU);
    g.fillStyle = 'rgba(14,30,44,.9)';
    g.fill();
    g.lineWidth = 1.3;
    g.strokeStyle = c.blue;
    g.stroke();
    g.fillStyle = c.ink;
    g.fillText('H', at.x, at.y + 3);
  }
  g.lineWidth = 1.5;
  g.strokeStyle = c.red;
  for (const ent of sim.ents) {
    const at = put(ent.x, ent.z);
    g.beginPath();
    if (ent.cls === 'air') {
      g.moveTo(at.x - 4, at.y + 3);
      g.lineTo(at.x, at.y - 3);
      g.lineTo(at.x + 4, at.y + 3);
    } else {
      g.rect(at.x - 2.5, at.y - 2.5, 5, 5);
    }
    g.stroke();
  }
  g.restore();
  g.beginPath();                       // the helicopter itself
  g.moveTo(cx, cy - 7);
  g.lineTo(cx + 5, cy + 6);
  g.lineTo(cx, cy + 3);
  g.lineTo(cx - 5, cy + 6);
  g.closePath();
  g.fillStyle = c.blue;
  g.fill();
}

/* ---------- the callouts ---------- */
function edgePoint(box, shape, toward) {
  const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
  const dx = toward.x - cx, dy = toward.y - cy, length = Math.hypot(dx, dy) || 1;
  const hw = Math.max(1, box.w / 2), hh = Math.max(1, box.h / 2);
  let share;                           // how far along the line from the middle the outline is met
  if (shape === 'round') share = 1 / Math.hypot(dx / hw, dy / hh);
  else if (shape === 'diamond') share = 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh);
  else share = Math.min(dx ? hw / Math.abs(dx) : Infinity, dy ? hh / Math.abs(dy) : Infinity);
  if (!Number.isFinite(share)) share = 0;
  return { x: cx + dx * share, y: cy + dy * share, far: length * (1 - Math.min(1, share)) };
}
const overlap = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const BADGE_AWAY = [3, 12, 24, 38, 54, 72];
const BADGE_TURNS = 16;
const BADGE_GRID_PX = 7;
const TEXT_ROOM_PX = 5;              // a number right against a word reads as part of it
const BIG_MARK_PX = 60;              // a mark this large is a backing or a dial: a number may stand on its corner
/** How much it costs to put a number's disc here: what it would cover of the HUD's ink, of another callout's thing. */
function coverCost(disc, thing, things, drawn) {
  let cost = 0;
  for (const other of things) if (other !== thing) cost += overlap(disc, other) * 0.5;
  for (const mark of drawn) {
    const big = mark.w > BIG_MARK_PX || mark.h > BIG_MARK_PX;
    if (mark.kind === 'text') cost += overlap(disc, { x: mark.x - TEXT_ROOM_PX, y: mark.y, w: mark.w + TEXT_ROOM_PX * 2, h: mark.h }) * 0.6;
    else cost += overlap(disc, mark) * (big ? 0.01 : 0.12);
  }
  return cost;
}
/**
 * A place for each callout's number: on the picture, on no other number, and covering as little as can be of what
 * the HUD drew or of another callout's thing. The number of a framed thing (an instrument, a button) may stand
 * inside its frame where that is empty; a mark's number stands beside it. `things` are boxes on the canvas (css
 * pixels), `drawn` what the HUD painted. Returns the middles, in the same order.
 */
function placeBadges(things, drawn, W, H) {
  const placed = [];
  const reach = BADGE_R + 2;
  for (const thing of things) {
    const cx = thing.x + thing.w / 2, cy = thing.y + thing.h / 2;
    let best = null, bestCost = Infinity;
    const offer = (x, y, base) => {
      if (x < reach || y < reach || x > W - reach || y > H - reach) return;
      if (placed.some(p => Math.hypot(p.x - x, p.y - y) < BADGE_R * 2 + 4)) return;
      const cost = base + coverCost({ x: x - BADGE_R, y: y - BADGE_R, w: BADGE_R * 2, h: BADGE_R * 2 }, thing, things, drawn);
      if (cost < bestCost) {
        bestCost = cost;
        best = { x, y, inside: base < 1 };
      }
    };
    if (thing.shape === 'frame') {
      // inside the frame, the nearer a corner the better
      for (let x = thing.x + BADGE_R; x <= thing.x + thing.w - BADGE_R; x += BADGE_GRID_PX) {
        for (let y = thing.y + BADGE_R; y <= thing.y + thing.h - BADGE_R; y += BADGE_GRID_PX) {
          const toCorner = Math.min(x - thing.x, thing.x + thing.w - x) + Math.min(y - thing.y, thing.y + thing.h - y);
          offer(x, y, Math.min(0.9, toCorner * 0.004));
        }
      }
    }
    for (const away of BADGE_AWAY) {
      if (best && bestCost < away + 8) break;       // a clean place this near: no need to look further out
      for (let turn = 0; turn < BADGE_TURNS; turn++) {
        const angle = turn * TAU / BADGE_TURNS + Math.PI / 4;
        const dx = Math.cos(angle), dy = Math.sin(angle);
        const out = Math.min(dx ? (thing.w / 2 + BADGE_R + away) / Math.abs(dx) : Infinity, dy ? (thing.h / 2 + BADGE_R + away) / Math.abs(dy) : Infinity);
        offer(cx + dx * out, cy + dy * out, 1 + away);
      }
    }
    placed.push(best || { x: clamp(cx, reach, W - reach), y: clamp(cy, reach, H - reach), inside: true });
  }
  return placed;
}
function paintCallouts(g, things, badges) {
  const c = colours();
  g.lineCap = 'round';
  g.lineJoin = 'round';
  // what a callout names: a dashed frame round an instrument or a button; for a mark in the view only the line to it
  for (const thing of things) {
    if (thing.shape !== 'frame') continue;
    roundPath(g, { x: thing.x - 3, y: thing.y - 3, w: thing.w + 6, h: thing.h + 6 }, 6);
    g.setLineDash([]);
    g.lineWidth = 3;
    g.strokeStyle = 'rgba(0,0,0,.3)';
    g.stroke();
    g.setLineDash([4, 3]);
    g.lineWidth = 1.2;
    g.strokeStyle = 'rgba(244,255,245,.85)';
    g.stroke();
  }
  g.setLineDash([]);
  things.forEach((thing, i) => {
    const badge = badges[i];
    const framed = thing.shape === 'frame';
    const box = framed ? { x: thing.x - 3, y: thing.y - 3, w: thing.w + 6, h: thing.h + 6 } : thing;
    const end = edgePoint(box, framed ? 'box' : thing.shape, badge);
    if (badge.inside || Math.hypot(end.x - badge.x, end.y - badge.y) < BADGE_R + (framed ? 5 : 1)) return;
    g.beginPath();
    g.moveTo(badge.x, badge.y);
    g.lineTo(end.x, end.y);
    g.lineWidth = 3.4;
    g.strokeStyle = 'rgba(0,0,0,.45)';
    g.stroke();
    g.lineWidth = 1.4;
    g.strokeStyle = c.ink;
    g.stroke();
    if (framed) return;
    g.beginPath();
    g.arc(end.x, end.y, 2.6, 0, TAU);
    g.fillStyle = c.ink;
    g.fill();
    g.lineWidth = 1;
    g.strokeStyle = 'rgba(0,0,0,.6)';
    g.stroke();
  });
  things.forEach((thing, i) => {
    const badge = badges[i];
    g.beginPath();
    g.arc(badge.x, badge.y, BADGE_R, 0, TAU);
    g.fillStyle = c.ink;
    g.fill();
    g.lineWidth = 1.5;
    g.strokeStyle = 'rgba(0,0,0,.75)';
    g.stroke();
    g.font = '700 ' + (thing.n > 9 ? 11.5 : 13) + 'px ' + DISPLAY;
    g.textAlign = 'center';
    g.fillStyle = '#06150a';
    g.fillText(String(thing.n), badge.x, badge.y + 4.5);
  });
}

/* ---------- the button a picture says to press ---------- */
const PRESS_R = { gun: 40, msl: 31, rkt: 31, flr: 31 };
const PRESS_EDGE = 12;
const PRESS_KEY_W = 56, PRESS_KEY_H = 40;
/** The button (under a thumb) or the key that a picture says to press, in the corner where it covers least. Returns its box. */
function paintPress(g, view, name, subject, drawn, W, H) {
  const c = colours();
  g.font = '600 13px ' + MONO;
  const key = KEY_OF[name];
  const w = view.layout.touch ? PRESS_R[name] * 2 : Math.max(PRESS_KEY_W, g.measureText(key).width + 30), h = view.layout.touch ? w : PRESS_KEY_H;
  const corners = [[W - PRESS_EDGE - w, H - PRESS_EDGE - h], [PRESS_EDGE, H - PRESS_EDGE - h], [W - PRESS_EDGE - w, PRESS_EDGE], [PRESS_EDGE, PRESS_EDGE]];
  let box = null, least = Infinity;
  for (const [x, y] of corners) {
    const room = { x: x - 10, y: y - 10, w: w + 20, h: h + 20 };
    let cost = 0;
    for (const thing of subject) cost += overlap(room, thing) * 10;
    for (const mark of drawn) cost += overlap(room, mark) * (mark.w > BIG_MARK_PX || mark.h > BIG_MARK_PX ? 0.01 : 1);
    if (cost < least) {
      least = cost;
      box = { x, y, w, h };
    }
  }
  if (view.layout.touch) {
    g.beginPath();
    g.arc(box.x + w / 2, box.y + h / 2, w / 2, 0, TAU);
    g.fillStyle = 'rgba(6,14,10,.62)';             // the flight's buttons are glass over the view; alone on the sky one needs a backing
    g.fill();
    thumbButton(g, name, thumbState(view.game)[name], box.x + w / 2, box.y + h / 2, w / 2);
  } else {
    roundPath(g, box, 5);
    g.fillStyle = 'rgba(4,10,7,.72)';
    g.fill();
    g.lineWidth = 1.2;
    g.strokeStyle = 'rgba(141,255,154,.6)';
    g.stroke();
    g.textAlign = 'center';
    g.font = '600 13px ' + MONO;
    g.fillStyle = c.green;
    g.fillText(key, box.x + w / 2, box.y + h / 2 + 4.5);
  }
  return { ...box, shape: 'frame' };
}

/* ---------- one picture ---------- */
function paintHudNow(g, view) {
  painting = true;
  try {
    paintHud(g, view.layout, view.game, view.project, view.game.time);
  } finally {
    painting = false;
  }
}
/** The staged moment as the flight screen shows it. `hidden` names the instruments and buttons to leave out. */
function paintScene(g, view, hidden) {
  g.save();
  paintWorld(g, view);
  if (view.game.view !== 'cockpit') paintHelicopter(g, view.layout);
  g.restore();
  g.save();
  for (const name of hidden) keepOut(g, view.layout[name]);
  paintHudNow(g, view);
  g.restore();
  g.save();
  paintControls(g, view.layout, view.game, hidden);
  g.restore();
}
const CUT_PAD_PX = 5;                // the outline of an instrument's figures reaches this far out of its box
const FAR_PX = 1e5;                  // further than any picture reaches
/** The names of the layout's boxes that a picture is about: what it is cropped round and what its callouts name. */
function boxesNamed(picture) {
  const places = (picture.focus || []).concat(picture.callouts.map(callout => callout.at));
  return places.flatMap(at => at.box || []);
}
/**
 * A close-up shows an instrument whole or not at all: the names of those that the picture's edge cuts through and
 * that the picture is not about (half a number in a corner only asks what it is). `seen` is the part of the flight
 * screen the close-up shows; `subject` what the picture is cropped round: an instrument's place that a mark of the
 * subject stands on (LOCK, on a small phone, in the empty row of warnings) is not one of them.
 */
function cutOff(view, picture, seen, subject) {
  const kept = boxesNamed(picture);
  return INSTRUMENTS.filter(name => {
    const box = view.layout[name];
    if (!box || kept.includes(name)) return false;
    const inside = overlap(box, seen);
    if (inside === 0 || inside > box.w * box.h - 1) return false;
    return !subject.some(thing => overlap(box, thing) > 0);
  });
}
/** Keeps whatever is painted next out of a box (and the outline of its figures round it). */
function keepOut(g, box) {
  g.beginPath();
  g.rect(-FAR_PX, -FAR_PX, FAR_PX * 2, FAR_PX * 2);
  g.rect(box.x - CUT_PAD_PX, box.y - CUT_PAD_PX, box.w + CUT_PAD_PX * 2, box.h + CUT_PAD_PX * 2);
  g.clip('evenodd');
}
const CROP_TRIES = 8;
/**
 * The part of the flight screen a close-up shows: all of what the picture names, as large as asked if that fits,
 * and of the instruments that are not its subject as little as can be (half a dial at the edge only distracts).
 */
function cropFor(view, picture, wide, tall) {
  const { W, H } = view.layout;
  const subject = union((picture.focus || []).map(at => find(view, at)).filter(Boolean)) || { x: W / 2 - 40, y: H / 2 - 40, w: 80, h: 80 };
  const zoom = Math.max(0.5, Math.min(picture.zoom || 2, (wide - CROP_PAD_PX * 2) / subject.w, (tall - CROP_PAD_PX * 2) / subject.h));
  const w = wide / zoom, h = tall / zoom, pad = CROP_PAD_PX / zoom;
  const strays = INSTRUMENTS.map(name => view.layout[name]).filter(box => box && overlap(box, subject) === 0);
  // where the crop's corner may be with the subject (and room round it) still inside, and the screen's edge not crossed
  const span = (from, size, whole) => {
    if (size >= whole) return [(whole - size) / 2, (whole - size) / 2];
    const lo = clamp(from.end + pad - size, 0, whole - size), hi = clamp(from.start - pad, 0, whole - size);
    return lo <= hi ? [lo, hi] : [clamp(from.mid - size / 2, 0, whole - size), clamp(from.mid - size / 2, 0, whole - size)];
  };
  const xs = span({ start: subject.x, end: subject.x + subject.w, mid: subject.x + subject.w / 2 }, w, W);
  const ys = span({ start: subject.y, end: subject.y + subject.h, mid: subject.y + subject.h / 2 }, h, H);
  const midX = clamp(subject.x + subject.w / 2 - w / 2, xs[0], xs[1]), midY = clamp(subject.y + subject.h / 2 - h / 2, ys[0], ys[1]);
  let best = { x: midX, y: midY }, least = Infinity;
  for (let i = 0; i <= CROP_TRIES; i++) {
    for (let j = 0; j <= CROP_TRIES; j++) {
      const x = xs[0] + (xs[1] - xs[0]) * i / CROP_TRIES, y = ys[0] + (ys[1] - ys[0]) * j / CROP_TRIES;
      let cost = (Math.abs(x - midX) + Math.abs(y - midY)) * 2;       // off centre only when that keeps a stray out
      for (const stray of strays) cost += overlap({ x, y, w, h }, stray) * 4;
      if (cost < least) {
        least = cost;
        best = { x, y };
      }
    }
  }
  return { x: best.x, y: best.y, zoom };
}

/**
 * How tall a picture is for its width: the whole flight screen has the screen's own shape, a close-up the shape its
 * picture asks for. `screen` is the window the HUD is painted for: ui/help-scenes.js: helpScreen.
 */
export function pictureHeight(picture, wide, screen, most) {
  if (picture.frame === 'screen') return Math.round(wide * screen.H / screen.W);
  return Math.round(Math.min(wide * (picture.tall || 0.62), most || Infinity));
}

/**
 * Paints a picture of the help on `canvas`, which is `wide` css pixels across.
 *   picture  from ui/help-pages.js: { scene, frame 'screen' or a close-up's zoom, tall and focus, press, callouts }
 *   screen   { W, H }: the window the HUD is painted for (helpScreen)
 *   touch, leftHand   whose flight screen it is
 *   safe     the screen's own insets (a notch, the home bar), as the flight's layout has them: { top, right, bottom, left }
 *   most     the tallest a close-up may be: what the help can show at once
 * Returns { missing }: the numbers of the callouts whose thing the HUD did not draw (none, when all is well).
 */
export function paintHelpPicture(canvas, picture, { wide, screen, touch, leftHand, safe, most }) {
  const tall = pictureHeight(picture, wide, screen, most);
  const ratio = Math.min(window.devicePixelRatio || 1, MAX_RATIO);
  canvas.width = Math.round(wide * ratio);
  canvas.height = Math.round(tall * ratio);
  canvas.style.height = tall + 'px';
  const g = canvas.getContext('2d');
  const layout = flightLayout({ W: screen.W, H: screen.H, safe, touch, leftHand });
  const view = { layout, ...stage(SCENES[picture.scene], layout), marks: [] };

  // first the HUD alone, noting what it draws where
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  const first = recorder(g, ratio);
  paintHudNow(first.context, view);
  view.marks = first.marks;
  const controls = recorder(g, ratio);                    // the buttons too: a callout's number keeps off their words
  paintControls(controls.context, layout, view.game);

  // then the picture: the whole screen, or a close-up of what the picture names
  const crop = picture.frame === 'screen' ? { x: 0, y: 0, zoom: wide / screen.W } : cropFor(view, picture, wide, tall);
  const onCanvas = b => ({ ...b, x: (b.x - crop.x) * crop.zoom, y: (b.y - crop.y) * crop.zoom, w: b.w * crop.zoom, h: b.h * crop.zoom });
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, canvas.width, canvas.height);
  g.setTransform(ratio * crop.zoom, 0, 0, ratio * crop.zoom, -crop.x * crop.zoom * ratio, -crop.y * crop.zoom * ratio);
  const focus = (picture.focus || []).map(at => find(view, at)).filter(Boolean);
  const hidden = picture.frame === 'screen' ? [] : cutOff(view, picture, { x: crop.x, y: crop.y, w: wide / crop.zoom, h: tall / crop.zoom }, focus);
  paintScene(g, view, hidden);

  // and the callouts over it, in the canvas's own pixels
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  const subject = focus.map(onCanvas);
  const drawn = view.marks.concat(controls.marks).map(onCanvas);
  const press = picture.press ? paintPress(g, view, picture.press, subject, drawn, wide, tall) : null;
  if (press) drawn.push({ ...press, kind: 'text' });       // its number stands beside it, not on its word
  const things = [], missing = [];
  shownCallouts(picture, touch).forEach((callout, i) => {
    const found = callout.at.press ? press : find(view, callout.at);
    const box = found && !callout.at.press ? onCanvas(found) : found;
    const onPicture = box && box.x + box.w > 4 && box.y + box.h > 4 && box.x < wide - 4 && box.y < tall - 4;
    if (onPicture) things.push({ ...box, n: i + 1 });
    else missing.push(i + 1);
  });
  paintCallouts(g, things, placeBadges(things, drawn, wide, tall));
  return { missing };
}
