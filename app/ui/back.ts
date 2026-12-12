// Android's Back button and back gesture. The app's screen (MainActivity) asks the page first:
// what is open on top of the map closes, as Escape closes it. Only when nothing was open does
// the app go to the background, keeping what the user set up, instead of closing.

/** An element as closeTopmost looks at it: one in a hidden view (display: none) has no boxes. */
export interface BackElement {
  getClientRects(): { length: number };
}

/** What closeTopmost needs from the page; `document` in the app. */
export interface BackPage {
  querySelectorAll(selector: string): ArrayLike<BackElement>;
  dispatchEvent(event: Event): boolean;
}

/**
 * The app's own windows (every Dialog) and the map's point read-out: the things Escape closes.
 * Only these: libraries keep windows of their own in the page, hidden until asked for, which
 * Escape does not close. CesiumJS keeps its credits window (role="dialog") there all the time,
 * and matching it kept Back from ever leaving the app in the globe's tabs (S22, 12/12).
 */
export const CLOSABLE = '.dialog-backdrop > [role="dialog"], .maplibregl-popup';

/**
 * Whether the element can be seen. The map stays in the page, hidden, while the globe's tabs are
 * open, and a read-out left open on it would otherwise take the first Back without anything on
 * screen closing (second review, 12/12).
 */
const shown = (element: BackElement): boolean => element.getClientRects().length > 0;

/**
 * Closes what is open on top of the map, the way Escape does, and says whether anything was.
 * `escape` makes the key event (a parameter so the tests run without a browser).
 */
export function closeTopmost(
  page: BackPage = document,
  escape: () => Event = () => new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
): boolean {
  if (!Array.from(page.querySelectorAll(CLOSABLE)).some(shown)) return false;
  page.dispatchEvent(escape());
  return true;
}

declare global {
  interface Window {
    /** Called by MainActivity when Back is pressed: true if the page closed something. */
    __atomicAtlasBack?: () => boolean;
  }
}

export function initBack(): void {
  window.__atomicAtlasBack = () => closeTopmost();
}
