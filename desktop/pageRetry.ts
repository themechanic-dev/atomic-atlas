// When to load the page again after its process died, so the window never stays empty.

/**
 * Delays before each new try. The first two are at once (one lost page process is usually a
 * one-off); then they space out, and the last one repeats for as long as the page keeps dying.
 * Measured 12/12/2026 (VM 300, Windows 11, no graphics card): the display driver reset every
 * ~2 minutes after boot and the page process died with it, three times in a minute; with the
 * old rule (at most two tries a minute, then nothing) the window stayed black for good.
 */
export const PAGE_RETRY_DELAYS_MS: readonly number[] = [0, 0, 2_000, 10_000, 30_000, 60_000];

/** After this long without a loss, the next one starts again from the quick tries. */
export const PAGE_RETRY_CALM_MS = 5 * 60_000;

export class PageRetries {
  private losses = 0;
  private last = Number.NEGATIVE_INFINITY;

  constructor(
    private readonly delays: readonly number[] = PAGE_RETRY_DELAYS_MS,
    private readonly calmMs: number = PAGE_RETRY_CALM_MS,
  ) {}

  /** The wait before loading the page again, for a loss of its process at `now` (ms). */
  next(now: number): number {
    if (now - this.last > this.calmMs) this.losses = 0;
    this.last = now;
    const delay = this.delays[Math.min(this.losses, this.delays.length - 1)] ?? 0;
    this.losses += 1;
    return delay;
  }
}
