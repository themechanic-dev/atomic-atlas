import { describe, expect, it } from 'vitest';
import { framesDetonationOnSwitch } from './framing';

describe('framing when the simulator in front changes', () => {
  it('brings the detonation back into view when coming back from the accident simulator, whose plume moved the view', () => {
    expect(framesDetonationOnSwitch('accident', 'detonation', true)).toBe(true);
  });

  it('leaves the view, and the zoom, alone after passing through the accident simulator without a plume', () => {
    expect(framesDetonationOnSwitch('accident', 'detonation', false)).toBe(false);
  });

  it('leaves the view alone coming back from the missile globe, which never moved the map', () => {
    expect(framesDetonationOnSwitch('missiles', 'detonation', false)).toBe(false);
    expect(framesDetonationOnSwitch('missiles', 'detonation', true)).toBe(false);
  });

  it('never frames the detonation when another simulator comes to the front', () => {
    for (const moved of [false, true]) {
      expect(framesDetonationOnSwitch('detonation', 'accident', moved)).toBe(false);
      expect(framesDetonationOnSwitch('detonation', 'missiles', moved)).toBe(false);
      expect(framesDetonationOnSwitch('missiles', 'accident', moved)).toBe(false);
    }
  });

  it('does nothing when the simulator in front stays the same', () => {
    expect(framesDetonationOnSwitch('detonation', 'detonation', true)).toBe(false);
    expect(framesDetonationOnSwitch('accident', 'accident', true)).toBe(false);
  });
});
