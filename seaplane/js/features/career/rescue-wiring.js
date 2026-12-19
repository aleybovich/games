// The rescue run under way (rescue-model.js activeRun) wired to the journey: a call taken in flight, or the rescue
// job in the slot. The survivors come aboard (their weight goes on) and are put ashore; then a paid job is paid, and
// an unpaid call gets its thanks and its line in the logbook. A call's place is the second, red mark of the HUD and
// the map (the work job keeps the navigation target). Wiring only: the people are survivors-wiring.js.
import { RESCUE_LOG_TYPE, RESCUE_MARK_COLOR, RESCUE_MARK_NEAR_M, THANKS_TOAST_S } from './config.js';
import { activeRun, runGoods, runLogText, runStop, runText } from './rescue-model.js';
import { drawStops } from './skill-view.js';
import { RUN_EVENT, createSurvivors } from './survivors-wiring.js';

/**
 * journey: journey-wiring.js. -> { update(timeS) -> true when the run moved on (aboard, ashore), words(), busy(), drawing(),
 * transfer(), complete() (the survivors', for the Complete note: survivors-wiring.js), status(), mark(), hide() }. words(): what the survivors ask of the pilot now; status(): the one line about a call
 * taken ('' without); mark(): the next stop of a call taken, for the HUD's second mark ({ x, z, label, kind }), or null.
 */
export function createRescue(sim, journey) {
  const work = journey.work;
  const people = createSurvivors(sim);
  /** The call's stop, drawn on the map by a layer that is always there (empty without a call). */
  const stops = [];
  const markAt = { x: 0, z: 0, label: '', kind: 'alert' };
  let marked = false;
  sim.map.addLayer(drawStops(stops, RESCUE_MARK_COLOR));

  function log(run) {
    const flightlog = sim.service('flightlog');
    if (flightlog) flightlog.record({ type: RESCUE_LOG_TYPE, title: 'Rescue · ' + run.drop.name, detail: runLogText(run) + ' · voluntary', data: { count: run.count } });
  }

  function aboard(now) {
    journey.equip();
    journey.saveHere();
    sim.ui.toast('Aboard: ' + runGoods(now.run) + '. Now to ' + now.run.drop.name);
  }

  /** A call answered: thanks, a line in the logbook, and nothing on the pay slip. */
  function thank(run) {
    work.call = null;
    journey.equip();
    journey.saveHere();
    log(run);
    sim.ui.toast('“Thank you!” ' + runGoods(run).replace(/^a /, 'The ') + (run.count === 1 ? ' is' : ' are') + ' safe at ' + run.drop.name, THANKS_TOAST_S);
    sim.emit('rescue:done', { count: run.count, paid: false, at: run.drop.id });
  }

  function ashore(now) {
    if (now.paid) journey.finish();
    else thank(now.run);
  }

  /** The red mark and its ring on the map: the next stop of a call taken (a paid job has the navigation target). */
  function showMark(now) {
    stops.length = 0;
    marked = false;
    if (!now || now.paid || now.run.done) return;
    const stop = runStop(now.run);
    // at the place itself the survivors are plain to see: no pin over them and the aircraft
    marked = Math.hypot(stop.x - sim.plane.pos.x, stop.z - sim.plane.pos.z) > RESCUE_MARK_NEAR_M;
    markAt.x = stop.x;
    markAt.z = stop.z;
    markAt.label = stop.label;
    stops.push(markAt);
  }

  function update(timeS) {
    const now = sim.plane.crashed ? null : activeRun(work);
    people.show(now ? now.run : null);
    const event = people.update(timeS);
    if (event === RUN_EVENT.ABOARD) aboard(now);
    if (event === RUN_EVENT.ASHORE) ashore(now);
    showMark(activeRun(work));
    return event !== RUN_EVENT.NONE;
  }

  /** The one line about a call taken: what the survivors ask for, else where they are or go. */
  function status() {
    const now = activeRun(work);
    if (!now || now.paid) return '';
    const asked = people.words();
    if (asked) return asked;
    return now.run.aboard ? runGoods(now.run) + ' aboard: to ' + now.run.drop.name : runText(now.run);
  }

  function hide() {
    people.hide();
    stops.length = 0;
    marked = false;
  }

  return {
    update,
    words: people.words,
    busy: people.busy,
    drawing: people.drawing,
    transfer: people.transfer,
    complete: people.complete,
    status,
    mark: () => (marked ? markAt : null),
    hide,
  };
}
