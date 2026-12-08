// The landmarks and settlements as numbers (js/core/structure-model.js, settlement-model.js, landmark-model.js,
// glacier-model.js, waterfall-model.js):
// built from the records the real terrain gives, checked for what the view and the physics need of them: surfaces
// that face the right way, buildings that stand on their ground, solids for what the aircraft can hit.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { loadClassicScripts } from './helpers/load-classic.js';
import { loadTerrain } from './helpers/load-terrain.js';

const { terrainHeight, createCabinSiteSearch } = loadTerrain();
loadClassicScripts('js/core/landmark-sites.js', 'js/core/dock-model.js', 'js/core/dock-collision-model.js', 'js/core/structure-model.js',
  'js/core/settlement-model.js', 'js/core/landmark-model.js', 'js/core/glacier-model.js', 'js/core/waterfall-model.js');
const G = globalThis;
const SETTLEMENT_LOOK = vm.runInThisContext('SETTLEMENT_LOOK');
const LANDMARK_LOOK = vm.runInThisContext('LANDMARK_LOOK');
const GLACIER_LOOK = vm.runInThisContext('GLACIER_LOOK');
const FALL_LOOK = vm.runInThisContext('FALL_LOOK');

const CHUNK_M = 1000;
const cabins = createCabinSiteSearch(terrainHeight);
const search = G.createLandmarkSearch(terrainHeight, cabins.chunkMayHaveCabin, []);

/** The first few records of every landmark kind and every site kind, from the real world. */
function collect(radius, perKind) {
  const landmarks = {}, sites = {};
  const keep = (into, record) => {
    const list = into[record.kind] = into[record.kind] || [];
    if (list.length < perKind) list.push(record);
  };
  for (let cz = -radius; cz <= radius; cz++) {
    for (let cx = -radius; cx <= radius; cx++) {
      const landmark = search.findLandmark(cx, cz, CHUNK_M);
      if (landmark) keep(landmarks, landmark);
      const site = cabins.findSite(cx, cz, CHUNK_M);
      if (site) keep(sites, site);
    }
  }
  return { landmarks, sites };
}
const world = collect(18, 3);

/** The ground in a landmark's own space (origin at its x, z; world axes). */
const groundOf = landmark => (x, z) => terrainHeight(landmark.x + x, landmark.z + z);
/** The ground in the space of something laid out along a shore (x along it, +z out to the water) with origin ox, oz. */
function shoreGround(waterAngle, ox, oz) {
  const dirX = Math.cos(waterAngle), dirZ = Math.sin(waterAngle);
  return (x, z) => terrainHeight(ox + x * dirZ + z * dirX, oz - x * dirX + z * dirZ);
}

