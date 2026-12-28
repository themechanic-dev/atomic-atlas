// What the "Inside" view draws: each weapon's main parts, from published figures.
//
// The boundary of the app (ΣΧΕΔΙΟ §1) is kept here, in the data itself: a part can only be
// one of the kinds below, each drawn as a museum or an encyclopaedia would show it. A
// warhead is always one closed piece: its place, its number and its power (from the
// catalogue), never what is inside it. Nothing here says how a weapon is made, armed or
// set off, nor how accurate it is. validateAnatomy() fails on anything else, and a test
// runs it on every build.

import anatomyJson from '@data/anatomy.json';
import { WEAPONS, type SourceRef, type Weapon } from './catalog';

/**
 * How a weapon is drawn: a ballistic missile (stages one above the other), a cruise missile
 * (a small pilotless plane with a jet engine), a bomb, a glider on the rocket that carries it,
 * or a torpedo.
 */
export type AnatomyTemplate = 'ballistic' | 'cruise' | 'bomb' | 'glide' | 'torpedo';

/** The kinds of part a drawing may have, per template. */
export const PART_KINDS = {
  ballistic: ['nose', 'warhead', 'guidance', 'bus', 'stage', 'nozzle'],
  cruise: ['guidance', 'warhead', 'fuel', 'wing', 'turbine', 'ramjet', 'engine', 'propulsion', 'fin', 'booster'],
  bomb: ['casing', 'warhead', 'parachute', 'fin'],
  // The glider carries the warhead: one closed piece, under the nose cone of its rocket.
  glide: ['nose', 'glider', 'guidance', 'stage', 'nozzle'],
  // The power unit of a nuclear-powered torpedo or missile is one closed piece, like a warhead.
  torpedo: ['guidance', 'warhead', 'propulsion', 'propeller', 'fin'],
} as const satisfies Record<AnatomyTemplate, readonly string[]>;

export type PartKind = (typeof PART_KINDS)[AnatomyTemplate][number];
export type Propellant = 'solid' | 'liquid';
/** The outline of a bomb's case, as photographs show it. */
export type CaseShape = 'ogive' | 'round' | 'blunt' | 'egg';
/** Tail fins: four plain fins, or fins joined by a box. */
export type FinStyle = 'cross' | 'box';

export interface AnatomyPart {
  id: string;
  kind: PartKind;
  /**
   * Share of the whole length. 0 for a part drawn inside or on another. Where no source gives
   * the lengths of the parts, the data leaves it out and the typical share of the kind is used
   * (the drawing is then "schematic", and the panel says so).
   */
  share: number;
  /** The part this one is drawn inside (the warheads under the nose cone, the charge in a bomb). */
  inside?: string;
  /** The part this one is fixed on, outside (the wings and the fins of a cruise missile, the boosters strapped around a core). */
  on?: string;
  propellant?: Propellant;
  /** Published name of a motor or an engine. */
  name?: string;
  /** How many (nozzles; the boosters strapped around the core of a rocket). */
  count?: number;
  /** The kind of jet engine, where a source names it. */
  cycle?: 'turbofan' | 'turbojet';
  /** Outline of a bomb's case. */
  shape?: CaseShape;
  /** How the tail fins of a bomb are built. */
  style?: FinStyle;
}

/** The outer sizes of a weapon that a source may not give. */
export type Size = 'lengthM' | 'diameterM' | 'massKg';

/** The figures a source can stand for. */
export type Figure = 'lengthM' | 'diameterM' | 'massKg' | 'wingspanM' | 'stages' | 'bus' | 'engine' | 'parachute' | 'warheadsToday' | 'drawing';

export interface AnatomySource extends SourceRef {
  covers: Figure[];
}

export interface Anatomy {
  id: string;
  template: AnatomyTemplate;
  /** How the voice says the name, where the written one reads badly ("Minuteman III"). */
  spoken?: Partial<Record<'en' | 'el', string>>;
  lengthM: number;
  /** Diameter of the widest part (the first stage, the body of a cruise missile, the case of a bomb). */
  diameterM: number;
  /** Launch weight (a bomb's weight). */
  massKg: number;
  /** Span of the wings of a cruise missile, where a source gives it. */
  wingspanM?: number;
  /** Width of the upper stages as a share of the first, where a source or a diagram gives it. */
  upperRatio?: number;
  /** Warheads each missile carries today, where it is fewer than it was built for. */
  warheadsToday?: number;
  /** Parts from the nose to the tail, in the order they are explained. */
  parts: AnatomyPart[];
  /**
   * "diagram": the lengths of the parts follow a published diagram, not published figures.
   * "schematic": no source gives them, so they are drawn in typical proportions.
   * Both are said on screen.
   */
  drawing?: 'diagram' | 'schematic';
  /** True when a number is an estimate of analysts rather than a published figure; shown on screen. */
  estimate?: boolean;
  /**
   * Sizes no source gives. The numbers stored for them only shape the drawing: they are never
   * shown or said, the panel says "not published" instead, and the drawing is "schematic".
   */
  unpublished?: Size[];
  sources: AnatomySource[];
}

