// The work loop's journey wired to the sim: money, the job in the one slot, the cargo aboard, fuel at
// the berths, landing grades, saving and a crash. Wiring only: the state and its rules are
// work-model.js, the pose pose-model.js, pay pay-model.js, boards board-model.js. Acts only while the
// work task runs, so a lesson never touches the journey (PLAN 1.2).
import {
  CREW_KG,
  HOME_SITE_ID,
  JOB_LOG_TYPE,
  REPAIR_USD,
  SAVE_EVERY_S,
  SURVIVOR_CARGO_LABEL,
  TOW_USD,
  WORK_TASK_ID,
} from './config.js';
import { boardAt } from './board-model.js';
import { km, money, paidText } from './format-model.js';
import { claimJob, isClaimed, releaseJob, unclaimed } from './board-claims-model.js';
import { nextBoardPostS, slotRounds } from './posting-model.js';
import { buy, buyBlock, capacityOf, fitSpecOf, fly, flyBlock, paintBlock, priceOf, showsHangarOnMenu, usePaint } from './hangar-model.js';
import { endLeg } from './events-model.js';
import { cargoText, jobTitle } from './job-model.js';
import { lostRegistrations } from './company-loss-model.js';
import { deliverySlip, fuelCostUsd } from './pay-model.js';
import { capturePose } from './pose-model.js';
import { createOutlook } from './outlook-wiring.js';
import { activeRun, runLoadKg } from './rescue-model.js';
import { loadAboardKg, markTaken } from './passengers-model.js';
import { isAtJobEnd, isDoneByItself, rescueJob, skillScore } from './skill-model.js';
import {
  acceptJob, arriveAt, beginWork, crashOutcome, deliverJob, earn, loseJob, noteCrash, noteLanding, noteRewind, pay, restoreWork,
  setCourse, spend, towOutcome,
} from './work-model.js';
import { createWorldRewind } from './world-rewind-model.js';

const FUEL_REAL = 'real';
const TROUBLE_LEAK = 'leak';
/** Below this a cargo difference is rounding, not cargo. */
const CARGO_EPSILON_KG = 0.5;
const LOST_TEXT = { crash: 'Crashed: the job and its cargo are lost.', dropped: 'Handed back.' };

function copy(value) {
  return value == null ? null : JSON.parse(JSON.stringify(value));
}

/**
 * state: the career's saved object (its `work` part is restored here), save(): writes all of it,
 * docks: dock-wiring.js, discovery: discovery-wiring.js, level(): the Work setting's level
 * ({ payFactor, repairFactor }), skills: skill-wiring.js. Returns the journey's operations for the task, the menu
 * and the service.
 */
