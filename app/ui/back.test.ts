import { describe, expect, it } from 'vitest';
import { closeTopmost, type BackPage } from './back';

function page(open: string[]): BackPage & { sent: Event[] } {
  const sent: Event[] = [];
  return {
    sent,
    querySelector: (selector: string) => (selector.split(',').some((s) => open.includes(s.trim())) ? {} : null),
    dispatchEvent: (event: Event) => {
      sent.push(event);
      return true;
    },
  };
}
const escape = (): Event => Object.assign(new Event('keydown'), { key: 'Escape' });

describe("Android's Back", () => {
  it('closes an open window the way Escape does, and says so', () => {
    const p = page(['[role="dialog"]']);
    expect(closeTopmost(p, escape)).toBe(true);
    expect(p.sent).toHaveLength(1);
    expect((p.sent[0] as Event & { key: string }).key).toBe('Escape');
  });

  it("closes the map's point read-out too", () => {
    const p = page(['.maplibregl-popup']);
    expect(closeTopmost(p, escape)).toBe(true);
    expect(p.sent).toHaveLength(1);
  });

  it('does nothing when nothing is open, so the app goes to the background', () => {
    const p = page([]);
    expect(closeTopmost(p, escape)).toBe(false);
    expect(p.sent).toHaveLength(0);
  });
});
