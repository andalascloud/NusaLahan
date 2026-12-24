import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Readable, Transform } from 'stream';
import { pipeline } from 'stream/promises';
import { fileURLToPath } from 'url';
import parseOSM from 'osm-pbf-parser';
import dotenv from 'dotenv';
import { ensureDatabaseReady } from './server/db';
import { getRedisClient } from './server/redis';
import { registerApiRoutes } from './server/routes';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

type NormalizedFeature = {
  id: string;
  geometryType: 'Point' | 'LineString' | 'Polygon';
  category: 'building' | 'road' | 'water' | 'landuse' | 'facility' | 'boundary';
  name: string;
  kind: string;
  coords: { lng: number; lat: number }[];
};

const MAX_PBF_BYTES = 500 * 1024 * 1024; // 500 MB
const MIN_PBF_BYTES = 16;
const MAX_FEATURES_TOTAL = 8000;
const CATEGORY_FEATURE_CAPS: Record<string, number> = {
  landuse: 800,
  water: 600,
  road: 4500,
  building: 1800,
  facility: 250,
  boundary: 50,
};
const DB_CATEGORY_FEATURE_CAPS: Record<string, number> = {
  landuse: 10_000,
  water: 10_000,
  road: 120_000,
  building: 25_000,
  facility: 3_000,
  boundary: 500,
};

const HIGHWAY_PRIORITY: Record<string, number> = {
  motorway: 1,
  motorway_link: 2,
  trunk: 3,
  trunk_link: 4,
  primary: 5,
  primary_link: 6,
  secondary: 7,
  secondary_link: 8,
  tertiary: 9,
  tertiary_link: 10,
  busway: 11,
  unclassified: 11,
  road: 12,
  residential: 12,
  living_street: 13,
  service: 14,
  pedestrian: 15,
  cycleway: 16,
  track: 17,
  path: 18,
  footway: 19,
  steps: 20,
};

function resampleCoords(
  coords: { lng: number; lat: number }[],
  maxCoords: number,
): { lng: number; lat: number }[] {
  if (coords.length <= maxCoords) return coords;
  const out: { lng: number; lat: number }[] = [];
  const lastIdx = coords.length - 1;
  for (let i = 0; i < maxCoords; i += 1) {
    const idx = Math.round((i / (maxCoords - 1)) * lastIdx);
    out.push(coords[idx]);
  }
  return out;
}

function perpDistanceSq(
  pt: { lng: number; lat: number },
  a: { lng: number; lat: number },
  b: { lng: number; lat: number },
): number {
  const dx = b.lng - a.lng;
  const dy = b.lat - a.lat;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) {
    const ex = pt.lng - a.lng;
    const ey = pt.lat - a.lat;
    return ex * ex + ey * ey;
  }
  let t = ((pt.lng - a.lng) * dx + (pt.lat - a.lat) * dy) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const projX = a.lng + t * dx;
  const projY = a.lat + t * dy;
  const ex = pt.lng - projX;
  const ey = pt.lat - projY;
  return ex * ex + ey * ey;
}

// Iterative Ramer-Douglas-Peucker: preserves exact endpoints and sharp corners/roundabouts
function simplifyLineDP(
  coords: { lng: number; lat: number }[],
  epsilon: number,
  maxCoords: number,
): { lng: number; lat: number }[] {
  const n = coords.length;
  if (n <= 2) return coords;
  if (n <= maxCoords && epsilon <= 0) return coords;

  const epsSq = epsilon * epsilon;
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;

  const stack: [number, number][] = [[0, n - 1]];
  while (stack.length > 0) {
    const [start, end] = stack.pop()!;
    let maxDistSq = -1;
    let index = -1;
    const a = coords[start];
    const b = coords[end];
    for (let i = start + 1; i < end; i += 1) {
      const d = perpDistanceSq(coords[i], a, b);
      if (d > maxDistSq) {
        maxDistSq = d;
        index = i;
      }
    }
    if (maxDistSq > epsSq && index !== -1) {
      keep[index] = 1;
      if (index - start > 1) stack.push([start, index]);
      if (end - index > 1) stack.push([index, end]);
    }
  }

  const out: { lng: number; lat: number }[] = [];
  for (let i = 0; i < n; i += 1) {
    if (keep[i]) out.push(coords[i]);
  }
  return out.length > maxCoords ? resampleCoords(out, maxCoords) : out;
}

