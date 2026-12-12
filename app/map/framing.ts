// Which result the map brings into view when the simulator in front changes.

import type { Mode } from '../state/ui';

/**
 * Whether a detonation on the map comes back into view when the simulator in front changes.
 * The accident simulator frames its plume when it comes to the front (MapView), and that
 * takes the view away from the detonation: coming back from it brings the detonation back.
 * The missiles have a globe of their own, so the map is still where it was when they hand
 * over (and the detonation a missile ends in is framed when it arrives).
 */
export function framesDetonationOnSwitch(before: Mode, now: Mode): boolean {
  return before === 'accident' && now === 'detonation';
}
