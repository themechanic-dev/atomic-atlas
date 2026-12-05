// Playing one detonation back in time on the city map: the clock since the burst,
// slow motion, and what is on screen at each moment.

import { batch, computed, effect, signal } from '@preact/signals';
import type { CloudShape } from '@physics/timeline/cloudShape';
import { blastTimeline, fireballRadiusAtM, type BlastTimeline } from '@physics/timeline/playback';
import { pauseAfterFrame, SLOW_FRAME_MS } from '../lib/pacing';
import { settings } from './settings';
import { detonation } from './simulation';

/** Seconds since the detonation shown on the map. */
export const blastClock = signal(0);
export const blastPlaying = signal(false);
/** True while the map shows a moment in time instead of the finished picture. */
export const blastActive = signal(false);
/** Seconds of the event per second of watching: real time, slow motion, or fast for the cloud. */
export const BLAST_RATES = [0.1, 0.25, 1, 10] as const;
export const blastRate = signal<number>(1);
let frame = 0;
let lastTick = 0;
/** The pause left after a slow frame (lib/pacing). */
let pacing: ReturnType<typeof setTimeout> | undefined;

/** When the last tick began (performance.now()). */
let tickStartedAt = 0;
/** The pacing in progress belongs to this play: a pause or a seek starts a new one. */
let pacingRun = 0;

/**
 * Calls back once the map has drawn everything a tick changed (set by the map view: its `idle`
 * event, which also waits for the new data of the layers). Without a map, at once.
 */
let whenDrawn: (done: () => void) => void = (done) => done();

export function setWhenDrawn(fn: (done: () => void) => void): void {
  whenDrawn = fn;
}

/**
 * The next tick: at once while frames are fast; when they are slow (no graphics card), only
 * after the map has drawn the last tick and then waited as long again, so half the time is
 * free for clicks (lib/pacing).
 */
function nextTick(intervalMs: number): void {
  if (pauseAfterFrame(intervalMs) === 0) {
    frame = requestAnimationFrame(tick);
    return;
  }
  const run = pacingRun;
  whenDrawn(() => {
    if (run !== pacingRun || !blastPlaying.peek()) return;
    const busy = performance.now() - tickStartedAt;
    pacing = setTimeout(() => {
      pacing = undefined;
      if (run === pacingRun) frame = requestAnimationFrame(tick);
    }, Math.max(pauseAfterFrame(busy), SLOW_FRAME_MS));
  });
}

function stopTicks(): void {
  pacingRun++;
  cancelAnimationFrame(frame);
  clearTimeout(pacing);
  pacing = undefined;
}

/** Counts the flashes, so the map can show each one once. */
export const flashCount = signal(0);

/**
 * Once the playback has reached its end: how far the rest of the fallout, which comes down
 * over the following hours, has been unfolded along the wind, 0 to 1. 0 before the end.
 */
export const falloutUnfold = signal(0);
/** How long the rest of the fallout takes to unfold on screen, milliseconds. */
const UNFOLD_MS = 4000;
let unfoldFrame = 0;
/**
 * True from the moment Play is pressed until the map has put the buildings back as they
 * stood before the burst; the clock waits for it. Released by the map (or by a time limit).
 */
export const blastPreparing = signal(false);
let prepareTimer: ReturnType<typeof setTimeout> | undefined;

/** Called by the map when the picture before the burst is on screen. */
export function blastPrepared(): void {
  if (!blastPreparing.value) return;
  clearTimeout(prepareTimer);
  batch(() => {
    blastPreparing.value = false;
    flashCount.value += 1;
  });
  lastTick = performance.now();
}

export const timeline = computed<BlastTimeline | null>(() => {
  const current = detonation.value;
  return current ? blastTimeline(current.result) : null;
});

export interface BlastFrame {
  timeS: number;
  /** Ground range the blast front has reached, metres. */
  frontM: number;
  fireballM: number;
  /** Strength of the heat pulse now, 0 to 1. */
  heat: number;
  cloudTopM: number;
  /** The mushroom cloud, for the 3D view. */
  cloud: CloudShape;
  /** How far downwind the wind has carried the cloud, metres; fallout has come down up to there. */
  driftM: number;
  /** How far it will have been carried when the playback ends, metres. */
  driftEndM: number;
  /** Direction the wind carries the cloud towards, degrees clockwise from north. */
  towardsDeg: number;
  /** Speed of that wind, m/s. */
  windMs: number;
  /** After the end: how far the rest of the fallout has been unfolded, 0 to 1. */
  unfold: number;
}