type CandidateWay = {
  id: string;
  refs: string[];
  name: string;
  kind: string;
  priority: number;
};

// Pass 3 helper: stitch split OSM ways sharing exact endpoints into continuous corridors
function stitchConnectedWays(
  ways: CandidateWay[],
  groupKeyFn: (w: CandidateWay) => string,
  allowReverse: boolean,
  maxChainNodes = 800,
): CandidateWay[] {
  if (ways.length <= 1) return ways;

  const groups = new Map<string, CandidateWay[]>();
  for (const w of ways) {
    if (w.refs.length < 2) continue;
    const key = groupKeyFn(w);
    const list = groups.get(key);
    if (list) list.push(w);
    else groups.set(key, [w]);
  }

  const stitched: CandidateWay[] = [];

  for (const group of groups.values()) {
    if (group.length === 1) {
      stitched.push(group[0]);
      continue;
    }

    const startAdj = new Map<string, number[]>();
    const endAdj = new Map<string, number[]>();
    const addAdj = (map: Map<string, number[]>, nodeId: string, idx: number) => {
      const arr = map.get(nodeId);
      if (arr) arr.push(idx);
      else map.set(nodeId, [idx]);
    };

    for (let i = 0; i < group.length; i += 1) {
      const refs = group[i].refs;
      addAdj(startAdj, refs[0], i);
      addAdj(endAdj, refs[refs.length - 1], i);
    }

    const used = new Uint8Array(group.length);

    const findNext = (nodeId: string): { idx: number; reverse: boolean } | null => {
      const fromStart = startAdj.get(nodeId);
      if (fromStart) {
        for (const idx of fromStart) {
          if (!used[idx]) return { idx, reverse: false };
        }
      }
      if (allowReverse) {
        const fromEnd = endAdj.get(nodeId);
        if (fromEnd) {
          for (const idx of fromEnd) {
            if (!used[idx]) return { idx, reverse: true };
          }
        }
      }
      return null;
    };

    const findPrev = (nodeId: string): { idx: number; reverse: boolean } | null => {
      const fromEnd = endAdj.get(nodeId);
      if (fromEnd) {
        for (const idx of fromEnd) {
          if (!used[idx]) return { idx, reverse: false };
        }
      }
      if (allowReverse) {
        const fromStart = startAdj.get(nodeId);
        if (fromStart) {
          for (const idx of fromStart) {
            if (!used[idx]) return { idx, reverse: true };
          }
        }
      }
      return null;
    };

    for (let i = 0; i < group.length; i += 1) {
      if (used[i]) continue;
      used[i] = 1;
      const base = group[i];
      let chain = base.refs.slice();

      // Extend forward from tail
      while (chain.length < maxChainNodes) {
        const tail = chain[chain.length - 1];
        if (tail === chain[0] && chain.length >= 4) break; // closed ring
        const next = findNext(tail);
        if (!next) break;
        used[next.idx] = 1;
        const seg = group[next.idx].refs;
        const ordered = next.reverse ? seg.slice().reverse() : seg;
        for (let k = 1; k < ordered.length; k += 1) chain.push(ordered[k]);
      }

      // Extend backward from head
      while (chain.length < maxChainNodes) {
        const head = chain[0];
        if (head === chain[chain.length - 1] && chain.length >= 4) break;
        const prev = findPrev(head);
        if (!prev) break;
        used[prev.idx] = 1;
        const seg = group[prev.idx].refs;
        const ordered = prev.reverse ? seg.slice().reverse() : seg;
        chain = ordered.slice(0, -1).concat(chain);
      }

      stitched.push({
        id: base.id,
        refs: chain,
        name: base.name,
        kind: base.kind,
        priority: base.priority,
      });
    }
  }

  return stitched;
}

