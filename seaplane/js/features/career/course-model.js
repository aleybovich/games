// The course: a dock the pilot picked on the nav map to fly to while no job is aboard ("Navigate here"; PLAN 73). It is
// the navigation target in green until the aircraft comes to that dock's berth, a job is taken, or the pilot stops it.
// Kept in the journey (work.course), so it is saved and goes back with a rewind. Pure.
import { BERTH_RADIUS_M } from './config.js';

const NAVIGATE = 'Navigate here';
const STOP = 'Stop navigating';
const NOTE_JOB = 'Deliver your job or hand it back first.';
const NOTE_HERE = 'You are here.';

/** The course to a dock ({ id, name, x, z }), or from a save: frozen (a value: state-versions-model.js), or null. */
export function restoreCourse(dock) {
  if (!dock || typeof dock !== 'object' || typeof dock.id !== 'string') return null;
  if (!Number.isFinite(dock.x) || !Number.isFinite(dock.z)) return null;
  return Object.freeze({ id: dock.id, name: String(dock.name || ''), x: dock.x, z: dock.z });
}

/** Does this course lead to `dock`? */
export function courseAt(course, dock) {
  return !!course && !!dock && course.id === dock.id;
}

/**
 * The course as the navigation target: { id, x, y, z, label, kind: 'picked' } (the green mark), or null within
 * BERTH_RADIUS_M of its berth (there already: it ends once the aircraft has come to rest). facts: { x, z, course }.
 */
export function courseTarget(facts) {
  const { x, z, course } = facts;
  if (!course || Math.hypot(course.x - x, course.z - z) <= BERTH_RADIUS_M) return null;
  return { id: course.id, x: course.x, y: 0, z: course.z, label: course.name, kind: 'picked' };
}

/**
 * What the map offers for the dock `id` the pilot tapped: { act: 'go' | 'stop', label } or { note } with no button.
 * facts: { job (or null), course (or null), dockId: the dock whose berth the aircraft sits at (or null) }.
 */
export function courseOffer(id, facts) {
  if (facts.job) return { note: NOTE_JOB };
  if (facts.course && facts.course.id === id) return { act: 'stop', label: STOP };
  if (facts.dockId === id) return { note: NOTE_HERE };
  return { act: 'go', label: NAVIGATE };
}
