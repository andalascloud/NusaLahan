import * as maplibregl from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import type { CustomLayer, LngLatPoint } from '../types/domain';
import { ensureClosedRing } from './formatters';

let workerConfigured = false;
export function ensureMaplibreWorker() {
  if (!workerConfigured) {
    maplibregl.setWorkerUrl(maplibreWorkerUrl);
    workerConfigured = true;
  }
}

export type LocalBasemapMode = 'osm_bright' | 'minimal';

export interface SimpleGeoJsonFeature {
  type: 'Feature';
  id?: string;
  properties: Record<string, string | number | boolean>;
  geometry:
    | { type: 'Point'; coordinates: [number, number] }
    | { type: 'LineString'; coordinates: [number, number][] }
    | { type: 'Polygon'; coordinates: [number, number][][] };
}

export interface SimpleGeoJsonCollection {
  type: 'FeatureCollection';
  features: SimpleGeoJsonFeature[];
}

export function buildLocalBaseStyle(mode: LocalBasemapMode): maplibregl.StyleSpecification {
  const isBright = mode === 'osm_bright';
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return {
    version: 8,
    glyphs: `${origin}/fonts/{fontstack}/{range}.pbf`,
    sources: {
      'base-indonesia-land': {
        type: 'geojson',
        data: `${origin}/data/indonesia-land.geojson`,
      },
    },
    layers: [
      {
        id: 'bg-canvas',
        type: 'background',
        paint: {
          'background-color': isBright ? '#AAD3DF' : '#DCEBF2',
        },
      },
      {
        id: 'base-neighbor-land',
        type: 'fill',
        source: 'base-indonesia-land',
        filter: ['==', ['get', 'isIndonesia'], false],
        paint: {
          'fill-color': isBright ? '#E8E4DC' : '#EAEEE9',
        },
      },
      {
        id: 'base-neighbor-coast',
        type: 'line',
        source: 'base-indonesia-land',
        filter: ['==', ['get', 'isIndonesia'], false],
        paint: {
          'line-color': isBright ? '#85BACB' : '#94B3C2',
          'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.5, 8, 0.9, 12, 1.3],
          'line-opacity': 0.7,
        },
      },
      {
        id: 'base-indonesia-coast-halo',
        type: 'line',
        source: 'base-indonesia-land',
        filter: ['==', ['get', 'isIndonesia'], true],
        layout: { 'line-join': 'round' },
        paint: {
          'line-color': isBright ? '#84BED0' : '#9DC0CF',
          'line-width': ['interpolate', ['linear'], ['zoom'], 4, 1.6, 7, 2.8, 11, 4.2, 15, 5.5],
          'line-opacity': 0.45,
        },
      },
      {
        id: 'base-indonesia-land-fill',
        type: 'fill',
        source: 'base-indonesia-land',
        filter: ['==', ['get', 'isIndonesia'], true],
        paint: {
          'fill-color': isBright ? '#F2EFE9' : '#F4F6F3',
        },
      },
      {
        id: 'base-indonesia-coast-line',
        type: 'line',
        source: 'base-indonesia-land',
        filter: ['==', ['get', 'isIndonesia'], true],
        layout: { 'line-join': 'round' },
        paint: {
          'line-color': isBright ? '#5E9EB3' : '#64748B',
          'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.7, 7, 1.0, 11, 1.4, 15, 1.8],
          'line-opacity': isBright ? 0.9 : 0.75,
        },
      },
    ],
  };
}

export function buildArchitecturalGrid(lng: number, lat: number): SimpleGeoJsonCollection {
  const features: SimpleGeoJsonFeature[] = [];
  const step = 0.00025; // ~27m architectural masterplan grid
  const span = 18;
  for (let i = -span; i <= span; i += 1) {
    features.push({
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'LineString',
        coordinates: [
          [lng - span * step, lat + i * step],
          [lng + span * step, lat + i * step],
        ],
      },
    });
    features.push({
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'LineString',
        coordinates: [
          [lng + i * step, lat - span * step],
          [lng + i * step, lat + span * step],
        ],
      },
    });
  }
  return { type: 'FeatureCollection', features };
}

export function buildDraftGeoJson(points: LngLatPoint[]): SimpleGeoJsonCollection {
  if (points.length === 0) return { type: 'FeatureCollection', features: [] };
  if (points.length === 1) {
    return {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {},
          geometry: { type: 'Point', coordinates: [points[0].lng, points[0].lat] },
        },
      ],
    };
  }
  if (points.length === 2) {
    return {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'LineString',
            coordinates: points.map((p) => [p.lng, p.lat]),
          },
        },
      ],
    };
  }
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'Polygon',
          coordinates: [ensureClosedRing(points)],
        },
      },
    ],
  };
}

