// Android's Back button and back gesture. The app's screen (MainActivity) asks the page first:
// what is open on top of the map closes, as Escape closes it. Only when nothing was open does
// the app go to the background, keeping what the user set up, instead of closing.

/** What closeTopmost needs from the page; `document` in the app. */
export interface BackPage {
  querySelector(selector: string): unknown;
  dispatchEvent(event: Event): boolean;
}

/** The windows (every Dialog) and the map's point read-out: the things Escape closes. */
const CLOSABLE = '[role="dialog"], .maplibregl-popup';

/**
 * Closes what is open on top of the map, the way Escape does, and says whether anything was.
 * `escape` makes the key event (a parameter so the tests run without a browser).
 */
export function closeTopmost(
  page: BackPage = document,
  escape: () => Event = () => new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
): boolean {
  if (!page.querySelector(CLOSABLE)) return false;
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
