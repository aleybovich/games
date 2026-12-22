// Events on a work flight (events-model.js) wired to the sim: the flight legs and their one roll, a distress call
// heard in flight (the radio card: take it or pass), a distress call that waits at the next dock as a paid job, a
// rough engine and a fuel leak (started through the 'aircraft' service). The Events setting (Off / Rare / Normal)
// rules all of them. Wiring only: a call's survivors are rescue-wiring.js, the mechanic mechanic-wiring.js.
import {
  CALL_OFFER_S, CALL_PASS_KEY, CALL_TAKE_KEY, EVENTS_DEFAULT, EVENTS_NORMAL, EVENTS_OFF, EVENTS_RARE, EVENTS_SETTING_ID, EVENTS_SETTING_LABEL,
  EVENT_SALT, LEG_AIRBORNE_S, RESCUE_BOAT_FAR_M, RESCUE_DECK_SHARE, RESCUE_DROP_MAX_M, RESCUE_MAX_M, RESCUE_MIN_M,
} from './config.js';
import { beginLeg, eventDue } from './events-model.js';
import { bearingText } from './objective-model.js';
import { createRadioCard } from './radio-view.js';
import { mixSeed, seededRandom } from './rand-model.js';
import { activeRun, deckInReach, planRun, runStop, runText } from './rescue-model.js';

const RADIO_SLOT = 'left';
const RADIO_ID = 'career-radio';
const SETTING_OPTIONS = [
  { value: EVENTS_OFF, label: 'Off' },
  { value: EVENTS_RARE, label: 'Rare' },
  { value: EVENTS_NORMAL, label: 'Normal' },
];
const FULL_CIRCLE = Math.PI * 2;

/**
 * journey, docks, rescue, ui: journey-wiring.js, dock-wiring.js, rescue-wiring.js, work-ui-wiring.js.
 * -> { update(dt), arrive(dock), hide() }. update(): one frame of the work flight; arrive(dock): the aircraft has
 * reached a berth (after journey.arrive).
 */