/** The triangles of a surface as { nx, ny, nz (unit normal), cx, cy, cz (centre), area }. */
function triangles(surface) {
  const p = surface.positions, list = [];
  for (let i = 0; i < surface.indices.length; i += 3) {
    const a = surface.indices[i] * 3, b = surface.indices[i + 1] * 3, c = surface.indices[i + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, length = Math.hypot(nx, ny, nz);
    if (length < 1e-9) continue;
    list.push({ nx: nx / length, ny: ny / length, nz: nz / length, area: length / 2,
      cx: (p[a] + p[b] + p[c]) / 3, cy: (p[a + 1] + p[b + 1] + p[c + 1]) / 3, cz: (p[a + 2] + p[b + 2] + p[c + 2]) / 3 });
  }
  return list;
}
/** The share of a surface's area whose triangles pass `test`. */
function areaShare(list, passes) {
  let all = 0, good = 0;
  for (const t of list) { all += t.area; if (passes(t)) good += t.area; }
  return all ? good / all : 0;
}
function assertWellFormed(surface, what) {
  const count = surface.positions.length / 3;
  assert.ok(count > 0 && surface.indices.length % 3 === 0 && surface.indices.length > 0, `${what}: has triangles`);
  assert.equal(surface.colors.length, surface.positions.length, `${what}: a colour per vertex`);
  if (surface.uvs) assert.equal(surface.uvs.length, count * 2, `${what}: a uv per vertex`);
  for (const index of surface.indices) assert.ok(index >= 0 && index < count, `${what}: index in range`);
  for (const value of surface.positions) assert.ok(Number.isFinite(value), `${what}: finite positions`);
  for (const value of surface.colors) assert.ok(value >= 0 && value <= 1.5, `${what}: colours are colours`);
}
const partTop = part => part.kind === 'post' ? part.y1 : part.kind === 'box' ? part.y1 : Math.max(...part.p.filter((value, i) => i % 3 === 1));

test('the sample holds every kind of landmark and of site', () => {
  for (const kind of search.kinds) assert.ok(world.landmarks[kind] && world.landmarks[kind].length, `landmark ${kind}`);
  for (const kind of ['cabin', 'village', 'lighthouse', 'logging', 'research', 'boat']) assert.ok(world.sites[kind] && world.sites[kind].length, `site ${kind}`);
});

/** Every vertex colour of a surface as [r, g, b]. */
const colorsOf = surface => Array.from({ length: surface.colors.length / 3 }, (_, i) => surface.colors.slice(i * 3, i * 3 + 3));
/** Every vertex's shader numbers as [a, b, c, d]. */
const auxOf = surface => Array.from({ length: surface.aux.length / 4 }, (_, i) => surface.aux.slice(i * 4, i * 4 + 4));
/** The triangles of a surface from index `from` to `to` of its indices. */
const trianglesOf = (surface, from, to) => triangles(Object.assign({}, surface, { indices: surface.indices.slice(from, to) }));

test('a glacier fills its valley with thick ice from high up down to a ragged cliff in the water', () => {
  for (const glacier of world.landmarks.glacier) {
    const ground = groundOf(glacier);
    const surface = G.glacierSurface(glacier, ground);
    assertWellFormed(surface, 'glacier');
    assert.ok(surface.frontFrom > 0 && surface.frontFrom < surface.indices.length, 'the calving front comes last');
    const top = trianglesOf(surface, 0, surface.frontFrom), front = trianglesOf(surface, surface.frontFrom, surface.indices.length);
    assert.ok(areaShare(top, t => t.ny > 0) > 0.98, `glacier ${glacier.id}: its top faces up`);
    assert.ok(areaShare(top, t => t.ny > 0.2) > 0.7, `glacier ${glacier.id}: mostly not walls`);
    assert.ok(areaShare(front, t => Math.abs(t.ny) < 0.75) > 0.85, `glacier ${glacier.id}: the front is a cliff`);
    let lowest = Infinity, highest = -Infinity;
    for (let i = 1; i < surface.positions.length; i += 3) { lowest = Math.min(lowest, surface.positions[i]); highest = Math.max(highest, surface.positions[i]); }
    assert.ok(lowest < 0, `glacier ${glacier.id}: its front stands in the water (lowest ${lowest.toFixed(1)} m)`);
    assert.ok(highest > 50, `glacier ${glacier.id}: it comes from high up (${highest.toFixed(0)} m)`);
    // thick and wide: it fills the valley, well over its floor and far wider than the record's path
    const sections = G.glacierShape(glacier, ground), length = sections[sections.length - 1].s;
    const low = G.glacierSectionAt(sections, Math.min(120, length * 0.3));
    assert.ok(low.level - ground(low.x, low.z) > 15, `glacier ${glacier.id}: thick ice on the lower tongue`);
    assert.ok(Math.max(...sections.map(c => c.left + c.right)) > glacier.path[0].w * 2, `glacier ${glacier.id}: from wall to wall`);
    // the top of the cliff is a row of towers and gaps, not a line
    const N = GLACIER_LOOK.across, edge = [];
    for (let k = Math.round(N / 4); k <= Math.round(N * 3 / 4); k++) edge.push(surface.positions[k * 3 + 1]);
    assert.ok(Math.max(...edge) - Math.min(...edge) > 6, `glacier ${glacier.id}: a ragged skyline`);
    // nothing of it hangs under the ground it lies on
    const p = surface.positions;
    for (let i = 0; i < surface.frontFrom; i++) {
      const v = surface.indices[i] * 3;
      assert.ok(p[v + 1] > ground(p[v], p[v + 2]) - 2.5, `glacier ${glacier.id}: the ice lies on the ground`);
    }
    assert.equal(G.layoutIcebergs(glacier).solids.length, glacier.bergs.length, 'icebergs are solid');
    assert.equal(surface.trim.length, 3, 'the ground it has scraped bare: three points down the tongue');
  }
});

test('ice is never painted: its albedo is white to grey, its lines are the shade of real crevasses, its dirt lies at its margins', () => {
  for (const glacier of world.landmarks.glacier) {
    const ground = groundOf(glacier), surface = G.glacierSurface(glacier, ground);
    const colors = colorsOf(surface), aux = auxOf(surface);
    assert.equal(aux.length, colors.length, 'four shader numbers for every vertex');
    // no blue in the albedo at all (the blue is the light's, in shade and in clefts): every colour is a grey or a dirt
    assert.ok(colors.every(([r, , b]) => b - r < 0.05), `glacier ${glacier.id}: no blue paint`);
    assert.ok(colors.every(c => Math.min(...c) > 0.1 && Math.max(...c) < 0.8), `glacier ${glacier.id}: no black, no paper white`);
    const clean = colors.filter((c, i) => aux[i][2] < 0.05 && aux[i][0] < 0.05 && aux[i][3] >= 0);
    assert.ok(clean.length && clean.every(c => Math.min(...c) > 0.4), `glacier ${glacier.id}: clean ice is pale`);
    // crevasses are real dips in the surface, in fields, each a short crack: none runs across the tongue as a stripe
    const sections = G.glacierShape(glacier, ground), crevasses = G.glacierCrevasses(sections, G.landmarkSeed(glacier));
    assert.ok(crevasses.length > 10, `glacier ${glacier.id}: crevassed`);
    for (const c of crevasses) {
      const open = c.spans.reduce((sum, [from, to]) => sum + (to - from), 0) / 2;
      assert.ok(open < 0.75 && c.wide < 6 && c.deep >= 4, `glacier ${glacier.id}: a crevasse is a short deep crack`);
    }
    const shut = aux.filter(a => a[0] > 0.5).length / aux.length;
    assert.ok(shut > 0.01 && shut < 0.25, `glacier ${glacier.id}: ${(shut * 100).toFixed(0)}% of it down in a crack`);
    // debris only in places (toward the margins): most of the ice is clean
    const dirty = aux.filter(a => a[2] > 0.3).length / aux.length;
    assert.ok(dirty > 0.02 && dirty < 0.4, `glacier ${glacier.id}: ${(dirty * 100).toFixed(0)}% of it under rubble`);
    // the shader tells the top from the cliff by the sign of the last number
    for (let i = 0; i < surface.frontFrom; i++) assert.ok(aux[surface.indices[i]][3] >= 0, 'the top is marked as the top');
    const cliff = new Set(surface.indices.slice(surface.frontFrom));
    const marked = [...cliff].filter(v => aux[v][3] < 0).length / cliff.size;
    assert.ok(marked > 0.85, `glacier ${glacier.id}: the cliff is marked as the cliff`);
    assertWellFormed(G.glacierMoraineSurface(glacier, ground), 'the lateral moraines');
  }
});

test('the loose ice off a glacier is angular pieces that float low and rock gently, a solid for each berg', () => {
  for (const glacier of world.landmarks.glacier) {
    const surface = G.icebergSurface(glacier);
    assertWellFormed(surface, 'ice pieces');
    // each piece's faces point out of it: away from its middle, or up
    const pieces = G.icebergPieces(glacier), seed = G.landmarkSeed(glacier);
    pieces.forEach((piece, i) => {
      const one = Object.assign(G.createSurface(false, 4), { bob: [] });
      G.addIcePiece(one, piece, seed, i + 1, true);
      const middle = piece.height * 0.3;
      let outward = 0, all = 0;
      for (const t of triangles(one)) {
        all += t.area;
        if (t.nx * (t.cx - piece.x) + t.ny * (t.cy - middle) + t.nz * (t.cz - piece.z) > 0) outward += t.area;
      }
      assert.ok(outward / all > 0.95, `glacier ${glacier.id} piece ${i}: ${(outward / all * 100).toFixed(0)}% of it faces out`);
    });
    assert.equal(pieces.length, glacier.bergs.length + GLACIER_LOOK.brash);
    // it rocks on the water: where each vertex's piece floats, how far it rises and falls (a hand's breadth), a phase
    assert.equal(surface.bob.length, surface.positions.length / 3 * 4);
    for (let i = 0; i < surface.bob.length; i += 4) assert.ok(surface.bob[i + 2] > 0 && surface.bob[i + 2] < 0.3, 'it bobs gently');
    // part of every piece is under the water
    let under = 0;
    for (let i = 1; i < surface.positions.length; i += 3) if (surface.positions[i] < 0) under++;
    assert.ok(under / (surface.positions.length / 3) > 0.2, 'partly submerged');
    // the far model has fewer pieces
    assert.ok(G.icebergSurface(glacier, false).positions.length < surface.positions.length);
  }
});

/** The speed water reaches falling `drop` metres from rest through air (m/s). */
function fallSpeed(drop) {
  const terminal = FALL_LOOK.terminalMs;
  return terminal * Math.sqrt(1 - Math.exp(-2 * FALL_LOOK.gravity * drop / (terminal * terminal)));
}

test('a waterfall comes from a stream or snow over the top of its cliff and moves as falling water does', () => {
  for (const fall of world.landmarks.waterfall) {
    const ground = groundOf(fall);
    const crest = G.waterfallCrest(fall, ground);
    assert.ok(crest.run >= fall.runM && crest.y >= fall.dropM - 1, `waterfall ${fall.id}: its top is at or above the record's lip`);
    const made = G.waterfallSurface(fall, ground), sections = made.way.sections;
    // the water's seconds grow all the way down: the streaks run with it, at its speed
    for (let i = 1; i < sections.length; i++) assert.ok(sections[i].tau > sections[i - 1].tau, `waterfall ${fall.id}: the water runs down`);
    if (made.streamM > 0) assert.ok(sections[0].stream && sections[0].tau === 0, 'a stream runs to the top');
    const fallen = sections.filter(c => !c.stream);
    for (let i = 1; i < fallen.length; i++) assert.ok(fallen[i].y <= fallen[i - 1].y + 0.01, `waterfall ${fall.id}: never uphill`);
    // it falls free off the top and off ledges, and runs down rock between
    const free = fallen.filter(c => c.free > 0.5).length / fallen.length;
    assert.ok(free > 0.1 && free < 0.95, `waterfall ${fall.id}: falls free over ${(free * 100).toFixed(0)}% of its way`);
    // free fall: it lands at the speed a drop of that height gives (with the air's drag), never past terminal speed
    assert.ok(fallen.every(c => c.speed <= FALL_LOOK.terminalMs + 0.5), `waterfall ${fall.id}: no faster than water falls through air`);
    const drops = made.way.landings.filter(l => l.drop > 10);
    assert.ok(drops.length > 0, `waterfall ${fall.id}: it leaps`);
    for (const landing of drops) {
      const ratio = landing.speed / fallSpeed(landing.drop);
      assert.ok(ratio > 0.9 && ratio < 1.35, `waterfall ${fall.id}: lands a ${landing.drop.toFixed(0)} m drop at ${landing.speed.toFixed(1)} m/s`);
    }
    // rock slows it: running down the cliff it is slower than in the air
    const mean = list => list.reduce((sum, c) => sum + c.speed, 0) / list.length;
    assert.ok(mean(fallen.filter(c => c.free < 0.1)) < mean(fallen.filter(c => c.free > 0.9)), `waterfall ${fall.id}: rock slows it`);
    // it spreads in the air and thins, with spray about it only where it has fallen a way
    assert.ok(fallen.every(c => c.half <= fall.widthM * FALL_LOOK.maxHalf + 1e-6 && c.half > 1), `waterfall ${fall.id}: as wide as a fall is`);
    assert.ok(fallen.every(c => c.veil >= 0 && c.veil <= 1 && (c.free > 0.5 || c.veil < 0.5)), 'spray hangs about falling water only');
    assert.ok(made.source && made.source.indices.length, `waterfall ${fall.id}: it starts somewhere (a stream's source)`);
    assert.ok(areaShare(triangles(made.source), t => t.ny > 0) > 0.95, 'the source patch faces up');
    // the shader's numbers: across -1..1, how much sheet is left, how far off the rock, how churned (+2: the spray)
    for (const [across, thin, hang, churn] of auxOf(made.surface)) {
      assert.ok(across >= -1 && across <= 1 && thin >= 0 && thin <= 1 && hang >= 0 && hang <= 1 && churn >= 0 && churn <= 3, 'aux in range');
    }
    assertWellFormed(made.rock, 'the cliff\'s rock about it');
    assert.ok(made.splashes.length <= FALL_LOOK.splashes);
    assert.ok(made.cloudM >= FALL_LOOK.cloudM[0] && made.cloudM <= FALL_LOOK.cloudM[1], 'a cloud of spray at its foot');
  }
});

test('a waterfall is a ribbon from the top of its cliff to the fjord that faces the water, with texture coordinates that run down it', () => {
  for (const fall of world.landmarks.waterfall) {
    const made = G.waterfallSurface(fall, groundOf(fall));
    assertWellFormed(made.surface, 'waterfall');
    assert.ok(made.surface.uvs, 'it has uvs');
    assert.ok(made.lip.y > made.foot.y + 40, `waterfall ${fall.id}: lip ${made.lip.y.toFixed(0)} m over foot ${made.foot.y.toFixed(0)} m`);
    const facing = areaShare(triangles(made.surface), t => t.nx * fall.dirX + t.nz * fall.dirZ > -0.05 && t.ny > -0.3);
    assert.ok(facing > 0.9, `waterfall ${fall.id}: ${(facing * 100).toFixed(0)}% of it faces the water`);
    // the ribbon stays just off the rock: never far inside it
    const p = made.surface.positions;
    for (let i = 0; i < p.length; i += 3) {
      assert.ok(p[i + 1] > terrainHeight(fall.x + p[i], fall.z + p[i + 2]) - 6, `waterfall ${fall.id}: a vertex is buried`);
    }
  }
});

test('sea stacks are rock pillars whose sides face outward, with grass on top and a solid for each', () => {
  for (const stacks of world.landmarks.stacks) {
    // the pillars by themselves: an arch is rock too, but it leans over (looked at below)
    const surfaces = G.stacksSurfaces(Object.assign({}, stacks, { arch: null }));
    assertWellFormed(surfaces.rock, 'stacks rock');
    assertWellFormed(surfaces.grass, 'stacks grass');
    const outward = areaShare(triangles(surfaces.rock), t => {
      // the pillar whose side it is: the one whose side is nearest (a giant's side can be nearer a small one's middle)
      let nearest = stacks.pillars[0], best = Infinity;
      for (const pillar of stacks.pillars) {
        const d = Math.hypot(stacks.x + t.cx - pillar.x, stacks.z + t.cz - pillar.z) - pillar.r;
        if (d < best) { best = d; nearest = pillar; }
      }
      const rx = stacks.x + t.cx - nearest.x, rz = stacks.z + t.cz - nearest.z;
      return t.nx * rx + t.nz * rz > -0.01 || t.ny > 0.5;
    });
    assert.ok(outward > 0.9, `stacks ${stacks.id}: ${(outward * 100).toFixed(0)}% faces outward`);
    assert.ok(areaShare(triangles(surfaces.grass), t => t.ny > 0) > 0.97, 'the grass faces up');
    const solids = G.stacksSolids(stacks);
    assert.equal(solids.length, stacks.pillars.length + (stacks.arch ? 5 : 0));
    assert.ok(partTop(solids[0]) > 40, 'the giant is tall');
    // dark and wet at the waterline, paler above
    const p = surfaces.rock.positions, c = surfaces.rock.colors;
    let wet = 0, wetCount = 0, dry = 0, dryCount = 0;
    for (let i = 0; i < p.length; i += 3) {
      if (p[i + 1] > 0 && p[i + 1] < 1) { wet += c[i]; wetCount++; }
      if (p[i + 1] > 6) { dry += c[i]; dryCount++; }
    }
    assert.ok(wetCount > 0 && dryCount > 0 && wet / wetCount < dry / dryCount * 0.5, 'a dark band at the waterline');
    if (!stacks.arch) continue;
    const withArch = G.stacksSurfaces(stacks);
    assertWellFormed(withArch.rock, 'stacks with an arch');
    assert.ok(withArch.rock.indices.length > surfaces.rock.indices.length, 'the arch adds rock');
    // the arch's rock faces away from the line through its span, like a tube bent over
    const a = stacks.arch, mx = (a.x + a.x1) / 2 - stacks.x, mz = (a.z + a.z1) / 2 - stacks.z;
    const archFaces = triangles({ positions: withArch.rock.positions, indices: withArch.rock.indices.slice(surfaces.rock.indices.length) });
    const overTop = areaShare(archFaces.filter(t => t.cy > a.h * 0.8), t => t.ny > 0 || Math.abs(t.ny) < 0.6);
    assert.ok(overTop > 0.6, `stacks ${stacks.id}: the top of the arch faces up or sideways (${(overTop * 100).toFixed(0)}%)`);
    assert.ok(Math.hypot(mx, mz) < 200, 'the arch is beside the group');
  }
});

test('a hot spring is pools that face up, with a place for the steam over each', () => {
  for (const spring of world.landmarks.hotspring) {
    const made = G.hotSpringSurface(spring, groundOf(spring));
    assertWellFormed(made.water, 'hot spring water');
    assertWellFormed(made.mineral, 'hot spring terraces');
    assert.ok(areaShare(triangles(made.water), t => t.ny > 0.99) > 0.99, `hot spring ${spring.id}: its water is level`);
    assert.ok(areaShare(triangles(made.mineral), t => t.ny > 0) > 0.95, `hot spring ${spring.id}: its terraces face up`);
    // three to five pools, the top one the biggest, none under the ground
    assert.ok(made.steam.length >= 3 && made.steam.length <= 5, `${made.steam.length} pools`);
    const ground = groundOf(spring);
    for (const pool of made.steam) {
      assert.ok(pool.r <= made.steam[0].r);
      assert.ok(pool.y > ground(pool.x, pool.z), `hot spring ${spring.id}: a pool lies under the ground`);
    }
    for (const p of made.steam) assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z));
  }
});