/** A part as the data file holds it: its share may be left out. */
type StoredPart = Omit<AnatomyPart, 'share'> & { share?: number };
type StoredAnatomy = Omit<Anatomy, 'parts'> & { parts: StoredPart[] };

/** How long a part of each kind typically is, as a weight among the parts without a published length. */
const TYPICAL: Record<AnatomyTemplate, Partial<Record<PartKind, number>>> = {
  ballistic: { nose: 0.16, warhead: 0.12, guidance: 0.035, bus: 0.045, nozzle: 0.05 },
  cruise: { guidance: 0.13, warhead: 0.15, fuel: 0.36, turbine: 0.22, ramjet: 0.3, engine: 0.26, propulsion: 0.4, booster: 0.12 },
  bomb: { casing: 0.6, parachute: 0.15, fin: 0.25 },
  glide: { nose: 0.2, guidance: 0.035, nozzle: 0.05 },
  torpedo: { guidance: 0.14, warhead: 0.16, propulsion: 0.5, propeller: 0.2 },
};
/** Stages from the first up: the first is the longest. */
const TYPICAL_STAGE = [0.42, 0.26, 0.17, 0.12];

/** A part drawn inside or on another takes no length of its own. */
const attached = (p: { inside?: string; on?: string }): boolean => p.inside !== undefined || p.on !== undefined;

/**
 * Fills in the shares the data leaves out, from the typical proportions of the kind, and marks
 * the drawing "schematic" when it does. Exported for the tests.
 */
export function normalizeAnatomy(stored: StoredAnatomy): Anatomy {
  const outer = stored.parts.filter((p) => !attached(p));
  const missing = outer.filter((p) => p.share === undefined);
  // Boosters strapped around a core take no length of their own.
  const stagesFromTail = stored.parts.filter((p) => p.kind === 'stage' && !attached(p)).reverse();
  const weight = (p: StoredPart): number =>
    p.kind === 'stage' && (stored.template === 'ballistic' || stored.template === 'glide')
      ? TYPICAL_STAGE[Math.min(stagesFromTail.indexOf(p), TYPICAL_STAGE.length - 1)]!
      : (TYPICAL[stored.template][p.kind] ?? 0.1);
  const given = outer.reduce((sum, p) => sum + (p.share ?? 0), 0);
  const left = Math.max(0, 1 - given);
  const total = missing.reduce((sum, p) => sum + weight(p), 0) || 1;
  const parts: AnatomyPart[] = stored.parts.map((p) => ({
    ...p,
    share: p.share ?? (attached(p) ? 0 : Math.round((left * weight(p)) / total * 10000) / 10000),
  }));
  // Rounding must not leave the lengths a hair off the whole.
  if (missing.length) {
    const last = parts.find((p) => p.id === missing[missing.length - 1]!.id)!;
    last.share = Math.round((last.share + 1 - parts.filter((p) => !attached(p)).reduce((s, p) => s + p.share, 0)) * 10000) / 10000;
  }
  const out: Anatomy = { ...stored, parts };
  // Without a published length or width, the drawing can only show the kind of weapon, not its shape.
  const unsized = stored.unpublished?.some((f) => f !== 'massKg') ?? false;
  if ((missing.length || unsized) && !stored.drawing) out.drawing = 'schematic';
  return out;
}

export const ANATOMIES: Anatomy[] = (anatomyJson as StoredAnatomy[]).map(normalizeAnatomy);

/** The data as stored, before the shares are filled in (for the tests). */
export const STORED_ANATOMIES = anatomyJson as StoredAnatomy[];

export function anatomyById(id: string | null): Anatomy | null {
  return ANATOMIES.find((a) => a.id === id) ?? null;
}

