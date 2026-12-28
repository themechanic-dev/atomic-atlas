// The map: MapLibre GL with a globe at low zoom and 3D buildings in cities.

import { effect, signal, untracked } from '@preact/signals';
import type { FeatureCollection, Point, Polygon } from 'geojson';
import type { GeoJSONSource, Map as MapLibreMap, Marker, Popup } from 'maplibre-gl';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { useEffect, useRef } from 'preact/hooks';
import { distanceToDose, doseAt, halfWidthAt, IAEA_CRITERIA, MAX_RANGE_M, type PointDose } from '@physics/dispersion/release';
import { CLOUD_PATH_HOURS, type DetonationResult } from '@physics/detonation';
import { accumulatedDose } from '@physics/fallout/wseg10';
import { t } from '../i18n';
import {
  formatActivity,
  formatDistance,
  formatDoseRate,
  formatEffectiveDose,
  formatExposure,
  formatLatLon,
  formatPressure,
  formatDose,
  formatRange,
  formatCompass,
  formatSeconds,
  formatSpeed,
} from '../lib/format';
import { destination, distanceM, type LngLat } from '../lib/geo';
import { ensureSites, sites } from '../state/infrastructure';
import { damFlood, dams, ensureDams } from '../state/dams';
import { water } from '../state/water';
import { addWaterLayers, applyWater } from './waterLayers';
import { completeStoredAreas, registerOfflineProtocol } from './offline';
import { settings } from '../state/settings';
import { accidentRun, accidentSite } from '../state/accident';
import { blastActive, blastClock, blastFrame, blastPlaying, blastPrepared, blastPreparing, falloutUnfold, flashCount, setWhenDrawn, timeline } from '../state/blastPlayback';
import { beginBusy, detonation, groundZero } from '../state/simulation';
import {
  buildingBands,
  cloudPathFeatures,
  cloudTrackFeatures,
  falloutFeatures,
  falloutReachM,
  inwardAnchor,
  ringLabelAnchor,
  ringLabelVertical,
  RING_LABEL_MAX_WIDTH_EM,
  RING_LABEL_SIZE_PX,
  resultBounds,
  ringFeatures,
  ringLabelFeatures,
  IODINE_COLOR,
  PLUME_LEVELS_SV,
  plumeFeatures,
  ringsAt,
  siteFeatures,
} from './overlays';
import { closeupRange, mode, panelOpen, WIDE_LAYOUT } from '../state/ui';
import { createBuildingDamage, DAMAGE_LAYER } from './buildingDamage';
import { framesDetonationOnSwitch } from './framing';
import { createMushroomLayer, MUSHROOM_LAYER } from './mushroom';
import { smallDevice } from '../lib/platform';
import { LABEL_FONT, skyFor, styleFor, TERRAIN_TILES, tuneStyle } from './style';
import { freeMapArea, keepInView, READ_OUT_MARGIN } from './readOut';
import { globeFitZoom, panelInsets, START_CENTER, type Insets } from './startView';

maplibregl.setWorkerUrl(new URL(workerUrl, document.baseURI).href);

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };
const BUILDING_LAYER = 'building-3d';
const TERRAIN_SOURCE = 'aa-terrain';

/** True when the map could not start on this device (no WebGL 2). */
export const mapFailed = signal(false);

/** Handle for tests and for other panels that need to move the camera. */
export const mapHandle: { map: MapLibreMap | null } = { map: null };

function normalise(lngLat: { lng: number; lat: number }): LngLat {
  return { lng: ((((lngLat.lng + 180) % 360) + 360) % 360) - 180, lat: Math.max(-85, Math.min(85, lngLat.lat)) };
}

/**
 * The layer our shapes go under: the first label layer that follows all the map's own
 * areas, roads and borders. (Some styles put a water label early in the list, so the
 * first symbol layer is not the right place.)
 */
function labelStartLayer(map: MapLibreMap): string | undefined {
  const layers = map.getStyle().layers;
  let lastDrawn = -1;
  layers.forEach((layer, index) => {
    if (layer.type !== 'symbol') lastDrawn = index;
  });
  return layers[lastDrawn + 1]?.id;
}

