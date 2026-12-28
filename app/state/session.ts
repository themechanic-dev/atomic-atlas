// What the user has set up, kept so it is still there when the page has to start again.
// Android: the system may stop the page while another app is in front (the Help page in the
// browser, a message) or close the whole app in the background to free memory; it then
// recreates the screen, and the app's own plugin says so. Desktop: the page's process may die
// (a display driver resetting) and the app loads the page again, and says so. Only then is
// the last setup put back. A fresh start (the app closed and opened again, or opened for the
// first time) starts empty, and the browser never saves or restores anything here.

import { batch, effect } from '@preact/signals';
import { DEFAULT_DEFENCE, DEFENCE_PHASES, type DefenceSettings } from '@physics/defence/layers';
import type { TrajectoryShape } from '@physics/ballistics/trajectory';
import type { StabilityClass } from '@physics/dispersion/plume';
import { weaponById } from '../data/catalog';
import type { LngLat } from '../lib/geo';
import { platform } from '../lib/platform';
import { ACCIDENTS, accidentForm, accidentRun, accidentSite, DEFAULT_ACCIDENT_FORM, runAccident, type AccidentForm } from './accident';
import { launchPoint, missileId, picking, restoreMissiles, shape, targets, warheadYieldKt, type PickTarget } from './missiles';
import { DEFAULT_FORM, detonation, form, groundZero, runDetonation, type ScenarioForm } from './simulation';
import { mode, type Mode } from './ui';
import { defence, restoreWar, salvos, type Salvo } from './war';
import { waterDepthGiven } from './water';

const STORAGE_KEY = 'atomic-atlas.session.v1';
/** The most targets or launches kept; far above what the app lets anyone set up. */
const MAX_POINTS = 64;

export interface Session {
  mode: Mode;
  detonation: {
    form: ScenarioForm;
    groundZero: LngLat | null;
    /** Depth of water given by a historical event at ground zero. */
    waterDepthM: number | null;
    /** True when a result was on screen: it is calculated again. */
    detonated: boolean;
  };
  missiles: {
    missileId: string | null;
    launchPoint: LngLat | null;
    targets: LngLat[];
    shape: TrajectoryShape;
    warheadYieldKt: number | null;
    picking: PickTarget;
  };
  war: { salvos: Salvo[]; defence: DefenceSettings };
  accident: { form: AccidentForm; site: LngLat | null; ran: boolean };
}

// --- Reading what was stored ---------------------------------------------------------

type Data = Record<string, unknown>;

const isObject = (value: unknown): value is Data => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

function isOneOf<T extends string>(value: unknown, options: readonly T[]): value is T {
  return typeof value === 'string' && (options as readonly string[]).includes(value);
}

function number(value: unknown, min: number, max: number, fallback: number): number {
  return isNumber(value) && value >= min && value <= max ? value : fallback;
}

function point(value: unknown): LngLat | null {
  if (!isObject(value)) return null;
  const { lng, lat } = value;
  return isNumber(lng) && isNumber(lat) && lng >= -180 && lng <= 180 && lat >= -90 && lat <= 90 ? { lng, lat } : null;
}

function points(value: unknown): LngLat[] {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, MAX_POINTS)
    .map(point)
    .filter((p): p is LngLat => p !== null);
}

const SHAPES = ['minimumEnergy', 'lofted', 'depressed'] as const;

function parseForm(value: unknown): ScenarioForm {
  const out: ScenarioForm = { ...DEFAULT_FORM };
  if (!isObject(value)) return out;
  out.yieldKt = number(value.yieldKt, 0.001, 1_000_000, out.yieldKt);
  if (isOneOf(value.burstMode, ['airburst', 'surface', 'custom'] as const)) out.burstMode = value.burstMode;
  out.heightM = number(value.heightM, -100_000, 1_000_000, out.heightM);
  out.fissionFraction = number(value.fissionFraction, 0, 1, out.fissionFraction);
  out.visibilityM = number(value.visibilityM, 1, 1_000_000, out.visibilityM);
  if (isOneOf(value.windMode, ['live', 'manual'] as const)) out.windMode = value.windMode;
  out.manualWindSpeedMs = number(value.manualWindSpeedMs, 0, 200, out.manualWindSpeedMs);
  out.manualWindFromDeg = number(value.manualWindFromDeg, 0, 360, out.manualWindFromDeg);
  out.weaponId = typeof value.weaponId === 'string' && weaponById(value.weaponId) ? value.weaponId : null;
  if (typeof value.fissionAuto === 'boolean') out.fissionAuto = value.fissionAuto;
  return out;
}

