// The help: that every figure it prints is worked out from the game's constants, that every callout points at
// something the flight screen has in each of its shapes, and that each staged picture shows a moment the rules
// allow (the lock really closes there, the rockets' ring really comes up there).
import test from 'node:test';
import assert from 'node:assert/strict';
import { AAM, AIR, GROUND, GUN, GUNNERY, AUTOLAND, MISSILE, DEFENCE, DRONE } from '../../js/model/config.js';
import { flightLayout } from '../../js/model/hud-layout.js';
import { isUpright } from '../../js/model/framing.js';
import { stepWeapons, rocketAirShot, rocketImpactPoint, entityById } from '../../js/model/weapons.js';
import { gunKillSeconds, gunBurstSeconds, gunRangeForKill, weaveRangeM, rocketWindow, rocketSpan, blastReachM, radarDuckM } from '../../js/model/weapon-facts.js';
import { missionById } from '../../js/model/missions.js';
import { helpPages, helpFacts, helpWords, withFacts, shownCallouts } from '../../js/ui/help-pages.js';
import { SCENES, STAGE_MAP, stage, helpScreen, wholeScale } from '../../js/ui/help-scenes.js';
import { idle } from './sim-helpers.mjs';

// the shapes the flight screen is laid out for: a phone upright (and a small one), a phone on its side, a desktop
const SHAPES = [
  { name: 'phone upright', W: 402, H: 750, touch: true },
  { name: 'small phone upright', W: 360, H: 640, touch: true },
  { name: 'phone on its side', W: 750, H: 402, touch: true },
  { name: 'desktop', W: 1280, H: 720, touch: false },
];
const layoutOf = shape => flightLayout({ W: shape.W, H: shape.H, touch: shape.touch, leftHand: false });
const picturesOf = touch => helpPages(touch).flatMap(page => page.blocks.filter(block => block.picture).map(block => block.picture));
const distanceTo = (heli, thing) => Math.hypot(thing.x - heli.x, thing.y - heli.y, thing.z - heli.z);
const PHONE = layoutOf(SHAPES[0]);

// what may hold a digit: a figure's own name between braces, and the names of things (not figures)
const NAMES = [/\{\w+\}/g, /R-60/g, /×[48]/g];
const withoutNames = text => NAMES.reduce((rest, name) => rest.replace(name, ''), text);

test('no figure is typed into the help: every number comes from a constant', () => {
  const facts = helpFacts();
  for (const touch of [true, false]) {
    for (const words of helpWords(helpPages(touch))) {
      assert.ok(!/\d/.test(withoutNames(words)), `a number is typed into: "${words}"`);
      const said = withFacts(words, facts);                // throws on a figure nobody worked out
      assert.ok(!/[{}]/.test(said), `a figure is left open in: "${said}"`);
    }
  }
  for (const [name, value] of Object.entries(facts)) assert.ok(typeof value === 'string' && value.length > 0, `the figure ${name} is empty`);
});

