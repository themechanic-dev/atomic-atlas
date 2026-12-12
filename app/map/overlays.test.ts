import type { EffectRing } from '@physics/detonation';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { Point } from 'geojson';
import { describe, expect, it } from 'vitest';
import {
  cloudPathFeatures,
  inwardAnchor,
  ringLabelAnchor,
  ringLabelFeatures,
  ringLabelHeightPx,
  ringLabelVertical,
  ringLabelWidthPx,
} from './overlays';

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

  it('keeps clear of the panel on a wide window: under it counts as off the screen (second eye, 12/12)', () => {
    // 1600 px window, panel over the left 412 px, ground zero at 1000 px: a west label at
    // 520 px reading left would end under the panel, so it reads inwards over its ring.
    expect(ringLabelAnchor(520, 1000, label, 1600)).toBe('right');
    expect(ringLabelAnchor(520, 1000, label, 1600, 412)).toBe('left');
    // Far enough from the panel it still reads outwards.
    expect(ringLabelAnchor(700, 1000, label, 1600, 412)).toBe('right');
  });

  it('takes the side with more room when it fits neither way', () => {
    const long = 'x'.repeat(60);
    expect(ringLabelAnchor(40, 160, long, 320)).toBe('left');
    expect(ringLabelAnchor(280, 160, long, 320)).toBe('right');
  });

  it('never runs a fitting label off the screen, at any phone width', () => {
    for (const text of [label, 'Εγκαύματα 1ου βαθμού · 3,56 km', '450 rad · 1,21 km']) {
      const textPx = ringLabelWidthPx(text) + 6.25;
      for (const width of [320, 360, 390, 411]) {
        for (let x = 0; x <= width; x += 5) {
          const anchor = ringLabelAnchor(x, width / 2, text, width);
          const fitsSomewhere = x + textPx + 6 <= width || x - textPx - 6 >= 0;
          if (!fitsSomewhere) continue;
          if (anchor === 'left') expect(x + textPx + 6).toBeLessThanOrEqual(width);
          else expect(x - textPx - 6).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });

  it('measures a label as MapLibre draws it: one line up to 14 em, longer ones wrapped into even lines', () => {
    // One line: 290 units of Noto Sans Regular at 24 px, drawn at 12.5 px (measured on screen: 153 px).
    expect(ringLabelWidthPx('3rd-degree burns · 2.47 km')).toBeCloseTo(151.0, 1);
    // 359 units is more than 14 em (336), so two lines: “Εγκαύματα 1ου” / “βαθμού · 3,56 km”,
    // the wider 188 units (seen on the S22, 12/12: about 97 px).
    expect(ringLabelWidthPx('Εγκαύματα 1ου βαθμού · 3,56 km')).toBeCloseTo((188 * 12.5) / 24, 5);
    expect(ringLabelWidthPx('')).toBe(0);
    // A character the font table lacks counts as wide as the widest letters.
    expect(ringLabelWidthPx('\u4e00')).toBeCloseTo((14 * 12.5) / 24, 5);
  });

  it('keeps a wrapped Greek label reading outwards where its two short lines fit (S22, 12/12)', () => {
    // A 411 px wide phone, ground zero at 206 px, the 1st-degree burns label's point at 130 px:
    // the label is two lines of about 98 px, which fit to the left. It read inwards across
    // ground zero while its width was taken as one 175 px line.
    expect(ringLabelAnchor(130, 206, 'Εγκαύματα 1ου βαθμού · 3,56 km', 411)).toBe('right');
    expect(ringLabelAnchor(282, 206, 'Εγκαύματα 1ου βαθμού · 3,56 km', 411)).toBe('left');
  });
});

describe('whether a ring label hangs below or sits above its point', () => {
  const greek = 'Εγκαύματα 1ου βαθμού · 4,1 km';
  const english = '3rd-degree burns · 2.47 km';

  it('measures a label as tall as its lines (1.2 em each)', () => {
    expect(ringLabelHeightPx(english)).toBeCloseTo(15, 5);
    expect(ringLabelHeightPx(greek)).toBeCloseTo(30, 5);
  });

  it('hangs below a point at the top of the map, so its first line is not under the top bar (12/12)', () => {
    // 1600×900 window zoomed in on Nagasaki: the 1st-degree burns label's point 8 px from the top.
    expect(ringLabelVertical(8, greek, 0, 900)).toBe('top');
    expect(ringLabelVertical(450, greek, 0, 900)).toBeNull();
    expect(ringLabelVertical(895, greek, 0, 900)).toBe('bottom');
  });

  it('keeps clear of the panel over the bottom of a phone’s map', () => {
    // 390×844 phone, the panel over the bottom 46 % (388 px): the map is free down to 456 px.
    expect(ringLabelVertical(450, greek, 0, 456)).toBe('bottom');
    expect(ringLabelVertical(300, greek, 0, 456)).toBeNull();
  });

  it('never puts a label whose point is on the free map partly off it, where it fits', () => {
    for (const text of [greek, english]) {
      const h = ringLabelHeightPx(text);
      for (const [top, bottom] of [[0, 900], [0, 456], [0, 844], [0, 40]] as const) {
        for (let y = top; y <= bottom; y += 1) {
          const v = ringLabelVertical(y, text, top, bottom);
          const box = v === 'top' ? [y, y + h] : v === 'bottom' ? [y - h, y] : [y - h / 2, y + h / 2];
          const fitsCentred = y - h / 2 - 6 >= top && y + h / 2 + 6 <= bottom;
          if (v !== null || fitsCentred) {
            expect(box[0]).toBeGreaterThanOrEqual(top);
            expect(box[1]).toBeLessThanOrEqual(bottom);
          }
          if (fitsCentred) expect(v).toBeNull();
        }
      }
    }
  });
});

describe('the label font table', () => {
  it('matches the font the map draws labels with', () => {
    // Fails when app/public/fonts changes without running scripts/label-glyph-advances.mjs.
    expect(() => execFileSync(process.execPath, [fileURLToPath(new URL('../../scripts/label-glyph-advances.mjs', import.meta.url)), '--check'], { stdio: 'pipe' })).not.toThrow();
  });
});