export function createEvents(sim, journey, docks, rescue, ui) {
  const work = journey.work;
  const plane = sim.plane;
  const setting = sim.ui.addSetting({ id: EVENTS_SETTING_ID, label: EVENTS_SETTING_LABEL, options: SETTING_OPTIONS, default: EVENTS_DEFAULT });
  const radio = createRadioCard({ take, pass, drop: pass }, { take: 'Y', pass: 'N' });
  const radioState = { text: '', offer: false, leftS: 0, canDrop: false };
  let radioWidget = null;
  /** The pilot tapped the card away (outside its buttons): it stays hidden for this call in this state. Y and N
   * still answer an offer, and an offer nobody answers passes after CALL_OFFER_S, as it always did. */
  const tappedAway = { call: null, offer: false };
  let airborneS = 0;
  /** A call is being planned (the docks around are looked up). */
  let planning = false;
  /** Counts the rewinds: a call planned before one belongs to a flight that did not happen. */
  let rewinds = 0;

  const missions = () => sim.service('missions');
  const aircraft = () => sim.service('aircraft');

  /* ---- planning a run ---- */

  /** A skiff adrift on open water some way from `from`, or null where the water offers no place. */
  function boatNear(from, rand) {
    const angle = rand() * FULL_CIRCLE;
    const far = RESCUE_MIN_M + rand() * (RESCUE_BOAT_FAR_M - RESCUE_MIN_M);
    const spot = missions().planPickup({ x: from.x + Math.sin(angle) * far, z: from.z + Math.cos(angle) * far }, rand);
    return spot ? { kind: 'boat', x: spot.x, z: spot.z } : null;
  }

  /**
   * Promise of a rescue run near `from` ({ x, z }), or null: people on a cabin's dock or in a skiff adrift, and the
   * dock they are brought to. notIds: docks nobody is stranded at (the one the aircraft is at, the job's).
   */
  function planNear(from, notIds) {
    if (!missions()) return Promise.resolve(null);
    const rand = seededRandom(mixSeed(work.seed, work.legs, EVENT_SALT, Math.round(from.x), Math.round(from.z)));
    return docks.around(from.x, from.z, RESCUE_MAX_M + RESCUE_DROP_MAX_M).then(list => {
      const wantDeck = rand() < RESCUE_DECK_SHARE;
      const at = (wantDeck && deckInReach(list, from, notIds, rand)) || boatNear(from, rand) || deckInReach(list, from, notIds, rand);
      return at ? planRun(at, list, rand) : null;
    });
  }

  function notIds() {
    const ids = [];
    if (work.job) ids.push(work.job.dest.id, work.job.origin.id);
    const dock = docks.current();
    if (dock) ids.push(dock.id);
    return ids;
  }

  /* ---- a call heard in flight ---- */

  function offer(run) {
    if (!run || work.call || plane.crashed || !journey.working()) return;
    const stop = runStop(run);
    work.call = { state: 'offer', leftS: CALL_OFFER_S, text: 'Mayday: ' + runText(run) + ', ' + bearingText(plane.pos.x, plane.pos.z, stop), run };
    sim.emit('career:call', { state: 'offer', count: run.count, kind: run.at.kind });
  }

  function hearCall() {
    if (planning) return;
    planning = true;
    const asked = rewinds;
    planNear({ x: plane.pos.x, z: plane.pos.z }, notIds()).then(run => {
      if (asked !== rewinds) return;
      planning = false;
      offer(run);
    });
  }

  function take() {
    const call = work.call;
    if (!call || call.state !== 'offer') return;
    call.state = 'taken';
    journey.saveHere();
    sim.ui.toast('Rescue taken: the red marker shows the way. No pay, but they need you');
    sim.emit('career:call', { state: 'taken', count: call.run.count, kind: call.run.at.kind });
  }

  /** The call is not flown: passed, run out, or handed on after it was taken (never with the survivors aboard). */
  function pass() {
    const call = work.call;
    if (!call || call.run.aboard) return;
    const taken = call.state === 'taken';
    work.call = null;
    if (taken) journey.saveHere();
    sim.ui.toast(taken ? 'Call handed on: another crew will go' : 'Another aircraft takes the call');
    sim.emit('career:call', { state: 'passed' });
  }

  function followOffer(dt) {
    const call = work.call;
    if (!call || call.state !== 'offer') return;
    call.leftS -= dt;
    if (call.leftS <= 0) pass();
  }

  function onKey(event) {
    const call = work.call;
    if (!call || call.state !== 'offer' || sim.mode() !== 'fly' || !journey.working() || event.repeat) return;
    if (event.code === CALL_TAKE_KEY) take();
    if (event.code === CALL_PASS_KEY) pass();
  }

  function removeRadio() {
    if (radioWidget) radioWidget.remove();
    radioWidget = null;
    radio.hide();
  }

  function tapAway() {
    tappedAway.call = work.call;
    tappedAway.offer = radioState.offer;
    removeRadio();
  }

  function showRadio() {
    const call = work.call;
    const offer = !!call && call.state === 'offer';
    if (!call || (tappedAway.call === call && tappedAway.offer === offer)) {
      removeRadio();
      return;
    }
    radioState.offer = offer;
    radioState.text = radioState.offer ? call.text : rescue.status();
    radioState.leftS = call.leftS;
    radioState.canDrop = !call.run.aboard && !rescue.busy();
    radio.show(radioState);
    if (!radioWidget) radioWidget = sim.ui.addHudWidget({ id: RADIO_ID, slot: RADIO_SLOT, element: radio.element });
  }

  /* ---- a call that waits at a dock ---- */

  /** The call of this leg reaches the dock the aircraft has come to: a paid rescue on its board. */
  function arrive(dock) {
    const event = work.event;
    if (!event || event.kind !== 'dockCall' || event.dockId) return;
    planNear(dock, [dock.id]).then(run => {
      if (work.event !== event) return;
      if (!run) {
        work.event = null;
        return;
      }
      event.dockId = dock.id;
      event.run = run;
      journey.saveHere();
      sim.ui.toast('Distress call: ' + runText(run) + '. A paid rescue is on the board');
      ui.refresh();
    });
  }

  /* ---- legs and their events ---- */

  /** Nothing new happens while something is going on: a call taken, a rescue job, trouble with the aircraft. */
  function busy() {
    const service = aircraft();
    return !!work.call || !!activeRun(work) || (!!service && !!service.trouble());
  }

  function followLeg(dt) {
    if (work.legOpen) return;
    airborneS = plane.onWater ? 0 : airborneS + dt;
    if (airborneS < LEG_AIRBORNE_S) return;
    airborneS = 0;
    beginLeg(work, busy() ? EVENTS_OFF : setting.get(), { fuelReal: journey.fuelReal() });
  }

  function happen(event) {
    const service = aircraft();
    if (event.kind === 'call') hearCall();
    else if (service && !busy()) service.startTrouble(event.kind, event.roll);
  }

  function update(dt) {
    if (plane.crashed) return;
    followLeg(dt);
    if (!plane.onWater && eventDue(work.event, dt)) happen(work.event);
    followOffer(dt);
    showRadio();
  }

  function hide() {
    removeRadio();
    airborneS = 0;
  }

  /**
   * The flight and the journey went back in time: the leg, its event and a call are those of that moment (journey-
   * wiring.js), so an event that came since comes again at its time; nothing asked for since is waited for.
   */
  function onRewind() {
    rewinds++;
    planning = false;
    airborneS = 0;
  }

  sim.on('rewind', onRewind);
  sim.ui.tapToClose(radio.element, tapAway);
  window.addEventListener('keydown', onKey);

  return { update, arrive, hide };
}
