// The "New" marks on features that came in an update: each shows until its feature is first
// opened, then never again. They are kept under a key of their own, apart from the settings,
// so that putting the settings back to their defaults does not bring them back.

import { signal } from '@preact/signals';

export type Feature = 'inside';

const STORAGE_KEY = 'atomic-atlas.seen.v1';

function load(): ReadonlySet<Feature> {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return new Set(Array.isArray(data) ? data.filter((x): x is Feature => x === 'inside') : []);
  } catch {
    return new Set();
  }
}

/** The features already opened on this device. */
export const seen = signal<ReadonlySet<Feature>>(load());

export function isNew(feature: Feature): boolean {
  return !seen.value.has(feature);
}

export function markSeen(feature: Feature): void {
  if (seen.value.has(feature)) return;
  const next = new Set(seen.value).add(feature);
  seen.value = next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...next]));
  } catch {
    // Storage full or blocked: the mark goes for this run only.
  }
}

/** Reads the storage again (for tests, and for a second window of the same app). */
export function reloadSeen(): void {
  seen.value = load();
}
