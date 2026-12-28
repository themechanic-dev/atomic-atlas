// Tests for the setup the apps keep when the page has to start again (app/state/session.ts).

import { beforeEach, describe, expect, it, vi } from 'vitest';

// The playback modules stop their animation frames when they load; Node has none.
vi.hoisted(() => {
  const g = globalThis as Record<string, unknown>;
  g.requestAnimationFrame ??= (callback: (time: number) => void) => setTimeout(() => callback(Date.now()), 16) as unknown as number;
  g.cancelAnimationFrame ??= (id: number) => clearTimeout(id);
});
import { DEFAULT_DEFENCE } from '../physics/defence/layers';
import { accidentForm, accidentRun, accidentSite, clearAccident, DEFAULT_ACCIDENT_FORM } from '../app/state/accident';
import { clearMissiles, launchPoint, missileId, MISSILES, picking, restoreMissiles, shape, targets, warheadYieldKt } from '../app/state/missiles';
import { applySession, captureSession, parseSession } from '../app/state/session';
import { DEFAULT_FORM, detonation, form, groundZero } from '../app/state/simulation';
import { mode } from '../app/state/ui';
import { addCurrentLaunch, clearWar, defence, salvos } from '../app/state/war';
import { waterDepthGiven } from '../app/state/water';

const NAGASAKI = { lat: 32.7736, lng: 129.8634 };
const missile = MISSILES.find((w) => w.warheadsMax >= 3)!;

beforeEach(() => {
  mode.value = 'detonation';
  form.value = { ...DEFAULT_FORM };
  groundZero.value = null;
  waterDepthGiven.value = null;
  detonation.value = null;
  clearMissiles();
  missileId.value = null;
  warheadYieldKt.value = null;
  shape.value = 'minimumEnergy';
  clearWar();
  defence.value = DEFAULT_DEFENCE;
  clearAccident();
  accidentForm.value = { ...DEFAULT_ACCIDENT_FORM };
});