function parseSalvo(value: unknown): Salvo | null {
  if (!isObject(value)) return null;
  const from = point(value.from);
  const list = points(value.targets);
  if (!isNumber(value.id) || typeof value.weaponId !== 'string' || !weaponById(value.weaponId) || !from || list.length === 0) return null;
  if (!isNumber(value.yieldKt) || value.yieldKt <= 0 || !isNumber(value.launchAtS) || value.launchAtS < 0) return null;
  return {
    id: value.id,
    weaponId: value.weaponId,
    yieldKt: value.yieldKt,
    from,
    targets: list,
    shape: isOneOf(value.shape, SHAPES) ? value.shape : 'minimumEnergy',
    launchAtS: value.launchAtS,
  };
}

function parseDefence(value: unknown): DefenceSettings {
  const base = DEFAULT_DEFENCE;
  const data: Data = isObject(value) ? value : {};
  const layers: Data = isObject(data.layers) ? data.layers : {};
  return {
    boostS: number(data.boostS, 0, 10_000, base.boostS),
    terminalHeightM: number(data.terminalHeightM, 0, 10_000_000, base.terminalHeightM),
    layers: Object.fromEntries(
      DEFENCE_PHASES.map((phase) => {
        const stored = layers[phase];
        const layer: Data = isObject(stored) ? stored : {};
        const fallback = base.layers[phase];
        return [
          phase,
          {
            enabled: typeof layer.enabled === 'boolean' ? layer.enabled : fallback.enabled,
            shots: number(layer.shots, 0, 100, fallback.shots),
            killProbability: number(layer.killProbability, 0, 1, fallback.killProbability),
          },
        ];
      }),
    ) as DefenceSettings['layers'],
  };
}

function parseAccidentForm(value: unknown): AccidentForm {
  const out: AccidentForm = { ...DEFAULT_ACCIDENT_FORM };
  if (!isObject(value)) return out;
  if (typeof value.accidentId === 'string' && ACCIDENTS.some((a) => a.id === value.accidentId)) out.accidentId = value.accidentId;
  out.scale = number(value.scale, 0, 1, out.scale);
  if (isOneOf<StabilityClass>(value.stability, ['A', 'B', 'C', 'D', 'E', 'F'])) out.stability = value.stability;
  // The same limits as the wind field: with no wind the plume never arrives (an endless time).
  out.wind10Ms = number(value.wind10Ms, 0.5, 30, out.wind10Ms);
  out.windFromDeg = number(value.windFromDeg, 0, 360, out.windFromDeg);
  out.releaseHeightM = number(value.releaseHeightM, 0, 100_000, out.releaseHeightM);
  out.durationMin = number(value.durationMin, 0, 1_000_000, out.durationMin);
  return out;
}

/** Reads a stored session and keeps only what is still valid; null when nothing usable is there. */
export function parseSession(raw: string | null): Session | null {
  if (!raw) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isObject(data)) return null;
  const d = isObject(data.detonation) ? data.detonation : {};
  const m = isObject(data.missiles) ? data.missiles : {};
  const w = isObject(data.war) ? data.war : {};
  const a = isObject(data.accident) ? data.accident : {};
  const groundZeroAt = point(d.groundZero);
  const site = point(a.site);
  const weapon = typeof m.missileId === 'string' ? weaponById(m.missileId) : null;
  const launch = point(m.launchPoint);
  return {
    mode: isOneOf(data.mode, ['detonation', 'missiles', 'accident', 'inside'] as const) ? data.mode : 'detonation',
    detonation: {
      form: parseForm(d.form),
      groundZero: groundZeroAt,
      waterDepthM: isNumber(d.waterDepthM) && d.waterDepthM > 0 ? d.waterDepthM : null,
      detonated: d.detonated === true && groundZeroAt !== null,
    },
    missiles: {
      missileId: weapon && weapon.rangeKm !== null ? weapon.id : null,
      launchPoint: launch,
      targets: launch ? points(m.targets).slice(0, weapon?.warheadsMax ?? MAX_POINTS) : [],
      shape: isOneOf(m.shape, SHAPES) ? m.shape : 'minimumEnergy',
      warheadYieldKt: weapon && isNumber(m.warheadYieldKt) && m.warheadYieldKt > 0 ? m.warheadYieldKt : null,
      picking: launch && m.picking === 'target' ? 'target' : 'launch',
    },
    war: {
      salvos: Array.isArray(w.salvos)
        ? w.salvos
            .slice(0, MAX_POINTS)
            .map(parseSalvo)
            .filter((s): s is Salvo => s !== null)
        : [],
      defence: parseDefence(w.defence),
    },
    accident: { form: parseAccidentForm(a.form), site, ran: a.ran === true && site !== null },
  };
}