/** Adds our sources and layers to a freshly loaded style. */
function addOverlays(map: MapLibreMap): void {
  const theme = settings.value.theme;
  const light = theme === 'light';

  // 3D buildings: the light online style has them; the dark one only has footprints.
  if (map.getSource('openmaptiles') && !map.getLayer(BUILDING_LAYER)) {
    map.addLayer(
      {
        id: BUILDING_LAYER,
        type: 'fill-extrusion',
        source: 'openmaptiles',
        'source-layer': 'building',
        // Below zoom 14 the tiles hold the buildings of a whole area merged into a few
        // shapes, which cannot be coloured one by one.
        minzoom: 14,
        filter: ['!=', ['get', 'hide_3d'], true],
        paint: {
          'fill-extrusion-color': theme === 'dark' ? '#3a4047' : '#d9d3c7',
          'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 6],
          'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
          'fill-extrusion-opacity': 0.92,
        },
      },
      labelStartLayer(map),
    );
  }

  // Our own single buildings, drawn in place of the map's while a detonation is shown.
  if (map.getLayer(BUILDING_LAYER)) buildingDamage?.addTo(theme, labelStartLayer(map));

  const below = map.getLayer(BUILDING_LAYER) ? BUILDING_LAYER : labelStartLayer(map);

  map.addSource('aa-fallout', { type: 'geojson', data: EMPTY });
  map.addSource('aa-rings', { type: 'geojson', data: EMPTY });
  map.addSource('aa-ring-labels', { type: 'geojson', data: EMPTY });

  // The band the radioactive cloud passes over in its first day, under the fallout's contours:
  // where they show how strong the fallout is, the band shows where all of it goes.
  map.addSource(CLOUD_PATH_SOURCE, { type: 'geojson', data: EMPTY });
  map.addLayer(
    {
      id: 'aa-cloud-path-fill',
      type: 'fill',
      source: CLOUD_PATH_SOURCE,
      filter: ['==', ['get', 'part'], 'band'],
      paint: { 'fill-color': cloudPathColour(theme), 'fill-opacity': light ? 0.2 : 0.22 },
    },
    below,
  );
  map.addLayer(
    {
      id: 'aa-cloud-path-line',
      type: 'line',
      source: CLOUD_PATH_SOURCE,
      filter: ['==', ['get', 'part'], 'band'],
      paint: { 'line-color': cloudPathColour(theme), 'line-width': 2, 'line-opacity': 0.95, 'line-dasharray': [3, 2] },
    },
    below,
  );

  map.addLayer(
    {
      id: 'aa-fallout-fill',
      type: 'fill',
      source: 'aa-fallout',
      paint: { 'fill-color': ['get', 'color'], 'fill-opacity': light ? 0.36 : 0.28 },
    },
    below,
  );
  map.addLayer(
    {
      id: 'aa-fallout-line',
      type: 'line',
      source: 'aa-fallout',
      paint: { 'line-color': ['get', 'color'], 'line-width': light ? 2 : 1.2, 'line-opacity': 0.9 },
    },
    below,
  );
  map.addLayer(
    {
      id: 'aa-rings-fill',
      type: 'fill',
      source: 'aa-rings',
      paint: {
        'fill-color': ['get', 'color'],
        'fill-opacity': ['match', ['get', 'kind'], 'fireball', 0.55, 'blast', 0.1, 'thermal', ['coalesce', ['get', 'glow'], 0.06], 'front', 0, 0.08],
      },
    },
    below,
  );
  // Blast rings are solid, thermal rings dashed, the radiation ring dotted. On the light map
  // the lines are thicker and the blast rings have a white edge, so they stand off the streets.
  if (light) {
    map.addLayer({
      id: 'aa-rings-casing',
      type: 'line',
      source: 'aa-rings',
      filter: ['in', ['get', 'kind'], ['literal', ['blast', 'fireball']]],
      paint: { 'line-color': '#ffffff', 'line-width': 6, 'line-opacity': 0.85 },
    });
  }
  map.addLayer({
    id: 'aa-rings-line',
    type: 'line',
    source: 'aa-rings',
    filter: ['in', ['get', 'kind'], ['literal', ['blast', 'fireball']]],
    paint: { 'line-color': ['get', 'color'], 'line-width': light ? 3 : 2.2 },
  });
  map.addLayer({
    id: 'aa-rings-line-thermal',
    type: 'line',
    source: 'aa-rings',
    filter: ['==', ['get', 'kind'], 'thermal'],
    paint: { 'line-color': ['get', 'color'], 'line-width': light ? 2.8 : 2, 'line-dasharray': [3, 2] },
  });
  map.addLayer({
    id: 'aa-rings-line-radiation',
    type: 'line',
    source: 'aa-rings',
    filter: ['==', ['get', 'kind'], 'radiation'],
    paint: { 'line-color': ['get', 'color'], 'line-width': light ? 3 : 2.4, 'line-dasharray': [0.6, 1.6] },
  });
  // The plume of an accident: areas of dose along the wind.
  map.addSource('aa-plume', { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'aa-plume-fill', type: 'fill', source: 'aa-plume', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.24 } }, below);
  map.addLayer({ id: 'aa-plume-line', type: 'line', source: 'aa-plume', paint: { 'line-color': ['get', 'color'], 'line-width': 1.8 } });
  // The area in which iodine thyroid blocking would be warranted: a dashed outline over the plume.
  map.addSource('aa-iodine', { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'aa-iodine-line', type: 'line', source: 'aa-iodine', paint: { 'line-color': IODINE_COLOR, 'line-width': 2.4, 'line-dasharray': [2.5, 1.5] } });

  // Airports (squares would need an icon; a ringed dot does) and power stations, by fuel.
  map.addSource('aa-sites', { type: 'geojson', data: siteFeatures(sites.value) });
  map.addLayer({
    id: 'aa-sites',
    type: 'circle',
    source: 'aa-sites',
    minzoom: 5,
    filter: ['any', ['get', 'major'], ['>=', ['zoom'], 7]],
    layout: { visibility: settings.value.infrastructure ? 'visible' : 'none' },
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 2.5, 10, 5, 14, 7],
      'circle-color': ['get', 'color'],
      'circle-stroke-color': theme === 'dark' ? '#101214' : '#ffffff',
      'circle-stroke-width': ['match', ['get', 'kind'], 'airport', 2, 1],
      'circle-opacity': 0.95,
    },
  });
  map.addLayer({
    id: 'aa-sites-labels',
    type: 'symbol',
    source: 'aa-sites',
    minzoom: 9,
    layout: {
      visibility: settings.value.infrastructure ? 'visible' : 'none',
      'text-field': ['get', 'name'],
      'text-font': LABEL_FONT,
      'text-size': 11,
      'text-anchor': 'top',
      'text-offset': [0, 0.7],
      'text-max-width': 10,
      'text-optional': true,
    },
    paint: {
      'text-color': theme === 'dark' ? '#d9d5cc' : '#2a2c2f',
      'text-halo-color': theme === 'dark' ? '#101214' : '#ffffff',
      'text-halo-width': 1.4,
    },
  });

  // During playback: where the wind carries the cloud, and where it will be when the playback ends.
  const cloudColour = theme === 'dark' ? '#9fdcff' : '#1d6a9e';
  map.addSource('aa-cloud', { type: 'geojson', data: EMPTY });
  map.addLayer({
    id: 'aa-cloud-ahead',
    type: 'line',
    source: 'aa-cloud',
    filter: ['==', ['get', 'part'], 'ahead'],
    layout: { 'line-cap': 'round' },
    paint: { 'line-color': cloudColour, 'line-width': 2.2, 'line-opacity': 0.75, 'line-dasharray': [1.2, 2] },
  });
  map.addLayer({
    id: 'aa-cloud-done',
    type: 'line',
    source: 'aa-cloud',
    filter: ['==', ['get', 'part'], 'done'],
    layout: { 'line-cap': 'round' },
    paint: { 'line-color': cloudColour, 'line-width': 4 },
  });
  map.addLayer({ id: 'aa-cloud-head', type: 'fill', source: 'aa-cloud', filter: ['==', ['get', 'part'], 'head'], paint: { 'fill-color': cloudColour } });
  map.addLayer({
    id: CLOUD_LABEL_LAYER,
    type: 'symbol',
    source: 'aa-cloud',
    filter: CLOUD_LABEL_FILTER as never,
    layout: {
      'text-field': ['get', 'label'],
      'text-font': LABEL_FONT,
      'text-size': 13,
      // Above the arrow's tip: the ring labels sit below and to the right of their rings.
      'text-anchor': 'bottom',
      'text-offset': [0, -0.9],
      'text-allow-overlap': true,
      // On one line: broken in two it ran over the stem of the mushroom.
      'text-max-width': 40,
    },
    paint: {
      'text-color': cloudColour,
      'text-halo-color': theme === 'dark' ? '#101214' : '#ffffff',
      'text-halo-width': 1.8,
    },
  });

  // The blast front during playback: a line that sweeps outwards. Bright on the dark map;
  // on the light map a white line would vanish, so there it is dark with a white edge.
  if (theme === 'light') {
    map.addLayer({
      id: 'aa-rings-line-front-edge',
      type: 'line',
      source: 'aa-rings',
      filter: ['==', ['get', 'kind'], 'front'],
      paint: { 'line-color': '#ffffff', 'line-width': 7, 'line-blur': 1, 'line-opacity': 0.9 },
    });
  }
  map.addLayer({
    id: 'aa-rings-line-front',
    type: 'line',
    source: 'aa-rings',
    filter: ['==', ['get', 'kind'], 'front'],
    paint:
      theme === 'light'
        ? { 'line-color': '#1f2933', 'line-width': 3.2, 'line-blur': 0.5, 'line-opacity': 0.95 }
        : { 'line-color': '#ffffff', 'line-width': 3.5, 'line-blur': 2, 'line-opacity': 0.95 },
  });
  map.addLayer({
    id: 'aa-ring-labels',
    type: 'symbol',
    source: 'aa-ring-labels',
    layout: {
      'text-field': ['get', 'label'],
      'text-font': LABEL_FONT,
      'text-size': RING_LABEL_SIZE_PX,
      // Reading outwards from the ring, on whichever side of ground zero the label sits.
      'text-anchor': ['get', 'anchor'],
      // Half an em away from the point, on the side the text reads (also 'top-right', 'bottom-right').
      'text-offset': ['match', ['get', 'anchor'], ['right', 'top-right', 'bottom-right'], ['literal', [-0.5, 0]], ['literal', [0.5, 0]]],
      'text-allow-overlap': false,
      'text-max-width': RING_LABEL_MAX_WIDTH_EM,
    },
    paint: {
      'text-color': theme === 'dark' ? '#f4efe6' : '#1f2124',
      'text-halo-color': theme === 'dark' ? '#101214' : '#ffffff',
      'text-halo-width': 1.6,
    },
  });
  map.addLayer({
    id: 'aa-cloud-path-label',
    type: 'symbol',
    source: CLOUD_PATH_SOURCE,
    filter: ['==', ['get', 'part'], 'label'],
    layout: {
      'text-field': ['get', 'label'],
      'text-font': LABEL_FONT,
      'text-size': 12.5,
      // At the far end of the band, reading back over it (see inwardAnchor).
      'text-anchor': ['coalesce', ['get', 'anchor'], 'center'],
      'text-max-width': 40,
    },
    paint: {
      'text-color': cloudPathColour(theme),
      'text-halo-color': theme === 'dark' ? '#101214' : '#ffffff',
      'text-halo-width': 1.6,
    },
  });
  addWaterLayers(map, theme, below);
  // The mushroom cloud of the playback, drawn last: it stands over the rings and the labels.
  if (mushroom && !map.getLayer(MUSHROOM_LAYER)) map.addLayer(mushroom);
}

