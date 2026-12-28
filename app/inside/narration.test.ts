// What the "Inside" view says is built from the data: every sentence complete, in both languages.

import { afterEach, describe, expect, it } from 'vitest';
import { ANATOMIES, anatomyById } from '../data/anatomy';
import { weaponById } from '../data/catalog';
import { DEFAULT_SETTINGS, settings, type Language } from '../state/settings';
import { headlineFacts, partNote, partTitle, tourLines, weaponLine, yieldRange } from './narration';

function inLanguage(language: Language): void {
  settings.value = { ...DEFAULT_SETTINGS, language };
}

afterEach(() => inLanguage('en'));

/** A text with a key left in it, a placeholder not filled, or a number gone wrong. */
const broken = /\b(inside|speech)\.[a-z]|\{\w+\}|undefined|NaN|null/;

describe('inside narration', () => {
  for (const language of ['en', 'el'] as const) {
    it(`builds every line, title and note in ${language}`, () => {
      inLanguage(language);
      for (const a of ANATOMIES) {
        const weapon = weaponById(a.id)!;
        const lines = tourLines(a, weapon);
        expect(lines.length).toBe(a.parts.length + 2);
        for (const line of lines) {
          expect(line.text, `${a.id} ${line.id}`).not.toMatch(broken);
          expect(line.speech, `${a.id} ${line.id}`).not.toMatch(broken);
          expect(line.text.length).toBeGreaterThan(20);
        }
        for (const part of a.parts) {
          expect(partTitle(a, weapon, part), part.id).not.toMatch(broken);
          expect(partNote(a, weapon, part), part.id).not.toMatch(broken);
        }
        expect(weaponLine(weapon)).not.toMatch(broken);
        for (const fact of headlineFacts(a, weapon)) expect(fact.value + fact.label).not.toMatch(broken);
      }
    });
  }

  it('Minuteman III in English', () => {
    const a = anatomyById('lgm-30g-minuteman-iii')!;
    const w = weaponById(a.id)!;
    const lines = tourLines(a, w);
    expect(lines.map((l) => l.part)).toEqual([null, 'nose', 'warheads', 'guidance', 'bus', 'stage3', 'stage2', 'stage1', 'nozzles', null]);
    expect(lines[0]!.text).toBe(
      'This is the Minuteman III, an intercontinental missile from the United States. It waits in an underground silo. It is 18 metres long and weighs 34 tonnes. Let\'s look inside.',
    );
    expect(lines[0]!.speech).toContain('This is the Minuteman Three,');
    expect(lines[2]!.text).toBe('Under it sit the warheads. The missile was built to carry three. Today it carries only one, with a power of 300 to 335 kilotons.');
    expect(lines[5]!.text).toBe('This is the third stage, the last of the three big motors. It works high above the air.');
    expect(lines[6]!.text).toBe('The second stage takes over when the first one is empty.');
    expect(lines[7]!.text).toContain('out of the silo. All three stages burn solid fuel');
    expect(lines[8]!.text).toContain('At the bottom are four nozzles.');
    expect(lines[9]!.text).toBe('So, that is the whole missile: three stages, a small engine at the top, the guidance, and up to three warheads.');
    const titles = a.parts.map((p) => partTitle(a, w, p));
    expect(titles).toEqual(['Nose cone', 'Warheads', 'Guidance', 'Small top engine', 'Third stage', 'Second stage', 'First stage', 'Nozzles']);
    expect(partNote(a, w, a.parts[1]!)).toBe('Built for 3 · today 1 · 300–335 kt');
    expect(partNote(a, w, a.parts[6]!)).toBe('Solid fuel · lifts it out of the silo');
    expect(partNote(a, w, a.parts[7]!)).toBe('Four · hot gas pushes the missile up');
    expect(weaponLine(w)).toBe('Intercontinental missile · United States · since 1970');
    expect(headlineFacts(a, w).map((f) => f.value)).toEqual(['18.2 m', '34.5 t', '13,000 km', '3']);
  });

  it('Minuteman III in Greek: the counted words agree with their nouns', () => {
    inLanguage('el');
    const a = anatomyById('lgm-30g-minuteman-iii')!;
    const w = weaponById(a.id)!;
    const lines = tourLines(a, w);
    expect(lines[0]!.speech).toContain('Αυτός είναι ο Μίνιτμαν Τρία,');
    expect(lines[0]!.text).toContain('Αυτός είναι ο Minuteman III, ένας διηπειρωτικός πύραυλος από τις Ηνωμένες Πολιτείες.');
    expect(lines[2]!.text).toContain('φτιάχτηκε για να μεταφέρει τρεις. Σήμερα μεταφέρει μόνο μία, με ισχύ 300 έως 335 κιλοτόνων.');
    expect(lines[5]!.text).toContain('Αυτή είναι η τρίτη βαθμίδα, η τελευταία από τις τρεις μεγάλες μηχανές.');
    expect(lines[7]!.text).toContain('Και οι τρεις βαθμίδες καίνε στερεό καύσιμο');
    expect(lines[8]!.text).toContain('Στο κάτω μέρος είναι τέσσερα ακροφύσια.');
    expect(lines[9]!.text).toBe('Αυτός είναι λοιπόν ολόκληρος ο πύραυλος: τρεις βαθμίδες, μια μικρή μηχανή στην κορυφή, η καθοδήγηση και έως τρεις κεφαλές.');
    expect(a.parts.map((p) => partTitle(a, w, p))).toContain('Πρώτη βαθμίδα');
    expect(partNote(a, w, a.parts[7]!)).toBe('Τέσσερα · το καυτό αέριο σπρώχνει τον πύραυλο');
    expect(headlineFacts(a, w).map((f) => f.value)).toEqual(['18,2 m', '34,5 t', '13.000 km', '3']);
  });

  it('feet and miles when the user picks them', () => {
    settings.value = { ...DEFAULT_SETTINGS, distance: 'mi' };
    const a = anatomyById('lgm-30g-minuteman-iii')!;
    const w = weaponById(a.id)!;
    expect(tourLines(a, w)[0]!.text).toContain('It is 60 feet long');
    expect(headlineFacts(a, w)[0]!.value).toBe('60 ft');
  });

  it('writes a yield range in one unit where it can', () => {
    expect(yieldRange([300, 335])).toBe('300–335 kt');
    expect(yieldRange([800])).toBe('800 kt');
    expect(yieldRange([150, 1200])).toBe('150 kt – 1.2 Mt');
  });
});
