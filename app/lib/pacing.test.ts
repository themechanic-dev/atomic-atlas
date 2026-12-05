import { describe, expect, it } from 'vitest';
import { MAX_PAUSE_MS, pauseAfterFrame, SLOW_FRAME_MS } from './pacing';

describe('pacing of animations on slow devices', () => {
  it('leaves fast frames alone', () => {
    for (const ms of [0, 7, 16.7, 33, SLOW_FRAME_MS]) expect(pauseAfterFrame(ms)).toBe(0);
  });

  it('after a slow frame leaves a pause as long as the frame, so half the time is free', () => {
    expect(pauseAfterFrame(400)).toBe(400);
    expect(pauseAfterFrame(SLOW_FRAME_MS + 1)).toBe(SLOW_FRAME_MS + 1);
  });

  it('never pauses longer than the cap', () => {
    expect(pauseAfterFrame(3000)).toBe(MAX_PAUSE_MS);
    expect(pauseAfterFrame(60_000)).toBe(MAX_PAUSE_MS);
  });

  it('treats a missing or broken measurement as fast', () => {
    expect(pauseAfterFrame(Number.NaN)).toBe(0);
    expect(pauseAfterFrame(-5)).toBe(0);
  });
});