test('a lighthouse is a tower with a lamp on top, solid, and simpler from afar', () => {
  for (const light of world.landmarks.lighthouse) {
    const near = G.layoutLandmarkLighthouse(light, groundOf(light), true);
    const far = G.layoutLandmarkLighthouse(light, groundOf(light), false);
    assert.equal(near.beacons.length, 1);
    const beacon = near.beacons[0];
    assert.ok(beacon.y > light.groundHigh + light.heightM - 4, `lamp at ${beacon.y.toFixed(1)} m on a ${light.heightM} m tower on ground at ${light.groundHigh.toFixed(1)} m`);
    assert.ok(near.solids.length >= 1, 'solid');
    const top = Math.max(...near.solids.map(partTop));
    assert.ok(top > light.groundHigh + light.heightM * 0.8, 'the solid is as tall as the tower');
    const count = layout => layout.timber.length + layout.shell.length + layout.roof.length + layout.glass.length;
    assert.ok(count(far) <= count(near), 'the far model has no more parts');
    assert.equal(far.beacons.length, 1, 'the far model keeps its light');
  }
});

test('a wreck and a cannery are built things with solids, standing at the shore', () => {
  for (const wreck of world.landmarks.wreck) {
    const layout = G.layoutWreck(wreck, shoreGround(wreck.waterAngle, wreck.x, wreck.z), true);
    assert.ok(layout.shell.length + layout.timber.length > 20, 'a hull');
    assert.ok(layout.solids.length >= 1);
  }
  for (const cannery of world.landmarks.cannery) {
    const layout = G.layoutCannery(cannery, shoreGround(cannery.waterAngle, cannery.shoreX, cannery.shoreZ), true);
    assert.ok(layout.shell.length + layout.timber.length > 20, 'a building');
    assert.ok(layout.solids.some(part => part.kind === 'post'), 'it stands on piles');
    assert.ok(Math.max(...layout.solids.map(partTop)) > cannery.floorM + 3, 'walls above the floor');
  }
});

