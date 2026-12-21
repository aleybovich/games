// The routes by aircraft type (js/features/traffic/ferry-types-model.js): each type's table file and saved routes, and
// a type's planner: the Sea Eagle flies neither to nor from a dock with no mooring spot off its berth.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mooringSpot } from '../../../js/features/traffic/ferry-docks-model.js';
import {
  createTypePlanner, dockTakesType, restoreTypeRoutes, saveTypeRoutes, tableFileOf,
} from '../../../js/features/traffic/ferry-types-model.js';
import { typeConfig } from '../../../js/features/traffic/type-config.js';

test('each type has a table file of its own; the Beaver\'s is the one it always had', () => {
  assert.equal(tableFileOf('beaver'), 'ferry-routes.json');
  assert.equal(tableFileOf('seaeagle'), 'ferry-routes-seaeagle.json');
});

test('the routes worked out in the background are saved by type, each for its own table\'s version', () => {
  const beaver = new Map([['a>b', 12.3], ['b>a', null]]);
  const eagle = new Map([['a>b', 13.1]]);
  let saved = saveTypeRoutes(null, 'beaver', beaver, 'v-beaver');
  assert.deepEqual(Object.keys(saved).sort(), ['routes', 'v', 'version'], 'the Beaver alone: as before types');
  saved = saveTypeRoutes(saved, 'seaeagle', eagle, 'v-eagle');
  assert.deepEqual([...restoreTypeRoutes(saved, 'beaver', 'v-beaver')], [...beaver]);
  assert.deepEqual([...restoreTypeRoutes(saved, 'seaeagle', 'v-eagle')], [...eagle]);
  assert.equal(restoreTypeRoutes(saved, 'seaeagle', 'v-other').size, 0, 'another version of its table: none');
  assert.equal(restoreTypeRoutes(saved, 'seaeagle', 'v-beaver').size, 0, 'not by the Beaver\'s version');
  const again = saveTypeRoutes(saved, 'beaver', new Map([['c>d', 4]]), 'v-beaver-2');
  assert.deepEqual([...restoreTypeRoutes(again, 'beaver', 'v-beaver-2')], [['c>d', 4]]);
  assert.deepEqual([...restoreTypeRoutes(again, 'seaeagle', 'v-eagle')], [...eagle], 'the other type\'s routes are kept');
  const eagleFirst = saveTypeRoutes(null, 'seaeagle', eagle, 'v-eagle');
  assert.equal(restoreTypeRoutes(eagleFirst, 'beaver', 'v-beaver').size, 0);
  assert.deepEqual([...restoreTypeRoutes(eagleFirst, 'seaeagle', 'v-eagle')], [...eagle]);
  assert.equal(restoreTypeRoutes({ types: 'damaged' }, 'seaeagle', 'v-eagle').size, 0);
});

/** A dock at the head of a narrow inlet: water only in a lane 30 m wide out along +x, so no mooring spot beside it. */
const INLET = { id: 'inlet', berthX: 0, berthZ: 0, berthHeadingDeg: 90, approachX: 300, approachZ: 0, approachHeadingDeg: 270, runwayHeadingDeg: 90 };
const inlet = (x, z) => (Math.abs(z) < 15 && x > -5 ? -10 : 8);
const OPEN = { id: 'open', berthX: 0, berthZ: 5000, berthHeadingDeg: 90, approachX: 300, approachZ: 5000, approachHeadingDeg: 270, runwayHeadingDeg: 90 };

test('a dock with no mooring spot off its berth takes the Beaver (at the berth, as ever) and no other type', () => {
  assert.equal(mooringSpot(inlet, INLET, typeConfig('seaeagle')).atBerth, true);
  assert.equal(dockTakesType(inlet, INLET, 'seaeagle'), false);
  assert.equal(dockTakesType(inlet, INLET, 'beaver'), true);
  assert.equal(dockTakesType(inlet, INLET, 'otter'), true, 'a type not known is the Beaver');
  assert.equal(dockTakesType(() => -10, OPEN, 'seaeagle'), true);
  assert.equal(mooringSpot(() => -10, OPEN, typeConfig('seaeagle')).atBerth, false);
});

test('a type\'s planner: no flight and no route to or from a dock that does not take the type, the same every time', () => {
  const sea = (x, z) => (z > 2000 ? -10 : inlet(x, z));
  const planner = createTypePlanner(sea, 'seaeagle');
  const moored = { kind: 'moored', waitS: 0 };
  for (let i = 0; i < 2; i++) {
    assert.equal(planner.route(INLET, OPEN), null);
    assert.equal(planner.route(OPEN, INLET), null);
    assert.equal(planner.plan(INLET, OPEN, moored, { x: 0, z: 0 }), null);
    assert.equal(planner.plan(OPEN, INLET, moored, { x: 0, z: 0 }), null);
  }
  const beaver = createTypePlanner(sea, 'beaver');
  assert.equal(typeof beaver.plan, 'function');
  assert.equal(typeof beaver.route, 'function');
});

test('over open water the Sea Eagle\'s planner plans a ferry with the Sea Eagle\'s numbers', () => {
  const far = Object.assign({}, OPEN, { id: 'far', berthZ: 12000, approachZ: 12000 });
  const planner = createTypePlanner(() => -10, 'seaeagle');
  const beaver = createTypePlanner(() => -10, 'beaver');
  const route = planner.route(OPEN, far);
  const other = beaver.route(OPEN, far);
  assert.ok(route && route.km > 0 && other && other.km > 0);
  const plan = planner.plan(OPEN, far, { kind: 'moored', waitS: 0 }, { x: 0, z: 0 });
  assert.ok(plan && plan.kind === 'ferry');
  assert.notDeepEqual(route.path, other.path, 'wider turns: another way');
});
