// Numbers as people read them: a range whose two ends round to the same text is one value.

import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, settings } from '../state/settings';
import { formatDose, formatRange } from './format';

afterEach(() => {
  settings.value = { ...DEFAULT_SETTINGS };
});

describe('formatRange', () => {
  it('shows both ends when they read differently', () => {
    expect(formatRange(120, 450, formatDose)).toBe('120 rad (1.2 Gy) – 450 rad (4.5 Gy)');
  });

  it('shows one value when both ends round to the same text', () => {
    // Far from the burst the initial dose is a tiny fraction of a rad at either end.
    expect(formatRange(1e-10, 4e-10, formatDose)).toBe('0 rad (0 Gy)');
    expect(formatRange(0, 0, formatDose)).toBe('0 rad (0 Gy)');
  });

  it('follows the language for the numbers', () => {
    settings.value = { ...DEFAULT_SETTINGS, language: 'el' };
    expect(formatRange(1.5, 2.5, formatDose)).toBe('1,5 rad (0,015 Gy) – 2,5 rad (0,025 Gy)');
    expect(formatRange(1e-10, 4e-10, formatDose)).toBe('0 rad (0 Gy)');
  });
});