test('the solids of every landmark are ones the dock collision can use', () => {
  const cfg = G.defaultDockContactConfig();
  const layouts = [];
  for (const light of world.landmarks.lighthouse) layouts.push(G.layoutLandmarkLighthouse(light, groundOf(light), true).solids);
  for (const wreck of world.landmarks.wreck) layouts.push(G.layoutWreck(wreck, shoreGround(wreck.waterAngle, wreck.x, wreck.z), true).solids);
  for (const stacks of world.landmarks.stacks) layouts.push(G.stacksSolids(stacks));
  for (const solids of layouts) {
    for (const part of solids) {
      const made = G.dockSolids({ timber: [part] }, cfg);
      assert.equal(made.length, 1);
      const bounds = G.dockSolidsBounds(made);
      assert.ok(Number.isFinite(bounds.x) && Number.isFinite(bounds.z) && bounds.r > 0, 'a solid with a size');
    }
  }
});

/* ---------- settlements ---------- */

function settlementOf(site, detail) {
  const ground = shoreGround(site.waterAngle, site.x, site.z);
  return G.layoutSettlement(site, cabins.rule, { ground, headZ0: 20, seed: 7, detail });
}

test('a village is houses on its lots, a church among them, boats at the dock: every building solid', () => {
  for (const village of world.sites.village) {
    const layout = settlementOf(village, true);
    assert.ok(layout.solids.length >= village.lots.length, `village ${village.id}: ${layout.solids.length} solids for ${village.lots.length} lots`);
    assert.ok(layout.shell.length >= village.lots.length * 8, 'walls and a roof on every house');
    assert.ok(layout.glass.length > 0, 'windows');
    const far = settlementOf(village, false);
    assert.equal(far.glass.length, 0, 'no windows from afar');
    assert.ok(far.shell.length < layout.shell.length);
  }
});

