// The figure bench (figure-lab.html): rows of the rescue's figures, each in a pose of pose-model.js, lit like a clear
// day. ?sheet=<name> picks the row; window.labReady is set once it is drawn.
/* global THREE */
import { applyPose, createFigure } from '../../../js/features/missions/rescue/figure-view.js';
import { crowdLooks } from '../../../js/features/missions/rescue/look-model.js';
import {
  MOVES, createPose, writeIdle, writeMove, writeRow, writeSit, writeSwim, writeTread, writeWalk, writeWave,
} from '../../../js/features/missions/rescue/pose-model.js';

const params = new URLSearchParams(location.search);
const sheet = params.get('sheet') || 'looks';
const seed = Number(params.get('seed') || 3);

function seededRand(start) {
  let a = start | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.outputEncoding = THREE.sRGBEncoding;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fb6c4).convertSRGBToLinear();
scene.add(new THREE.HemisphereLight(0xcfe2f2, 0x6b6456, 0.75));
const sun = new THREE.DirectionalLight(0xfff2dc, 1.5);
sun.position.set(-6, 10, 7);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 6, bottom: -6, near: 1, far: 40 });
scene.add(sun);
const camera = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.1, 200);

function slab(width, height, depth, hex, opacity) {
  const material = new THREE.MeshStandardMaterial({ color: new THREE.Color(hex).convertSRGBToLinear(), roughness: 0.9, transparent: opacity < 1, opacity });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
  mesh.receiveShadow = true;
  return mesh;
}

function floor(y, hex, opacity = 1) {
  const mesh = slab(40, 0.02, 12, hex, opacity);
  mesh.position.y = y - 0.01;
  scene.add(mesh);
}

const looks = crowdLooks(8, seededRand(seed));
const pose = createPose();
const way = { across: 0, up: 0 };
const member = { offset: 0.4, tempo: 1 };

/** A figure at (x, y, z) turned by yaw, in the pose `write` leaves in `pose`. */
function place(lookIndex, x, y, z, yaw, write) {
  const figure = createFigure(looks[lookIndex % looks.length], true);
  write();
  applyPose(figure, pose);
  figure.object.position.set(x, y, z);
  figure.object.rotation.y = yaw;
  scene.add(figure.object);
  return figure;
}

function look(x, y, z, distance, height, side = 0) {
  camera.position.set(x + side, height, z + distance);
  camera.lookAt(x, y, z);
}

const SIDE_ON = Math.PI / 2;
const SAND = 0xb9a98a;
const SEA = 0x3f7f9a;

/** A move in eight frames, side on: from a floor up a step of riseM, acrossM further on. */
function moveSheet(moveOf, riseM, acrossM, backward) {
  const count = 8;
  const low = moveOf === MOVES.climbOut ? -riseM : 0;
  floor(low === 0 ? 0 : -2.4, SAND);
  if (low < 0) floor(0, SEA, 0.45);
  for (let i = 0; i < count; i++) {
    const x = (i - (count - 1) / 2) * 1.7;
    writeMove(pose, moveOf, i / (count - 1), backward, way);
    const up = backward ? 1 - way.up : way.up;
    const across = backward ? 1 - way.across : way.across;
    if (riseM > 0) {
      const step = slab(0.8, riseM + 0.4, 0.8, 0xd3d8dc, 1);
      step.position.set(x + acrossM + 0.3, low + riseM / 2 - 0.2, 0);
      scene.add(step);
    }
    const base = low + (backward ? riseM * (1 - up) : riseM * up) + (low < 0 ? riseM * (1 - up) * 0 : 0);
    const at = backward ? acrossM * (1 - across) : acrossM * across;
    const depth = low < 0 ? (1 - up) * riseM : 0;
    place(i % 2, x + at - 0.1, base + depth, 0, SIDE_ON, () => writeMove(pose, moveOf, i / (count - 1), backward, way));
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
    const from = Number(params.get('from') || 0);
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
    for (let i = 0; i < 10; i++) place(0, (i - 4.5) * 0.95, 0, 0, SIDE_ON, () => writeWalk(pose, i / 10, 0, false));
    look(0, 0.9, 0, 9.5, 1.3);
  },
  walkfront() {
    floor(0, SAND);
    for (let i = 0; i < 8; i++) place(2, (i - 3.5) * 1.0, 0, 0, 0.5, () => writeWalk(pose, i / 8, 0, false));
    look(0, 0.9, 0, 8.6, 1.5);
  },
  wade() {
    floor(-0.6, SAND);
    floor(0, SEA, 0.55);
    for (let i = 0; i < 10; i++) place(1, (i - 4.5) * 0.95, -0.6, 0, SIDE_ON, () => writeWalk(pose, i / 10, 0.6, false));
    look(0, 0.4, 0, 9.5, 1.3);
  },
  swim() {
    floor(-2.4, SAND);
    floor(0, SEA, 0.45);
    for (let i = 0; i < 6; i++) place(2, (i - 2.5) * 2.0, 0, 0, SIDE_ON, () => writeSwim(pose, i / 6 / 0.85, { offset: 0, tempo: 1 }));
    look(0, -0.1, 0, 11, 1.6);
  },
  swimtop() {
    floor(-2.4, SAND);
    floor(0, SEA, 0.45);
    for (let i = 0; i < 6; i++) place(2, (i - 2.5) * 2.0, 0, 0, SIDE_ON, () => writeSwim(pose, i / 6 / 0.85, { offset: 0, tempo: 1 }));
    camera.position.set(0, 9, 5.5);
    camera.lookAt(0, 0, 0);
  },
  tread() {
    floor(-2.4, SAND);
    floor(0, SEA, 0.45);
    for (let i = 0; i < 6; i++) place(3, (i - 2.5) * 1.5, 0, 0, 0.3, () => writeTread(pose, i * 0.35, member));
    look(0, 0, 0, 8.5, 1.6);
  },
  sit() {
    floor(0, SAND);
    const bench = slab(9, 0.21, 0.3, 0x8c5c36, 1);
    bench.position.set(0, 0.105, -0.05);
    scene.add(bench);
    for (let i = 0; i < 2; i++) place(i, -3.5 + i, 0, 0, 0.5, () => writeSit(pose, i, member));
    for (let i = 0; i < 6; i++) place(4, -1.2 + i * 0.95, 0, 0, SIDE_ON, () => writeRow(pose, i / 6 / 0.55));
    look(0, 0.5, 0, 8.5, 1.4);
  },
  climbout: () => moveSheet(MOVES.climbOut, 0.59, 0.75, false),
  climbin: () => moveSheet(MOVES.climbIn, 1.26, 0.85, false),
  climbdown: () => moveSheet(MOVES.climbIn, 1.26, 0.85, true),
  step: () => moveSheet(MOVES.stepAcross, 0.5, 0.9, false),
  sitdown: () => moveSheet(MOVES.sitDown, 0, 0, false),
};

(SHEETS[sheet] || SHEETS.looks)();
renderer.render(scene, camera);
window.labReady = true;
