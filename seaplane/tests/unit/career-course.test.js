// "Navigate here" (js/features/career/course-model.js and its part in the journey, the objective and the target).
import test from 'node:test';
import assert from 'node:assert/strict';
import { courseAt, courseOffer, courseTarget, restoreCourse } from '../../js/features/career/course-model.js';
import { dockTargetFor, objectiveFor } from '../../js/features/career/objective-model.js';
import { acceptJob, arriveAt, createWork, restoreWork, setCourse } from '../../js/features/career/work-model.js';

const DOCK = { id: '1,-1', name: 'Heron Arm', x: 0, z: -8000, headingDeg: 40, deck: {} };
const OTHER = { id: '2,0', name: 'Lindvik Harbour', x: 900, z: 0 };
const COURSE = { id: '1,-1', name: 'Heron Arm', x: 0, z: -8000 };
const JOB = { id: 'home/0/0' };

test('a course is the dock and nothing more, frozen; a damaged one is none', () => {
  assert.deepEqual(restoreCourse(DOCK), COURSE);
  assert.ok(Object.isFrozen(restoreCourse(DOCK)));
  for (const bad of [null, undefined, 'x', {}, { id: 3, x: 0, z: 0 }, { id: 'a', x: null, z: 0 }]) assert.equal(restoreCourse(bad), null);
});

test('with no job the pilot sets it, changes it and stops it; with one aboard it cannot be set', () => {
  const work = createWork();
  assert.equal(work.course, null);
  assert.equal(setCourse(work, DOCK), true);
  setCourse(work, OTHER);
  assert.equal(work.course.id, '2,0');
  assert.equal(setCourse(work, null), true);
  assert.equal(work.course, null);
  work.job = JOB;
  assert.equal(setCourse(work, DOCK), false);
  assert.equal(work.course, null);
});

test('it ends at its own dock, not at another, and when a job is taken', () => {
  const work = createWork();
  setCourse(work, DOCK);
  arriveAt(work, OTHER, 0);
  assert.ok(courseAt(work.course, DOCK));
  arriveAt(work, DOCK, 0);
  assert.equal(work.course, null);
  setCourse(work, DOCK);
  acceptJob(work, JOB);
  assert.equal(work.course, null);
});

test('it is saved with the journey; an older save has none', () => {
  const work = createWork();
  setCourse(work, DOCK);
  assert.deepEqual(restoreWork(JSON.parse(JSON.stringify(work))).course, COURSE);
  const old = JSON.parse(JSON.stringify(work));
  delete old.course;
  assert.equal(restoreWork(old).course, null);
});

test('the green target: its dock instead of the nearest, also at another berth; none with a job or there already', () => {
  const facts = { x: 0, z: 0, job: null, dock: null, nearestDock: OTHER, course: COURSE };
  const target = { id: '1,-1', x: 0, y: 0, z: -8000, label: 'Heron Arm', kind: 'picked' };
  assert.deepEqual(dockTargetFor(facts), target);
  assert.deepEqual(dockTargetFor({ ...facts, dock: OTHER }), target);
  assert.equal(dockTargetFor({ ...facts, job: JOB }), null);
  assert.equal(dockTargetFor({ ...facts, z: -7990 }), null, 'no yellow one in its place either');
  assert.equal(courseTarget({ x: 0, z: 0, course: null }), null);
  assert.equal(dockTargetFor({ ...facts, course: null }).kind, undefined, 'the nearest dock stays yellow');
});

test('the objective: the way there, then how to come in; at a berth the board comes first', () => {
  const facts = { x: 0, z: 0, job: null, dock: null, nearestDock: OTHER, course: COURSE };
  assert.deepEqual(objectiveFor(facts), { title: 'Heron Arm', text: '8.0 km N · follow the green mark.', progress: null });
  assert.equal(objectiveFor({ ...facts, z: -7000 }).text, '1.0 km N · land and taxi up to the berth.');
  assert.match(objectiveFor({ ...facts, dock: OTHER }).text, /BOARD/);
});

test('what the map offers for a dock: go, stop, or why not', () => {
  const facts = { job: null, course: null, dockId: null };
  assert.deepEqual(courseOffer('a', facts), { act: 'go', label: 'Navigate here' });
  assert.equal(courseOffer('a', { ...facts, course: { id: 'b' } }).act, 'go', 'another dock: change to it');
  assert.equal(courseOffer('a', { ...facts, course: { id: 'a' } }).act, 'stop');
  assert.match(courseOffer('a', { ...facts, dockId: 'a' }).note, /here/);
  assert.match(courseOffer('a', { ...facts, job: JOB }).note, /job/);
});
