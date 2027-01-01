// "Navigate here": the docks on the nav map can be tapped in the work game (sim.map.addPlaces, ARCHITECTURE 4.9), and with
// no job aboard the one picked becomes the course (course-model.js). The task makes the course the navigation target in
// green (work-task.js). Wiring only.
import { courseOffer } from './course-model.js';
import { dockOfCabin } from './dock-wiring.js';
import { cabinName } from './names-model.js';

/** journey, docks, discovery: journey-wiring.js, dock-wiring.js, discovery-wiring.js. */
export function installCourse(sim, journey, docks, discovery) {
  const work = journey.work;

  /** A place on the map: where the map draws the dock's mark, and the dock itself. */
  function placeOfCabin(record) {
    return { id: record.id, name: cabinName(record), x: record.x, z: record.z, dock: dockOfCabin(record) };
  }

  /** Every dock the map shows: home, the cabins found, and those near enough to be drawn with a "?". */
  function list() {
    if (!journey.working()) return [];
    const home = docks.home;
    const places = discovery.onMap().map(placeOfCabin);
    places.push({ id: home.id, name: home.name, x: home.x, z: home.z, dock: home });
    return places;
  }

  const go = { closesMap: true, run: place => journey.flyTo(place.dock) };
  const stop = { closesMap: false, run: () => journey.flyTo(null) };

  function offer(place) {
    if (!journey.working()) return null;
    const dock = docks.current();
    const now = courseOffer(place.id, { job: work.job, course: work.course, dockId: dock ? dock.id : null });
    if (now.note) return now;
    return Object.assign({ label: now.label }, now.act === 'stop' ? stop : go);
  }

  sim.map.addPlaces({ list, offer });
}
