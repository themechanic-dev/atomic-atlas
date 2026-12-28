// How much of the top bar fits in one row. The names of the four views take a different width
// in each language and with each system's font, so the bar measures itself instead of trusting
// a fixed window width: first everything in one row, then without the app's name beside the
// logo, then the views in a row of their own under the logo and the buttons, as on a phone.

import type { RefObject } from 'preact';
import { useLayoutEffect } from 'preact/hooks';

export type TopbarFit = 'full' | 'compact' | 'stacked';
const STEPS: TopbarFit[] = ['full', 'compact', 'stacked'];

/** True when the switch of views is wider than the room the bar leaves it. */
export function overflows(bar: HTMLElement): boolean {
  const room = bar.querySelector<HTMLElement>('.topbar-modes');
  const modes = room?.firstElementChild as HTMLElement | null | undefined;
  if (!room || !modes) return false;
  return modes.getBoundingClientRect().width > room.clientWidth + 0.5;
}

/** Sets `data-fit` on the bar to the first step that fits. */
export function fitTopbar(bar: HTMLElement): TopbarFit {
  for (const step of STEPS) {
    bar.dataset.fit = step;
    if (step === 'stacked' || !overflows(bar)) return step;
  }
  return 'stacked';
}

/**
 * Keeps the bar fitted as the window changes and when what is in it changes (`deps`: the
 * language, the buttons shown). The window is watched, not the bar, because fitting changes
 * the bar's own height.
 */
export function useTopbarFit(bar: RefObject<HTMLElement | null>, deps: unknown[]): void {
  useLayoutEffect(() => {
    const element = bar.current;
    if (!element) return;
    let width = -1;
    let alive = true;
    const fit = (): void => {
      if (!alive) return;
      width = window.innerWidth;
      fitTopbar(element);
    };
    const onResize = (): void => {
      if (window.innerWidth !== width) fit();
    };
    fit();
    // The system's font may arrive after the first drawing, with other widths.
    void document.fonts?.ready.then(fit);
    window.addEventListener('resize', onResize);
    return () => {
      alive = false;
      window.removeEventListener('resize', onResize);
    };
  }, deps);
}
