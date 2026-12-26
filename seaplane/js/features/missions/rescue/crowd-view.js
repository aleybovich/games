// The people of the party in the world: a figure each (figure-view.js), drawn where the party's journeys have them
// and in the pose they are in (people-model.js, journey-model.js). The view decides nothing: it copies each
// member's place, heading, pose and how much of them shows (opacity, where a journey fades somebody in or out) onto
// its figure. update() allocates nothing, but for the one material a figure gets the first time it fades.
import { applyPose, createFigure } from './figure-view.js';
import { crowdLooks } from './look-model.js';
import { createPaintMaterial, paintMaterial } from './paint-view.js';

/** Below this a figure fading out is not drawn at all; above the second it is drawn solid, with the shared material. */
const HIDDEN_OPACITY = 0.02;
const SOLID_OPACITY = 0.995;

/**
 * How much of a figure shows: solid (the shared material, its shadow as the graphics setting has it) or see-through
 * (a material of its own, no shadow). figure: { meshes, faded, fadeMaterial } (created here when first needed).
 */
function showOpacity(figure, opacity, shadows) {
  const solid = opacity >= SOLID_OPACITY;
  if (solid && !figure.faded) return;
  if (!figure.fadeMaterial) figure.fadeMaterial = createPaintMaterial({ seeThrough: true });
  setOpacity(figure.fadeMaterial, opacity);
  if (solid === !figure.faded) return;
  figure.faded = !solid;
  for (const mesh of figure.meshes) {
    mesh.material = solid ? paintMaterial() : figure.fadeMaterial;
    castShadow(mesh, solid && shadows);
  }
}

/**
 * createCrowdView(sim, party, rand, looks) -> { object, hand(i), leftHand(i), update(), dispose() }
 * party: people-model.js createParty. hand(i): the forearm of figure i's right arm (something held goes there);
 * leftHand(i): of the left arm.
 * looks: what each person looks like (look-model.js; left out: drawn at random).
 */
export function createCrowdView(sim, party, rand, looks) {
  const shadows = sim.ui.getSetting('graphics') === 'high';
  const object = group(null, 'crowd');
  const figures = (looks || crowdLooks(party.members.length, rand)).map(look => createFigure(look, shadows, object));
  for (const figure of figures) {
    figure.meshes = meshesUnder(figure.object);
    figure.faded = false;
    figure.fadeMaterial = null;
  }
  object.onDisposeObservable.addOnce(() => figures.forEach(figure => figure.fadeMaterial && figure.fadeMaterial.dispose()));

  function show(figure, member) {
    const opacity = member.opacity === undefined ? 1 : member.opacity;
    const shown = member.visible && opacity > HIDDEN_OPACITY;
    figure.object.setEnabled(shown);
    if (!shown) return;
    showOpacity(figure, opacity, shadows);
    figure.object.position.set(member.x, member.baseY, member.z);
    figure.object.rotation.y = member.yaw;
    scaleNode(figure.object, figure.height * member.scale);
    applyPose(figure, member.pose);
  }

  function update() {
    for (let i = 0; i < figures.length; i++) show(figures[i], party.members[i]);
  }

  return {
    object, hand: index => figures[index].armR.lower, leftHand: index => figures[index].armL.lower, update, dispose: () => removeNode(object),
  };
}
