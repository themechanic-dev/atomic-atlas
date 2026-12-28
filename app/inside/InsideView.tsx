// The picture of the "Inside" view: the cut-open weapon, the label of the lit part, and the
// words being said. Loaded with three.js when the view first opens.

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Anatomy } from '../data/anatomy';
import { t } from '../i18n';
import { explainPart, insideAnatomy, insideCaption, insideNoPicture, insidePart, insideWeapon } from '../state/inside';
import { prefersReducedMotion, settings } from '../state/settings';
import { panelOpen } from '../state/ui';
import { partTitle, tourLines } from './narration';
import { createInsideScene, type FreeArea, type InsideSceneHandle } from './scene';

/** How far above the free area's bottom the words stand: clear of the hint, where it shows. */
function captionGap(root: HTMLElement, free: FreeArea): number {
  const hint = document.querySelector<HTMLElement>('[data-testid="map-hint"]');
  if (!hint || getComputedStyle(hint).display === 'none') return 8;
  const box = root.getBoundingClientRect();
  const h = hint.getBoundingClientRect();
  const across = Math.min(h.right, box.left + free.left + free.width) - Math.max(h.left, box.left + free.left);
  const bottom = box.top + free.top + free.height;
  return across > 0 && h.top < bottom ? Math.max(8, bottom - h.top + 10) : 8;
}

/** The part of the view the panel leaves free: beside it on a wide screen, above it on a phone. */
function freeArea(root: HTMLElement): FreeArea {
  const box = root.getBoundingClientRect();
  const whole = { left: 0, top: 0, width: box.width, height: box.height };
  const panel = document.querySelector<HTMLElement>('[data-testid="panel"]');
  if (!panel || !panelOpen.value) {
    // With the panel away on a phone, the button that brings it back sits at the bottom.
    const peek = document.querySelector<HTMLElement>('[data-testid="panel-peek"]')?.getBoundingClientRect();
    if (peek && peek.height > 0 && peek.top > box.top + 140) whole.height = Math.min(whole.height, peek.top - box.top - 10);
    return whole;
  }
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
  // The drawing the scene holds now: a new scene draws it at once, and the weapon effect below
  // does not build it a second time.
  const drawn = useRef<Anatomy | null>(null);
  const area = useRef<FreeArea | null>(null);
  const sample = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const theme = settings.value.theme;
  const gentle = prefersReducedMotion();
  const anatomy = insideAnatomy.value;
  const weapon = insideWeapon.value;
  const lit = insidePart.value;
  const caption = insideCaption.value;
  const open = panelOpen.value;
  const language = settings.value.language;
  // The longest words this weapon has: the room kept for the words under the picture fits them.
  const longest = useMemo(
    () => (anatomy && weapon ? tourLines(anatomy, weapon).reduce((a, b) => (b.text.length > a.length ? b.text : a), '') : ''),
    [anatomy, weapon, language],
  );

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

  // The words go at the bottom of the free area, and the picture is framed in what is left above
  // them, so that on a phone they never cover the weapon. A lying weapon needs little height:
  // only where not even that would be left are the words laid over the picture.
  const measure = (): void => {
    if (!root.current) return;
    const free = freeArea(root.current);
    const gap = captionGap(root.current, free);
    const style = root.current.style;
    style.setProperty('--free-left', `${free.left}px`);
    style.setProperty('--free-top', `${free.top}px`);
    style.setProperty('--free-width', `${free.width}px`);
    style.setProperty('--free-height', `${free.height}px`);
    style.setProperty('--caption-gap', `${gap}px`);
    const words = sample.current?.offsetHeight ?? 0;
    const left = free.height - (words ? words + gap + 10 : 0);
    const picture = left >= 48 ? { ...free, height: left } : free;
    area.current = picture;
    scene.current?.setFreeArea(picture);
  };

  useEffect(() => {
    if (!canvas.current) return;
    const made = createInsideScene(canvas.current, { theme, reducedMotion: gentle, onPick: (id) => void explainPart(id), onDraw: place });
    scene.current = made;
    setFailed(made === null);
    insideNoPicture.value = made === null;
    measure();
    const current = insideAnatomy.value;
    const shown = insideWeapon.value;
    drawn.current = null;
    if (made && current && shown) {
      made.setAnatomy(current, shown.warheadsMax);
      made.setHighlight(insidePart.value);
      drawn.current = current;
    }
    return () => {
      made?.dispose();
      scene.current = null;
      drawn.current = null;
    };
  }, [theme, gentle]);

  useEffect(() => {
    if (!anatomy || !weapon || !scene.current || drawn.current === anatomy) return;
    scene.current.setAnatomy(anatomy, weapon.warheadsMax);
    drawn.current = anatomy;
  }, [anatomy, weapon]);

  useEffect(() => {
    scene.current?.setHighlight(lit);
  }, [lit]);

  useEffect(() => {
    measure();
  }, [longest]);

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
      {/* A new canvas for each new scene: the old scene gives its WebGL context back when it goes,
          and a lost context cannot be drawn on again. */}
      <canvas key={`${theme}:${gentle ? 1 : 0}`} ref={canvas} class="inside-canvas" data-testid="inside-canvas" aria-label={weapon ? t(weapon.category === 'bomb' ? 'inside.picture.bomb' : 'inside.picture', { name: weapon.name }) : undefined} role="img" />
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
      <div class="inside-caption is-sample" ref={sample} aria-hidden="true">
        {longest}
      </div>
      {failed ? <p class="inside-failed">{t('inside.failed')}</p> : null}
    </div>
  );
}
