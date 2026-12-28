// Numbers as people read them: a range whose two ends round to the same text is one value,
// and a dose too small to show reads "below the smallest dose shown", never "0".

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, settings } from '../state/settings';
import { formatDose, formatEffectiveDose, formatPercent, formatRange } from './format';

// English unless a test says otherwise, whatever the language of the machine running the tests.
beforeEach(() => {
  settings.value = { ...DEFAULT_SETTINGS, language: 'en' };
});
afterEach(() => {
  settings.value = { ...DEFAULT_SETTINGS };
});

describe('formatDose', () => {
  it('shows rad with gray alongside', () => {
    expect(formatDose(450)).toBe('450 rad (4.5 Gy)');
    expect(formatDose(0.0139)).toBe('0.0139 rad (0.000139 Gy)');
    expect(formatDose(0.001)).toBe('0.001 rad (0.00001 Gy)');
  });

  it('never shows a dose too small to read as 0', () => {
    // "<" is held to its number by a no-break space (U+00A0).
    // Before: 1.5e-5 rad read "0.000015 rad (0 Gy)" and 1e-8 rad read "0 rad (0 Gy)".
    expect(formatDose(1.5e-5)).toBe('<\u00a00.001 rad (<\u00a00.00001 Gy)');
    expect(formatDose(1e-8)).toBe('<\u00a00.001 rad (<\u00a00.00001 Gy)');
    expect(formatDose(0)).toBe('<\u00a00.001 rad (<\u00a00.00001 Gy)');
    expect(formatDose(Number.NaN)).toBe('–');
  });
});

describe('formatRange', () => {
  it('shows both ends when they read differently', () => {
    expect(formatRange(120, 450, formatDose)).toBe('120 rad (1.2 Gy) – 450 rad (4.5 Gy)');
    expect(formatRange(1e-5, 0.0139, formatDose)).toBe('<\u00a00.001 rad (<\u00a00.00001 Gy) – 0.0139 rad (0.000139 Gy)');
  });

  it('shows one value when both ends read the same', () => {
    // Far from the burst the initial dose is a tiny fraction of a rad at either end.
    expect(formatRange(1e-10, 4e-10, formatDose)).toBe('<\u00a00.001 rad (<\u00a00.00001 Gy)');
    // 7 km from Nagasaki: this pair read "0 rad (0 Gy) – 0.000015 rad (0 Gy)".
    expect(formatRange(2e-7, 1.5e-5, formatDose)).toBe('<\u00a00.001 rad (<\u00a00.00001 Gy)');
  });

  it('follows the language for the numbers', () => {
    settings.value = { ...DEFAULT_SETTINGS, language: 'el' };
    expect(formatRange(1.5, 2.5, formatDose)).toBe('1,5 rad (0,015 Gy) – 2,5 rad (0,025 Gy)');
    expect(formatRange(1e-10, 4e-10, formatDose)).toBe('<\u00a00,001 rad (<\u00a00,00001 Gy)');
  });
});

describe('formatEffectiveDose', () => {
  it('shows the smallest dose it can in the language of the app', () => {
    expect(formatEffectiveDose(2.5e-6)).toBe('2.5 µSv');
    expect(formatEffectiveDose(1e-9)).toBe('<\u00a00.1 µSv');
    settings.value = { ...DEFAULT_SETTINGS, language: 'el' };
    // Before: "< 0.1 µSv" with a point in Greek, where every other number has a comma.
    expect(formatEffectiveDose(1e-9)).toBe('<\u00a00,1 µSv');
  });
});

describe('formatPercent', () => {
  it('writes the release shares of the Accidents tab in the language of the app', () => {
    // The buttons read "0.1 %" with a point in Greek too (`${scale * 100} %`).
    expect([0.001, 0.01, 0.1].map(formatPercent)).toEqual(['0.1 %', '1 %', '10 %']);
    settings.value = { ...DEFAULT_SETTINGS, language: 'el' };
    expect([0.001, 0.01, 0.1].map(formatPercent)).toEqual(['0,1 %', '1 %', '10 %']);
  });
});