export function renderOsmBrightLayer(
  map: maplibregl.Map,
  layer: CustomLayer,
  isOsmBright: boolean,
) {
  if (!layer.visible || !layer.features?.length) return;
  const srcId = `clayer-src-${layer.id}`;
  const features: SimpleGeoJsonFeature[] = [];

  for (const f of layer.features) {
    if (!f.coords?.length) continue;
    if (f.geometryType === 'Polygon' && f.coords.length >= 3) {
      features.push({
        type: 'Feature',
        properties: { name: f.name ?? '', kind: f.kind ?? '' },
        geometry: { type: 'Polygon', coordinates: [ensureClosedRing(f.coords)] },
      });
    } else if (f.geometryType === 'LineString' && f.coords.length >= 2) {
      features.push({
        type: 'Feature',
        properties: { name: f.name ?? '', kind: f.kind ?? '' },
        geometry: { type: 'LineString', coordinates: f.coords.map((p) => [p.lng, p.lat]) },
      });
    } else if (f.geometryType === 'Point') {
      features.push({
        type: 'Feature',
        properties: { name: f.name ?? '', kind: f.kind ?? '' },
        geometry: { type: 'Point', coordinates: [f.coords[0].lng, f.coords[0].lat] },
      });
    }
  }
  if (!features.length) return;

  map.addSource(srcId, {
    type: 'geojson',
    data: { type: 'FeatureCollection', features },
  });

  const opacityScale = layer.fillOpacity;

  if (layer.category === 'landuse') {
    if (isOsmBright) {
      map.addLayer({
        id: `clayer-fill-${layer.id}`,
        type: 'fill',
        source: srcId,
        filter: ['==', ['geometry-type'], 'Polygon'],
        paint: {
          'fill-color': [
            'match',
            ['get', 'kind'],
            'residential',
            '#ECE8DF',
            'park',
            '#CFE6BC',
            'forest',
            '#C1DDA7',
            'wood',
            '#C1DDA7',
            'garden',
            '#CFE6BC',
            'grass',
            '#D4E8C2',
            'meadow',
            '#D8EBC6',
            'pitch',
            '#C9E4BE',
            'playground',
            '#DCECC9',
            'scrub',
            '#D5E4C8',
            'farmland',
            '#E5EBD6',
            'commercial',
            '#F2E6E2',
            'retail',
            '#F2E6E2',
            'industrial',
            '#E6E3E8',
            'cemetery',
            '#D6DFCC',
            layer.color || '#DCE7CE',
          ],
          'fill-opacity': Math.min(0.9, opacityScale),
        },
      });
      map.addLayer({
        id: `clayer-line-${layer.id}`,
        type: 'line',
        source: srcId,
        minzoom: 13,
        filter: ['==', ['geometry-type'], 'Polygon'],
        paint: {
          'line-color': [
            'match',
            ['get', 'kind'],
            'residential',
            '#E0DAD0',
            'park',
            '#B3D29B',
            'forest',
            '#A6C88C',
            'wood',
            '#A6C88C',
            '#CDD8C2',
          ],
          'line-width': ['interpolate', ['linear'], ['zoom'], 13, 0.4, 16, 0.8, 19, 1.2],
          'line-opacity': Math.min(0.8, opacityScale),
        },
      });
    } else {
      map.addLayer({
        id: `clayer-fill-${layer.id}`,
        type: 'fill',
        source: srcId,
        filter: ['==', ['geometry-type'], 'Polygon'],
        paint: {
          'fill-color': layer.color,
          'fill-opacity': Math.min(0.42, opacityScale * 0.48),
        },
      });
      map.addLayer({
        id: `clayer-line-${layer.id}`,
        type: 'line',
        source: srcId,
        minzoom: 13,
        filter: ['==', ['geometry-type'], 'Polygon'],
        paint: {
          'line-color': '#94B082',
          'line-width': ['interpolate', ['linear'], ['zoom'], 13, 0.4, 17, 0.9],
          'line-opacity': opacityScale * 0.65,
        },
      });
    }
    return;
  }

  if (layer.category === 'water') {
    const waterColor = isOsmBright ? '#AAD3DF' : layer.color || '#7DD3FC';
    const waterStroke = isOsmBright ? '#85BACB' : '#0284C7';
    map.addLayer({
      id: `clayer-fill-${layer.id}`,
      type: 'fill',
      source: srcId,
      filter: ['==', ['geometry-type'], 'Polygon'],
      paint: { 'fill-color': waterColor, 'fill-opacity': opacityScale },
    });
    map.addLayer({
      id: `clayer-line-poly-${layer.id}`,
      type: 'line',
      source: srcId,
      filter: ['==', ['geometry-type'], 'Polygon'],
      paint: {
        'line-color': waterStroke,
        'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.4, 15, 0.8, 18, 1.3],
        'line-opacity': opacityScale * 0.85,
      },
    });
    map.addLayer({
      id: `clayer-line-${layer.id}`,
      type: 'line',
      source: srcId,
      filter: ['==', ['geometry-type'], 'LineString'],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': [
          'match',
          ['get', 'kind'],
          'coastline',
          isOsmBright ? '#5E9EB3' : '#0284C7',
          waterColor,
        ],
        'line-width': [
          'interpolate',
          ['linear'],
          ['zoom'],
          4,
          ['match', ['get', 'kind'], 'coastline', 0.8, 0.5],
          11,
          ['match', ['get', 'kind'], 'coastline', 1.5, 0.8],
          13,
          1.6,
          15,
          ['match', ['get', 'kind'], 'coastline', 2.0, 3.0],
          17,
          5.5,
          19,
          9,
        ],
        'line-opacity': opacityScale,
      },
    });
    return;
  }

  if (layer.category === 'road') {
    const majorKinds = ['motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link', 'tertiary', 'tertiary_link'];
    const pathKinds = ['footway', 'path', 'cycleway', 'steps', 'pedestrian', 'bridleway', 'track'];
    const minorFilter: maplibregl.FilterSpecification = [
      'all',
      ['==', ['geometry-type'], 'LineString'],
      ['!', ['in', ['get', 'kind'], ['literal', [...majorKinds, ...pathKinds]]]],
    ];
    const pathFilter: maplibregl.FilterSpecification = [
      'all',
      ['==', ['geometry-type'], 'LineString'],
      ['in', ['get', 'kind'], ['literal', pathKinds]],
    ];
    const majorFilter: maplibregl.FilterSpecification = [
      'all',
      ['==', ['geometry-type'], 'LineString'],
      ['in', ['get', 'kind'], ['literal', majorKinds]],
    ];

    if (isOsmBright) {
      // Footpaths & tracks (only visible when zoomed closer)
      map.addLayer({
        id: `clayer-road-path-${layer.id}`,
        type: 'line',
        source: srcId,
        minzoom: 14,
        filter: pathFilter,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#CBC3B4',
          'line-width': ['interpolate', ['linear'], ['zoom'], 14, 0.6, 16, 1.2, 19, 2.2],
          'line-dasharray': [2, 1.5],
          'line-opacity': opacityScale * 0.85,
        },
      });

      // Local / residential / service streets (zoom-scaled)
      map.addLayer({
        id: `clayer-road-minor-casing-${layer.id}`,
        type: 'line',
        source: srcId,
        minzoom: 11.5,
        filter: minorFilter,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#D2CCC0',
          'line-width': [
            'interpolate',
            ['linear'],
            ['zoom'],
            11.5,
            ['match', ['get', 'kind'], 'service', 0.4, 0.8],
            14,
            ['match', ['get', 'kind'], 'service', 1.4, 2.4],
            16,
            ['match', ['get', 'kind'], 'service', 3.4, 5.8],
            18,
            ['match', ['get', 'kind'], 'service', 6.5, 11.5],
            20,
            ['match', ['get', 'kind'], 'service', 11, 18],
          ],
          'line-opacity': opacityScale,
        },
      });
      map.addLayer({
        id: `clayer-road-minor-fill-${layer.id}`,
        type: 'line',
        source: srcId,
        minzoom: 11.5,
        filter: minorFilter,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#FFFFFF',
          'line-width': [
            'interpolate',
            ['linear'],
            ['zoom'],
            11.5,
            ['match', ['get', 'kind'], 'service', 0.2, 0.45],
            14,
            ['match', ['get', 'kind'], 'service', 0.9, 1.6],
            16,
            ['match', ['get', 'kind'], 'service', 2.2, 4.2],
            18,
            ['match', ['get', 'kind'], 'service', 4.8, 9],
            20,
            ['match', ['get', 'kind'], 'service', 8.5, 15],
          ],
          'line-opacity': opacityScale,
        },
      });

      // Major arterial roads rendered cleanly on top of minor streets
      map.addLayer({
        id: `clayer-road-major-casing-${layer.id}`,
        type: 'line',
        source: srcId,
        filter: majorFilter,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': [
            'match',
            ['get', 'kind'],
            ['motorway', 'motorway_link'],
            '#CF7B46',
            ['trunk', 'trunk_link'],
            '#D99453',
            ['primary', 'primary_link'],
            '#DCAF5E',
            ['secondary', 'secondary_link'],
            '#CBC4B7',
            '#D2CCC0',
          ],
          'line-width': [
            'interpolate',
            ['linear'],
            ['zoom'],
            10,
            ['match', ['get', 'kind'], ['motorway', 'motorway_link'], 2.4, ['trunk', 'trunk_link'], 2.0, ['primary', 'primary_link'], 1.7, 1.1],
            12,
            ['match', ['get', 'kind'], ['motorway', 'motorway_link'], 3.8, ['trunk', 'trunk_link'], 3.2, ['primary', 'primary_link'], 2.8, ['secondary', 'secondary_link'], 2.0, 1.6],
            14,
            ['match', ['get', 'kind'], ['motorway', 'motorway_link'], 6.5, ['trunk', 'trunk_link'], 5.6, ['primary', 'primary_link'], 4.8, ['secondary', 'secondary_link'], 3.8, 3.0],
            16,
            ['match', ['get', 'kind'], ['motorway', 'motorway_link'], 12, ['trunk', 'trunk_link'], 10.5, ['primary', 'primary_link'], 9.2, ['secondary', 'secondary_link'], 7.6, 6.4],
            18,
            ['match', ['get', 'kind'], ['motorway', 'motorway_link'], 20, ['trunk', 'trunk_link'], 18, ['primary', 'primary_link'], 16, ['secondary', 'secondary_link'], 13.5, 11.5],
          ],
          'line-opacity': opacityScale,
        },
      });
      map.addLayer({
        id: `clayer-road-major-fill-${layer.id}`,
        type: 'line',
        source: srcId,
        filter: majorFilter,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': [
            'match',
            ['get', 'kind'],
            ['motorway', 'motorway_link'],
            '#F5AD75',
            ['trunk', 'trunk_link'],
            '#F9C692',
            ['primary', 'primary_link'],
            '#FCD8A1',
            ['secondary', 'secondary_link'],
            '#FBF9D7',
            '#FFFFFF',
          ],
          'line-width': [
            'interpolate',
            ['linear'],
            ['zoom'],
            10,
            ['match', ['get', 'kind'], ['motorway', 'motorway_link'], 1.4, ['trunk', 'trunk_link'], 1.2, ['primary', 'primary_link'], 1.0, 0.6],
            12,
            ['match', ['get', 'kind'], ['motorway', 'motorway_link'], 2.4, ['trunk', 'trunk_link'], 2.0, ['primary', 'primary_link'], 1.7, ['secondary', 'secondary_link'], 1.2, 0.9],
            14,
            ['match', ['get', 'kind'], ['motorway', 'motorway_link'], 4.6, ['trunk', 'trunk_link'], 3.8, ['primary', 'primary_link'], 3.2, ['secondary', 'secondary_link'], 2.5, 1.9],
            16,
            ['match', ['get', 'kind'], ['motorway', 'motorway_link'], 9.2, ['trunk', 'trunk_link'], 8.0, ['primary', 'primary_link'], 7.0, ['secondary', 'secondary_link'], 5.6, 4.6],
            18,
            ['match', ['get', 'kind'], ['motorway', 'motorway_link'], 16.5, ['trunk', 'trunk_link'], 14.5, ['primary', 'primary_link'], 13, ['secondary', 'secondary_link'], 10.5, 9],
          ],
          'line-opacity': opacityScale,
        },
      });
    } else {
      map.addLayer({
        id: `clayer-road-casing-${layer.id}`,
        type: 'line',
        source: srcId,
        filter: ['==', ['geometry-type'], 'LineString'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#94A3B8',
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.2, 14, 2.8, 17, 6.5, 19, 11],
          'line-opacity': Math.min(0.8, opacityScale),
        },
      });
      map.addLayer({
        id: `clayer-road-fill-${layer.id}`,
        type: 'line',
        source: srcId,
        filter: ['==', ['geometry-type'], 'LineString'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#FFFFFF',
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.7, 14, 1.8, 17, 4.8, 19, 8.5],
          'line-opacity': Math.min(0.95, opacityScale),
        },
      });
    }

    const validRoadNameFilter: maplibregl.FilterSpecification = [
      'all',
      ['has', 'name'],
      ['!=', ['get', 'name'], ''],
      ['!=', ['slice', ['get', 'name'], 0, 6], 'road: '],
    ];
    map.addLayer({
      id: `clayer-road-label-major-${layer.id}`,
      type: 'symbol',
      source: srcId,
      minzoom: 12,
      filter: ['all', majorFilter, validRoadNameFilter],
      layout: {
        'symbol-placement': 'line',
        'text-field': ['get', 'name'],
        'text-font': ['Noto Sans Bold'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 12, 10.5, 16, 12.5, 19, 13.5],
        'text-letter-spacing': 0.02,
        'text-max-angle': 30,
        'symbol-spacing': 260,
      },
      paint: {
        'text-color': '#334155',
        'text-halo-color': '#FFFFFF',
        'text-halo-width': 1.5,
        'text-halo-blur': 0.3,
      },
    });
    map.addLayer({
      id: `clayer-road-label-minor-${layer.id}`,
      type: 'symbol',
      source: srcId,
      minzoom: 14.5,
      filter: ['all', minorFilter, validRoadNameFilter],
      layout: {
        'symbol-placement': 'line',
        'text-field': ['get', 'name'],
        'text-font': ['Noto Sans Regular'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 14.5, 9.5, 17, 11, 19, 12],
        'text-max-angle': 30,
        'symbol-spacing': 220,
      },
      paint: {
        'text-color': '#475569',
        'text-halo-color': '#FFFFFF',
        'text-halo-width': 1.5,
        'text-halo-blur': 0.3,
      },
    });
    return;
  }

  if (layer.category === 'building') {
    map.addLayer({
      id: `clayer-fill-${layer.id}`,
      type: 'fill',
      source: srcId,
      minzoom: 12.5,
      filter: ['==', ['geometry-type'], 'Polygon'],
      paint: {
        'fill-color': isOsmBright
          ? [
              'match',
              ['get', 'kind'],
              ['commercial', 'retail'],
              '#E5D8CE',
              ['school', 'university', 'college', 'mosque', 'place_of_worship', 'hospital'],
              '#E2DAC3',
              '#DFD9CE',
            ]
          : layer.color || '#CBD5E1',
        'fill-opacity': [
          'interpolate',
          ['linear'],
          ['zoom'],
          12.5,
          0.35 * opacityScale,
          14.5,
          (isOsmBright ? 0.92 : 0.6) * opacityScale,
        ],
      },
    });
    map.addLayer({
      id: `clayer-line-${layer.id}`,
      type: 'line',
      source: srcId,
      minzoom: 14,
      filter: ['==', ['geometry-type'], 'Polygon'],
      paint: {
        'line-color': isOsmBright ? '#C7BFB1' : '#64748B',
        'line-width': ['interpolate', ['linear'], ['zoom'], 14, 0.4, 17, 0.85, 19, 1.1],
        'line-opacity': isOsmBright ? opacityScale : Math.min(0.7, opacityScale),
      },
    });
    return;
  }

  if (layer.category === 'facility') {
    map.addLayer({
      id: `clayer-fill-${layer.id}`,
      type: 'fill',
      source: srcId,
      minzoom: 13,
      filter: ['==', ['geometry-type'], 'Polygon'],
      paint: {
        'fill-color': '#F3E7D8',
        'fill-opacity': Math.min(0.6, opacityScale * 0.65),
      },
    });
    map.addLayer({
      id: `clayer-line-${layer.id}`,
      type: 'line',
      source: srcId,
      minzoom: 13.5,
      filter: ['in', ['geometry-type'], ['literal', ['LineString', 'Polygon']]],
      paint: {
        'line-color': '#C9A882',
        'line-width': ['interpolate', ['linear'], ['zoom'], 13.5, 0.5, 16, 0.9, 18, 1.3],
        'line-opacity': 0.8,
      },
    });
    map.addLayer({
      id: `clayer-pt-${layer.id}`,
      type: 'circle',
      source: srcId,
      minzoom: 13.8,
      filter: ['==', ['geometry-type'], 'Point'],
      paint: {
        'circle-color': layer.color || '#B45309',
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 13.8, 2.0, 15.5, 3.0, 17.5, 4.4, 19, 5.5],
        'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 13.8, 0.7, 16, 1.2],
        'circle-stroke-color': '#FFFFFF',
        'circle-opacity': 0.9,
      },
    });
    return;
  }

  // boundary & fallback
  map.addLayer({
    id: `clayer-fill-${layer.id}`,
    type: 'fill',
    source: srcId,
    filter: ['==', ['geometry-type'], 'Polygon'],
    paint: {
      'fill-color': layer.color,
      'fill-opacity': Math.min(0.16, opacityScale * 0.2),
    },
  });
  map.addLayer({
    id: `clayer-line-${layer.id}`,
    type: 'line',
    source: srcId,
    filter: ['in', ['geometry-type'], ['literal', ['LineString', 'Polygon']]],
    paint: {
      'line-color': layer.color || '#334155',
      'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.8, 15, 1.4, 18, 2.0],
      'line-dasharray': [4, 3],
      'line-opacity': 0.8,
    },
  });
  map.addLayer({
    id: `clayer-pt-${layer.id}`,
    type: 'circle',
    source: srcId,
    minzoom: 13.5,
    filter: ['==', ['geometry-type'], 'Point'],
    paint: {
      'circle-color': layer.color,
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 13.5, 2.2, 16, 3.4, 18, 4.8],
      'circle-stroke-width': 1.2,
      'circle-stroke-color': '#FFFFFF',
    },
  });
}

