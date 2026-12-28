import { describe, expect, it } from 'vitest';
import { DEFAULT_ACCIDENT_FORM } from './accident';
import { parseSession } from './session';

const withWind = (wind10Ms: unknown) => parseSession(JSON.stringify({ accident: { form: { wind10Ms } } }))?.accident.form.wind10Ms;

describe('parseSession', () => {
  it('keeps a stored wind only within the limits of the wind field (0.5 to 30 m/s)', () => {
    expect(withWind(12)).toBe(12);
    expect(withWind(0.5)).toBe(0.5);
    expect(withWind(30)).toBe(30);
    // Before: 0 was kept, and with no wind the read-out said the plume arrives after "Infinity:NaN min".
    expect(withWind(0)).toBe(DEFAULT_ACCIDENT_FORM.wind10Ms);
    expect(withWind(0.2)).toBe(DEFAULT_ACCIDENT_FORM.wind10Ms);
    expect(withWind(200)).toBe(DEFAULT_ACCIDENT_FORM.wind10Ms);
    expect(withWind('4')).toBe(DEFAULT_ACCIDENT_FORM.wind10Ms);
  });
});