/** The band the radioactive cloud passes over in its first day, and its label. */
const CLOUD_PATH_SOURCE = 'aa-cloud-path';
/** Violet: apart from the fallout's yellow-to-red and the cloud track's blue, on either map. */
const cloudPathColour = (theme: string): string => (theme === 'light' ? '#5b3fa0' : '#c2b2ff');

/** The label of where the wind carries the cloud: drawn above the 3D cloud. */
const CLOUD_LABEL_LAYER = 'aa-cloud-label';

/** The 3D mushroom cloud; made with the map. */
let mushroom: ReturnType<typeof createMushroomLayer> | null = null;

/** During playback the mushroom cloud stands over ground zero as it is at that moment. */
function applyMushroom(map: MapLibreMap): void {
  const frame = blastFrame.value;
  const current = detonation.value;
  const line = timeline.value;
  if (!frame || !current || !line || mode.value === 'accident') {
    mushroom?.show(null);
    return;
  }
  // Layers added after it (water, a restyled map) would draw over the cloud: keep it last,
  // with only the label of where the wind takes it above it, so the label can be read.
  const order = map.getLayersOrder();
  const top = order.slice(-2).join('|');
  if (map.getLayer(MUSHROOM_LAYER) && map.getLayer(CLOUD_LABEL_LAYER) && top !== `${MUSHROOM_LAYER}|${CLOUD_LABEL_LAYER}`) {
    map.moveLayer(MUSHROOM_LAYER);
    map.moveLayer(CLOUD_LABEL_LAYER);
  }
  const towards = (frame.towardsDeg * Math.PI) / 180;
  mushroom?.show({
    at: current.at,
    shape: frame.cloud,
    timeS: frame.timeS,
    finalRadiusM: line.cloudFinal.radiusM,
    theme: settings.value.theme,
    driftM: [frame.driftM * Math.sin(towards), frame.driftM * Math.cos(towards)],
  });
}

function applyTerrain(map: MapLibreMap): void {
  const wanted = settings.value.terrain3d;
  if (wanted && !map.getSource(TERRAIN_SOURCE)) {
    map.addSource(TERRAIN_SOURCE, {
      type: 'raster-dem',
      tiles: [TERRAIN_TILES],
      encoding: 'terrarium',
      tileSize: 256,
      maxzoom: 14,
      attribution: 'Terrain: Mapzen / AWS Terrain Tiles',
    });
  }
  map.setTerrain(wanted ? { source: TERRAIN_SOURCE, exaggeration: 1 } : null);
}

/** Splits buildings into single ones and shows their damage; made with the map. */
let buildingDamage: ReturnType<typeof createBuildingDamage> | null = null;

/** During playback: the buildings the blast front has reached show their damage. */
function applyReach(exact = false): void {
  const frame = blastFrame.value;
  buildingDamage?.setFront(frame ? frame.frontM : null, exact);
}

/** Shows the map's own buildings, or ours with their damage while a detonation is on the map. */
function applyBuildings(map: MapLibreMap): void {
  if (!map.getLayer(BUILDING_LAYER)) return;
  const current = detonation.value;
  const wanted = settings.value.buildings3d;
  buildingDamage?.setResult(current?.at ?? null, buildingBands(current?.result ?? null));
  applyReach();
  const ours = wanted && current !== null && map.getLayer(DAMAGE_LAYER) !== undefined;
  map.setLayoutProperty(BUILDING_LAYER, 'visibility', wanted && !ours ? 'visible' : 'none');
  if (map.getLayer(DAMAGE_LAYER)) map.setLayoutProperty(DAMAGE_LAYER, 'visibility', ours ? 'visible' : 'none');
}