export function renderOsmBrightMvtLayers(
  map: maplibregl.Map,
  projectId: string,
  tileRevision: number,
  isOsmBright: boolean,
  hiddenLayerIds: string[] = [],
) {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const srcId = 'clayer-src-mvt';
  map.addSource(srcId, {
    type: 'vector',
    tiles: [`${origin}/api/tiles/${encodeURIComponent(projectId)}/{z}/{x}/{y}.pbf?v=${tileRevision}`],
    minzoom: 0,
    maxzoom: 22,
  });

  const visibleGuard: maplibregl.FilterSpecification =
    hiddenLayerIds.length > 0
      ? ['!', ['in', ['get', 'layer_id'], ['literal', hiddenLayerIds]]]
      : ['!=', ['get', 'layer_id'], '__never__'];

  const majorKinds = [
    'motorway',
    'motorway_link',
    'trunk',
    'trunk_link',
    'primary',
    'primary_link',
    'secondary',
    'secondary_link',
    'tertiary',
    'tertiary_link',
  ];
  const pathKinds = ['footway', 'path', 'cycleway', 'steps', 'pedestrian', 'bridleway', 'track'];

  // 1. Landuse
  map.addLayer({
    id: 'clayer-mvt-landuse-fill',
    type: 'fill',
    source: srcId,
    'source-layer': 'osm',
    filter: ['all', ['==', ['get', 'category'], 'landuse'], ['==', ['geometry-type'], 'Polygon'], visibleGuard],
    paint: {
      'fill-color': isOsmBright
        ? [
            'match',
            ['get', 'kind'],
            'residential',
            '#ECE8DF',
            ['park', 'garden'],
            '#CFE6BC',
            ['forest', 'wood'],
            '#C1DDA7',
            'grass',
            '#D4E8C2',
            'meadow',
            '#D8EBC6',
            'pitch',
            '#C9E4BE',
            'playground',
            '#DCECC9',
            'scrub',
            '#D5E4C8',
            'farmland',
            '#E5EBD6',
            ['commercial', 'retail'],
            '#F2E6E2',
            'industrial',
            '#E6E3E8',
            '#DCE7CE',
          ]
        : '#DCE7CE',
      'fill-opacity': isOsmBright ? 0.85 : 0.4,
    },
  });

  // 2. Water
  map.addLayer({
    id: 'clayer-mvt-water-fill',
    type: 'fill',
    source: srcId,
    'source-layer': 'osm',
    filter: ['all', ['==', ['get', 'category'], 'water'], ['==', ['geometry-type'], 'Polygon'], visibleGuard],
    paint: { 'fill-color': isOsmBright ? '#AAD3DF' : '#7DD3FC', 'fill-opacity': 0.92 },
  });
  map.addLayer({
    id: 'clayer-mvt-water-line',
    type: 'line',
    source: srcId,
    'source-layer': 'osm',
    filter: ['all', ['==', ['get', 'category'], 'water'], ['==', ['geometry-type'], 'LineString'], visibleGuard],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': [
        'match',
        ['get', 'kind'],
        'coastline',
        isOsmBright ? '#5E9EB3' : '#0284C7',
        isOsmBright ? '#AAD3DF' : '#7DD3FC',
      ],
      'line-width': [
        'interpolate',
        ['linear'],
        ['zoom'],
        4,
        ['match', ['get', 'kind'], 'coastline', 0.8, 0.5],
        11,
        ['match', ['get', 'kind'], 'coastline', 1.5, 0.8],
        13,
        1.6,
        15,
        ['match', ['get', 'kind'], 'coastline', 2.0, 3.0],
        17,
        5.5,
        19,
        9,
      ],
    },
  });

  // 3. Roads (paths -> minor -> major)
  map.addLayer({
    id: 'clayer-mvt-road-path',
    type: 'line',
    source: srcId,
    'source-layer': 'osm',
    minzoom: 14,
    filter: [
      'all',
      ['==', ['get', 'category'], 'road'],
      ['==', ['geometry-type'], 'LineString'],
      ['in', ['get', 'kind'], ['literal', pathKinds]],
      visibleGuard,
    ],
    paint: {
      'line-color': '#CBC3B4',
      'line-width': ['interpolate', ['linear'], ['zoom'], 14, 0.6, 16, 1.2, 19, 2.2],
      'line-dasharray': [2, 1.5],
    },
  });

  const minorRoadFilter: maplibregl.FilterSpecification = [
    'all',
    ['==', ['get', 'category'], 'road'],
    ['==', ['geometry-type'], 'LineString'],
    ['!', ['in', ['get', 'kind'], ['literal', [...majorKinds, ...pathKinds]]]],
    visibleGuard,
  ];
  map.addLayer({
    id: 'clayer-mvt-road-minor-casing',
    type: 'line',
    source: srcId,
    'source-layer': 'osm',
    minzoom: 11.5,
    filter: minorRoadFilter,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': isOsmBright ? '#D2CCC0' : '#94A3B8',
      'line-width': ['interpolate', ['linear'], ['zoom'], 11.5, 0.8, 14, 2.2, 16, 5.4, 18, 11],
    },
  });
  map.addLayer({
    id: 'clayer-mvt-road-minor-fill',
    type: 'line',
    source: srcId,
    'source-layer': 'osm',
    minzoom: 11.5,
    filter: minorRoadFilter,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': '#FFFFFF',
      'line-width': ['interpolate', ['linear'], ['zoom'], 11.5, 0.4, 14, 1.4, 16, 4.0, 18, 8.6],
    },
  });

  const majorRoadFilter: maplibregl.FilterSpecification = [
    'all',
    ['==', ['get', 'category'], 'road'],
    ['==', ['geometry-type'], 'LineString'],
    ['in', ['get', 'kind'], ['literal', majorKinds]],
    visibleGuard,
  ];
  map.addLayer({
    id: 'clayer-mvt-road-major-casing',
    type: 'line',
    source: srcId,
    'source-layer': 'osm',
    filter: majorRoadFilter,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': isOsmBright
        ? [
            'match',
            ['get', 'kind'],
            ['motorway', 'motorway_link'],
            '#CF7B46',
            ['trunk', 'trunk_link'],
            '#D99453',
            ['primary', 'primary_link'],
            '#DCAF5E',
            ['secondary', 'secondary_link'],
            '#CBC4B7',
            '#D2CCC0',
          ]
        : '#64748B',
      'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.4, 12, 2.6, 14, 4.8, 16, 9.2, 18, 16],
    },
  });
  map.addLayer({
    id: 'clayer-mvt-road-major-fill',
    type: 'line',
    source: srcId,
    'source-layer': 'osm',
    filter: majorRoadFilter,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': isOsmBright
        ? [
            'match',
            ['get', 'kind'],
            ['motorway', 'motorway_link'],
            '#F5AD75',
            ['trunk', 'trunk_link'],
            '#F9C692',
            ['primary', 'primary_link'],
            '#FCD8A1',
            ['secondary', 'secondary_link'],
            '#FBF9D7',
            '#FFFFFF',
          ]
        : '#FFFFFF',
      'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.8, 12, 1.6, 14, 3.2, 16, 7.0, 18, 13],
    },
  });

  // 4. Buildings
  map.addLayer({
    id: 'clayer-mvt-building-fill',
    type: 'fill',
    source: srcId,
    'source-layer': 'osm',
    minzoom: 12.5,
    filter: ['all', ['==', ['get', 'category'], 'building'], ['==', ['geometry-type'], 'Polygon'], visibleGuard],
    paint: {
      'fill-color': isOsmBright ? '#DFD9CE' : '#CBD5E1',
      'fill-opacity': ['interpolate', ['linear'], ['zoom'], 12.5, 0.35, 14.5, isOsmBright ? 0.9 : 0.6],
    },
  });
  map.addLayer({
    id: 'clayer-mvt-building-line',
    type: 'line',
    source: srcId,
    'source-layer': 'osm',
    minzoom: 14,
    filter: ['all', ['==', ['get', 'category'], 'building'], ['==', ['geometry-type'], 'Polygon'], visibleGuard],
    paint: {
      'line-color': isOsmBright ? '#C7BFB1' : '#64748B',
      'line-width': ['interpolate', ['linear'], ['zoom'], 14, 0.4, 17, 0.85, 19, 1.1],
    },
  });

  // 5. Facilities
  map.addLayer({
    id: 'clayer-mvt-facility-fill',
    type: 'fill',
    source: srcId,
    'source-layer': 'osm',
    minzoom: 13,
    filter: ['all', ['==', ['get', 'category'], 'facility'], ['==', ['geometry-type'], 'Polygon'], visibleGuard],
    paint: { 'fill-color': '#F3E7D8', 'fill-opacity': 0.55 },
  });
  map.addLayer({
    id: 'clayer-mvt-facility-pt',
    type: 'circle',
    source: srcId,
    'source-layer': 'osm',
    minzoom: 13.8,
    filter: ['all', ['==', ['get', 'category'], 'facility'], ['==', ['geometry-type'], 'Point'], visibleGuard],
    paint: {
      'circle-color': '#B45309',
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 13.8, 2.0, 15.5, 3.0, 17.5, 4.4, 19, 5.5],
      'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 13.8, 0.7, 16, 1.2],
      'circle-stroke-color': '#FFFFFF',
    },
  });

  // 6. Boundaries
  map.addLayer({
    id: 'clayer-mvt-boundary-line',
    type: 'line',
    source: srcId,
    'source-layer': 'osm',
    filter: ['all', ['==', ['get', 'category'], 'boundary'], visibleGuard],
    paint: {
      'line-color': '#334155',
      'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.8, 15, 1.4, 18, 2.0],
      'line-dasharray': [4, 3],
      'line-opacity': 0.75,
    },
  });

  // 7. Road name labels (100% offline local Noto Sans glyphs)
  const validMvtRoadName: maplibregl.FilterSpecification = [
    'all',
    ['has', 'name'],
    ['!=', ['get', 'name'], ''],
    ['!=', ['slice', ['get', 'name'], 0, 6], 'road: '],
  ];
  map.addLayer({
    id: 'clayer-mvt-road-label-major',
    type: 'symbol',
    source: srcId,
    'source-layer': 'osm',
    minzoom: 12,
    filter: ['all', majorRoadFilter, validMvtRoadName],
    layout: {
      'symbol-placement': 'line',
      'text-field': ['get', 'name'],
      'text-font': ['Noto Sans Bold'],
      'text-size': ['interpolate', ['linear'], ['zoom'], 12, 10.5, 16, 12.5, 19, 13.5],
      'text-letter-spacing': 0.02,
      'text-max-angle': 30,
      'symbol-spacing': 260,
    },
    paint: {
      'text-color': '#334155',
      'text-halo-color': '#FFFFFF',
      'text-halo-width': 1.5,
      'text-halo-blur': 0.3,
    },
  });
  map.addLayer({
    id: 'clayer-mvt-road-label-minor',
    type: 'symbol',
    source: srcId,
    'source-layer': 'osm',
    minzoom: 14.5,
    filter: ['all', minorRoadFilter, validMvtRoadName],
    layout: {
      'symbol-placement': 'line',
      'text-field': ['get', 'name'],
      'text-font': ['Noto Sans Regular'],
      'text-size': ['interpolate', ['linear'], ['zoom'], 14.5, 9.5, 17, 11, 19, 12],
      'text-max-angle': 30,
      'symbol-spacing': 220,
    },
    paint: {
      'text-color': '#475569',
      'text-halo-color': '#FFFFFF',
      'text-halo-width': 1.5,
      'text-halo-blur': 0.3,
    },
  });
}

export function clearCustomMapLayers(map: maplibregl.Map) {
  const existingStyle = map.getStyle();
  if (existingStyle?.layers) {
    for (const layer of existingStyle.layers) {
      if (layer.id.startsWith('clayer-')) {
        map.removeLayer(layer.id);
      }
    }
  }
  if (existingStyle?.sources) {
    for (const srcId of Object.keys(existingStyle.sources)) {
      if (srcId.startsWith('clayer-src-')) {
        map.removeSource(srcId);
      }
    }
  }
}
