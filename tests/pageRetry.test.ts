import { describe, expect, it } from 'vitest';
import { PAGE_RETRY_CALM_MS, PageRetries } from '../desktop/pageRetry';

describe('loading the page again after its process died', () => {
  it('never gives up: the third loss in a minute (VM 300, 12/12) still gets a try', () => {
    const r = new PageRetries();
    expect(r.next(0)).toBe(0);
    expect(r.next(6_000)).toBe(0);
    expect(r.next(12_000)).toBe(2_000);
    expect(r.next(20_000)).toBe(10_000);
    expect(r.next(40_000)).toBe(30_000);
    for (let t = 80_000; t < 20 * 60_000; t += 70_000) expect(r.next(t)).toBe(60_000);
  });

  it('starts again from the quick tries after a calm spell', () => {
    const r = new PageRetries();
    for (let i = 0; i < 6; i++) r.next(i * 1_000);
    expect(r.next(5_000 + PAGE_RETRY_CALM_MS + 1)).toBe(0);
    expect(r.next(5_000 + PAGE_RETRY_CALM_MS + 2)).toBe(0);
    expect(r.next(5_000 + PAGE_RETRY_CALM_MS + 3)).toBe(2_000);
  });
});
