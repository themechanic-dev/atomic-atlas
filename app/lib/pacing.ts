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
