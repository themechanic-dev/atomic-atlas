// The "working" indicator: the mark in the middle of the screen, ring turning,
// electrons circling, with a line saying what the app is doing.

import { t } from '../i18n';
import { busyReasons } from '../state/simulation';
import { mode } from '../state/ui';
import { Logo } from './Logo';

/** What the map and the globe are loading is not waited for while the Inside view covers them. */
const UNDER_INSIDE = new Set(['busy.map', 'busy.globe']);

export function BusyIndicator() {
  const inside = mode.value === 'inside';
  const reasons = busyReasons.value.filter((reason) => !(inside && UNDER_INSIDE.has(reason)));
  if (reasons.length === 0) return null;
  // The most recent reason is the one the user is waiting for.
  const reason = reasons[reasons.length - 1]!;
  return (
    <div class="busy" role="status" aria-live="polite" data-testid="busy">
      <div class="busy-card">
        <Logo size={168} animated variant="full" label={t('busy.label')} />
        <div class="busy-caption">{t(reason)}</div>
      </div>
    </div>
  );
}