function classifyWayCategory(tags: Record<string, string>): { category: string; kind: string } | null {
  if (tags.natural === 'coastline') return { category: 'water', kind: 'coastline' };
  if (tags.building) return { category: 'building', kind: tags.building };
  if (tags.highway) {
    if (tags.highway === 'proposed' || tags.highway === 'construction') return null;
    return { category: 'road', kind: tags.highway };
  }
  if (tags.waterway || tags.natural === 'water') return { category: 'water', kind: tags.waterway || 'water' };
  if (
    tags.landuse ||
    tags.leisure === 'park' ||
    tags.leisure === 'garden' ||
    tags.leisure === 'pitch' ||
    tags.leisure === 'playground' ||
    tags.natural === 'wood' ||
    tags.natural === 'grassland' ||
    tags.natural === 'scrub'
  ) {
    return { category: 'landuse', kind: tags.landuse || tags.leisure || tags.natural || 'landuse' };
  }
  if (tags.amenity) return { category: 'facility', kind: tags.amenity };
  if (tags.boundary) return { category: 'boundary', kind: tags.boundary };
  return null;
}

function computeQuantileBbox(
  centroids: [number, number][],
  fallback: number[] | null,
): number[] | null {
  if (centroids.length < 25) return fallback;
  const lngs = centroids.map((c) => c[0]).sort((a, b) => a - b);
  const lats = centroids.map((c) => c[1]).sort((a, b) => a - b);
  const lo = Math.floor(centroids.length * 0.1);
  const hi = Math.min(centroids.length - 1, Math.ceil(centroids.length * 0.9));
  if (lngs[lo] >= lngs[hi] || lats[lo] >= lats[hi]) return fallback;
  return [lngs[lo], lats[lo], lngs[hi], lats[hi]];
}

function createPbfError(
  code: 'PBF_TOO_LARGE' | 'PBF_INVALID',
  message: string,
): Error & { code: string } {
  const err = new Error(message) as Error & { code: string };
  err.code = code;
  return err;
}

