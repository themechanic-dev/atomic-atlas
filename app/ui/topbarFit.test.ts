import { describe, expect, it } from 'vitest';
import { fitTopbar, type TopbarFit } from './topbarFit';

/** A bar whose room for the views, and the views' own width, depend on the step it is at. */
function bar(sizes: Partial<Record<TopbarFit, { room: number; views: number }>>): HTMLElement {
  const element = { dataset: {} as Record<string, string>, querySelector: () => room };
  const at = () => sizes[element.dataset.fit as TopbarFit] ?? { room: 0, views: 0 };
  const views = { getBoundingClientRect: () => ({ width: at().views }) };
  const room = {
    get clientWidth() {
      return at().room;
    },
    firstElementChild: views,
  };
  return element as unknown as HTMLElement;
}

describe('the top bar fitting itself', () => {
  it('keeps everything in one row when the views fit', () => {
    const b = bar({ full: { room: 420, views: 400 } });
    expect(fitTopbar(b)).toBe('full');
    expect(b.dataset.fit).toBe('full');
  });

  it('drops the name beside the logo first', () => {
    const b = bar({ full: { room: 300, views: 330 }, compact: { room: 410, views: 330 } });
    expect(fitTopbar(b)).toBe('compact');
    expect(b.dataset.fit).toBe('compact');
  });

  it('gives the views a row of their own when even that is not enough', () => {
    const b = bar({ full: { room: 200, views: 330 }, compact: { room: 300, views: 330 }, stacked: { room: 580, views: 580 } });
    expect(fitTopbar(b)).toBe('stacked');
    expect(b.dataset.fit).toBe('stacked');
  });

  it('counts a views switch as wide as its room as fitting', () => {
    expect(fitTopbar(bar({ full: { room: 330, views: 330.4 } }))).toBe('full');
  });
});