test('the figures follow the constants', () => {
  const facts = helpFacts();
  assert.ok(facts.gunReach.startsWith(String(GUN.RANGE_M / 1000)));
  assert.ok(facts.r60Min.startsWith(String(AAM.MIN_RANGE_M)));
  // what the help calls quick is quick, and one burst does reach as far as it says
  const quickM = gunRangeForKill('geran2', 2), burstM = gunRangeForKill('geran2', gunBurstSeconds());
  assert.ok(gunKillSeconds('geran2', quickM) <= 2.05);
  assert.ok(quickM < burstM && burstM < GUN.RANGE_M);
  assert.ok(gunKillSeconds('geran2', 800) > gunKillSeconds('geran2', 400) * 3, 'twice as far takes about four times as long');
  // the rockets' window lies inside what the rule allows at all; a cruise missile has none
  const window = rocketWindow('geran2');
  assert.ok(window.minM >= MISSILE.ROCKET_AIR_MIN_M && window.maxM <= MISSILE.ROCKET_AIR_MAX_M && window.minM < window.maxM);
  assert.equal(rocketWindow('kh101'), null);
  assert.ok(rocketWindow('geran3').maxM < window.maxM);
  // the one figure the sentences give lies between the two ways of meeting it, and a salvo is led there head-on
  const astern = rocketWindow('geran2'), headOn = rocketWindow('geran2', true), span = rocketSpan('geran2');
  assert.ok(span.maxM >= astern.maxM && span.maxM <= headOn.maxM && span.minM <= astern.minM);
  assert.equal(rocketSpan('kh101'), null);
  // a drone with a camera in its tail weaves when the hunter is close behind: the gun needs longer by the rule's share,
  // and what the help calls quick is still quick there; from behind the rockets' ring is called steady only beyond that
  assert.equal(weaveRangeM('geran2'), DRONE.EVADE_RANGE_M);
  assert.equal(weaveRangeM('geran3'), 0);
  const weaveM = weaveRangeM('geran2');
  assert.ok(Math.abs(gunKillSeconds('geran2', weaveM, true) * GUNNERY.EVADE_HIT_SHARE - gunKillSeconds('geran2', weaveM)) < 1e-9);
  assert.ok(gunKillSeconds('geran2', weaveM, true) <= 2.05, 'weaving at the edge of where it weaves, a drone is still down in two seconds');
  assert.ok(weaveM > astern.minM && weaveM < astern.maxM, 'the steady part of the window is a part of it');
  // the drone that shoots back: its reach and patience are the rule's, and the missions named are missions
  assert.ok(facts.tailReach.startsWith(String(DRONE.REAR_MISSILE_RANGE_M / 1000)));
  assert.ok(facts.tailAim.startsWith(String(DRONE.REAR_MISSILE_AIM_S)));
  assert.ok(AIR.geran2armed.rearMissile && facts.armed === AIR.geran2armed.name);
  for (const id of ['odesa-night', 'long-night']) assert.ok(facts.armedMissions.includes(missionById(id).title));
  assert.ok(blastReachM('geran2') < AAM.MIN_RANGE_M, 'the gun can be used outside the warhead\'s reach');
  // below the height the help gives, no radar missile keeps its lock
  for (const kind of Object.keys(GROUND)) {
    if (GROUND[kind].sam === 'radar') assert.ok(radarDuckM() <= GROUND[kind].minAglM * DEFENCE.RADAR_LOW_SHARE);
  }
});

test('every callout points at something the flight screen has, in each of its shapes', () => {
  for (const shape of SHAPES) {
    const layout = layoutOf(shape);
    for (const picture of picturesOf(shape.touch)) {
      const scene = SCENES[picture.scene];
      assert.ok(scene, `no scene called ${picture.scene}`);
      const staged = stage(scene, layout);
      const callouts = shownCallouts(picture, shape.touch);
      assert.ok(callouts.length > 0, `${picture.scene} has nothing to say on ${shape.name}`);
      for (const at of [...callouts.map(callout => callout.at), ...(picture.focus || [])]) {
        for (const name of at.box || []) assert.ok(layout[name], `${picture.scene}: the layout for ${shape.name} has no ${name}`);
        for (const id of [at.thing, at.arrow, at.near].filter(Boolean)) assert.ok(staged.points[id], `${picture.scene}: nothing called ${id} in the scene`);
        if (at.stick) assert.ok(staged.game.input.stick, `${picture.scene}: no stick is held on ${shape.name}`);
        if (at.press) assert.ok(['gun', 'msl', 'rkt', 'flr'].includes(picture.press), `${picture.scene}: nothing to press`);
      }
    }
  }
});

/** Lets the weapons run on a staged scene with no hand on anything, starting with no lock; returns the lock reached. */
function lockAfter(scene, seconds) {
  const { game } = stage(SCENES[scene], PHONE);
  game.sim.heli.lock = 0;
  for (let t = 0; t < seconds; t += 0.05) stepWeapons(game.sim, STAGE_MAP, idle(), 0.05);
  return game.sim.heli.lock;
}
const targetOf = sim => entityById(sim, sim.heli.targetId);