test('a village has boathouses at the water\'s edge, clear of the dock head and of the trees', () => {
  let any = 0;
  for (const village of world.sites.village) {
    const ground = shoreGround(village.waterAngle, village.x, village.z);
    const layout = G.createStructureLayout(), headZ0 = 30;
    const count = G.addBoathouses(layout, G.settlementLots(village), { ground, headZ0, seed: 7, detail: true });
    any += count;
    assert.ok(count <= SETTLEMENT_LOOK.boathousesMax);
    for (const solid of layout.solids) {
      const x = (solid.x0 + solid.x1) / 2, z = (solid.z0 + solid.z1) / 2;
      assert.ok(Math.abs(x) >= SETTLEMENT_LOOK.boathouseFirstM - 0.01, `village ${village.id}: a boathouse ${x.toFixed(0)} m from the pier`);
      assert.ok(solid.z1 <= headZ0 - SETTLEMENT_LOOK.boathouseClearOfHeadM + 0.01, 'shoreward of the dock head');
      assert.ok(Math.abs(ground(x, z)) < 1.5, `village ${village.id}: a boathouse ${ground(x, z).toFixed(1)} m from the waterline`);
      // no tree where it stands
      const wx = village.x + x * Math.sin(village.waterAngle) + z * Math.cos(village.waterAngle);
      const wz = village.z - x * Math.cos(village.waterAngle) + z * Math.sin(village.waterAngle);
      assert.equal(cabins.keepsClearOfSite(village, wx, wz, 1), false, `village ${village.id}: trees may stand in a boathouse`);
    }
  }
  assert.ok(any >= world.sites.village.length, `${any} boathouses in ${world.sites.village.length} villages`);
});