function applyDetonation(map: MapLibreMap, playbackOnly = false): void {
  const current = detonation.value;
  const rings = map.getSource('aa-rings') as GeoJSONSource | undefined;
  const labels = map.getSource('aa-ring-labels') as GeoJSONSource | undefined;
  const fallout = map.getSource('aa-fallout') as GeoJSONSource | undefined;
  const cloud = map.getSource('aa-cloud') as GeoJSONSource | undefined;
  const cloudPath = map.getSource(CLOUD_PATH_SOURCE) as GeoJSONSource | undefined;
  if (!rings || !labels || !fallout || !cloud || !cloudPath) return;
  const frame = blastFrame.value;
  if (playbackOnly && frame) {
    // The rings follow the clock about five times a second. Measured: with the 3D buildings
    // on screen, fifteen updates a second bring the map down to two frames a second.
    const now = performance.now();
    if (now - ringsAppliedAt < 180) return;
    ringsAppliedAt = now;
    applyReach();
  }
  if (!current) {
    rings.setData(EMPTY);
    labels.setData(EMPTY);
    ringLabelData = null;
    fallout.setData(EMPTY);
    cloud.setData(EMPTY);
    cloudPath.setData(EMPTY);
    cloudPathData = null;
    cloudPathKey = -1;
  } else {
    rings.setData(ringFeatures(current.at, current.result, frame));
    // The labels keep to the side away from the wind that carries the cloud (the playback's
    // wind is the fallout model's), so they stay put when the playback starts.
    const wind = current.result.fallout.wind;
    ringLabelData = ringLabelFeatures(
      current.at,
      ringsAt(current.result, frame),
      (ring) => `${t(`effect.${ring.id}.short`)} · ${formatDistance(ring.radiusM)}`,
      wind.speedMs > 0.5 ? wind.towardsDeg : undefined,
    );
    fitRingLabels(map, ringLabelData);
    labels.setData(ringLabelData);
    // During playback the fallout has come down as far as the wind has carried the cloud.
    // At the end the rest of it, which comes down over the following hours, unfolds along
    // the wind until the weakest contour closes. The finished picture shows all of it.
    const plumeEndM = frame ? falloutReachM(current.result) : null;
    let reach = Infinity;
    if (frame) {
      reach = frame.driftM;
      if (frame.unfold > 0 && plumeEndM !== null) {
        const u = frame.unfold;
        reach = u >= 1 ? Infinity : frame.driftM + Math.max(plumeEndM - frame.driftM, 0) * u * u * (3 - 2 * u);
      }
    }
    const key = !frame ? -1 : Number.isFinite(reach) ? Math.round(reach / 5) : -2;
    if (key !== falloutKey || !playbackOnly) {
      falloutKey = key;
      fallout.setData(falloutFeatures(current.at, current.result, reach));
    }
    // The band the cloud passes over grows behind it during playback; at the end it unfolds
    // with the fallout to the whole first day. The finished picture shows all of it.
    const dayM = current.result.fallout.path.firstDayM;
    let pathReach = Infinity;
    if (frame) {
      const u = frame.unfold;
      pathReach = u >= 1 ? Infinity : frame.driftM + Math.max(dayM - frame.driftM, 0) * u * u * (3 - 2 * u);
    }
    const pathKey = !frame ? -1 : Number.isFinite(pathReach) ? Math.round(pathReach / 50) : -2;
    if (pathKey !== cloudPathKey || !playbackOnly) {
      cloudPathKey = pathKey;
      const band = cloudPathFeatures(current.at, current.result, pathReach) as FeatureCollection<Polygon | Point>;
      if (band.features.length > 0 && !Number.isFinite(pathReach)) {
        // In the middle of the band's far end, reading back over the band: the view that frames
        // the band ends close to the edge of the screen there.
        const towards = current.result.fallout.wind.towardsDeg;
        const end = destination(current.at, towards, dayM);
        band.features.push({
          type: 'Feature',
          properties: {
            part: 'label',
            label: t('map.cloudDay', { hours: CLOUD_PATH_HOURS, distance: formatDistance(dayM, 2) }),
            anchor: inwardAnchor(towards - map.getBearing()),
          },
          geometry: { type: 'Point', coordinates: [end.lng, end.lat] },
        });
      }
      cloudPathData = band;
      cloudPath.setData(band);
    }
    if (frame && frame.driftEndM > 1) {
      const label = t('map.cloud', { direction: formatCompass(frame.towardsDeg), speed: formatSpeed(frame.windMs), distance: formatDistance(frame.driftM, 2) });
      const head = Math.max(0.07 * Math.max(frame.driftEndM, current.result.maxRadiusM), 25);
      const track = cloudTrackFeatures(current.at, frame.towardsDeg, frame.driftM, frame.driftEndM, head, label);
      if (frame.unfold >= 1 && plumeEndM !== null) {
        const end = destination(current.at, frame.towardsDeg, plumeEndM);
        track.features.push({
          type: 'Feature',
          properties: { part: 'label', kind: 'end', label: t('map.falloutEnd', { distance: formatDistance(plumeEndM, 2) }) },
          geometry: { type: 'Point', coordinates: [end.lng, end.lat] },
        });
      }
      cloud.setData(track);
    } else {
      cloud.setData(EMPTY);
    }
  }
  if (playbackOnly) applyReach();
  else applyBuildings(map);
  syncLabelScale(map);
}

/**
 * Below these sizes on screen a ring, or the arrow of the cloud's drift, is a dot: its label
 * points at nothing. Measured 12/12/2026 (1.8.5): at the end of the playback the view frames
 * the cloud's first day, hundreds of km, the rings shrink to a pixel at ground zero, and their
 * labels and the drift's ran off the edge of a phone's screen or under the panel.
 */
const MIN_LABELLED_RING_PX = 14;
const MIN_LABELLED_DRIFT_PX = 8;
/** The cloud layer's labels: the drift's ('track') and where the fallout ends ('end'). */
const CLOUD_LABEL_FILTER = ['==', ['get', 'part'], 'label'] as const;
const CLOUD_LABEL_FILTER_NO_TRACK = ['all', CLOUD_LABEL_FILTER, ['!=', ['get', 'kind'], 'track']] as const;

/**
 * Shows the labels of the rings and of the cloud's drift only while those can be seen, and the
 * ring labels only in the detonation simulators (the one place that decides their visibility).
 */
function syncLabelScale(map: MapLibreMap): void {
  const current = detonation.value;
  const frame = blastFrame.value;
  let showRings = true;
  let showDrift = true;
  if (current) {
    const metresPerPx = (40_075_016.686 * Math.cos((current.at.lat * Math.PI) / 180)) / (512 * 2 ** map.getZoom());
    const ringM = Math.max(0, ...ringsAt(current.result, frame).map((r) => r.radiusM));
    showRings = ringM / metresPerPx >= MIN_LABELLED_RING_PX;
    showDrift = !frame || frame.driftM / metresPerPx >= MIN_LABELLED_DRIFT_PX;
  }
  const ringVisibility = mode.value === 'accident' || !showRings ? 'none' : 'visible';
  if (map.getLayer('aa-ring-labels') && (map.getLayoutProperty('aa-ring-labels', 'visibility') ?? 'visible') !== ringVisibility) {
    map.setLayoutProperty('aa-ring-labels', 'visibility', ringVisibility);
  }
  const filter = showDrift ? CLOUD_LABEL_FILTER : CLOUD_LABEL_FILTER_NO_TRACK;
  if (map.getLayer(CLOUD_LABEL_LAYER) && JSON.stringify(map.getFilter(CLOUD_LABEL_LAYER)) !== JSON.stringify(filter)) {
    map.setFilter(CLOUD_LABEL_LAYER, filter as never);
  }
}

/** What the fallout layer holds now: -1 for all of it, otherwise how far downwind (5 m steps). */
/** A wind carries the cloud away: its path is drawn. */
const hasCloudPath = (result: DetonationResult): boolean => result.fallout.wind.speedMs > 0.5 && result.fallout.path.firstDayM > 1;
/** Something unfolds at the end of the playback: the rest of the fallout, or the cloud's path. */
const unfolds = (result: DetonationResult): boolean => falloutReachM(result) !== null || hasCloudPath(result);

let falloutKey = -1;
let cloudPathKey = -1;
let ringsAppliedAt = 0;
/** What the cloud's path layer holds now: kept so that turning the map can move its label. */
let cloudPathData: FeatureCollection<Polygon | Point> | null = null;

/** What the ring labels' layer holds now: kept so that moving the map can turn them to fit. */
let ringLabelData: FeatureCollection<Point> | null = null;

/**
 * Turns each ring label to read the way that keeps its text on screen (see ringLabelAnchor),
 * and hangs it below or above its point near the top or bottom (ringLabelVertical). True if one changed.
 */
function fitRingLabels(map: MapLibreMap, data: FeatureCollection<Point>): boolean {
  const current = detonation.value;
  if (!current) return false;
  const { clientWidth: width, clientHeight: height } = map.getContainer();
  if (!(width > 0) || !(height > 0)) return false;
  // The panel's side of the map (its padding, panelInsets): a label there would be hidden.
  const padding = map.getPadding();
  const left = Math.min(Math.max(padding.left ?? 0, 0), width);
  const top = Math.min(Math.max(padding.top ?? 0, 0), height);
  const bottom = Math.max(height - Math.max(padding.bottom ?? 0, 0), top);
  const centreX = map.project([current.at.lng, current.at.lat]).x;
  let changed = false;
  for (const feature of data.features) {
    const props = feature.properties;
    if (!props) continue;
    const [lng, lat] = feature.geometry.coordinates as [number, number];
    const point = map.project([lng, lat]);
    const text = String(props.label ?? '');
    const side = ringLabelAnchor(point.x, centreX, text, width, left);
    const vertical = ringLabelVertical(point.y, text, top, bottom);
    const anchor = vertical ? `${vertical}-${side}` : side;
    if (props.anchor !== anchor) {
      props.anchor = anchor;
      changed = true;
    }
  }
  return changed;
}

