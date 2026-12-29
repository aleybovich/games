// The playfield: one canvas with the frame, the tray of glass, and everything the pointer does.
import { H, cellAt, cellKey, mirrored, point, rotated, signature } from './tri.js';
import { frameGeometry, paintFrameBed, paintFrameRim, paintGhost, paintGlass, paintSparkle, poseGeometry } from './paint.js';
import { makeSolver } from './solver.js';

const DRAG_START = { touch: 9, mouse: 4, pen: 6 };
const HOLD_MS = 430;
const WHEEL_PAUSE_MS = 160;
/** How far (in cell sides) a carried piece may be from a free spot and still drop into it. */
const SNAP_REACH = 0.95;
/** Gap between a finger and the bottom of the piece it carries, so the piece is not hidden. */
const FINGER_GAP = 26;
const LARGEST_CELL = 84;
const LARGEST_TRAY_CELL = 44;
const SMALLEST_TRAY_CELL = 6;
const TRAY_GAP = 10;
/** Share of a tall screen the frame may take; the tray has the rest. */
const BOARD_SHARE = { least: 0.4, most: 0.56 };
const SETTLE_RATE = 16;
const TURN_RATE = 15;
const DEAL_STAGGER = 0.045;
const WIN_SWEEP = 1.1;
const WIN_SETTLE = 3;
const HINT_BUDGET = 150000;
const EPSILON = 0.3;

const TURN = Math.PI / 3;
const easeOutBack = t => 1 + 2.4 * Math.pow(t - 1, 3) + 1.4 * Math.pow(t - 1, 2);
const approach = (value, target, rate, dt) => value + (target - value) * (1 - Math.exp(-rate * dt));

/**
 * @param {HTMLCanvasElement} canvas
 * @param {object} hooks
 * @param {(name: string) => void} hooks.sound
 * @param {(text: string) => void} hooks.say  short message to the player
 * @param {(result: {level: number, hints: number}) => void} hooks.won
 * @param {() => void} hooks.changed  a piece was placed or taken back (time to save)
 */
