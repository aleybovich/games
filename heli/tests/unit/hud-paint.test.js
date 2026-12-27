// The flight HUD as it is really painted (js/ui/hud.js: paintHud), against a pen that only takes notes: the arrow
// to something astern says "turn round" however high the thing is, arrows never stand on one spot, no label is
// written on a button, whatever the screen, and over open country one mark stands over the helicopter, not three.
import test from 'node:test';
import assert from 'node:assert/strict';
import { useThreeInNode } from '../harness/three-cache.mjs';

useThreeInNode();                          // js/ui/hud.js imports the engine's three.js for its vector maths
const { paintHud, setScopePainter } = await import('../../js/ui/hud.js');
const { flightLayout } = await import('../../js/model/hud-layout.js');
const { CHASE, restFovDeg, chaseLookDown } = await import('../../js/model/framing.js');
const { newState, newEntity, newShot } = await import('../../js/model/state.js');

const DEG = Math.PI / 180;
const GROUND_M = 20;

/** A 2D context that draws nothing and remembers the words written, the outlines filled and the circles drawn (`rings`). */
function notingPen() {
  const state = { font: '11px x', textAlign: 'left', fillStyle: '', strokeStyle: '' };
  const words = [], shapes = [], rings = [];
  let path = [], round = [];
  const does = {
    beginPath() {
      path = [];
      round = [];
    },
    moveTo(x, y) { path.push([x, y]); },
    lineTo(x, y) { path.push([x, y]); },
    arc(x, y, r, from, to) { if (Math.abs(to - from) > 6) round.push({ x, y, r }); },
    stroke() { for (const circle of round) rings.push({ ...circle, color: state.strokeStyle }); },
    fill() { shapes.push({ points: path.slice(), color: state.fillStyle }); },
    measureText: str => ({ width: String(str).length * 6 }),
    fillText(str, x, y) {
      const px = Number((/(\d+(?:\.\d+)?)px/.exec(state.font) || [0, 11])[1]);
      const wide = String(str).length * px * 0.5;       // on the narrow side: the test is of where words go, not of the font
      const left = state.textAlign === 'center' ? x - wide / 2 : state.textAlign === 'right' ? x - wide : x;
      words.push({ str: String(str), x: left, y: y - px * 0.7, w: wide, h: px * 0.7, color: state.fillStyle });
    },
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
  };
  const pen = new Proxy(state, {
    get: (target, name) => (name in does ? does[name] : name in target ? target[name] : () => {}),
    set: (target, name, value) => { target[name] = value; return true; },
  });
  return { pen, words, shapes, rings };
}

/**
 * The chase camera at rest behind a level helicopter, as game/camera.js aims it: a projection, and its inverse.
 * With `seat` it is the front seat instead: the eye in the helicopter, looking along its nose.
 */
function camera(heli, layout, seat = false) {
  const { W, H } = layout;
  const fov = restFovDeg(W, H), tan = Math.tan(fov * DEG / 2), aspect = W / H;
  const back = seat ? 0 : CHASE.BACK_M, over = seat ? 0 : CHASE.UP_M;
  const yaw = heli.yaw, pitch = seat ? heli.pitch : -chaseLookDown(Math.atan2(CHASE.UP_M, CHASE.BACK_M), fov, layout.heliShare);
  const eye = { x: heli.x - Math.sin(yaw) * back, y: heli.y + over, z: heli.z + Math.cos(yaw) * back };
  const f = { x: Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch) };
  const r = { x: Math.cos(yaw), y: 0, z: Math.sin(yaw) };
  const u = { x: r.y * f.z - r.z * f.y, y: r.z * f.x - r.x * f.z, z: r.x * f.y - r.y * f.x };
  function project(x, y, z, out) {
    const dx = x - eye.x, dy = y - eye.y, dz = z - eye.z;
    const depth = dx * f.x + dy * f.y + dz * f.z;
    const sx = dx * r.x + dy * r.y + dz * r.z, sy = dx * u.x + dy * u.y + dz * u.z;
    const w = Math.abs(depth) < 1e-6 ? 1e-6 : depth;      // dividing by a negative depth mirrors the point, as three.js does
    out.x = (sx / (w * tan * aspect) * 0.5 + 0.5) * W;
    out.y = (-sy / (w * tan) * 0.5 + 0.5) * H;
    out.behind = depth < 1;
    return out;
  }
  /** The point `depth` metres into the picture that is seen at (sx, sy) on the screen. */
  function seenAt(sx, sy, depth) {
    const a = (sx / W * 2 - 1) * tan * aspect * depth, b = -(sy / H * 2 - 1) * tan * depth;
    return { x: eye.x + f.x * depth + r.x * a + u.x * b, y: eye.y + f.y * depth + r.y * a + u.y * b, z: eye.z + f.z * depth + r.z * a + u.z * b };
  }
  return { project, seenAt };
}

