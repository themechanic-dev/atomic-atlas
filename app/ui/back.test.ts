import { describe, expect, it } from 'vitest';
import { CLOSABLE, closeTopmost, type BackPage } from './back';

/** An element in the page, as much of it as the selectors look at. */
interface Element {
  classes: string[];
  role?: string;
  /** The classes of its parent. */
  parent?: string[];
  /** False in a hidden view (display: none): no boxes. */
  shown?: boolean;
}

const dialog: Element = { classes: ['dialog'], role: 'dialog', parent: ['dialog-backdrop'] };
const readOut: Element = { classes: ['maplibregl-popup', 'maplibregl-popup-anchor-bottom'] };
/** CesiumJS's credits window: in the page all the time, hidden until asked for. */
const cesiumCredits: Element = { classes: ['cesium-credit-lightbox'], role: 'dialog', parent: ['cesium-credit-lightbox-overlay'], shown: false };
/** A read-out left open on the map, hidden while the globe's tabs are open. */
const hiddenReadOut: Element = { ...readOut, shown: false };

/** `.a`, `[role="b"]` or both together, against one element's classes and role. */
function matchesOne(selector: string, classes: string[], role?: string): boolean {
  // Anything else, a space (any descendant) among it, is not understood: better an error than a wrong match.
  const rest = selector.replace(/\.([\w-]+)|\[role="([\w-]+)"\]/g, '');
  if (rest !== '' || selector === '') throw new Error(`selector not understood here: ${selector}`);
  for (const match of selector.matchAll(/\.([\w-]+)|\[role="([\w-]+)"\]/g)) {
    if (match[1] && !classes.includes(match[1])) return false;
    if (match[2] && role !== match[2]) return false;
  }
  return true;
}

/** A list of `X` or `parent > X` selectors, against one element. */
function matches(selector: string, element: Element): boolean {
  return selector.split(',').some((part) => {
    const [first, second, ...more] = part.trim().split(/\s*>\s*/);
    if (first === undefined || more.length > 0) throw new Error(`selector not understood here: ${part}`);
    if (second === undefined) return matchesOne(first, element.classes, element.role);
    return !!element.parent && matchesOne(first, element.parent) && matchesOne(second, element.classes, element.role);
  });
}

function page(open: Element[]): BackPage & { sent: Event[] } {
  const sent: Event[] = [];
  return {
    sent,
    querySelectorAll: (selector: string) =>
      open.filter((element) => matches(selector, element)).map((element) => ({ getClientRects: () => ({ length: element.shown === false ? 0 : 1 }) })),
    dispatchEvent: (event: Event) => {
      sent.push(event);
      return true;
    },
  };
}
const escape = (): Event => Object.assign(new Event('keydown'), { key: 'Escape' });

describe("Android's Back", () => {
  it('closes an open window the way Escape does, and says so', () => {
    const p = page([dialog]);
    expect(closeTopmost(p, escape)).toBe(true);
    expect(p.sent).toHaveLength(1);
    expect((p.sent[0] as Event & { key: string }).key).toBe('Escape');
  });

  it("closes the map's point read-out too", () => {
    const p = page([readOut]);
    expect(closeTopmost(p, escape)).toBe(true);
    expect(p.sent).toHaveLength(1);
  });

  it('does nothing when nothing is open, so the app goes to the background', () => {
    const p = page([]);
    expect(closeTopmost(p, escape)).toBe(false);
    expect(p.sent).toHaveLength(0);
  });

  it("leaves the app with only a library's hidden window in the page (the globe's tabs)", () => {
    // Before (12/12) CesiumJS's credits window counted as open, and Back never left the app.
    const p = page([cesiumCredits]);
    expect(closeTopmost(p, escape)).toBe(false);
    expect(p.sent).toHaveLength(0);
  });

  it('leaves the app with only a read-out on the hidden map (the globe on screen)', () => {
    const p = page([hiddenReadOut]);
    expect(closeTopmost(p, escape)).toBe(false);
    expect(p.sent).toHaveLength(0);
  });

  it("still closes the app's window when the globe is there too", () => {
    const p = page([cesiumCredits, dialog]);
    expect(closeTopmost(p, escape)).toBe(true);
    expect(p.sent).toHaveLength(1);
  });

  it('looks only for what Escape closes', () => {
    expect(matches(CLOSABLE, dialog)).toBe(true);
    expect(matches(CLOSABLE, readOut)).toBe(true);
    expect(matches(CLOSABLE, cesiumCredits)).toBe(false);
    expect(matches('[role="dialog"]', cesiumCredits)).toBe(true);
    // The test's own reading of selectors: what it does not understand fails, it is not guessed.
    expect(() => matches('.dialog-backdrop [role="dialog"]', dialog)).toThrow();
    expect(() => matches('.a > .b > .c', dialog)).toThrow();
  });
});
