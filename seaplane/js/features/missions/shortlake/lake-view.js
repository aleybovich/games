// Short lake in the world and on the map: the pickup buoy with a marker over it and a stack of
// crates on a pallet beside it until they are loaded; the lake and, once loaded, the ring the
// aircraft has to get beyond. THREE only (global THREE); objects go in with sim.world.track().
import { SHORTLAKE } from '../config.js';
import { createMarker } from '../shared/marker-view.js';
import { drawDot, drawLabel, drawWorldRing, projectOnMap } from '../shared/map-view.js';

const MARKER_HEIGHT_M = 60;
const BUOY_COLOR = 'yellow';
const BUOY_SIZE = 1.4;
const PALLET_SIDE_M = 4;
const PALLET_THICK_M = 0.4;
const PALLET_OFFSET_M = 9;
const PALLET_FLOAT_M = 0.4;
const PALLET_COLOR = 0x6b4a2e;
const CRATE_SIDE_M = 1.1;
const CRATE_COLOR = 0xc8873a;
const CRATES_PER_ROW = 3;
const CRATE_ROWS_MAX = 3;
const CRATE_GAP_M = 0.15;
const MAP = Object.freeze({ lake: 'rgba(120,200,255,0.9)', buoy: '#ffb23e', out: '#63e08a', marginPx: 4, edgeMarginPx: -40 });

function linear(hex) {
  return new THREE.Color(hex).convertSRGBToLinear();
}

/** A pallet with up to nine crates on it, one for every CRATE_KG waiting (THREE.Group). */
function createCrateStack(crateCount) {
  const group = new THREE.Group();
  const pallet = new THREE.Mesh(new THREE.BoxGeometry(PALLET_SIDE_M, PALLET_THICK_M, PALLET_SIDE_M), new THREE.MeshStandardMaterial({ color: linear(PALLET_COLOR), roughness: 0.9 }));
  group.add(pallet);
  const crateGeometry = new THREE.BoxGeometry(CRATE_SIDE_M, CRATE_SIDE_M, CRATE_SIDE_M);
  const crateMaterial = new THREE.MeshStandardMaterial({ color: linear(CRATE_COLOR), roughness: 0.8 });
  const shown = Math.min(crateCount, CRATES_PER_ROW * CRATE_ROWS_MAX);
  const pitch = CRATE_SIDE_M + CRATE_GAP_M;
  for (let i = 0; i < shown; i++) {
    const crate = new THREE.Mesh(crateGeometry, crateMaterial);
    const column = i % CRATES_PER_ROW;
    const layer = Math.floor(i / (CRATES_PER_ROW * CRATES_PER_ROW));
    const row = Math.floor(i / CRATES_PER_ROW) % CRATES_PER_ROW;
    crate.position.set((column - 1) * pitch, PALLET_THICK_M / 2 + CRATE_SIDE_M / 2 + layer * CRATE_SIDE_M, (row - 1) * pitch);
    group.add(crate);
  }
  return group;
}

/**
 * createLakeView(sim, job) -> { update(state, timeS), dispose() }
 * job: { pond, buoy: { x, z }, name, offeredKg }. state: 'inbound' | 'loaded'.
 */
export function createLakeView(sim, job) {
  const world = sim.world;
  world.addBuoy(job.buoy.x, job.buoy.z, BUOY_COLOR, BUOY_SIZE);
  const marker = createMarker({ x: job.buoy.x, y: MARKER_HEIGHT_M, z: job.buoy.z }, 0);
  world.track(marker.object);
  marker.setState('next');
  const crates = createCrateStack(Math.round(job.offeredKg / SHORTLAKE.CRATE_KG));
  crates.position.set(job.buoy.x + PALLET_OFFSET_M, PALLET_FLOAT_M, job.buoy.z);
  world.track(crates);
  let state = 'inbound';

  const removeLayer = sim.map.addLayer((g, view) => {
    const lake = projectOnMap(view, job.pond.x, job.pond.z, MAP.edgeMarginPx);
    if (lake && state === 'loaded') drawWorldRing(g, view, lake, SHORTLAKE.EXIT_DISTANCE_M, MAP.out);
    const buoy = projectOnMap(view, job.buoy.x, job.buoy.z, MAP.marginPx);
    if (!buoy) return;
    drawDot(g, view, buoy, state === 'loaded' ? MAP.lake : MAP.buoy);
    drawLabel(g, view, buoy, job.name, MAP.lake);
  });

  function update(next, timeS) {
    if (next !== state) {
      state = next;
      marker.setState(state === 'loaded' ? 'hidden' : 'next');
      crates.visible = state !== 'loaded';
    }
    marker.animate(timeS);
  }

  return { update, dispose: removeLayer };
}
