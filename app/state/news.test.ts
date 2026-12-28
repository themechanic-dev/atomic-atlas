// The "New" mark: shown until the feature is first opened, then never again, whatever happens
// to the settings.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let store: Map<string, string>;

beforeEach(() => {
  store = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
  vi.resetModules();
});

afterEach(() => vi.unstubAllGlobals());

describe('news marks', () => {
  it('shows on a new install and on an update from an older version with its settings', async () => {
    store.set('atomic-atlas.settings.v1', JSON.stringify({ language: 'el', theme: 'light' }));
    store.set('atomic-atlas.session.v1', JSON.stringify({ mode: 'missiles' }));
    const { isNew } = await import('./news');
    expect(isNew('inside')).toBe(true);
  });

  it('goes for good once the view is opened, also after a restart', async () => {
    const news = await import('./news');
    news.markSeen('inside');
    expect(news.isNew('inside')).toBe(false);
    expect(store.get('atomic-atlas.seen.v1')).toBe('["inside"]');
    vi.resetModules();
    const again = await import('./news');
    expect(again.isNew('inside')).toBe(false);
  });

  it('does not come back when the settings go back to their defaults', async () => {
    const news = await import('./news');
    news.markSeen('inside');
    const { resetSettings } = await import('./settings');
    resetSettings();
    news.reloadSeen();
    expect(news.isNew('inside')).toBe(false);
  });

  it('a damaged record counts as nothing seen, and storage that refuses to write keeps the mark gone for this run', async () => {
    store.set('atomic-atlas.seen.v1', '{not json');
    const news = await import('./news');
    expect(news.isNew('inside')).toBe(true);
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => {
        throw new Error('full');
      },
    });
    news.markSeen('inside');
    expect(news.isNew('inside')).toBe(false);
  });
});
