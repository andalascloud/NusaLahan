import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import {
  Check,
  Copy,
  Crosshair,
  Eye,
  EyeOff,
  FileEdit,
  Layers,
  Magnet,
  MapPin,
  Move,
  Pencil,
  PenTool,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Route,
  Trash2,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import type {
  Cluster,
  CustomLayer,
  EditableRoadSegment,
  HouseType,
  LngLatPoint,
  Lot,
  LotOrientation,
  LotStatus,
  Project,
} from '../types/domain';
import { fetchGlobalRoadSegmentsApi } from '../lib/api';
import {
  distanceMeters,
  ensureClosedRing,
  FALLBACK_LOCATION,
  formatArea,
  formatCompactIDR,
  formatDistanceM,
  getCentroid,
  LAYER_CATEGORY_META,
  LOT_STATUS_META,
  polygonAreaSqm,
  polylineLengthMeters,
  ROAD_CLASS_OPTIONS,
  rotatePolygonPoints,
  sanitizeId,
  translatePolygonPoints,
} from '../lib/formatters';
import { findNearestRoadSnap, type RoadSnapResult } from '../lib/roadSnap';
import {
  buildArchitecturalGrid,
  buildDraftGeoJson,
  buildLocalBaseStyle,
  clearCustomMapLayers,
  ensureMaplibreWorker,
  renderOsmBrightLayer,
  renderOsmBrightMvtLayers,
  type LocalBasemapMode,
  type SimpleGeoJsonCollection,
} from '../lib/osmBrightStyle';
import { PolygonVertexEditor } from './PolygonVertexEditor';

ensureMaplibreWorker();

const ORIENTATIONS: LotOrientation[] = [
  'Utara',
  'Selatan',
  'Timur',
  'Barat',
  'Timur Laut',
  'Barat Laut',
  'Tenggara',
  'Barat Daya',
];

function roundCoord(val: number): number {
  return Number(val.toFixed(6));
}

function clonePoints(pts: LngLatPoint[]): LngLatPoint[] {
  return pts.map((p) => ({ lng: roundCoord(p.lng), lat: roundCoord(p.lat) }));
}

function midpoint(a: LngLatPoint, b: LngLatPoint): LngLatPoint {
  return {
    lng: roundCoord((a.lng + b.lng) / 2),
    lat: roundCoord((a.lat + b.lat) / 2),
  };
}

function buildRoadDraftGeoJson(points: LngLatPoint[]): SimpleGeoJsonCollection {
  if (points.length < 2) {
    return { type: 'FeatureCollection', features: [] };
  }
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

function nextLotUnitNumber(baseUnit: string, existingCodes: Set<string>, block: string): string {
  const numericMatch = baseUnit.match(/^\d+$/);
  if (numericMatch) {
    const padLen = baseUnit.length;
    let num = parseInt(baseUnit, 10) + 1;
    while (num < 999) {
      const candidate = String(num).padStart(padLen, '0');
      if (!existingCodes.has(`${block}-${candidate}`.toUpperCase())) return candidate;
      num += 1;
    }
  }
  let suffix = 2;
  while (suffix < 100) {
    const candidate = `${baseUnit}-C${suffix}`;
    if (!existingCodes.has(`${block}-${candidate}`.toUpperCase())) return candidate;
    suffix += 1;
  }
  return `${baseUnit}-${Date.now().toString().slice(-3)}`;
}

function estimatePolygonWidthMeters(points: LngLatPoint[]): number {
  if (points.length < 2) return 10;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const p of points) {
    if (p.lng < minLng) minLng = p.lng;
    if (p.lng > maxLng) maxLng = p.lng;
  }
  const latRef = getCentroid(points).lat;
  const metersPerDegLng = 111412.84 * Math.cos((latRef * Math.PI) / 180);
  return Math.max(8, (maxLng - minLng) * metersPerDegLng);
}

interface AdminMapEditorTabProps {
  projects: Project[];
  clusters: Cluster[];
  houseTypes: HouseType[];
  lots: Lot[];
  customLayers: CustomLayer[];
  activeProjectId: string;
  onChangeProject: (projectId: string) => void;
  initialSelectedLotId?: string | null;
  onSaveLot: (lot: Omit<Lot, 'createdAt' | 'updatedAt'>) => Promise<void>;
  onSaveCluster?: (cluster: Omit<Cluster, 'createdAt' | 'updatedAt'>) => Promise<Cluster>;
  onSaveHouseType?: (houseType: Omit<HouseType, 'createdAt' | 'updatedAt'>) => Promise<HouseType>;
  onAddGlobalRoadSegment?: (params: {
    projectId: string;
    name: string;
    kind: string;
    coords: { lng: number; lat: number }[];
  }) => Promise<CustomLayer>;
  onUpdateGlobalRoadSegment?: (params: {
    extId: string;
    name: string;
    kind: string;
    coords: { lng: number; lat: number }[];
  }) => Promise<EditableRoadSegment>;
  onDeleteGlobalRoadSegment?: (extId: string) => Promise<void>;
  canEditRoads?: boolean;
  isPersisted?: boolean;
  onOpenImportModal: () => void;
  onToggleLayerVisibility: (layerId: string, visible: boolean) => void;
  onChangeLayerOpacity: (layerId: string, fillOpacity: number) => void;
  onDeleteLayer: (layerId: string) => void;
  onMoveLayerOrder: (layerId: string, dir: 'up' | 'down') => void;
  onRefreshDefaultLayers: () => Promise<void>;
  pendingBounds?: number[] | null;
  onClearPendingBounds?: () => void;
  mvtEnabled?: boolean;
  tileRevision?: number;
}

export function AdminMapEditorTab({
  projects,
  clusters,
  houseTypes,
  lots,
  customLayers,
  activeProjectId,
  onChangeProject,
  initialSelectedLotId,
  onSaveLot,
  onSaveCluster,
  onSaveHouseType,
  onAddGlobalRoadSegment,
  onUpdateGlobalRoadSegment,
  onDeleteGlobalRoadSegment,
  canEditRoads = true,
  isPersisted = false,
  onOpenImportModal,
  onToggleLayerVisibility,
  onChangeLayerOpacity,
  onDeleteLayer,
  onMoveLayerOrder,
  onRefreshDefaultLayers,
  pendingBounds,
  onClearPendingBounds,
  mvtEnabled = false,
  tileRevision = 0,
}: AdminMapEditorTabProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const styleLoadedRef = useRef(false);
  const labelMarkersRef = useRef<maplibregl.Marker[]>([]);
  const editMarkersRef = useRef<maplibregl.Marker[]>([]);
  const drawMarkersRef = useRef<maplibregl.Marker[]>([]);
  const roadMarkersRef = useRef<maplibregl.Marker[]>([]);
  const editRoadMarkersRef = useRef<maplibregl.Marker[]>([]);
  const snapMarkerRef = useRef<maplibregl.Marker | null>(null);
  const liveAreaRef = useRef<HTMLSpanElement | null>(null);

  const [mapReady, setMapReady] = useState(false);
  const [styleRevision, setStyleRevision] = useState(0);
  const [basemapMode, setBasemapMode] = useState<LocalBasemapMode>('osm_bright');
  const [showLayerPanel, setShowLayerPanel] = useState(true);
  const [refreshingLayers, setRefreshingLayers] = useState(false);

  const [selectedLotId, setSelectedLotId] = useState<string | null>(initialSelectedLotId ?? null);
  const [editingLotId, setEditingLotId] = useState<string | null>(null);
  const [draftPoints, setDraftPoints] = useState<LngLatPoint[]>([]);
  const [editMarkerVersion, setEditMarkerVersion] = useState(0);
  const [autoUpdateArea, setAutoUpdateArea] = useState(true);
  const [savingGeometry, setSavingGeometry] = useState(false);
  const draftPointsRef = useRef<LngLatPoint[]>([]);
  draftPointsRef.current = draftPoints;

  const [drawMode, setDrawMode] = useState(false);
  const [drawPoints, setDrawPoints] = useState<LngLatPoint[]>([]);
  const drawPointsRef = useRef<LngLatPoint[]>([]);
  drawPointsRef.current = drawPoints;
  const [showNewLotModal, setShowNewLotModal] = useState(false);
  const [newLotForm, setNewLotForm] = useState({
    clusterId: '',
    houseTypeId: '',
    block: 'A',
    unitNumber: '01',
    orientation: 'Utara' as LotOrientation,
    price: 1_200_000_000,
    status: 'available' as LotStatus,
    assignedSalesName: 'Tim Sales NusaLahan',
    notes: 'Kavling digambar melalui Editor Admin.',
  });
  const [showQuickCluster, setShowQuickCluster] = useState(false);
  const [quickClusterForm, setQuickClusterForm] = useState({ name: '', code: '' });
  const [savingQuickCluster, setSavingQuickCluster] = useState(false);
  const [showQuickHouseType, setShowQuickHouseType] = useState(false);
  const [quickHouseTypeForm, setQuickHouseTypeForm] = useState({
    name: '',
    code: '',
    buildingArea: 45,
    basePrice: 850_000_000,
  });
  const [savingQuickHouseType, setSavingQuickHouseType] = useState(false);
  const [quickCreateError, setQuickCreateError] = useState('');

  // Edit info modal for existing lot directly inside the map editor
  const [editInfoLot, setEditInfoLot] = useState<Lot | null>(null);
  const [editInfoForm, setEditInfoForm] = useState({
    clusterId: '',
    houseTypeId: '',
    block: 'A',
    unitNumber: '01',
    landArea: 90,
    buildingArea: 45,
    orientation: 'Utara' as LotOrientation,
    price: 1_200_000_000,
    status: 'available' as LotStatus,
    assignedSalesName: '',
    notes: '',
  });
  const [editInfoPoints, setEditInfoPoints] = useState<LngLatPoint[]>([]);
  const [editInfoAutoArea, setEditInfoAutoArea] = useState(true);
  const [savingEditInfo, setSavingEditInfo] = useState(false);
  const [duplicatingLot, setDuplicatingLot] = useState(false);

  // Road drawing mode state (saves to global road layer with auto-snapping)
  const [roadMode, setRoadMode] = useState(false);
  const [roadPoints, setRoadPoints] = useState<LngLatPoint[]>([]);
  const roadPointsRef = useRef<LngLatPoint[]>([]);
  roadPointsRef.current = roadPoints;
  const [snapEnabled, setSnapEnabled] = useState(true);
  const snapEnabledRef = useRef(snapEnabled);
  snapEnabledRef.current = snapEnabled;
  const [activeSnap, setActiveSnap] = useState<RoadSnapResult | null>(null);
  const activeSnapRef = useRef<RoadSnapResult | null>(null);
  activeSnapRef.current = activeSnap;
  const [showNewRoadModal, setShowNewRoadModal] = useState(false);
  const [newRoadForm, setNewRoadForm] = useState({ name: '', kind: 'residential' });
  const [savingRoad, setSavingRoad] = useState(false);
  const [roadError, setRoadError] = useState('');

  // Global road editing state (admin-only editable segments in custom-roads-global)
  const [globalRoadSegments, setGlobalRoadSegments] = useState<EditableRoadSegment[]>([]);
  const [roadListSearch, setRoadListSearch] = useState('');
  const [showGlobalRoadsList, setShowGlobalRoadsList] = useState(true);
  const [editingRoadId, setEditingRoadId] = useState<string | null>(null);
  const editingRoadIdRef = useRef<string | null>(null);
  editingRoadIdRef.current = editingRoadId;
  const [editRoadPoints, setEditRoadPoints] = useState<LngLatPoint[]>([]);
  const editRoadPointsRef = useRef<LngLatPoint[]>([]);
  editRoadPointsRef.current = editRoadPoints;
  const [editRoadName, setEditRoadName] = useState('');
  const [editRoadKind, setEditRoadKind] = useState('residential');
  const [editRoadSnapEnabled, setEditRoadSnapEnabled] = useState(true);
  const editRoadSnapRef = useRef(true);
  editRoadSnapRef.current = editRoadSnapEnabled;
  const [savingEditRoad, setSavingEditRoad] = useState(false);
  const [deletingEditRoad, setDeletingEditRoad] = useState(false);
  const [confirmDeleteRoadId, setConfirmDeleteRoadId] = useState<string | null>(null);
  const [editRoadError, setEditRoadError] = useState('');

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) ?? projects[0],
    [projects, activeProjectId],
  );
  const projectClusters = useMemo(
    () => clusters.filter((c) => c.projectId === activeProject?.id),
    [clusters, activeProject],
  );
  const otherClusters = useMemo(
    () => clusters.filter((c) => c.projectId !== activeProject?.id),
    [clusters, activeProject],
  );
  const projectHouseTypes = useMemo(
    () => houseTypes.filter((h) => h.projectId === activeProject?.id),
    [houseTypes, activeProject],
  );
  const otherHouseTypes = useMemo(
    () => houseTypes.filter((h) => h.projectId !== activeProject?.id),
    [houseTypes, activeProject],
  );
  const projectLots = useMemo(
    () => lots.filter((l) => l.projectId === activeProject?.id),
    [lots, activeProject],
  );
  const projectLayers = useMemo(
    () =>
      customLayers
        .filter((ly) => ly.isGlobal || ly.projectId === activeProject?.id)
        .sort((a, b) => a.zIndex - b.zIndex),
    [customLayers, activeProject],
  );

  const selectedLot = useMemo(
    () => lots.find((l) => l.id === selectedLotId) ?? null,
    [lots, selectedLotId],
  );
  const editingLot = useMemo(
    () => (editingLotId ? lots.find((l) => l.id === editingLotId) ?? null : null),
    [lots, editingLotId],
  );

  const draftAreaSqm = useMemo(() => polygonAreaSqm(draftPoints), [draftPoints]);
  const drawAreaSqm = useMemo(() => polygonAreaSqm(drawPoints), [drawPoints]);
  const roadLengthMeters = useMemo(() => polylineLengthMeters(roadPoints), [roadPoints]);
  const editRoadLengthMeters = useMemo(() => polylineLengthMeters(editRoadPoints), [editRoadPoints]);
  const editingRoad = useMemo(
    () => (editingRoadId ? globalRoadSegments.find((s) => s.extId === editingRoadId) ?? null : null),
    [globalRoadSegments, editingRoadId],
  );
  const filteredGlobalRoads = useMemo(() => {
    const q = roadListSearch.trim().toLowerCase();
    if (!q) return globalRoadSegments;
    return globalRoadSegments.filter((seg) => {
      const kindLabel = ROAD_CLASS_OPTIONS.find((o) => o.value === seg.kind)?.label ?? seg.kind;
      return seg.name.toLowerCase().includes(q) || kindLabel.toLowerCase().includes(q) || seg.extId.toLowerCase().includes(q);
    });
  }, [globalRoadSegments, roadListSearch]);

  const drawModeRef = useRef(drawMode);
  drawModeRef.current = drawMode;
  const roadModeRef = useRef(roadMode);
  roadModeRef.current = roadMode;
  const editingLotIdRef = useRef(editingLotId);
  editingLotIdRef.current = editingLotId;
  const canEditRoadsRef = useRef(canEditRoads);
  canEditRoadsRef.current = canEditRoads;

  // Load editable global road segments (from PostGIS API or preview customLayers)
  useEffect(() => {
    let active = true;
    if (isPersisted && canEditRoads) {
      fetchGlobalRoadSegmentsApi()
        .then((segs) => {
          if (active) setGlobalRoadSegments(segs);
        })
        .catch(() => {
          // keep previous list if transient network error
        });
      return () => {
        active = false;
      };
    }
    const globalLayer = customLayers.find((ly) => ly.id === 'custom-roads-global');
    const localSegments: EditableRoadSegment[] = (globalLayer?.features ?? [])
      .filter((f) => f.geometryType === 'LineString' && Array.isArray(f.coords) && f.coords.length >= 2)
      .map((f) => ({
        extId: f.id,
        name: f.name ?? '',
        kind: f.kind ?? 'residential',
        coords: f.coords,
        lengthMeters: Math.round(polylineLengthMeters(f.coords) * 10) / 10,
      }));
    setGlobalRoadSegments(localSegments);
    return () => {
      active = false;
    };
  }, [isPersisted, canEditRoads, customLayers, tileRevision]);

  const updateEditRoadSource = useCallback((points: LngLatPoint[]) => {
    const map = mapRef.current;
    if (!map || !styleLoadedRef.current) return;
    try {
      const src = map.getSource('edit-road-draft-src') as maplibregl.GeoJSONSource | undefined;
      if (src) src.setData(buildRoadDraftGeoJson(points));
    } catch {
      // ignore during teardown
    }
  }, []);

  const startEditingRoad = useCallback(
    (seg: EditableRoadSegment, fly = true) => {
      if (!canEditRoads) return;
      setDrawMode(false);
      setDrawPoints([]);
      setRoadMode(false);
      setRoadPoints([]);
      setActiveSnap(null);
      setEditingLotId(null);
      setDraftPoints([]);
      setSelectedLotId(null);
      setConfirmDeleteRoadId(null);
      setEditRoadError('');
      setEditingRoadId(seg.extId);
      setEditRoadName(seg.name);
      setEditRoadKind(seg.kind || 'residential');
      setEditRoadPoints(clonePoints(seg.coords));
      if (fly && mapRef.current && seg.coords.length >= 2) {
        let minLng = Infinity;
        let maxLng = -Infinity;
        let minLat = Infinity;
        let maxLat = -Infinity;
        for (const p of seg.coords) {
          if (p.lng < minLng) minLng = p.lng;
          if (p.lng > maxLng) maxLng = p.lng;
          if (p.lat < minLat) minLat = p.lat;
          if (p.lat > maxLat) maxLat = p.lat;
        }
        mapRef.current.fitBounds(
          [
            [minLng, minLat],
            [maxLng, maxLat],
          ],
          { padding: 110, maxZoom: 19, duration: 450 },
        );
      }
    },
    [canEditRoads],
  );

  const cancelEditingRoad = useCallback(() => {
    setEditingRoadId(null);
    setEditRoadPoints([]);
    setConfirmDeleteRoadId(null);
    setEditRoadError('');
  }, []);

  const updateDraftSource = useCallback((points: LngLatPoint[]) => {
    const map = mapRef.current;
    if (!map || !styleLoadedRef.current) return;
    try {
      const src = map.getSource('edit-lot-src') as maplibregl.GeoJSONSource | undefined;
      if (src) src.setData(buildDraftGeoJson(points));
    } catch {
      // ignore during teardown
    }
    if (liveAreaRef.current) {
      liveAreaRef.current.textContent = `${polygonAreaSqm(points)} m²`;
    }
  }, []);

  const updateDrawSource = useCallback((points: LngLatPoint[]) => {
    const map = mapRef.current;
    if (!map || !styleLoadedRef.current) return;
    try {
      const src = map.getSource('draw-lot-src') as maplibregl.GeoJSONSource | undefined;
      if (src) src.setData(buildDraftGeoJson(points));
    } catch {
      // ignore during teardown
    }
  }, []);

  const updateRoadSource = useCallback((points: LngLatPoint[]) => {
    const map = mapRef.current;
    if (!map || !styleLoadedRef.current) return;
    try {
      const src = map.getSource('draw-road-src') as maplibregl.GeoJSONSource | undefined;
      if (src) src.setData(buildRoadDraftGeoJson(points));
    } catch {
      // ignore during teardown
    }
  }, []);

  // Pre-select lot passed from Inventaris table "Edit di Peta"
  useEffect(() => {
    if (!initialSelectedLotId) return;
    const target = lots.find((l) => l.id === initialSelectedLotId);
    if (target) {
      if (target.projectId !== activeProjectId) {
        onChangeProject(target.projectId);
      }
      setSelectedLotId(target.id);
      setEditingLotId(target.id);
      setDraftPoints(clonePoints(target.polygonPoints));
      setDrawMode(false);
      setDrawPoints([]);
      setRoadMode(false);
      setRoadPoints([]);
      setActiveSnap(null);
      mapRef.current?.flyTo({
        center: [target.centroidLng, target.centroidLat],
        zoom: 18.5,
        duration: 500,
      });
    }
  }, [initialSelectedLotId]);

  // Initialize MapLibre editor map
  useEffect(() => {
    if (!mapContainerRef.current) return;
    let cancelled = false;
    styleLoadedRef.current = false;
    setMapReady(false);

    const initDefaultCluster = activeProject
      ? clusters.find((c) => c.projectId === activeProject.id && c.isDefault)
      : undefined;
    const startCenter: [number, number] = initDefaultCluster
      ? [initDefaultCluster.centerLng, initDefaultCluster.centerLat]
      : activeProject
        ? [activeProject.centerLng, activeProject.centerLat]
        : [FALLBACK_LOCATION.lng, FALLBACK_LOCATION.lat];
    const startZoom = initDefaultCluster
      ? initDefaultCluster.defaultZoom
      : activeProject?.defaultZoom ?? FALLBACK_LOCATION.zoom;

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: buildLocalBaseStyle(basemapMode),
      center: startCenter,
      zoom: startZoom,
      maxZoom: 21,
      minZoom: 4,
      attributionControl: false,
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'bottom-right');

    const markReady = () => {
      if (cancelled) return;
      styleLoadedRef.current = true;
      setMapReady(true);
      setStyleRevision((r) => r + 1);
    };
    map.on('load', markReady);
    map.on('style.load', markReady);
    mapRef.current = map;

    return () => {
      cancelled = true;
      styleLoadedRef.current = false;
      setMapReady(false);
      labelMarkersRef.current.forEach((m) => m.remove());
      labelMarkersRef.current = [];
      editMarkersRef.current.forEach((m) => m.remove());
      editMarkersRef.current = [];
      drawMarkersRef.current.forEach((m) => m.remove());
      drawMarkersRef.current = [];
      roadMarkersRef.current.forEach((m) => m.remove());
      roadMarkersRef.current = [];
      snapMarkerRef.current?.remove();
      snapMarkerRef.current = null;
      map.remove();
      mapRef.current = null;
    };
  }, [basemapMode]);

  // Fly to default cluster (or active project center) when switched
  useEffect(() => {
    if (!mapRef.current || !activeProject) return;
    const defaultCluster = clusters.find((c) => c.projectId === activeProject.id && c.isDefault);
    if (defaultCluster) {
      mapRef.current.flyTo({
        center: [defaultCluster.centerLng, defaultCluster.centerLat],
        zoom: defaultCluster.defaultZoom,
        duration: 550,
      });
    } else {
      mapRef.current.flyTo({
        center: [activeProject.centerLng, activeProject.centerLat],
        zoom: activeProject.defaultZoom,
        duration: 550,
      });
    }
    setEditingLotId(null);
    setDraftPoints([]);
    setDrawMode(false);
    setDrawPoints([]);
    setRoadMode(false);
    setRoadPoints([]);
    setActiveSnap(null);
  }, [activeProject?.id]);

  // Fit bounds when importing OSM.PBF / GeoJSON layer
  useEffect(() => {
    if (!mapRef.current || !pendingBounds || pendingBounds.length !== 4) return;
    const [minLng, minLat, maxLng, maxLat] = pendingBounds;
    if (Number.isFinite(minLng) && Number.isFinite(minLat) && minLng < maxLng && minLat < maxLat) {
      mapRef.current.fitBounds(
        [
          [minLng, minLat],
          [maxLng, maxLat],
        ],
        { padding: 40, maxZoom: 17.5, duration: 650 },
      );
    }
    onClearPendingBounds?.();
  }, [pendingBounds]);

  // Draw & Road click/mousemove handlers with auto-snapping
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    map.getCanvas().style.cursor = drawMode || roadMode ? 'crosshair' : '';

    const hideSnapMarker = () => {
      snapMarkerRef.current?.remove();
      snapMarkerRef.current = null;
      if (activeSnapRef.current) {
        activeSnapRef.current = null;
        setActiveSnap(null);
      }
    };

    const onMapMouseMove = (e: maplibregl.MapMouseEvent) => {
      if (!roadModeRef.current || !snapEnabledRef.current || e.originalEvent?.altKey) {
        hideSnapMarker();
        return;
      }
      const snap = findNearestRoadSnap(map, e.point, 14);
      if (!snap) {
        hideSnapMarker();
        return;
      }
      activeSnapRef.current = snap;
      setActiveSnap((prev) => {
        if (
          prev &&
          prev.lng === snap.lng &&
          prev.lat === snap.lat &&
          prev.kind === snap.kind &&
          prev.roadName === snap.roadName
        ) {
          return prev;
        }
        return snap;
      });
      if (!snapMarkerRef.current) {
        const el = document.createElement('div');
        el.className = 'pointer-events-none select-none';
        snapMarkerRef.current = new maplibregl.Marker({ element: el, anchor: 'center' })
          .setLngLat([snap.lng, snap.lat])
          .addTo(map);
      } else {
        snapMarkerRef.current.setLngLat([snap.lng, snap.lat]);
      }
      const el = snapMarkerRef.current.getElement();
      el.className =
        snap.kind === 'vertex'
          ? 'w-4 h-4 rounded-full border-2 border-emerald-700 bg-emerald-400/70 shadow-md pointer-events-none'
          : 'w-3.5 h-3.5 rotate-45 border-2 border-sky-700 bg-sky-400/75 shadow-md pointer-events-none';
    };

    const onMapClick = (e: maplibregl.MapMouseEvent) => {
      if (drawModeRef.current) {
        setDrawPoints((prev) => [
          ...prev,
          { lng: roundCoord(e.lngLat.lng), lat: roundCoord(e.lngLat.lat) },
        ]);
        return;
      }
      if (roadModeRef.current) {
        const snap = snapEnabledRef.current && !e.originalEvent?.altKey
          ? findNearestRoadSnap(map, e.point, 14)
          : null;
        const pt = snap
          ? { lng: roundCoord(snap.lng), lat: roundCoord(snap.lat) }
          : { lng: roundCoord(e.lngLat.lng), lat: roundCoord(e.lngLat.lat) };
        setRoadPoints((prev) => [...prev, pt]);
      }
    };

    map.on('click', onMapClick);
    map.on('mousemove', onMapMouseMove);
    return () => {
      hideSnapMarker();
      try {
        map.off('click', onMapClick);
        map.off('mousemove', onMapMouseMove);
      } catch {
        // destroyed
      }
    };
  }, [mapReady, drawMode, roadMode]);

  // Sync layers & kavling polygons
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !activeProject || !styleLoadedRef.current) return;

    const removeIfExists = (id: string) => {
      try {
        if (map.getLayer(id)) map.removeLayer(id);
      } catch {
        // ignore
      }
    };
    const removeSourceIfExists = (id: string) => {
      try {
        if (map.getSource(id)) map.removeSource(id);
      } catch {
        // ignore
      }
    };

    const listeners = {
      click: (_e: maplibregl.MapLayerMouseEvent) => undefined,
      enter: () => undefined,
      leave: () => undefined,
    };

    try {
      removeIfExists('arch-grid-line');
      removeSourceIfExists('arch-grid');
      if (basemapMode === 'minimal') {
        map.addSource('arch-grid', {
          type: 'geojson',
          data: buildArchitecturalGrid(activeProject.centerLng, activeProject.centerLat),
        });
        map.addLayer({
          id: 'arch-grid-line',
          type: 'line',
          source: 'arch-grid',
          minzoom: 13,
          paint: { 'line-color': '#DCE1DA', 'line-width': 0.8 },
        });
      }

      clearCustomMapLayers(map);
      const isOsmBright = basemapMode === 'osm_bright';
      if (mvtEnabled) {
        const hiddenIds = projectLayers.filter((ly) => !ly.visible).map((ly) => ly.id);
        renderOsmBrightMvtLayers(map, activeProject.id, tileRevision, isOsmBright, hiddenIds);
      } else {
        for (const layer of projectLayers) {
          renderOsmBrightLayer(map, layer, isOsmBright);
        }
      }

      // Cluster outlines
      const clusterGeoJson: SimpleGeoJsonCollection = {
        type: 'FeatureCollection',
        features: projectClusters
          .filter((c) => c.boundaryPoints && c.boundaryPoints.length >= 3)
          .map((c) => ({
            type: 'Feature',
            properties: { code: c.code },
            geometry: { type: 'Polygon', coordinates: [ensureClosedRing(c.boundaryPoints!)] },
          })),
      };
      removeIfExists('cluster-outline');
      removeSourceIfExists('clusters-src');
      map.addSource('clusters-src', { type: 'geojson', data: clusterGeoJson });
      map.addLayer({
        id: 'cluster-outline',
        type: 'line',
        source: 'clusters-src',
        paint: {
          'line-color': '#64748B',
          'line-width': 1.2,
          'line-dasharray': [4, 3],
          'line-opacity': 0.7,
        },
      });

      // Lots
      const lotsGeoJson: SimpleGeoJsonCollection = {
        type: 'FeatureCollection',
        features: projectLots.map((l) => ({
          type: 'Feature',
          id: l.id,
          properties: {
            id: l.id,
            status: l.status,
            selected: l.id === selectedLotId ? 1 : 0,
            editing: l.id === editingLotId ? 1 : 0,
          },
          geometry: { type: 'Polygon', coordinates: [ensureClosedRing(l.polygonPoints)] },
        })),
      };

      removeIfExists('lots-selected-outline');
      removeIfExists('lots-outline');
      removeIfExists('lots-fill');
      removeSourceIfExists('lots-src');
      map.addSource('lots-src', { type: 'geojson', data: lotsGeoJson });

      map.addLayer({
        id: 'lots-fill',
        type: 'fill',
        source: 'lots-src',
        paint: {
          'fill-color': [
            'match',
            ['get', 'status'],
            'available',
            LOT_STATUS_META.available.fill,
            'booked',
            LOT_STATUS_META.booked.fill,
            'reserved',
            LOT_STATUS_META.reserved.fill,
            'sold',
            LOT_STATUS_META.sold.fill,
            '#94A3B8',
          ],
          'fill-opacity': [
            'case',
            ['==', ['get', 'editing'], 1],
            0.22,
            ['==', ['get', 'selected'], 1],
            0.9,
            0.75,
          ],
        },
      });
      map.addLayer({
        id: 'lots-outline',
        type: 'line',
        source: 'lots-src',
        paint: { 'line-color': '#FFFFFF', 'line-width': 1.5 },
      });
      map.addLayer({
        id: 'lots-selected-outline',
        type: 'line',
        source: 'lots-src',
        filter: ['all', ['==', ['get', 'selected'], 1], ['==', ['get', 'editing'], 0]],
        paint: { 'line-color': '#0F172A', 'line-width': 3 },
      });

      // Edit draft overlay
      removeIfExists('edit-lot-outline');
      removeIfExists('edit-lot-fill');
      removeSourceIfExists('edit-lot-src');
      map.addSource('edit-lot-src', {
        type: 'geojson',
        data: buildDraftGeoJson(editingLotId ? draftPoints : []),
      });
      map.addLayer({
        id: 'edit-lot-fill',
        type: 'fill',
        source: 'edit-lot-src',
        filter: ['==', ['geometry-type'], 'Polygon'],
        paint: { 'fill-color': '#3D6B57', 'fill-opacity': 0.28 },
      });
      map.addLayer({
        id: 'edit-lot-outline',
        type: 'line',
        source: 'edit-lot-src',
        paint: { 'line-color': '#1F3A2E', 'line-width': 2.5, 'line-dasharray': [2.5, 1.5] },
      });

      // Draw draft overlay
      removeIfExists('draw-lot-outline');
      removeIfExists('draw-lot-fill');
      removeSourceIfExists('draw-lot-src');
      map.addSource('draw-lot-src', {
        type: 'geojson',
        data: buildDraftGeoJson(drawMode ? drawPoints : []),
      });
      map.addLayer({
        id: 'draw-lot-fill',
        type: 'fill',
        source: 'draw-lot-src',
        filter: ['==', ['geometry-type'], 'Polygon'],
        paint: { 'fill-color': '#3D6B57', 'fill-opacity': 0.25 },
      });
      map.addLayer({
        id: 'draw-lot-outline',
        type: 'line',
        source: 'draw-lot-src',
        paint: { 'line-color': '#244235', 'line-width': 2.5, 'line-dasharray': [2.5, 1.5] },
      });

      // Draw new road overlay
      removeIfExists('draw-road-line');
      removeIfExists('draw-road-casing');
      removeSourceIfExists('draw-road-src');
      map.addSource('draw-road-src', {
        type: 'geojson',
        data: buildRoadDraftGeoJson(roadMode ? roadPoints : []),
      });
      map.addLayer({
        id: 'draw-road-casing',
        type: 'line',
        source: 'draw-road-src',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#0F172A', 'line-width': 8, 'line-opacity': 0.85 },
      });
      map.addLayer({
        id: 'draw-road-line',
        type: 'line',
        source: 'draw-road-src',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#FDE047', 'line-width': 4.5, 'line-dasharray': [2, 1.2] },
      });

      // Editable global roads interactive hit overlay
      const editableGlobalLayerVisible =
        customLayers.find((ly) => ly.id === 'custom-roads-global')?.visible ?? true;
      const editableRoadsGeoJson: SimpleGeoJsonCollection = {
        type: 'FeatureCollection',
        features: editableGlobalLayerVisible
          ? globalRoadSegments.map((seg) => ({
              type: 'Feature',
              properties: {
                extId: seg.extId,
                name: seg.name,
                kind: seg.kind,
                editing: seg.extId === editingRoadId ? 1 : 0,
              },
              geometry: {
                type: 'LineString',
                coordinates: seg.coords.map((p) => [p.lng, p.lat]),
              },
            }))
          : [],
      };
      removeIfExists('editable-roads-global-highlight');
      removeIfExists('editable-roads-global-hit');
      removeSourceIfExists('editable-roads-global-src');
      map.addSource('editable-roads-global-src', {
        type: 'geojson',
        data: editableRoadsGeoJson,
      });
      map.addLayer({
        id: 'editable-roads-global-highlight',
        type: 'line',
        source: 'editable-roads-global-src',
        filter: ['==', ['get', 'editing'], 0],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#3D6B57', 'line-width': 2.5, 'line-opacity': 0.55 },
      });
      map.addLayer({
        id: 'editable-roads-global-hit',
        type: 'line',
        source: 'editable-roads-global-src',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#3D6B57', 'line-width': 16, 'line-opacity': 0.01 },
      });

      // Active edited road draft overlay
      removeIfExists('edit-road-draft-line');
      removeIfExists('edit-road-draft-casing');
      removeSourceIfExists('edit-road-draft-src');
      map.addSource('edit-road-draft-src', {
        type: 'geojson',
        data: buildRoadDraftGeoJson(editingRoadId ? editRoadPoints : []),
      });
      map.addLayer({
        id: 'edit-road-draft-casing',
        type: 'line',
        source: 'edit-road-draft-src',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#0F172A', 'line-width': 9, 'line-opacity': 0.9 },
      });
      map.addLayer({
        id: 'edit-road-draft-line',
        type: 'line',
        source: 'edit-road-draft-src',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#38BDF8', 'line-width': 4.5, 'line-dasharray': [2.2, 1.2] },
      });

      listeners.click = (e: maplibregl.MapLayerMouseEvent) => {
        if (drawModeRef.current || roadModeRef.current || editingLotIdRef.current || editingRoadIdRef.current) return;
        const id = e.features?.[0]?.properties?.id;
        if (typeof id === 'string') setSelectedLotId(id);
      };
      listeners.enter = () => {
        if (!drawModeRef.current && !roadModeRef.current && !editingLotIdRef.current && !editingRoadIdRef.current) {
          map.getCanvas().style.cursor = 'pointer';
        }
      };
      listeners.leave = () => {
        if (!drawModeRef.current && !roadModeRef.current) map.getCanvas().style.cursor = '';
      };

      const onRoadClick = (e: maplibregl.MapLayerMouseEvent) => {
        if (!canEditRoadsRef.current) return;
        if (drawModeRef.current || roadModeRef.current || editingLotIdRef.current) return;
        const extId = e.features?.[0]?.properties?.extId;
        if (typeof extId === 'string') {
          const found = globalRoadSegments.find((s) => s.extId === extId);
          if (found) startEditingRoad(found, false);
        }
      };

      map.on('click', 'lots-fill', listeners.click);
      map.on('mouseenter', 'lots-fill', listeners.enter);
      map.on('mouseleave', 'lots-fill', listeners.leave);
      map.on('click', 'editable-roads-global-hit', onRoadClick);
      map.on('mouseenter', 'editable-roads-global-hit', listeners.enter);
      map.on('mouseleave', 'editable-roads-global-hit', listeners.leave);

      return () => {
        try {
          map.off('click', 'lots-fill', listeners.click);
          map.off('mouseenter', 'lots-fill', listeners.enter);
          map.off('mouseleave', 'lots-fill', listeners.leave);
          map.off('click', 'editable-roads-global-hit', onRoadClick);
          map.off('mouseenter', 'editable-roads-global-hit', listeners.enter);
          map.off('mouseleave', 'editable-roads-global-hit', listeners.leave);
        } catch {
          // destroyed
        }
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('Style is not done loading')) {
        const retry = () => setStyleRevision((r) => r + 1);
        map.once('idle', retry);
        return () => {
          map.off('idle', retry);
        };
      }
      console.warn('Editor map notice:', msg);
    }

    return () => undefined;
  }, [mapReady, styleRevision, activeProject, projectClusters, projectLayers, projectLots, customLayers, selectedLotId, editingLotId, drawMode, drawPoints, roadMode, roadPoints, globalRoadSegments, editingRoadId, editRoadPoints, basemapMode, mvtEnabled, tileRevision, startEditingRoad]);

  useEffect(() => {
    if (!mapReady || !editingLotId) return;
    updateDraftSource(draftPoints);
  }, [mapReady, editingLotId, draftPoints, updateDraftSource]);

  // Unit Code HTML Markers
  useEffect(() => {
    const map = mapRef.current;
    labelMarkersRef.current.forEach((m) => m.remove());
    labelMarkersRef.current = [];
    if (!map || !mapReady) return;

    const updateZoomVisibility = () => {
      const visible = map.getZoom() >= 15.5;
      for (const m of labelMarkersRef.current) {
        m.getElement().style.display = visible ? '' : 'none';
      }
    };

    const markers: maplibregl.Marker[] = [];
    for (const lot of projectLots) {
      if (editingLotId && lot.id === editingLotId) continue;
      const isSelected = lot.id === selectedLotId;
      const el = document.createElement('button');
      el.type = 'button';
      el.textContent = lot.code;
      el.className = isSelected
        ? 'font-mono text-[10px] font-bold leading-none px-1.5 py-0.5 rounded bg-[#0F172A] text-white border border-white shadow-sm cursor-pointer select-none whitespace-nowrap'
        : 'font-mono text-[10px] font-semibold leading-none px-1.5 py-0.5 rounded bg-white/92 text-[#0F172A] border border-black/10 shadow-xs hover:bg-white cursor-pointer select-none whitespace-nowrap';
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (drawModeRef.current || roadModeRef.current || editingLotIdRef.current) return;
        setSelectedLotId(lot.id);
      });
      markers.push(
        new maplibregl.Marker({ element: el, anchor: 'center' })
          .setLngLat([lot.centroidLng, lot.centroidLat])
          .addTo(map),
      );
    }
    labelMarkersRef.current = markers;
    updateZoomVisibility();
    map.on('zoomend', updateZoomVisibility);

    return () => {
      map.off('zoomend', updateZoomVisibility);
      markers.forEach((m) => m.remove());
      labelMarkersRef.current = [];
    };
  }, [mapReady, projectLots, selectedLotId, editingLotId, basemapMode]);

  // Interactive draggable vertex, midpoint (+) with live distance labels, and Move handles
  useEffect(() => {
    const map = mapRef.current;
    editMarkersRef.current.forEach((m) => m.remove());
    editMarkersRef.current = [];
    if (!map || !mapReady || !editingLotId || draftPoints.length < 3) return;

    const markers: maplibregl.Marker[] = [];
    const vertexMarkers: maplibregl.Marker[] = [];
    const midMarkers: maplibregl.Marker[] = [];
    const distLabels: HTMLSpanElement[] = [];
    let moveMarker: maplibregl.Marker | null = null;

    const refreshMidAndCenter = (pts: LngLatPoint[]) => {
      for (let i = 0; i < pts.length; i += 1) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        const mp = midpoint(a, b);
        midMarkers[i]?.setLngLat([mp.lng, mp.lat]);
        if (distLabels[i]) {
          distLabels[i].textContent = formatDistanceM(distanceMeters(a, b));
        }
      }
      if (moveMarker) {
        const c = getCentroid(pts);
        moveMarker.setLngLat([c.lng, c.lat]);
      }
    };

    draftPoints.forEach((pt, idx) => {
      const el = document.createElement('div');
      el.title = `Geser titik sudut #${idx + 1}`;
      el.className =
        'w-4 h-4 rounded-full bg-white border-[2.5px] border-[#244235] shadow-md cursor-grab active:cursor-grabbing hover:scale-110 transition-transform';
      const marker = new maplibregl.Marker({ element: el, draggable: true, anchor: 'center' })
        .setLngLat([pt.lng, pt.lat])
        .addTo(map);
      marker.on('drag', () => {
        const p = marker.getLngLat();
        const nextPts = draftPointsRef.current.map((item, i) =>
          i === idx ? { lng: roundCoord(p.lng), lat: roundCoord(p.lat) } : item,
        );
        draftPointsRef.current = nextPts;
        updateDraftSource(nextPts);
        refreshMidAndCenter(nextPts);
      });
      marker.on('dragend', () => setDraftPoints(clonePoints(draftPointsRef.current)));
      vertexMarkers.push(marker);
      markers.push(marker);
    });

    draftPoints.forEach((pt, idx) => {
      const nextPt = draftPoints[(idx + 1) % draftPoints.length];
      const mp = midpoint(pt, nextPt);
      const wrap = document.createElement('div');
      wrap.className = 'flex flex-col items-center gap-0.5 pointer-events-none select-none';

      const distEl = document.createElement('span');
      distEl.textContent = formatDistanceM(distanceMeters(pt, nextPt));
      distEl.className =
        'px-1.5 py-0.5 rounded bg-white/95 text-[#0F172A] border border-[#244235]/35 font-mono text-[10px] font-semibold leading-none shadow-xs whitespace-nowrap';
      distLabels.push(distEl);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = '+';
      btn.title = 'Tambah titik sudut';
      btn.className =
        'pointer-events-auto w-4 h-4 rounded-full bg-[#EAF1ED] border border-[#3D6B57] text-[#244235] text-[11px] font-bold leading-none flex items-center justify-center shadow-xs hover:bg-[#3D6B57] hover:text-white cursor-pointer';
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const current = draftPointsRef.current;
        const inserted = midpoint(current[idx], current[(idx + 1) % current.length]);
        setDraftPoints([...current.slice(0, idx + 1), inserted, ...current.slice(idx + 1)]);
      });

      wrap.appendChild(distEl);
      wrap.appendChild(btn);
      const marker = new maplibregl.Marker({ element: wrap, anchor: 'center' })
        .setLngLat([mp.lng, mp.lat])
        .addTo(map);
      midMarkers.push(marker);
      markers.push(marker);
    });

    const center = getCentroid(draftPoints);
    const moveEl = document.createElement('div');
    moveEl.title = 'Geser seluruh poligon';
    moveEl.className =
      'w-8 h-8 rounded-full bg-[#3D6B57] text-white border-2 border-white shadow-lg flex items-center justify-center cursor-move hover:bg-[#2F5444]';
    moveEl.innerHTML =
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="5 9 2 12 5 15"/><polyline points="9 5 12 2 15 5"/><polyline points="15 19 12 22 9 19"/><polyline points="19 9 22 12 19 15"/><line x1="2" y1="12" x2="22" y2="12"/><line x1="12" y1="2" x2="12" y2="22"/></svg>';

    let startLngLat: maplibregl.LngLat | null = null;
    let snapshot: LngLatPoint[] = [];

    moveMarker = new maplibregl.Marker({ element: moveEl, draggable: true, anchor: 'center' })
      .setLngLat([center.lng, center.lat])
      .addTo(map);
    moveMarker.on('dragstart', () => {
      startLngLat = moveMarker!.getLngLat();
      snapshot = clonePoints(draftPointsRef.current);
    });
    moveMarker.on('drag', () => {
      if (!startLngLat) return;
      const curr = moveMarker!.getLngLat();
      const dLng = curr.lng - startLngLat.lng;
      const dLat = curr.lat - startLngLat.lat;
      const translated = snapshot.map((p) => ({
        lng: roundCoord(p.lng + dLng),
        lat: roundCoord(p.lat + dLat),
      }));
      draftPointsRef.current = translated;
      updateDraftSource(translated);
      translated.forEach((p, i) => vertexMarkers[i]?.setLngLat([p.lng, p.lat]));
      refreshMidAndCenter(translated);
    });
    moveMarker.on('dragend', () => {
      setDraftPoints(clonePoints(draftPointsRef.current));
      startLngLat = null;
    });

    markers.push(moveMarker);
    editMarkersRef.current = markers;

    return () => {
      markers.forEach((m) => m.remove());
      editMarkersRef.current = [];
    };
  }, [mapReady, editingLotId, draftPoints.length, editMarkerVersion, basemapMode, updateDraftSource]);

  // Interactive draggable draw markers + midpoint (+) insert + live edge distance labels (meters)
  useEffect(() => {
    const map = mapRef.current;
    drawMarkersRef.current.forEach((m) => m.remove());
    drawMarkersRef.current = [];
    if (!map || !mapReady || !drawMode || !drawPoints.length) return;

    const markers: maplibregl.Marker[] = [];
    const midMarkers: maplibregl.Marker[] = [];
    const distLabels: HTMLSpanElement[] = [];

    const edgeCount = drawPoints.length >= 3 ? drawPoints.length : drawPoints.length >= 2 ? 1 : 0;

    const refreshDrawMidpoints = (pts: LngLatPoint[]) => {
      const count = pts.length >= 3 ? pts.length : pts.length >= 2 ? 1 : 0;
      for (let i = 0; i < count; i += 1) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        const mp = midpoint(a, b);
        midMarkers[i]?.setLngLat([mp.lng, mp.lat]);
        if (distLabels[i]) {
          distLabels[i].textContent = formatDistanceM(distanceMeters(a, b));
        }
      }
    };

    drawPoints.forEach((pt, idx) => {
      const el = document.createElement('div');
      el.textContent = String(idx + 1);
      el.title = `Geser titik #${idx + 1}${drawPoints.length > 3 ? ' (klik kanan untuk hapus)' : ''}`;
      el.className =
        'w-5 h-5 rounded-full bg-[#3D6B57] text-white text-[10px] font-mono font-bold border-2 border-white shadow-md flex items-center justify-center cursor-grab active:cursor-grabbing hover:scale-110 transition-transform';
      el.addEventListener('click', (ev) => ev.stopPropagation());
      el.addEventListener('contextmenu', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        if (drawPointsRef.current.length > 3) {
          setDrawPoints(drawPointsRef.current.filter((_, i) => i !== idx));
        }
      });

      const marker = new maplibregl.Marker({ element: el, draggable: true, anchor: 'center' })
        .setLngLat([pt.lng, pt.lat])
        .addTo(map);
      marker.on('drag', () => {
        const p = marker.getLngLat();
        const nextPts = drawPointsRef.current.map((item, i) =>
          i === idx ? { lng: roundCoord(p.lng), lat: roundCoord(p.lat) } : item,
        );
        drawPointsRef.current = nextPts;
        updateDrawSource(nextPts);
        refreshDrawMidpoints(nextPts);
      });
      marker.on('dragend', () => {
        setDrawPoints(clonePoints(drawPointsRef.current));
      });
      markers.push(marker);
    });

    for (let i = 0; i < edgeCount; i += 1) {
      const a = drawPoints[i];
      const b = drawPoints[(i + 1) % drawPoints.length];
      const mp = midpoint(a, b);
      const wrap = document.createElement('div');
      wrap.className = 'flex flex-col items-center gap-0.5 pointer-events-none select-none';

      const distEl = document.createElement('span');
      distEl.textContent = formatDistanceM(distanceMeters(a, b));
      distEl.className =
        'px-1.5 py-0.5 rounded bg-white/95 text-[#0F172A] border border-[#3D6B57]/45 font-mono text-[10px] font-semibold leading-none shadow-xs whitespace-nowrap';
      distLabels.push(distEl);

      wrap.appendChild(distEl);
      if (drawPoints.length >= 3) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = '+';
        btn.title = 'Sisipkan titik di antara dua sudut ini';
        btn.className =
          'pointer-events-auto w-4 h-4 rounded-full bg-[#EAF1ED] border border-[#3D6B57] text-[#244235] text-[11px] font-bold leading-none flex items-center justify-center shadow-xs hover:bg-[#3D6B57] hover:text-white cursor-pointer';
        btn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const current = drawPointsRef.current;
          const inserted = midpoint(current[i], current[(i + 1) % current.length]);
          setDrawPoints([...current.slice(0, i + 1), inserted, ...current.slice(i + 1)]);
        });
        wrap.appendChild(btn);
      }

      const marker = new maplibregl.Marker({ element: wrap, anchor: 'center' })
        .setLngLat([mp.lng, mp.lat])
        .addTo(map);
      midMarkers.push(marker);
      markers.push(marker);
    }

    drawMarkersRef.current = markers;
    return () => {
      markers.forEach((m) => m.remove());
      drawMarkersRef.current = [];
    };
  }, [mapReady, drawMode, drawPoints, basemapMode, updateDrawSource]);

  // Interactive draggable road vertex markers + live segment distance labels (meters)
  useEffect(() => {
    const map = mapRef.current;
    roadMarkersRef.current.forEach((m) => m.remove());
    roadMarkersRef.current = [];
    if (!map || !mapReady || !roadMode || !roadPoints.length) return;

    const markers: maplibregl.Marker[] = [];
    const midMarkers: maplibregl.Marker[] = [];
    const distLabels: HTMLSpanElement[] = [];

    const refreshRoadMidpoints = (pts: LngLatPoint[]) => {
      for (let i = 0; i < pts.length - 1; i += 1) {
        const mp = midpoint(pts[i], pts[i + 1]);
        midMarkers[i]?.setLngLat([mp.lng, mp.lat]);
        if (distLabels[i]) {
          distLabels[i].textContent = formatDistanceM(distanceMeters(pts[i], pts[i + 1]));
        }
      }
    };

    roadPoints.forEach((pt, idx) => {
      const el = document.createElement('div');
      el.textContent = String(idx + 1);
      el.title = `Geser titik jalan #${idx + 1}${roadPoints.length > 2 ? ' (klik kanan untuk hapus)' : ''}`;
      el.className =
        'w-5 h-5 rounded-full bg-[#0F172A] text-[#FDE047] text-[10px] font-mono font-bold border-2 border-white shadow-md flex items-center justify-center cursor-grab active:cursor-grabbing hover:scale-110 transition-transform';
      el.addEventListener('click', (ev) => ev.stopPropagation());
      el.addEventListener('contextmenu', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        if (roadPointsRef.current.length > 2) {
          setRoadPoints(roadPointsRef.current.filter((_, i) => i !== idx));
        }
      });

      const marker = new maplibregl.Marker({ element: el, draggable: true, anchor: 'center' })
        .setLngLat([pt.lng, pt.lat])
        .addTo(map);
      marker.on('drag', () => {
        const p = marker.getLngLat();
        const ptScreen = map.project([p.lng, p.lat]);
        const snap = snapEnabledRef.current
          ? findNearestRoadSnap(map, ptScreen, 12)
          : null;
        const target = snap
          ? { lng: roundCoord(snap.lng), lat: roundCoord(snap.lat) }
          : { lng: roundCoord(p.lng), lat: roundCoord(p.lat) };
        if (snap) marker.setLngLat([target.lng, target.lat]);
        const nextPts = roadPointsRef.current.map((item, i) => (i === idx ? target : item));
        roadPointsRef.current = nextPts;
        updateRoadSource(nextPts);
        refreshRoadMidpoints(nextPts);
      });
      marker.on('dragend', () => {
        setRoadPoints(clonePoints(roadPointsRef.current));
      });
      markers.push(marker);
    });

    for (let i = 0; i < roadPoints.length - 1; i += 1) {
      const a = roadPoints[i];
      const b = roadPoints[i + 1];
      const mp = midpoint(a, b);
      const wrap = document.createElement('div');
      wrap.className = 'flex flex-col items-center gap-0.5 pointer-events-none select-none';

      const distEl = document.createElement('span');
      distEl.textContent = formatDistanceM(distanceMeters(a, b));
      distEl.className =
        'px-1.5 py-0.5 rounded bg-[#0F172A]/90 text-[#FDE047] font-mono text-[10px] font-semibold leading-none shadow-xs whitespace-nowrap';
      distLabels.push(distEl);
      wrap.appendChild(distEl);

      const marker = new maplibregl.Marker({ element: wrap, anchor: 'center' })
        .setLngLat([mp.lng, mp.lat])
        .addTo(map);
      midMarkers.push(marker);
      markers.push(marker);
    }

    roadMarkersRef.current = markers;
    return () => {
      markers.forEach((m) => m.remove());
      roadMarkersRef.current = [];
    };
  }, [mapReady, roadMode, roadPoints, basemapMode, updateRoadSource]);

  // Interactive draggable markers for editing an existing global road segment
  useEffect(() => {
    const map = mapRef.current;
    editRoadMarkersRef.current.forEach((m) => m.remove());
    editRoadMarkersRef.current = [];
    if (!map || !mapReady || !editingRoadId || !editRoadPoints.length) return;

    const markers: maplibregl.Marker[] = [];
    const midMarkers: maplibregl.Marker[] = [];
    const distLabels: HTMLSpanElement[] = [];

    const refreshMidpoints = (pts: LngLatPoint[]) => {
      for (let i = 0; i < pts.length - 1; i += 1) {
        const mp = midpoint(pts[i], pts[i + 1]);
        midMarkers[i]?.setLngLat([mp.lng, mp.lat]);
        if (distLabels[i]) {
          distLabels[i].textContent = formatDistanceM(distanceMeters(pts[i], pts[i + 1]));
        }
      }
    };

    editRoadPoints.forEach((pt, idx) => {
      const el = document.createElement('div');
      el.textContent = String(idx + 1);
      el.title = `Geser titik jalan #${idx + 1}${editRoadPoints.length > 2 ? ' (klik kanan untuk hapus)' : ''}`;
      el.className =
        'w-5 h-5 rounded-full bg-[#0F172A] text-[#38BDF8] text-[10px] font-mono font-bold border-2 border-white shadow-md flex items-center justify-center cursor-grab active:cursor-grabbing hover:scale-110 transition-transform';
      el.addEventListener('click', (ev) => ev.stopPropagation());
      el.addEventListener('contextmenu', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        if (editRoadPointsRef.current.length > 2) {
          setEditRoadPoints(editRoadPointsRef.current.filter((_, i) => i !== idx));
        }
      });

      const marker = new maplibregl.Marker({ element: el, draggable: true, anchor: 'center' })
        .setLngLat([pt.lng, pt.lat])
        .addTo(map);
      marker.on('drag', () => {
        const p = marker.getLngLat();
        const ptScreen = map.project([p.lng, p.lat]);
        const snap = editRoadSnapRef.current
          ? findNearestRoadSnap(map, ptScreen, 12)
          : null;
        const target = snap
          ? { lng: roundCoord(snap.lng), lat: roundCoord(snap.lat) }
          : { lng: roundCoord(p.lng), lat: roundCoord(p.lat) };
        if (snap) marker.setLngLat([target.lng, target.lat]);
        const nextPts = editRoadPointsRef.current.map((item, i) => (i === idx ? target : item));
        editRoadPointsRef.current = nextPts;
        updateEditRoadSource(nextPts);
        refreshMidpoints(nextPts);
      });
      marker.on('dragend', () => {
        setEditRoadPoints(clonePoints(editRoadPointsRef.current));
      });
      markers.push(marker);
    });

    for (let i = 0; i < editRoadPoints.length - 1; i += 1) {
      const a = editRoadPoints[i];
      const b = editRoadPoints[i + 1];
      const mp = midpoint(a, b);
      const wrap = document.createElement('button');
      wrap.type = 'button';
      wrap.title = 'Klik untuk menyisipkan titik baru di tengah segmen';
      wrap.className = 'flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#0F172A]/90 hover:bg-[#3D6B57] text-[#38BDF8] hover:text-white font-mono text-[10px] font-semibold leading-none shadow-xs whitespace-nowrap cursor-pointer transition-colors';
      const distEl = document.createElement('span');
      distEl.textContent = formatDistanceM(distanceMeters(a, b));
      distLabels.push(distEl);
      wrap.appendChild(distEl);
      const plusEl = document.createElement('span');
      plusEl.textContent = '+';
      plusEl.className = 'text-white/80 font-bold';
      wrap.appendChild(plusEl);
      wrap.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const curr = editRoadPointsRef.current;
        if (curr.length <= i + 1) return;
        const inserted = midpoint(curr[i], curr[i + 1]);
        const next = [...curr.slice(0, i + 1), inserted, ...curr.slice(i + 1)];
        setEditRoadPoints(next);
      });

      const marker = new maplibregl.Marker({ element: wrap, anchor: 'center' })
        .setLngLat([mp.lng, mp.lat])
        .addTo(map);
      midMarkers.push(marker);
      markers.push(marker);
    }

    editRoadMarkersRef.current = markers;
    return () => {
      markers.forEach((m) => m.remove());
      editRoadMarkersRef.current = [];
    };
  }, [mapReady, editingRoadId, editRoadPoints, basemapMode, updateEditRoadSource]);

  const handleSaveEditedRoad = async () => {
    if (!editingRoadId || !onUpdateGlobalRoadSegment || editRoadPoints.length < 2) return;
    setSavingEditRoad(true);
    setEditRoadError('');
    try {
      const updated = await onUpdateGlobalRoadSegment({
        extId: editingRoadId,
        name: editRoadName.trim(),
        kind: editRoadKind,
        coords: clonePoints(editRoadPoints),
      });
      setGlobalRoadSegments((prev) =>
        prev.map((s) =>
          s.extId === editingRoadId
            ? {
                ...s,
                name: updated.name,
                kind: updated.kind,
                coords: updated.coords,
                lengthMeters: updated.lengthMeters || Math.round(polylineLengthMeters(updated.coords) * 10) / 10,
              }
            : s,
        ),
      );
      setEditingRoadId(null);
      setEditRoadPoints([]);
      setConfirmDeleteRoadId(null);
    } catch (err) {
      setEditRoadError(err instanceof Error ? err.message : 'Gagal menyimpan perubahan jalan.');
    } finally {
      setSavingEditRoad(false);
    }
  };

  const handleConfirmDeleteRoad = async (extId: string) => {
    if (!onDeleteGlobalRoadSegment) return;
    setDeletingEditRoad(true);
    setEditRoadError('');
    try {
      await onDeleteGlobalRoadSegment(extId);
      setGlobalRoadSegments((prev) => prev.filter((s) => s.extId !== extId));
      setConfirmDeleteRoadId(null);
      if (editingRoadId === extId) {
        setEditingRoadId(null);
        setEditRoadPoints([]);
      }
    } catch (err) {
      setEditRoadError(err instanceof Error ? err.message : 'Gagal menghapus ruas jalan.');
    } finally {
      setDeletingEditRoad(false);
    }
  };

  const handleAddVertexToEditingRoad = () => {
    if (editRoadPoints.length < 2) return;
    let longestIdx = 0;
    let longestDist = -1;
    for (let i = 0; i < editRoadPoints.length - 1; i += 1) {
      const d = distanceMeters(editRoadPoints[i], editRoadPoints[i + 1]);
      if (d > longestDist) {
        longestDist = d;
        longestIdx = i;
      }
    }
    const inserted = midpoint(editRoadPoints[longestIdx], editRoadPoints[longestIdx + 1]);
    setEditRoadPoints([
      ...editRoadPoints.slice(0, longestIdx + 1),
      inserted,
      ...editRoadPoints.slice(longestIdx + 1),
    ]);
  };

  const handleSaveGeometry = async () => {
    if (!editingLot || draftPoints.length < 3) return;
    setSavingGeometry(true);
    try {
      const cleaned = clonePoints(draftPoints);
      const centroid = getCentroid(cleaned);
      const nextArea = autoUpdateArea ? Math.max(10, polygonAreaSqm(cleaned)) : editingLot.landArea;
      const { createdAt: _c, updatedAt: _u, ...rest } = editingLot;
      await onSaveLot({
        ...rest,
        polygonPoints: cleaned,
        centroidLng: centroid.lng,
        centroidLat: centroid.lat,
        landArea: nextArea,
      });
      setEditingLotId(null);
      setDraftPoints([]);
    } finally {
      setSavingGeometry(false);
    }
  };

  const handleFinishDraw = () => {
    if (drawPoints.length < 3) return;
    const defaultClusterId = projectClusters[0]?.id ?? clusters[0]?.id ?? '';
    const defaultHt = projectHouseTypes[0] ?? houseTypes[0];
    setShowQuickCluster(false);
    setShowQuickHouseType(false);
    setQuickCreateError('');
    setNewLotForm({
      clusterId: defaultClusterId,
      houseTypeId: defaultHt?.id ?? '',
      block: 'A',
      unitNumber: String(projectLots.length + 1).padStart(2, '0'),
      orientation: 'Utara',
      price: defaultHt?.basePrice ?? 1_200_000_000,
      status: 'available',
      assignedSalesName: 'Tim Sales NusaLahan',
      notes: 'Kavling digambar melalui Editor Admin.',
    });
    setShowNewLotModal(true);
  };

  const handleQuickCreateCluster = async () => {
    if (!activeProject || !onSaveCluster) return;
    const name = quickClusterForm.name.trim();
    const code = quickClusterForm.code.trim().toUpperCase() || name.slice(0, 4).toUpperCase();
    if (!name) {
      setQuickCreateError('Nama lokasi proyek wajib diisi.');
      return;
    }
    setSavingQuickCluster(true);
    setQuickCreateError('');
    try {
      const id = sanitizeId(`cls-${activeProject.id}-${code}-${Date.now().toString().slice(-4)}`);
      const centroid = drawPoints.length >= 3 ? getCentroid(drawPoints) : { lng: activeProject.centerLng, lat: activeProject.centerLat };
      const created = await onSaveCluster({
        id,
        projectId: activeProject.id,
        name,
        code,
        centerLng: centroid.lng,
        centerLat: centroid.lat,
        defaultZoom: 17.5,
      });
      setNewLotForm((f) => ({ ...f, clusterId: created.id }));
      setQuickClusterForm({ name: '', code: '' });
      setShowQuickCluster(false);
    } catch (err) {
      setQuickCreateError(err instanceof Error ? err.message : 'Gagal membuat lokasi proyek baru.');
    } finally {
      setSavingQuickCluster(false);
    }
  };

  const handleQuickCreateHouseType = async () => {
    if (!activeProject || !onSaveHouseType) return;
    const name = quickHouseTypeForm.name.trim();
    const code = quickHouseTypeForm.code.trim().toUpperCase() || `T${quickHouseTypeForm.buildingArea}`;
    if (!name) {
      setQuickCreateError('Nama tipe rumah wajib diisi.');
      return;
    }
    setSavingQuickHouseType(true);
    setQuickCreateError('');
    try {
      const id = sanitizeId(`ht-${activeProject.id}-${code}-${Date.now().toString().slice(-4)}`);
      const estArea = Math.max(36, polygonAreaSqm(drawPoints) || 72);
      const created = await onSaveHouseType({
        id,
        projectId: activeProject.id,
        name,
        code,
        buildingArea: Math.max(18, Number(quickHouseTypeForm.buildingArea) || 45),
        landArea: estArea,
        bedrooms: 2,
        bathrooms: 1,
        floors: 1,
        carport: 1,
        electricityVa: 1300,
        basePrice: Math.max(100_000_000, Number(quickHouseTypeForm.basePrice) || 850_000_000),
      });
      setNewLotForm((f) => ({ ...f, houseTypeId: created.id, price: created.basePrice }));
      setQuickHouseTypeForm({ name: '', code: '', buildingArea: 45, basePrice: 850_000_000 });
      setShowQuickHouseType(false);
    } catch (err) {
      setQuickCreateError(err instanceof Error ? err.message : 'Gagal membuat tipe rumah baru.');
    } finally {
      setSavingQuickHouseType(false);
    }
  };

  const handleCreateDrawnLot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject || drawPoints.length < 3) return;
    const clusterId = newLotForm.clusterId || projectClusters[0]?.id || clusters[0]?.id || '';
    const houseTypeId = newLotForm.houseTypeId || projectHouseTypes[0]?.id || houseTypes[0]?.id || '';
    if (!clusterId || !houseTypeId) {
      setQuickCreateError('Pilih atau buat Lokasi Proyek dan Tipe Rumah terlebih dahulu.');
      return;
    }
    const cleaned = clonePoints(drawPoints);
    const centroid = getCentroid(cleaned);
    const area = Math.max(10, polygonAreaSqm(cleaned));
    const ht = houseTypes.find((h) => h.id === houseTypeId);
    const block = newLotForm.block.trim().toUpperCase() || 'A';
    const unitNum = newLotForm.unitNumber.trim() || '01';
    const code = `${block}-${unitNum}`;
    const id = sanitizeId(
      `lot-${clusterId.replace('cls-', '')}-${block}-${unitNum}-${Date.now().toString().slice(-4)}`,
    );

    setSavingGeometry(true);
    try {
      await onSaveLot({
        id,
        projectId: activeProject.id,
        clusterId,
        houseTypeId,
        block,
        unitNumber: unitNum,
        code,
        landArea: area,
        buildingArea: ht?.buildingArea ?? Math.round(area * 0.6),
        orientation: newLotForm.orientation,
        price: Math.max(100_000_000, Number(newLotForm.price) || 1_200_000_000),
        status: newLotForm.status,
        notes: newLotForm.notes.trim(),
        polygonPoints: cleaned,
        centroidLng: centroid.lng,
        centroidLat: centroid.lat,
        activeBookingId: null,
        assignedSalesName: newLotForm.assignedSalesName.trim() || 'Tim Sales NusaLahan',
      });
      setShowNewLotModal(false);
      setDrawMode(false);
      setDrawPoints([]);
      setSelectedLotId(id);
    } finally {
      setSavingGeometry(false);
    }
  };

  const handleRefreshLayers = async () => {
    setRefreshingLayers(true);
    try {
      await onRefreshDefaultLayers();
    } finally {
      setRefreshingLayers(false);
    }
  };

  const handleRotateEditingLot = (deltaDeg: number) => {
    if (!editingLot || draftPointsRef.current.length < 3) return;
    const rotated = rotatePolygonPoints(draftPointsRef.current, deltaDeg);
    draftPointsRef.current = rotated;
    updateDraftSource(rotated);
    setDraftPoints(rotated);
    setEditMarkerVersion((v) => v + 1);
  };

  const handleOpenEditInfo = (lot: Lot) => {
    setEditInfoLot(lot);
    setEditInfoPoints(clonePoints(lot.polygonPoints));
    setEditInfoAutoArea(true);
    setEditInfoForm({
      clusterId: lot.clusterId,
      houseTypeId: lot.houseTypeId,
      block: lot.block,
      unitNumber: lot.unitNumber,
      landArea: lot.landArea,
      buildingArea: lot.buildingArea,
      orientation: lot.orientation,
      price: lot.price,
      status: lot.status,
      assignedSalesName: lot.assignedSalesName ?? '',
      notes: lot.notes ?? '',
    });
  };

  const handleSubmitEditInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editInfoLot) return;
    setSavingEditInfo(true);
    try {
      const block = editInfoForm.block.trim().toUpperCase() || editInfoLot.block;
      const unitNumber = editInfoForm.unitNumber.trim() || editInfoLot.unitNumber;
      const cleanedPoints =
        editInfoPoints.length >= 3 ? clonePoints(editInfoPoints) : clonePoints(editInfoLot.polygonPoints);
      const centroid = getCentroid(cleanedPoints);
      const computedArea = polygonAreaSqm(cleanedPoints);
      const nextLandArea =
        editInfoAutoArea && computedArea >= 10
          ? computedArea
          : Math.max(10, Number(editInfoForm.landArea) || editInfoLot.landArea);
      const { createdAt: _c, updatedAt: _u, ...rest } = editInfoLot;
      await onSaveLot({
        ...rest,
        clusterId: editInfoForm.clusterId || editInfoLot.clusterId,
        houseTypeId: editInfoForm.houseTypeId || editInfoLot.houseTypeId,
        block,
        unitNumber,
        code: `${block}-${unitNumber}`,
        landArea: nextLandArea,
        buildingArea: Math.max(10, Number(editInfoForm.buildingArea) || editInfoLot.buildingArea),
        orientation: editInfoForm.orientation,
        price: Math.max(50_000_000, Number(editInfoForm.price) || editInfoLot.price),
        status: editInfoForm.status,
        assignedSalesName: editInfoForm.assignedSalesName.trim() || 'Tim Sales NusaLahan',
        notes: editInfoForm.notes.trim(),
        polygonPoints: cleanedPoints,
        centroidLng: centroid.lng,
        centroidLat: centroid.lat,
      });
      setEditInfoLot(null);
    } finally {
      setSavingEditInfo(false);
    }
  };

  const handleDuplicateLot = async (lot: Lot) => {
    if (duplicatingLot) return;
    setDuplicatingLot(true);
    try {
      const existingCodes = new Set(
        lots.filter((l) => l.projectId === lot.projectId).map((l) => l.code.toUpperCase()),
      );
      const nextUnit = nextLotUnitNumber(lot.unitNumber, existingCodes, lot.block);
      const nextCode = `${lot.block}-${nextUnit}`;
      const offsetEast = estimatePolygonWidthMeters(lot.polygonPoints) + 2;
      const shifted = translatePolygonPoints(lot.polygonPoints, offsetEast, 0);
      const centroid = getCentroid(shifted);
      const newId = sanitizeId(
        `lot-${lot.clusterId.replace('cls-', '')}-${lot.block}-${nextUnit}-${Date.now().toString().slice(-4)}`,
      );
      const { createdAt: _c, updatedAt: _u, ...rest } = lot;
      await onSaveLot({
        ...rest,
        id: newId,
        unitNumber: nextUnit,
        code: nextCode,
        status: 'available',
        activeBookingId: null,
        polygonPoints: shifted,
        centroidLng: centroid.lng,
        centroidLat: centroid.lat,
      });
      setSelectedLotId(newId);
      setEditingLotId(newId);
      setDraftPoints(clonePoints(shifted));
      setEditMarkerVersion((v) => v + 1);
      mapRef.current?.flyTo({
        center: [centroid.lng, centroid.lat],
        zoom: Math.max(mapRef.current.getZoom(), 18.4),
        duration: 400,
      });
    } finally {
      setDuplicatingLot(false);
    }
  };

  const handleFinishDrawRoad = () => {
    if (roadPoints.length < 2) return;
    setRoadError('');
    setNewRoadForm({ name: '', kind: 'residential' });
    setShowNewRoadModal(true);
  };

  const handleSaveNewRoad = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject || !onAddGlobalRoadSegment || roadPoints.length < 2) return;
    setSavingRoad(true);
    setRoadError('');
    try {
      await onAddGlobalRoadSegment({
        projectId: activeProject.id,
        name: newRoadForm.name.trim(),
        kind: newRoadForm.kind,
        coords: clonePoints(roadPoints),
      });
      setShowNewRoadModal(false);
      setRoadMode(false);
      setRoadPoints([]);
      setActiveSnap(null);
    } catch (err) {
      setRoadError(err instanceof Error ? err.message : 'Gagal menyimpan jalan baru.');
    } finally {
      setSavingRoad(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Editor Top Toolbar */}
      <div className="bg-white border border-[#E2E6E1] rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5">
            <MapPin className="w-4 h-4 text-[#3D6B57]" />
            <select
              value={activeProject?.id ?? ''}
              onChange={(e) => onChangeProject(e.target.value)}
              className="text-xs font-semibold text-[#0F172A] bg-[#F7F8F6] border border-[#E2E6E1] rounded-lg px-2.5 py-1.5"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.city})
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1 p-0.5 bg-[#F0F3F0] rounded-lg">
            {(
              [
                { id: 'osm_bright', label: 'OSM Bright' },
                { id: 'minimal', label: 'Siteplan' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setBasemapMode(m.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md ${
                  basemapMode === m.id ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#475569]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() =>
              mapRef.current?.flyTo({
                center: [FALLBACK_LOCATION.lng, FALLBACK_LOCATION.lat],
                zoom: FALLBACK_LOCATION.zoom,
                duration: 600,
              })
            }
            className="px-2.5 py-1.5 text-xs font-medium text-[#475569] bg-white border border-[#E2E6E1] hover:border-[#3D6B57] rounded-lg inline-flex items-center gap-1"
            title="Lompat ke koordinat fallback Padang"
          >
            <Crosshair className="w-3.5 h-3.5 text-[#3D6B57]" />
            Padang
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowLayerPanel((v) => !v)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border inline-flex items-center gap-1.5 ${
              showLayerPanel
                ? 'bg-[#EAF1ED] border-[#3D6B57] text-[#244235]'
                : 'bg-white border-[#E2E6E1] text-[#0F172A]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Layer ({projectLayers.length})
          </button>

          <button
            type="button"
            disabled={refreshingLayers}
            onClick={() => void handleRefreshLayers()}
            className="px-3 py-1.5 text-xs font-medium text-[#0F172A] bg-white border border-[#E2E6E1] hover:border-[#3D6B57] rounded-lg inline-flex items-center gap-1.5 disabled:opacity-60"
            title="Perbarui layer OSM Bright bawaan di database tanpa mengubah booking atau layer import"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshingLayers ? 'animate-spin' : ''}`} />
            {refreshingLayers ? 'Memuat...' : 'Sinkronkan OSM Bright'}
          </button>

          <button
            type="button"
            onClick={() => {
              if (drawMode) {
                setDrawMode(false);
                setDrawPoints([]);
              } else {
                setEditingLotId(null);
                setDraftPoints([]);
                setSelectedLotId(null);
                setRoadMode(false);
                setRoadPoints([]);
                setActiveSnap(null);
                cancelEditingRoad();
                setDrawMode(true);
                setDrawPoints([]);
              }
            }}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border inline-flex items-center gap-1.5 whitespace-nowrap ${
              drawMode
                ? 'bg-[#0F172A] border-[#0F172A] text-white'
                : 'bg-white border-[#3D6B57] text-[#244235] hover:bg-[#EAF1ED]'
            }`}
          >
            <PenTool className="w-3.5 h-3.5" />
            {drawMode ? 'Tutup Gambar' : 'Gambar Kavling'}
          </button>

          {onAddGlobalRoadSegment && (
            <button
              type="button"
              onClick={() => {
                if (roadMode) {
                  setRoadMode(false);
                  setRoadPoints([]);
                  setActiveSnap(null);
                } else {
                  setEditingLotId(null);
                  setDraftPoints([]);
                  setSelectedLotId(null);
                  setDrawMode(false);
                  setDrawPoints([]);
                  cancelEditingRoad();
                  setRoadMode(true);
                  setRoadPoints([]);
                }
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border inline-flex items-center gap-1.5 whitespace-nowrap ${
                roadMode
                  ? 'bg-[#0F172A] border-[#0F172A] text-[#FDE047]'
                  : 'bg-white border-[#E2E6E1] text-[#0F172A] hover:border-[#3D6B57]'
              }`}
            >
              <Route className="w-3.5 h-3.5" />
              {roadMode ? 'Tutup Jalan' : 'Gambar Jalan'}
            </button>
          )}

          <button
            type="button"
            onClick={onOpenImportModal}
            className="px-3.5 py-1.5 text-xs font-medium text-white bg-[#3D6B57] hover:bg-[#2F5444] rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            Import OSM.PBF / GeoJSON
          </button>
        </div>
      </div>

      {/* Main Editor Map + Side Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div className="lg:col-span-9 relative h-[620px] bg-[#F2EFE9] border border-[#E2E6E1] rounded-xl overflow-hidden">
          <div ref={mapContainerRef} className="w-full h-full" />

          {/* Active Geometry Editor Floating Bar */}
          {editingLot && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 bg-white border border-[#3D6B57] rounded-xl shadow-lg px-4 py-2.5 max-w-[96%] w-max">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-[#0F172A]">
                  <Move className="w-4 h-4 text-[#3D6B57]" />
                  <span>Edit {editingLot.code}</span>
                </div>
                <span className="font-mono tabular-nums text-[#3D6B57] font-semibold">
                  <span ref={liveAreaRef}>{draftAreaSqm} m²</span>
                </span>
                <label className="flex items-center gap-1 text-[11px] text-[#475569] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoUpdateArea}
                    onChange={(e) => setAutoUpdateArea(e.target.checked)}
                    className="accent-[#3D6B57]"
                  />
                  Update luas otomatis
                </label>
                <div className="flex items-center gap-1 border-l border-[#E2E6E1] pl-2.5" title="Putar poligon kavling (presisi ±1°)">
                  <button
                    type="button"
                    onClick={() => handleRotateEditingLot(-15)}
                    className="px-1.5 py-1 border border-[#E2E6E1] rounded-md text-[#475569] hover:border-[#3D6B57] hover:text-[#0F172A] font-mono text-[11px] inline-flex items-center gap-0.5"
                    title="Putar kiri 15°"
                  >
                    <RotateCcw className="w-3 h-3" />
                    15°
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRotateEditingLot(-1)}
                    className="px-1.5 py-1 border border-[#E2E6E1] rounded-md text-[#475569] hover:border-[#3D6B57] hover:text-[#0F172A] font-mono text-[11px]"
                    title="Putar kiri 1°"
                  >
                    -1°
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRotateEditingLot(1)}
                    className="px-1.5 py-1 border border-[#E2E6E1] rounded-md text-[#475569] hover:border-[#3D6B57] hover:text-[#0F172A] font-mono text-[11px]"
                    title="Putar kanan 1°"
                  >
                    +1°
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRotateEditingLot(15)}
                    className="px-1.5 py-1 border border-[#E2E6E1] rounded-md text-[#475569] hover:border-[#3D6B57] hover:text-[#0F172A] font-mono text-[11px] inline-flex items-center gap-0.5"
                    title="Putar kanan 15°"
                  >
                    15°
                    <RotateCw className="w-3 h-3" />
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={draftPoints.length <= 3}
                    onClick={() => setDraftPoints((p) => p.slice(0, -1))}
                    className="px-2 py-1 border border-[#E2E6E1] rounded-md text-[#475569] disabled:opacity-40 inline-flex items-center gap-1"
                  >
                    <Undo2 className="w-3 h-3" />
                    Hapus Titik
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftPoints(clonePoints(editingLot.polygonPoints));
                      setEditMarkerVersion((v) => v + 1);
                    }}
                    className="px-2 py-1 border border-[#E2E6E1] rounded-md text-[#475569] inline-flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingLotId(null);
                      setDraftPoints([]);
                    }}
                    className="px-2 py-1 border border-[#E2E6E1] rounded-md text-[#475569]"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={savingGeometry}
                    onClick={() => void handleSaveGeometry()}
                    className="px-3 py-1 bg-[#3D6B57] text-white font-medium rounded-md inline-flex items-center gap-1 disabled:opacity-60"
                  >
                    <Check className="w-3 h-3" />
                    {savingGeometry ? 'Menyimpan...' : 'Simpan'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Active Draw Mode Floating Bar */}
          {drawMode && !showNewLotModal && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 bg-white border border-[#3D6B57] rounded-xl shadow-lg px-4 py-2.5 max-w-[96%] w-max">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="font-semibold text-[#0F172A]">Gambar Kavling Baru</span>
                <span className="font-mono tabular-nums text-[#475569]">
                  {drawPoints.length} titik {drawPoints.length >= 3 ? `· ~${drawAreaSqm} m²` : '(min. 3)'}
                </span>
                <button
                  type="button"
                  disabled={drawPoints.length === 0}
                  onClick={() => setDrawPoints((p) => p.slice(0, -1))}
                  className="px-2 py-1 border border-[#E2E6E1] rounded-md disabled:opacity-40"
                >
                  Urungkan
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDrawMode(false);
                    setDrawPoints([]);
                  }}
                  className="px-2 py-1 border border-[#E2E6E1] rounded-md"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={drawPoints.length < 3}
                  onClick={handleFinishDraw}
                  className="px-3 py-1 bg-[#3D6B57] text-white font-medium rounded-md disabled:bg-[#94A3B8]"
                >
                  Selesai Gambar
                </button>
              </div>
            </div>
          )}

          {/* Active Road Draw Mode Floating Bar */}
          {roadMode && !showNewRoadModal && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 bg-white border border-[#0F172A] rounded-xl shadow-lg px-4 py-2.5 max-w-[96%] w-max">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-[#0F172A]">
                  <Route className="w-4 h-4 text-[#3D6B57]" />
                  <span>Gambar Jalan Global</span>
                </div>
                <span className="font-mono tabular-nums text-[#475569]">
                  {roadPoints.length} titik
                  {roadPoints.length >= 2 ? ` · ${formatDistanceM(roadLengthMeters)}` : ' (min. 2)'}
                </span>
                {activeSnap && (
                  <span className="text-[11px] font-medium text-[#244235] border-l border-[#E2E6E1] pl-2.5">
                    Snap {activeSnap.kind === 'vertex' ? 'ujung' : 'garis'}
                    {activeSnap.roadName ? `: ${activeSnap.roadName}` : ''}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setSnapEnabled((v) => !v)}
                  title="Tahan tombol Alt untuk menonaktifkan snap sementara"
                  className={`px-2 py-1 border rounded-md inline-flex items-center gap-1 font-medium ${
                    snapEnabled
                      ? 'bg-[#EAF1ED] border-[#3D6B57] text-[#244235]'
                      : 'bg-white border-[#E2E6E1] text-[#64748B]'
                  }`}
                >
                  <Magnet className="w-3 h-3" />
                  Snap {snapEnabled ? 'Aktif' : 'Mati'}
                </button>
                <button
                  type="button"
                  disabled={roadPoints.length === 0}
                  onClick={() => setRoadPoints((p) => p.slice(0, -1))}
                  className="px-2 py-1 border border-[#E2E6E1] rounded-md disabled:opacity-40"
                >
                  Urungkan
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRoadMode(false);
                    setRoadPoints([]);
                    setActiveSnap(null);
                  }}
                  className="px-2 py-1 border border-[#E2E6E1] rounded-md"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={roadPoints.length < 2}
                  onClick={handleFinishDrawRoad}
                  className="px-3 py-1 bg-[#0F172A] text-[#FDE047] font-medium rounded-md disabled:bg-[#94A3B8] disabled:text-white"
                >
                  Selesai Gambar
                </button>
              </div>
            </div>
          )}

          {/* Selected Lot Quick Edit Footer Inside Map */}
          {/* Active Global Road Editor Floating Bar */}
          {editingRoad && !drawMode && !roadMode && !editingLot && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 bg-white border border-[#3D6B57] rounded-xl shadow-lg px-4 py-3 max-w-[96%] w-[560px] space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 font-semibold text-[#0F172A] min-w-0">
                  <Route className="w-4 h-4 text-[#3D6B57] shrink-0" />
                  <span className="truncate">Edit Jalan Global</span>
                  <span className="text-[#CBD5CB]">·</span>
                  <span className="font-mono tabular-nums text-[#3D6B57] shrink-0">
                    {editRoadPoints.length} titik · {formatDistanceM(editRoadLengthMeters)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={cancelEditingRoad}
                  className="p-1 text-[#64748B] hover:text-[#0F172A] shrink-0"
                  aria-label="Tutup editor jalan"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 text-xs">
                <input
                  type="text"
                  value={editRoadName}
                  onChange={(e) => setEditRoadName(e.target.value)}
                  maxLength={100}
                  placeholder="Nama jalan (opsional)"
                  className="sm:col-span-3 px-2.5 py-1.5 border border-[#E2E6E1] rounded-lg focus:outline-none focus:border-[#3D6B57]"
                />
                <select
                  value={editRoadKind}
                  onChange={(e) => setEditRoadKind(e.target.value)}
                  aria-label="Jenis jalan"
                  className="sm:col-span-2 px-2.5 py-1.5 border border-[#E2E6E1] rounded-lg bg-white focus:outline-none focus:border-[#3D6B57]"
                >
                  {ROAD_CLASS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {editRoadError && (
                <p className="text-[11px] text-red-700 bg-red-50 border border-red-200 rounded-md px-2.5 py-1">
                  {editRoadError}
                </p>
              )}

              {confirmDeleteRoadId === editingRoad.extId ? (
                <div className="flex items-center justify-between gap-2 px-3 py-2 bg-red-50 border border-red-200 rounded-lg text-xs">
                  <span className="text-red-800 font-medium">
                    Hapus ruas jalan {editingRoad.name ? `"${editingRoad.name}"` : 'ini'} secara permanen?
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteRoadId(null)}
                      className="px-2.5 py-1 bg-white border border-[#E2E6E1] rounded-md text-[#475569] hover:text-[#0F172A]"
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      disabled={deletingEditRoad}
                      onClick={() => void handleConfirmDeleteRoad(editingRoad.extId)}
                      className="px-2.5 py-1 bg-red-700 hover:bg-red-800 text-white rounded-md font-medium disabled:opacity-60"
                    >
                      {deletingEditRoad ? 'Menghapus...' : 'Hapus'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setEditRoadSnapEnabled((v) => !v)}
                      className={`px-2 py-1 border rounded-md inline-flex items-center gap-1 ${
                        editRoadSnapEnabled
                          ? 'bg-[#EAF1ED] border-[#3D6B57] text-[#244235]'
                          : 'border-[#E2E6E1] text-[#64748B]'
                      }`}
                      title="Snap otomatis saat menggeser titik jalan"
                    >
                      <Magnet className="w-3 h-3" />
                      Snap
                    </button>
                    <button
                      type="button"
                      onClick={handleAddVertexToEditingRoad}
                      className="px-2 py-1 border border-[#E2E6E1] rounded-md text-[#475569] hover:border-[#3D6B57] hover:text-[#0F172A] inline-flex items-center gap-1"
                    >
                      <Plus className="w-3 h-3" />
                      Tambah Titik
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditRoadPoints(clonePoints(editingRoad.coords));
                        setEditRoadName(editingRoad.name);
                        setEditRoadKind(editingRoad.kind || 'residential');
                      }}
                      className="px-2 py-1 border border-[#E2E6E1] rounded-md text-[#475569] hover:text-[#0F172A]"
                    >
                      Reset
                    </button>
                    {onDeleteGlobalRoadSegment && (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteRoadId(editingRoad.extId)}
                        className="px-2 py-1 border border-red-200 rounded-md text-red-700 hover:bg-red-50 inline-flex items-center gap-1"
                      >
                        <Trash2 className="w-3 h-3" />
                        Hapus
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={cancelEditingRoad}
                      className="px-2.5 py-1 border border-[#E2E6E1] rounded-md text-[#475569] hover:text-[#0F172A]"
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      disabled={savingEditRoad || editRoadPoints.length < 2}
                      onClick={() => void handleSaveEditedRoad()}
                      className="px-3 py-1 bg-[#3D6B57] hover:bg-[#2F5444] disabled:opacity-50 text-white rounded-md font-medium inline-flex items-center gap-1"
                    >
                      <Check className="w-3.5 h-3.5" />
                      {savingEditRoad ? 'Menyimpan...' : 'Simpan Jalan'}
                    </button>
                  </div>
                </div>
              )}
              <p className="text-[11px] text-[#64748B]">
                Seret titik biru untuk menggeser · Klik label jarak (+) untuk menyisipkan titik · Klik kanan titik untuk menghapus.
              </p>
            </div>
          )}

          {selectedLot && !editingLotId && !editingRoadId && !drawMode && !roadMode && (
            <div className="absolute bottom-4 left-4 right-4 sm:right-auto z-20 bg-white border border-[#E2E6E1] rounded-xl shadow-lg px-4 py-3 flex flex-wrap items-center gap-3">
              <div className="mr-1">
                <p className="text-xs font-bold text-[#0F172A]">
                  Kavling {selectedLot.code}{' '}
                  <span className={`font-medium ml-1 ${LOT_STATUS_META[selectedLot.status].text}`}>
                    · {LOT_STATUS_META[selectedLot.status].label}
                  </span>
                </p>
                <p className="text-[11px] font-mono tabular-nums text-[#64748B]">
                  {formatArea(selectedLot.landArea)} · {formatCompactIDR(selectedLot.price)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleOpenEditInfo(selectedLot)}
                  className="px-2.5 py-1.5 text-xs font-medium text-[#0F172A] bg-white border border-[#E2E6E1] hover:border-[#3D6B57] rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <FileEdit className="w-3.5 h-3.5 text-[#3D6B57]" />
                  Edit Info
                </button>
                <button
                  type="button"
                  disabled={duplicatingLot}
                  onClick={() => void handleDuplicateLot(selectedLot)}
                  className="px-2.5 py-1.5 text-xs font-medium text-[#0F172A] bg-white border border-[#E2E6E1] hover:border-[#3D6B57] rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60"
                >
                  <Copy className="w-3.5 h-3.5 text-[#3D6B57]" />
                  {duplicatingLot ? 'Menduplikasi...' : 'Duplikat'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingLotId(selectedLot.id);
                    setDraftPoints(clonePoints(selectedLot.polygonPoints));
                    setEditMarkerVersion((v) => v + 1);
                    mapRef.current?.flyTo({
                      center: [selectedLot.centroidLng, selectedLot.centroidLat],
                      zoom: Math.max(mapRef.current.getZoom(), 18.4),
                      duration: 400,
                    });
                  }}
                  className="px-3 py-1.5 text-xs font-medium text-white bg-[#3D6B57] hover:bg-[#2F5444] rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  Edit Posisi & Bentuk
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Right Side Panel: Layer Manager & Quick Lot Selector */}
        <div className="lg:col-span-3 flex flex-col gap-4 h-[620px]">
          {showLayerPanel && (
            <div className="bg-white border border-[#E2E6E1] rounded-xl flex flex-col overflow-hidden flex-1 min-h-0">
              <div className="px-4 py-3 border-b border-[#E2E6E1] flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-semibold text-[#0F172A]">Layer Peta & OSM.PBF</h3>
                  <p className="text-[11px] text-[#64748B]">Atur urutan & transparansi layer</p>
                </div>
              </div>
              <div className="divide-y divide-[#E2E6E1] overflow-y-auto flex-1">
                {projectLayers.length === 0 ? (
                  <div className="p-5 text-center text-xs text-[#64748B]">
                    Belum ada layer. Klik Import OSM.PBF atau Sinkronkan OSM Bright.
                  </div>
                ) : (
                  projectLayers.map((ly, idx) => (
                    <div key={ly.id} className="p-3 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2 min-w-0">
                          <span
                            className="w-3 h-3 rounded-xs mt-0.5 shrink-0 border border-black/15"
                            style={{ backgroundColor: ly.color }}
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-[#0F172A] truncate">{ly.name}</p>
                            <p className="text-[11px] text-[#64748B]">
                              {ly.isGlobal ? 'Global · ' : ''}
                              {LAYER_CATEGORY_META[ly.category].label} ·{' '}
                              <span className="font-mono">{ly.featureCount}</span> fitur
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => onToggleLayerVisibility(ly.id, !ly.visible)}
                            className="p-1 text-[#475569] hover:text-[#0F172A]"
                            aria-label="Toggle visibilitas layer"
                          >
                            {ly.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteLayer(ly.id)}
                            className="p-1 text-[#64748B] hover:text-red-700"
                            aria-label="Hapus layer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="range"
                          min={0.05}
                          max={1}
                          step={0.05}
                          value={ly.fillOpacity}
                          onChange={(e) => onChangeLayerOpacity(ly.id, Number(e.target.value))}
                          className="flex-1 accent-[#3D6B57]"
                        />
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => onMoveLayerOrder(ly.id, 'up')}
                          className="px-1.5 py-0.5 text-[10px] border border-[#E2E6E1] rounded disabled:opacity-30"
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          disabled={idx === projectLayers.length - 1}
                          onClick={() => onMoveLayerOrder(ly.id, 'down')}
                          className="px-1.5 py-0.5 text-[10px] border border-[#E2E6E1] rounded disabled:opacity-30"
                        >
                          ↓
                        </button>
                      </div>
                      {ly.id === 'custom-roads-global' && canEditRoads && (
                        <div className="pt-2 mt-1 border-t border-[#E2E6E1] space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-medium text-[#475569]">
                              Ruas Jalan ({globalRoadSegments.length})
                            </span>
                            <button
                              type="button"
                              onClick={() => setShowGlobalRoadsList((v) => !v)}
                              className="text-[11px] text-[#3D6B57] hover:underline"
                            >
                              {showGlobalRoadsList ? 'Sembunyikan' : 'Tampilkan'}
                            </button>
                          </div>
                          {showGlobalRoadsList && (
                            <div className="space-y-1.5">
                              {globalRoadSegments.length > 3 && (
                                <input
                                  type="text"
                                  value={roadListSearch}
                                  onChange={(e) => setRoadListSearch(e.target.value)}
                                  placeholder="Cari nama jalan..."
                                  className="w-full px-2 py-1 text-[11px] border border-[#E2E6E1] rounded-md bg-[#F7F8F6] focus:outline-none focus:border-[#3D6B57]"
                                />
                              )}
                              {filteredGlobalRoads.length === 0 ? (
                                <p className="text-[11px] text-[#64748B]">Belum ada ruas jalan buatan admin.</p>
                              ) : (
                                <div className="max-h-36 overflow-y-auto divide-y divide-[#E2E6E1] border border-[#E2E6E1] rounded-lg bg-[#F7F8F6]/60">
                                  {filteredGlobalRoads.map((seg) => {
                                    const kindLabel =
                                      ROAD_CLASS_OPTIONS.find((o) => o.value === seg.kind)?.label ?? seg.kind;
                                    const active = seg.extId === editingRoadId;
                                    return (
                                      <div
                                        key={seg.extId}
                                        className={`px-2 py-1.5 flex items-center justify-between gap-2 ${
                                          active ? 'bg-[#EAF1ED]' : ''
                                        }`}
                                      >
                                        <div className="min-w-0">
                                          <p className="text-[11px] font-medium text-[#0F172A] truncate">
                                            {seg.name || 'Jalan tanpa nama'}
                                          </p>
                                          <p className="text-[10px] text-[#64748B] truncate font-mono tabular-nums">
                                            {kindLabel} · {seg.coords.length} ttk · {formatDistanceM(seg.lengthMeters)}
                                          </p>
                                        </div>
                                        <button
                                          type="button"
                                          onClick={() => startEditingRoad(seg, true)}
                                          className="px-2 py-0.5 text-[10px] font-medium border border-[#E2E6E1] hover:border-[#3D6B57] bg-white rounded text-[#0F172A] shrink-0"
                                        >
                                          Edit
                                        </button>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* Quick Lot List for Jumping & Editing */}
          <div className="bg-white border border-[#E2E6E1] rounded-xl flex flex-col overflow-hidden h-[240px]">
            <div className="px-4 py-2.5 border-b border-[#E2E6E1]">
              <h3 className="text-xs font-semibold text-[#0F172A]">Daftar Kavling ({projectLots.length})</h3>
            </div>
            <div className="divide-y divide-[#E2E6E1] overflow-y-auto flex-1">
              {projectLots.map((lot) => (
                <button
                  key={lot.id}
                  type="button"
                  onClick={() => {
                    setSelectedLotId(lot.id);
                    mapRef.current?.flyTo({
                      center: [lot.centroidLng, lot.centroidLat],
                      zoom: 18.4,
                      duration: 450,
                    });
                  }}
                  className={`w-full px-3.5 py-2 text-left text-xs flex items-center justify-between ${
                    lot.id === selectedLotId ? 'bg-[#EAF1ED]' : 'hover:bg-[#F7F8F6]'
                  }`}
                >
                  <span className="font-mono font-semibold text-[#0F172A]">{lot.code}</span>
                  <span className={`text-[11px] font-medium ${LOT_STATUS_META[lot.status].text}`}>
                    {LOT_STATUS_META[lot.status].label} · {lot.landArea} m²
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Modal Save Drawn Lot */}
      {showNewLotModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => void handleCreateDrawnLot(e)}
            className="bg-white border border-[#E2E6E1] rounded-xl shadow-2xl w-full max-w-md overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#E2E6E1]">
              <div>
                <h3 className="text-base font-bold text-[#0F172A]">Simpan Kavling Baru</h3>
                <p className="text-xs text-[#64748B] font-mono tabular-nums mt-0.5">
                  {drawPoints.length} titik sudut · Estimasi {drawAreaSqm} m²
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowNewLotModal(false)}
                className="p-1 text-[#64748B]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs max-h-[70vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[#475569] font-medium">Lokasi Proyek</label>
                    {onSaveCluster && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowQuickCluster((v) => !v);
                          setQuickCreateError('');
                        }}
                        className="text-[11px] font-medium text-[#3D6B57] hover:underline"
                      >
                        {showQuickCluster ? 'Batal' : '+ Baru'}
                      </button>
                    )}
                  </div>
                  <select
                    value={newLotForm.clusterId}
                    onChange={(e) => setNewLotForm((f) => ({ ...f, clusterId: e.target.value }))}
                    className="w-full px-2.5 py-2 border border-[#E2E6E1] rounded-lg bg-white"
                  >
                    {projectClusters.length === 0 && otherClusters.length === 0 && (
                      <option value="">— Belum ada lokasi proyek —</option>
                    )}
                    {projectClusters.length > 0 && (
                      <optgroup label="Pengembang Ini">
                        {projectClusters.map((c) => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </optgroup>
                    )}
                    {otherClusters.length > 0 && (
                      <optgroup label="Pengembang Lain">
                        {otherClusters.map((c) => (
                          <option key={c.id} value={c.id}>{c.name} ({c.code})</option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[#475569] font-medium">Tipe Rumah</label>
                    {onSaveHouseType && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowQuickHouseType((v) => !v);
                          setQuickCreateError('');
                        }}
                        className="text-[11px] font-medium text-[#3D6B57] hover:underline"
                      >
                        {showQuickHouseType ? 'Batal' : '+ Baru'}
                      </button>
                    )}
                  </div>
                  <select
                    value={newLotForm.houseTypeId}
                    onChange={(e) => {
                      const ht = houseTypes.find((h) => h.id === e.target.value);
                      setNewLotForm((f) => ({
                        ...f,
                        houseTypeId: e.target.value,
                        price: ht?.basePrice ?? f.price,
                      }));
                    }}
                    className="w-full px-2.5 py-2 border border-[#E2E6E1] rounded-lg bg-white"
                  >
                    {projectHouseTypes.length === 0 && otherHouseTypes.length === 0 && (
                      <option value="">— Belum ada tipe rumah —</option>
                    )}
                    {projectHouseTypes.length > 0 && (
                      <optgroup label="Pengembang Ini">
                        {projectHouseTypes.map((h) => (
                          <option key={h.id} value={h.id}>{h.name}</option>
                        ))}
                      </optgroup>
                    )}
                    {otherHouseTypes.length > 0 && (
                      <optgroup label="Pengembang Lain">
                        {otherHouseTypes.map((h) => (
                          <option key={h.id} value={h.id}>{h.name} ({h.code})</option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </div>
              </div>

              {showQuickCluster && onSaveCluster && (
                <div className="p-3 bg-[#F7F8F6] border border-[#E2E6E1] rounded-lg space-y-2">
                  <p className="text-[11px] font-semibold text-[#0F172A]">Buat Lokasi Proyek Baru</p>
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      type="text"
                      placeholder="Nama lokasi proyek"
                      value={quickClusterForm.name}
                      onChange={(e) => setQuickClusterForm((f) => ({ ...f, name: e.target.value }))}
                      className="col-span-2 px-2.5 py-1.5 bg-white border border-[#E2E6E1] rounded-md"
                    />
                    <input
                      type="text"
                      placeholder="Kode"
                      value={quickClusterForm.code}
                      onChange={(e) => setQuickClusterForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
                      className="px-2.5 py-1.5 bg-white border border-[#E2E6E1] rounded-md font-mono"
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={savingQuickCluster}
                      onClick={() => void handleQuickCreateCluster()}
                      className="px-3 py-1 bg-[#3D6B57] text-white rounded-md font-medium disabled:opacity-60"
                    >
                      {savingQuickCluster ? 'Menyimpan...' : 'Simpan Lokasi'}
                    </button>
                  </div>
                </div>
              )}

              {showQuickHouseType && onSaveHouseType && (
                <div className="p-3 bg-[#F7F8F6] border border-[#E2E6E1] rounded-lg space-y-2">
                  <p className="text-[11px] font-semibold text-[#0F172A]">Buat Tipe Rumah Baru</p>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      placeholder="Nama tipe (mis. Tipe 45/90)"
                      value={quickHouseTypeForm.name}
                      onChange={(e) => setQuickHouseTypeForm((f) => ({ ...f, name: e.target.value }))}
                      className="px-2.5 py-1.5 bg-white border border-[#E2E6E1] rounded-md"
                    />
                    <input
                      type="text"
                      placeholder="Kode (mis. T45)"
                      value={quickHouseTypeForm.code}
                      onChange={(e) => setQuickHouseTypeForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
                      className="px-2.5 py-1.5 bg-white border border-[#E2E6E1] rounded-md font-mono"
                    />
                    <input
                      type="number"
                      min={18}
                      placeholder="Luas bangunan (m²)"
                      value={quickHouseTypeForm.buildingArea}
                      onChange={(e) =>
                        setQuickHouseTypeForm((f) => ({ ...f, buildingArea: Number(e.target.value) }))
                      }
                      className="px-2.5 py-1.5 bg-white border border-[#E2E6E1] rounded-md font-mono"
                    />
                    <input
                      type="number"
                      step={5_000_000}
                      placeholder="Harga dasar (Rp)"
                      value={quickHouseTypeForm.basePrice}
                      onChange={(e) =>
                        setQuickHouseTypeForm((f) => ({ ...f, basePrice: Number(e.target.value) }))
                      }
                      className="px-2.5 py-1.5 bg-white border border-[#E2E6E1] rounded-md font-mono"
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={savingQuickHouseType}
                      onClick={() => void handleQuickCreateHouseType()}
                      className="px-3 py-1 bg-[#3D6B57] text-white rounded-md font-medium disabled:opacity-60"
                    >
                      {savingQuickHouseType ? 'Menyimpan...' : 'Simpan Tipe'}
                    </button>
                  </div>
                </div>
              )}

              {quickCreateError && (
                <p className="text-[11px] text-red-700 bg-red-50 border border-red-200 rounded-md px-2.5 py-1.5">
                  {quickCreateError}
                </p>
              )}

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[#475569] font-medium mb-1">Blok</label>
                  <input
                    required
                    value={newLotForm.block}
                    onChange={(e) => setNewLotForm((f) => ({ ...f, block: e.target.value.toUpperCase() }))}
                    className="w-full px-2.5 py-2 border border-[#E2E6E1] rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[#475569] font-medium mb-1">No. Unit</label>
                  <input
                    required
                    value={newLotForm.unitNumber}
                    onChange={(e) => setNewLotForm((f) => ({ ...f, unitNumber: e.target.value }))}
                    className="w-full px-2.5 py-2 border border-[#E2E6E1] rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[#475569] font-medium mb-1">Hadap</label>
                  <select
                    value={newLotForm.orientation}
                    onChange={(e) => setNewLotForm((f) => ({ ...f, orientation: e.target.value as LotOrientation }))}
                    className="w-full px-2.5 py-2 border border-[#E2E6E1] rounded-lg bg-white"
                  >
                    {ORIENTATIONS.map((o) => (
                      <option key={o} value={o}>{o}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[#475569] font-medium mb-1">Harga (Rp)</label>
                  <input
                    type="number"
                    step={5_000_000}
                    required
                    value={newLotForm.price}
                    onChange={(e) => setNewLotForm((f) => ({ ...f, price: Number(e.target.value) }))}
                    className="w-full px-2.5 py-2 border border-[#E2E6E1] rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[#475569] font-medium mb-1">Status Awal</label>
                  <select
                    value={newLotForm.status}
                    onChange={(e) => setNewLotForm((f) => ({ ...f, status: e.target.value as LotStatus }))}
                    className="w-full px-2.5 py-2 border border-[#E2E6E1] rounded-lg bg-white"
                  >
                    <option value="available">Tersedia</option>
                    <option value="reserved">Hold</option>
                    <option value="booked">Dipesan</option>
                    <option value="sold">Terjual</option>
                  </select>
                </div>
              </div>
            </div>
            <div className="px-5 py-3.5 border-t border-[#E2E6E1] bg-[#F7F8F6] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNewLotModal(false)}
                className="px-3.5 py-2 text-xs text-[#475569]"
              >
                Kembali Gambar
              </button>
              <button
                type="submit"
                disabled={savingGeometry}
                className="px-4 py-2 text-xs font-medium text-white bg-[#3D6B57] rounded-lg disabled:opacity-60"
              >
                {savingGeometry ? 'Menyimpan...' : 'Simpan Kavling'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Edit Info Existing Lot */}
      {editInfoLot && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => void handleSubmitEditInfo(e)}
            className="bg-white border border-[#E2E6E1] rounded-xl shadow-2xl w-full max-w-xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#E2E6E1]">
              <div>
                <h3 className="text-base font-bold text-[#0F172A]">Edit Kavling {editInfoLot.code}</h3>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Perbarui atribut kavling serta titik koordinat poligon.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditInfoLot(null)}
                className="p-1 text-[#64748B] hover:text-[#0F172A]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs max-h-[70vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[#475569] font-medium mb-1">Lokasi Proyek</label>
                  <select
                    value={editInfoForm.clusterId}
                    onChange={(e) => setEditInfoForm((f) => ({ ...f, clusterId: e.target.value }))}
                    className="w-full px-2.5 py-2 border border-[#E2E6E1] rounded-lg bg-white"
                  >
                    {projectClusters.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                    {otherClusters.map((c) => (
                      <option key={c.id} value={c.id}>{c.name} ({c.code})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[#475569] font-medium mb-1">Tipe Rumah</label>
                  <select
                    value={editInfoForm.houseTypeId}
                    onChange={(e) => {
                      const ht = houseTypes.find((h) => h.id === e.target.value);
                      setEditInfoForm((f) => ({
                        ...f,
                        houseTypeId: e.target.value,
                        buildingArea: ht ? ht.buildingArea : f.buildingArea,
                      }));
                    }}
                    className="w-full px-2.5 py-2 border border-[#E2E6E1] rounded-lg bg-white"
                  >
                    {projectHouseTypes.map((h) => (
                      <option key={h.id} value={h.id}>{h.name}</option>
                    ))}
                    {otherHouseTypes.map((h) => (
                      <option key={h.id} value={h.id}>{h.name} ({h.code})</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[#475569] font-medium mb-1">Blok</label>
                  <input
                    required
                    value={editInfoForm.block}
                    onChange={(e) => setEditInfoForm((f) => ({ ...f, block: e.target.value.toUpperCase() }))}
                    className="w-full px-2.5 py-2 border border-[#E2E6E1] rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[#475569] font-medium mb-1">No. Unit</label>
                  <input
                    required
                    value={editInfoForm.unitNumber}
                    onChange={(e) => setEditInfoForm((f) => ({ ...f, unitNumber: e.target.value }))}
                    className="w-full px-2.5 py-2 border border-[#E2E6E1] rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[#475569] font-medium mb-1">Status</label>
                  <select
                    value={editInfoForm.status}
                    onChange={(e) => setEditInfoForm((f) => ({ ...f, status: e.target.value as LotStatus }))}
                    className="w-full px-2.5 py-2 border border-[#E2E6E1] rounded-lg bg-white"
                  >
                    <option value="available">Tersedia</option>
                    <option value="reserved">Hold</option>
                    <option value="booked">Dipesan</option>
                    <option value="sold">Terjual</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[#475569] font-medium mb-1">Luas Tanah (m²)</label>
                  <input
                    type="number"
                    min={10}
                    required
                    value={editInfoForm.landArea}
                    onChange={(e) => setEditInfoForm((f) => ({ ...f, landArea: Number(e.target.value) }))}
                    className="w-full px-2.5 py-2 border border-[#E2E6E1] rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[#475569] font-medium mb-1">Luas Bangunan (m²)</label>
                  <input
                    type="number"
                    min={10}
                    required
                    value={editInfoForm.buildingArea}
                    onChange={(e) => setEditInfoForm((f) => ({ ...f, buildingArea: Number(e.target.value) }))}
                    className="w-full px-2.5 py-2 border border-[#E2E6E1] rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[#475569] font-medium mb-1">Hadap</label>
                  <select
                    value={editInfoForm.orientation}
                    onChange={(e) => setEditInfoForm((f) => ({ ...f, orientation: e.target.value as LotOrientation }))}
                    className="w-full px-2.5 py-2 border border-[#E2E6E1] rounded-lg bg-white"
                  >
                    {ORIENTATIONS.map((o) => (
                      <option key={o} value={o}>{o}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[#475569] font-medium mb-1">Harga (Rp)</label>
                  <input
                    type="number"
                    step={5_000_000}
                    required
                    value={editInfoForm.price}
                    onChange={(e) => setEditInfoForm((f) => ({ ...f, price: Number(e.target.value) }))}
                    className="w-full px-2.5 py-2 border border-[#E2E6E1] rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[#475569] font-medium mb-1">Sales</label>
                  <input
                    value={editInfoForm.assignedSalesName}
                    onChange={(e) => setEditInfoForm((f) => ({ ...f, assignedSalesName: e.target.value }))}
                    className="w-full px-2.5 py-2 border border-[#E2E6E1] rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[#475569] font-medium mb-1">Catatan</label>
                <textarea
                  rows={2}
                  value={editInfoForm.notes}
                  onChange={(e) => setEditInfoForm((f) => ({ ...f, notes: e.target.value }))}
                  className="w-full px-2.5 py-2 border border-[#E2E6E1] rounded-lg"
                />
              </div>

              <PolygonVertexEditor
                points={editInfoPoints}
                onChange={(nextPts) => {
                  setEditInfoPoints(nextPts);
                  if (editInfoAutoArea && nextPts.length >= 3) {
                    const est = polygonAreaSqm(nextPts);
                    if (est >= 10) setEditInfoForm((f) => ({ ...f, landArea: est }));
                  }
                }}
                autoUpdateArea={editInfoAutoArea}
                onToggleAutoUpdateArea={(checked) => {
                  setEditInfoAutoArea(checked);
                  if (checked && editInfoPoints.length >= 3) {
                    const est = polygonAreaSqm(editInfoPoints);
                    if (est >= 10) setEditInfoForm((f) => ({ ...f, landArea: est }));
                  }
                }}
                onEditOnMap={() => {
                  const target = editInfoLot;
                  const pts = editInfoPoints.length >= 3 ? clonePoints(editInfoPoints) : clonePoints(target.polygonPoints);
                  const c = getCentroid(pts);
                  setEditInfoLot(null);
                  setSelectedLotId(target.id);
                  setEditingLotId(target.id);
                  setDraftPoints(pts);
                  setEditMarkerVersion((v) => v + 1);
                  mapRef.current?.flyTo({
                    center: [c.lng, c.lat],
                    zoom: Math.max(mapRef.current.getZoom(), 18.4),
                    duration: 400,
                  });
                }}
              />
            </div>
            <div className="px-5 py-3.5 border-t border-[#E2E6E1] bg-[#F7F8F6] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditInfoLot(null)}
                className="px-3.5 py-2 text-xs text-[#475569]"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingEditInfo}
                className="px-4 py-2 text-xs font-medium text-white bg-[#3D6B57] hover:bg-[#2F5444] rounded-lg disabled:opacity-60"
              >
                {savingEditInfo ? 'Menyimpan...' : 'Simpan Perubahan'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Save New Global Road Segment */}
      {showNewRoadModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => void handleSaveNewRoad(e)}
            className="bg-white border border-[#E2E6E1] rounded-xl shadow-2xl w-full max-w-md overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#E2E6E1]">
              <div>
                <h3 className="text-base font-bold text-[#0F172A]">Simpan Jalan Baru</h3>
                <p className="text-xs text-[#64748B] font-mono tabular-nums mt-0.5">
                  {roadPoints.length} titik · Panjang estimasi {formatDistanceM(roadLengthMeters)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowNewRoadModal(false)}
                className="p-1 text-[#64748B]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div>
                <label className="block text-[#475569] font-medium mb-1">Nama Jalan</label>
                <input
                  value={newRoadForm.name}
                  onChange={(e) => setNewRoadForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="Contoh: Jl. Boulevard Utama"
                  className="w-full px-3 py-2 border border-[#E2E6E1] rounded-lg"
                />
                <p className="text-[11px] text-[#64748B] mt-1">
                  Nama jalan akan ditampilkan langsung di atas garis jalan pada peta (opsional).
                </p>
              </div>
              <div>
                <label className="block text-[#475569] font-medium mb-1">Jenis Jalan</label>
                <select
                  value={newRoadForm.kind}
                  onChange={(e) => setNewRoadForm((f) => ({ ...f, kind: e.target.value }))}
                  className="w-full px-3 py-2 border border-[#E2E6E1] rounded-lg bg-white"
                >
                  {ROAD_CLASS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-[#64748B] mt-1">
                  {ROAD_CLASS_OPTIONS.find((o) => o.value === newRoadForm.kind)?.hint}
                </p>
              </div>
              <div className="px-3 py-2.5 bg-[#EAF1ED] border border-[#C6D8CE] rounded-lg text-[11px] text-[#244235] leading-relaxed">
                Disimpan otomatis ke layer <strong>Jalan Buatan (Global)</strong> sehingga tampil di
                seluruh pengembang dan lokasi proyek.
              </div>
              {roadError && (
                <p className="text-[11px] text-red-700 bg-red-50 border border-red-200 rounded-md px-2.5 py-1.5">
                  {roadError}
                </p>
              )}
            </div>
            <div className="px-5 py-3.5 border-t border-[#E2E6E1] bg-[#F7F8F6] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNewRoadModal(false)}
                className="px-3.5 py-2 text-xs text-[#475569]"
              >
                Kembali Gambar
              </button>
              <button
                type="submit"
                disabled={savingRoad}
                className="px-4 py-2 text-xs font-medium text-white bg-[#3D6B57] hover:bg-[#2F5444] rounded-lg disabled:opacity-60"
              >
                {savingRoad ? 'Menyimpan...' : 'Simpan Jalan'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