test('a lighthouse station has a tower with a light; a camp and a research station have their own things', () => {
  for (const station of world.sites.lighthouse) {
    const layout = settlementOf(station, true);
    assert.equal(layout.beacons.length, 1);
    assert.ok(Math.max(...layout.solids.map(partTop)) > 15, 'a tower');
  }
  for (const camp of world.sites.logging) assert.ok(settlementOf(camp, true).shell.length > 50, 'logs and sheds');
  for (const station of world.sites.research) assert.ok(settlementOf(station, true).solids.length >= 1, 'huts');
});

test('buildings stand on their lots: no solid floats above its ground or is buried in it', () => {
  for (const kind of ['village', 'lighthouse', 'logging', 'research']) {
    for (const site of world.sites[kind]) {
      const ground = shoreGround(site.waterAngle, site.x, site.z);
      for (const part of settlementOf(site, true).solids) {
        if (part.kind !== 'box') continue;
        const x = (part.x0 + part.x1) / 2, z = (part.z0 + part.z1) / 2;
        if (ground(x, z) < 0) continue; // a boat or a raft on the water
        assert.ok(part.y0 <= ground(x, z) + 1.5, `${kind} ${site.id}: a building floats ${(part.y0 - ground(x, z)).toFixed(1)} m up`);
        assert.ok(part.y1 >= ground(x, z) + 0.4, `${kind} ${site.id}: a building is buried`);
      }
    }
  }
});

test('an anchored boat is a hull at the water with the berth side clear above the gunwale', () => {
  const rule = cabins.rule;
  for (const boat of world.sites.boat) {
    const layout = G.layoutSettlement(boat, rule, { ground: () => -10, headZ0: 0, seed: 3, detail: true });
    assert.ok(layout.shell.length > 50, 'a hull and a wheelhouse');
    assert.ok(layout.solids.length >= 1);
    // the aircraft's wing passes 3.3 m above the water over the hull's seaward side: nothing solid stands that high
    // there (model space: +z is out to the water, the berth 7.5 m from the hull's middle; the wing reaches 7.3 m)
    const WING_Y = 3.28, WING_REACH_Z = 0.2;
    for (const part of layout.solids) {
      if (part.kind !== 'box') continue;
      // the aircraft lies along the hull beside its middle; the wing is 1.6 m wide there, with room to drift
      if (part.z1 > WING_REACH_Z && part.x0 < 3.5 && part.x1 > -3.5) {
        assert.ok(part.y1 < WING_Y - 0.3, `boat ${boat.id}: a solid ${part.y1.toFixed(2)} m high under the wing (z ${part.z0.toFixed(1)}..${part.z1.toFixed(1)})`);
      }
    }
  }
});
