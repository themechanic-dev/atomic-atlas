/**
 * The point read-out (right click, or a long press on a phone) is a MapLibre popup. MapLibre
 * keeps it inside the map's box, but the map runs under the panel, and on a phone a 320 px
 * card next to its point often does not fit in a 360–412 px screen at all. After it opens,
 * the map moves just enough to show the whole card in the part of the map nothing covers.
 */

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Space kept between the card and the edge of the free part of the map, in CSS pixels. */
export const READ_OUT_MARGIN = 8;

/**
 * How far the map's contents must move, in CSS pixels (x to the right, y down), for the card
 * to lie inside the area. A card larger than the area keeps its top and left edges in view,
 * where its title and close button are.
 */
export function keepInView(card: Box, area: Box): [number, number] {
  const axis = (start: number, end: number, from: number, to: number): number => {
    if (end - start > to - from || start < from) return from - start;
    if (end > to) return to - end;
    return 0;
  };
  return [Math.round(axis(card.left, card.right, area.left, area.right)), Math.round(axis(card.top, card.bottom, area.top, area.bottom))];
}

/**
 * The part of the map a card can sit in: the map's box without the panel (beside the map on
 * a wide window, the sheet over its lower part on a phone), less the margin.
 */
export function freeMapArea(map: Box, panel: Box | null, wide: boolean): Box {
  const area = { ...map };
  if (panel && panel.right > panel.left && panel.bottom > panel.top) {
    if (wide) area.left = Math.max(area.left, panel.right);
    else area.bottom = Math.min(area.bottom, panel.top);
  }
  return {
    left: area.left + READ_OUT_MARGIN,
    top: area.top + READ_OUT_MARGIN,
    right: area.right - READ_OUT_MARGIN,
    bottom: area.bottom - READ_OUT_MARGIN,
  };
}
