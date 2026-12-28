import { describe, expect, it } from 'vitest';
import { freeMapArea, keepInView, READ_OUT_MARGIN, type Box } from './readOut';

const box = (left: number, top: number, right: number, bottom: number): Box => ({ left, top, right, bottom });

/** Like a DOMRect: the edges are getters on the prototype, not own fields. */
const rect = (l: number, t: number, r: number, b: number): Box =>
  Object.create({
    get left() {
      return l;
    },
    get top() {
      return t;
    },
    get right() {
      return r;
    },
    get bottom() {
      return b;
    },
  }) as Box;

describe('keepInView', () => {
  const area = box(8, 100, 403, 500);

  it('leaves a card that fits where it is', () => {
    expect(keepInView(box(50, 150, 370, 450), area)).toEqual([0, 0]);
  });

  it('moves a card cut on the left to the right (S22: 320 px card at its point on a 411 px screen)', () => {
    expect(keepInView(box(-35, 150, 285, 450), area)).toEqual([43, 0]);
  });

  it('moves a card that runs past the right edge to the left', () => {
    expect(keepInView(box(200, 150, 520, 450), area)).toEqual([-117, 0]);
  });

  it('lifts a card that goes under the sheet', () => {
    expect(keepInView(box(50, 300, 370, 640), area)).toEqual([0, -140]);
  });

  it('brings down a card above the free area', () => {
    expect(keepInView(box(50, 40, 370, 300), area)).toEqual([0, 60]);
  });

  it('keeps the top and left in view when the card is larger than the area', () => {
    expect(keepInView(box(-20, 50, 600, 700), area)).toEqual([28, 50]);
  });

  it('reads a DOMRect, whose edges are getters', () => {
    expect(keepInView(rect(-35, 150, 285, 450), rect(8, 100, 403, 500))).toEqual([43, 0]);
  });
});

describe('freeMapArea', () => {
  const map = box(0, 60, 411, 880);
  const m = READ_OUT_MARGIN;

  it('on a phone stops above the sheet', () => {
    expect(freeMapArea(map, box(0, 520, 411, 880))).toEqual(box(m, 60 + m, 411 - m, 520 - m));
  });

  it('on a wide window starts right of the panel', () => {
    expect(freeMapArea(box(0, 56, 1600, 900), box(12, 68, 412, 888))).toEqual(box(412 + m, 56 + m, 1600 - m, 900 - m));
  });

  it('keeps clear of the button that brings the panel back', () => {
    expect(freeMapArea(map, box(120, 726, 290, 768)).bottom).toBe(726 - m);
  });

  it('goes by where the panel is, not by the window width (899.5 px at 150 %)', () => {
    expect(freeMapArea(box(0, 56, 899.5, 700), box(12, 68, 412, 688)).left).toBe(412 + m);
  });

  it('uses the whole map when nothing covers it or the cover has no size', () => {
    expect(freeMapArea(map, null)).toEqual(box(m, 60 + m, 411 - m, 880 - m));
    expect(freeMapArea(map, box(0, 0, 0, 0)).bottom).toBe(880 - m);
  });

  it('reads DOMRects, whose edges are getters', () => {
    expect(freeMapArea(rect(0, 60, 411, 880), rect(0, 520, 411, 880))).toEqual(box(m, 60 + m, 411 - m, 520 - m));
  });
});
