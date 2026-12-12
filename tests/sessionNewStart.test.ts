// A setup left by an EARLIER run must not come back on a new start of the app, also when the
// page dies before its first save and is loaded again (found by the second eye, 12/12/2026).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The playback modules stop their animation frames when they load; Node has none.
vi.hoisted(() => {
  const g = globalThis as Record<string, unknown>;
  g.requestAnimationFrame ??= (callback: (time: number) => void) => setTimeout(() => callback(Date.now()), 16) as unknown as number;
  g.cancelAnimationFrame ??= (id: number) => clearTimeout(id);
});
import { accidentSite, clearAccident } from '../app/state/accident';
import { captureSession, initSession } from '../app/state/session';
import { groundZero } from '../app/state/simulation';
import { mode } from '../app/state/ui';

const NAGASAKI = { lat: 32.7736, lng: 129.8634 };
const KEY = 'atomic-atlas.session.v1';

/** The app's storage, shared by every load of its page. */
const store = new Map<string, string>();

/** A page load in the desktop app; `restored` is what the app answers when the page asks. */
function page(restored: boolean): void {
  vi.stubGlobal('window', { atomicAtlasShell: { kind: 'desktop', pageRestored: async () => restored } });
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
  vi.stubGlobal('document', { visibilityState: 'visible', addEventListener: () => undefined });
}

beforeEach(() => {
  vi.useFakeTimers();
  store.clear();
  mode.value = 'detonation';
  groundZero.value = null;
  clearAccident();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a new start never brings back what an earlier run left', () => {
  it('a new start clears the stored setup at once', async () => {
    mode.value = 'accident';
    accidentSite.value = NAGASAKI;
    store.set(KEY, JSON.stringify(captureSession()));
    mode.value = 'detonation';
    accidentSite.value = null;
    page(false);
    await initSession();
    expect(store.has(KEY)).toBe(false);
  });

  it('the page dies before its first save on a new start, then is loaded again', async () => {
    // Yesterday: the accident simulator at Nagasaki, saved.
    mode.value = 'accident';
    accidentSite.value = NAGASAKI;
    store.set(KEY, JSON.stringify(captureSession()));
    // Today the user opens the app: empty.
    mode.value = 'detonation';
    accidentSite.value = null;
    page(false);
    await initSession();
    // The page dies before the first save (no timer has run) and is loaded again.
    page(true);
    await initSession();
    expect(mode.value).toBe('detonation');
    expect(accidentSite.value).toBeNull();
  });

  it('a page loaded again after a loss still puts this run\'s setup back', async () => {
    page(false);
    await initSession();
    mode.value = 'accident';
    accidentSite.value = NAGASAKI;
    await vi.advanceTimersByTimeAsync(500); // saved
    mode.value = 'detonation';
    accidentSite.value = null;
    page(true);
    await initSession();
    expect(mode.value).toBe('accident');
    expect(accidentSite.value).toEqual(NAGASAKI);
  });
});
