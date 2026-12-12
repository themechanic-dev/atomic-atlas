// Which result the map brings into view when the simulator in front changes.

import type { Mode } from '../state/ui';

/**
 * Whether a detonation on the map comes back into view when the simulator in front changes.
 * The accident simulator frames its plume when it comes to the front (MapView), and that
 * takes the view away from the detonation: coming back from it brings the detonation back.
 * Only then (`plumeMovedView`): passing through the accident simulator without a plume leaves
 * the view, and the user's zoom, as it was. The missiles have a globe of their own, so the map
 * is still where it was when they hand over (and the detonation a missile ends in is framed
 * when it arrives). A detonation whose result came in while another simulator was in front
 * (`unframedResult`: it is framed only in the detonation simulator) is framed on the way back.
 */
export function framesDetonationOnSwitch(before: Mode, now: Mode, plumeMovedView: boolean, unframedResult = false): boolean {
  if (now !== 'detonation' || before === 'detonation') return false;
  return unframedResult || (before === 'accident' && plumeMovedView);
}
