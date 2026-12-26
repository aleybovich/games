// The figure bench (figure-lab.mjs): rows of the work game's people (survivors, the mechanic), each in a pose of
// js/features/missions/rescue/pose-model.js, in the game's own light. A page module of the running game.
/* global group, addMesh, Shape, surface, lin, placeCamera */
import { applyPose, createFigure } from '../../../js/features/missions/rescue/figure-view.js';
import { crowdLooks } from '../../../js/features/missions/rescue/look-model.js';
import {
  MOVES, createPose, writeIdle, writeMove, writePour, writeRow, writeSit, writeWalk, writeWave, writeWork,
} from '../../../js/features/missions/rescue/pose-model.js';

const seed = 3;

function seededRand(start) {
  let a = start | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The bench stands in the game's own scene, high above the land, so the light and the materials are the game's. */
const HIGH_M = 1500;
const bench = group(null, 'figure-lab');
bench.position.y = HIGH_M;

function slab(width, height, depth, hex) {
  const mesh = addMesh(Shape.box(width, height, depth), surface({ color: lin(hex), roughness: 0.9 }), bench, { receive: true });
  return mesh;
}

function floor(y, hex) {
  slab(40, 0.02, 12, hex).position.y = y - 0.01;
}

const looks = crowdLooks(8, seededRand(seed));
const pose = createPose();
const way = { across: 0, up: 0 };
const member = { offset: 0.4, tempo: 1 };

/** A figure at (x, y, z) turned by yaw, in the pose `write` leaves in `pose`. */
function place(lookIndex, x, y, z, yaw, write) {
  const figure = createFigure(looks[lookIndex % looks.length], true, bench);
  write();
  applyPose(figure, pose);
  figure.object.position.set(x, y, z);
  figure.object.rotation.y = yaw;
  return figure;
}

function look(x, y, z, distance, height, side = 0) {
  // the distances are for a lens of 30 degrees; the game's is 60
  placeCamera(x + side, HIGH_M + y + (height - y) * 0.46, z + distance * 0.46, x, HIGH_M + y, z);
}

const SIDE_ON = Math.PI / 2;
const SAND = 0xb9a98a;

/** A move in eight frames, side on: from a floor up a step of riseM, acrossM further on. */
function moveSheet(moveOf, riseM, acrossM, backward) {
  const count = 8;
  floor(0, SAND);
  for (let i = 0; i < count; i++) {
    const x = (i - (count - 1) / 2) * 1.7;
    writeMove(pose, moveOf, i / (count - 1), backward, way);
    const up = backward ? 1 - way.up : way.up;
    const across = backward ? 1 - way.across : way.across;
    if (riseM > 0) {
      const step = slab(0.8, riseM + 0.4, 0.8, 0xd3d8dc);
      step.position.set(x + acrossM + 0.3, riseM / 2 - 0.2, 0);
    }
    const base = backward ? riseM * (1 - up) : riseM * up;
    const at = backward ? acrossM * (1 - across) : acrossM * across;
    place(i % 2, x + at - 0.1, base, 0, SIDE_ON, () => writeMove(pose, moveOf, i / (count - 1), backward, way));
  }
  look(0, 0.7, 0, 15, 1.8);
}

const SHEETS = {
  looks() {
    floor(0, SAND);
    for (let i = 0; i < 6; i++) place(i, (i - 2.5) * 0.95, 0, 0, (i % 3 - 1) * 0.45, () => writeIdle(pose, i * 1.7, member));
    look(0, 0.92, 0, 7.4, 1.5);
  },
  backs() {
    floor(0, SAND);
    for (let i = 0; i < 6; i++) place(i, (i - 2.5) * 0.95, 0, 0, Math.PI + (i % 3 - 1) * 0.6, () => writeIdle(pose, i * 1.7, member));
    look(0, 0.92, 0, 7.4, 1.5);
  },
  faces() {
    floor(0, SAND);
    const from = 0;
    for (let i = 0; i < 4; i++) place(i + from, (i - 1.5) * 0.62, 0, 0, i % 2 ? 0.5 : -0.2, () => writeIdle(pose, i, member));
    look(0, 1.5, 0, 2.6, 1.6);
  },
  wave() {
    floor(0, SAND);
    for (let i = 0; i < 8; i++) place(i > 3 ? 1 : 0, (i - 3.5) * 1.15, 0, 0, 0.2, () => writeWave(pose, (i % 4) * 0.36, member, i > 3 ? 1 : 0));
    look(0, 1.05, 0, 9.5, 1.6);
  },
  walk() {
    floor(0, SAND);
    for (let i = 0; i < 10; i++) place(0, (i - 4.5) * 0.95, 0, 0, SIDE_ON, () => writeWalk(pose, i / 10, false));
    look(0, 0.9, 0, 9.5, 1.3);
  },
  walkfront() {
    floor(0, SAND);
    for (let i = 0; i < 8; i++) place(2, (i - 3.5) * 1.0, 0, 0, 0.5, () => writeWalk(pose, i / 8, false));
    look(0, 0.9, 0, 8.6, 1.5);
  },
  narrow() {
    floor(0, SAND);
    for (let i = 0; i < 10; i++) place(1, (i - 4.5) * 0.95, 0, 0, SIDE_ON, () => writeWalk(pose, i / 10, true));
    look(0, 0.9, 0, 9.5, 1.3);
  },
  work() {
    floor(0, SAND);
    for (let i = 0; i < 4; i++) place(0, (i - 3.5) * 1.15, 0, 0, SIDE_ON, () => writeWork(pose, i * 0.45, member));
    for (let i = 0; i < 4; i++) place(1, (i + 0.5) * 1.15, 0, 0, SIDE_ON, () => writePour(pose, i * 0.9, member));
    look(0, 1.0, 0, 9.5, 1.5);
  },
  sit() {
    floor(0, SAND);
    const seat = slab(9, 0.21, 0.3, 0x8c5c36);
    seat.position.set(0, 0.105, -0.05);
    for (let i = 0; i < 2; i++) place(i, -3.5 + i, 0, 0, 0.5, () => writeSit(pose, i, member));
    for (let i = 0; i < 6; i++) place(4, -1.2 + i * 0.95, 0, 0, SIDE_ON, () => writeRow(pose, i / 6 / 0.55));
    look(0, 0.5, 0, 8.5, 1.4);
  },
  climbin: () => moveSheet(MOVES.climbIn, 1.26, 0.85, false),
  climbdown: () => moveSheet(MOVES.climbIn, 1.26, 0.85, true),
  step: () => moveSheet(MOVES.stepAcross, 0.5, 0.9, false),
  sitdown: () => moveSheet(MOVES.sitDown, 0, 0, false),
};

/** Puts one row up in place of the last, with the camera on it (tests/harness/figure-lab.mjs calls it). */
export function showSheet(name) {
  bench.getChildren().forEach(child => child.dispose());
  window.__camHold = true;
  SHEETS[name]();
}
