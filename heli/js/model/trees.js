// The six kinds of tree, and the solid each one is. The shapes are the designer's (model/flora/): this file runs
// them once through the emitter (flora-kit.js) and measures them, so the stem and the crown the simulation flies
// against are the drawn tree's own: a corrected shape changes its solid with no number typed here. A tree in a
// batch (plants.js) is a kind, a height `h` in metres and a stretch `wide`: the shape is drawn h tall and
// wide * h / (its own height) times as wide as designed, and every share below is of h. Pure.
import { build as oak } from './flora/oak.js';
import { build as birch } from './flora/birch.js';
import { build as spruce } from './flora/spruce.js';
import { build as poplar } from './flora/poplar.js';
import { build as willow } from './flora/willow.js';
import { build as apple } from './flora/apple.js';
import { measureFlora } from './flora-kit.js';

export const TREE = { oak: 0, birch: 1, spruce: 2, poplar: 3, willow: 4, apple: 5 };
export const TREE_NAMES = ['oak', 'birch', 'spruce', 'poplar', 'willow', 'apple'];
export const TREE_BUILD = [oak, birch, spruce, poplar, willow, apple];
export const TREE_KINDS = TREE_BUILD.length;
/** Each kind is drawn in this many of the designer's variants (a tile's trees of a kind share one: scenery-flora.js). */
export const TREE_VARIANTS = 2;
/**
 * How tall each kind stands, metres, least and most: round the size the designer drew it at (an oak 12 m, a birch
 * 15.5, a spruce 17.4, a poplar 22, a willow 10.1, an apple tree 5).
 */
export const TREE_SIZE = [[9, 14], [11, 16.5], [11, 18.5], [15, 22], [7, 11], [3.4, 5.6]];
export const TREE_MOST_H = 22;        // no tree's height is more than this (the tallest poplar)
const HALF_WIDTH_OF_REACH = 0.8;      // the far form's crown is this much of the silhouette's reach wide: its mean, not its longest bough
const FOOT_SLACK_M = 0.05;

const measured = TREE_BUILD.map(build => measureFlora(build, TREE_VARIANTS));
/** The height each shape was designed at, metres: the picture divides the shape by it. */
export const TREE_DESIGN_H = measured.map(m => m.height);
/** How far the crown's furthest leaf is from the stem, as a share of the height: the crown the simulation hits. */
export const TREE_REACH = measured.map(m => m.reach / m.height);
/** How far over its height a kind's top leaf stands (nothing: a shape is measured to its top). */
export const TREE_TOP = measured.map(() => 1);
/** Where each kind's crown begins, and how thick its stem is at the foot, as shares of the height. */
export const TREE_CROWN_FOOT = measured.map(m => Math.max(0, m.crownFoot - FOOT_SLACK_M) / m.height);
export const TREE_STEM = measured.map(m => m.stem / m.height);
/** Half the crown's width as a share of the height: how wide the far form is drawn. */
export const TREE_HALF_WIDTH = measured.map(m => HALF_WIDTH_OF_REACH * m.bodyReach / m.height);
/** The mean colour of each kind's leaves (display values squared): what its far form is painted. */
export const TREE_LEAF_COLOUR = measured.map(m => m.colour);

/** A kind's height for a number 0..1. */
export const treeHeight = (kind, t) => TREE_SIZE[kind][0] + (TREE_SIZE[kind][1] - TREE_SIZE[kind][0]) * t;