/** A point `distance` metres from the helicopter, `offDeg` right of its nose, `up` metres over it. */
function around(heli, distance, offDeg, up) {
  const bearing = heli.yaw + offDeg * DEG;
  return { x: heli.x + Math.sin(bearing) * distance, y: heli.y + up, z: heli.z - Math.cos(bearing) * distance };
}
function drone(sim, kind, at) {
  const e = newEntity(sim.nextId++, kind, 'air', 'ru');
  Object.assign(e, at, { speed: 50, seen: true, known: true, hp: 20, maxHp: 20 });
  sim.ents.push(e);
  return e;
}
function flight(screen) {
  const layout = flightLayout(screen);
  const sim = newState(7);
  Object.assign(sim.heli, { x: 1200, z: -800, y: GROUND_M + 120, agl: 118, yaw: 40 * DEG, speed: 50, pitch: 0, roll: 0, landed: false, rotor: 1 });
  sim.mission = { id: 'm1', phase: 1, t: 60, objectives: [{ text: 'Shoot down every Geran', done: false, failed: false }], result: '' };
  const game = {
    mode: 'flight', paused: false, time: 10.1, view: 'chase', sim, map: { heightAt: () => GROUND_M }, settings: { fuel: 'game', leftHand: !!screen.leftHand },
    nav: null, input: { stick: false, stickX: 0, stickY: 0, knobX: 0, knobY: 0 }, replay: { t: 0, from: 0, to: 0, playing: false },
  };
  return { layout, sim, game, heli: sim.heli, cam: camera(sim.heli, layout) };
}
function paint(scene, time = 10.1) {
  const noted = notingPen();
  setScopePainter(null);
  paintHud(noted.pen, scene.layout, scene.game, scene.cam.project, time);
  return noted;
}
/** The arrows in a picture: the filled four-cornered darts (point, barb, notch, barb), as { x, y, dx, dy, size }. */
function arrowsIn(shapes) {
  const arrows = [];
  for (const { points } of shapes) {
    if (points.length !== 4) continue;
    const [tip, , notch] = points, reach = Math.hypot(tip[0] - notch[0], tip[1] - notch[1]);
    const dx = (tip[0] - notch[0]) / reach, dy = (tip[1] - notch[1]) / reach, size = reach / 1.2;
    arrows.push({ x: tip[0] - dx * size, y: tip[1] - dy * size, dx, dy, size });
  }
  return arrows;
}
const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const boxOf = arrow => ({ x: arrow.x - arrow.size, y: arrow.y - arrow.size, w: arrow.size * 2, h: arrow.size * 2 });

