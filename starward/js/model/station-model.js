// The station as numbers, in its own frame: z runs along the spin axis and the docking port opens at +z.
// All three station kinds share this core (hub, port, ring) so docking works the same everywhere. Pure.
import { clamp } from './rng.js';

export const PORT_RADIUS = 64;          // the mouth of the docking port
export const PORT_OUTER_Z = 176;        // where the port opens
export const PORT_INNER_Z = 60;         // the back wall of the bay
export const HUB_RADIUS = 134;
export const HUB_BACK_Z = -152;
export const HUB_FRONT_Z = 178;
export const RING_RADIUS = 390;
export const RING_TUBE = 42;
/** What each kind of station adds to the shared hub: habitat rings { r, z, tube } and a cargo spine behind the hub. */
export const STATION_KINDS = {
  spindle: { name: 'Spindle depot', rings: [], spine: { r: 78, z0: -760 } },
  ring: { name: 'Ring station', rings: [{ r: RING_RADIUS, z: 0, tube: RING_TUBE }], spine: null },
  citadel: { name: 'Citadel', rings: [{ r: RING_RADIUS, z: 0, tube: RING_TUBE }, { r: 250, z: -105, tube: 30 }], spine: null },
};
export const MAX_DOCK_SPEED = 190;      // m/s
export const DOCK_ALIGN = -0.82;        // forward . axis must be below this (heading into the port)
export const ENTRY_ALIGN = -0.5;        // inside the bay, anything pointing roughly inward is let through
export const DOCK_DEPTH_Z = 132;        // the ship is taken in hand once it is this far into the bay
export const GUIDE_REACH = 460;         // the guidance beam: how far out from the hub it reaches along the axis
export const GUIDE_RADIUS = 135;        // and how far off the axis it can still catch a ship
export const GUIDE_SPEED = 160;         // the speed it holds an arriving ship to
export const STATION_CLEARANCE = 500;   // treat the station as a sphere of this radius for mass lock
export const AUTODOCK_RANGE = 14000;
const STANDOFF_RADIUS = 1150;        // the docking computer keeps this far from the axis while beside the station
const AXIS_JOIN_Z = 700;             // and joins the axis no closer to the port than this

/** Where a ship stands relative to the station: { radial, z } from a point in the station's frame. */
export const radialOf = local => Math.hypot(local.x, local.y);

/**
 * What a ship at `local` (station frame) is touching.
 *   'dock'        well inside the bay, slow and heading in: docked
 *   'fast'        inside the bay but over the speed limit
 *   'misaligned'  inside the bay but pointing out of it
 *   'hull'        hit the hub
 *   'ring'        hit a habitat ring
 *   null          clear
 * `align` is the dot product of the ship's forward and the station axis.
 */
export function stationContact(local, speed, align, cruising = false, kind = 'ring') {
  const radial = radialOf(local);
  const inPort = local.z > PORT_INNER_Z && local.z < PORT_OUTER_Z && radial < PORT_RADIUS;
  if (inPort) {
    if (speed > MAX_DOCK_SPEED || cruising) return 'fast';
    if (align > ENTRY_ALIGN) return 'misaligned';
    return local.z < DOCK_DEPTH_Z ? 'dock' : null;     // flying down the bay until the clamps take over
  }
  // the bay is a hole in the hub's front face: the lip in front of the port mouth is not hull
  const inBayMouth = radial < PORT_RADIUS && local.z >= PORT_OUTER_Z;
  if (radial < HUB_RADIUS && local.z > HUB_BACK_Z && local.z < HUB_FRONT_Z && !inBayMouth) return 'hull';
  const shape = STATION_KINDS[kind] || STATION_KINDS.ring;
  for (const ring of shape.rings) {
    const fromTube = radial - ring.r;
    const dz = local.z - ring.z;
    if (fromTube * fromTube + dz * dz < ring.tube * ring.tube) return 'ring';
  }
  if (shape.spine && radial < shape.spine.r && local.z <= HUB_BACK_Z && local.z > shape.spine.z0) return 'hull';
  return null;
}

/** True when a ship at `local` heading along `align` could fly straight in. */
export function clearToEnter(local, speed, align) {
  return align < DOCK_ALIGN && radialOf(local) < PORT_RADIUS - 6 && local.z > 0 && speed <= MAX_DOCK_SPEED;
}

/**
 * The station's guidance beam. A ship in front of the port and heading roughly at it is eased onto the
 * axis and held to a safe speed, so the last few hundred metres forgive a sloppy line.
 * Returns null out of the beam, else { pull: metres per second toward the axis, speedLimit }.
 */
export function portGuidance(local, align) {
  const radial = radialOf(local);
  if (local.z < DOCK_DEPTH_Z || local.z > HUB_FRONT_Z + GUIDE_REACH || radial > GUIDE_RADIUS || align > -0.7) return null;
  // gentle at the edge of its reach, firm at the mouth
  const near = 1 - clamp((local.z - HUB_FRONT_Z) / GUIDE_REACH, 0, 1);
  return { pull: Math.min(radial * 3, 22 + 70 * near), speedLimit: GUIDE_SPEED };
}

/**
 * The docking computer's next waypoint and speed for a ship at `local`.
 * Three legs: get out wide of the station and in front of it, swing onto the axis well clear of the
 * port, then fly down the axis and in.
 */
export function autoDockGoal(local) {
  const radial = radialOf(local);
  const angle = Math.atan2(local.y, local.x);
  const z = local.z;
  // the approach cone: on the axis in front of the port, narrowing towards the mouth
  const onAxis = z > PORT_INNER_Z && radial < Math.min(60, 20 + z * 0.12);
  if (onAxis) return { x: 0, y: 0, z: PORT_INNER_Z, speed: clamp(z * 0.15, 120, 600) };
  if (z >= AXIS_JOIN_Z) return { x: 0, y: 0, z: Math.max(AXIS_JOIN_Z + 200, z - 900), speed: clamp(z * 0.15, 140, 600) };
  // behind, beside or too close in: out past the rings first (leaving the ring plane), then forward
  if (radial < STANDOFF_RADIUS - 150) {
    const offPlane = Math.abs(z) < 120 ? (z >= 0 ? 400 : -400) : z;
    return { x: Math.cos(angle) * STANDOFF_RADIUS, y: Math.sin(angle) * STANDOFF_RADIUS, z: offPlane, speed: 320 };
  }
  return { x: Math.cos(angle) * STANDOFF_RADIUS, y: Math.sin(angle) * STANDOFF_RADIUS, z: AXIS_JOIN_Z + 800, speed: 320 };
}
