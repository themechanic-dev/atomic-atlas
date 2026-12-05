// Pacing of animations on slow devices.
//
// Without a graphics card (a virtual machine, a remote desktop, a blocked driver) the browser
// draws the map with the processor: measured 05/12/2026 at 1920×1080, about 0.4 s a frame on a
// 12-core desktop and seconds in a 4-core VM, whatever the layers. An animation that asks for
// the next frame as soon as one is drawn then leaves the page no time for clicks: in the VM the
// app did not answer for minutes. When frames are slow, a pause as long as the frame is left
// before the next one, so half the time is free for the user; fast frames are not touched.

/** Frames further apart than this (ms) are slow. A screen refresh is 7–33 ms. */
export const SLOW_FRAME_MS = 100;
/** The longest pause left between two slow frames (ms). */
export const MAX_PAUSE_MS = 2000;

/** How long to wait before asking for the next frame, given the time since the last one (ms). */
export function pauseAfterFrame(intervalMs: number): number {
  if (!(intervalMs > SLOW_FRAME_MS)) return 0;
  return Math.min(intervalMs, MAX_PAUSE_MS);
}

/** The longest stretch of time counted between two paced ticks (ms): a slow frame plus its pause. */
export const MAX_PACED_MS = 8000;
/** The longest stretch counted between two ordinary frames (ms): a page that was hidden does not jump. */
export const MAX_FRAME_MS = 1000;

export interface PacerDeps {
  /** Asks for the next screen frame; the tick gets the frame's time, as from requestAnimationFrame. */
  frame: (tick: (now: number) => void) => void;
  /** Calls back after `ms`; returns what cancels it. */
  later: (callback: () => void, ms: number) => () => void;
  /** Calls back once the map has drawn what the last tick changed. */
  drawn: (callback: () => void) => void;
  now: () => number;
}

export interface Pacer {
  /** After a tick that began at `startedAt`, `intervalMs` after the tick before it: schedules `tick`. */
  next: (tick: (now: number) => void, startedAt: number, intervalMs: number) => void;
  /** A pause, a seek or a new play: what was scheduled is dropped and frames start fast again. */
  stop: () => void;
  /** The time to count for a tick `intervalMs` after the one before. */
  counted: (intervalMs: number) => number;
  /** True while ticks are paced (frames found slow). */
  readonly paced: boolean;
}

/**
 * Paces an animation. Fast frames follow each other on every screen frame. A gap of more than
 * SLOW_FRAME_MS between frames makes the pacer measure how long the map takes to draw a tick
 * (from its start until drawn): slow → a pause as long again before the next tick; fast again
 * → back to every screen frame. Measured 06/12/2026 (second review): deciding by the gap
 * between ticks kept the pacing on for good once it had started, as that gap includes the pause.
 */
export function createPacer(deps: PacerDeps): Pacer {
  let paced = false;
  let run = 0;
  let cancel: (() => void) | undefined;
  return {
    next(tick, startedAt, intervalMs) {
      if (!paced && pauseAfterFrame(intervalMs) === 0) {
        deps.frame(tick);
        return;
      }
      const mine = run;
      deps.drawn(() => {
        if (mine !== run) return;
        const pause = pauseAfterFrame(deps.now() - startedAt);
        paced = pause > 0;
        if (!paced) {
          deps.frame(tick);
          return;
        }
        cancel = deps.later(() => {
          cancel = undefined;
          if (mine === run) deps.frame(tick);
        }, pause);
      });
    },
    stop() {
      run += 1;
      paced = false;
      cancel?.();
      cancel = undefined;
    },
    counted(intervalMs) {
      if (!(intervalMs > 0)) return 0;
      return Math.min(intervalMs, paced ? MAX_PACED_MS : MAX_FRAME_MS);
    },
    get paced() {
      return paced;
    },
  };
}
