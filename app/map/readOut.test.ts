import { describe, expect, it } from 'vitest';
import { freeMapArea, keepInView, READ_OUT_MARGIN } from './readOut';

const box = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom });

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
});

describe('freeMapArea', () => {
  const map = box(0, 60, 411, 880);

  it('on a phone stops above the sheet', () => {
    expect(freeMapArea(map, box(0, 520, 411, 880), false)).toEqual(box(READ_OUT_MARGIN, 60 + READ_OUT_MARGIN, 411 - READ_OUT_MARGIN, 520 - READ_OUT_MARGIN));
  });

  it('on a wide window starts right of the panel', () => {
    expect(freeMapArea(box(0, 56, 1600, 900), box(12, 68, 412, 888), true).left).toBe(412 + READ_OUT_MARGIN);
  });

  it('uses the whole map when the panel is closed or has no size', () => {
    expect(freeMapArea(map, null, false)).toEqual(box(READ_OUT_MARGIN, 60 + READ_OUT_MARGIN, 411 - READ_OUT_MARGIN, 880 - READ_OUT_MARGIN));
    expect(freeMapArea(map, box(0, 0, 0, 0), false).bottom).toBe(880 - READ_OUT_MARGIN);
  });
});