/** The weapons that can be shown inside, in the order of the catalogue. */
export function insideWeapons(): Weapon[] {
  return WEAPONS.filter((w) => ANATOMIES.some((a) => a.id === w.id));
}

/** Fields a part may carry, per kind. A warhead has no fields that could describe its inside. */
const PART_FIELDS: Record<PartKind, readonly string[]> = {
  nose: ['id', 'kind', 'share'],
  warhead: ['id', 'kind', 'share', 'inside'],
  guidance: ['id', 'kind', 'share'],
  bus: ['id', 'kind', 'share', 'propellant', 'name'],
  stage: ['id', 'kind', 'share', 'propellant', 'name', 'on', 'count'],
  nozzle: ['id', 'kind', 'share', 'count'],
  glider: ['id', 'kind', 'share', 'inside'],
  propulsion: ['id', 'kind', 'share'],
  propeller: ['id', 'kind', 'share'],
  fuel: ['id', 'kind', 'share'],
  wing: ['id', 'kind', 'share', 'on'],
  turbine: ['id', 'kind', 'share', 'name', 'cycle'],
  ramjet: ['id', 'kind', 'share'],
  engine: ['id', 'kind', 'share', 'propellant', 'name'],
  fin: ['id', 'kind', 'share', 'on', 'style'],
  booster: ['id', 'kind', 'share', 'propellant'],
  casing: ['id', 'kind', 'share', 'shape'],
  parachute: ['id', 'kind', 'share'],
};

/** Where a part may be drawn inside or on another: the kind of the part, and the kinds of its host. */
const HOSTS: Partial<Record<PartKind, { inside?: readonly PartKind[]; on?: readonly PartKind[] }>> = {
  warhead: { inside: ['nose', 'casing'] },
  glider: { inside: ['nose'] },
  wing: { on: ['fuel', 'warhead', 'guidance', 'propulsion'] },
  fin: { on: ['turbine', 'ramjet', 'engine', 'propulsion', 'fuel', 'booster', 'propeller'] },
  stage: { on: ['stage'] },
};

/** The drawing each kind of weapon in the catalogue gets. */
export function templateOf(category: Weapon['category']): AnatomyTemplate {
  switch (category) {
    case 'bomb':
    case 'cruise':
    case 'glide':
    case 'torpedo':
      return category;
    default:
      return 'ballistic';
  }
}

const ANATOMY_FIELDS = ['id', 'template', 'spoken', 'lengthM', 'diameterM', 'massKg', 'wingspanM', 'upperRatio', 'warheadsToday', 'parts', 'drawing', 'estimate', 'unpublished', 'sources'];