describe('the setup kept on the phone', () => {
  it('survives a round trip through storage', () => {
    form.value = { ...DEFAULT_FORM, yieldKt: 21, burstMode: 'custom', heightM: 503, fissionFraction: 1, weaponId: null };
    groundZero.value = NAGASAKI;
    waterDepthGiven.value = { at: NAGASAKI, depthM: 55 };
    restoreMissiles({
      missileId: missile.id,
      launchPoint: { lat: 10, lng: 20 },
      targets: [
        { lat: 11, lng: 21 },
        { lat: 12, lng: 22 },
      ],
      shape: 'lofted',
      warheadYieldKt: missile.yieldsKt[0]!,
      picking: 'target',
    });
    defence.value = { ...DEFAULT_DEFENCE, boostS: 200, layers: { ...DEFAULT_DEFENCE.layers, terminal: { enabled: true, shots: 3, killProbability: 0.7 } } };
    accidentForm.value = { ...DEFAULT_ACCIDENT_FORM, scale: 0.1, stability: 'F', windFromDeg: 90 };
    accidentSite.value = { lat: 51.39, lng: 30.1 };
    mode.value = 'accident';

    const saved = captureSession();
    const back = parseSession(JSON.stringify(saved));
    expect(back).toEqual(saved);
  });

  it('puts the setup back and calculates again the results that were on screen', () => {
    const session = parseSession(
      JSON.stringify({
        mode: 'accident',
        detonation: { form: { ...DEFAULT_FORM, yieldKt: 21 }, groundZero: NAGASAKI, waterDepthM: null, detonated: false },
        accident: { form: { ...DEFAULT_ACCIDENT_FORM, accidentId: DEFAULT_ACCIDENT_FORM.accidentId }, site: { lat: 51.39, lng: 30.1 }, ran: true },
      }),
    )!;
    applySession(session);
    expect(mode.value).toBe('accident');
    expect(form.value.yieldKt).toBe(21);
    expect(groundZero.value).toEqual(NAGASAKI);
    expect(accidentSite.value).toEqual({ lat: 51.39, lng: 30.1 });
    expect(accidentRun.value).not.toBeNull();
    expect(accidentRun.value!.at).toEqual({ lat: 51.39, lng: 30.1 });
  });

  it('keeps the missile editor as it was, with the next click placing a target', () => {
    applySession(
      parseSession(
        JSON.stringify({
          mode: 'missiles',
          missiles: { missileId: missile.id, launchPoint: { lat: 10, lng: 20 }, targets: [{ lat: 11, lng: 21 }], shape: 'depressed', warheadYieldKt: 100, picking: 'target' },
        }),
      )!,
    );
    expect(mode.value).toBe('missiles');
    expect(missileId.value).toBe(missile.id);
    expect(launchPoint.value).toEqual({ lat: 10, lng: 20 });
    expect(targets.value).toEqual([{ lat: 11, lng: 21 }]);
    expect(shape.value).toBe('depressed');
    expect(picking.value).toBe('target');
  });

  it('numbers new launches on from the ones put back', () => {
    const salvo = { id: 9, weaponId: missile.id, yieldKt: 100, from: { lat: 10, lng: 20 }, targets: [{ lat: 11, lng: 21 }], shape: 'minimumEnergy', launchAtS: 60 };
    applySession(parseSession(JSON.stringify({ war: { salvos: [salvo, { ...salvo, id: 4, launchAtS: 0 }] } }))!);
    expect(salvos.value.map((s) => s.id)).toEqual([4, 9]);
    restoreMissiles({ missileId: missile.id, launchPoint: { lat: 10, lng: 20 }, targets: [{ lat: 10.5, lng: 20.5 }], shape: 'minimumEnergy', warheadYieldKt: 100, picking: 'target' });
    addCurrentLaunch(120);
    expect(salvos.value.map((s) => s.id)).toEqual([4, 9, 10]);
  });

  it('ignores damaged or unknown values', () => {
    expect(parseSession(null)).toBeNull();
    expect(parseSession('not json')).toBeNull();
    expect(parseSession('[1, 2]')).toBeNull();
    const session = parseSession(
      JSON.stringify({
        mode: 'war-room',
        detonation: { form: { yieldKt: -5, burstMode: 'orbital', fissionFraction: 3, weaponId: 'no-such-weapon' }, groundZero: { lat: 200, lng: 0 }, detonated: true },
        missiles: { missileId: 'no-such-missile', launchPoint: { lat: 'x' }, targets: [{ lat: 1, lng: 2 }], shape: 'spiral', picking: 'target' },
        war: { salvos: [{ id: 1, weaponId: 'no-such-missile' }, 'junk'], defence: { boostS: -1, layers: { boost: { enabled: 'yes', shots: 1e9 } } } },
        accident: { form: { accidentId: 'nowhere', stability: 'Z', scale: 9 }, site: null, ran: true },
      }),
    )!;
    expect(session.mode).toBe('detonation');
    expect(session.detonation.form).toEqual(DEFAULT_FORM);
    expect(session.detonation.groundZero).toBeNull();
    // Without a place there is no result to calculate again.
    expect(session.detonation.detonated).toBe(false);
    expect(session.missiles).toEqual({ missileId: null, launchPoint: null, targets: [], shape: 'minimumEnergy', warheadYieldKt: null, picking: 'launch' });
    expect(session.war.salvos).toEqual([]);
    expect(session.war.defence).toEqual(DEFAULT_DEFENCE);
    expect(session.accident).toEqual({ form: DEFAULT_ACCIDENT_FORM, site: null, ran: false });
  });

  it('keeps a stored wind only within the limits of the wind field (0.5 to 30 m/s)', () => {
    const withWind = (wind10Ms: unknown) => parseSession(JSON.stringify({ accident: { form: { wind10Ms } } }))!.accident.form.wind10Ms;
    expect(withWind(12)).toBe(12);
    expect(withWind(0.5)).toBe(0.5);
    expect(withWind(30)).toBe(30);
    // Before: 0 was kept, and with no wind the read-out said the plume arrives after "Infinity:NaN min".
    expect(withWind(0)).toBe(DEFAULT_ACCIDENT_FORM.wind10Ms);
    expect(withWind(0.2)).toBe(DEFAULT_ACCIDENT_FORM.wind10Ms);
    expect(withWind(200)).toBe(DEFAULT_ACCIDENT_FORM.wind10Ms);
    expect(withWind('4')).toBe(DEFAULT_ACCIDENT_FORM.wind10Ms);
  });

  it('saves and restores nothing in the browser', async () => {
    const { initSession } = await import('../app/state/session');
    // In tests there is no Capacitor bridge and no desktop shell: the call returns at once and changes nothing.
    groundZero.value = NAGASAKI;
    await initSession();
    expect(groundZero.value).toEqual(NAGASAKI);
    expect(mode.value).toBe('detonation');
  });
});

describe('the setup kept by the desktop app', () => {
  /** A desktop shell whose page was (or was not) loaded again after its process died. */
  function desktop(reloadedAfterLoss: boolean, stored: string | null) {
    const writes = new Map<string, string>();
    vi.stubGlobal('window', { atomicAtlasShell: { kind: 'desktop', pageRestored: async () => reloadedAfterLoss } });
    vi.stubGlobal('localStorage', { getItem: () => stored, setItem: (key: string, value: string) => writes.set(key, value) });
    vi.stubGlobal('document', { visibilityState: 'visible', addEventListener: () => undefined });
    return writes;
  }

  it('puts the setup back when the app loaded the page again after a loss (VM 300, 12/12)', async () => {
    const { initSession } = await import('../app/state/session');
    mode.value = 'accident';
    accidentSite.value = NAGASAKI;
    const stored = JSON.stringify(captureSession());
    mode.value = 'detonation';
    accidentSite.value = null;
    desktop(true, stored);
    try {
      await initSession();
      expect(mode.value).toBe('accident');
      expect(accidentSite.value).toEqual(NAGASAKI);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('starts empty on an ordinary start, and keeps saving from then on', async () => {
    vi.useFakeTimers();
    const { initSession } = await import('../app/state/session');
    mode.value = 'accident';
    const stored = JSON.stringify(captureSession());
    mode.value = 'detonation';
    const writes = desktop(false, stored);
    try {
      await initSession();
      expect(mode.value).toBe('detonation');
      groundZero.value = NAGASAKI;
      vi.advanceTimersByTime(450);
      expect(parseSession(writes.get('atomic-atlas.session.v1') ?? null)?.detonation.groundZero).toEqual(NAGASAKI);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});
