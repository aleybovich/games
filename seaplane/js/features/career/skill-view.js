// A skill job in the world and on the nav map (PLAN 1.2, row WF): the party adrift at a rescue's pickup (the
// missions service's skiff with a flare; a red buoy without it), a yellow buoy at a short lake's unloading spot,
// and on the map a ring at every stop still to come (the sights numbered). The next stop is the task's navigation
// target (work-task.js). THREE objects through sim.world (tracked: they go with the task); canvas for the map.

const MAP = {
  ringRadiusPx: 6,
  ringWidthPx: 1.8,
  fontPx: 11,
  outlinePx: 3,
  color: '#ffd27a',
  outline: 'rgba(8,14,18,0.8)',
  font: '"Barlow Condensed","Arial Narrow",sans-serif',
};
const FULL_CIRCLE = Math.PI * 2;
const BUOY_SCALE = 1.4;

/** The stops of `job` still to come, for the map: [{ x, z, text }] (text: the sight's number, or ''). */
function stopsToCome(job) {
  const skill = job.skill;
  const stops = [];
  if (skill.kind === 'scenic') {
    skill.points.forEach((point, index) => {
      if (!point.seen) stops.push({ x: point.x, z: point.z, text: String(index + 1) });
    });
  }
  if (skill.kind === 'rescue' && !skill.aboard) stops.push({ x: skill.pickup.x, z: skill.pickup.z, text: '' });
  if (job.dest.berthless) stops.push({ x: job.dest.x, z: job.dest.z, text: '' });
  return stops;
}

function drawStops(stops) {
  const at = [0, 0];
  return function drawSkillStops(g, view) {
    const unit = view.unit;
    g.lineWidth = MAP.ringWidthPx * unit;
    g.font = '700 ' + view.fontPx(MAP.fontPx) + 'px ' + MAP.font;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const stop of stops) {
      view.project(stop.x, stop.z, at);
      if (!view.inside(at, 0)) continue;
      g.strokeStyle = MAP.color;
      g.beginPath();
      g.arc(at[0], at[1], MAP.ringRadiusPx * unit, 0, FULL_CIRCLE);
      g.stroke();
      if (!stop.text) continue;
      g.lineWidth = MAP.outlinePx * unit;
      g.strokeStyle = MAP.outline;
      g.strokeText(stop.text, at[0], at[1]);
      g.fillStyle = MAP.color;
      g.fillText(stop.text, at[0], at[1]);
      g.lineWidth = MAP.ringWidthPx * unit;
    }
  };
}

function removeFromScene(object) {
  if (object && object.parent) object.parent.remove(object);
}

/**
 * missions(): the missions service, or null. -> { show(job), update(timeS), hide(), boardParty(), partyAboard() }.
 * boardParty(): the person adrift sets off for the aircraft; partyAboard(): they are in. show() puts up what
 * the job needs at its stage (skill-model.js stageOf), hide() takes it all away again.
 */
export function createSkillView(sim, missions) {
  let party = null;
  let left = null; // the party of a pickup just made: the skiff they left behind
  let coming = false; // the person is on their way to the aircraft
  let buoy = null;
  let removeLayer = null;

  function showParty(pickup) {
    const service = missions();
    if (service && service.showParty) party = service.showParty(pickup);
    else buoy = sim.world.addBuoy(pickup.x, pickup.z, 'red', BUOY_SCALE);
  }

  /** The party showing, when this job's person has just come aboard out of it; else null. */
  function partyJustLeft(job) {
    const aboard = Boolean(job && job.skill && job.skill.kind === 'rescue' && job.skill.aboard);
    return aboard && party && party.board ? party : null;
  }

  /** The aircraft has stopped for the person adrift: they set off for it (again, should it have drifted off). */
  function boardParty() {
    if (!party || !party.board) return;
    if (coming && (!party.boarding || party.boarding() || party.aboard())) return;
    coming = true;
    party.board();
  }

  /** Is the person in the aircraft? At once where nothing can show them coming over. */
  function partyAboard() {
    return !party || !party.aboard || (coming && party.aboard());
  }

  function hide() {
    if (party) party.dispose();
    if (left) left.dispose();
    left = null;
    coming = false;
    removeFromScene(buoy);
    if (removeLayer) removeLayer();
    party = null;
    buoy = null;
    removeLayer = null;
  }

  function show(job) {
    const leaving = partyJustLeft(job);
    if (leaving) party = null;
    hide();
    left = leaving;
    if (!job || !job.skill) return;
    const skill = job.skill;
    if (skill.kind === 'rescue' && !skill.aboard) showParty(skill.pickup);
    if (job.dest.berthless) buoy = sim.world.addBuoy(job.dest.x, job.dest.z, 'yellow', BUOY_SCALE);
    const stops = stopsToCome(job);
    if (stops.length) removeLayer = sim.map.addLayer(drawStops(stops));
  }

  /** The people, the flare and its smoke move with the time and the wind. */
  function update(timeS) {
    if (party) party.update(timeS);
    if (left) left.update(timeS);
  }

  return { show, update, hide, boardParty, partyAboard };
}
