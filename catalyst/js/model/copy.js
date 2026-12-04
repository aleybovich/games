// Every sentence the game says, in plain English. One place, so tone stays consistent.
import { molecule, enzyme } from './catalog.js';

const REJECT = {
  shape: (mol, enz) => `Shape mismatch: ${mol.name} doesn't fit the ${enzyme(enz.kind).plain}'s pocket.`,
  charge: (mol, enz) => `Right shape, wrong charge: the ${enzyme(enz.kind).plain}'s pocket chemistry pushes ${mol.name} away.`,
  'needs-cofactor': (mol, enz) => `The ${enzyme(enz.kind).plain} needs an ATP loaded first. Drop a green ATP in, then the sugar.`,
  'cofactor-full': (mol, enz) => `That ${enzyme(enz.kind).plain} already holds an ATP. Give it the sugar now.`,
  busy: (mol, enz) => `The ${enzyme(enz.kind).plain} is busy. Wait for it to open again.`,
  product: () => 'That\'s a product, already made. It leaves the cell on its own.',
};

export function rejectText(reason, kind, enz) {
  const say = REJECT[reason] || REJECT.shape;
  return say(molecule(kind), enz);
}

export function convertText(enzymeKind) {
  return enzyme(enzymeKind).explain;
}

export function cofactorText(enzymeKind) {
  return `ATP loaded. The ${enzyme(enzymeKind).plain} is primed: now give it a sugar.`;
}

export function expireText(kind) {
  return `A ${molecule(kind).name} molecule drifted away unused.`;
}

export function slowText(speed) {
  return `Enzymes are working at ${Math.round(speed * 100)}% speed: heat makes proteins lose their shape.`;
}

export const TEXT = {
  intro: 'Drag molecules into the matching enzyme pockets. Shape and colour tell you what fits.',
  lost: 'The cell ran out of energy. Every enzyme stopped. Try again: watch for toxic build-up.',
  won: 'Cell stable! You balanced fuel, waste and energy like a real metabolism.',
  cleared: 'Demand met! The cell is stable for now.',
  toxic: 'Peroxide is building up and damaging the cell. Feed it to the Waste cleaner!',
};
