// The people of the party in the world: a figure each (figure-view.js), drawn where the party's journeys have them
// and in the pose they are in (people-model.js, journey-model.js). The view decides nothing: it copies each
// member's place, heading and pose onto its figure. update() allocates nothing. THREE only (global THREE).
import { applyPose, createFigure, disposeFigure } from './figure-view.js';
import { crowdLooks } from './look-model.js';

/**
 * createCrowdView(sim, party, rand, looks) -> { object, hand(i), update(), dispose() }
 * party: people-model.js createParty. hand(i): the forearm of figure i's right arm (something held goes there).
 * looks: what each person looks like (look-model.js; left out: drawn at random).
 */
export function createCrowdView(sim, party, rand, looks) {
  const shadows = sim.ui.getSetting('graphics') === 'high';
  const figures = (looks || crowdLooks(party.members.length, rand)).map(look => createFigure(look, shadows));
  const object = new THREE.Group();
  for (const figure of figures) object.add(figure.object);

  function show(figure, member) {
    figure.object.visible = member.visible;
    if (!member.visible) return;
    figure.object.position.set(member.x, member.baseY, member.z);
    figure.object.rotation.y = member.yaw;
    figure.object.scale.setScalar(figure.height * member.scale);
    applyPose(figure, member.pose);
  }

  function update() {
    for (let i = 0; i < figures.length; i++) show(figures[i], party.members[i]);
  }

  function dispose() {
    for (const figure of figures) disposeFigure(figure);
    if (object.parent) object.parent.remove(object);
  }

  return { object, hand: index => figures[index].armR.lower, update, dispose };
}
