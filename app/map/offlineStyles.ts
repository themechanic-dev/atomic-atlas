// The parts of the detailed map's styles that an offline area keeps.
//
// The dark and the light style of OpenFreeMap read the same tiles; they differ in the style
// itself and in the fonts. An area keeps the style and the fonts of BOTH themes, so the map
// shows offline in whichever theme the user has (before 1.8.5 an area kept only the theme it
// was downloaded in, and the other theme stayed blank offline).

import type { Theme } from '../state/settings';

export const OPENFREEMAP_STYLES: Record<Theme, string> = {
  dark: 'https://tiles.openfreemap.org/styles/dark',
  light: 'https://tiles.openfreemap.org/styles/liberty',
};

/** Font ranges the map's labels use: Latin, Greek and common symbols. */
export const GLYPH_RANGES = ['0-255', '256-511', '768-1023', '1024-1279', '7936-8191', '8192-8447', '8448-8703'];

export interface StyleParts {
  sources?: Record<string, { url?: string; tiles?: string[]; maxzoom?: number }>;
  glyphs?: string;
  layers?: Array<{ layout?: { 'text-font'?: unknown } }>;
}

/** The font stacks named in a style (only plain lists: an expression cannot be listed ahead). */
export function fontsOf(style: StyleParts): string[] {
  const fonts = new Set<string>();
  for (const layer of style.layers ?? []) {
    const f = layer.layout?.['text-font'];
    if (Array.isArray(f) && f.length > 0 && f.every((x) => typeof x === 'string')) fonts.add((f as string[]).join(','));
  }
  return [...fonts];
}

/** The addresses of every font range the styles need, each once. */
export function glyphUrls(styles: StyleParts[]): string[] {
  const urls = new Set<string>();
  for (const style of styles) {
    if (typeof style.glyphs !== 'string') continue;
    for (const font of fontsOf(style)) {
      for (const range of GLYPH_RANGES) urls.add(style.glyphs.replace('{fontstack}', encodeURIComponent(font)).replace('{range}', range));
    }
  }
  return [...urls];
}

/** The tile indexes (TileJSON addresses) of the styles' sources, each once. */
export function tileIndexUrls(styles: StyleParts[]): string[] {
  const urls = new Set<string>();
  for (const style of styles) for (const source of Object.values(style.sources ?? {})) if (source.url) urls.add(source.url);
  return [...urls];
}

/** The tile address templates written straight in the styles' sources, each once, with their deepest zoom. */
export function inlineTileTemplates(styles: StyleParts[], fallbackMaxzoom: number): Array<{ template: string; maxzoom: number }> {
  const seen = new Map<string, number>();
  for (const style of styles) {
    for (const source of Object.values(style.sources ?? {})) {
      for (const template of source.tiles ?? []) seen.set(template, Math.max(seen.get(template) ?? 0, source.maxzoom ?? fallbackMaxzoom));
    }
  }
  return [...seen].map(([template, maxzoom]) => ({ template, maxzoom }));
}
