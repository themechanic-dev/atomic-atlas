// What the "Inside" view says and writes about each part. Every sentence is a fixed template
// of the translations, filled in from the data (app/data/anatomy.ts and the catalogue): no
// text is made up while the app runs, so nothing can be said that the data does not hold.

import type { Anatomy, AnatomyPart } from '../data/anatomy';
import type { Weapon } from '../data/catalog';
import { t } from '../i18n';
import { formatDistance, formatNumber } from '../lib/format';
import { settings } from '../state/settings';

const FOOT = 0.3048;

/** One thing the voice says: `text` is written under the picture, `speech` is read aloud. */
export interface Line {
  id: string;
  /** The part lit while it is said; null for the opening and the closing words. */
  part: string | null;
  text: string;
  speech: string;
}

/** Grammatical gender of the counted word, for languages that need it (Greek). */
type Gender = 'f' | 'n';

function count(n: number, gender: Gender): string {
  return n >= 1 && n <= 12 ? t(`inside.count.${gender}.${n}`) : String(n);
}

function ordinal(n: number): string {
  return n >= 1 && n <= 5 ? t(`inside.ordinal.${n}`) : String(n);
}

function capital(text: string): string {
  return text.charAt(0).toLocaleUpperCase(settings.value.language) + text.slice(1);
}

/** A list read out: "a, b, and c". */
function list(items: string[]): string {
  if (items.length <= 1) return items.join('');
  if (items.length === 2) return `${items[0]}${t('inside.say.and2')}${items[1]}`;
  return `${items.slice(0, -1).join(', ')}${t('inside.say.and')}${items[items.length - 1]}`;
}

/** The stages from the bottom up: stage 1 lifts the missile off. */
function stagesFromTail(a: Anatomy): AnatomyPart[] {
  return a.parts.filter((p) => p.kind === 'stage').reverse();
}

function stageNumber(a: Anatomy, part: AnatomyPart): number {
  return stagesFromTail(a).indexOf(part) + 1;
}

function warheadCount(a: Anatomy, weapon: Weapon): { max: number; today: number | null } {
  return { max: Math.max(1, weapon.warheadsMax), today: a.warheadsToday ?? null };
}

/** A yield written on screen: "300–335 kt". */
export function yieldRange(kts: number[]): string {
  if (kts.length === 0) return '–';
  const low = Math.min(...kts);
  const high = Math.max(...kts);
  const unit = (kt: number): { n: number; u: string } => (kt >= 1000 ? { n: kt / 1000, u: 'Mt' } : kt < 1 ? { n: kt * 1000, u: 't' } : { n: kt, u: 'kt' });
  const a = unit(low);
  const b = unit(high);
  if (low === high) return `${formatNumber(a.n)} ${a.u}`;
  if (a.u === b.u) return `${formatNumber(a.n)}–${formatNumber(b.n)} ${a.u}`;
  return `${formatNumber(a.n)} ${a.u} – ${formatNumber(b.n)} ${b.u}`;
}

/** A yield read aloud: "300 to 335 kilotons". */
function spokenYield(kts: number[]): string {
  const low = Math.min(...kts);
  const high = Math.max(...kts);
  const mt = (kt: number): boolean => kt >= 1000;
  const n = (kt: number): string => formatNumber(mt(kt) ? kt / 1000 : kt);
  if (low === high) return t(`inside.yield.${mt(low) ? 'mt' : 'kt'}${n(low) === '1' ? '.one' : ''}`, { n: n(low) });
  if (mt(low) === mt(high)) return t(mt(low) ? 'inside.yield.mt.range' : 'inside.yield.kt.range', { a: n(low), b: n(high) });
  return t('inside.yield.mixed', { a: n(low), b: n(high) });
}

function spokenLength(metres: number): string {
  if (settings.value.distance === 'mi') return t('speech.unit.ft', { n: formatNumber(metres / FOOT, 2) });
  return t('speech.unit.m', { n: formatNumber(metres, 2) });
}

function spokenMass(kg: number): string {
  if (kg < 1000) return t('inside.unit.kg', { n: formatNumber(kg, 2) });
  return t('inside.unit.tonnes', { n: formatNumber(kg / 1000, 2) });
}

/** A weight written on screen: kilograms below a tonne. */
function writtenMass(kg: number): string {
  return kg < 1000 ? `${formatNumber(kg, 3)} kg` : `${formatNumber(kg / 1000, 3)} t`;
}

