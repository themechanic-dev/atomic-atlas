// The frame of the app: top bar, map, side panel, dialogs.

import { lazy, Suspense } from 'preact/compat';
import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n';
import { openExternal, platform, syncNativeTheme } from '../lib/platform';
import { MapView } from '../map/MapView';
import { settings } from '../state/settings';
import { isNew, markSeen } from '../state/news';
import { insideNoPicture } from '../state/inside';
import { detonation } from '../state/simulation';
import { mode, panelOpen, type Mode } from '../state/ui';
import { AccidentPanel } from './AccidentPanel';
import { BusyIndicator } from './BusyIndicator';
import { CatalogDialog } from './CatalogDialog';
import { CloseupDialog } from './CloseupDialog';
import { IconButton, Segmented } from './controls';
import { HowDialog } from './HowDialog';
import { InsidePanel } from './InsidePanel';
import { assistantSupported } from '../state/assistant';
import { assistantQuestion } from '../state/ui';
import { AssistantDialog } from './AssistantDialog';
import { DownloadsDialog } from './DownloadsDialog';
import { downloadLinks } from '../state/downloads';
import { Logo } from './Logo';
import { MissilePanel } from './MissilePanel';
import { ResultsPanel } from './ResultsPanel';
import { ScenarioPanel } from './ScenarioPanel';
import { SettingsDialog } from './SettingsDialog';
import { useTopbarFit } from './topbarFit';

/** The help chat of The Mechanic's projects, opened on this one. */
const HELP_URL = 'https://themechanic.store/help/?project=atomic-atlas';

type DialogName = 'settings' | 'catalog' | 'assistant' | 'downloads' | null;

// The globe brings a large library with it, so it is loaded when first needed.
const GlobeView = lazy(() => import('../globe/GlobeView'));
// So does the picture of the weapons inside (three.js).
const InsideView = lazy(() => import('../inside/InsideView'));

/**
 * The grip at the top of the panel on narrow screens: a finger drags the panel down to put
 * it away. A short drag lets it spring back. (A tap is the grip's click: closing on the
 * finger lifting would let the click that follows land on the map and set ground zero.)
 */
function dragPanelDown(event: PointerEvent): void {
  const grip = event.currentTarget as HTMLElement;
  const panel = grip.closest('.panel') as HTMLElement | null;
  if (!panel) return;
  const startY = event.clientY;
  let dy = 0;
  grip.setPointerCapture(event.pointerId);
  panel.style.transition = 'none';
  const move = (e: PointerEvent): void => {
    dy = Math.max(0, e.clientY - startY);
    panel.style.transform = `translateY(${dy}px)`;
  };
  const end = (): void => {
    grip.removeEventListener('pointermove', move);
    grip.removeEventListener('pointerup', end);
    grip.removeEventListener('pointercancel', end);
    panel.style.transition = '';
    panel.style.transform = '';
    if (dy > Math.min(120, panel.offsetHeight * 0.25)) panelOpen.value = false;
  };
  grip.addEventListener('pointermove', move);
  grip.addEventListener('pointerup', end);
  grip.addEventListener('pointercancel', end);
}

