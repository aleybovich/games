// Work mode W1: answers for the career service and the words of a discovery (js/features/career/query-model.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { cabinName } from '../../js/features/career/names-model.js';
import {
  compassPoint, describeCabin, discoveryReport, nearestRecord, ordinal, whereFromHome,
} from '../../js/features/career/query-model.js';

const HOME = { x: 0, z: 0 };
const CABIN = { id: '1,-1', cx: 1, cz: -1, x: 1400, z: -400, berthX: 1450, berthZ: -380 };

test('a described cabin is a copy of the record with its name and discovery', () => {
  const site = { discovered: true, discoveredAt: 1234 };
  const described = describeCabin(CABIN, site, 250);
  assert.equal(described.name, cabinName('1,-1'));
  assert.equal(described.discovered, true);
  assert.equal(described.discoveredAt, 1234);
  assert.equal(described.distanceM, 250);
  assert.equal(described.berthX, CABIN.berthX);
  assert.notEqual(described, CABIN, 'a copy');
  assert.equal(CABIN.name, undefined, 'the record is untouched');
  assert.equal(describeCabin(CABIN, { discovered: false, tier: 1 }).discovered, false, 'a site saved but not found');
  const unknown = describeCabin(CABIN, undefined);
  assert.equal(unknown.discovered, false);
  assert.equal(unknown.discoveredAt, null);
  assert.equal('distanceM' in unknown, false);
});

test('the nearest record and its distance', () => {
  const records = [{ x: 0, z: 1000 }, { x: 300, z: 400 }, { x: -2000, z: 0 }];
  assert.deepEqual(nearestRecord(records, 0, 0), { record: records[1], distanceM: 500 });
  assert.deepEqual(nearestRecord(new Map([['a', records[2]]]).values(), -1990, 0), { record: records[2], distanceM: 10 });
  assert.equal(nearestRecord([], 0, 0), null);
});

test('compass points on the world axes (north is -z)', () => {
  assert.equal(compassPoint(0, 0, 0, -100), 'N');
  assert.equal(compassPoint(0, 0, 100, -100), 'NE');
  assert.equal(compassPoint(0, 0, 100, 0), 'E');
  assert.equal(compassPoint(0, 0, 0, 100), 'S');
  assert.equal(compassPoint(0, 0, -100, 10), 'W');
  assert.equal(compassPoint(0, 0, -100, -90), 'NW');
});

test('ordinals', () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 101, 111].map(ordinal),
    ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '101st', '111th']);
});

test('the words of a discovery: banner and logbook', () => {
  const name = cabinName(CABIN);
  assert.equal(whereFromHome(CABIN, HOME), '1.5 km E of home');
  assert.equal(whereFromHome({ x: 10, z: 10 }, HOME), 'at home');
  const report = discoveryReport(CABIN, 3, HOME);
  assert.deepEqual(report.banner, { title: name, text: 'Cabin found · the 3rd on your map' });
  assert.deepEqual(report.log, { title: 'Cabin found · ' + name, detail: '1.5 km E of home · the 3rd cabin found' });
});