/** Where the weapon waits, from the first of its platforms that has a sentence. */
const WHERE = ['silo', 'road-mobile', 'rail-mobile', 'submarine', 'ship', 'aircraft', 'surface'];

/** True when every stage burns solid fuel: such a missile has no pumps or turbines at all. */
function allSolid(a: Anatomy): boolean {
  const stages = stagesFromTail(a);
  return stages.length > 0 && stages.every((s) => s.propellant === 'solid') && !a.parts.some((p) => p.kind === 'bus' && p.propellant === 'liquid');
}

const has = (a: Anatomy, kind: AnatomyPart['kind']): boolean => a.parts.some((p) => p.kind === kind);

/** Boosters strapped around a core, and the core they are strapped to. */
const strapOns = (a: Anatomy): AnatomyPart | undefined => a.parts.find((p) => p.kind === 'stage' && p.on !== undefined);
const isCore = (a: Anatomy, part: AnatomyPart): boolean => strapOns(a)?.on === part.id;

/** The part's name, as the list and the label on the picture show it. */
export function partTitle(a: Anatomy, weapon: Weapon, part: AnatomyPart): string {
  switch (part.kind) {
    case 'warhead':
      if (a.template === 'bomb') return t('inside.part.charge');
      return t(warheadCount(a, weapon).max > 1 ? 'inside.part.warheads' : 'inside.part.warhead');
    case 'stage':
      return t('inside.part.stage', { ordinal: capital(ordinal(stageNumber(a, part))) });
    case 'nozzle':
      return t((part.count ?? 1) > 1 ? 'inside.part.nozzles' : 'inside.part.nozzle');
    default:
      return t(`inside.part.${part.kind}`);
  }
}

/** The one line under the part's name in the list. */
export function partNote(a: Anatomy, weapon: Weapon, part: AnatomyPart): string {
  const { max, today } = warheadCount(a, weapon);
  const joined = (...bits: Array<string | null | undefined>): string => bits.filter(Boolean).join(' · ');
  switch (part.kind) {
    case 'nose':
      if (a.template === 'glide') return t('inside.note.nose.glide');
      return t(max > 1 ? 'inside.note.nose' : 'inside.note.nose.one');
    case 'warhead': {
      const bits = max > 1 ? [t('inside.note.built', { n: max })] : [];
      if (today !== null) bits.push(t('inside.note.today', { n: today }));
      bits.push(yieldRange(weapon.yieldsKt));
      return bits.join(' · ');
    }
    case 'guidance':
      return t(a.template === 'torpedo' ? 'inside.note.guidance.torpedo' : 'inside.note.guidance');
    case 'bus':
      return [part.propellant ? t(`inside.fuel.${part.propellant}`) : null, t('inside.note.bus')].filter(Boolean).join(' · ');
    case 'stage': {
      const n = stageNumber(a, part);
      const total = stagesFromTail(a).length;
      const fuel = part.propellant ? t(`inside.fuel.${part.propellant}`) : null;
      if (part.on !== undefined) return joined(fuel, t('inside.note.strapped', { n: count(part.count ?? 4, 'f') }));
      if (isCore(a, part)) return joined(fuel, t('inside.note.core'));
      const role =
        total === 1
          ? t('inside.role.only')
          : n === 1
            ? t(weapon.platform.includes('silo') ? 'inside.role.first.silo' : 'inside.role.first')
            : n === total
              ? t('inside.role.last')
              : t('inside.role.next', { prev: ordinal(n - 1) });
      return [part.propellant ? t(`inside.fuel.${part.propellant}`) : null, role].filter(Boolean).join(' · ');
    }
    case 'nozzle':
      return (part.count ?? 1) > 1 ? t('inside.note.nozzles', { n: capital(count(part.count!, 'n')) }) : t('inside.note.nozzle');
    case 'fuel':
      return t(has(a, 'engine') ? 'inside.note.fuel.rocket' : 'inside.note.fuel');
    case 'wing':
      return t('inside.note.wing');
    case 'turbine':
      return joined(part.cycle ? t(`inside.engine.${part.cycle}`) : null, part.name, t('inside.note.turbine'));
    case 'ramjet':
      return t('inside.note.ramjet');
    case 'engine':
      return joined(part.propellant ? t(`inside.fuel.${part.propellant}`) : null, part.name, t('inside.note.engine'));
    case 'fin':
      return t(a.template === 'bomb' ? 'inside.note.fin.bomb' : a.template === 'torpedo' ? 'inside.note.fin.torpedo' : 'inside.note.fin');
    case 'booster':
      return joined(t('inside.fuel.solid'), t('inside.note.booster'));
    case 'casing':
      return t('inside.note.casing');
    case 'parachute':
      return t('inside.note.parachute');
    case 'glider':
      return joined(t('inside.note.glider'), yieldRange(weapon.yieldsKt));
    case 'propulsion':
      return t('inside.note.propulsion');
    case 'propeller':
      return t('inside.note.propeller');
  }
}