/** Everything wrong with one drawing; empty when it keeps to the boundary and every figure has a source. */
export function validateAnatomy(a: Anatomy, weapons: Weapon[] = WEAPONS): string[] {
  const problems: string[] = [];
  const say = (text: string): void => void problems.push(`${a.id}: ${text}`);
  const weapon = weapons.find((w) => w.id === a.id);
  if (!weapon) say('no weapon of this id in the catalogue');
  else if (weapon.category === 'test') say('a test device is not shown inside');
  for (const key of Object.keys(a)) if (!ANATOMY_FIELDS.includes(key)) say(`unknown field ${key}`);
  const kinds = PART_KINDS[a.template] as readonly string[] | undefined;
  if (!kinds) {
    say(`unknown template ${String(a.template)}`);
    return problems;
  }
  if (weapon) {
    const expected = templateOf(weapon.category);
    if (a.template !== expected) say(`a ${weapon.category} is drawn as ${expected}, not ${a.template}`);
  }
  for (const [field, value] of [['lengthM', a.lengthM], ['diameterM', a.diameterM], ['massKg', a.massKg]] as const) {
    if (!(typeof value === 'number' && Number.isFinite(value) && value > 0)) say(`${field} must be a positive number`);
  }
  if (a.diameterM >= a.lengthM) say('diameter must be less than the length');
  if (a.wingspanM !== undefined && (a.template !== 'cruise' || !(a.wingspanM > a.diameterM && a.wingspanM < a.lengthM * 1.2))) say('wingspanM out of range');
  if (a.upperRatio !== undefined && !((a.template === 'ballistic' || a.template === 'glide') && a.upperRatio > 0.3 && a.upperRatio <= 1)) say('upperRatio out of range');
  if (a.unpublished !== undefined && (a.unpublished.length === 0 || a.unpublished.some((f) => f !== 'lengthM' && f !== 'diameterM' && f !== 'massKg'))) say('unknown unpublished size');
  if (a.drawing !== undefined && a.drawing !== 'diagram' && a.drawing !== 'schematic') say('unknown drawing note');
  if (a.spoken !== undefined && Object.keys(a.spoken).some((k) => k !== 'en' && k !== 'el')) say('spoken names only in en and el');
  if (a.warheadsToday !== undefined && weapon && !(Number.isInteger(a.warheadsToday) && a.warheadsToday >= 1 && a.warheadsToday < weapon.warheadsMax)) {
    say('warheadsToday must be fewer than the catalogue maximum');
  }
  const byId = new Map<string, AnatomyPart>();
  let total = 0;
  for (const part of a.parts) {
    if (!kinds.includes(part.kind)) {
      say(`part ${part.id}: kind ${String(part.kind)} is not allowed in a ${a.template} drawing`);
      continue;
    }
    for (const key of Object.keys(part)) if (!PART_FIELDS[part.kind].includes(key)) say(`part ${part.id}: field ${key} is not allowed on a ${part.kind}`);
    if (byId.has(part.id)) say(`part ${part.id} twice`);
    byId.set(part.id, part);
    if (!(part.share >= 0 && part.share < 1)) say(`part ${part.id}: share out of range`);
    total += part.share;
    if (attached(part) && part.share !== 0) say(`part ${part.id}: a part drawn inside or on another takes no length of its own`);
    if (!attached(part) && !(part.share > 0)) say(`part ${part.id}: a part of its own needs a length`);
    if (part.propellant !== undefined && part.propellant !== 'solid' && part.propellant !== 'liquid') say(`part ${part.id}: unknown propellant`);
    if (part.count !== undefined && !(Number.isInteger(part.count) && part.count >= 1 && part.count <= 8)) say(`part ${part.id}: count out of range`);
    if (part.kind === 'stage' && (part.on === undefined) !== (part.count === undefined)) say(`part ${part.id}: boosters strapped around a core say how many, and only they do`);
    if (part.cycle !== undefined && part.cycle !== 'turbofan' && part.cycle !== 'turbojet') say(`part ${part.id}: unknown cycle`);
    if (part.shape !== undefined && !['ogive', 'round', 'blunt', 'egg'].includes(part.shape)) say(`part ${part.id}: unknown shape`);
    if (part.style !== undefined && part.style !== 'cross' && part.style !== 'box') say(`part ${part.id}: unknown style`);
  }
  for (const part of a.parts) {
    for (const how of ['inside', 'on'] as const) {
      const hostId = part[how];
      if (hostId === undefined) continue;
      const host = byId.get(hostId);
      const allowed = HOSTS[part.kind]?.[how];
      if (!host) say(`part ${part.id}: ${how} an unknown part`);
      else if (!allowed || !allowed.includes(host.kind)) say(`part ${part.id}: a ${part.kind} cannot be drawn ${how} a ${host.kind}`);
      else if (attached(host)) say(`part ${part.id}: its host is itself drawn inside or on another`);
    }
  }
  if (Math.abs(total - 1) > 0.01) say(`shares add up to ${total.toFixed(3)}, not 1`);
  const warheads = a.parts.filter((p) => p.kind === 'warhead');
  // A glider carries its warhead inside it: the glider is the one closed piece drawn.
  if (a.template === 'glide' ? warheads.length !== 0 : warheads.length !== 1) say('exactly one warhead part');
  const of = (kind: PartKind): AnatomyPart[] => a.parts.filter((p) => p.kind === kind);
  switch (a.template) {
    case 'ballistic': {
      if (of('stage').length === 0) say('a ballistic missile needs at least one stage');
      const w = warheads[0];
      // The warheads sit under a nose cone, or a single one is itself the front of the missile.
      if (w && w.inside === undefined && a.parts[0] !== w) say('a warhead without a nose cone is the front of the missile');
      if (w && w.inside === undefined && weapon && weapon.warheadsMax > 1) say('several warheads sit under a nose cone');
      if (of('nose').length > 1 || of('nozzle').length > 1 || of('guidance').length > 1 || of('bus').length > 1) say('one nose, one guidance, one top engine and one set of nozzles at most');
      if (of('stage').some((p) => !p.propellant)) say('every stage needs its propellant');
      const strapped = of('stage').filter((p) => p.on !== undefined);
      if (strapped.length > 1) say('one set of boosters strapped around the core at most');
      if (strapped.length && of('stage').filter((p) => p.on === undefined).length !== 1) say('boosters are strapped around a single core');
      break;
    }
    case 'glide': {
      if (of('stage').length === 0) say('a glider rides on a rocket with at least one stage');
      if (of('stage').some((p) => !p.propellant)) say('every stage needs its propellant');
      if (of('stage').some((p) => p.on !== undefined)) say('no strapped boosters under a glider');
      if (of('glider').length !== 1 || byId.get(of('glider')[0]!.inside ?? '')?.kind !== 'nose') say('one glider, under the nose cone');
      if (a.parts[0]?.kind !== 'nose') say('the nose cone is the front of the rocket');
      if (weapon && weapon.warheadsMax > 1) say('a glider carries one warhead');
      break;
    }
    case 'torpedo': {
      if (of('propulsion').length !== 1) say('a torpedo has one power unit');
      if (of('propeller').length !== 1 || a.parts.filter((p) => !attached(p)).at(-1)?.kind !== 'propeller') say('the propeller is at the tail');
      if (a.parts[0]?.kind !== 'guidance') say('the guidance is at the front of a torpedo');
      if (warheads[0]?.inside !== undefined) say('the warhead of a torpedo is a section of its own');
      break;
    }
    case 'cruise': {
      const engines = [...of('turbine'), ...of('ramjet'), ...of('engine'), ...of('propulsion')];
      if (engines.length !== 1) say('a cruise missile has one engine: a turbine, a ramjet, a rocket or a power unit');
      if (of('engine').some((p) => !p.propellant)) say('a rocket engine needs its propellant');
      if (of('booster').some((p) => p.propellant !== 'solid')) say('a booster burns solid fuel');
      if (of('booster').some((p) => a.parts[a.parts.length - 1] !== p)) say('the booster is at the tail');
      if (warheads[0]?.inside !== undefined) say('the warhead of a cruise missile is a section of its own');
      // One heated by a power unit burns no fuel in flight.
      if (of('fuel').length !== (of('propulsion').length ? 0 : 1)) say(of('propulsion').length ? 'a missile with a power unit has no fuel tank' : 'a cruise missile has one fuel tank');
      break;
    }
    case 'bomb': {
      if (of('casing').length !== 1) say('a bomb has one case');
      if (warheads[0] && byId.get(warheads[0].inside ?? '')?.kind !== 'casing') say('the charge of a bomb is drawn inside its case');
      if (of('fin').length !== 1 || of('fin')[0]!.on !== undefined) say('a bomb has one tail with its fins');
      break;
    }
  }
  // Every figure stands on a source.
  const covered = new Set(a.sources.flatMap((s) => s.covers));
  const needed: Figure[] = (['lengthM', 'diameterM', 'massKg'] as const).filter((f) => !a.unpublished?.includes(f));
  if (a.template === 'ballistic' || a.template === 'glide') needed.push('stages');
  if (a.template === 'cruise' || a.template === 'torpedo') needed.push('engine');
  if (a.parts.some((p) => p.kind === 'bus')) needed.push('bus');
  if (a.parts.some((p) => p.kind === 'parachute')) needed.push('parachute');
  if (a.wingspanM !== undefined) needed.push('wingspanM');
  if (a.warheadsToday !== undefined) needed.push('warheadsToday');
  if (a.drawing === 'diagram') needed.push('drawing');
  for (const figure of needed) if (!covered.has(figure)) say(`no source for ${figure}`);
  for (const s of a.sources) {
    if (!s.title || !s.publisher || !/^\d{4}(-\d{2})?$/.test(s.date) || !/^https:\/\//.test(s.url)) say(`incomplete source ${s.title || s.url}`);
  }
  return problems;
}

/** Problems of the data as stored: a "diagram" drawing must give every length itself. */
export function validateStored(stored: StoredAnatomy): string[] {
  const problems: string[] = [];
  if (stored.drawing === 'diagram' && stored.parts.some((p) => !attached(p) && p.share === undefined)) problems.push(`${stored.id}: a drawing from a diagram gives every length`);
  if (stored.drawing === 'schematic') problems.push(`${stored.id}: "schematic" is worked out from the missing lengths, not stored`);
  const given = stored.parts.filter((p) => !attached(p) && p.share !== undefined).reduce((s, p) => s + p.share!, 0);
  if (given > 0.95 && stored.parts.some((p) => !attached(p) && p.share === undefined)) problems.push(`${stored.id}: the given lengths leave no room for the others`);
  return problems;
}
