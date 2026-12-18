// How an outpost looks (js/core/outpost-model.js): its main building chosen and laid out from the cabin record,
// as numbers, checked for what the view and the physics need: a front wall where the porch is, buildings on their
// ground, nothing on the walk down to the dock, a light on every lighthouse.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { loadClassicScripts } from './helpers/load-classic.js';
import { loadTerrain } from './helpers/load-terrain.js';

const { terrainHeight, createCabinSiteSearch } = loadTerrain();
loadClassicScripts('js/core/dock-model.js', 'js/core/structure-model.js', 'js/core/outpost-model.js');
const { outpostHouseLook, layoutOutpostHouse, porchRoofOf } = globalThis;
const OUTPOST_TONES = vm.runInThisContext('OUTPOST_TONES');
const STRUCTURE_TONES = vm.runInThisContext('STRUCTURE_TONES');
const RULE = createCabinSiteSearch(terrainHeight).rule;

const FRONT_Z = RULE.cabinDepthM / 2;
const PORCH_FRONT_Z = FRONT_Z + RULE.porchDepthM;
const FLOOR_Y = 3;
/** A slope down to the water: 2.6 m at the front wall, the waterline 13 m out. */
const slope = (x, z) => 2.6 - (z - FRONT_Z) * 0.25;
const waterlineAt = () => FRONT_Z + 2.6 / 0.25;
const STYLES = ['cabin', 'twostorey', 'boathouse', 'fishing', 'store', 'cluster', 'keeper'];

function houseOf(site, seed, detail) {
  const look = outpostHouseLook(site, RULE, seed);
  const built = layoutOutpostHouse(look, {
    floorY: FLOOR_Y, frontZ: FRONT_Z, ground: slope, detail: detail !== false, boathouseSideM: RULE.boathouseSideM, waterlineAt,
    porchFrontZ: PORCH_FRONT_Z, halfWidth: look.widthM / 2 + 0.3,
  });
  return { look, ...built };
}
const bounds = p => (p.kind === 'post' ? { x0: p.x - p.r, x1: p.x + p.r, z0: p.z - p.r, z1: p.z + p.r, y0: p.y0, y1: p.y1 } : p);

test('the look follows the record: its building, its side, the colours of a settlement, the same for the same seed', () => {
  for (const style of STYLES) {
    const look = outpostHouseLook({ kind: 'cabin', house: style, houseSide: -1 }, RULE, 11);
    assert.equal(look.style, style);
    assert.deepEqual([look.widthM, look.depthM], RULE.houseSizes[style]);
    assert.equal(look.side, -1);
    assert.deepEqual(outpostHouseLook({ kind: 'cabin', house: style, houseSide: -1 }, RULE, 11), look, 'repeatable');
  }
  assert.equal(outpostHouseLook({ kind: 'village', house: 'cabin', houseSide: 1 }, RULE, 3).wallTone, OUTPOST_TONES.falu);
  assert.equal(outpostHouseLook({ kind: 'logging', house: 'cabin', houseSide: 1 }, RULE, 3).wallTone, OUTPOST_TONES.tar);
  assert.equal(outpostHouseLook({ kind: 'research', house: 'cabin', houseSide: 1 }, RULE, 3).wallTone, STRUCTURE_TONES.orange);
  const keeper = outpostHouseLook({ kind: 'lighthouse', house: 'keeper', houseSide: 1, lots: [] }, RULE, 3);
  assert.equal(keeper.wallTone, OUTPOST_TONES.white);
  assert.equal(keeper.tower, 'attached', 'no lot: the lantern is built onto the house');
  assert.equal(outpostHouseLook({ kind: 'lighthouse', house: 'cabin', houseSide: 1, lots: [{ x: 0, z: 0 }] }, RULE, 3).tower, 'lot');
  assert.equal(outpostHouseLook({ kind: 'cabin', house: 'cabin', houseSide: 1 }, RULE, 3).tower, null);
});

test('the same building comes in many looks: walls, roofs, porches, chimneys and flags vary from seed to seed', () => {
  for (const style of ['cabin', 'twostorey', 'cluster']) {
    const looks = [];
    for (let seed = 0; seed < 120; seed++) looks.push(outpostHouseLook({ kind: 'cabin', house: style, houseSide: 1 }, RULE, seed));
    const kinds = key => new Set(looks.map(key)).size;
    assert.ok(kinds(l => l.wallTone) >= 3, `${style}: wall colours`);
    assert.ok(kinds(l => l.roof.shape + l.roof.finish) >= 3, `${style}: roofs`);
    assert.ok(kinds(l => l.roof.riseM.toFixed(2)) >= 3, `${style}: roof pitches`);
    assert.equal(kinds(l => l.porch), 2, `${style}: with and without a porch roof`);
    assert.equal(kinds(l => l.flag), 2, `${style}: with and without a flag`);
  }
});

