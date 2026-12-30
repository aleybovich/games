// The tip about rockets: what it says is what the aim help in use makes true. Pure.
import { MISSILE } from './config.js';

const press = touch => (touch ? 'tap Rkt.' : 'press G.');
const km = metres => `${(metres / 1000).toFixed(1)} km`;
/** kind: 'air' | 'ground', what is marked. aim: the setting, 'full' or another. */
export function rocketTip(kind, aim, touch) {
  if (kind === 'ground') {
    return aim === 'full'
      ? `Rockets hit things on the ground: turn the nose onto the marked one, ${MISSILE.ROCKET_ASSIST_MIN_M} m to ${km(MISSILE.ROCKET_ASSIST_MAX_M)} away. When the ring on it is bright amber, ${press(touch)}`
      : `Rockets hit things on the ground: they fall where the amber ring is. When it lies on the marked one, ${press(touch)}`;
  }
  if (aim !== 'full') return 'Rockets fly straight along the nose with Light aim help: keep them for ground targets.';
  return 'Rockets: get behind the marked drone, about 500 m to 1.1 km back. When the amber ring holds steady on it, ' + press(touch);
}