/** What is said about one part. */
function partSentences(a: Anatomy, weapon: Weapon, part: AnatomyPart): string {
  const { max, today } = warheadCount(a, weapon);
  const one = max === 1;
  switch (part.kind) {
    case 'nose':
      if (a.template === 'glide') return t('inside.say.nose.glide');
      return t(one ? 'inside.say.nose.one' : 'inside.say.nose');
    case 'warhead': {
      const power = spokenYield(weapon.yieldsKt);
      if (a.template === 'bomb') return t('inside.say.charge', { yield: power });
      if (a.template === 'cruise' || a.template === 'torpedo') return t('inside.say.warhead.cruise', { yield: power });
      if (part.inside === undefined) return t('inside.say.warhead.front', { yield: power });
      if (one) return t('inside.say.warhead.one', { yield: power });
      if (today !== null) return t('inside.say.warheads.today', { max: count(max, 'f'), today: count(today, 'f'), yield: power });
      return t('inside.say.warheads', { max: count(max, 'f'), yield: power });
    }
    case 'guidance':
      if (a.template === 'torpedo') return t('inside.say.guidance.torpedo');
      return t(a.template === 'cruise' ? 'inside.say.guidance.cruise' : 'inside.say.guidance');
    case 'bus':
      return t(`inside.say.bus.${part.propellant ?? 'any'}${one ? '.one' : ''}`);
    case 'stage': {
      const stages = stagesFromTail(a);
      const n = stageNumber(a, part);
      const total = stages.length;
      const fuels = new Set(stages.map((s) => s.propellant));
      const lift = t(weapon.platform.includes('silo') ? 'inside.lift.silo' : 'inside.lift.ground');
      const out: string[] = [];
      if (part.on !== undefined) {
        out.push(t('inside.say.stage.strapped', { n: count(part.count ?? 4, 'f'), lift }));
        if (fuels.size === 1 && part.propellant) out.push(t(`inside.say.fuel.both.${part.propellant}`, { n: count(total, 'f') }));
        return out.join(' ');
      }
      if (isCore(a, part)) return t('inside.say.stage.core');
      if (total === 1) {
        out.push(t('inside.say.stage.only', { lift }));
        if (part.propellant) out.push(t(`inside.say.fuel.${part.propellant}`));
        return out.join(' ');
      }
      if (n === 1) out.push(t('inside.say.stage.first', { lift }));
      else if (n === total) out.push(t('inside.say.stage.last', { ordinal: ordinal(n), n: count(total, 'f') }));
      else out.push(t('inside.say.stage.next', { ordinal: ordinal(n), prev: ordinal(n - 1) }));
      // One kind of fuel for all: said once, with the first stage. Otherwise each says its own.
      if (fuels.size === 1 && part.propellant) {
        if (n === 1) out.push(t(`inside.say.fuel.${total === 2 ? 'both' : 'all'}.${part.propellant}`, { n: count(total, 'f') }));
      } else if (part.propellant) {
        out.push(t(`inside.say.fuel.its.${part.propellant}`));
      }
      return out.join(' ');
    }
    case 'nozzle': {
      const many = (part.count ?? 1) > 1;
      const said = many ? t('inside.say.nozzles', { n: count(part.count!, 'n') }) : t('inside.say.nozzle');
      // A missile with liquid fuel has pumps, and their turbines; only an all-solid one has none.
      return allSolid(a) ? `${said} ${t('inside.say.noturbine')}` : said;
    }
    case 'fuel':
      return t(has(a, 'engine') ? 'inside.say.fuel.tank.rocket' : 'inside.say.fuel.tank');
    case 'wing':
      return t('inside.say.wing');
    case 'turbine':
      return t('inside.say.turbine');
    case 'ramjet':
      return t('inside.say.ramjet');
    case 'engine':
      return t('inside.say.engine');
    case 'fin':
      if (a.template === 'torpedo') return t('inside.say.fin.torpedo');
      return t(a.template === 'bomb' ? (part.style === 'box' ? 'inside.say.fin.box' : 'inside.say.fin.bomb') : 'inside.say.fin');
    case 'booster':
      return t('inside.say.booster');
    case 'casing':
      return t('inside.say.casing');
    case 'parachute':
      return t('inside.say.parachute');
    case 'glider':
      return t('inside.say.glider', { yield: spokenYield(weapon.yieldsKt) });
    case 'propulsion':
      return t(a.template === 'torpedo' ? 'inside.say.propulsion.torpedo' : 'inside.say.propulsion.cruise');
    case 'propeller':
      return t('inside.say.propeller');
  }
}