test('the arrow to a target astern points down beside the helicopter, however high the target is', () => {
  // (the camera here is level behind a level helicopter; hud-layout.test.js has the arrow's rule for any view)
  for (const screen of [{ W: 402, H: 750, touch: true }, { W: 320, H: 568, touch: true }, { W: 750, H: 402, touch: true }, { W: 1280, H: 720 }]) {
    for (const up of [-80, 0, 300, 500, 1500]) {
      const scene = flight(screen);
      const target = drone(scene.sim, 'geran2', around(scene.heli, 2000, 180, up));
      scene.heli.targetId = target.id;
      const { shapes } = paint(scene);
      const arrows = arrowsIn(shapes);
      assert.equal(arrows.length, 1, `one arrow for a target astern and ${up} m higher`);
      const [arrow] = arrows, L = scene.layout;
      assert.ok(arrow.dy > 0.95, `${screen.W}x${screen.H}: it points down (dy ${arrow.dy.toFixed(2)}) for a target ${up} m higher`);
      assert.ok(arrow.y <= L.ringFloor + 0.5 && arrow.y > L.heli.y + L.heli.h / 2, `it stands low, at ${Math.round(arrow.y)}`);
      assert.ok(!overlap(boxOf(arrow), L.heli), 'beside the helicopter or under it, not on it');
      for (const button of L.pressed) assert.ok(!overlap(boxOf(arrow), button), 'and on no button');
    }
  }
  // astern and to one side: down and to that side, the shorter way round
  for (const [offDeg, side] of [[150, 1], [-150, -1], [100, 1], [-100, -1]]) {
    const scene = flight({ W: 402, H: 750, touch: true });
    scene.heli.targetId = drone(scene.sim, 'geran2', around(scene.heli, 2000, offDeg, 600)).id;
    const [arrow] = arrowsIn(paint(scene).shapes);
    assert.ok(arrow.dy > 0 && Math.sign(arrow.dx) === side, `${offDeg} degrees off the nose: the arrow points ${arrow.dx.toFixed(2)}, ${arrow.dy.toFixed(2)}`);
    assert.ok(Math.sign(arrow.x - 201) === side, 'and stands on that side of the helicopter');
  }
});

test('arrows to several things astern stand apart, and the missile\'s is one of them', () => {
  for (const screen of [{ W: 402, H: 750, touch: true }, { W: 402, H: 750, touch: true, leftHand: true }, { W: 750, H: 402, touch: true }, { W: 1280, H: 720 }]) {
    for (const offDeg of [176, -176, 180]) {
      const scene = flight(screen);
      scene.heli.targetId = drone(scene.sim, 'geran2', around(scene.heli, 2000, offDeg, 300)).id;
      const base = around(scene.heli, 6000, offDeg * 0.99, 0);
      scene.game.nav = { x: base.x, z: base.z, name: 'Kulbakino' };
      for (const distance of [900, 1500]) {
        const missile = newShot(scene.sim.nextId++, 'samIr', 0);
        Object.assign(missile, around(scene.heli, distance, offDeg * 1.01, -30), { target: -1 });
        scene.sim.shots.push(missile);
      }
      let noted = paint(scene, 10.1);
      if (arrowsIn(noted.shapes).length < 4) noted = paint(scene, 10.1 + 1 / 8);       // the missiles' arrows blink
      const arrows = arrowsIn(noted.shapes), L = scene.layout;
      assert.equal(arrows.length, 4, `${screen.W}x${screen.H}: the target's, the nav point's and two missiles' arrows`);
      for (let i = 0; i < arrows.length; i++) {
        assert.ok(!overlap(boxOf(arrows[i]), L.heli), 'no arrow is on the helicopter');
        assert.ok(arrows[i].y <= L.ringFloor + 0.5 && arrows[i].y - arrows[i].size >= 0, 'every arrow is over its floor');
        for (let j = i + 1; j < arrows.length; j++) {
          assert.ok(!overlap(boxOf(arrows[i]), boxOf(arrows[j])), `${screen.W}x${screen.H}, ${offDeg} degrees: arrow ${j} stands on arrow ${i}`);
        }
      }
    }
  }
});