test('every building: its front wall is the cabin\'s, it is solid, it stands on its ground, the walk to the dock is clear', () => {
  for (const style of STYLES) {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      for (const side of [1, -1]) {
        const { look, layout, box } = houseOf({ kind: style === 'keeper' ? 'lighthouse' : 'cabin', house: style, houseSide: side, lots: [] }, seed);
        const what = `${style} (seed ${seed}, side ${side})`;
        assert.equal(box.z1, FRONT_Z, `${what}: the front wall`);
        assert.ok(box.ridgeY > box.eavesY && box.eavesY >= FLOOR_Y + look.wallM - 1e-9, `${what}: a roof over its walls`);
        assert.ok(layout.solids.length >= 1, `${what}: solid`);
        for (const solid of layout.solids.map(bounds)) {
          const x = (solid.x0 + solid.x1) / 2, z = (solid.z0 + solid.z1) / 2;
          if (slope(x, z) < -0.5) continue; // over the water (the boathouse's seaward end)
          assert.ok(solid.y0 <= Math.max(slope(x, z), 0) + 0.3, `${what}: a solid floats at ${x.toFixed(1)}, ${z.toFixed(1)}`);
        }
        // the steps leave the porch along the dock line: nothing stands there
        for (const part of layout.solids.concat(layout.shell).filter(p => p.kind === 'box' || p.kind === 'post').map(bounds)) {
          const onWalk = part.x1 > -1.2 && part.x0 < 1.2 && part.z1 > PORCH_FRONT_Z && part.z0 < PORCH_FRONT_Z + 12;
          assert.ok(!onWalk || part.y0 > FLOOR_Y + 2, `${what}: something on the walk at ${part.x0.toFixed(1)}, ${part.z0.toFixed(1)}`);
        }
        // the other buildings stand on the record's side (a cluster's woodshed and the flag on the other)
        const beside = layout.solids.slice(1).map(bounds).filter(s => s.x1 - s.x0 > 1);
        const onSide = beside.filter(s => (s.x0 + s.x1) / 2 * side > 0);
        if (style === 'cluster') assert.equal(onSide.length, 1, `${what}: the storehouse on its side`);
        else assert.equal(onSide.length, beside.length, `${what}: beside it on its side`);
        if (['boathouse', 'fishing', 'cluster', 'keeper'].includes(style)) assert.ok(onSide.length >= 1, `${what}: has its other building`);
      }
    }
  }
});

test('a lighthouse without a lot carries its lantern on the keeper\'s house, lit, above the roof', () => {
  const { layout, box } = houseOf({ kind: 'lighthouse', house: 'keeper', houseSide: 1, lots: [] }, 4);
  assert.equal(layout.beacons.length, 1);
  const beacon = layout.beacons[0];
  assert.ok(beacon.y > box.ridgeY + 2, 'the light shines over the roof');
  assert.ok(layout.glass.length > 8, 'the lantern glass glows at dusk');
  const tower = layout.solids.find(s => s.kind === 'post' && s.y1 > beacon.y);
  assert.ok(tower, 'the tower is solid up to its cap');
  const far = houseOf({ kind: 'lighthouse', house: 'keeper', houseSide: 1, lots: [] }, 4, false);
  assert.equal(far.layout.beacons.length, 1, 'lit from afar too');
  assert.ok(far.layout.shell.length < layout.shell.length / 2, 'with much less detail');
  const withLot = houseOf({ kind: 'lighthouse', house: 'keeper', houseSide: 1, lots: [{ x: 13, z: 0 }] }, 4);
  assert.equal(withLot.layout.beacons.length, 0, 'the tower on its lot carries the light (settlement-model.js)');
});

test('the porch roof tucks under the eaves and leaves head room over the porch', () => {
  let roofs = 0;
  for (const style of STYLES) {
    for (let seed = 0; seed < 40; seed++) {
      const look = outpostHouseLook({ kind: 'cabin', house: style, houseSide: 1 }, RULE, seed);
      const roof = porchRoofOf(look, { floorY: 0, frontZ: FRONT_Z, porchFrontZ: PORCH_FRONT_Z, halfWidth: look.widthM / 2 + 0.3 });
      if (!roof) continue;
      roofs++;
      assert.ok(roof.frontY >= 2.15, `${style} seed ${seed}: head room ${roof.frontY.toFixed(2)} m`);
      assert.ok(roof.wallY < look.wallM, `${style} seed ${seed}: under the eaves`);
      assert.ok(roof.z1 > PORCH_FRONT_Z && roof.z0 === FRONT_Z, `${style} seed ${seed}: over the whole porch`);
    }
  }
  assert.ok(roofs > 100, `porch roofs: ${roofs}`);
});
