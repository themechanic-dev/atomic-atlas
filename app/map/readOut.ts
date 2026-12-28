/**
 * The point read-out (right click, or a long press on a phone) is a MapLibre popup. MapLibre
 * only picks the side of its point the card opens on; it does not keep the card on screen,
 * and the map runs under the panel. On a phone a 320 px card next to its point often does not
 * fit in a 360–412 px screen at all. After it opens, the map moves just enough to show the
 * whole card in the part of the map nothing covers.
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
 * The part of the map a card can sit in: the map's box without what covers it, less the
 * margin. The cover is the panel (beside the map on a wide window, a sheet over its lower part
 * on a phone) or, with the panel away, the button that brings it back. Which side stays free
 * is read from where the cover is, as the CSS placed it, not from the window's width, so a
 * window between the two layouts (a fractional width at 125 % or 150 %) gets it right too.
 * The edges are read one by one: those of a DOMRect are getters, which a spread does not copy.
 */
export function freeMapArea(map: Box, cover: Box | null): Box {
  let left = map.left;
  const top = map.top;
  const right = map.right;
  let bottom = map.bottom;
  if (cover && cover.right > cover.left && cover.bottom > cover.top) {
    const besideLeft = Math.max(left, Math.min(cover.right, right));
    const aboveBottom = Math.min(bottom, Math.max(cover.top, top));
    if ((right - besideLeft) * (bottom - top) >= (right - left) * (aboveBottom - top)) left = besideLeft;
    else bottom = aboveBottom;
  }
  return {
    left: left + READ_OUT_MARGIN,
    top: top + READ_OUT_MARGIN,
    right: right - READ_OUT_MARGIN,
    bottom: bottom - READ_OUT_MARGIN,
  };
}