/** After the map has moved, zoomed or turned, the ring labels that would run off the screen read the other way. */
function syncRingLabels(map: MapLibreMap): void {
  if (!ringLabelData || !fitRingLabels(map, ringLabelData)) return;
  (map.getSource('aa-ring-labels') as GeoJSONSource | undefined)?.setData(ringLabelData);
}

/** Once the map has turned, the label at the end of the cloud's path reads back over the band again. */
function syncCloudPathLabel(map: MapLibreMap): void {
  const current = detonation.value;
  const label = cloudPathData?.features.find((f) => f.properties?.part === 'label');
  if (!current || !cloudPathData || !label?.properties) return;
  const anchor = inwardAnchor(current.result.fallout.wind.towardsDeg - map.getBearing());
  if (label.properties.anchor === anchor) return;
  label.properties.anchor = anchor;
  (map.getSource(CLOUD_PATH_SOURCE) as GeoJSONSource | undefined)?.setData(cloudPathData);
}

const firstYear = (dose: PointDose): number => dose.firstYearSv;
const thyroid = (dose: PointDose): number => dose.thyroidSv;

/** Draws the plume of the current accident run and shows only the layers of the simulator in front. */
function applyAccident(map: MapLibreMap): void {
  const plume = map.getSource('aa-plume') as GeoJSONSource | undefined;
  const iodine = map.getSource('aa-iodine') as GeoJSONSource | undefined;
  if (!plume || !iodine) return;
  const inAccident = mode.value === 'accident';
  const run = accidentRun.value;
  if (run && inAccident) {
    const release = run.result.release;
    plume.setData(
      plumeFeatures(
        run.at,
        run.towardsDeg,
        PLUME_LEVELS_SV,
        (level) => distanceToDose(release, firstYear, level),
        (level, downwindM) => halfWidthAt(release, firstYear, level, downwindM),
      ),
    );
    iodine.setData(
      plumeFeatures(
        run.at,
        run.towardsDeg,
        [IAEA_CRITERIA.thyroidSv],
        () => run.result.iodineRangeM,
        (level, downwindM) => halfWidthAt(release, thyroid, level, downwindM),
      ),
    );
  } else {
    plume.setData(EMPTY);
    iodine.setData(EMPTY);
  }
  // Each simulator shows its own shapes.
  const detonationLayers = [
    'aa-cloud-path-fill',
    'aa-cloud-path-line',
    'aa-cloud-path-label',
    'aa-fallout-fill',
    'aa-fallout-line',
    'aa-rings-fill',
    'aa-rings-casing',
    'aa-rings-line',
    'aa-rings-line-thermal',
    'aa-rings-line-radiation',
    'aa-rings-line-front-edge',
    'aa-rings-line-front',
    'aa-cloud-ahead',
    'aa-cloud-done',
    'aa-cloud-head',
    CLOUD_LABEL_LAYER,
  ];
  for (const id of detonationLayers) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', inAccident ? 'none' : 'visible');
  for (const id of ['aa-plume-fill', 'aa-plume-line', 'aa-iodine-line']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', inAccident ? 'visible' : 'none');
  // The ring labels also hide when the rings are too small to see.
  syncLabelScale(map);
}

/** Read-out for a point in the accident simulator: the dose there. */
function accidentProbeRows(point: LngLat): Array<[string, string]> {
  const run = accidentRun.value;
  if (!run) return [];
  const towards = (run.towardsDeg * Math.PI) / 180;
  const north = ((point.lat - run.at.lat) * Math.PI) / 180;
  const east = (((point.lng - run.at.lng) * Math.PI) / 180) * Math.cos((run.at.lat * Math.PI) / 180);
  const R = 6371008.8;
  const x = (east * Math.sin(towards) + north * Math.cos(towards)) * R;
  const y = (-east * Math.cos(towards) + north * Math.sin(towards)) * R;
  const rows: Array<[string, string]> = [[t('probe.distance'), formatDistance(distanceM(run.at, point))]];
  if (!(x > 0)) {
    rows.push([t('accident.dose1y'), t('accident.upwind')]);
    return rows;
  }
  // The distances the panel gives stop at MAX_RANGE_M downwind (its table stops sooner, at 100 km).
  if (x > MAX_RANGE_M) {
    rows.push([t('accident.dose1y'), t('accident.notComputed', { distance: formatDistance(MAX_RANGE_M) })]);
    return rows;
  }
  const dose = doseAt(run.result.release, x, y);
  rows.push([t('accident.dose7d'), formatEffectiveDose(dose.first7dSv)]);
  rows.push([t('accident.dose1y'), formatEffectiveDose(dose.firstYearSv)]);
  if (dose.thyroidSv > 0) rows.push([t('accident.thyroid'), formatEffectiveDose(dose.thyroidSv)]);
  const caesium = dose.depositionBqM2['Cs-137'];
  if (caesium) rows.push(['Cs-137', `${formatActivity(caesium)}/m²`]);
  rows.push([t('accident.arrival'), formatSeconds(dose.arrivalS)]);
  return rows;
}

/** Text of the read-out for a point: what the detonation does there. */
function probeHtml(point: LngLat): string {
  const inAccident = mode.value === 'accident';
  const current = inAccident ? null : detonation.value;
  const rows: Array<[string, string]> = [[t('probe.position'), formatLatLon(point.lat, point.lng)]];
  if (inAccident) rows.push(...accidentProbeRows(point));
  if (current) {
    const range = distanceM(current.at, point);
    const e = current.result.effects;
    rows.push([t('probe.distance'), formatDistance(range)]);
    rows.push([t('quantity.overpressure'), formatPressure(e.overpressurePsi(range))]);
    rows.push([t('quantity.radiantExposure'), formatExposure(e.radiantExposure(range))]);
    const low = e.initialDose(range, false);
    const high = e.initialDose(range, true);
    rows.push([t('quantity.dose'), high / Math.max(low, 1e-12) > 1.05 ? formatRange(low, high, formatDose) : formatDose(low)]);
    const model = current.result.fallout.model;
    if (model) {
      // Position of the point in wind coordinates.
      const towards = (current.result.fallout.wind.towardsDeg * Math.PI) / 180;
      const north = ((point.lat - current.at.lat) * Math.PI) / 180;
      const east = (((point.lng - current.at.lng) * Math.PI) / 180) * Math.cos((current.at.lat * Math.PI) / 180);
      const R = 6371008.8;
      const x = (east * Math.sin(towards) + north * Math.cos(towards)) * R;
      const y = (-east * Math.cos(towards) + north * Math.sin(towards)) * R;
      const rate = model.doseRateH1(x, y);
      if (rate >= 0.01) {
        const arrival = model.arrivalTimeH(x);
        rows.push([t('probe.falloutRate'), formatDoseRate(rate)]);
        rows.push([t('probe.falloutDose48'), formatDose(accumulatedDose(rate, arrival, arrival + 48))]);
      }
    }
  }
  const escape = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  return (
    `<div class="probe"><div class="probe-title">${escape(t('probe.title'))}</div><dl>` +
    rows.map(([k, v]) => `<dt>${escape(k)}</dt><dd>${escape(v)}</dd>`).join('') +
    '</dl>' +
    (current ? `<button type="button" class="btn btn-secondary probe-closeup" data-closeup data-testid="probe-closeup">${escape(t('closeup.open'))}</button>` : '') +
    '</div>'
  );
}

/** The part of the map under the panel, for the map's size and the panel as they are now. */
function currentInsets(element: HTMLElement): Insets {
  return panelInsets(panelOpen.value, window.innerWidth >= WIDE_LAYOUT, element.clientHeight);
}

/** Creates the MapLibre map, opening on the whole planet. Throws when the device has no WebGL 2. */
function createMap(element: HTMLElement): MapLibreMap {
  registerOfflineProtocol();
  const insets = currentInsets(element);
  const map = new maplibregl.Map({
    container: element,
    center: START_CENTER,
    zoom: globeFitZoom(element.clientWidth, element.clientHeight, insets, START_CENTER[1]),
    maxPitch: 78,
    attributionControl: { compact: true },
  });
  map.setPadding(insets);
  return map;
}

export function MapView() {
  const container = useRef<HTMLDivElement>(null);
  const flashElement = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = container.current;
    if (!element) return;

    const s = settings.value;
    let appliedStyleKey = `${s.mapSource}|${s.theme}|${s.mapStyleUrl}|${s.mapSource === 'openfreemap' ? '' : s.language}`;
    let endLoading: (() => void) | null = beginBusy('busy.map');
    const finishLoading = (): void => {
      endLoading?.();
      endLoading = null;
    };

    const applyStyle = (): void => {
      const v = settings.value;
      // Areas stored before 1.8.5 get the style of the other theme too (quiet when offline). Only
      // with the detailed map in use: with the built-in map the app makes no network request.
      if (v.mapSource === 'openfreemap' && !v.mapStyleUrl) void completeStoredAreas();
      map.setStyle(styleFor(v.mapSource, v.theme, v.language, v.mapStyleUrl), {
        transformStyle: (_previous, next) => tuneStyle(next, v.mapSource, v.theme, v.mapStyleUrl),
      });
    };

    let map: MapLibreMap;
    try {
      map = createMap(element);
    } catch (error) {
      // No WebGL 2: the rest of the app still works, so say what is wrong instead of a blank area.
      console.error('map could not start', error);
      finishLoading();
      mapFailed.value = true;
      return;
    }
    mapFailed.value = false;
    mapHandle.map = map;
    // Slow frames (no graphics card): the playback waits until the map has drawn a tick, data of
    // the layers included, before it leaves its pause (state/blastPlayback, lib/pacing). Drawn =
    // the map is idle, or it has drawn twice since (the new data of a layer comes in the second
    // drawing; a map that never goes idle, such as the animated water of a dam failure, still
    // moves on), or a safety time has passed.
    setWhenDrawn((done) => {
      let called = false;
      let drawings = 0;
      const once = (): void => {
        if (called) return;
        called = true;
        clearTimeout(safety);
        map.off('idle', once);
        map.off('render', counted);
        done();
      };
      const counted = (): void => {
        drawings += 1;
        if (drawings >= 2) once();
      };
      const safety = setTimeout(once, 5000);
      map.once('idle', once);
      map.on('render', counted);
      map.triggerRepaint();
    });
    // For diagnosis from the developer tools: __atomicAtlas.map is the MapLibre map.
    (globalThis as { __atomicAtlas?: unknown }).__atomicAtlas = mapHandle;
    applyStyle();

    // The opening view stays fitted to the free part of the map (window resized or turned,
    // panel opened or closed) until something else moves the camera.
    let atStart = true;
    map.on('movestart', (event) => {
      if (!(event as { startView?: boolean }).startView) atStart = false;
    });
    /**
     * Brings a detonation into view: its rings and where the wind will have carried the
     * cloud by the end of the playback (up to three times the largest ring, so small yields
     * stay readable), and all of the fallout when asked.
     */
    const fitDetonation = (current: NonNullable<typeof detonation.value>, withFallout: boolean, durationMs: number): void => {
      const wide = window.innerWidth >= WIDE_LAYOUT;
      const line = timeline.value;
      const drift = line ? Math.min(line.driftAtM(line.durationS), 3 * current.result.maxRadiusM) : 0;
      const extra = drift > 0 && line ? [destination(current.at, line.wind.towardsDeg, drift)] : [];
      // With all of the fallout, the whole first day of the cloud's path too.
      const path = current.result.fallout.path;
      if (withFallout && hasCloudPath(current.result)) extra.push(destination(current.at, current.result.fallout.wind.towardsDeg, path.firstDayM + path.halfWidthM(path.firstDayM)));
      const bounds = resultBounds(current.at, current.result, withFallout, extra);
      map.fitBounds(
        [
          [bounds[0], bounds[1]],
          [bounds[2], bounds[3]],
        ],
        {
          // The map already keeps clear of the panel (its own padding); this is the margin around the rings.
          padding: wide ? { top: 70, bottom: 70, left: 50, right: 90 } : { top: 60, bottom: 20, left: 30, right: 30 },
          duration: settings.value.reduceMotion ? 0 : durationMs,
          maxZoom: 16,
        },
      );
    };
    let unfoldFramed = false;

    const frame = (duration: number): void => {
      const insets = currentInsets(element);
      const now = map.getPadding();
      const samePadding = now.top === insets.top && now.right === insets.right && now.bottom === insets.bottom && now.left === insets.left;
      if (atStart) {
        const zoom = globeFitZoom(element.clientWidth, element.clientHeight, insets, map.getCenter().lat);
        if (samePadding && Math.abs(zoom - map.getZoom()) < 0.01) return;
        map.easeTo({ padding: insets, zoom, duration }, { startView: true });
      } else if (!samePadding) {
        map.easeTo({ padding: insets, duration });
      }
    };

    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true, showCompass: true, showZoom: true }), 'top-right');

    // A button to tilt the view, for people who do not know the ctrl-drag or two-finger gesture.
    const tiltButton = document.createElement('button');
    tiltButton.type = 'button';
    tiltButton.className = 'tilt-btn';
    tiltButton.dataset.testid = 'tilt';
    const tiltHolder = document.createElement('div');
    tiltHolder.className = 'maplibregl-ctrl maplibregl-ctrl-group';
    tiltHolder.appendChild(tiltButton);
    const syncTilt = (): void => {
      const tilted = map.getPitch() > 5;
      tiltButton.textContent = tilted ? '2D' : '3D';
      tiltButton.title = t(tilted ? 'map.flat' : 'map.tilt');
      tiltButton.setAttribute('aria-label', tiltButton.title);
    };
    tiltButton.addEventListener('click', () => {
      const tilted = map.getPitch() > 5;
      map.easeTo({ pitch: tilted ? 0 : 58, bearing: tilted ? 0 : map.getBearing(), duration: settings.value.reduceMotion ? 0 : 700 });
    });
    map.on('pitchend', syncTilt);
    map.on('rotateend', () => syncCloudPathLabel(map));
    map.on('moveend', () => syncRingLabels(map));
    map.on('resize', () => syncRingLabels(map));
    map.on('zoom', () => syncLabelScale(map));
    map.addControl({ onAdd: () => tiltHolder, onRemove: () => tiltHolder.remove() }, 'top-right');
    let scale = new maplibregl.ScaleControl({ unit: s.distance === 'mi' ? 'imperial' : 'metric', maxWidth: 140 });
    map.addControl(scale, 'bottom-right');

    const markerElement = document.createElement('div');
    markerElement.className = 'gz-marker';
    markerElement.setAttribute('role', 'img');
    const marker: Marker = new maplibregl.Marker({ element: markerElement, draggable: true });
    let popup: Popup | null = null;

    let styleReady = false;
    map.on('style.load', () => {
      styleReady = true;
      try {
        map.setProjection({ type: 'globe' });
        map.setSky(skyFor(settings.value.theme) as never);
      } catch {
        // Older WebViews without the features the globe needs fall back to the flat map.
      }
      addOverlays(map);
      applyTerrain(map);
      applyDetonation(map);
      applyAccident(map);
      applyWater(map);
    });
    buildingDamage = createBuildingDamage(map);
    mushroom = createMushroomLayer(smallDevice() ? 40 : 72);
    ensureSites();
    ensureDams();
    map.on('idle', finishLoading);
    // Buildings that came in with new tiles are taken over when the map comes to rest.
    map.on('idle', () => {
      // Not during playback: looking through the tiles takes a tenth of a second.
      if (!blastPlaying.value) buildingDamage?.collect();
    });
    // Online styles sometimes name an icon their sprite does not have; an empty image
    // stands in for it, so the rest of the layer still draws.
    map.on('styleimagemissing', (event) => {
      if (!map.hasImage(event.id)) map.addImage(event.id, { width: 1, height: 1, data: new Uint8Array(4) });
    });
    map.on('error', (event) => {
      // A failed tile or font must not leave the working indicator up.
      console.warn('map:', event.error?.message ?? event);
      finishLoading();
    });

    map.on('click', (event) => {
      popup?.remove();
      if (mode.value === 'accident') accidentSite.value = normalise(event.lngLat);
      else groundZero.value = normalise(event.lngLat);
    });
    /**
     * Moves the map, when needed, so the whole read-out shows clear of the panel (readOut.ts).
     * MapLibre may set the card on another side of its point once the map has moved, so it is
     * looked at again when the move ends. A move already under way (a framing, the panel
     * sliding, a drag) is not cut short: the card waits for it to end.
     */
    const showReadOut = (card: Popup, tries: number): void => {
      requestAnimationFrame(() => {
        const cardElement = card.getElement();
        if (!card.isOpen() || !cardElement) return;
        if (map.isMoving()) {
          map.once('moveend', () => showReadOut(card, tries));
          return;
        }
        const cover = document.querySelector<HTMLElement>(panelOpen.value ? '[data-testid="panel"]' : '[data-testid="panel-peek"]');
        const area = freeMapArea(element.getBoundingClientRect(), cover?.getBoundingClientRect() ?? null);
        if (area.right <= area.left || area.bottom <= area.top) return;
        // Taller than the free part (a phone held sideways): the card's text scrolls, and its
        // close button, which sits over the corner of the card, stays where it is.
        const body = cardElement.querySelector<HTMLElement>('.probe');
        const height = cardElement.getBoundingClientRect().height;
        if (body && height > area.bottom - area.top) {
          body.style.maxHeight = `${Math.max(120, area.bottom - area.top - (height - body.getBoundingClientRect().height))}px`;
          body.style.overflowY = 'auto';
        }
        const [dx, dy] = keepInView(cardElement.getBoundingClientRect(), area);
        if (dx === 0 && dy === 0) return;
        if (tries > 1) map.once('moveend', () => showReadOut(card, tries - 1));
        // panBy moves the view; the map's contents, and the card with them, go the other way.
        map.panBy([-dx, -dy], { duration: settings.value.reduceMotion ? 0 : 250 });
      });
    };
    map.on('contextmenu', (event) => {
      const point = normalise(event.lngLat);
      popup?.remove();
      // The map's padding is where the panel is: MapLibre then opens the card on the side away from it.
      // No wider than the map leaves room for, so its close button is never cut on a 320 px phone.
      const maxWidth = `${Math.max(200, Math.min(320, element.clientWidth - 2 * READ_OUT_MARGIN))}px`;
      popup = new maplibregl.Popup({
        closeButton: true,
        maxWidth,
        className: 'probe-popup',
        padding: map.getPadding(),
        // MapLibre would focus the card's first button with a plain focus(), and a card that
        // opens partly outside the map would then scroll the map's own box (it hides overflow).
        focusAfterOpen: false,
      })
        .setLngLat(event.lngLat)
        .setHTML(probeHtml(point))
        .addTo(map);
      popup.getElement()?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
      showReadOut(popup, 2);
      // The read-out can open the close view for this point.
      const current = detonation.value;
      popup
        .getElement()
        ?.querySelector('[data-closeup]')
        ?.addEventListener('click', () => {
          if (current) closeupRange.value = Math.max(50, distanceM(current.at, point));
          popup?.remove();
        });
    });
    // Escape closes the read-out, as it closes the windows.
    const closeReadOut = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && popup?.isOpen()) popup.remove();
    };
    window.addEventListener('keydown', closeReadOut);
    marker.on('dragend', () => {
      if (mode.value === 'accident') accidentSite.value = normalise(marker.getLngLat());
      else groundZero.value = normalise(marker.getLngLat());
    });

    /** The simulator in front the last time the map looked, to tell where a change came from. */
    let shownMode = untracked(() => mode.value);
    /** The accident simulator framed its plume since it last came to the front (see framing.ts). */
    let plumeMovedView = false;
    /** A detonation's result came in while another simulator was in front, so it was not framed. */
    let detonationUnframed = false;
    const disposers = [
      // Water: wave rings, flooded land, the way of the water from a failed dam.
      effect(() => {
        void water.value;
        void damFlood.value;
        void mode.value;
        void settings.value.language;
        void settings.value.distance;
        if (styleReady) untracked(() => applyWater(map));
      }),
      // When the way of the water from a dam is known, show all of it.
      effect(() => {
        const f = damFlood.value;
        if (!f || f.state !== 'ready' || f.path.length < 2) return;
        const lngs = f.path.map((p) => p.lng);
        const lats = f.path.map((p) => p.lat);
        untracked(() =>
          map.fitBounds(
            [
              [Math.min(...lngs), Math.min(...lats)],
              [Math.max(...lngs), Math.max(...lats)],
            ],
            { padding: 80, duration: settings.value.reduceMotion ? 0 : 900, maxZoom: 13 },
          ),
        );
      }),
      // Ground zero marker follows the state.
      effect(() => {
        // One marker: ground zero, or the place of the release in the accident simulator.
        const inAccident = mode.value === 'accident';
        const at = inAccident ? accidentSite.value : groundZero.value;
        markerElement.title = t(inAccident ? 'accident.place' : 'map.groundZero');
        markerElement.classList.toggle('is-release', inAccident);
        syncTilt();
        if (at) marker.setLngLat([at.lng, at.lat]).addTo(map);
        else marker.remove();
      }),
      // The accident simulator: its plume, and which simulator's shapes are on the map.
      effect(() => {
        const run = accidentRun.value;
        const inAccident = mode.value === 'accident';
        // The shapes need the style (it draws them itself when it loads); the view does not,
        // so a run put back at start-up (state/session) is framed before the style is in.
        if (styleReady) untracked(() => applyAccident(map));
        if (!run || !inAccident) return;
        const reach = Math.max(distanceToDose(run.result.release, firstYear, PLUME_LEVELS_SV[PLUME_LEVELS_SV.length - 1]!), 3000);
        const tip = destination(run.at, run.towardsDeg, reach);
        const side = reach * 0.35;
        const corners = [run.at, tip, destination(tip, run.towardsDeg + 90, side), destination(tip, run.towardsDeg - 90, side), destination(run.at, run.towardsDeg + 90, side), destination(run.at, run.towardsDeg - 90, side)];
        const lngs = corners.map((c) => c.lng);
        const lats = corners.map((c) => c.lat);
        plumeMovedView = true;
        map.fitBounds(
          [
            [Math.min(...lngs), Math.min(...lats)],
            [Math.max(...lngs), Math.max(...lats)],
          ],
          { padding: 60, duration: settings.value.reduceMotion ? 0 : 1400, maxZoom: 13 },
        );
      }),
      // Style follows the settings.
      effect(() => {
        const v = settings.value;
        const key = `${v.mapSource}|${v.theme}|${v.mapStyleUrl}|${v.mapSource === 'openfreemap' ? '' : v.language}`;
        if (key === appliedStyleKey) return;
        appliedStyleKey = key;
        styleReady = false;
        endLoading ??= beginBusy('busy.map');
        applyStyle();
      }),
      // The panel covers the left of the map on wide windows and its bottom on narrow ones:
      // keep the view centred in what is left.
      effect(() => {
        void panelOpen.value;
        untracked(() => frame(settings.value.reduceMotion ? 0 : 300));
      }),
      // Overlays follow the result, the language and the units.
      effect(() => {
        void detonation.value;
        void settings.value.language;
        void settings.value.distance;
        void settings.value.buildings3d;
        // Not tied to the playback clock: that has its own, lighter update below.
        if (styleReady) untracked(() => applyDetonation(map));
      }),
      // Infrastructure: the data arrives a moment after the map; the setting shows or hides it.
      effect(() => {
        const list = [
          ...sites.value,
          ...dams.value.map((dam) => ({ kind: 'dam', detail: 'dam', name: dam.name, lng: dam.lng, lat: dam.lat, major: dam.volumeM3 >= 1e9 })),
        ];
        const visibility = settings.value.infrastructure ? 'visible' : 'none';
        if (!styleReady) return;
        (map.getSource('aa-sites') as GeoJSONSource | undefined)?.setData(siteFeatures(list));
        for (const id of ['aa-sites', 'aa-sites-labels']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', visibility);
      }),
      // Playback: the picture follows the clock.
      effect(() => {
        const frame = blastFrame.value;
        void mode.value;
        void settings.value.theme;
        if (!styleReady) return;
        untracked(() => applyMushroom(map));
        applyDetonation(map, true);
        if (!frame) applyReach();
      }),
      // Play was pressed: once the buildings stand again as before the burst, the clock may start.
      effect(() => {
        if (!blastPreparing.value) return;
        // The buildings stand again at once; one frame is enough for the map to show it.
        requestAnimationFrame(() => blastPrepared());
      }),
      // When the clock stops (pause, end, a jump on the slider) the moment it stopped at is drawn exactly.
      effect(() => {
        if (blastPlaying.value || !styleReady) return;
        void blastClock.value;
        ringsAppliedAt = 0;
        applyDetonation(map, true);
        applyReach(true);
      }),
      effect(() => {
        const count = flashCount.value;
        const flash = flashElement.current;
        if (!flash || count === 0 || settings.value.reduceMotion) return;
        flash.classList.remove('is-on');
        void flash.offsetWidth;
        flash.classList.add('is-on');
      }),
      effect(() => {
        void settings.value.terrain3d;
        if (styleReady) applyTerrain(map);
      }),
      effect(() => {
        const unit = settings.value.distance === 'mi' ? 'imperial' : 'metric';
        map.removeControl(scale);
        scale = new maplibregl.ScaleControl({ unit, maxWidth: 140 });
        map.addControl(scale, 'bottom-right');
      }),
      // A new detonation brings everything it draws into view, in the detonation simulator only:
      // a result put back at start-up (state/session) while the accident simulator is in front
      // must not pull the view away from the plume; it is framed when the detonation simulator
      // comes to the front (framing.ts). Every other way to a result opens it first.
      effect(() => {
        const current = detonation.value;
        if (!current) return;
        popup?.remove();
        if (untracked(() => mode.value) !== 'detonation') {
          detonationUnframed = true;
          return;
        }
        detonationUnframed = false;
        untracked(() => fitDetonation(current, false, 1600));
      }),
      // Coming back from the accident simulator, whose plume took the view: the detonation
      // comes back into view, as the plume does when the accident simulator comes to the front.
      effect(() => {
        const now = mode.value;
        const before = shownMode;
        shownMode = now;
        const current = untracked(() => detonation.value);
        const moved = plumeMovedView;
        const unframed = detonationUnframed;
        if (before === 'accident') plumeMovedView = false;
        if (now === 'detonation') detonationUnframed = false;
        if (current && framesDetonationOnSwitch(before, now, moved, unframed)) untracked(() => fitDetonation(current, false, 1600));
      }),
      // At the end of the playback the rest of the fallout unfolds: the view widens with it,
      // and narrows back to the rings when the playback goes back in time.
      effect(() => {
        const share = falloutUnfold.value;
        const current = untracked(() => detonation.value);
        if (!current) return;
        if (share > 0 && !unfoldFramed) {
          unfoldFramed = true;
          if (unfolds(current.result)) untracked(() => fitDetonation(current, true, 4000));
        } else if (share === 0 && unfoldFramed) {
          unfoldFramed = false;
          if (untracked(() => blastActive.value) && unfolds(current.result)) untracked(() => fitDetonation(current, false, 900));
        }
      }),
    ];

    const resize = new ResizeObserver(() => {
      map.resize();
      frame(0);
    });
    resize.observe(element);

    return () => {
      resize.disconnect();
      disposers.forEach((dispose) => dispose());
      finishLoading();
      window.removeEventListener('keydown', closeReadOut);
      popup?.remove();
      marker.remove();
      map.remove();
      if (mapHandle.map === map) {
        mapHandle.map = null;
        setWhenDrawn((done) => done());
      }
    };
  }, []);

  // MapLibre sets its own positioning on the element it is given, so it gets an inner one.
  return (
    <div class="map" data-testid="map">
      <div class="map-canvas" ref={container} />
      <div class="map-flash" ref={flashElement} aria-hidden="true" />
      {mapFailed.value ? (
        <div class="map-failed" role="alert" data-testid="map-failed">
          <strong>{t('map.failed.title')}</strong>
          <p>{t('map.failed.text')}</p>
        </div>
      ) : null}
    </div>
  );
}
