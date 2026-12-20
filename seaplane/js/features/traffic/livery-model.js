// How the traffic looks: a type (the model drawn and its proportions, as sim.aircraft.setLook takes them) and a paint scheme
// ({ body, accent, trim, nose } as 0xRRGGBB). Pure. Bush operators' colours: none is the player's own red on white.

/** Types: the Beaver, or the Sea Eagle (the work game's bigger twin, 4.18); `model` names the model drawn. */
export const TYPES = Object.freeze([
  Object.freeze({ id: 'beaver', model: 'beaver', span: 1, length: 1, weight: 3 }),
  Object.freeze({ id: 'seaeagle', model: 'seaeagle', span: 1, length: 1, weight: 1 }),
]);

function lookOf(type, livery) {
  return { model: type.model, span: type.span, length: type.length, paint: livery.paint };
}

export const LIVERIES = Object.freeze([
  Object.freeze({ id: 'harbour', paint: Object.freeze({ body: 0xe8e4d8, accent: 0x1f3f78, trim: 0xd8b04a, nose: 0x1f3f78 }) }),
  Object.freeze({ id: 'tundra', paint: Object.freeze({ body: 0xd9b23a, accent: 0x2a2a2a, trim: 0xe6e2d6, nose: 0x2a2a2a }) }),
  Object.freeze({ id: 'spruce', paint: Object.freeze({ body: 0x2f5a3c, accent: 0xe6e0cc, trim: 0xc89a3c, nose: 0x1c2a22 }) }),
  Object.freeze({ id: 'mail', paint: Object.freeze({ body: 0xe9e9e4, accent: 0xc8541e, trim: 0x2d3a4a, nose: 0x2d3a4a }) }),
  Object.freeze({ id: 'charter', paint: Object.freeze({ body: 0x9fb8c8, accent: 0x223346, trim: 0xf0ede4, nose: 0x223346 }) }),
  Object.freeze({ id: 'forestry', paint: Object.freeze({ body: 0xc94a2b, accent: 0xf1efe8, trim: 0x2b2b2b, nose: 0x2b2b2b }) }),
]);

/** A look for a new aircraft: { type, livery, look: { model, span, length, paint } }. */
export function pickLook(rand) {
  let total = 0;
  for (const t of TYPES) total += t.weight;
  let r = rand() * total;
  let type = TYPES[TYPES.length - 1];
  for (const t of TYPES) {
    r -= t.weight;
    if (r < 0) {
      type = t;
      break;
    }
  }
  const livery = LIVERIES[Math.floor(rand() * LIVERIES.length) % LIVERIES.length];
  return { type: type.id, livery: livery.id, look: lookOf(type, livery) };
}

/** The look of a type and livery by name ({ type, livery }; the first of each when not known). */
export function namedLook(choice) {
  const type = TYPES.find(t => t.id === choice.type) || TYPES[0];
  const livery = LIVERIES.find(l => l.id === choice.livery) || LIVERIES[0];
  return { type: type.id, livery: livery.id, look: lookOf(type, livery) };
}
