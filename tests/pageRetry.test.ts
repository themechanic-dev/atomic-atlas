import { describe, expect, it } from 'vitest';
import { PAGE_RESTORE_SETTLE_MS, PAGE_RETRY_CALM_MS, PageRestore, PageRetries } from '../desktop/pageRetry';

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

describe('which page loaded again puts the setup back (desktop)', () => {
  it('not a page that died before any page of this run asked: what is stored may be an earlier run\'s', () => {
    const r = new PageRestore();
    r.lost(1_000);
    expect(r.ask(2_000)).toBe(false);
  });

  it('a page lost after this run asked gets the setup back, once', () => {
    const r = new PageRestore();
    expect(r.ask(0)).toBe(false); // the user opened the app
    r.lost(5 * 60_000);
    expect(r.ask(5 * 60_000 + 1_000)).toBe(true);
    expect(r.ask(5 * 60_000 + 2_000)).toBe(false);
  });

  it('a reloaded page that dies again before asking still gets it', () => {
    const r = new PageRestore();
    r.ask(0);
    r.lost(120_000);
    r.lost(121_000);
    expect(r.ask(122_000)).toBe(true);
  });

  it('a page given the setup that dies again within a minute is not given it again, so a setup cannot loop', () => {
    const r = new PageRestore();
    r.ask(0);
    r.lost(120_000);
    expect(r.ask(121_000)).toBe(true);
    r.lost(121_000 + PAGE_RESTORE_SETTLE_MS - 1);
    expect(r.ask(121_000 + PAGE_RESTORE_SETTLE_MS)).toBe(false);
    // The empty page that follows is this run's: a later loss puts its setup back.
    r.lost(121_000 + 10 * 60_000);
    expect(r.ask(121_000 + 10 * 60_000 + 500)).toBe(true);
  });

  it('a page given the setup that lived past a minute gets it again after a later loss', () => {
    const r = new PageRestore();
    r.ask(0);
    r.lost(120_000);
    expect(r.ask(121_000)).toBe(true);
    r.lost(121_000 + PAGE_RESTORE_SETTLE_MS + 1);
    expect(r.ask(121_000 + PAGE_RESTORE_SETTLE_MS + 500)).toBe(true);
  });

  it('judges by when the page died, not when it is loaded again a minute later (second eye, 12/12)', () => {
    // desktop/main.ts passes the time of the loss: with the tries a minute apart, a page given
    // the setup that dies 20 s later would look settled if the reload time were used.
    const retries = new PageRetries();
    const r = new PageRestore();
    r.ask(0);
    for (let i = 0; i < 6; i++) retries.next(i * 1_000); // the quick tries are used up
    const restoredAt = 10_000;
    r.lost(restoredAt - 1_000);
    expect(r.ask(restoredAt)).toBe(true);
    const diedAt = restoredAt + 20_000;
    const reloadAt = diedAt + retries.next(diedAt);
    expect(reloadAt - restoredAt).toBeGreaterThan(PAGE_RESTORE_SETTLE_MS);
    r.lost(diedAt);
    expect(r.ask(reloadAt + 500)).toBe(false);
  });
});