/** The sentence on its size, leaving out what no source gives. */
function sizeSentence(a: Anatomy): string {
  const length = !a.unpublished?.includes('lengthM');
  const mass = !a.unpublished?.includes('massKg');
  if (length && mass) return t(a.template === 'glide' ? 'inside.say.size.glide' : 'inside.say.size', { length: spokenLength(a.lengthM), mass: spokenMass(a.massKg) });
  if (length) return t('inside.say.size.length', { length: spokenLength(a.lengthM) });
  if (mass) return t('inside.say.size.mass', { mass: spokenMass(a.massKg) });
  return t('inside.say.size.unknown');
}

function spokenName(a: Anatomy, weapon: Weapon): string {
  return a.spoken?.[settings.value.language] ?? weapon.name;
}

function intro(a: Anatomy, weapon: Weapon, name: string): string {
  const out = [t(`inside.say.intro.${weapon.category}`, { name, from: t(`inside.from.${weapon.country}`) })];
  const where = WHERE.find((p) => weapon.platform.includes(p));
  if (where) out.push(t(`inside.where.${where}${where === 'aircraft' && a.template === 'bomb' ? '.bomb' : ''}`));
  out.push(sizeSentence(a));
  out.push(t('inside.say.look'));
  return out.join(' ');
}

function outro(a: Anatomy, weapon: Weapon): string {
  const { max } = warheadCount(a, weapon);
  if (a.template === 'bomb') {
    const items = [t('inside.say.list.casing'), t('inside.say.list.charge')];
    if (has(a, 'parachute')) items.push(t('inside.say.list.parachute'));
    items.push(t('inside.say.list.fins'));
    return t('inside.say.outro.bomb', { list: list(items) });
  }
  if (a.template === 'torpedo') {
    const items = [t('inside.say.list.guidance'), t('inside.say.list.warhead'), t('inside.say.list.propulsion'), t('inside.say.list.propeller')];
    return t('inside.say.outro.torpedo', { list: list(items) });
  }
  if (a.template === 'cruise') {
    const items = [t('inside.say.list.guidance'), t('inside.say.list.warhead')];
    if (has(a, 'fuel')) items.push(t(has(a, 'engine') ? 'inside.say.list.fuel.rocket' : 'inside.say.list.fuel'));
    if (has(a, 'wing')) items.push(t('inside.say.list.wings'));
    for (const kind of ['turbine', 'ramjet', 'engine', 'propulsion', 'booster'] as const) if (has(a, kind)) items.push(t(`inside.say.list.${kind}`));
    return t('inside.say.outro', { list: list(items) });
  }
  const stages = stagesFromTail(a).length;
  const items = [stages === 1 ? t('inside.say.list.stage') : t('inside.say.list.stages', { n: count(stages, 'f') })];
  if (a.parts.some((p) => p.kind === 'bus')) items.push(t('inside.say.list.bus'));
  if (a.parts.some((p) => p.kind === 'guidance')) items.push(t('inside.say.list.guidance'));
  if (a.template === 'glide') items.push(t('inside.say.list.glider'));
  else items.push(max === 1 ? t('inside.say.list.warhead') : t('inside.say.list.warheads', { n: count(max, 'f') }));
  return t('inside.say.outro', { list: list(items) });
}

