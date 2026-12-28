// Which weapon the "Inside" view shows: the one it was made with first, then the one picked last
// in Detonation or in Missiles, and the user's own pick here until another is picked there.

import { describe, expect, it, vi } from 'vitest';

// The playback modules (loaded with the Missiles state) stop their animation frames when they load; Node has none.
vi.hoisted(() => {
  const g = globalThis as Record<string, unknown>;
  g.requestAnimationFrame ??= (callback: (time: number) => void) => setTimeout(() => callback(Date.now()), 16) as unknown as number;
  g.cancelAnimationFrame ??= (id: number) => clearTimeout(id);
});
import { initInside, insideWeaponId, openInsideWeapon } from './inside';
import { missileId } from './missiles';
import { form } from './simulation';
import { mode } from './ui';

describe('inside state', () => {
  it('shows the Minuteman III first, then a weapon picked elsewhere, once', () => {
    expect(insideWeaponId.value).toBe('lgm-30g-minuteman-iii');
    initInside();
    form.value = { ...form.value, weaponId: 'little-boy' };
    mode.value = 'inside';
    expect(insideWeaponId.value).toBe('little-boy');
    // A pick made here stays when the user goes out and back with the same weapon there.
    openInsideWeapon('tlam-n');
    mode.value = 'detonation';
    mode.value = 'inside';
    expect(insideWeaponId.value).toBe('tlam-n');
    // A weapon with no drawing (a test device) leaves the view as it is.
    mode.value = 'detonation';
    form.value = { ...form.value, weaponId: 'trinity' };
    mode.value = 'inside';
    expect(insideWeaponId.value).toBe('tlam-n');
    mode.value = 'detonation';
  });

  it('follows the weapon picked last in Missiles or in Detonation, also while open', () => {
    mode.value = 'missiles';
    missileId.value = 'rs-28-sarmat';
    mode.value = 'inside';
    expect(insideWeaponId.value).toBe('rs-28-sarmat');
    // Picked in Detonation after the missile: that one is shown.
    mode.value = 'missiles';
    missileId.value = 'trident-ii-d5-us';
    mode.value = 'detonation';
    form.value = { ...form.value, weaponId: 'b83-1' };
    mode.value = 'inside';
    expect(insideWeaponId.value).toBe('b83-1');
    // The catalog used while this view is open changes the picture at once.
    form.value = { ...form.value, weaponId: 'little-boy' };
    expect(insideWeaponId.value).toBe('little-boy');
    mode.value = 'detonation';
  });
});
