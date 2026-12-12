import { describe, expect, it } from 'vitest';
import { framesDetonationOnSwitch } from './framing';

describe('framing when the simulator in front changes', () => {
  it('brings the detonation back into view when coming back from the accident simulator', () => {
    expect(framesDetonationOnSwitch('accident', 'detonation')).toBe(true);
  });

  it('leaves the view alone coming back from the missile globe, which never moved the map', () => {
    expect(framesDetonationOnSwitch('missiles', 'detonation')).toBe(false);
  });

  it('never frames the detonation when another simulator comes to the front', () => {
    expect(framesDetonationOnSwitch('detonation', 'accident')).toBe(false);
    expect(framesDetonationOnSwitch('detonation', 'missiles')).toBe(false);
    expect(framesDetonationOnSwitch('missiles', 'accident')).toBe(false);
  });

  it('does nothing when the simulator in front stays the same', () => {
    expect(framesDetonationOnSwitch('detonation', 'detonation')).toBe(false);
    expect(framesDetonationOnSwitch('accident', 'accident')).toBe(false);
  });
});