/** What is said when one part is picked. */
export function partLine(a: Anatomy, weapon: Weapon, partId: string): Line | null {
  const part = a.parts.find((p) => p.id === partId);
  if (!part) return null;
  const text = partSentences(a, weapon, part);
  return { id: part.id, part: part.id, text, speech: text };
}

/** The whole tour: the opening words, every part from the nose to the tail, the closing words. */
export function tourLines(a: Anatomy, weapon: Weapon): Line[] {
  const lines: Line[] = [{ id: 'intro', part: null, text: intro(a, weapon, weapon.name), speech: intro(a, weapon, spokenName(a, weapon)) }];
  for (const part of a.parts) lines.push(partLine(a, weapon, part.id)!);
  const end = outro(a, weapon);
  lines.push({ id: 'outro', part: null, text: end, speech: end });
  return lines;
}

/** The four numbers at the top of the panel. */
export function headlineFacts(a: Anatomy, weapon: Weapon): Array<{ id: string; value: string; label: string }> {
  const unknown = t('inside.fact.unpublished');
  // A glider is shown on its rocket: the sizes are those of the two together.
  const carrier = a.template === 'glide' ? '.carrier' : '';
  const length = { id: 'length', value: a.unpublished?.includes('lengthM') ? unknown : formatDistance(a.lengthM), label: t(`inside.fact.length${carrier}`) };
  const mass = { id: 'mass', value: a.unpublished?.includes('massKg') ? unknown : writtenMass(a.massKg), label: t(`inside.fact.mass${carrier}`) };
  const width = { id: 'width', value: a.unpublished?.includes('diameterM') ? unknown : formatDistance(a.diameterM, 2), label: t('inside.fact.width') };
  const range = { id: 'range', value: weapon.rangeKm ? formatDistance(weapon.rangeKm * 1000, 2) : '–', label: t('inside.fact.range') };
  const power = { id: 'power', value: yieldRange(weapon.yieldsKt), label: t('inside.fact.power') };
  if (a.template === 'bomb' || a.template === 'torpedo') return [length, mass, width, power];
  if (a.template === 'cruise') return [length, mass, range, power];
  return [length, mass, range, { id: 'warheads', value: String(Math.max(1, weapon.warheadsMax)), label: t('inside.fact.warheads') }];
}

/** The note under the drawing: what is simplified, and how. */
export function footNote(a: Anatomy, weapon: Weapon): string {
  const first =
    a.template === 'bomb'
      ? 'inside.foot.bomb'
      : a.template === 'glide'
        ? 'inside.foot.glide'
        : has(a, 'propulsion')
          ? 'inside.foot.power'
          : warheadCount(a, weapon).max > 1
            ? 'inside.foot'
            : 'inside.foot.one';
  const bits = [t(first)];
  const missing = a.unpublished ?? [];
  if (missing.length === 3) bits.push(t('inside.foot.unpublished'));
  else {
    // Only the sizes at the top of the panel can show as unknown: the width is there for bombs
    // and torpedoes alone, and a missing width elsewhere only shapes the drawing.
    const showsWidth = a.template === 'bomb' || a.template === 'torpedo';
    const unknownShown = missing.some((size) => size !== 'diameterM' || showsWidth);
    bits.push(t(unknownShown ? 'inside.foot.unpublished.some' : 'inside.foot.sizes'));
    if (missing.includes('diameterM') && !showsWidth) bits.push(t('inside.foot.width'));
  }
  if (a.drawing === 'diagram') bits.push(t('inside.foot.diagram'));
  if (a.drawing === 'schematic') bits.push(t('inside.foot.schematic'));
  if (a.estimate) bits.push(t('inside.foot.estimate'));
  return bits.join(' ');
}

/** "Intercontinental missile · United States · since 1970"; a weapon still in development has no year. */
export function weaponLine(weapon: Weapon): string {
  const year =
    weapon.status === 'development'
      ? t('inside.year.development')
      : t(weapon.status === 'retired' ? 'inside.year.from' : 'inside.year.since', { year: weapon.year });
  return [t(`inside.kind.${weapon.category}`), t(`country.${weapon.country}`), year].join(' · ');
}

/** How long a line takes to read, when there is no voice to say it: about 15 letters a second. */
export function readingMs(text: string): number {
  return Math.max(2500, text.length * 66);
}