/** What the map draws now, or null for the finished picture. */
export const blastFrame = computed<BlastFrame | null>(() => {
  const line = timeline.value;
  if (!line || !blastActive.value) return null;
  const t = blastClock.value;
  const { peakS, mostEmittedS } = line.heat;
  const heat = t <= 0 ? 0 : t < peakS ? t / peakS : Math.max(0, 1 - (t - peakS) / (mostEmittedS - peakS));
  const cloud = line.cloudAt(t);
  return {
    timeS: t,
    frontM: line.arrival.rangeAtM(t),
    fireballM: fireballRadiusAtM(line.fireballMaxM, line.heat, t),
    heat,
    cloudTopM: cloud.topM,
    cloud,
    driftM: line.driftAtM(t),
    driftEndM: line.driftAtM(line.durationS),
    towardsDeg: line.wind.towardsDeg,
    windMs: line.wind.speedMs,
    unfold: t >= line.durationS ? falloutUnfold.value : 0,
  };
});

// When the clock reaches the end the rest of the fallout unfolds; going back folds it away.
effect(() => {
  const line = timeline.value;
  const atEnd = Boolean(line && blastActive.value && blastClock.value >= line.durationS);
  if (!atEnd) {
    if (unfoldFrame) cancelAnimationFrame(unfoldFrame);
    unfoldFrame = 0;
    if (falloutUnfold.peek() !== 0) falloutUnfold.value = 0;
    return;
  }
  if (unfoldFrame || falloutUnfold.peek() > 0) return;
  if (settings.peek().reduceMotion) {
    falloutUnfold.value = 1;
    return;
  }
  const start = performance.now();
  const step = (now: number): void => {
    const share = Math.min(1, (now - start) / UNFOLD_MS);
    falloutUnfold.value = share;
    unfoldFrame = share < 1 ? requestAnimationFrame(step) : 0;
  };
  unfoldFrame = requestAnimationFrame(step);
});


function tick(now: number): void {
  if (!blastPlaying.value) return;
  const line = timeline.value;
  if (!line) {
    blastPlaying.value = false;
    return;
  }
  if (blastPreparing.value) {
    frame = requestAnimationFrame(tick);
    return;
  }
  tickStartedAt = performance.now();
  const interval = now - lastTick;
  // Real time, also when frames are slow (seconds apart without a graphics card); capped so a
  // long stall (the page in the background) does not jump the clock.
  const elapsed = Math.min(interval, pauseAfterFrame(interval) > 0 ? 5000 : 1000) / 1000;
  lastTick = now;
  const next = blastClock.value + elapsed * blastRate.value;
  if (next >= line.durationS) {
    batch(() => {
      blastClock.value = line.durationS;
      blastPlaying.value = false;
    });
    return;
  }
  blastClock.value = next;
  nextTick(interval);
}

export function playBlast(): void {
  const line = timeline.value;
  if (!line) return;
  batch(() => {
    if (!blastActive.value || blastClock.value >= line.durationS) {
      blastClock.value = 0;
      blastPreparing.value = true;
      clearTimeout(prepareTimer);
      prepareTimer = setTimeout(blastPrepared, 6000);
    }
    blastActive.value = true;
    blastPlaying.value = true;
  });
  lastTick = performance.now();
  stopTicks();
  frame = requestAnimationFrame(tick);
}

export function pauseBlast(): void {
  clearTimeout(prepareTimer);
  blastPreparing.value = false;
  blastPlaying.value = false;
  stopTicks();
}

export function seekBlast(seconds: number): void {
  const line = timeline.value;
  if (!line) return;
  batch(() => {
    blastActive.value = true;
    blastClock.value = Math.max(0, Math.min(line.durationS, seconds));
  });
}

/** Back to the finished picture with every ring drawn. */
export function endBlastPlayback(): void {
  pauseBlast();
  batch(() => {
    blastActive.value = false;
    blastClock.value = 0;
  });
}

// A new result starts as the finished picture.
effect(() => {
  void detonation.value;
  endBlastPlayback();
});