test('no label is written on a button or on the helicopter, on the smallest screens too', () => {
  const screens = [
    { W: 320, H: 568, touch: true }, { W: 360, H: 640, touch: true }, { W: 402, H: 750, touch: true }, { W: 402, H: 750, touch: true, leftHand: true },
    { W: 568, H: 320, touch: true }, { W: 568, H: 320, touch: true, leftHand: true }, { W: 640, H: 360, touch: true }, { W: 640, H: 360, touch: true, leftHand: true },
    { W: 667, H: 375, touch: true }, { W: 1280, H: 720 },
  ];
  for (const screen of screens) {
    const scene = flight(screen), L = scene.layout;
    // a drone seen right on each button and beside each, the marked one first on one and then on the next
    const spots = [];
    for (const b of L.pressed) {
      spots.push([b.x + b.w / 2, b.y + b.h / 2], [b.x - 14, b.y + b.h / 2], [b.x + b.w + 14, b.y + b.h / 2], [b.x + b.w / 2, b.y - 14]);
    }
    const drones = spots.filter(([x, y]) => x > 4 && y > 4 && x < L.W - 4 && y < L.H - 4)
      .map(([x, y], i) => drone(scene.sim, i % 2 ? 'gerbera' : 'geran2', scene.cam.seenAt(x, y, 900 + i * 40)));
    assert.ok(drones.length >= 6);
    for (let marked = 0; marked < drones.length; marked += 3) {
      Object.assign(scene.heli, { targetId: drones[marked].id, lock: 1, lockKind: 'aam' });
      const { words } = paint(scene);
      assert.ok(words.some(word => /GERAN|GERBERA/i.test(word.str)) || marked > 0, 'the picture has labels in it at all');
      for (const word of words) {
        const inner = { x: word.x + 2, y: word.y + 2, w: word.w - 4, h: word.h - 4 };
        for (const button of L.pressed) {
          if (button === L.ammo) continue;             // the line of weapon counts is words itself
          assert.ok(!overlap(inner, button), `${screen.W}x${screen.H}${screen.leftHand ? ' left-handed' : ''}: "${word.str}" at ${Math.round(word.x)},${Math.round(word.y)} is on a button at ${Math.round(button.x)},${Math.round(button.y)}`);
        }
        const speedOrHeight = overlap(inner, L.speed) || overlap(inner, L.alt);
        assert.ok(speedOrHeight || !overlap(inner, L.heli), `${screen.W}x${screen.H}: "${word.str}" is on the helicopter`);
      }
    }
  }
});

