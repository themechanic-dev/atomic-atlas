import { describe, expect, it } from 'vitest';
import { createPacer, MAX_FRAME_MS, MAX_PACED_MS, MAX_PAUSE_MS, pauseAfterFrame, SLOW_FRAME_MS } from './pacing';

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

// A pretend clock, screen frames, timers and map drawing, so the pacer runs step by step.
function rig(drawMs: () => number) {
  let t = 0;
  const frames: Array<(now: number) => void> = [];
  const timers: Array<{ at: number; cb: () => void; live: boolean }> = [];
  const pacer = createPacer({
    frame: (tick) => frames.push(tick),
    later: (cb, ms) => {
      const timer = { at: t + ms, cb, live: true };
      timers.push(timer);
      return () => (timer.live = false);
    },
    drawn: (cb) => {
      t += drawMs();
      cb();
    },
    now: () => t,
  });
  const fireTimers = (): void => {
    for (const timer of timers.splice(0)) if (timer.live) {
      t = Math.max(t, timer.at);
      timer.cb();
    }
  };
  return { pacer, frames, fireTimers, advance: (ms: number) => (t += ms), time: () => t };
}

describe('the pacer', () => {
  it('asks for the next screen frame at once while frames are fast', () => {
    const r = rig(() => 5);
    r.pacer.next(() => {}, 0, 16);
    expect(r.frames).toHaveLength(1);
    expect(r.pacer.paced).toBe(false);
  });

  it('after one slow gap on a fast machine goes back to every frame', () => {
    // A garbage collection or one heavy frame: a 300 ms gap, but the map draws a tick in 20 ms.
    const r = rig(() => 20);
    const start = r.time();
    r.pacer.next(() => {}, start, 300);
    expect(r.pacer.paced).toBe(false);
    expect(r.frames).toHaveLength(1);
    // The next gap is normal again: no pause.
    r.pacer.next(() => {}, r.time(), 16);
    expect(r.frames).toHaveLength(2);
  });

  it('on a slow machine leaves a pause as long as the drawing, every tick', () => {
    const r = rig(() => 600);
    let start = r.time();
    r.pacer.next(() => {}, start, 600);
    expect(r.pacer.paced).toBe(true);
    expect(r.frames).toHaveLength(0);
    r.fireTimers();
    expect(r.frames).toHaveLength(1);
    expect(r.time()).toBe(start + 600 + 600);
    // Paced: the next tick is measured by its drawing, not by the gap (which includes the pause).
    start = r.time();
    r.pacer.next(() => {}, start, 1200);
    r.fireTimers();
    expect(r.frames).toHaveLength(2);
    expect(r.pacer.paced).toBe(true);
  });

  it('leaves the pacing when drawing becomes fast again', () => {
    let draw = 600;
    const r = rig(() => draw);
    r.pacer.next(() => {}, r.time(), 600);
    r.fireTimers();
    draw = 15;
    r.pacer.next(() => {}, r.time(), 1200);
    expect(r.pacer.paced).toBe(false);
    expect(r.frames).toHaveLength(2);
  });

  it('drops a scheduled tick on pause and starts fast again', () => {
    const r = rig(() => 600);
    r.pacer.next(() => {}, r.time(), 600);
    r.pacer.stop();
    r.fireTimers();
    expect(r.frames).toHaveLength(0);
    expect(r.pacer.paced).toBe(false);
  });

  it('counts real time while paced, and at most a second between ordinary frames', () => {
    const r = rig(() => 600);
    expect(r.pacer.counted(60_000)).toBe(MAX_FRAME_MS);
    r.pacer.next(() => {}, r.time(), 600);
    expect(r.pacer.counted(1200)).toBe(1200);
    expect(r.pacer.counted(60_000)).toBe(MAX_PACED_MS);
    expect(r.pacer.counted(Number.NaN)).toBe(0);
  });
});