export function App() {
  const [dialog, setDialog] = useState<DialogName>(null);
  // A question asked from a result opens the assistant, once: closing it while the question
  // waits for the answer being written does not open it again (second review, 12/12).
  const question = assistantQuestion.value;
  useEffect(() => {
    if (question) setDialog('assistant');
  }, [question]);
  const open = panelOpen.value;
  const current = mode.value;
  // Once opened, the globe stays loaded; it is only hidden while the map is in front.
  const [globeLoaded, setGlobeLoaded] = useState(false);
  useEffect(() => {
    if (current === 'missiles') setGlobeLoaded(true);
    // The "New" mark on the button goes once the view has been opened, for good.
    if (current === 'inside') markSeen('inside');
  }, [current]);
  const mapShown = current === 'detonation' || current === 'accident';
  const theme = settings.value.theme;
  const bar = useRef<HTMLElement>(null);
  useTopbarFit(bar, [settings.value.language, !!downloadLinks.value, assistantSupported()]);

  useEffect(() => {
    syncNativeTheme(theme);
  }, [theme]);

  // A new result opens the panel, so the numbers are never hidden.
  const resultId = detonation.value?.id;
  useEffect(() => {
    if (resultId !== undefined) panelOpen.value = true;
  }, [resultId]);

  return (
    <div class="app" data-testid="app">
      <header class="topbar" ref={bar}>
        <div class="brand">
          <Logo size={34} variant="simple" />
          <div class="brand-text">
            <span class="brand-name">Atomic Atlas</span>
            <span class="brand-by">by The Mechanic</span>
          </div>
        </div>
        <div class="topbar-modes">
          <Segmented<Mode>
            label={t('app.mode')}
            value={current}
            onChange={(value) => (mode.value = value)}
            options={[
              { value: 'detonation', label: t('app.mode.detonation') },
              { value: 'missiles', label: t('app.mode.missiles') },
              { value: 'accident', label: t('app.mode.accident') },
              { value: 'inside', label: t('app.mode.inside'), badge: isNew('inside') ? t('app.new') : undefined },
            ]}
            testId="mode"
          />
        </div>
        <div class="topbar-actions">
          {downloadLinks.value ? <IconButton icon="download" label={t('downloads.title')} onClick={() => setDialog('downloads')} testId="open-downloads" /> : null}
          <IconButton icon="help" label={t('app.help')} onClick={() => openExternal(HELP_URL)} testId="open-help" />
          <IconButton icon="panel" label={t(open ? 'app.panel.hide' : 'app.panel.show')} onClick={() => (panelOpen.value = !open)} active={open} testId="toggle-panel" />
          {assistantSupported() ? <IconButton icon="assistant" label={t('assistant.title')} onClick={() => setDialog('assistant')} testId="open-assistant" /> : null}
          <IconButton icon="list" label={t('catalog.title')} onClick={() => setDialog('catalog')} testId="open-catalog-top" />
          <IconButton icon="settings" label={t('settings.title')} onClick={() => setDialog('settings')} testId="open-settings" />
        </div>
      </header>
      <div class="hazard-stripe" aria-hidden="true" />

      <main class={`stage${open ? ' panel-open' : ''}`}>
        <div class={`view${mapShown ? '' : ' is-hidden'}`}>
          <MapView />
        </div>
        {globeLoaded ? (
          <div class={`view view-globe${current === 'missiles' ? '' : ' is-hidden'}`}>
            <Suspense fallback={null}>
              <GlobeView active={current === 'missiles'} />
            </Suspense>
          </div>
        ) : null}
        {current === 'inside' ? (
          <div class="view view-inside">
            <Suspense fallback={null}>
              <InsideView />
            </Suspense>
          </div>
        ) : null}
        <aside class={`panel${open ? '' : ' is-closed'}`} aria-label={t('scenario.title')} data-testid="panel">
          <button
            type="button"
            class="panel-grip"
            onPointerDown={dragPanelDown}
            onClick={() => (panelOpen.value = false)}
            aria-label={t('app.panel.hide')}
            title={t('app.panel.hide')}
            data-testid="panel-grip"
          >
            <span aria-hidden="true" />
          </button>
          <div class="panel-scroll">
            {current === 'detonation' ? (
              <>
                <ScenarioPanel onOpenCatalog={() => setDialog('catalog')} />
                <ResultsPanel />
              </>
            ) : current === 'missiles' ? (
              <MissilePanel />
            ) : current === 'inside' ? (
              <InsidePanel />
            ) : (
              <AccidentPanel />
            )}
            <p class="panel-foot">{t('app.disclaimer')}</p>
          </div>
        </aside>
        {open ? null : (
          <button type="button" class="panel-peek" onClick={() => (panelOpen.value = true)} data-testid="panel-peek">
            <span aria-hidden="true">▲</span> {t('app.panel.show')}
          </button>
        )}
        {current === 'inside' && insideNoPicture.value ? null : (
          <div class="map-hint" data-testid="map-hint">
            {t(current === 'detonation' ? 'map.hint' : current === 'missiles' ? 'globe.hint' : current === 'inside' ? 'inside.hint' : 'accident.map.hint')}
          </div>
        )}
      </main>

      {dialog === 'settings' ? <SettingsDialog onClose={() => setDialog(null)} /> : null}
      {dialog === 'downloads' ? <DownloadsDialog onClose={() => setDialog(null)} /> : null}
      {dialog === 'catalog' ? <CatalogDialog onClose={() => setDialog(null)} /> : null}
      {dialog === 'assistant' ? <AssistantDialog onClose={() => setDialog(null)} /> : null}
      <CloseupDialog />
      <HowDialog />
      <BusyIndicator />
    </div>
  );
}
