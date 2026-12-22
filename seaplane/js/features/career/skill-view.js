// A special job in the world and on the nav map (PLAN 1.2): the outpost pier of a supply run, the fire of a water
// bomber job with its tank (the core's fire and drop: sim.world.addFireDrop), and on the map a ring at every stop
// still to come (the sights numbered). The next stop is the task's navigation target (work-task.js). The survivors
// of a rescue are survivors-wiring.js. THREE objects through sim.world (tracked: they go with the task).
import { RESCUE_LEAVE_M } from './config.js';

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

/** The stops of `job` still to come, for the map: [{ x, z, text }] (text: the sight's number, or ''). */
function stopsToCome(job) {
  const skill = job.skill;
  const stops = [];
  if (skill.kind === 'scenic') {
    skill.points.forEach((point, index) => {
      if (!point.seen) stops.push({ x: point.x, z: point.z, text: String(index + 1) });
    });
  }
  if (job.dest.berthless && !skill.out) stops.push({ x: job.dest.x, z: job.dest.z, text: '' });
  return stops;
}

/** A map layer that rings every stop in `color`. */
export function drawStops(stops, color) {
  const at = [0, 0];
  const ink = color || MAP.color;
  return function drawSkillStops(g, view) {
    const unit = view.unit;
    g.lineWidth = MAP.ringWidthPx * unit;
    g.font = '700 ' + view.fontPx(MAP.fontPx) + 'px ' + MAP.font;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const stop of stops) {
      view.project(stop.x, stop.z, at);
      if (!view.inside(at, 0)) continue;
      g.strokeStyle = ink;
      g.beginPath();
      g.arc(at[0], at[1], MAP.ringRadiusPx * unit, 0, FULL_CIRCLE);
      g.stroke();
      if (!stop.text) continue; // a sight has its number
      g.lineWidth = MAP.outlinePx * unit;
      g.strokeStyle = MAP.outline;
      g.strokeText(stop.text, at[0], at[1]);
      g.fillStyle = ink;
      g.fillText(stop.text, at[0], at[1]);
      g.lineWidth = MAP.ringWidthPx * unit;
    }
  };
}

function removeFromScene(object) {
  if (object && object.parent) object.parent.remove(object);
}

/**
 * onDrop({ verdict, drops, out }): a load of water landed. -> { show(job), update(dt), fire(), hide() }. show()
 * puts up what the job needs at its stage (skill-model.js stageOf); show(null) takes it away, but a pier the
 * aircraft still lies at stays until it has left. fire(): the fire and its tank while a bomber job shows, else null.
 */
export function createSkillView(sim, onDrop) {
  const plane = sim.plane;
  let pier = null;
  let pierAt = null;
  let pierJobId = null;
  /** A pier whose job is over, kept while the aircraft is near. */
  let oldPier = null;
  let oldPierAt = null;
  let fire = null;
  let fireJobId = null;
  let removeLayer = null;

  function dropOldPier() {
    removeFromScene(oldPier);
    oldPier = null;
  }

  function retirePier() {
    if (!pier) return;
    dropOldPier();
    oldPier = pier;
    oldPierAt = pierAt;
    pier = null;
    pierJobId = null;
  }

  function showPier(job) {
    if (pierJobId === job.id) return;
    retirePier();
    const spec = job.skill.pier;
    pier = sim.world.addDock(spec.x, spec.z, spec.facing);
    pierAt = spec;
    pierJobId = job.id;
  }

  /** The fire is put out for good: nothing burns, nothing more is said about it. */
  function endFire() {
    if (!fire) return;
    fire.dispose();
    fire.fire.strength = 0;
    fire = null;
    fireJobId = null;
  }

  function showFire(job) {
    if (fireJobId === job.id) return;
    endFire();
    const spec = job.skill.fire;
    fire = sim.world.addFireDrop({ x: spec.x, z: spec.z, strength: spec.strength, onDrop });
    fireJobId = job.id;
  }

  function clearLayer() {
    if (removeLayer) removeLayer();
    removeLayer = null;
  }

  function show(job) {
    clearLayer();
    const kind = job && job.skill ? job.skill.kind : null;
    if (kind === 'supplyrun') showPier(job);
    else retirePier();
    if (kind === 'bomber' && !job.skill.out) showFire(job);
    else endFire();
    if (!kind) return;
    const stops = stopsToCome(job);
    if (stops.length) removeLayer = sim.map.addLayer(drawStops(stops));
  }

  /**
   * The flight and the journey went back in time: the world shows `job` as it is now (a fire put out since burns
   * again as strong as it did, another job's is gone), and the tank is as `kept` has it for this job ({ jobId, tank,
   * phase, drops }: skill-wiring.js keeps it with each rewind snapshot), no load in the air.
   */
  function rewound(job, kept) {
    show(job);
    if (!fire) return;
    fire.fire.strength = job.skill.fire.strength;
    if (!kept || kept.jobId !== job.id) return;
    fire.tank = kept.tank;
    fire.phase = kept.phase;
    fire.drops = kept.drops;
    fire.drop = null;
  }

  /** The tank fills and the water falls; a pier left behind goes once the aircraft is well away. */
  function update(dt) {
    if (fire) fire.update(dt);
    if (oldPier && Math.hypot(plane.pos.x - oldPierAt.x, plane.pos.z - oldPierAt.z) > RESCUE_LEAVE_M) dropOldPier();
  }

  /** The task ends: its tracked objects go with it. */
  function hide() {
    clearLayer();
    if (fire) fire.dispose();
    fire = null;
    fireJobId = null;
    pier = null;
    pierJobId = null;
    oldPier = null;
  }

  return { show, rewound, update, fire: () => fire, fireJobId: () => fireJobId, hide };
}