test('the staged moments are ones the rules allow', () => {
  // the missile pictures: the lock does close there, and the gun's reach is not yet come to
  for (const scene of ['screen', 'locking', 'locked', 'rocketsDrone']) assert.equal(lockAfter(scene, AAM.LOCK_TIME_S * 2), 1, `${scene}: the lock closes`);
  for (const scene of ['locking', 'locked']) {
    const { game } = stage(SCENES[scene], PHONE);
    assert.ok(distanceTo(game.sim.heli, targetOf(game.sim)) > GUN.RANGE_M, `${scene}: beyond the gun`);
    assert.ok(!rocketAirShot(game.sim, STAGE_MAP).ok, `${scene}: no rocket ring`);
  }
  // the gun picture: inside the gun's reach, too near for a missile, and no ring for a drone that crosses
  const gun = stage(SCENES.gun, PHONE).game;
  assert.ok(distanceTo(gun.sim.heli, targetOf(gun.sim)) < GUN.RANGE_M);
  assert.equal(lockAfter('gun', AAM.LOCK_TIME_S * 2), 0);
  assert.ok(!rocketAirShot(gun.sim, STAGE_MAP).ok);
  // the rocket pictures: the ring is on the ground with nothing marked, and on the drone when it is led
  const ground = stage(SCENES.rocketsGround, PHONE).game;
  assert.ok(rocketImpactPoint(ground.sim, STAGE_MAP).ok);
  const drone = stage(SCENES.rocketsDrone, PHONE).game;
  assert.ok(rocketAirShot(drone.sim, STAGE_MAP).ok);
  assert.ok(distanceTo(drone.sim.heli, targetOf(drone.sim)) < GUN.RANGE_M, 'the gun is in range there too, as the picture says');
  assert.ok(distanceTo(drone.sim.heli, targetOf(drone.sim)) > weaveRangeM('geran2'), 'and the drone is not yet weaving: the ring is steady');
  // where the Land button is shown, a base is near enough to land at
  for (const name of Object.keys(SCENES)) {
    if (SCENES[name].context !== 'land') continue;
    const { game } = stage(SCENES[name], PHONE);
    assert.ok(game.sim.bases.some(base => Math.hypot(base.x - game.sim.heli.x, base.z - game.sim.heli.z) <= AUTOLAND.RANGE_M), `${name}: a base in reach`);
  }
  // every drone in a picture is one the game has
  for (const scene of Object.values(SCENES)) for (const thing of scene.things || []) assert.ok(AIR[thing.kind] || GROUND[thing.kind]);
});

test('the picture of the whole screen has the shape of the player\'s screen and the size of the real HUD', () => {
  for (const shape of SHAPES) {
    for (const figW of [shape.W, Math.min(shape.W - 44, 1036)]) {
      const screen = helpScreen(figW, shape.H - 120, shape.W, shape.H);
      assert.equal(screen.W, Math.round(figW), 'one pixel of the HUD is one pixel of the picture');
      assert.equal(isUpright(screen.W, screen.H), isUpright(shape.W, shape.H), `${shape.name}: the same shape`);
      assert.ok(screen.H / screen.W <= shape.H / shape.W + 0.01, `${shape.name}: never taller than the real screen`);
      const layout = flightLayout({ W: screen.W, H: screen.H, touch: shape.touch, leftHand: false });
      assert.ok(layout.heli && layout.scope && layout.status);
      // shown a little smaller on an upright phone so that all of it is seen at once, and never much smaller
      const scale = wholeScale(screen, shape.H - 120);
      assert.ok(scale <= 1 && scale >= 0.85, `${shape.name}: shown at ${scale.toFixed(2)} of life size`);
      if (!isUpright(shape.W, shape.H)) assert.equal(scale, 1);
      else if (scale > 0.85) assert.ok(screen.H * scale <= shape.H - 120 + 1, `${shape.name}: the whole picture fits what the help shows`);
    }
  }
});
