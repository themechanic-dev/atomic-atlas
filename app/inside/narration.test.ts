// What the "Inside" view says is built from the data: every sentence complete, in both languages.

import { afterEach, describe, expect, it } from 'vitest';
import { ANATOMIES, anatomyById } from '../data/anatomy';
import { weaponById } from '../data/catalog';
import { DEFAULT_SETTINGS, settings, type Language } from '../state/settings';
import { footNote, headlineFacts, partNote, partTitle, tourLines, weaponLine, yieldRange } from './narration';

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

  it('a cruise missile: its jet engine and its booster, in both languages', () => {
    const a = anatomyById('bgm-109g-gryphon')!;
    const w = weaponById(a.id)!;
    const lines = tourLines(a, w);
    expect(lines.map((l) => l.part)).toEqual([null, 'guidance', 'warhead', 'fuel', 'wings', 'turbine', 'fins', 'booster', null]);
    expect(lines[0]!.text).toBe('This is the BGM-109G Gryphon, a cruise missile from the United States. It travels on a large truck. It is 6.3 metres long and weighs 1.5 tonnes. Let\'s look inside.');
    expect(lines[0]!.speech).toContain('This is the Gryphon,');
    expect(lines[5]!.text).toContain('a small jet engine, with a turbine');
    expect(lines[8]!.text).toBe('So, that is the whole missile: the guidance, one warhead, a fuel tank, the wings, a small jet engine, and a booster for the start.');
    expect(partNote(a, w, a.parts[4]!)).toBe('Turbofan · Williams F107-WR-400 · pushes the missile forward');
    expect(headlineFacts(a, w).map((f) => f.id)).toEqual(['length', 'mass', 'range', 'power']);
    expect(footNote(a, w)).toContain('typical proportions');
    inLanguage('el');
    const el = tourLines(a, w);
    expect(el[0]!.speech).toContain('Αυτός είναι ο Γκρίφον, ένας πύραυλος κρουζ από τις Ηνωμένες Πολιτείες.');
    expect(el[5]!.text).toContain('μια μικρή μηχανή τζετ, με τουρμπίνα');
    expect(partTitle(a, w, a.parts[6]!)).toBe('Ενισχυτής εκτόξευσης');
  });

  it('a bomb: its case, its closed charge, its tail; kilograms below a tonne', () => {
    const a = anatomyById('b61-12')!;
    const w = weaponById(a.id)!;
    const lines = tourLines(a, w);
    expect(lines[0]!.text).toBe('This is the B61-12 bomb, from the United States. It is dropped from an aircraft. It is 3.7 metres long and weighs 370 kilograms. Let\'s look inside.');
    expect(lines[2]!.text).toBe('Inside the case is the nuclear charge, with a power of 0.3 to 50 kilotons. It is shown as one closed piece.');
    expect(partTitle(a, w, a.parts[1]!)).toBe('Nuclear charge');
    expect(headlineFacts(a, w).map((f) => f.value)).toEqual(['3.66 m', '374 kg', '0.34 m', '300 t – 50 kt']);
    expect(footNote(a, w)).toContain('The charge is shown closed.');
    const b83 = anatomyById('b83-1')!;
    expect(tourLines(b83, weaponById(b83.id)!).map((l) => l.part)).toEqual([null, 'case', 'charge', 'parachute', 'tail', null]);
    inLanguage('el');
    expect(tourLines(a, w)[0]!.text).toBe('Αυτή είναι η βόμβα B61-12, από τις Ηνωμένες Πολιτείες. Ρίχνεται από αεροσκάφος. Έχει μήκος 3,7 μέτρα και ζυγίζει 370 κιλά. Ας δούμε τι έχει μέσα.');
    expect(tourLines(a, w)[4]!.text).toBe('Αυτή είναι λοιπόν ολόκληρη η βόμβα: το περίβλημα, η πυρηνική γόμωση μέσα του και τα πτερύγια της ουράς.');
  });

  it('a glider on its rocket, a torpedo, boosters around a core, and sizes no one has published', () => {
    const avangard = anatomyById('avangard')!;
    const av = weaponById(avangard.id)!;
    expect(tourLines(avangard, av)[0]!.text).toContain('With its rocket, it is 24 metres long');
    expect(tourLines(avangard, av).at(-1)!.text).toBe('So, that is the whole missile: two stages, the guidance, and the glider with its warhead.');
    expect(headlineFacts(avangard, av).map((f) => f.label)).toEqual(['length, with rocket', 'weight, with rocket', 'range', 'warheads, max']);
    expect(footNote(avangard, av)).toContain('The glider and its warhead are shown closed.');
    const poseidon = anatomyById('poseidon-2m39')!;
    const po = weaponById(poseidon.id)!;
    expect(tourLines(poseidon, po)[0]!.text).toBe('This is the Poseidon, a nuclear torpedo from Russia. It is launched from a submarine. It is 20 metres long and weighs 100 tonnes. Let\'s look inside.');
    expect(partTitle(poseidon, po, poseidon.parts[2]!)).toBe('Nuclear power unit');
    expect(footNote(poseidon, po)).toContain('The warhead and the power unit are shown closed.');
    const r7 = anatomyById('r-7')!;
    const r = weaponById(r7.id)!;
    expect(partNote(r7, r, r7.parts.find((p) => p.id === 'boosters')!)).toBe('Liquid fuel · four boosters around the core');
    const oreshnik = anatomyById('oreshnik')!;
    const o = weaponById(oreshnik.id)!;
    expect(tourLines(oreshnik, o)[0]!.text).toContain('Its size is not in our sources.');
    expect(headlineFacts(oreshnik, o).map((f) => f.value).slice(0, 2)).toEqual(['Unknown', 'Unknown']);
    // No size published: the note does not say the drawing is from published figures.
    expect(footNote(oreshnik, o)).not.toContain('published figures');
    expect(footNote(oreshnik, o)).toContain('Its size is missing from our sources');
    // Only the width missing, and the width is not shown for a missile: nothing reads "unknown".
    const agni = anatomyById('agni-iv')!;
    const ag = weaponById(agni.id)!;
    expect(headlineFacts(agni, ag).map((f) => f.value)).not.toContain('Unknown');
    expect(footNote(agni, ag)).toContain('Its sizes are from published figures. Its width is missing from our sources: it is drawn in typical proportions.');
    expect(footNote(agni, ag)).not.toContain('show as unknown');
    // A bomb shows its width: one missing there reads "unknown", as the note says.
    const danube = anatomyById('blue-danube')!;
    const bd = weaponById(danube.id)!;
    expect(headlineFacts(danube, bd).filter((f) => f.value === 'Unknown').map((f) => f.id)).toEqual(['mass', 'width']);
    expect(footNote(danube, bd)).toContain('any missing from our sources show as unknown');
    expect(footNote(danube, bd)).not.toContain('Its width is missing');
    // A weapon still in development has no year "since": K-4 and Agni-P are expected in 2027.
    expect(weaponLine(weaponById('k-4')!)).toBe('Submarine-launched missile · India · in development');
    expect(weaponLine(po)).toContain('in development');
    inLanguage('el');
    expect(tourLines(poseidon, po)[0]!.text).toBe('Αυτή είναι η πυρηνική τορπίλη Poseidon, από τη Ρωσία. Εκτοξεύεται από υποβρύχιο. Έχει μήκος 20 μέτρα και ζυγίζει 100 τόνους. Ας δούμε τι έχει μέσα.');
    expect(partNote(poseidon, po, poseidon.parts[0]!)).toBe('Την οδηγεί κάτω από το νερό');
    expect(partNote(r7, r, r7.parts.find((p) => p.id === 'boosters')!)).toBe('Υγρό καύσιμο · τέσσερις ενισχυτές γύρω από τον πυρήνα');
    expect(tourLines(avangard, av)[0]!.text).toContain('Αυτός είναι ο Avangard, ένας υπερηχητικός ολισθητήρας από τη Ρωσία.');
    expect(footNote(avangard, av)).toContain('Ο ολισθητήρας και η κεφαλή του φαίνονται κλειστοί.');
    expect(weaponLine(av)).toMatch(/^Υπερηχητικός ολισθητήρας · /);
  });

  it('says there is no turbine only where every stage burns solid fuel', () => {
    const solid = anatomyById('rt-2pm2-topol-m')!;
    const liquid = anatomyById('rs-28-sarmat')!;
    const last = (a: typeof solid): string => tourLines(a, weaponById(a.id)!).at(-2)!.text;
    expect(last(solid)).toContain('There is no turbine here');
    expect(last(liquid)).not.toContain('turbine');
    expect(tourLines(liquid, weaponById(liquid.id)!).find((l) => l.part === 'stage1')!.text).toContain('All three stages burn liquid fuel');
    const titan = anatomyById('lgm-25c-titan-ii')!;
    expect(tourLines(titan, weaponById(titan.id)!).find((l) => l.part === 'stage1')!.text).toContain('Both stages burn liquid fuel');
    expect(tourLines(titan, weaponById(titan.id)!)[1]!.text).toBe('At the top is the warhead, with a power of 9 megatons.');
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