export function createGame(canvas, hooks) {
  const ctx = canvas.getContext('2d');
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  let level = null;
  let rules = { rotate: false, flip: false };
  let frame = null;
  let pieces = []; // draw order: last is on top
  let byId = [];
  let occupied = new Map(); // cell key -> piece id
  let solver = null;
  let board = { x: 0, y: 0, unit: 40 };
  let tray = { x: 0, y: 0, w: 0, h: 0, unit: 20 };
  let view = { w: 0, h: 0, ratio: 1, top: 0 };
  let press = null;
  let ghost = null;
  let hover = { x: -1, y: -1 };
  let sparkles = [];
  let won = false;
  let winTime = 0;
  let hints = 0;
  let placements = 0;
  let running = false;
  let lastPointer = 'mouse';
  let lastWheel = -Infinity;
  let last = 0;
  let dealt = 0;

  /* ---------- pieces ---------- */

  function geometry(piece) {
    let geo = piece.geos[piece.pose];
    if (!geo) geo = piece.geos[piece.pose] = poseGeometry(piece.poses[piece.pose], piece.id + 1);
    return geo;
  }

  function poseAfter(piece, change) {
    const index = piece.poseIndex.get(signature(change(piece.poses[piece.pose])));
    return index === undefined ? piece.pose : index;
  }

  /** Centre of a piece, in pixels, when it lies at a spot in the frame. */
  function spotCentre(piece, spot) {
    const geo = geometry(piece);
    const [ox, oy] = point(spot.du, spot.dv);
    return [board.x + (geo.cx + ox) * board.unit, board.y + (geo.cy + oy) * board.unit];
  }

  function fits(piece, du, dv) {
    for (const cell of piece.poses[piece.pose]) {
      const key = cellKey(cell.u + du, cell.v + dv, cell.t);
      if (!frame.keys.has(key)) return false;
      const owner = occupied.get(key);
      if (owner !== undefined && owner !== piece.id) return false;
    }
    return true;
  }

  function claim(piece, spot) {
    piece.spot = { du: spot.du, dv: spot.dv };
    piece.placedAt = ++placements;
    for (const cell of piece.poses[piece.pose]) occupied.set(cellKey(cell.u + spot.du, cell.v + spot.dv, cell.t), piece.id);
  }

  function release(piece) {
    if (!piece.spot) return;
    for (const [key, owner] of occupied) if (owner === piece.id) occupied.delete(key);
    piece.spot = null;
  }

  /** Where a piece rests: its spot in the frame, or its place in the tray. */
  function aim(piece) {
    if (piece.spot) {
      [piece.tx, piece.ty] = spotCentre(piece, piece.spot);
      piece.ts = board.unit;
    } else {
      piece.tx = piece.slot.x - piece.anchor.x * tray.unit;
      piece.ty = piece.slot.y - piece.anchor.y * tray.unit;
      piece.ts = tray.unit;
    }
  }

  const raise = piece => {
    pieces.splice(pieces.indexOf(piece), 1);
    pieces.push(piece);
  };

  /* ---------- layout ---------- */

  function packTray(unit, items) {
    const rows = [];
    let row = { items: [], width: 0, height: 0 };
    for (const item of items) {
      const w = item.w * unit + TRAY_GAP;
      const h = item.h * unit + TRAY_GAP;
      if (w > tray.w) return null;
      if (row.items.length && row.width + w > tray.w) {
        rows.push(row);
        row = { items: [], width: 0, height: 0 };
      }
      row.items.push({ item, w, x: row.width + w / 2 });
      row.width += w;
      row.height = Math.max(row.height, h);
    }
    rows.push(row);
    const height = rows.reduce((sum, r) => sum + r.height, 0);
    return height <= tray.h ? { rows, height } : null;
  }

  function layout() {
    const rect = canvas.getBoundingClientRect();
    const ratio = Math.min(3, window.devicePixelRatio || 1);
    view = { w: rect.width, h: rect.height, ratio, top: view.top };
    canvas.width = Math.max(1, Math.round(rect.width * ratio));
    canvas.height = Math.max(1, Math.round(rect.height * ratio));
    if (!level || rect.width < 10 || rect.height < 10) return;

    const wide = view.w > view.h * 1.15;
    let room;
    if (wide) {
      const split = Math.round(view.w * 0.56);
      room = { x: 16, y: view.top + 12, w: split - 28, h: view.h - view.top - 28 };
      tray = { x: split + 4, y: 12, w: view.w - split - 16, h: view.h - 24, unit: tray.unit };
    } else {
      // the frame takes the height it needs at full width; the tray gets the rest
      const free = view.h - view.top;
      const need = frame.box.height * Math.min((view.w - 36) / frame.box.width, LARGEST_CELL) + 34;
      const split = Math.round(view.top + free * Math.min(BOARD_SHARE.most, Math.max(BOARD_SHARE.least, need / free)));
      room = { x: 18, y: view.top + 10, w: view.w - 36, h: split - view.top - 24 };
      tray = { x: 8, y: split, w: view.w - 16, h: view.h - split - 8, unit: tray.unit };
    }
    const box = frame.box;
    const unit = Math.max(8, Math.min(room.w / box.width, room.h / box.height, LARGEST_CELL));
    board = {
      unit,
      x: room.x + (room.w - box.width * unit) / 2 - box.minX * unit,
      y: room.y + (room.h - box.height * unit) / 2 - box.minY * unit,
    };

    // tray: pieces that can turn get a round place, so turning never bumps a neighbour
    const items = byId.map(piece => {
      const geo = geometry(piece);
      return rules.rotate
        ? { piece, w: geo.radius * 2, h: geo.radius * 2, anchor: { x: 0, y: 0 } }
        : { piece, w: geo.box.width, h: geo.box.height, anchor: { x: (geo.box.minX + geo.box.maxX) / 2, y: (geo.box.minY + geo.box.maxY) / 2 } };
    });
    let low = SMALLEST_TRAY_CELL;
    let high = Math.min(unit, LARGEST_TRAY_CELL);
    let packed = packTray(low, items);
    for (let i = 0; i < 14 && packed; i++) {
      const middle = (low + high) / 2;
      const attempt = packTray(middle, items);
      if (attempt) { low = middle; packed = attempt; } else high = middle;
    }
    if (!packed) packed = { rows: [{ items: items.map((item, i) => ({ item, w: 0, x: (i + 0.5) * tray.w / items.length })), width: tray.w, height: tray.h }], height: tray.h };
    tray.unit = low;
    let y = tray.y + (tray.h - packed.height) / 2;
    for (const row of packed.rows) {
      const left = tray.x + (tray.w - row.width) / 2;
      for (const entry of row.items) {
        entry.item.piece.slot = { x: left + entry.x, y: y + row.height / 2 };
        entry.item.piece.anchor = entry.item.anchor;
      }
      y += row.height;
    }
    for (const piece of pieces) {
      if (press && press.piece === piece && press.dragging) continue;
      aim(piece);
    }
  }

  function snapAll() {
    for (const piece of pieces) {
      piece.x = piece.tx;
      piece.y = piece.ty;
      piece.scale = piece.ts;
    }
  }

  /* ---------- finding things under the pointer ---------- */

  function pieceAt(x, y) {
    for (let i = pieces.length - 1; i >= 0; i--) {
      const piece = pieces[i];
      if (piece.scale < 1) continue;
      const geo = geometry(piece);
      const cell = cellAt((x - piece.x) / piece.scale + geo.cx, (y - piece.y) / piece.scale + geo.cy);
      if (geo.keys.has(cellKey(cell.u, cell.v, cell.t))) return piece;
    }
    // near misses count in the tray, where pieces are small under a finger
    let best = null;
    let bestDistance = Infinity;
    for (const piece of pieces) {
      if (piece.spot) continue;
      const distance = Math.hypot(x - piece.x, y - piece.y);
      if (distance < geometry(piece).radius * piece.scale * 0.85 + 10 && distance < bestDistance) {
        best = piece;
        bestDistance = distance;
      }
    }
    return best;
  }

  /** The nearest free spot for a carried piece, or null. */
  function findSpot(piece) {
    const geo = geometry(piece);
    const ox = (piece.x - board.x) / board.unit - geo.cx;
    const oy = (piece.y - board.y) / board.unit - geo.cy;
    const vf = oy / H;
    const uf = ox - vf / 2;
    let best = null;
    for (let dv = Math.floor(vf) - 1; dv <= Math.floor(vf) + 2; dv++) {
      for (let du = Math.floor(uf) - 1; du <= Math.floor(uf) + 2; du++) {
        const [px, py] = point(du, dv);
        const distance = Math.hypot(px - ox, py - oy);
        if (distance > SNAP_REACH || (best && distance >= best.distance)) continue;
        if (fits(piece, du, dv)) best = { du, dv, distance };
      }
    }
    return best;
  }

  /* ---------- moves ---------- */

  function turn(piece) {
    piece.pose = poseAfter(piece, rotated);
    piece.spin -= TURN;
    hooks.sound('turn');
  }

  function flip(piece) {
    piece.pose = poseAfter(piece, mirrored);
    piece.flipX = -piece.flipX;
    piece.spin = -piece.spin;
    hooks.sound('flip');
  }

  function carried() {
    return press && press.dragging ? press.piece : null;
  }

  /** Turns or flips whatever the player is holding or pointing at. */
  function act(kind) {
    if (won || !level) return;
    const piece = carried() || (press ? press.piece : pieceAt(hover.x, hover.y));
    if (!piece || piece.spot) return;
    if (kind === 'turn' && rules.rotate) turn(piece);
    else if (kind === 'flip' && rules.flip) flip(piece);
    else return;
    if (press && press.piece === piece) press.acted = true;
    if (carried()) followPointer();
    wake();
  }

  function followPointer() {
    const piece = press.piece;
    const geo = geometry(piece);
    const plain = press.y - press.grab.y * piece.scale;
    const lifted = Math.min(plain, press.y - FINGER_GAP - geo.box.maxY * piece.scale);
    piece.x = press.x - press.grab.x * piece.scale;
    piece.y = plain + (lifted - plain) * press.lift;
    piece.tx = piece.x;
    piece.ty = piece.y;
    piece.ts = board.unit;
    ghost = findSpot(piece);
  }

  function startDrag() {
    const piece = press.piece;
    press.dragging = true;
    clearTimeout(press.holdTimer);
    if (piece.spot) {
      release(piece);
      hooks.changed();
    }
    raise(piece);
    hooks.sound('lift');
  }

  function drop() {
    const piece = press.piece;
    const spot = ghost;
    ghost = null;
    if (spot) {
      claim(piece, spot);
      hooks.sound('place');
      if (navigator.vibrate) navigator.vibrate(8);
    } else {
      hooks.sound('back');
    }
    aim(piece);
    hooks.changed();
    checkWin();
  }

  function sendBack(piece) {
    release(piece);
    raise(piece);
    aim(piece);
    hooks.sound('back');
    hooks.changed();
  }

  function checkWin() {
    if (won || pieces.some(piece => !piece.spot)) return;
    won = true;
    winTime = 0;
    hooks.sound('win');
    hooks.won({ level: level.level, hints });
  }

  /* ---------- pointer ---------- */

  function where(event) {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function onDown(event) {
    lastPointer = event.pointerType || 'mouse';
    if (!level || won) return;
    if (press) {
      // a second finger while carrying a piece turns it
      if (event.pointerId !== press.id && press.dragging) act('turn');
      return;
    }
    if (event.button > 0) return;
    const at = where(event);
    const piece = pieceAt(at.x, at.y);
    if (!piece) return;
    event.preventDefault();
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch (error) {
      // a pointer that is already gone: the drag still works while it stays over the canvas
    }
    const kind = event.pointerType || 'mouse';
    press = {
      id: event.pointerId, piece, kind, x: at.x, y: at.y, startX: at.x, startY: at.y,
      grab: { x: (at.x - piece.x) / piece.scale, y: (at.y - piece.y) / piece.scale },
      dragging: false, acted: false, lift: 0, holdTimer: 0,
    };
    if (rules.flip && !piece.spot) {
      press.holdTimer = setTimeout(() => {
        if (press && press.piece === piece && !press.dragging) act('flip');
      }, HOLD_MS);
    }
    wake();
  }

  function onMove(event) {
    const at = where(event);
    if (!press) {
      hover = at;
      return;
    }
    if (event.pointerId !== press.id) return;
    press.x = at.x;
    press.y = at.y;
    const threshold = DRAG_START[press.kind] || DRAG_START.mouse;
    if (!press.dragging && Math.hypot(at.x - press.startX, at.y - press.startY) > threshold) startDrag();
    if (press.dragging) followPointer();
    wake();
  }

  function onUp(event) {
    if (!press || event.pointerId !== press.id) return;
    const { piece } = press;
    clearTimeout(press.holdTimer);
    if (press.dragging) drop();
    else if (!press.acted) {
      // a tap: glass in the frame goes back to the tray, glass in the tray turns
      if (piece.spot) sendBack(piece);
      else if (rules.rotate) turn(piece);
      else piece.spin += 0.16;
    }
    press = null;
    hover = where(event);
    wake();
  }

  function onCancel(event) {
    if (!press || event.pointerId !== press.id) return;
    clearTimeout(press.holdTimer);
    ghost = null;
    aim(press.piece);
    press = null;
    wake();
  }

  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onCancel);
  canvas.addEventListener('contextmenu', event => {
    // a right click flips; a long press also opens this menu on some phones, and has flipped already
    event.preventDefault();
    if (!press && lastPointer === 'mouse') act('flip');
  });
  canvas.addEventListener('wheel', event => {
    if (!rules.rotate) return;
    event.preventDefault();
    // a touchpad sends a stream of wheel events for one gesture: one turn at a time
    if (event.timeStamp - lastWheel < WHEEL_PAUSE_MS) return;
    lastWheel = event.timeStamp;
    act('turn');
  }, { passive: false });

  /* ---------- hints ---------- */

  function hint() {
    if (!level || won || press) return;
    if (!solver) solver = makeSolver(level.cells, byId.map(piece => ({ poses: piece.poses, group: piece.group })));
    const placedNow = () => byId.map(piece => (piece.spot ? { pose: piece.pose, du: piece.spot.du, dv: piece.spot.dv } : null));
    let result = solver.solve({ placed: placedNow() }, { limit: 1, budget: HINT_BUDGET });
    hints++;
    if (!result.answer && result.finished) {
      // the glass in the frame leads nowhere: take back the latest pieces until it can be finished
      let taken = 0;
      while (!result.answer) {
        const latest = byId.filter(piece => piece.spot).sort((a, b) => b.placedAt - a.placedAt)[0];
        if (!latest) break;
        sendBack(latest);
        taken++;
        result = solver.solve({ placed: placedNow() }, { limit: 1, budget: HINT_BUDGET });
        if (!result.finished) break;
      }
      hooks.say(taken === 1 ? 'That piece was in the way. Took it back.' : `${taken} pieces were in the way. Took them back.`);
      wake();
      return;
    }
    const waiting = byId.filter(piece => !piece.spot);
    if (waiting.length === 0) return;
    let piece;
    let target;
    if (result.answer) {
      // the biggest piece says the most about the rest
      piece = waiting.sort((a, b) => b.poses[0].length - a.poses[0].length)[0];
      target = result.answer[piece.id];
    } else {
      // too tangled to search in time: fall back on the cut the level was made from
      piece = waiting[0];
      target = piece.home;
      const wanted = new Set(piece.poses[target.pose].map(cell => cellKey(cell.u + target.du, cell.v + target.dv, cell.t)));
      for (const other of byId) {
        if (other !== piece && other.spot && [...occupied].some(([key, owner]) => owner === other.id && wanted.has(key))) sendBack(other);
      }
    }
    if (piece.pose !== target.pose) {
      piece.pose = target.pose;
      piece.spin = -TURN;
    }
    raise(piece);
    claim(piece, target);
    aim(piece);
    piece.hinted = 1;
    hooks.sound('hint');
    hooks.changed();
    checkWin();
    wake();
  }

  /* ---------- drawing ---------- */

  function drawPiece(piece, raised) {
    const geo = geometry(piece);
    const size = piece.scale * (piece.pop >= 1 ? 1 : Math.max(0, easeOutBack(piece.pop)));
    if (size < 0.5) return;
    let flash = null;
    if (won && winTime < WIN_SWEEP + 0.4) {
      // a band of light crossing the window
      const span = frame.box.width + frame.box.height;
      const front = (winTime / WIN_SWEEP) * 1.3 - 0.15;
      flash = geo.centres.map(([cx, cy]) => {
        const along = ((piece.x + cx * size - board.x) / board.unit - frame.box.minX + (piece.y + cy * size - board.y) / board.unit - frame.box.minY) / span;
        return Math.max(0, 1 - Math.abs(along - front) / 0.16);
      });
    } else if (piece.hinted > 0.01) {
      flash = geo.centres.map(() => piece.hinted * 0.7);
    }
    const flipX = Math.abs(piece.flipX) < 0.04 ? 0.04 : piece.flipX;
    ctx.save();
    ctx.translate(piece.x, piece.y);
    if (piece.spin) ctx.rotate(piece.spin);
    ctx.scale(size * flipX, size);
    paintGlass(ctx, geo, piece.tint, { unit: size, lit: piece.lit, raised, ratio: view.ratio, flash });
    ctx.restore();
  }

  function draw() {
    const { ratio } = view;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, view.w, view.h);
    if (!level) return;

    // tray: a bench under the loose glass
    ctx.fillStyle = 'rgba(255,255,255,0.03)';
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(tray.x + 0.5, tray.y + 0.5, tray.w - 1, tray.h - 1, 18);
    else ctx.rect(tray.x + 0.5, tray.y + 0.5, tray.w - 1, tray.h - 1);
    ctx.fill();
    ctx.stroke();

    const onBoard = drawing => {
      ctx.save();
      ctx.translate(board.x, board.y);
      ctx.scale(board.unit, board.unit);
      drawing();
      ctx.restore();
    };
    onBoard(() => paintFrameBed(ctx, frame, board.unit));

    const held = carried();
    for (const piece of pieces) if (piece.spot && piece !== held) drawPiece(piece, 0);
    const glow = won ? Math.min(1, winTime / WIN_SWEEP) : 0;
    onBoard(() => paintFrameRim(ctx, frame, board.unit, glow));
    for (const piece of pieces) if (!piece.spot && piece !== held) drawPiece(piece, 0);

    if (held) {
      if (ghost) {
        const [gx, gy] = spotCentre(held, ghost);
        ctx.save();
        ctx.translate(gx, gy);
        ctx.scale(board.unit, board.unit);
        paintGhost(ctx, geometry(held), held.tint, board.unit);
        ctx.restore();
      }
      drawPiece(held, 1);
    }
    for (const spark of sparkles) {
      const life = spark.age / spark.life;
      paintSparkle(ctx, spark.x, spark.y, spark.size * (0.4 + 0.6 * Math.sin(Math.PI * life)), Math.sin(Math.PI * life));
    }
  }

  /* ---------- animation ---------- */

  function step(dt) {
    let busy = false;
    dealt += dt;
    if (press) {
      const wanted = press.dragging && press.kind === 'touch' ? 1 : 0;
      press.lift = approach(press.lift, wanted, 18, dt);
      if (Math.abs(press.lift - wanted) > 0.01) busy = true;
    }
    const held = carried();
    for (const piece of pieces) {
      if (piece.pop < 1) {
        if (dealt > piece.delay) piece.pop = Math.min(1, piece.pop + dt / 0.32);
        busy = true;
      }
      if (piece === held) {
        piece.scale = approach(piece.scale, piece.ts, 20, dt);
        followPointer();
        if (Math.abs(piece.scale - piece.ts) > 0.05) busy = true;
      } else {
        piece.x = approach(piece.x, piece.tx, SETTLE_RATE, dt);
        piece.y = approach(piece.y, piece.ty, SETTLE_RATE, dt);
        piece.scale = approach(piece.scale, piece.ts, SETTLE_RATE, dt);
        if (Math.abs(piece.x - piece.tx) > EPSILON || Math.abs(piece.y - piece.ty) > EPSILON || Math.abs(piece.scale - piece.ts) > 0.05) busy = true;
        else { piece.x = piece.tx; piece.y = piece.ty; piece.scale = piece.ts; }
      }
      piece.spin = approach(piece.spin, 0, TURN_RATE, dt);
      if (Math.abs(piece.spin) < 0.004) piece.spin = 0; else busy = true;
      if (piece.flipX !== 1) {
        piece.flipX = approach(piece.flipX, 1, TURN_RATE, dt);
        if (piece.flipX > 0.995) piece.flipX = 1; else busy = true;
      }
      const lit = piece.spot && piece !== held ? 1 : 0;
      if (piece.lit !== lit) {
        piece.lit = approach(piece.lit, lit, 10, dt);
        if (Math.abs(piece.lit - lit) < 0.01) piece.lit = lit; else busy = true;
      }
      if (piece.hinted > 0) {
        piece.hinted = Math.max(0, piece.hinted - dt / 0.9);
        busy = true;
      }
    }
    if (won) {
      const before = winTime;
      winTime += dt;
      if (winTime < WIN_SETTLE) busy = true;
      // glints rise off the glass as the light crosses it
      if (before < WIN_SWEEP * 1.6 && !calm.matches) {
        const count = Math.random() < 0.6 ? 2 : 1;
        for (let i = 0; i < count; i++) {
          const poly = frame.polys[Math.floor(Math.random() * frame.polys.length)];
          sparkles.push({
            x: board.x + (poly[0][0] + poly[1][0] + poly[2][0]) / 3 * board.unit,
            y: board.y + (poly[0][1] + poly[1][1] + poly[2][1]) / 3 * board.unit,
            vy: -(14 + Math.random() * 26), age: 0, life: 0.6 + Math.random() * 0.7, size: 5 + Math.random() * 9,
          });
        }
      }
    }
    for (const spark of sparkles) {
      spark.age += dt;
      spark.y += spark.vy * dt;
    }
    sparkles = sparkles.filter(spark => spark.age < spark.life);
    if (sparkles.length) busy = true;
    return busy;
  }

  function frameTick(now) {
    const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
    last = now;
    const busy = step(dt);
    draw();
    if (busy || (press && press.dragging)) requestAnimationFrame(frameTick);
    else running = false;
  }

  function wake() {
    if (running) return;
    running = true;
    last = performance.now();
    requestAnimationFrame(frameTick);
  }

  /* ---------- levels ---------- */

  /**
   * Starts a level.
   * @param {object} made  a level from levels.js
   * @param {Array} [saved]  per piece `[pose]` or `[pose, du, dv]`, from `snapshot()`
   */
  function load(made, saved) {
    level = made;
    rules = made.spec.rules;
    frame = frameGeometry(made.cells);
    occupied = new Map();
    solver = null;
    press = null;
    ghost = null;
    sparkles = [];
    won = false;
    winTime = 0;
    hints = 0;
    placements = 0;
    dealt = 0;
    byId = made.pieces.map((def, id) => ({
      id, tint: def.tint, poses: def.poses, group: def.group, home: def.home, pose: def.start,
      poseIndex: new Map(def.poses.map((pose, i) => [signature(pose), i])),
      geos: def.poses.map(() => null),
      spot: null, placedAt: 0, slot: { x: 0, y: 0 }, anchor: { x: 0, y: 0 },
      x: 0, y: 0, scale: 0, tx: 0, ty: 0, ts: 0, spin: 0, flipX: 1, pop: 0, delay: id * DEAL_STAGGER, lit: 0, hinted: 0,
    }));
    pieces = [...byId];
    if (Array.isArray(saved) && saved.length === byId.length) {
      saved.forEach((entry, id) => {
        const piece = byId[id];
        if (!Array.isArray(entry) || !(entry[0] >= 0 && entry[0] < piece.poses.length)) return;
        piece.pose = entry[0];
        if (entry.length === 3 && fits(piece, entry[1], entry[2])) {
          claim(piece, { du: entry[1], dv: entry[2] });
          piece.lit = 1;
        }
      });
    }
    layout();
    snapAll();
    // a restored level that is already full stays as it is; it was won before
    wake();
  }

  function restart() {
    if (!level) return;
    load(level);
    hooks.changed();
  }

  /** What to save so the level can be picked up later. */
  function snapshot() {
    if (!level || won) return null;
    return byId.map(piece => (piece.spot ? [piece.pose, piece.spot.du, piece.spot.dv] : [piece.pose]));
  }

  function resize(top) {
    if (typeof top === 'number') view.top = top;
    layout();
    if (!running) snapAll();
    wake();
  }

  return {
    load, restart, hint, resize, snapshot, act,
    get won() { return won; },
    /** True when some glass is in the frame. */
    get started() { return byId.some(piece => piece.spot); },
    get hints() { return hints; },
    /** For tests: the pieces and where things are. */
    debug: () => ({
      board, tray, view, won, hints,
      pieces: byId.map(piece => ({
        id: piece.id, x: piece.x, y: piece.y, scale: piece.scale, pose: piece.pose, spot: piece.spot, home: piece.home,
        homeCentre: (() => {
          const kept = piece.pose;
          piece.pose = piece.home.pose;
          const centre = spotCentre(piece, piece.home);
          piece.pose = kept;
          return centre;
        })(),
      })),
    }),
  };
}
