import type { EffectRing } from '@physics/detonation';
import type { Point } from 'geojson';
import { describe, expect, it } from 'vitest';
import { cloudPathFeatures, inwardAnchor, ringLabelAnchor, ringLabelFeatures } from './overlays';

const AT = { lng: 30, lat: 25 };
const ring = (id: string, radiusM: number): EffectRing => ({ id, radiusM }) as unknown as EffectRing;
const RINGS = [ring('blast5', 3100), ring('blast2', 5500), ring('burn2', 5850), ring('burn1', 7810), ring('blast1', 9070)];
const labels = (windTowardsDeg?: number) =>
  ringLabelFeatures(AT, RINGS, (r) => r.id, windTowardsDeg).features.map((f) => ({
    lng: (f.geometry as Point).coordinates[0],
    lat: (f.geometry as Point).coordinates[1],
    anchor: f.properties?.anchor as string,
  }));

describe('ring labels', () => {
  it('sit on the east side, reading to the right, when there is no wind', () => {
    for (const l of labels()) {
      expect(l.lng).toBeGreaterThan(AT.lng);
      expect(l.anchor).toBe('left');
    }
  });

  it('keep away from a cloud carried east: all on the west side, reading to the left', () => {
    for (const l of labels(90)) {
      expect(l.lng).toBeLessThan(AT.lng);
      expect(l.anchor).toBe('right');
    }
  });

  it('keep away from a cloud carried north: all south of ground zero', () => {
    for (const l of labels(0)) expect(l.lat).toBeLessThan(AT.lat);
  });
});

describe("the cloud's path", () => {
  const result = (speedMs: number, towardsDeg: number) =>
    ({ fallout: { wind: { speedMs, towardsDeg }, path: { firstDayM: speedMs * 86400, halfWidthM: (x: number) => 2000 + x / 50 } } }) as never;
  const ring = (r: ReturnType<typeof cloudPathFeatures>) => r.features[0]!.geometry.coordinates[0]!;

  it('runs downwind for a day: a cloud carried east ends far east of ground zero', () => {
    const coords = ring(cloudPathFeatures(AT, result(6.7, 90)));
    const east = Math.max(...coords.map((c) => c[0]!));
    // 6.7 m/s for 24 h is 579 km; a degree of longitude at 25° N is about 101 km.
    expect(east - AT.lng).toBeGreaterThan(5.5);
    expect(Math.min(...coords.map((c) => c[0]!))).toBeGreaterThan(AT.lng - 0.05);
  });

  it('is cut where the cloud has got to during playback', () => {
    const coords = ring(cloudPathFeatures(AT, result(6.7, 90), 20_000));
    expect(Math.max(...coords.map((c) => c[0]!)) - AT.lng).toBeLessThan(0.3);
  });

  it('is not drawn in calm air', () => {
    expect(cloudPathFeatures(AT, result(0, 180)).features).toHaveLength(0);
  });
});

describe("the label at the far end of the cloud's path", () => {
  it('reads back over the band, towards ground zero, whichever way it points on screen', () => {
    expect(inwardAnchor(0)).toBe('top');
    expect(inwardAnchor(45)).toBe('top-right');
    expect(inwardAnchor(90)).toBe('right');
    expect(inwardAnchor(135)).toBe('bottom-right');
    expect(inwardAnchor(180)).toBe('bottom');
    expect(inwardAnchor(225)).toBe('bottom-left');
    expect(inwardAnchor(270)).toBe('left');
    expect(inwardAnchor(315)).toBe('top-left');
  });

  it('takes the nearest of the eight sides, and any angle, the map turned or not', () => {
    expect(inwardAnchor(80)).toBe('right');
    expect(inwardAnchor(22)).toBe('top');
    expect(inwardAnchor(23)).toBe('top-right');
    expect(inwardAnchor(350)).toBe('top');
    expect(inwardAnchor(-90)).toBe('left');
    expect(inwardAnchor(450)).toBe('right');
    expect(inwardAnchor(90 - 400)).toBe(inwardAnchor(90 - 40));
  });
});

describe('which way a ring label reads on screen', () => {
  const label = '3rd degree burns · 4.86 km';

  it('reads outwards, away from ground zero, where it fits', () => {
    expect(ringLabelAnchor(700, 500, label, 1600)).toBe('left'); // east of ground zero: text to the right
    expect(ringLabelAnchor(300, 500, label, 1600)).toBe('right'); // west: text to the left
  });

  it('reads inwards when outwards would run off the edge (rings filling a portrait phone, 12/12)', () => {
    expect(ringLabelAnchor(60, 195, label, 390)).toBe('left');
    expect(ringLabelAnchor(330, 195, label, 390)).toBe('right');
  });

  it('takes the side with more room when it fits neither way', () => {
    const long = 'x'.repeat(60);
    expect(ringLabelAnchor(40, 160, long, 320)).toBe('left');
    expect(ringLabelAnchor(280, 160, long, 320)).toBe('right');
  });

  it('never runs a fitting label off the screen, at any phone width', () => {
    const textPx = Math.min(label.length * 7.2, 14 * 12.5) + 6.25; // wrapped at 14 em
    for (const width of [320, 360, 390, 411]) {
      for (let x = 0; x <= width; x += 5) {
        const anchor = ringLabelAnchor(x, width / 2, label, width);
        const fitsSomewhere = x + textPx + 6 <= width || x - textPx - 6 >= 0;
        if (!fitsSomewhere) continue;
        if (anchor === 'left') expect(x + textPx + 6).toBeLessThanOrEqual(width);
        else expect(x - textPx - 6).toBeGreaterThanOrEqual(0);
      }
    }
  });
});
