// State of the "Inside" view: which weapon is open, which part is lit, and the spoken tour.

import { computed, effect, signal } from '@preact/signals';
import { anatomyById, insideWeapons } from '../data/anatomy';
import { weaponById } from '../data/catalog';
import { partLine, readingMs, tourLines, type Line } from '../inside/narration';
import { settings } from './settings';
import { missileId } from './missiles';
import { form } from './simulation';
import { mode } from './ui';
import { speak, speaking, stopVoice, voiceStatus } from './voice';

/** The weapon shown first: the one the "Inside" view was made with, or the first that has a drawing. */
const FIRST = 'lgm-30g-minuteman-iii';

export const insideWeaponId = signal<string>(anatomyById(FIRST) ? FIRST : (insideWeapons()[0]?.id ?? ''));

export const insideWeapon = computed(() => weaponById(insideWeaponId.value));
export const insideAnatomy = computed(() => anatomyById(insideWeaponId.value));

/** The part lit in the picture and in the list; null when the whole weapon is shown. */
export const insidePart = signal<string | null>(null);

/** The words being said, written under the picture. */
export const insideCaption = signal<string | null>(null);

/** True while the whole tour plays. */
export const insideTouring = signal(false);

/** True when this device cannot draw the 3D picture (no WebGL 2): the panel still explains every part. */
export const insideNoPicture = signal(false);

/** A pause between two lines of the tour. */
const GAP_MS = 650;

// Each start of something to say takes a new number; an older one sees it and stops.
let run = 0;
// Whether the voice that plays now was started here (so that stopping does not cut another).
let ours = false;

function sleep(ms: number, mine: number): Promise<boolean> {
  return new Promise((resolve) => setTimeout(() => resolve(mine === run), ms));
}

/** Waits for the voice to finish a line, or for the time it would take to read it. */
async function say(line: Line, mine: number): Promise<boolean> {
  insideCaption.value = line.text;
  const estimate = readingMs(line.text);
  if (!voiceStatus.value?.installed) return sleep(estimate, mine);
  ours = true;
  const started = performance.now();
  void speak(line.speech);
  // The voice says it is speaking at once; it ends with the line. A voice that never says it
  // has ended (a lost event) is not waited for longer than the line could possibly take, and
  // one that fails at once still leaves the words on screen long enough to be read.
  const limit = estimate * 2.5 + 4000;
  const least = Math.max(300, estimate * 0.35);
  return new Promise<boolean>((resolve) => {
    const check = (): void => {
      if (mine !== run) return resolve(false);
      const elapsed = performance.now() - started;
      if ((!speaking.value && elapsed > least) || elapsed > limit) return resolve(true);
      setTimeout(check, 120);
    };
    setTimeout(check, 120);
  });
}

/** Stops the tour or the line being said, and puts the picture back to the whole weapon. */
export function stopInside(keepPart = false): void {
  run++;
  insideTouring.value = false;
  insideCaption.value = null;
  if (!keepPart) insidePart.value = null;
  if (ours) {
    ours = false;
    stopVoice();
  }
}

/** Lights one part and says what it is. */
export async function explainPart(partId: string): Promise<void> {
  const anatomy = insideAnatomy.value;
  const weapon = insideWeapon.value;
  if (!anatomy || !weapon) return;
  const line = partLine(anatomy, weapon, partId);
  if (!line) return;
  stopInside(true);
  const mine = run;
  insidePart.value = partId;
  const done = await say(line, mine);
  if (done && mine === run) {
    insideCaption.value = null;
    ours = false;
  }
}

/** Says the whole weapon, part by part, from the nose to the tail. */
export async function startTour(): Promise<void> {
  const anatomy = insideAnatomy.value;
  const weapon = insideWeapon.value;
  if (!anatomy || !weapon) return;
  stopInside();
  const mine = run;
  insideTouring.value = true;
  for (const line of tourLines(anatomy, weapon)) {
    if (mine !== run) return;
    insidePart.value = line.part;
    if (!(await say(line, mine))) return;
    if (!(await sleep(GAP_MS, mine))) return;
  }
  if (mine !== run) return;
  insideTouring.value = false;
  insideCaption.value = null;
  insidePart.value = null;
  ours = false;
}

export function openInsideWeapon(id: string): void {
  if (id === insideWeaponId.value || !anatomyById(id)) return;
  stopInside();
  insideWeaponId.value = id;
}

/** Leaving the view, or changing the language, stops what is being said. Call once at start-up. */
export function initInside(): void {
  let language = settings.value.language;
  effect(() => {
    const now = settings.value.language;
    if (now !== language) {
      language = now;
      stopInside();
    }
  });
  // The weapon picked last in Detonation or in Missiles is shown when the user comes in, and at
  // once when it is picked while this view is open (the catalog opens over it). A weapon picked
  // here is kept until another is picked there.
  const picked = signal<string | null>(null);
  let fromDetonation = form.peek().weaponId;
  let fromMissiles = missileId.peek();
  effect(() => {
    const id = form.value.weaponId;
    if (id === fromDetonation) return;
    fromDetonation = id;
    if (id) picked.value = id;
  });
  effect(() => {
    const id = missileId.value;
    if (id === fromMissiles) return;
    fromMissiles = id;
    if (id) picked.value = id;
  });
  effect(() => {
    if (mode.value !== 'inside') {
      stopInside();
      return;
    }
    const id = picked.value;
    if (id === null) return;
    picked.value = null;
    // A weapon with no drawing (a test device) leaves the view as it is.
    if (anatomyById(id)) openInsideWeapon(id);
  });
}
