import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { installPolyfills } from '../app/polyfills';

// The app runs on Android WebView 94 and newer (capacitor.config.json). What a library calls
// from a newer one must be filled in, or styled another way, there (12/12, before 1.8.6).
const root = new URL('..', import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, root), 'utf8');

describe('Array.prototype.toSorted on a WebView older than 110', () => {
  const native = Object.getOwnPropertyDescriptor(Array.prototype, 'toSorted');
  afterEach(() => {
    if (native) Object.defineProperty(Array.prototype, 'toSorted', native);
  });

  const withoutNative = (): void => {
    delete (Array.prototype as { toSorted?: unknown }).toSorted;
    installPolyfills();
  };

  it('is added when missing: a sorted copy, the original kept', () => {
    withoutNative();
    const keys = ['SHIFT', 'CTRL', 'ALT'];
    // What Cesium does with the modifiers when the 3D globe starts.
    expect(keys.toSorted().join('+')).toBe('ALT+CTRL+SHIFT');
    expect(keys).toEqual(['SHIFT', 'CTRL', 'ALT']);
    expect([10, 9, 100].toSorted((a, b) => a - b)).toEqual([9, 10, 100]);
    expect(() => [2, 1].toSorted(5 as never)).toThrow(TypeError);
  });

  it('does not show up when an array is walked', () => {
    withoutNative();
    const seen: string[] = [];
    for (const key in [1, 2]) seen.push(key);
    expect(seen).toEqual(['0', '1']);
    expect(Object.getOwnPropertyDescriptor(Array.prototype, 'toSorted')?.enumerable).toBe(false);
  });

  it('never replaces the browser’s own', () => {
    expect(native?.value).toBeTypeOf('function');
    installPolyfills();
    expect(Array.prototype.toSorted).toBe(native?.value);
  });

  it('is loaded before anything else in the page', () => {
    const imports = read('app/main.tsx').match(/^import .*$/gm) ?? [];
    expect(imports[0]).toBe("import './polyfills';");
  });
});

describe('color-mix() on a WebView older than 111', () => {
  const css = read('app/styles/app.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const start = css.indexOf('@supports not (color: color-mix(');
  const fallback = css.slice(start);
  const rules = [...css.slice(0, start).matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((match) => ({
    selectors: (match[1] ?? '').split(',').map((part) => part.trim()),
    body: match[2] ?? '',
  }));

  it('has solid colours for every rule that mixes them', () => {
    expect(start).toBeGreaterThan(0);
    const mixing = rules.filter((rule) => rule.body.includes('color-mix('));
    expect(mixing.length).toBeGreaterThan(5);
    for (const selector of mixing.flatMap((rule) => rule.selectors)) {
      expect(fallback, selector).toContain(selector);
    }
    // Inside the block, only colours an old WebView knows.
    expect(fallback.slice(fallback.indexOf('{'))).not.toContain('color-mix(');
  });

  it('keeps the look of the variants of the rules it changes', () => {
    // The block's .swatch comes after .swatch-fireball, so on an old WebView it won over the
    // fireball's own background (second review, 12/12): a variant that sets a property the
    // block changes is set again after it, inside the block.
    const names = (body: string) =>
      body.split(';').map((declaration) => declaration.split(':')[0]?.trim() ?? '').filter(Boolean);
    const block = [...fallback.slice(fallback.indexOf('{') + 1).matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((match) => ({
      selectors: (match[1] ?? '').split(',').map((part) => part.trim()),
      body: match[2] ?? '',
    }));
    let variants = 0;
    block.forEach((changed, at) => {
      const changes = names(changed.body);
      for (const selector of changed.selectors) {
        for (const rule of rules) {
          for (const variant of rule.selectors) {
            if (!variant.startsWith(selector + '-')) continue;
            if (!names(rule.body).some((name) => changes.includes(name))) continue;
            variants++;
            const again = block.findIndex((later) => later.selectors.includes(variant));
            expect(again, variant).toBeGreaterThan(at);
          }
        }
      }
    });
    expect(variants).toBeGreaterThan(0);
  });
});