async function parseOsmPbfStream(
  inputStream: NodeJS.ReadableStream,
  filterCategories: Set<string>,
  options?: { maxTotal?: number; maxNodes?: number; maxBytes?: number },
): Promise<{
  features: NormalizedFeature[];
  stats: Record<string, number>;
  bbox: number[] | null;
  focusBbox: number[] | null;
  pipeline?: {
    passes: 3;
    rawRoadWays: number;
    stitchedRoadWays: number;
    stitchedCoastlines: number;
    resolvedNodes: number;
  };
}> {
  const maxTotal = options?.maxTotal ?? MAX_FEATURES_TOTAL;
  const maxBytes = options?.maxBytes ?? MAX_PBF_BYTES;
  const isDbImport = maxTotal > MAX_FEATURES_TOTAL;
  const maxCoords = isDbImport ? 300 : 120;
  const dpEpsilon = isDbImport ? 0.000014 : 0.00003;
  const effectiveCaps: Record<string, number> = isDbImport
    ? { ...DB_CATEGORY_FEATURE_CAPS }
    : { ...CATEGORY_FEATURE_CAPS };
  const poiCap = effectiveCaps.facility;

  // Stage 0: Spool upload stream to temporary disk file enforcing MAX_PBF_BYTES
  const tempPath = path.join(os.tmpdir(), `nusalahan-pbf-${crypto.randomUUID()}.osm.pbf`);
  let bytesRead = 0;

  try {
    const limiter = new Transform({
      transform(chunk, _encoding, callback) {
        bytesRead += chunk.length;
        if (bytesRead > maxBytes) {
          callback(createPbfError('PBF_TOO_LARGE', 'Ukuran file melebihi batas maksimal 500 MB.'));
          return;
        }
        callback(null, chunk);
      },
    });
    await pipeline(inputStream, limiter, fs.createWriteStream(tempPath));
    if (bytesRead < MIN_PBF_BYTES) {
      throw createPbfError('PBF_INVALID', 'File OSM.PBF kosong atau tidak valid.');
    }

    const roadCandidates: CandidateWay[] = [];
    const waysByCategory: Record<string, CandidateWay[]> = {
      landuse: [],
      water: [],
      building: [],
      facility: [],
      boundary: [],
    };
    const poiNodes: NormalizedFeature[] = [];
    const roadScanCap = isDbImport ? 250_000 : 25_000;

    // ------------------------------------------------------------------
    // PASS 1: Topology scan (collect ways + amenity POIs only, no bare node RAM)
    // ------------------------------------------------------------------
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const readStream = fs.createReadStream(tempPath);
      const parser = parseOSM();

      const fail = (err: unknown) => {
        if (settled) return;
        settled = true;
        readStream.destroy();
        parser.destroy();
        reject(err);
      };

      readStream.on('error', fail);
      parser.on('error', fail);
      parser.on('data', (items: unknown[]) => {
        for (const raw of items) {
          const item = raw as {
            type?: string;
            id?: string | number;
            lon?: number;
            lat?: number;
            refs?: (string | number)[];
            tags?: Record<string, string>;
          };
          if (item.type === 'node' && typeof item.lon === 'number' && typeof item.lat === 'number') {
            const tags = item.tags ?? {};
            if (tags.amenity && filterCategories.has('facility') && poiNodes.length < poiCap) {
              poiNodes.push({
                id: `osm-node-${String(item.id)}`,
                geometryType: 'Point',
                category: 'facility',
                name: (tags.name || tags.amenity).slice(0, 80),
                kind: tags.amenity.slice(0, 40),
                coords: [{ lng: Number(item.lon.toFixed(6)), lat: Number(item.lat.toFixed(6)) }],
              });
            }
          } else if (item.type === 'way' && Array.isArray(item.refs) && item.refs.length >= 2 && item.tags) {
            const cls = classifyWayCategory(item.tags);
            if (!cls || (filterCategories.size > 0 && !filterCategories.has(cls.category))) continue;

            if (cls.category === 'road') {
              if (roadCandidates.length < roadScanCap) {
                roadCandidates.push({
                  id: String(item.id),
                  refs: item.refs.map(String),
                  name: (item.tags.name || `road: ${cls.kind}`).slice(0, 80),
                  kind: cls.kind.slice(0, 40),
                  priority: HIGHWAY_PRIORITY[cls.kind] ?? 25,
                });
              }
            } else {
              const bucket = waysByCategory[cls.category];
              const priority =
                cls.category === 'water'
                  ? cls.kind === 'coastline'
                    ? 0
                    : cls.kind === 'river' || cls.kind === 'water'
                      ? 1
                      : 5
                  : cls.category === 'landuse'
                    ? item.tags.name
                      ? 1
                      : 5
                    : 5;
              const poolCap =
                cls.category === 'building'
                  ? effectiveCaps.building * 2
                  : effectiveCaps[cls.category] * 2;
              if (bucket && (bucket.length < poolCap || priority === 0)) {
                bucket.push({
                  id: String(item.id),
                  refs: item.refs.map(String),
                  name: (item.tags.name || `${cls.category}: ${cls.kind}`).slice(0, 80),
                  kind: cls.kind.slice(0, 40),
                  priority,
                });
              }
            }
          }
        }
      });
      parser.on('end', () => {
        if (settled) return;
        settled = true;
        resolve();
      });
      readStream.pipe(parser);
    });

    // Pass 1b: Graph-based BFS connectivity closure on road ways
    // Keeps major arterial backbone + all connected residential/service/link streets together
    let selectedRoads: CandidateWay[];
    if (roadCandidates.length <= effectiveCaps.road) {
      selectedRoads = roadCandidates;
    } else {
      const nodeToRoads = new Map<string, number[]>();
      for (let i = 0; i < roadCandidates.length; i += 1) {
        for (const ref of roadCandidates[i].refs) {
          const list = nodeToRoads.get(ref);
          if (list) list.push(i);
          else nodeToRoads.set(ref, [i]);
        }
      }

      const selectedIdx = new Uint8Array(roadCandidates.length);
      const selectedList: number[] = [];
      const queue: number[] = [];

      // Seed backbone: motorway..tertiary_link (priority <= 10)
      const orderedIndices = Array.from({ length: roadCandidates.length }, (_, i) => i);
      orderedIndices.sort((a, b) => roadCandidates[a].priority - roadCandidates[b].priority);

      for (const idx of orderedIndices) {
        if (roadCandidates[idx].priority > 10 || selectedList.length >= effectiveCaps.road) break;
        selectedIdx[idx] = 1;
        selectedList.push(idx);
        queue.push(idx);
      }

      // BFS expansion along shared node IDs so intersecting streets remain connected
      let qHead = 0;
      while (qHead < queue.length && selectedList.length < effectiveCaps.road) {
        const curIdx = queue[qHead];
        qHead += 1;
        const refs = roadCandidates[curIdx].refs;
        const neighbors: number[] = [];
        for (const ref of refs) {
          const touching = nodeToRoads.get(ref);
          if (!touching) continue;
          for (const nIdx of touching) {
            if (!selectedIdx[nIdx]) neighbors.push(nIdx);
          }
        }
        if (neighbors.length > 1) {
          neighbors.sort((a, b) => roadCandidates[a].priority - roadCandidates[b].priority);
        }
        for (const nIdx of neighbors) {
          if (selectedIdx[nIdx]) continue;
          selectedIdx[nIdx] = 1;
          selectedList.push(nIdx);
          queue.push(nIdx);
          if (selectedList.length >= effectiveCaps.road) break;
        }
      }

      // Fill any remaining capacity with highest-priority disconnected islands
      if (selectedList.length < effectiveCaps.road) {
        for (const idx of orderedIndices) {
          if (selectedIdx[idx]) continue;
          selectedIdx[idx] = 1;
          selectedList.push(idx);
          if (selectedList.length >= effectiveCaps.road) break;
        }
      }

      selectedRoads = selectedList.map((i) => roadCandidates[i]);
    }

    waysByCategory.water.sort((a, b) => a.priority - b.priority);
    waysByCategory.landuse.sort((a, b) => a.priority - b.priority);

    const selectedCoastlines = waysByCategory.water.filter((w) => w.kind === 'coastline');
    const selectedOtherWater = waysByCategory.water
      .filter((w) => w.kind !== 'coastline')
      .slice(0, Math.max(0, effectiveCaps.water - selectedCoastlines.length));

    const selectedByCategory: Record<string, CandidateWay[]> = {
      landuse: waysByCategory.landuse.slice(0, effectiveCaps.landuse),
      water: [...selectedCoastlines, ...selectedOtherWater],
      road: selectedRoads,
      building: waysByCategory.building.slice(0, effectiveCaps.building),
      facility: waysByCategory.facility.slice(0, effectiveCaps.facility),
      boundary: waysByCategory.boundary.slice(0, effectiveCaps.boundary),
    };

    // Build exact node ID set ONLY for selected ways -> ZERO missing vertices!
    const neededNodeIds = new Set<string>();
    const drawOrder: NormalizedFeature['category'][] = [
      'landuse',
      'water',
      'road',
      'building',
      'facility',
      'boundary',
    ];
    for (const cat of drawOrder) {
      for (const way of selectedByCategory[cat] ?? []) {
        for (const ref of way.refs) neededNodeIds.add(ref);
      }
    }

    // ------------------------------------------------------------------
    // PASS 2: Resolve 100% of coordinates for neededNodeIds (zero truncation)
    // ------------------------------------------------------------------
    const nodes = new Map<string, [number, number]>();
    if (neededNodeIds.size > 0) {
      await new Promise<void>((resolve, reject) => {
        let settled = false;
        const readStream = fs.createReadStream(tempPath);
        const parser = parseOSM();

        const fail = (err: unknown) => {
          if (settled) return;
          settled = true;
          readStream.destroy();
          parser.destroy();
          reject(err);
        };

        readStream.on('error', fail);
        parser.on('error', fail);
        parser.on('data', (items: unknown[]) => {
          for (const raw of items) {
            const item = raw as { type?: string; id?: string | number; lon?: number; lat?: number };
            if (item.type === 'node' && typeof item.lon === 'number' && typeof item.lat === 'number') {
              const id = String(item.id);
              if (neededNodeIds.has(id)) {
                nodes.set(id, [Number(item.lon.toFixed(6)), Number(item.lat.toFixed(6))]);
              }
            }
          }
        });
        parser.on('end', () => {
          if (settled) return;
          settled = true;
          resolve();
        });
        readStream.pipe(parser);
      });
    }

    // ------------------------------------------------------------------
    // PASS 3: Topological stitching (roads & coastlines) + Douglas-Peucker simplification
    // ------------------------------------------------------------------
    const stitchedRoads = stitchConnectedWays(
      selectedByCategory.road,
      (w) => `${w.kind}||${w.name}`,
      true,
      800,
    );
    const stitchedCoastlines = stitchConnectedWays(
      selectedCoastlines,
      () => 'coastline',
      false,
      1200,
    );
    selectedByCategory.road = stitchedRoads;
    selectedByCategory.water = [...stitchedCoastlines, ...selectedOtherWater];

    const stats: Record<string, number> = {
      landuse: 0,
      water: 0,
      building: 0,
      road: 0,
      facility: 0,
      boundary: 0,
    };

    const features: NormalizedFeature[] = [];
    const centroids: [number, number][] = [];
    let minLng = Infinity;
    let minLat = Infinity;
    let maxLng = -Infinity;
    let maxLat = -Infinity;

    const trackBounds = (lng: number, lat: number) => {
      if (lng < minLng) minLng = lng;
      if (lat < minLat) minLat = lat;
      if (lng > maxLng) maxLng = lng;
      if (lat > maxLat) maxLat = lat;
    };

    for (const cat of drawOrder) {
      const bucket = selectedByCategory[cat] ?? [];
      for (const way of bucket) {
        if (features.length >= maxTotal) break;
        const coords: { lng: number; lat: number }[] = [];
        let sumLng = 0;
        let sumLat = 0;
        for (const ref of way.refs) {
          const pt = nodes.get(ref);
          if (pt) {
            coords.push({ lng: pt[0], lat: pt[1] });
            sumLng += pt[0];
            sumLat += pt[1];
            trackBounds(pt[0], pt[1]);
          }
        }
        if (coords.length < 2) continue;

        const isClosed =
          way.refs.length >= 4 && way.refs[0] === way.refs[way.refs.length - 1];
        const wantsPolygon =
          isClosed &&
          way.kind !== 'coastline' &&
          (cat === 'building' || cat === 'landuse' || cat === 'water' || cat === 'facility');

        if (wantsPolygon && coords.length < 3) continue;

        stats[cat] = (stats[cat] ?? 0) + 1;
        centroids.push([sumLng / coords.length, sumLat / coords.length]);
        const finalCoords = wantsPolygon
          ? resampleCoords(coords.slice(0, -1), maxCoords)
          : simplifyLineDP(coords, cat === 'road' || way.kind === 'coastline' ? dpEpsilon : dpEpsilon * 1.5, maxCoords);

        if (finalCoords.length < (wantsPolygon ? 3 : 2)) continue;

        features.push({
          id: `osm-way-${way.id}`,
          geometryType: wantsPolygon ? 'Polygon' : 'LineString',
          category: cat,
          name: way.name,
          kind: way.kind,
          coords: finalCoords,
        });
      }
    }

    for (const poi of poiNodes) {
      if (stats.facility >= effectiveCaps.facility || features.length >= maxTotal) break;
      stats.facility = (stats.facility ?? 0) + 1;
      const pt = poi.coords[0];
      trackBounds(pt.lng, pt.lat);
      centroids.push([pt.lng, pt.lat]);
      features.push(poi);
    }

    const bbox =
      Number.isFinite(minLng) && Number.isFinite(minLat)
        ? [minLng, minLat, maxLng, maxLat]
        : null;
    const focusBbox = computeQuantileBbox(centroids, bbox);

    return {
      features,
      stats,
      bbox,
      focusBbox,
      pipeline: {
        passes: 3,
        rawRoadWays: roadCandidates.length,
        stitchedRoadWays: stitchedRoads.length,
        stitchedCoastlines: stitchedCoastlines.length,
        resolvedNodes: nodes.size,
      },
    };
  } finally {
    await fs.promises.unlink(tempPath).catch(() => undefined);
  }
}

