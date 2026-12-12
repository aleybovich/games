// Search and rescue: what each stranded person looks like. Skin, hair, clothes and build are drawn from short
// lists so that no two people of a party look alike (hair: short, long, a bun, a ponytail, curls, a beanie, a cap;
// long or short sleeves; trousers or shorts); the life jacket is always the same bright orange. Pure.

export const JACKET = Object.freeze({ color: 0xff5a14, dark: 0xc23c08, strip: 0xf4f1c8, strap: 0x23262b });

const SKINS = Object.freeze([0xf1c7a2, 0xdba77a, 0xb57a4f, 0x7a4f35, 0xf6d8bf, 0x9a6441]);
const HAIRS = Object.freeze([0x2b1d14, 0x5c3b1e, 0xc2912f, 0x9a9a94, 0xa8421f, 0x14110f]);
const HAIR_STYLES = Object.freeze(['short', 'long', 'bun', 'ponytail', 'curly', 'beanie', 'cap']);
const SLEEVES = Object.freeze(['long', 'short']);
const LEGS = Object.freeze(['trousers', 'trousers', 'shorts']);
const HATS = Object.freeze([0xd23a2e, 0x2f6fb0, 0xf0b323, 0x2f8f6b]);
const SHIRTS = Object.freeze([0x2f6fb0, 0xc9463c, 0x2f8f6b, 0xe9e4d6, 0x7a4fa3, 0xe0a52c]);
const TROUSERS = Object.freeze([0x2f3b52, 0x4d4338, 0x5c6b3a, 0x25262c, 0x77705f]);
const BOOTS = Object.freeze([0x2a221c, 0x7a4e27, 0xe3b21f, 0x3d4a3a]);
const HEIGHT = Object.freeze({ min: 0.93, spread: 0.14 });
const BUILD = Object.freeze({ min: 0.92, spread: 0.2 });

/** Takes one element out of a pool at random; the pool is refilled from `list` when it runs dry. */
function draw(pool, list, rand) {
  if (!pool.length) pool.push(...list);
  const index = Math.min(pool.length - 1, Math.floor(rand() * pool.length));
  return pool.splice(index, 1)[0];
}

function pickOf(list, rand) {
  return list[Math.min(list.length - 1, Math.floor(rand() * list.length))];
}

/**
 * crowdLooks(count, rand) -> [{ skin, hair, hairStyle, hat, shirt, sleeves, trousers, legs, boots, height, build }]
 * Colours are sRGB hex; height and build scale the figure (about 0.93 to 1.07 tall, 0.92 to 1.12 broad). Skin,
 * hair style and shirt differ from person to person as long as the lists last.
 */
export function crowdLooks(count, rand) {
  const pools = { skin: [], style: [], shirt: [] };
  const looks = [];
  for (let i = 0; i < count; i++) {
    looks.push({
      skin: draw(pools.skin, SKINS, rand),
      hair: pickOf(HAIRS, rand),
      hairStyle: draw(pools.style, HAIR_STYLES, rand),
      hat: pickOf(HATS, rand),
      shirt: draw(pools.shirt, SHIRTS, rand),
      trousers: pickOf(TROUSERS, rand),
      boots: pickOf(BOOTS, rand),
      sleeves: pickOf(SLEEVES, rand),
      legs: pickOf(LEGS, rand),
      height: HEIGHT.min + rand() * HEIGHT.spread,
      build: BUILD.min + rand() * BUILD.spread,
    });
  }
  return looks;
}

/** The mechanic: navy overalls, a red cap, work boots (and the life jacket anybody on the water wears). */
export const MECHANIC_LOOK = Object.freeze({
  skin: 0xdba77a, hair: 0x5c3b1e, hairStyle: 'cap', hat: 0xd23a2e, shirt: 0x2f3b52, trousers: 0x2f3b52, boots: 0x2a221c,
  sleeves: 'long', legs: 'trousers', height: 1.0, build: 1.05,
});