/* ---------- the marks over the helicopter ---------- */
const GREEN = '#8dff9a', AMBER = '#ffc04d';
const NOSE_R = 4, PATH_R = 5, PIPPER_R = 11;             // the circle in the nose mark, in the path marker, in the rockets' ring
/** A helicopter flying over open country, nose a little down and climbing: where its nose points and where it goes differ. */
function cruise(screen) {
  const scene = flight(screen);
  Object.assign(scene.heli, { pitch: -4 * DEG, vs: 5 });
  // open country: the rockets' rule asks whether a shot would clear the ground, and whatever stands on it
  Object.assign(scene.game.map, { lineOfSight: () => true, isWater: () => false, isOccupied: () => false, coverAt: () => 0 });
  scene.game.nav = null;
  return scene;
}
function truck(sim, at) {
  const e = newEntity(sim.nextId++, 'truck', 'ground', 'ru');
  Object.assign(e, at, { y: GROUND_M, speed: 0, seen: true, known: true, hp: 30, maxHp: 30 });
  sim.ents.push(e);
  return e;
}
/** The circles drawn in colour (not their dark edges) that are marks in the view: of the three radii above. */
function marksIn(rings) {
  return rings.filter(ring => [NOSE_R, PATH_R, PIPPER_R].includes(ring.r) && !/^rgba\(0,0,0/.test(ring.color));
}
const hasRocketRing = noted => marksIn(noted.rings).some(ring => ring.r === PIPPER_R && ring.color === AMBER) && noted.words.some(word => word.str === 'RKT');

test('over open country, seen from outside, one mark stands over the helicopter: the nose mark', () => {
  for (const screen of [{ W: 402, H: 750, touch: true }, { W: 320, H: 568, touch: true }, { W: 750, H: 402, touch: true }, { W: 1280, H: 720 }]) {
    const scene = cruise(screen);
    assert.ok(scene.heli.rockets > 0, 'the pods are full');
    const noted = paint(scene);
    const marks = marksIn(noted.rings);
    assert.equal(marks.length, 1, `${screen.W}x${screen.H}: ${marks.length} marks over the helicopter: ${JSON.stringify(marks)}`);
    assert.equal(marks[0].r, NOSE_R);
    assert.equal(marks[0].color, GREEN);
    assert.ok(!noted.words.some(word => word.str === 'RKT'), 'and no RKT is written in the view');
  }
});

test('the front seat keeps the flight-path marker', () => {
  const scene = cruise({ W: 402, H: 750, touch: true });
  scene.game.view = 'cockpit';
  scene.cam = camera(scene.heli, scene.layout, true);
  const marks = marksIn(paint(scene).rings);
  const nose = marks.find(ring => ring.r === NOSE_R), path = marks.find(ring => ring.r === PATH_R);
  assert.ok(nose && path, 'the nose mark and the path marker are both drawn');
  assert.ok(path.y < nose.y - 9, 'the path marker is over the nose mark: the helicopter is climbing with its nose down');
  assert.equal(marks.length, 2, 'and nothing else: no rocket ring over open country here either');
});

test('the rockets\' ring comes up when there is something for it', () => {
  const screen = { W: 402, H: 750, touch: true };
  // an enemy vehicle seen ahead and in reach, not marked
  let scene = cruise(screen);
  truck(scene.sim, around(scene.heli, 1500, 12, 0));
  assert.ok(hasRocketRing(paint(scene)), 'a truck ahead brings the ring');
  // too far for rockets, or behind: nothing
  for (const [distance, offDeg] of [[6000, 5], [1500, 150], [1500, -90]]) {
    scene = cruise(screen);
    truck(scene.sim, around(scene.heli, distance, offDeg, 0));
    assert.ok(!hasRocketRing(paint(scene)), `a truck ${distance} m away, ${offDeg} degrees off the nose, brings none`);
  }
  // an unseen one, and a drone in the air, bring none either
  scene = cruise(screen);
  truck(scene.sim, around(scene.heli, 1500, 12, 0)).seen = false;
  drone(scene.sim, 'geran2', around(scene.heli, 1500, 5, 40));
  assert.ok(!hasRocketRing(paint(scene)));
  // a marked target on the ground has the ring wherever it is
  scene = cruise(screen);
  scene.heli.targetId = truck(scene.sim, around(scene.heli, 4000, 70, 0)).id;
  assert.ok(hasRocketRing(paint(scene)), 'a marked truck has the ring');
  // and a salvo just fired shows where it went, for a few seconds of the flight
  scene = cruise(screen);
  assert.ok(!hasRocketRing(paint(scene)));
  scene.heli.rockets -= 2;
  assert.ok(hasRocketRing(paint(scene)), 'the ring is up after a salvo');
  scene.sim.t += 2;
  assert.ok(hasRocketRing(paint(scene)), 'and still two seconds later');
  scene.sim.t += 10;
  assert.ok(!hasRocketRing(paint(scene)), 'and gone again after that');
  // with the pods empty there is none, whatever is ahead
  scene = cruise(screen);
  truck(scene.sim, around(scene.heli, 1500, 12, 0));
  scene.heli.rockets = 0;
  assert.ok(!hasRocketRing(paint(scene)));
});

/* ---------- the gun's circle ---------- */
const DIM_GREEN = 'rgba(141,255,154,.62)';
const LEAD_R = 8;                                        // the circle where the gun aims
const gunCircle = noted => noted.rings.find(ring => ring.r === LEAD_R && !/^rgba\(0,0,0/.test(ring.color));
const gunWord = noted => noted.words.find(word => word.str === 'GUN');

test('the gun\'s circle is named GUN on a marked target, and without a target nothing of the gun is drawn', () => {
  for (const screen of [{ W: 402, H: 750, touch: true }, { W: 320, H: 568, touch: true }, { W: 750, H: 402, touch: true }, { W: 1280, H: 720 }]) {
    // a marked drone crossing in reach: the circle ahead of it, bright, with its name beside it
    let scene = cruise(screen);
    let target = drone(scene.sim, 'geran2', around(scene.heli, 900, -4, 60));
    Object.assign(target, { vx: 50 * Math.cos(scene.heli.yaw), vz: 50 * Math.sin(scene.heli.yaw) });
    scene.heli.targetId = target.id;
    let noted = paint(scene);
    let circle = gunCircle(noted), word = gunWord(noted);
    assert.ok(circle && circle.color === GREEN, `${screen.W}x${screen.H}: the gun's circle is drawn bright in reach`);
    assert.ok(word && word.color === GREEN, 'and named GUN, as bright');
    assert.ok(Math.hypot(word.x + word.w / 2 - circle.x, word.y + word.h / 2 - circle.y) < 90, 'the name stands by its circle');
    assert.ok(noted.words.some(other => other.str === 'IN RANGE'));
    // while the lock closes, GUN does not stand on the side where LOCKING is written: it would read as one sentence
    Object.assign(scene.heli, { lock: 0.6, lockKind: 'aam' });
    noted = paint(scene);
    const locking = noted.words.find(other => other.str.startsWith('LOCKING'));
    circle = gunCircle(noted);
    word = gunWord(noted);
    const gunOff = word ? word.y + word.h / 2 - circle.y : 0;       // (beside the circle is on neither side)
    if (locking && Math.abs(gunOff) > 10) assert.ok(Math.sign(gunOff) !== Math.sign(locking.y - circle.y), `${screen.W}x${screen.H}: GUN and LOCKING stand on one side of the target`);
    // the marked target behind a wall: NO LINE OF SIGHT stands where LOCKING did, and nothing says the gun reaches
    Object.assign(scene.heli, { lock: 0, lockKind: 'aam', targetHidden: true });
    noted = paint(scene);
    const blind = noted.words.find(other => other.str === 'NO LINE OF SIGHT');
    assert.ok(blind, `${screen.W}x${screen.H}: the bracket says the target is hidden`);
    assert.ok(!noted.words.some(other => other.str === 'IN RANGE' || other.str.startsWith('LOCKING')), 'and neither LOCKING nor IN RANGE with it');
    // the same from dead astern of a drone that keeps its course: the circle is on the drone, inside its bracket
    scene = cruise(screen);
    target = drone(scene.sim, 'geran2', around(scene.heli, 900, 0, 70));
    Object.assign(target, { vx: 50 * Math.sin(scene.heli.yaw), vz: -50 * Math.cos(scene.heli.yaw) });
    Object.assign(scene.heli, { targetId: target.id, lock: 0.6, lockKind: 'aam' });
    noted = paint(scene);
    const lockWords = noted.words.find(other => other.str.startsWith('LOCKING'));
    circle = gunCircle(noted);
    word = gunWord(noted);
    assert.ok(circle && lockWords, 'the circle and the lock\'s words are there');
    const lockOff = lockWords.y + lockWords.h / 2 - circle.y;        // (beside the bracket is neither over it nor under it)
    const asternOff = word ? word.y + word.h / 2 - circle.y : 0;
    if (Math.abs(asternOff) > 10 && Math.abs(lockOff) > 20) assert.ok(Math.sign(asternOff) !== Math.sign(lockOff), `${screen.W}x${screen.H}: astern, GUN stands right by LOCKING`);
    // beyond the gun's reach both are dim
    scene = cruise(screen);
    target = drone(scene.sim, 'geran2', around(scene.heli, 2200, -4, 60));
    scene.heli.targetId = target.id;
    noted = paint(scene);
    circle = gunCircle(noted);
    word = gunWord(noted);
    assert.ok(circle && circle.color === DIM_GREEN && word && word.color === DIM_GREEN, 'out of reach the circle and its name are dim');
    // the same drone not marked: no circle, no GUN, no IN RANGE
    scene = cruise(screen);
    drone(scene.sim, 'geran2', around(scene.heli, 900, -4, 60));
    noted = paint(scene);
    assert.ok(!gunCircle(noted) && !gunWord(noted) && !noted.words.some(other => other.str === 'IN RANGE'), 'with nothing marked nothing of the gun is in the view');
  }
});

test('a marked aircraft says how high it flies over the ground, on every screen; a marked truck does not', () => {
  for (const screen of [{ W: 402, H: 750, touch: true }, { W: 320, H: 568, touch: true }, { W: 1280, H: 720 }]) {
    const scene = flight(screen);
    const heightWords = () => paint(scene).words.filter(word => / m up$/.test(word.str)).map(word => word.str);
    const at = around(scene.heli, 1500, -4, 0);
    const target = drone(scene.sim, 'geran2', { ...at, y: GROUND_M + 84 });
    scene.heli.targetId = target.id;
    assert.deepEqual(heightWords(), ['85 m up'], `${screen.W}x${screen.H}: over the ground, not over the sea`);
    target.y = GROUND_M + 1234;
    Object.assign(scene.heli, { y: GROUND_M + 1200, agl: 1198 });
    scene.cam = camera(scene.heli, scene.layout);
    assert.deepEqual(heightWords(), ['1230 m up']);
    scene.game.map = { heightAt: () => -20, isWater: () => true };          // the sea's bed: its surface is what counts
    target.y = 1210;
    assert.deepEqual(heightWords(), ['1210 m up']);
    scene.sim.ents.length = 0;
    scene.heli.targetId = truck(scene.sim, around(scene.heli, 1500, -4, -300)).id;
    assert.deepEqual(heightWords(), []);
  }
});

test('while the player looks around there is no nose mark but where the nose is, and the threat ring turns with the view', () => {
  // seen from the right-hand side, looking left
  const nose = noted => marksIn(noted.rings).filter(ring => ring.r === NOSE_R);
  const scene = flight({ W: 402, H: 750, touch: true }), { heli, layout } = scene;
  assert.equal(nose(paint(scene)).length, 1, 'behind the helicopter the nose mark is there');
  const seen = camera({ ...heli, yaw: heli.yaw - 90 * DEG }, layout);
  scene.cam = seen;
  scene.game.look = { yaw: -90 * DEG, pitch: 0 };
  assert.equal(nose(paint(scene)).length, 0);
  // a radar straight ahead of the eye, on the helicopter's left: its dart is at the top of the ring
  heli.warn = { radar: 1, missiles: 0, bearing: heli.yaw - 90 * DEG };
  const dart = paint(scene).shapes.find(shape => shape.points.length === 3 && shape.color === AMBER);
  assert.ok(Math.abs(dart.points[0][0] - layout.centre.x) < 1 && dart.points[0][1] < layout.centre.y - 30);
  heli.warn.radar = 0;
  const marked = drone(scene.sim, 'geran2', around(heli, 2000, 90, 0));
  heli.targetId = marked.id;
  const [arrow, ...more] = arrowsIn(paint(scene).shapes);
  assert.ok(arrow && !more.length && arrow.dy > 0.95, 'the target behind the eye has an arrow that says turn round, and no bracket');
});
