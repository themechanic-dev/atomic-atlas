// The picture of the "Inside" view: the cut-open weapon, the label of the lit part, and the
// words being said. Loaded with three.js when the view first opens.

import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n';
import { explainPart, insideAnatomy, insideCaption, insidePart, insideWeapon } from '../state/inside';
import { prefersReducedMotion, settings } from '../state/settings';
import { panelOpen } from '../state/ui';
import { partTitle } from './narration';
import { createInsideScene, type FreeArea, type InsideSceneHandle } from './scene';

/** The part of the view the panel leaves free: beside it on a wide screen, above it on a phone. */
function freeArea(root: HTMLElement): FreeArea {
  const box = root.getBoundingClientRect();
  const whole = { left: 0, top: 0, width: box.width, height: box.height };
  const panel = document.querySelector<HTMLElement>('[data-testid="panel"]');
  if (!panel || !panelOpen.value) return whole;
  const p = panel.getBoundingClientRect();
  const overlapX = Math.min(p.right, box.right) - Math.max(p.left, box.left);
  const overlapY = Math.min(p.bottom, box.bottom) - Math.max(p.top, box.top);
  if (overlapX <= 0 || overlapY <= 0) return whole;
  const beside = { left: p.right - box.left + 12, top: 0, width: box.right - p.right - 12, height: box.height };
  const above = { left: 0, top: 0, width: box.width, height: p.top - box.top - 8 };
  const best = beside.width * beside.height >= above.width * above.height ? beside : above;
  return best.width > 140 && best.height > 140 ? best : whole;
}

export default function InsideView() {
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const tag = useRef<HTMLDivElement>(null);
  const line = useRef<SVGLineElement>(null);
  const dot = useRef<SVGCircleElement>(null);
  const scene = useRef<InsideSceneHandle | null>(null);
  const area = useRef<FreeArea | null>(null);
  const [failed, setFailed] = useState(false);
  const theme = settings.value.theme;
  const gentle = prefersReducedMotion();
  const anatomy = insideAnatomy.value;
  const weapon = insideWeapon.value;
  const lit = insidePart.value;
  const caption = insideCaption.value;
  const open = panelOpen.value;

  // The label follows the lit part on every drawing of the picture.
  const place = (): void => {
    const handle = scene.current;
    const label = tag.current;
    if (!handle || !label || !line.current || !dot.current) return;
    const at = handle.anchor();
    const free = area.current ?? { left: 0, top: 0, width: root.current?.clientWidth ?? 0, height: root.current?.clientHeight ?? 0 };
    if (!at) {
      label.style.opacity = '0';
      line.current.style.opacity = dot.current.style.opacity = '0';
      return;
    }
    const w = label.offsetWidth;
    const h = label.offsetHeight;
    let x: number;
    let y: number;
    let endX: number;
    let endY: number;
    if (at.side === 'up') {
      x = Math.min(Math.max(at.x - w / 2, free.left + 8), free.left + free.width - w - 8);
      y = Math.max(free.top + 8, at.y - 64 - h);
      endX = Math.min(Math.max(at.x, x + 10), x + w - 10);
      endY = y + h;
    } else {
      x = Math.min(at.x + 40, free.left + free.width - w - 8);
      y = Math.min(Math.max(at.y - h / 2, free.top + 8), free.top + free.height - h - 8);
      endX = x;
      endY = y + h / 2;
    }
    label.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    label.style.opacity = '1';
    line.current.setAttribute('x1', String(endX));
    line.current.setAttribute('y1', String(endY));
    line.current.setAttribute('x2', String(at.x));
    line.current.setAttribute('y2', String(at.y));
    dot.current.setAttribute('cx', String(at.x));
    dot.current.setAttribute('cy', String(at.y));
    line.current.style.opacity = dot.current.style.opacity = '1';
  };

  const measure = (): void => {
    if (!root.current) return;
    const free = freeArea(root.current);
    area.current = free;
    const style = root.current.style;
    style.setProperty('--free-left', `${free.left}px`);
    style.setProperty('--free-top', `${free.top}px`);
    style.setProperty('--free-width', `${free.width}px`);
    style.setProperty('--free-height', `${free.height}px`);
    scene.current?.setFreeArea(free);
  };

  useEffect(() => {
    if (!canvas.current) return;
    const made = createInsideScene(canvas.current, { theme, reducedMotion: gentle, onPick: (id) => void explainPart(id), onDraw: place });
    scene.current = made;
    setFailed(made === null);
    measure();
    const current = insideAnatomy.value;
    const shown = insideWeapon.value;
    if (made && current && shown) {
      made.setAnatomy(current, shown.warheadsMax);
      made.setHighlight(insidePart.value);
    }
    return () => {
      made?.dispose();
      scene.current = null;
    };
  }, [theme, gentle]);

  useEffect(() => {
    if (anatomy && weapon) scene.current?.setAnatomy(anatomy, weapon.warheadsMax);
  }, [anatomy, weapon]);

  useEffect(() => {
    scene.current?.setHighlight(lit);
  }, [lit]);

  // The free area changes with the window, the panel opening and closing, and its slide.
  useEffect(() => {
    measure();
    const later = setTimeout(measure, 280);
    const panel = document.querySelector<HTMLElement>('[data-testid="panel"]');
    const observer = new ResizeObserver(measure);
    if (root.current) observer.observe(root.current);
    if (panel) observer.observe(panel);
    panel?.addEventListener('transitionend', measure);
    window.addEventListener('resize', measure);
    return () => {
      clearTimeout(later);
      observer.disconnect();
      panel?.removeEventListener('transitionend', measure);
      window.removeEventListener('resize', measure);
    };
  }, [open]);

  const part = anatomy?.parts.find((p) => p.id === lit);
  return (
    <div class="inside-view" ref={root} data-testid="inside-view">
      <canvas ref={canvas} class="inside-canvas" data-testid="inside-canvas" aria-label={weapon ? t('inside.picture', { name: weapon.name }) : undefined} role="img" />
      <svg class="inside-lead" aria-hidden="true">
        <line ref={line} />
        <circle ref={dot} r="4" />
      </svg>
      <div class="inside-tag" ref={tag} aria-hidden="true" data-testid="inside-tag">
        {part && anatomy && weapon ? partTitle(anatomy, weapon, part) : ''}
      </div>
      {caption ? (
        <div class="inside-caption" role="status" data-testid="inside-caption">
          {caption}
        </div>
      ) : null}
      {failed ? <p class="inside-failed">{t('inside.failed')}</p> : null}
    </div>
  );
}