async function parseOsmPbfBuffer(
  buffer: Buffer,
  filterCategories: Set<string>,
  options?: { maxTotal?: number; maxNodes?: number; maxBytes?: number },
) {
  return parseOsmPbfStream(Readable.from(buffer), filterCategories, options);
}

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT || 3000);
  app.set('trust proxy', 1);

  await ensureDatabaseReady(true);
  getRedisClient();

  app.post('/api/import/osm-pbf', async (req, res) => {
    const contentLength = Number(req.headers['content-length'] || '0');
    if (Number.isFinite(contentLength) && contentLength > MAX_PBF_BYTES) {
      res.setHeader('Connection', 'close');
      res.status(413).json({ error: 'Ukuran file melebihi batas maksimal 500 MB.' });
      res.on('finish', () => req.destroy());
      return;
    }

    try {
      const categoriesParam = String(req.query.categories || 'building,road,water,landuse,facility');
      const filterCategories = new Set(
        categoriesParam
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean),
      );

      const result = await parseOsmPbfStream(req, filterCategories, { maxBytes: MAX_PBF_BYTES });
      if (result.features.length === 0) {
        res.status(422).json({
          error: 'Tidak ada fitur bangunan, jalan, air, atau lahan yang cocok ditemukan pada file OSM.PBF tersebut.',
          stats: result.stats,
        });
        return;
      }
      res.json({
        totalFeatures: result.features.length,
        stats: result.stats,
        bbox: result.bbox,
        focusBbox: result.focusBbox,
        features: result.features,
        truncated: result.features.length >= MAX_FEATURES_TOTAL,
      });
    } catch (err) {
      const code = (err as { code?: string } | null)?.code;
      if (code === 'PBF_TOO_LARGE') {
        res.setHeader('Connection', 'close');
        res.status(413).json({ error: 'Ukuran file melebihi batas maksimal 500 MB.' });
        res.on('finish', () => req.destroy());
        return;
      }
      if (code === 'PBF_INVALID') {
        res.status(400).json({ error: 'File OSM.PBF kosong atau tidak valid.' });
        return;
      }
      console.error('OSM.PBF parse error:', err);
      res.status(400).json({
        error: 'Gagal membaca struktur file .osm.pbf. Pastikan file merupakan ekstrak OpenStreetMap PBF standar.',
      });
    }
  });

  app.use(express.json({ limit: '15mb' }));

  registerApiRoutes(app, { parseOsmPbfBuffer, parseOsmPbfStream, maxPbfBytes: MAX_PBF_BYTES });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distPath, {
        index: false,
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-store');
          }
        },
      }),
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const httpServer = app.listen(port, '0.0.0.0', () => {
    console.log(`NusaLahan server berjalan di http://0.0.0.0:${port}`);
  });
  // Allow long-running streaming uploads up to 500 MB .osm.pbf
  httpServer.requestTimeout = 10 * 60 * 1000;
  httpServer.headersTimeout = 10 * 60 * 1000 + 5000;
}

startServer().catch((err) => {
  console.error('Gagal menjalankan server:', err);
  process.exit(1);
});
