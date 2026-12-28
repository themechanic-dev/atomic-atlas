// The "Inside" drawings keep to the boundary of the app (ΣΧΕΔΙΟ §1, §14): only the main parts,
// the warheads closed, every figure with a public source.

import { describe, expect, it } from 'vitest';
import raw from '../../data/anatomy.json';
import { ANATOMIES, PART_KINDS, insideWeapons, validateAnatomy, type Anatomy } from './anatomy';
import { WEAPONS } from './catalog';

const copy = (a: Anatomy): Anatomy => JSON.parse(JSON.stringify(a)) as Anatomy;
const minuteman = (): Anatomy => copy(ANATOMIES.find((a) => a.id === 'lgm-30g-minuteman-iii')!);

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
