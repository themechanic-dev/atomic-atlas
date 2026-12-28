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

/** How a weapon is drawn. Only the ballistic missile exists so far; the others follow (ΣΧΕΔΙΟ §14). */
export type AnatomyTemplate = 'ballistic';

/** The kinds of part a drawing may have, per template. */
export const PART_KINDS = {
  ballistic: ['nose', 'warhead', 'guidance', 'bus', 'stage', 'nozzle'],
} as const satisfies Record<AnatomyTemplate, readonly string[]>;

export type PartKind = (typeof PART_KINDS)[AnatomyTemplate][number];
export type Propellant = 'solid' | 'liquid';

export interface AnatomyPart {
  id: string;
  kind: PartKind;
  /** Share of the whole length, from the tail to the nose; 0 for a part drawn inside another. */
  share: number;
  /** The part this one is drawn inside (the warheads under the nose cone). */
  inside?: string;
  propellant?: Propellant;
  /** Published name of a motor or an engine. */
  name?: string;
  /** How many (nozzles). */
  count?: number;
}

/** The figures a source can stand for. */
export type Figure = 'lengthM' | 'diameterM' | 'massKg' | 'stages' | 'bus' | 'warheadsToday' | 'drawing';

export interface AnatomySource extends SourceRef {
  covers: Figure[];
}

export interface Anatomy {
  id: string;
  template: AnatomyTemplate;
  /** How the voice says the name, where the written one reads badly ("Minuteman III"). */
  spoken?: Partial<Record<'en' | 'el', string>>;
  lengthM: number;
  /** Diameter of the widest part (the first stage). */
  diameterM: number;
  /** Launch weight. */
  massKg: number;
  /** Width of the upper stages as a share of the first, where a source or a diagram gives it. */
  upperRatio?: number;
  /** Warheads each missile carries today, where it is fewer than it was built for. */
  warheadsToday?: number;
  /** Parts from the nose to the tail, in the order they are explained. */
  parts: AnatomyPart[];
  /** "diagram": the lengths of the stages and the width of the upper ones follow a published diagram, not published figures (said on screen). */
  drawing?: 'diagram';
  /** True when a number is an estimate of analysts rather than a published figure; shown on screen. */
  estimate?: boolean;
  sources: AnatomySource[];
}

export const ANATOMIES: Anatomy[] = anatomyJson as Anatomy[];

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
  stage: ['id', 'kind', 'share', 'propellant', 'name'],
  nozzle: ['id', 'kind', 'share', 'count'],
};

const ANATOMY_FIELDS = ['id', 'template', 'spoken', 'lengthM', 'diameterM', 'massKg', 'upperRatio', 'warheadsToday', 'parts', 'drawing', 'estimate', 'sources'];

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
  for (const [field, value] of [['lengthM', a.lengthM], ['diameterM', a.diameterM], ['massKg', a.massKg]] as const) {
    if (!(typeof value === 'number' && Number.isFinite(value) && value > 0)) say(`${field} must be a positive number`);
  }
  if (a.upperRatio !== undefined && !(a.upperRatio > 0.3 && a.upperRatio <= 1)) say('upperRatio out of range');
  if (a.drawing !== undefined && a.drawing !== 'diagram') say('unknown drawing note');
  if (a.spoken !== undefined && Object.keys(a.spoken).some((k) => k !== 'en' && k !== 'el')) say('spoken names only in en and el');
  if (a.warheadsToday !== undefined && weapon && !(Number.isInteger(a.warheadsToday) && a.warheadsToday >= 1 && a.warheadsToday < weapon.warheadsMax)) {
    say('warheadsToday must be fewer than the catalogue maximum');
  }
  const ids = new Set<string>();
  let total = 0;
  for (const part of a.parts) {
    if (!kinds.includes(part.kind)) {
      say(`part ${part.id}: kind ${String(part.kind)} is not allowed in a ${a.template} drawing`);
      continue;
    }
    for (const key of Object.keys(part)) if (!PART_FIELDS[part.kind].includes(key)) say(`part ${part.id}: field ${key} is not allowed on a ${part.kind}`);
    if (ids.has(part.id)) say(`part ${part.id} twice`);
    ids.add(part.id);
    if (!(part.share >= 0 && part.share < 1)) say(`part ${part.id}: share out of range`);
    total += part.share;
    if (part.inside !== undefined && part.share !== 0) say(`part ${part.id}: a part drawn inside another takes no length of its own`);
    if (part.propellant !== undefined && part.propellant !== 'solid' && part.propellant !== 'liquid') say(`part ${part.id}: unknown propellant`);
    if (part.count !== undefined && !(Number.isInteger(part.count) && part.count >= 1 && part.count <= 8)) say(`part ${part.id}: count out of range`);
  }
  for (const part of a.parts) if (part.inside !== undefined && !ids.has(part.inside)) say(`part ${part.id}: inside an unknown part`);
  if (Math.abs(total - 1) > 0.01) say(`shares add up to ${total.toFixed(3)}, not 1`);
  if (!a.parts.some((p) => p.kind === 'warhead')) say('no warhead part');
  const stages = a.parts.filter((p) => p.kind === 'stage');
  if (a.template === 'ballistic' && stages.length === 0) say('a ballistic missile needs at least one stage');
  if (a.parts.some((p) => (p.kind === 'stage' || p.kind === 'bus') && !p.propellant)) say('every stage and post-boost engine needs its propellant');
  // Every figure stands on a source.
  const covered = new Set(a.sources.flatMap((s) => s.covers));
  const needed: Figure[] = ['lengthM', 'diameterM', 'massKg', 'stages'];
  if (a.parts.some((p) => p.kind === 'bus')) needed.push('bus');
  if (a.warheadsToday !== undefined) needed.push('warheadsToday');
  if (a.drawing) needed.push('drawing');
  for (const figure of needed) if (!covered.has(figure)) say(`no source for ${figure}`);
  for (const s of a.sources) {
    if (!s.title || !s.publisher || !/^\d{4}(-\d{2})?$/.test(s.date) || !/^https:\/\//.test(s.url)) say(`incomplete source ${s.title || s.url}`);
  }
  return problems;
}
