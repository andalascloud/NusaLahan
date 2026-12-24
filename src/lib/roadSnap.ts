import type * as maplibregl from 'maplibre-gl';
import type { LngLatPoint } from '../types/domain';

export interface RoadSnapResult {
  lng: number;
  lat: number;
  kind: 'vertex' | 'edge';
  roadName?: string;
  distancePx: number;
}

function roundCoord(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

/**
 * Returns all visible road line layer IDs currently present on the MapLibre style.
 * Covers global & project MVT layers (including osm2pgsql roads & custom-roads-global)
 * as well as local GeoJSON road layers used in preview mode.
 */
export function getVisibleRoadLayerIds(map: maplibregl.Map): string[] {
  try {
    const layers = map.getStyle()?.layers ?? [];
    const ids: string[] = [];
    for (const layer of layers) {
      const id = layer.id;
      if (layer.type !== 'line') continue;
      if (id.includes('label')) continue;
      if (
        id.startsWith('clayer-mvt-road-') ||
        id.startsWith('clayer-road-')
      ) {
        ids.push(id);
      }
    }
    return ids;
  } catch {
    return [];
  }
}

interface MinimalLineGeometry {
  type: string;
  coordinates?: unknown;
}

function extractLineStrings(geometry: MinimalLineGeometry | null | undefined): [number, number][][] {
  if (!geometry || !Array.isArray(geometry.coordinates)) return [];
  if (geometry.type === 'LineString') {
    return [geometry.coordinates as [number, number][]];
  }
  if (geometry.type === 'MultiLineString') {
    return geometry.coordinates as [number, number][][];
  }
  return [];
}

function extractRoadName(properties: Record<string, unknown> | null | undefined): string | undefined {
  if (!properties) return undefined;
  const raw = properties.name;
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase().startsWith('road:')) return undefined;
  return trimmed;
}

/**
 * Finds the nearest road vertex/endpoint (priority 1) or projected edge point (priority 2)
 * within `snapRadiusPx` pixels of the given screen point.
 * Optionally accepts `extraLines` (e.g., the current unsaved road segments) to allow self-snapping.
 */
export function findNearestRoadSnap(
  map: maplibregl.Map,
  screenPoint: { x: number; y: number },
  snapRadiusPx = 14,
  extraLines: LngLatPoint[][] = []
): RoadSnapResult | null {
  try {
    const layerIds = getVisibleRoadLayerIds(map);
    const bbox: [maplibregl.PointLike, maplibregl.PointLike] = [
      [screenPoint.x - snapRadiusPx, screenPoint.y - snapRadiusPx],
      [screenPoint.x + snapRadiusPx, screenPoint.y + snapRadiusPx],
    ];

    const candidateLines: Array<{ coords: [number, number][]; roadName?: string }> = [];

    if (layerIds.length > 0) {
      const features = map.queryRenderedFeatures(bbox, { layers: layerIds });
      for (const feat of features) {
        const roadName = extractRoadName(feat.properties as Record<string, unknown> | undefined);
        const lines = extractLineStrings(feat.geometry);
        for (const coords of lines) {
          if (coords.length >= 2) {
            candidateLines.push({ coords, roadName });
          }
        }
      }
    }

    for (const extra of extraLines) {
      if (extra.length >= 2) {
        candidateLines.push({
          coords: extra.map((p) => [p.lng, p.lat]),
          roadName: undefined,
        });
      }
    }

    if (candidateLines.length === 0) return null;

    let bestVertex: RoadSnapResult | null = null;
    let bestEdge: RoadSnapResult | null = null;

    const px = screenPoint.x;
    const py = screenPoint.y;

    for (const line of candidateLines) {
      const pts = line.coords;
      const projected = pts.map((c) => map.project([c[0], c[1]]));

      // Priority 1: snap to vertex / endpoint
      for (let i = 0; i < pts.length; i++) {
        const dx = projected[i].x - px;
        const dy = projected[i].y - py;
        const dist = Math.hypot(dx, dy);
        if (dist <= snapRadiusPx) {
          if (!bestVertex || dist < bestVertex.distancePx) {
            bestVertex = {
              lng: roundCoord(pts[i][0]),
              lat: roundCoord(pts[i][1]),
              kind: 'vertex',
              roadName: line.roadName,
              distancePx: dist,
            };
          }
        }
      }

      // Priority 2: snap to projected point along each segment
      for (let i = 0; i < pts.length - 1; i++) {
        const ax = projected[i].x;
        const ay = projected[i].y;
        const bx = projected[i + 1].x;
        const by = projected[i + 1].y;
        const vx = bx - ax;
        const vy = by - ay;
        const lenSq = vx * vx + vy * vy;
        if (lenSq < 1e-6) continue;

        let t = ((px - ax) * vx + (py - ay) * vy) / lenSq;
        if (t <= 0 || t >= 1) continue; // endpoints handled above

        const projX = ax + t * vx;
        const projY = ay + t * vy;
        const dist = Math.hypot(projX - px, projY - py);
        if (dist <= snapRadiusPx) {
          if (!bestEdge || dist < bestEdge.distancePx) {
            const unproj = map.unproject([projX, projY]);
            bestEdge = {
              lng: roundCoord(unproj.lng),
              lat: roundCoord(unproj.lat),
              kind: 'edge',
              roadName: line.roadName,
              distancePx: dist,
            };
          }
        }
      }
    }

    return bestVertex ?? bestEdge;
  } catch {
    return null;
  }
}