export function createJourney(sim, state, save, docks, discovery, level, skills) {
  state.work = restoreWork(state.work);
  const work = state.work;
  const plane = sim.plane;
  const poseFacts = { x: 0, y: 0, z: 0, onWater: true, headingDeg: 0, airspeedMps: 0, throttle: 0, flaps: 0, trim: 0, engineOff: false };
  let sinceSaveS = 0;

  const working = () => sim.activeTaskId() === WORK_TASK_ID;
  const outlook = createOutlook(sim, work, save, working);
  const flyingWork = () => working() && sim.mode() === 'fly' && !plane.crashed;
  const aircraft = () => sim.service('aircraft');
  const fuelReal = () => {
    const service = aircraft();
    return !!service && service.level() === FUEL_REAL;
  };

  /* ---- saving ---- */

  function readPose() {
    poseFacts.x = plane.pos.x;
    poseFacts.y = plane.pos.y;
    poseFacts.z = plane.pos.z;
    poseFacts.onWater = plane.onWater;
    poseFacts.headingDeg = plane.heading;
    poseFacts.airspeedMps = plane.ias;
    poseFacts.throttle = plane.throttle;
    poseFacts.flaps = plane.flaps;
    poseFacts.trim = plane.trim;
    const service = aircraft();
    poseFacts.engineOff = !!service && !service.engine().running;
    return poseFacts;
  }

  /**
   * Remembers where the aircraft is and how the pilot left it (flaps, trim, the engine), its fuel (at Fuel & weight
   * Real) and its trouble, while working and in one piece.
   */
  function capture() {
    if (!working() || plane.crashed) return;
    work.where = capturePose(readPose());
    const service = aircraft();
    if (fuelReal()) work.fuelKg = service.fuel().kg;
    if (service) work.trouble = service.trouble();
  }

  function saveNow() {
    sinceSaveS = 0;
    save();
  }

  /** Saves with the aircraft where it is now (a board visit, a delivery, a pause, every SAVE_EVERY_S of flight). */
  function saveHere() {
    capture();
    saveNow();
  }

  function onFrame(dt) {
    if (!flyingWork() || !(dt > 0)) return;
    sinceSaveS += dt;
    if (sinceSaveS >= SAVE_EVERY_S) saveHere();
  }

  /**
   * The whole journey goes back with a rewind (ARCHITECTURE 4.18, *A rewind takes the whole world back*): the money,
   * the job, the claims, the hangar, the events, Coast Air with its clock, captains and losses. Recorded only while
   * the work game flies; a history of another task holds nothing of it.
   */
  const worldRewind = createWorldRewind(work, working);

  /* ---- money ---- */

  /** Saves and tells after money moved. change: dollars, signed. */
  function moneyMoved(change, reason) {
    saveNow();
    sim.emit('career:money', { money: work.money, change, reason });
  }

  function earnMoney(usd, reason) {
    if (!earn(work, usd)) return false;
    moneyMoved(usd, reason || 'earn');
    return true;
  }

  /** A purchase: only when there is enough. */
  function spendMoney(usd, reason) {
    if (!spend(work, usd)) return false;
    moneyMoved(-usd, reason || 'spend');
    return true;
  }

  /* ---- the aircraft: the pilot alone, the job's cargo, the tank ---- */

  /** What the aircraft carries, and how many jobs a board offers it (the hangar's aircraft and upgrades). */
  function capacity() {
    return capacityOf(work.hangar);
  }

  function cargoAboardKg(service, label) {
    let kg = 0;
    for (const item of service.payload().items) if (item.label === label) kg += item.kg;
    return kg;
  }

  /**
   * The hangar's airframe (aircraft type and upgrades), the pilot alone (CREW_KG), the job's cargo (passengers once
   * they are in, passengers-model.js) and the survivors of a rescue once they are in (and off again once they are
   * ashore). Safe to call again: it loads only what is missing. The cargo is `fixed`: a job's load is delivered whole,
   * never left on the water.
   */
  function equip() {
    const service = aircraft();
    if (!service) return;
    // the airframe for the physics, and with it how it is drawn: the type's proportions, the paint chosen
    service.fit(fitSpecOf(work.hangar, service.defaultFit()));
    service.setCrew(CREW_KG);
    const job = work.job;
    if (job) topUp(service, job.label, loadAboardKg(job));
    const now = activeRun(work);
    const survivorsKg = now ? runLoadKg(now.run) : 0;
    if (survivorsKg > 0) topUp(service, SURVIVOR_CARGO_LABEL, survivorsKg);
    else if (cargoAboardKg(service, SURVIVOR_CARGO_LABEL) > 0) service.unload({ label: SURVIVOR_CARGO_LABEL });
  }

  /**
   * The menu with no flight behind it (the game just loaded, a task ended) shows the aircraft the pilot flies in
   * work, in its paint and with its airframe on the water: the hangar's (a fresh game's is the Beaver). A flight
   * paused behind the menu shows itself. Every task start puts the standard aircraft back (ARCHITECTURE 4.13).
   */
  function showOnMenu() {
    const service = aircraft();
    if (!service || !showsHangarOnMenu({ mode: sim.mode(), taskId: sim.activeTaskId(), crashed: plane.crashed })) return;
    service.fit(fitSpecOf(work.hangar, service.defaultFit()));
  }

  /** Loads what is missing of `kg` under `label`. */
  function topUp(service, label, kg) {
    const missingKg = kg - cargoAboardKg(service, label);
    if (missingKg > CARGO_EPSILON_KG) service.load({ kg: missingKg, label, fixed: true });
  }

  /**
   * Every reset on the water gives the default aircraft (ARCHITECTURE 4.13): in work it is equipped
   * again. An aircraft put somewhere in one piece is no longer a wreck waiting on the crash screen.
   */
  function onReset(info) {
    if (!working()) return;
    work.crashPending = false;
    if (!info.airborne) equip();
  }

  /**
   * The saved fuel back aboard on resuming, a full tank where none is saved (Fuel & weight Real; at Off nothing
   * burns), and the trouble the aircraft had.
   */
  function restoreFuel() {
    const service = aircraft();
    if (!service) return;
    service.setFuel(Number.isFinite(work.fuelKg) ? work.fuelKg : service.fuel().capacityKg);
    service.setTrouble(work.trouble);
  }

  /** Is a fuel line leaking? */
  function leaking() {
    const service = aircraft();
    const trouble = service ? service.trouble() : null;
    return !!trouble && trouble.kind === TROUBLE_LEAK;
  }

  /**
   * Fills the tank at a berth (Fuel & weight Real). -> the kg put in; they go on the next pay slip. Not with a
   * leak: the fuel would run out again, so the mechanic fills it when he has mended the line.
   */
  function refuel() {
    const service = aircraft();
    return service && fuelReal() && !leaking() ? service.refuel() : 0;
  }

  /**
   * The mechanic has mended a leak: the trouble is over, the tank is full, and his bill (`usd`, and the fuel he put
   * in) is paid as far as the money goes. -> { paidUsd, fuelKg }.
   */
  function mendLeak(usd) {
    const service = aircraft();
    if (!service) return { paidUsd: 0, fuelKg: 0 };
    service.repair();
    const fuelKg = fuelReal() ? service.refuel() : 0;
    const paidUsd = pay(work, usd + fuelCostUsd(fuelKg));
    capture();
    moneyMoved(-paidUsd, 'mechanic');
    return { paidUsd, fuelKg };
  }

  /* ---- the hangar ---- */

  /** What buying and changing aircraft depend on: the money, a dock's berth under the floats, an empty slot. */
  function hangarFacts() {
    return { moneyUsd: work.money, atDock: working() && !!docks.current(), hasJob: !!work.job };
  }

  /**
   * Buys an upgrade (fitted at once), an aircraft (a new one for the fleet, flown at once) or a paint (put on at once)
   * at a dock. -> null, or why not (hangar-model.js buyBlock).
   */
  function buyItem(id) {
    const block = buyBlock(work.hangar, id, hangarFacts());
    if (block) return block;
    spend(work, priceOf(id));
    buy(work.hangar, id, lostRegistrations(work.company)); // a new aircraft never wears a lost one's letters
    equip();
    moneyMoved(-priceOf(id), 'hangar');
    sim.emit('career:bought', { id, hangar: copy(work.hangar) });
    return null;
  }

  /** Changes to an aircraft the pilot owns (its id, or a type), at a dock with no job aboard. -> null, or why not (flyBlock). */
  function flyPlane(id) {
    const block = flyBlock(work.hangar, id, hangarFacts());
    if (block) return block;
    fly(work.hangar, id);
    equip();
    saveHere();
    return null;
  }

  /** Puts on a paint the pilot owns, at a dock. -> null, or why not (paintBlock). */
  function wearPaint(id) {
    const block = paintBlock(work.hangar, id, hangarFacts());
    if (block) return block;
    usePaint(work.hangar, id);
    equip();
    saveHere();
    return null;
  }

  /* ---- logbook and events ---- */

  function log(title, detail, data) {
    const flightlog = sim.service('flightlog');
    if (flightlog) flightlog.record({ type: JOB_LOG_TYPE, title, detail, data });
  }

  function lose(reason) {
    const job = loseJob(work);
    if (!job) return null;
    releaseJob(work.company.claims, job.id); // back on its board while its slot still posts it
    log('Job lost · ' + jobTitle(job), LOST_TEXT[reason] || reason, { jobId: job.id, reason });
    sim.emit('job:lost', { job: copy(job), reason });
    return job;
  }

  /* ---- the journey ---- */

  /** The first start (seed: the career's seed for its boards). Returns false when it had begun already. */
  function begin(seed) {
    if (!beginWork(work, seed, docks.home)) return false;
    moneyMoved(work.money, 'start');
    return true;
  }

  /** The aircraft has reached a dock's berth: the flight leg is over, the tank is filled and the journey goes on from here. */
  function arrive(dock) {
    endLeg(work);
    arriveAt(work, dock, refuel());
    docks.destinations(dock);
    saveHere();
  }

  /**
   * The input of the board model for `dock` at clock `clockS` (the company's played time: each slot's card as posted
   * then, posting-model.js), or null while its destinations are being looked up. withOutlook: the cards carry their
   * weather and wind bonus (the player's boards; the conditions of a card seen for the first time are kept while it is
   * posted); without it (a captain's look) nothing is kept and no card has a bonus, the cards the same.
   */
  function boardInput(dock, withOutlook, clockS) {
    const destinations = docks.destinationsNow(dock);
    if (!destinations) return null;
    const carries = capacity();
    return {
      seed: work.seed,
      site: dock,
      destinations,
      rounds: slotRounds(work.seed, dock.id, carries.boardJobs, clockS),
      count: carries.boardJobs,
      capacity: carries,
      payFactor: level().payFactor,
      isNew: id => id !== HOME_SITE_ID && !discovery.isDiscovered(id),
      skills: skills.boardSkills(dock),
      outlook: withOutlook ? outlook.forBoard() : null,
    };
  }

  /** The jobs of a board input, with the conditions of any card drawn for the first time saved. */
  function drawBoard(input) {
    const jobs = boardAt(input);
    outlook.flush();
    return jobs;
  }

  /** The distress call that reached this dock (events-wiring.js), as a paid rescue card; null without one. */
  function callCard(dock) {
    const event = work.event;
    if (!event || event.kind !== 'dockCall' || event.dockId !== dock.id || !event.run) return null;
    return rescueJob(dock.id + '/call/' + event.leg, dock, event.run, level().payFactor);
  }

  /** Every card of the board of `dock` (a distress call first), or null while its destinations are looked up. */
  function cardsAt(dock) {
    const input = boardInput(dock, true, work.company.clockS);
    if (!input) return null;
    const call = callCard(dock);
    return (call ? [call] : []).concat(drawBoard(input));
  }

  /** The cards still on a board: none taken, by the player or a Coast Air captain (the shared board), nor the job in the slot. */
  function stillThere(cards) {
    const mine = work.job ? work.job.id : null;
    return unclaimed(cards, work.company.claims).filter(job => job.id !== mine);
  }

  /** The jobs on the board of `dock` now (the one in the slot left out), or null while its destinations are looked up. */
  function boardOf(dock) {
    const cards = cardsAt(dock);
    return cards ? stillThere(cards) : null;
  }

  /**
   * Played time (s) until the board of `dock` posts its next card; null where it posts none (nowhere to send work) or
   * while its destinations are looked up. What the Work tab says on a board whose cards are all taken.
   */
  function nextPostInS(dock) {
    const destinations = docks.destinationsNow(dock);
    if (!destinations || !destinations.some(dest => dest.id !== dock.id)) return null;
    const clockS = work.company.clockS;
    return nextBoardPostS(work.seed, dock.id, capacity().boardJobs, clockS) - clockS;
  }

  /**
   * The jobs a Coast Air captain finds on the board of `dock` at clock `clockS` (default: now): the player's board
   * there (the same cards, less those taken and the player's job), with no distress call and no weather bonus, and
   * nothing kept; null while the dock's destinations are looked up (the terrain worker, once per dock and session).
   */
  function postedJobs(dock, clockS) {
    const input = boardInput(dock, false, clockS == null ? work.company.clockS : clockS);
    return input ? stillThere(boardAt(input)) : null;
  }

  /**
   * Takes job `jobId` off the board of the dock the aircraft sits at and loads it: cargo at once, passengers once they
   * have come aboard (passengers-wiring.js; at once where nobody can be shown: no missions feature, a dock with no
   * deck). -> the job, or null.
   */
  function accept(jobId) {
    const dock = docks.current();
    if (!working() || !dock || work.job) return null;
    const cards = cardsAt(dock);
    const job = cards && cards.find(card => card.id === jobId);
    if (!job || isClaimed(work.company.claims, job.id) || !acceptJob(work, job)) return null;
    claimJob(work.company.claims, job.id); // gone from every board until its slot posts the next card
    markTaken(work.job, !!sim.service('missions') && !!dock.deck);
    if (job.skill && job.skill.kind === 'rescue') work.event = null; // the call is answered: it is the job now
    equip();
    saveHere();
    sim.emit('job:accepted', { job: copy(work.job) });
    return copy(work.job);
  }

  /** The dock to fly to with no job aboard, picked on the map (course-wiring.js), or null: none. Saved. -> whether it is set. */
  function flyTo(dock) {
    if (!working() || !setCourse(work, dock)) return false;
    saveHere();
    return true;
  }

  /**
   * Can the job in the slot be unloaded here: every step of a skill job done, and at its destination's berth
   * (`dock`: the one the aircraft sits at, or null) or stopped at the berth of an outpost pier?
   */
  function atJobEnd(dock) {
    const job = work.job;
    return !!job && isAtJobEnd(job, dock ? dock.id : null, skills.stoppedAtSpot(job));
  }

  /** The passengers of the job in the slot are in: their weight goes on and the journey is saved. */
  function passengersIn() {
    if (!work.job) return;
    work.job.aboard = true;
    equip();
    saveHere();
  }

  /** The job's cargo off at its destination, paid. -> the pay slip, or null when not there. */
  function deliver() {
    if (!working() || !work.job || !atJobEnd(docks.current())) return null;
    return settle();
  }

  /** A job that ends without UNLOAD (a fire put out, survivors ashore) is paid. -> the pay slip, or null when not done. */
  function finish() {
    if (!working() || !isDoneByItself(work.job)) return null;
    return settle();
  }

  /** The job in the slot is done: its load comes off, the slip is banked, logged and told. -> the slip. */
  function settle() {
    const job = work.job;
    const service = aircraft();
    if (service && job.kg > 0) service.unload({ label: job.label });
    const facts = {
      title: jobTitle(job), grade: job.grade, rewound: job.rewound, streak: work.streak, fuelKg: work.fuelDueKg, skillScore: skillScore(job),
      moneyUsd: work.money,
    };
    const slip = Object.assign(deliverySlip(job, facts), { at: Date.now() });
    deliverJob(work, slip);
    equip(); // the survivors of a rescue are off
    saveHere();
    log(jobTitle(job), cargoText(job) + ' from ' + job.origin.name + ' · ' + km(job.distanceKm * 1000) + ' · ' + paidText(slip.totalUsd),
      { jobId: job.id, kind: job.kind, from: job.origin.id, to: job.dest.id, payUsd: slip.totalUsd });
    sim.emit('job:done', { job: copy(job), slip: copy(slip), money: work.money });
    sim.emit('career:money', { money: work.money, change: slip.totalUsd, reason: 'job' });
    return copy(slip);
  }

  /** Hands the job back: its cargo comes off. Nothing is lost but the job. -> the job, or null. */
  function drop() {
    if (!working() || !work.job) return null;
    const service = aircraft();
    if (service && work.job.kg > 0) service.unload({ label: work.job.label });
    const job = lose('dropped');
    equip();
    saveHere();
    return copy(job);
  }

  /** The last landing with the job aboard counts for the tip (a touch-and-go is not an arrival). */
  function onLanding(landing) {
    if (!working() || landing.crashed || landing.touchAndGo) return;
    noteLanding(work, landing.grade, landing.score);
    skills.onLanding(landing);
  }

  /* ---- a crash, a tow ---- */

  /** Saved at once: a page closed on the crash screen comes back as a pilot who gave up. */
  function onCrash() {
    if (!working()) return;
    noteCrash(work);
    saveNow();
  }

  /**
   * What the aircraft carries is the journey's again: a load taken on after the moment gone back to comes off, and
   * equip() puts on what is missing (a job delivered since is aboard again).
   */
  function loadAsJourney() {
    const service = aircraft();
    if (!service) return;
    const job = work.job;
    const wantedKg = job ? loadAboardKg(job) : 0;
    const labels = new Set(service.payload().items.map(item => item.label));
    labels.delete(SURVIVOR_CARGO_LABEL); // equip() takes the survivors off when no rescue has them aboard
    for (const label of labels) {
      const mine = !!job && label === job.label && cargoAboardKg(service, label) <= wantedKg + CARGO_EPSILON_KG;
      if (!mine) service.unload({ label });
    }
    // the flight is where it was at that moment: an airframe put on again does not move it at the home berth
    const [x, z] = [plane.pos.x, plane.pos.z];
    equip();
    plane.pos.x = x;
    plane.pos.z = z;
  }

  /**
   * The flight went back in time, and the whole journey with it (worldRewind: the money, the job, the claims, the
   * hangar, Coast Air). What does not go back is the price of a rewind: the job aboard is marked as flown with a
   * rewind (no tip; so is a job taken since, when it is taken again: work-model.js noteRewind), and a crash that was
   * rewound still ended the streak. The save on disk is the journey gone back to, at once; a message on the screen
   * may tell of something that has not happened now, so it goes.
   */
  function onRewind(info) {
    if (!working()) return;
    const back = worldRewind.takeBack();
    noteRewind(work, back);
    if (info && info.crashed) work.streak = 0;
    work.crashPending = false;
    if (back) loadAsJourney();
    saveHere();
    if (!back || !back.changed) return;
    sim.ui.toast(null);
    if (back.moneyUsd !== 0) sim.emit('career:money', { money: work.money, change: -back.moneyUsd, reason: 'rewind' });
  }

  /** What giving up after a crash costs at the Work level (never more than the money in hand). */
  function repairUsd() {
    return Math.min(work.money, Math.round(REPAIR_USD * level().repairFactor));
  }

  /** The pilot left the crash screen without rewinding (or the page was closed on it): repaired at the last dock, the job lost. */
  function giveUp() {
    if (!work.crashPending) return;
    lose('crash');
    const outcome = crashOutcome(work, repairUsd());
    moneyMoved(-outcome.repairUsd, 'repair');
    const where = work.lastDock ? ' at ' + work.lastDock.name : '';
    sim.ui.toast('Repaired' + where + ' · ' + money(-outcome.repairUsd) + (outcome.lostJob ? ' · job lost' : ''), 5);
  }

  /** Stuck (beached, out of fuel): the pose becomes the last dock's berth; the task puts the aircraft there. */
  /** -> the dollars charged (as far as the money goes), or false when not working. */
  function tow() {
    if (!working()) return false;
    const paid = towOutcome(work, TOW_USD);
    moneyMoved(-paid, 'tow');
    return paid;
  }

  /** The work task ends (another task, the menu, a crash given up): keep where the aircraft is. */
  function end() {
    if (work.crashPending) giveUp();
    else saveHere();
  }

  if (work.crashPending) giveUp();
  sim.on('frame', onFrame);
  sim.on('reset', onReset);
  sim.on('crash', onCrash);
  sim.on('rewind', onRewind);
  sim.on('landing:graded', onLanding);
  sim.on('menu:open', () => {
    if (working() && !plane.crashed) saveHere();
    showOnMenu();
  });
  // the menu may be up already (the features installed after the game had loaded)
  showOnMenu();
  sim.addRewindState(worldRewind.part);

  return {
    work,
    working,
    begin,
    equip,
    restoreFuel,
    capacity,
    hangarFacts,
    buy: buyItem,
    fly: flyPlane,
    paint: wearPaint,
    arrive,
    boardOf,
    nextPostInS,
    postedJobs,
    accept,
    flyTo,
    passengersIn,
    atJobEnd,
    deliver,
    finish,
    leaking,
    mendLeak,
    fuelReal,
    drop,
    tow,
    repairUsd,
    end,
    saveHere,
    earn: earnMoney,
    spend: spendMoney,
    versionsMade: worldRewind.versionsMade,
  };
}
