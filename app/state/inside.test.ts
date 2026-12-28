// Which weapon the "Inside" view shows: the one it was made with first, then the one picked in
// the other views when the user comes in with it, and the user's own pick here after that.

import { describe, expect, it } from 'vitest';
import { initInside, insideWeaponId, openInsideWeapon } from './inside';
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
});