// --- Taking and putting back ---------------------------------------------------------

/** What is on screen now, in the form it is stored. */
export function captureSession(): Session {
  const at = groundZero.value;
  const water = waterDepthGiven.value;
  return {
    mode: mode.value,
    detonation: {
      form: { ...form.value },
      groundZero: at,
      waterDepthM: water && at && water.at.lat === at.lat && water.at.lng === at.lng ? water.depthM : null,
      detonated: detonation.value !== null && at !== null,
    },
    missiles: {
      missileId: missileId.value,
      launchPoint: launchPoint.value,
      targets: targets.value,
      shape: shape.value,
      warheadYieldKt: warheadYieldKt.value,
      picking: picking.value,
    },
    war: { salvos: salvos.value, defence: defence.value },
    accident: { form: { ...accidentForm.value }, site: accidentSite.value, ran: accidentRun.value !== null },
  };
}

/** Puts a session back and calculates again the results that were on screen. */
export function applySession(session: Session): void {
  batch(() => {
    form.value = { ...session.detonation.form };
    groundZero.value = session.detonation.groundZero;
    const at = session.detonation.groundZero;
    waterDepthGiven.value = at && session.detonation.waterDepthM ? { at, depthM: session.detonation.waterDepthM } : null;
    restoreMissiles(session.missiles);
    restoreWar(session.war.salvos, session.war.defence);
    accidentForm.value = { ...session.accident.form };
    accidentSite.value = session.accident.site;
    mode.value = session.mode;
  });
  if (session.accident.ran) runAccident();
  if (session.detonation.detonated) void runDetonation();
}

// --- When the page starts again -------------------------------------------------------

/**
 * How to ask whether the page is starting again with a setup to put back: Android recreated
 * the screen, or the desktop app loaded the page again after its process died. Null in the
 * browser, where neither happens.
 */
function restartAsker(): (() => Promise<boolean>) | null {
  const where = platform();
  if (where === 'android' && typeof window.Capacitor?.nativePromise === 'function') {
    return async () => {
      const answer = (await window.Capacitor!.nativePromise!('Session', 'restored')) as { restored?: boolean } | null;
      return answer?.restored === true;
    };
  }
  if (where === 'desktop' && typeof window.atomicAtlasShell?.pageRestored === 'function') {
    return async () => (await window.atomicAtlasShell!.pageRestored!()) === true;
  }
  return null;
}

function save(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(captureSession()));
  } catch {
    // Storage can be full or unavailable; the app still works, only without this safety net.
  }
}

/**
 * In the apps: puts back the last setup if the page is starting again (see above), then keeps
 * the setup saved as it changes and whenever the app goes to the background. Call once at
 * start-up.
 */
export async function initSession(): Promise<void> {
  const asker = restartAsker();
  if (!asker) return;
  let restarted = false;
  try {
    restarted = await asker();
  } catch {
    restarted = false;
  }
  if (restarted) {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(STORAGE_KEY);
    } catch {
      stored = null;
    }
    const session = parseSession(stored);
    if (session) applySession(session);
  } else {
    // A new start: what an earlier run left is not this run's setup. It is cleared at once, so
    // it cannot come back if this page dies before its first save and is loaded again.
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // No storage: nothing to clear.
    }
  }
  // Saving starts only now, so what was stored is not overwritten before it is read.
  let timer: ReturnType<typeof setTimeout> | null = null;
  effect(() => {
    captureSession();
    if (timer) clearTimeout(timer);
    timer = setTimeout(save, 400);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') save();
  });
}
