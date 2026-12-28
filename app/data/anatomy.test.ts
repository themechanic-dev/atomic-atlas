// The "Inside" drawings keep to the boundary of the app (ΣΧΕΔΙΟ §1, §14): only the main parts,
// the warheads closed, every figure with a public source.

import { describe, expect, it } from 'vitest';
import raw from '../../data/anatomy.json';
import { ANATOMIES, PART_KINDS, STORED_ANATOMIES, insideWeapons, normalizeAnatomy, validateAnatomy, validateStored, type Anatomy } from './anatomy';
import { WEAPONS } from './catalog';

const copy = (a: Anatomy): Anatomy => JSON.parse(JSON.stringify(a)) as Anatomy;
const minuteman = (): Anatomy => copy(ANATOMIES.find((a) => a.id === 'lgm-30g-minuteman-iii')!);
const drawing = (id: string): Anatomy => copy(ANATOMIES.find((a) => a.id === id)!);

describe('anatomy data', () => {
  it('every drawing keeps to the boundary and has a source for every figure', () => {
    expect(ANATOMIES.length).toBeGreaterThan(0);
    for (const a of ANATOMIES) expect(validateAnatomy(a), a.id).toEqual([]);
  });

  it('each weapon is drawn once, and only weapons of the catalogue that are not test devices', () => {
    const ids = ANATOMIES.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const w of insideWeapons()) expect(w.category).not.toBe('test');
    expect(insideWeapons().map((w) => w.id).sort()).toEqual([...ids].sort());
  });

  it('allows only the main parts a museum shows', () => {
    expect([...PART_KINDS.ballistic].sort()).toEqual(['bus', 'guidance', 'nose', 'nozzle', 'stage', 'warhead']);
    expect([...PART_KINDS.cruise].sort()).toEqual(['booster', 'engine', 'fin', 'fuel', 'guidance', 'ramjet', 'turbine', 'warhead', 'wing']);
    expect([...PART_KINDS.bomb].sort()).toEqual(['casing', 'fin', 'parachute', 'warhead']);
  });

  it('every stored drawing gives its lengths consistently', () => {
    for (const s of STORED_ANATOMIES) expect(validateStored(s), s.id).toEqual([]);
  });

  it('fills in the lengths no source gives, and says so on the drawing', () => {
    const stored = STORED_ANATOMIES.find((s) => s.id === 'bgm-109g-gryphon')!;
    const a = normalizeAnatomy(stored);
    expect(a.drawing).toBe('schematic');
    expect(a.parts.find((p) => p.kind === 'booster')!.share).toBe(0.11);
    const own = a.parts.filter((p) => !p.inside && !p.on);
    expect(own.every((p) => p.share > 0)).toBe(true);
    expect(own.reduce((s, p) => s + p.share, 0)).toBeCloseTo(1, 6);
    expect(a.parts.filter((p) => p.on).every((p) => p.share === 0)).toBe(true);
    // The Minuteman III gives every length from a published diagram: nothing is filled in.
    expect(drawing('lgm-30g-minuteman-iii').drawing).toBe('diagram');
    expect(validateStored({ ...stored, drawing: 'schematic' })).toHaveLength(1);
  });

  it('draws each weapon with the template of its kind', () => {
    for (const a of ANATOMIES) {
      const w = WEAPONS.find((x) => x.id === a.id)!;
      expect(a.template, a.id).toBe(w.category === 'bomb' ? 'bomb' : w.category === 'cruise' ? 'cruise' : 'ballistic');
    }
    const a = drawing('little-boy');
    a.template = 'cruise';
    expect(validateAnatomy(a).join('\n')).toMatch(/is drawn as bomb, not cruise/);
  });

  it('keeps the charge of a bomb closed, inside its case', () => {
    const a = drawing('b83-1');
    const charge = a.parts.find((p) => p.kind === 'warhead')!;
    delete charge.inside;
    charge.share = 0.1;
    a.parts[0]!.share -= 0.1;
    expect(validateAnatomy(a).join('\n')).toMatch(/the charge of a bomb is drawn inside its case/);
    for (const field of ['shape', 'name', 'contents']) {
      const b = drawing('b83-1');
      (b.parts.find((p) => p.kind === 'warhead') as unknown as Record<string, unknown>)[field] = 'x';
      expect(validateAnatomy(b).join('\n'), field).toMatch(new RegExp(`field ${field} is not allowed on a warhead`));
    }
  });

  it('a cruise missile has one engine, wings fixed on its body, a booster only at the tail', () => {
    const two = drawing('bgm-109g-gryphon');
    two.parts.splice(4, 0, { id: 'ram', kind: 'ramjet', share: 0.01 });
    two.parts.find((p) => p.kind === 'fuel')!.share -= 0.01;
    expect(validateAnatomy(two).join('\n')).toMatch(/one engine/);
    const wings = drawing('bgm-109g-gryphon');
    wings.parts.find((p) => p.kind === 'wing')!.on = 'booster';
    expect(validateAnatomy(wings).join('\n')).toMatch(/a wing cannot be drawn on a booster/);
    const boost = drawing('bgm-109g-gryphon');
    const b = boost.parts.pop()!;
    boost.parts.splice(1, 0, b);
    expect(validateAnatomy(boost).join('\n')).toMatch(/the booster is at the tail/);
    const stage = drawing('bgm-109g-gryphon');
    stage.parts.push({ id: 's', kind: 'stage', share: 0, propellant: 'solid', on: 'fuel' } as never);
    expect(validateAnatomy(stage).join('\n')).toMatch(/kind stage is not allowed in a cruise drawing/);
  });

  it('a single warhead without a nose cone is the front of a ballistic missile; several sit under one', () => {
    const a = drawing('lgm-25c-titan-ii');
    expect(a.parts[0]!.kind).toBe('warhead');
    a.parts.push(a.parts.shift()!);
    expect(validateAnatomy(a).join('\n')).toMatch(/is the front of the missile/);
    const many = drawing('rs-28-sarmat');
    expect(many.parts[0]!.kind).toBe('nose');
    expect(many.parts[1]!.inside).toBe('nose');
  });

  it('refuses a part of a kind that is not on the list', () => {
    const a = minuteman();
    a.parts.push({ id: 'core', kind: 'core' as never, share: 0, inside: 'warheads' } as never);
    expect(validateAnatomy(a).join('\n')).toMatch(/kind core is not allowed/);
  });

  it('refuses anything that would describe the inside of a warhead', () => {
    for (const field of ['parts', 'contents', 'material', 'name', 'propellant', 'count']) {
      const a = minuteman();
      const warhead = a.parts.find((p) => p.kind === 'warhead')!;
      (warhead as unknown as Record<string, unknown>)[field] = field === 'parts' ? [{ id: 'x', kind: 'nose', share: 0 }] : 'x';
      expect(validateAnatomy(a).join('\n'), field).toMatch(new RegExp(`field ${field} is not allowed on a warhead`));
    }
  });

  it('refuses a part drawn inside the warheads', () => {
    const a = minuteman();
    a.parts.push({ id: 'inner', kind: 'guidance', share: 0, inside: 'warheads' } as never);
    expect(validateAnatomy(a).join('\n')).toMatch(/inner: field inside is not allowed on a guidance/);
  });

  it('refuses fields that are not drawing data', () => {
    const a = minuteman() as unknown as Record<string, unknown>;
    a.accuracyM = 120;
    expect(validateAnatomy(a as unknown as Anatomy).join('\n')).toMatch(/unknown field accuracyM/);
  });

  it('refuses a figure without a source, and a test device', () => {
    const a = minuteman();
    a.sources = a.sources.filter((s) => !s.covers.includes('massKg'));
    expect(validateAnatomy(a).join('\n')).toMatch(/no source for massKg/);
    const test = WEAPONS.find((w) => w.category === 'test')!;
    expect(validateAnatomy({ ...minuteman(), id: test.id }).join('\n')).toMatch(/test device/);
  });

  it('refuses lengths that do not add up to the whole', () => {
    const a = minuteman();
    a.parts[0]!.share += 0.1;
    expect(validateAnatomy(a).join('\n')).toMatch(/shares add up to/);
  });

  it('names nothing of how a weapon is made, set off or aimed', () => {
    const text = JSON.stringify(raw).toLowerCase();
    for (const word of ['plutonium', 'uranium', 'tritium', 'deuterium', 'lithium', 'beryllium', 'pit', 'tamper', 'lens', 'primary', 'secondary', 'fuze', 'fusing', 'arming', 'detonator', 'high explosive', 'cep', 'circular error', 'accuracy']) {
      expect(text.includes(`"${word}`) || new RegExp(`\\b${word}\\b`).test(text), word).toBe(false);
    }
  });

  it('figures as the sources give them', () => {
    const boy = drawing('little-boy');
    expect(boy.lengthM).toBeCloseTo(120 * 0.0254, 3);
    expect(boy.diameterM).toBeCloseTo(28 * 0.0254, 3);
    expect(boy.massKg).toBe(Math.round(8900 * 0.45359237));
    expect(boy.parts.some((p) => p.kind === 'parachute')).toBe(false);
    expect(drawing('b83-1').parts.some((p) => p.kind === 'parachute')).toBe(true);
    const tomahawk = drawing('tlam-n');
    expect([tomahawk.lengthM, tomahawk.wingspanM, tomahawk.massKg]).toEqual([6.25, 2.62, 1450]);
    expect(tomahawk.parts.find((p) => p.kind === 'turbine')).toMatchObject({ cycle: 'turbofan', name: 'Williams F107-WR-400' });
    expect(drawing('asmp-a').parts.some((p) => p.kind === 'ramjet')).toBe(true);
    expect(drawing('rs-28-sarmat').parts.filter((p) => p.kind === 'stage').map((p) => p.propellant)).toEqual(['liquid', 'liquid', 'liquid']);
    expect(drawing('lgm-118-peacekeeper').parts.find((p) => p.kind === 'bus')?.propellant).toBe('liquid');
    expect(ANATOMIES).toHaveLength(82);
  });

  it('Minuteman III: published figures', () => {
    const a = minuteman();
    expect(a.lengthM).toBe(18.2);
    expect(a.diameterM).toBe(1.7);
    expect(a.massKg).toBe(34467);
    expect(a.parts.filter((p) => p.kind === 'stage').map((p) => p.propellant)).toEqual(['solid', 'solid', 'solid']);
    expect(a.parts.find((p) => p.kind === 'bus')?.propellant).toBe('liquid');
    expect(a.parts.find((p) => p.kind === 'nozzle')?.count).toBe(4);
    expect(a.warheadsToday).toBe(1);
    expect(WEAPONS.find((w) => w.id === a.id)?.warheadsMax).toBe(3);
  });
});
