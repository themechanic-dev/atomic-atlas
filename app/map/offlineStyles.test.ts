import { describe, expect, it } from 'vitest';
import { fontsOf, GLYPH_RANGES, glyphUrls, inlineTileTemplates, OPENFREEMAP_STYLES, tileIndexUrls, type StyleParts } from './offlineStyles';

// Cut-down copies of the two OpenFreeMap styles as they were on 05/12/2026: the same sources,
// different fonts (the dark one names only the regular font).
const GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
const SOURCES = {
  ne2_shaded: { tiles: ['https://tiles.openfreemap.org/natural_earth/ne2sr/{z}/{x}/{y}.png'], maxzoom: 6 },
  openmaptiles: { url: 'https://tiles.openfreemap.org/planet' },
};
const dark: StyleParts = {
  sources: SOURCES,
  glyphs: GLYPHS,
  layers: [{ layout: { 'text-font': ['Noto Sans Regular'] } }, { layout: {} }, {}],
};
const light: StyleParts = {
  sources: SOURCES,
  glyphs: GLYPHS,
  layers: [
    { layout: { 'text-font': ['Noto Sans Regular'] } },
    { layout: { 'text-font': ['Noto Sans Bold'] } },
    { layout: { 'text-font': ['Noto Sans Italic'] } },
    { layout: { 'text-font': ['coalesce', ['get', 'font'], 'Noto Sans Regular'] } },
  ],
};

describe('what an offline area keeps of the styles', () => {
  it('keeps the style of both themes', () => {
    expect(Object.keys(OPENFREEMAP_STYLES).sort()).toEqual(['dark', 'light']);
    expect(new Set(Object.values(OPENFREEMAP_STYLES)).size).toBe(2);
  });

  it('lists the plain font stacks of a style, not expressions', () => {
    expect(fontsOf(dark)).toEqual(['Noto Sans Regular']);
    expect(fontsOf(light).sort()).toEqual(['Noto Sans Bold', 'Noto Sans Italic', 'Noto Sans Regular']);
  });

  it('keeps the fonts of both themes, each range once', () => {
    const urls = glyphUrls([dark, light]);
    expect(urls).toHaveLength(3 * GLYPH_RANGES.length);
    expect(new Set(urls).size).toBe(urls.length);
    // The light theme's bold labels must be there even when the area is downloaded in the dark theme.
    expect(urls).toContain('https://tiles.openfreemap.org/fonts/Noto%20Sans%20Bold/0-255.pbf');
    expect(urls).toContain('https://tiles.openfreemap.org/fonts/Noto%20Sans%20Regular/768-1023.pbf');
  });

  it('downloads the tiles the two themes share only once', () => {
    expect(tileIndexUrls([dark, light])).toEqual(['https://tiles.openfreemap.org/planet']);
    expect(inlineTileTemplates([dark, light], 14)).toEqual([{ template: 'https://tiles.openfreemap.org/natural_earth/ne2sr/{z}/{x}/{y}.png', maxzoom: 6 }]);
  });

  it('gives a source without a maxzoom the deepest zoom of the areas', () => {
    const style: StyleParts = { sources: { a: { tiles: ['https://example.org/{z}/{x}/{y}.png'] } } };
    expect(inlineTileTemplates([style], 14)).toEqual([{ template: 'https://example.org/{z}/{x}/{y}.png', maxzoom: 14 }]);
  });

  it('keeps nothing for a style without fonts or sources', () => {
    expect(glyphUrls([{}])).toEqual([]);
    expect(tileIndexUrls([{}])).toEqual([]);
  });
});
