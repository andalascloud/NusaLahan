import { useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import {
  Building2,
  Calculator,
  ChevronRight,
  Clock,
  Compass,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Layers,
  LocateFixed,
  Mail,
  Map as MapIcon,
  MapPin,
  Menu,
  MessageCircle,
  PanelLeftClose,
  PanelLeftOpen,
  Phone,
  Search,
  Tag,
  X,
} from 'lucide-react';
import type {
  Cluster,
  CustomLayer,
  HouseType,
  Lot,
  LotStatus,
  Project,
  SitePageSlug,
} from '../types/domain';
import {
  buildSafeMailtoUrl,
  buildSafeTelUrl,
  buildSafeWebsiteUrl,
  buildWhatsappUrl,
  hasValidCoordinates,
} from '../lib/safeLinks';
import {
  ensureClosedRing,
  FALLBACK_LOCATION,
  formatArea,
  formatCompactIDR,
  formatIDR,
  LAYER_CATEGORY_META,
  LOT_STATUS_META,
} from '../lib/formatters';
import {
  buildArchitecturalGrid,
  buildLocalBaseStyle,
  clearCustomMapLayers,
  ensureMaplibreWorker,
  renderOsmBrightLayer,
  renderOsmBrightMvtLayers,
  type LocalBasemapMode,
  type SimpleGeoJsonCollection,
} from '../lib/osmBrightStyle';
import { SafeImage } from './SafeImage';

ensureMaplibreWorker();

interface LotMapViewProps {
  projects: Project[];
  clusters: Cluster[];
  houseTypes: HouseType[];
  lots: Lot[];
  customLayers: CustomLayer[];
  activeProjectId: string;
  onChangeProject: (projectId: string) => void;
  selectedLotId: string | null;
  onSelectLot: (lotId: string | null) => void;
  onSimulateKpr: (lot: Lot) => void;
  onBookLot: (lot: Lot) => void;
  onToggleLayerVisibility: (layerId: string, visible: boolean) => void;
  mvtEnabled?: boolean;
  tileRevision?: number;
  mobileHeaderVisible?: boolean;
  onToggleMobileHeader?: () => void;
  onOpenInfoPage?: (slug: SitePageSlug) => void;
  onOpenBrochure?: (projectId: string) => void;
  focusDeveloperId?: string | null;
  onClearFocusDeveloper?: () => void;
}

interface LocationState {
  lat: number;
  lng: number;
  source: 'geolocation' | 'fallback';
  label: string;
}

export function LotMapView({
  projects,
  clusters,
  houseTypes,
  lots,
  customLayers,
  activeProjectId,
  onChangeProject,
  selectedLotId,
  onSelectLot,
  onSimulateKpr,
  onBookLot,
  onToggleLayerVisibility,
  mvtEnabled = false,
  tileRevision = 0,
  mobileHeaderVisible = false,
  onToggleMobileHeader,
  onOpenInfoPage,
  onOpenBrochure,
  focusDeveloperId = null,
  onClearFocusDeveloper,
}: LotMapViewProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const styleLoadedRef = useRef(false);
  const labelMarkersRef = useRef<maplibregl.Marker[]>([]);
  const developerMarkersRef = useRef<maplibregl.Marker[]>([]);
  const projectLocationMarkersRef = useRef<maplibregl.Marker[]>([]);
  const locationMarkerRef = useRef<maplibregl.Marker | null>(null);
  const hasAttemptedGeoRef = useRef(false);
  const initialSelectedLotRef = useRef(selectedLotId);
  const [selectedDeveloperId, setSelectedDeveloperId] = useState<string | null>(null);
  const [selectedProjectLocationId, setSelectedProjectLocationId] = useState<string | null>(null);

  const [mapReady, setMapReady] = useState(false);
  const [styleRevision, setStyleRevision] = useState(0);
  const [basemapMode, setBasemapMode] = useState<LocalBasemapMode>('osm_bright');
  const [showLabels, setShowLabels] = useState(true);
  const [isListOpen, setIsListOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true,
  );
  const [showLayerMenu, setShowLayerMenu] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | LotStatus>('all');
  const [clusterFilter, setClusterFilter] = useState<string>('all');
  const [searchCode, setSearchCode] = useState('');
  const [visitorLocation, setVisitorLocation] = useState<LocationState>({
    lat: FALLBACK_LOCATION.lat,
    lng: FALLBACK_LOCATION.lng,
    source: 'fallback',
    label: FALLBACK_LOCATION.label,
  });
  const [locating, setLocating] = useState(false);
  const [hoveredLot, setHoveredLot] = useState<{
    code: string;
    status: LotStatus;
    price: number;
    x: number;
    y: number;
  } | null>(null);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) ?? projects[0],
    [projects, activeProjectId],
  );

  const projectClusters = useMemo(
    () => clusters.filter((c) => c.projectId === activeProject?.id),
    [clusters, activeProject],
  );

  const projectLots = useMemo(
    () => lots.filter((l) => l.projectId === activeProject?.id),
    [lots, activeProject],
  );

  const filteredLots = useMemo(() => {
    const q = searchCode.trim().toLowerCase();
    return projectLots.filter((l) => {
      if (statusFilter !== 'all' && l.status !== statusFilter) return false;
      if (clusterFilter !== 'all' && l.clusterId !== clusterFilter) return false;
      if (q && !l.code.toLowerCase().includes(q) && !l.block.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [projectLots, statusFilter, clusterFilter, searchCode]);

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

  const selectedHouseType = useMemo(
    () => (selectedLot ? houseTypes.find((h) => h.id === selectedLot.houseTypeId) : undefined),
    [houseTypes, selectedLot],
  );

  const selectedCluster = useMemo(
    () => (selectedLot ? clusters.find((c) => c.id === selectedLot.clusterId) : undefined),
    [clusters, selectedLot],
  );

  const kpis = useMemo(() => {
    const total = projectLots.length;
    const available = projectLots.filter((l) => l.status === 'available').length;
    const booked = projectLots.filter((l) => l.status === 'booked').length;
    const sold = projectLots.filter((l) => l.status === 'sold').length;
    return { total, available, booked, sold };
  }, [projectLots]);

  const selectLotRef = useRef(onSelectLot);
  selectLotRef.current = onSelectLot;

  const flyToLocation = (lng: number, lat: number, zoom = 15.5) => {
    mapRef.current?.flyTo({ center: [lng, lat], zoom, duration: 600 });
  };

  const requestVisitorLocation = (flyAfter = true) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      const fb: LocationState = {
        lat: FALLBACK_LOCATION.lat,
        lng: FALLBACK_LOCATION.lng,
        source: 'fallback',
        label: FALLBACK_LOCATION.label,
      };
      setVisitorLocation(fb);
      if (flyAfter) flyToLocation(fb.lng, fb.lat, FALLBACK_LOCATION.zoom);
      return;
    }

    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const next: LocationState = {
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          source: 'geolocation',
          label: `Lokasi Anda (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)})`,
        };
        setVisitorLocation(next);
        setLocating(false);
        if (flyAfter) flyToLocation(next.lng, next.lat, 15.5);
      },
      () => {
        const fb: LocationState = {
          lat: FALLBACK_LOCATION.lat,
          lng: FALLBACK_LOCATION.lng,
          source: 'fallback',
          label: FALLBACK_LOCATION.label,
        };
        setVisitorLocation(fb);
        setLocating(false);
        if (flyAfter) flyToLocation(fb.lng, fb.lat, FALLBACK_LOCATION.zoom);
      },
      { enableHighAccuracy: false, timeout: 4500, maximumAge: 60_000 },
    );
  };

  // Reset cluster filter when switching project
  useEffect(() => {
    setClusterFilter('all');
    setSearchCode('');
  }, [activeProjectId]);

  // Initialize MapLibre GL map (local OSM Bright or Siteplan grid only)
  useEffect(() => {
    if (!mapContainerRef.current) return;
    let cancelled = false;
    styleLoadedRef.current = false;
    setMapReady(false);

    const initLot = initialSelectedLotRef.current
      ? lots.find((l) => l.id === initialSelectedLotRef.current)
      : undefined;
    const initDefaultCluster = activeProject
      ? clusters.find((c) => c.projectId === activeProject.id && c.isDefault)
      : undefined;
    const startCenter: [number, number] = initLot
      ? [initLot.centroidLng, initLot.centroidLat]
      : initDefaultCluster
        ? [initDefaultCluster.centerLng, initDefaultCluster.centerLat]
        : activeProject
          ? [activeProject.centerLng, activeProject.centerLat]
          : [FALLBACK_LOCATION.lng, FALLBACK_LOCATION.lat];
    const startZoom = initLot
      ? 18.2
      : initDefaultCluster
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
      developerMarkersRef.current.forEach((m) => m.remove());
      developerMarkersRef.current = [];
      projectLocationMarkersRef.current.forEach((m) => m.remove());
      projectLocationMarkersRef.current = [];
      locationMarkerRef.current?.remove();
      locationMarkerRef.current = null;
      map.remove();
      mapRef.current = null;
    };
  }, [basemapMode]);

  // Keep default map focus on the project/default cluster; fetch visitor GPS silently only for the reference dot
  useEffect(() => {
    if (!mapReady || hasAttemptedGeoRef.current) return;
    hasAttemptedGeoRef.current = true;
    requestVisitorLocation(false);
  }, [mapReady]);

  // Render subtle reference marker for visitor location or fallback coordinate
  useEffect(() => {
    const map = mapRef.current;
    locationMarkerRef.current?.remove();
    locationMarkerRef.current = null;
    if (!map || !mapReady) return;

    const el = document.createElement('div');
    el.title = visitorLocation.label;
    el.className =
      visitorLocation.source === 'geolocation'
        ? 'w-3.5 h-3.5 rounded-full bg-[#2563EB] border-2 border-white shadow-md'
        : 'w-3.5 h-3.5 rounded-full bg-[#475569] border-2 border-white shadow-md';

    locationMarkerRef.current = new maplibregl.Marker({ element: el, anchor: 'center' })
      .setLngLat([visitorLocation.lng, visitorLocation.lat])
      .addTo(map);

    return () => {
      locationMarkerRef.current?.remove();
      locationMarkerRef.current = null;
    };
  }, [mapReady, visitorLocation, basemapMode]);

  // Render local OSM Bright layers, optional architectural grid, cluster boundaries, and kavling polygons
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !activeProject || !styleLoadedRef.current) return;

    const removeIfExists = (id: string) => {
      try {
        if (map.getLayer(id)) map.removeLayer(id);
      } catch {
        // style torn down
      }
    };
    const removeSourceIfExists = (id: string) => {
      try {
        if (map.getSource(id)) map.removeSource(id);
      } catch {
        // style torn down
      }
    };

    const listeners = {
      click: (_e: maplibregl.MapLayerMouseEvent) => undefined,
      move: (_e: maplibregl.MapLayerMouseEvent) => undefined,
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

      // Cluster boundary outlines
      const clusterGeoJson: SimpleGeoJsonCollection = {
        type: 'FeatureCollection',
        features: projectClusters
          .filter((c) => c.boundaryPoints && c.boundaryPoints.length >= 3)
          .map((c) => ({
            type: 'Feature',
            properties: { name: c.name, code: c.code },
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
          'line-opacity': 0.75,
        },
      });

      // Kavling polygons
      const lotsGeoJson: SimpleGeoJsonCollection = {
        type: 'FeatureCollection',
        features: filteredLots.map((l) => ({
          type: 'Feature',
          id: l.id,
          properties: {
            id: l.id,
            code: l.code,
            status: l.status,
            price: l.price,
            selected: l.id === selectedLotId ? 1 : 0,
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
          'fill-opacity': ['case', ['==', ['get', 'selected'], 1], 0.94, 0.8],
        },
      });

      map.addLayer({
        id: 'lots-outline',
        type: 'line',
        source: 'lots-src',
        paint: { 'line-color': '#FFFFFF', 'line-width': 1.6 },
      });

      map.addLayer({
        id: 'lots-selected-outline',
        type: 'line',
        source: 'lots-src',
        filter: ['==', ['get', 'selected'], 1],
        paint: { 'line-color': '#0F172A', 'line-width': 3 },
      });

      listeners.click = (e: maplibregl.MapLayerMouseEvent) => {
        const id = e.features?.[0]?.properties?.id;
        if (typeof id === 'string') selectLotRef.current(id);
      };
      listeners.move = (e: maplibregl.MapLayerMouseEvent) => {
        map.getCanvas().style.cursor = 'pointer';
        const f = e.features?.[0];
        if (f?.properties) {
          setHoveredLot({
            code: String(f.properties.code),
            status: f.properties.status as LotStatus,
            price: Number(f.properties.price),
            x: e.point.x,
            y: e.point.y,
          });
        }
      };
      listeners.leave = () => {
        map.getCanvas().style.cursor = '';
        setHoveredLot(null);
      };

      map.on('click', 'lots-fill', listeners.click);
      map.on('mousemove', 'lots-fill', listeners.move);
      map.on('mouseleave', 'lots-fill', listeners.leave);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('Style is not done loading')) {
        const retry = () => setStyleRevision((r) => r + 1);
        map.once('idle', retry);
        return () => {
          map.off('idle', retry);
        };
      }
      console.warn('Map layer notice:', msg);
    }

    return () => {
      try {
        map.off('click', 'lots-fill', listeners.click);
        map.off('mousemove', 'lots-fill', listeners.move);
        map.off('mouseleave', 'lots-fill', listeners.leave);
      } catch {
        // map destroyed
      }
    };
  }, [mapReady, styleRevision, activeProject, projectClusters, projectLayers, filteredLots, selectedLotId, basemapMode, mvtEnabled, tileRevision]);

  // Unit Code HTML Markers centered inside each kavling polygon
  useEffect(() => {
    const map = mapRef.current;
    labelMarkersRef.current.forEach((m) => m.remove());
    labelMarkersRef.current = [];
    if (!map || !mapReady || !showLabels) return;

    const updateZoomVisibility = () => {
      const visible = map.getZoom() >= 15.5;
      for (const m of labelMarkersRef.current) {
        m.getElement().style.display = visible ? '' : 'none';
      }
    };

    const markers = filteredLots.map((lot) => {
      const isSelected = lot.id === selectedLotId;
      const el = document.createElement('button');
      el.type = 'button';
      el.textContent = lot.code;
      el.className = isSelected
        ? 'font-mono text-[10px] font-bold leading-none px-1.5 py-0.5 rounded bg-[#0F172A] text-white border border-white shadow-sm cursor-pointer select-none whitespace-nowrap'
        : 'font-mono text-[10px] font-semibold leading-none px-1.5 py-0.5 rounded bg-white/92 text-[#0F172A] border border-black/10 shadow-xs hover:bg-white cursor-pointer select-none whitespace-nowrap';
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        selectLotRef.current(lot.id);
      });
      return new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat([lot.centroidLng, lot.centroidLat])
        .addTo(map);
    });

    labelMarkersRef.current = markers;
    updateZoomVisibility();
    map.on('zoomend', updateZoomVisibility);

    return () => {
      map.off('zoomend', updateZoomVisibility);
      markers.forEach((m) => m.remove());
      labelMarkersRef.current = [];
    };
  }, [mapReady, filteredLots, selectedLotId, showLabels, basemapMode]);

  // Automatic Pengembang (project) markers for all entries with valid coordinates
  useEffect(() => {
    const map = mapRef.current;
    developerMarkersRef.current.forEach((m) => m.remove());
    developerMarkersRef.current = [];
    if (!map || !mapReady) return;

    const validProjects = projects.filter((p) =>
      hasValidCoordinates(p.centerLat, p.centerLng),
    );

    const markers = validProjects.map((proj) => {
      const isSelected = proj.id === selectedDeveloperId;
      const el = document.createElement('button');
      el.type = 'button';
      el.setAttribute('aria-label', `Lokasi pengembang ${proj.name}`);
      el.className = isSelected
        ? 'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0F172A] text-white border-2 border-white shadow-lg cursor-pointer select-none whitespace-nowrap text-[11px] font-semibold transition-transform scale-105'
        : 'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#3D6B57] hover:bg-[#2F5444] text-white border border-white/90 shadow-md cursor-pointer select-none whitespace-nowrap text-[11px] font-semibold transition-transform hover:scale-105';

      const iconWrap = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      iconWrap.setAttribute('viewBox', '0 0 24 24');
      iconWrap.setAttribute('width', '13');
      iconWrap.setAttribute('height', '13');
      iconWrap.setAttribute('fill', 'none');
      iconWrap.setAttribute('stroke', 'currentColor');
      iconWrap.setAttribute('stroke-width', '2.2');
      iconWrap.setAttribute('stroke-linecap', 'round');
      iconWrap.setAttribute('stroke-linejoin', 'round');
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', 'M3 21h18M5 21V7l7-4 7 4v14M9 9h1M14 9h1M9 13h1M14 13h1M10 21v-4h4v4');
      iconWrap.appendChild(path);

      const labelSpan = document.createElement('span');
      const shortName = proj.name.replace(/^PT\.?\s+/i, '').trim();
      labelSpan.textContent = shortName.length > 22 ? `${shortName.slice(0, 20)}…` : shortName;

      el.appendChild(iconWrap);
      el.appendChild(labelSpan);

      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        selectLotRef.current(null);
        setSelectedProjectLocationId(null);
        setSelectedDeveloperId(proj.id);
        map.flyTo({
          center: [proj.centerLng, proj.centerLat],
          zoom: Math.max(map.getZoom(), 16.5),
          duration: 600,
        });
      });

      return new maplibregl.Marker({ element: el, anchor: 'bottom', offset: [0, -6] })
        .setLngLat([proj.centerLng, proj.centerLat])
        .addTo(map);
    });

    developerMarkersRef.current = markers;

    return () => {
      markers.forEach((m) => m.remove());
      developerMarkersRef.current = [];
    };
  }, [mapReady, projects, selectedDeveloperId, basemapMode]);

  // Automatic Lokasi Proyek (cluster) markers for all locations with valid coordinates
  useEffect(() => {
    const map = mapRef.current;
    projectLocationMarkersRef.current.forEach((m) => m.remove());
    projectLocationMarkersRef.current = [];
    if (!map || !mapReady) return;

    const validLocations = clusters.filter((c) =>
      hasValidCoordinates(c.centerLat, c.centerLng),
    );

    const markers = validLocations.map((loc) => {
      const isSelected = loc.id === selectedProjectLocationId;
      const el = document.createElement('button');
      el.type = 'button';
      el.setAttribute('aria-label', `Ringkasan lokasi proyek ${loc.name}`);
      el.className = isSelected
        ? 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0F172A] text-white border-2 border-white shadow-lg cursor-pointer select-none whitespace-nowrap text-[11px] font-semibold transition-transform scale-105'
        : 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/95 hover:bg-white text-[#0F172A] border border-[#CBD5CB] hover:border-[#3D6B57] shadow-md cursor-pointer select-none whitespace-nowrap text-[11px] font-semibold transition-transform hover:scale-105';

      const iconWrap = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      iconWrap.setAttribute('viewBox', '0 0 24 24');
      iconWrap.setAttribute('width', '12');
      iconWrap.setAttribute('height', '12');
      iconWrap.setAttribute('fill', 'none');
      iconWrap.setAttribute('stroke', isSelected ? '#FFFFFF' : '#3D6B57');
      iconWrap.setAttribute('stroke-width', '2.2');
      iconWrap.setAttribute('stroke-linecap', 'round');
      iconWrap.setAttribute('stroke-linejoin', 'round');
      const pinPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      pinPath.setAttribute('d', 'M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z');
      const pinCircle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      pinCircle.setAttribute('cx', '12');
      pinCircle.setAttribute('cy', '10');
      pinCircle.setAttribute('r', '3');
      iconWrap.appendChild(pinPath);
      iconWrap.appendChild(pinCircle);

      const labelSpan = document.createElement('span');
      const shortName = loc.name.trim();
      labelSpan.textContent = shortName.length > 24 ? `${shortName.slice(0, 22)}…` : shortName;

      el.appendChild(iconWrap);
      el.appendChild(labelSpan);

      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        selectLotRef.current(null);
        setSelectedDeveloperId(null);
        setSelectedProjectLocationId(loc.id);
        map.flyTo({
          center: [loc.centerLng, loc.centerLat],
          zoom: Math.max(map.getZoom(), 16.8),
          duration: 600,
        });
      });

      return new maplibregl.Marker({ element: el, anchor: 'top', offset: [0, 6] })
        .setLngLat([loc.centerLng, loc.centerLat])
        .addTo(map);
    });

    projectLocationMarkersRef.current = markers;

    return () => {
      markers.forEach((m) => m.remove());
      projectLocationMarkersRef.current = [];
    };
  }, [mapReady, clusters, selectedProjectLocationId, basemapMode]);

  // Clear developer and project location popups when a lot is selected
  useEffect(() => {
    if (selectedLotId) {
      setSelectedDeveloperId(null);
      setSelectedProjectLocationId(null);
    }
  }, [selectedLotId]);

  // Fly to Pengembang requested from dashboard
  useEffect(() => {
    if (!mapReady || !focusDeveloperId) return;
    const proj = projects.find((p) => p.id === focusDeveloperId);
    if (proj && hasValidCoordinates(proj.centerLat, proj.centerLng)) {
      selectLotRef.current(null);
      setSelectedProjectLocationId(null);
      setSelectedDeveloperId(proj.id);
      flyToLocation(proj.centerLng, proj.centerLat, 17);
    }
    onClearFocusDeveloper?.();
  }, [mapReady, focusDeveloperId, projects, onClearFocusDeveloper]);

  const selectedDeveloper = useMemo(
    () => (selectedDeveloperId ? projects.find((p) => p.id === selectedDeveloperId) ?? null : null),
    [projects, selectedDeveloperId],
  );

  const selectedProjectLocation = useMemo(() => {
    if (!selectedProjectLocationId) return null;
    const loc = clusters.find((c) => c.id === selectedProjectLocationId);
    if (!loc) return null;
    const dev = projects.find((p) => p.id === loc.projectId) ?? null;
    const locLots = lots.filter((l) => l.clusterId === loc.id);
    const available = locLots.filter((l) => l.status === 'available').length;
    const booked = locLots.filter((l) => l.status === 'booked').length;
    const reserved = locLots.filter((l) => l.status === 'reserved').length;
    const sold = locLots.filter((l) => l.status === 'sold').length;
    const availablePrices = locLots.filter((l) => l.status === 'available').map((l) => l.price);
    const allPrices = locLots.map((l) => l.price);
    const startingPrice =
      availablePrices.length > 0
        ? Math.min(...availablePrices)
        : allPrices.length > 0
          ? Math.min(...allPrices)
          : null;
    return {
      loc,
      dev,
      total: locLots.length,
      available,
      booked,
      reserved,
      sold,
      startingPrice,
      priceIsFromAvailable: availablePrices.length > 0,
    };
  }, [selectedProjectLocationId, clusters, projects, lots]);

  const targetFocusLocation = useMemo(() => {
    const selectedFromFilter =
      clusterFilter !== 'all' ? projectClusters.find((c) => c.id === clusterFilter) : undefined;
    const candidate =
      selectedFromFilter ?? projectClusters.find((c) => c.isDefault) ?? projectClusters[0];
    return candidate && hasValidCoordinates(candidate.centerLat, candidate.centerLng)
      ? candidate
      : null;
  }, [clusterFilter, projectClusters]);

  const hasValidDeveloperFocus = Boolean(
    activeProject && hasValidCoordinates(activeProject.centerLat, activeProject.centerLng),
  );

  const handleSelectProject = (projectId: string) => {
    onChangeProject(projectId);
    const defaultCluster = clusters.find((c) => c.projectId === projectId && c.isDefault);
    if (defaultCluster) {
      flyToLocation(defaultCluster.centerLng, defaultCluster.centerLat, defaultCluster.defaultZoom);
      return;
    }
    const proj = projects.find((p) => p.id === projectId);
    if (proj) {
      flyToLocation(proj.centerLng, proj.centerLat, proj.defaultZoom);
    }
  };

  const handleJumpToCluster = (clusterId: string) => {
    setClusterFilter(clusterId);
    if (clusterId === 'all') {
      const defaultCluster = projectClusters.find((c) => c.isDefault);
      if (defaultCluster) {
        flyToLocation(defaultCluster.centerLng, defaultCluster.centerLat, defaultCluster.defaultZoom);
      } else if (activeProject) {
        flyToLocation(activeProject.centerLng, activeProject.centerLat, activeProject.defaultZoom);
      }
      return;
    }
    const cls = projectClusters.find((c) => c.id === clusterId);
    if (cls) flyToLocation(cls.centerLng, cls.centerLat, cls.defaultZoom);
  };

  return (
    <section className="relative h-[100dvh] md:h-[calc(100vh-64px)] min-h-[540px] w-full overflow-hidden bg-[#F2EFE9]">
      {/* Full-Viewport Map Canvas */}
      <div ref={mapContainerRef} className="w-full h-full" />

      {/* Hover Tooltip */}
      {hoveredLot && (
        <div
          className="pointer-events-none absolute z-20 px-3 py-2 bg-white border border-[#E2E6E1] rounded-lg shadow-md text-xs"
          style={{
            left: Math.min(hoveredLot.x + 14, 900),
            top: Math.max(12, hoveredLot.y - 54),
          }}
        >
          <div className="flex items-center gap-2 font-semibold text-[#0F172A]">
            <span>Kavling {hoveredLot.code}</span>
            <span className="text-[#CBD5CB]">·</span>
            <span className={LOT_STATUS_META[hoveredLot.status].text}>
              {LOT_STATUS_META[hoveredLot.status].label}
            </span>
          </div>
          <div className="font-mono text-[#475569] tabular-nums mt-0.5">
            {formatCompactIDR(hoveredLot.price)}
          </div>
        </div>
      )}

      {/* Collapsible Floating Left Lot List Panel */}
      {isListOpen ? (
        <aside
          className={`absolute left-3 md:left-4 bottom-14 z-20 w-[308px] max-w-[calc(100vw-80px)] md:max-w-[calc(100vw-32px)] bg-white/96 backdrop-blur border border-[#E2E6E1] rounded-xl shadow-lg flex flex-col overflow-hidden transition-transform duration-200 motion-reduce:transition-none ${
            mobileHeaderVisible ? 'top-[76px] md:top-4' : 'top-3 md:top-4'
          }`}
        >
          <div className="px-4 py-3 border-b border-[#E2E6E1] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <MapPin className="w-4 h-4 text-[#3D6B57] shrink-0" />
              <select
                value={activeProject?.id ?? ''}
                onChange={(e) => handleSelectProject(e.target.value)}
                aria-label="Pilih pengembang"
                className="text-sm font-semibold text-[#0F172A] bg-transparent pr-1 focus:outline-none cursor-pointer truncate w-full"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.city})
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={() => setIsListOpen(false)}
              className="p-1.5 text-[#64748B] hover:text-[#0F172A] rounded-lg hover:bg-[#F0F3F0] shrink-0"
              title="Lipat daftar kavling"
              aria-label="Lipat daftar kavling"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          </div>

          <div className="px-3.5 py-3 border-b border-[#E2E6E1] space-y-2.5 bg-[#F7F8F6]/70">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchCode}
                  onChange={(e) => setSearchCode(e.target.value)}
                  placeholder="Cari kode (A-01)"
                  className="w-full pl-8 pr-2.5 py-1.5 text-xs border border-[#E2E6E1] rounded-lg bg-white focus:outline-none focus:border-[#3D6B57]"
                />
              </div>
              <select
                value={clusterFilter}
                onChange={(e) => handleJumpToCluster(e.target.value)}
                aria-label="Filter lokasi proyek"
                className="text-xs text-[#475569] bg-white border border-[#E2E6E1] rounded-lg px-2 py-1.5 focus:outline-none focus:border-[#3D6B57] max-w-[116px]"
              >
                <option value="all">Semua</option>
                {projectClusters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} · {c.name.replace(/^(Cluster|Lokasi Proyek)\s+/i, '')}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-4 gap-1 p-0.5 bg-[#E9EDE9] rounded-lg text-[11px]">
              {(
                [
                  { id: 'all', label: `Semua`, count: kpis.total },
                  { id: 'available', label: `Tersedia`, count: kpis.available },
                  { id: 'booked', label: `Pesan`, count: kpis.booked },
                  { id: 'sold', label: `Terjual`, count: kpis.sold },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`py-1 rounded-md font-medium transition-colors tabular-nums truncate ${
                    statusFilter === tab.id
                      ? 'bg-white text-[#0F172A] shadow-xs'
                      : 'text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  {tab.label} ({tab.count})
                </button>
              ))}
            </div>
          </div>

          {/* Scrollable Kavling List */}
          <div className="divide-y divide-[#E2E6E1] overflow-y-auto flex-1">
            {filteredLots.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#64748B]">
                Tidak ada kavling yang sesuai dengan filter.
              </div>
            ) : (
              filteredLots.map((lot) => {
                const ht = houseTypes.find((h) => h.id === lot.houseTypeId);
                const active = lot.id === selectedLotId;
                return (
                  <button
                    key={lot.id}
                    type="button"
                    onClick={() => {
                      onSelectLot(lot.id);
                      flyToLocation(lot.centroidLng, lot.centroidLat, 18.2);
                    }}
                    className={`w-full px-4 py-3 text-left transition-colors flex items-center justify-between gap-2 ${
                      active ? 'bg-[#EAF1ED]' : 'hover:bg-[#F7F8F6]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-xs">
                        <span className="font-mono font-semibold text-[#0F172A]">{lot.code}</span>
                        <span className="text-[#CBD5CB]">·</span>
                        <span className={`font-medium ${LOT_STATUS_META[lot.status].text}`}>
                          {LOT_STATUS_META[lot.status].label}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#64748B] mt-0.5 truncate">
                        {ht?.name} · LT {lot.landArea} m² · {lot.orientation}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="font-mono text-xs font-semibold tabular-nums text-[#0F172A]">
                        {formatCompactIDR(lot.price)}
                      </span>
                      <ChevronRight className="w-3.5 h-3.5 text-[#94A3B8]" />
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Read-only Layer Toggle Footer */}
          <div className="border-t border-[#E2E6E1] px-4 py-2.5 bg-white">
            <button
              type="button"
              onClick={() => setShowLayerMenu((v) => !v)}
              className="w-full flex items-center justify-between text-xs font-medium text-[#475569] hover:text-[#0F172A]"
            >
              <span className="flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-[#3D6B57]" />
                Layer Peta ({projectLayers.length})
              </span>
              <span className="text-[11px] text-[#64748B]">{showLayerMenu ? 'Tutup' : 'Tampilkan'}</span>
            </button>
            {showLayerMenu && (
              <div className="mt-2 pt-2 border-t border-[#E2E6E1] space-y-1.5 max-h-36 overflow-y-auto">
                {projectLayers.length === 0 ? (
                  <p className="text-[11px] text-[#64748B]">Belum ada layer lokal.</p>
                ) : (
                  projectLayers.map((ly) => (
                    <button
                      key={ly.id}
                      type="button"
                      onClick={() => onToggleLayerVisibility(ly.id, !ly.visible)}
                      className="w-full flex items-center justify-between gap-2 text-[11px] py-1 text-left hover:text-[#0F172A]"
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-xs shrink-0 border border-black/15"
                          style={{ backgroundColor: ly.color }}
                        />
                        <span className="truncate text-[#334155]">
                          {ly.name} ({LAYER_CATEGORY_META[ly.category].label})
                        </span>
                      </span>
                      {ly.visible ? (
                        <Eye className="w-3.5 h-3.5 text-[#3D6B57] shrink-0" />
                      ) : (
                        <EyeOff className="w-3.5 h-3.5 text-[#94A3B8] shrink-0" />
                      )}
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        </aside>
      ) : (
        <div
          className={`absolute left-3 md:left-4 z-20 flex items-center gap-2 transition-all duration-200 motion-reduce:transition-none ${
            mobileHeaderVisible ? 'top-[76px] md:top-4' : 'top-3 md:top-4'
          }`}
        >
          {onToggleMobileHeader && (
            <button
              type="button"
              onClick={onToggleMobileHeader}
              aria-label={mobileHeaderVisible ? 'Sembunyikan navigasi atas' : 'Tampilkan navigasi atas'}
              title={mobileHeaderVisible ? 'Sembunyikan header' : 'Menu & navigasi'}
              className={`md:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border shadow-md backdrop-blur transition-colors ${
                mobileHeaderVisible
                  ? 'bg-[#EAF1ED] border-[#3D6B57] text-[#244235]'
                  : 'bg-white/96 border-[#E2E6E1] text-[#0F172A] hover:border-[#3D6B57]'
              }`}
            >
              {mobileHeaderVisible ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsListOpen(true)}
            className="min-h-[44px] md:min-h-0 px-3.5 py-2.5 bg-white/96 backdrop-blur border border-[#E2E6E1] rounded-xl shadow-md text-xs font-semibold text-[#0F172A] hover:border-[#3D6B57] inline-flex items-center gap-2 whitespace-nowrap transition-colors"
          >
            <PanelLeftOpen className="w-4 h-4 text-[#3D6B57] shrink-0" />
            Daftar Kavling ({filteredLots.length})
          </button>
        </div>
      )}

      {/* Top-Right View Controls: Vertical Icon-Only Rail on Mobile, Horizontal Labeled Bar on Desktop */}
      <div
        className={`absolute right-3 md:right-4 z-20 flex flex-col md:flex-row md:flex-wrap items-end md:items-center justify-end gap-2 transition-all duration-200 motion-reduce:transition-none ${
          mobileHeaderVisible ? 'top-[76px] md:top-4' : 'top-3 md:top-4'
        }`}
      >
        {/* Mobile: single icon toggle for Basemap */}
        <button
          type="button"
          onClick={() => setBasemapMode((m) => (m === 'osm_bright' ? 'minimal' : 'osm_bright'))}
          title={basemapMode === 'osm_bright' ? 'Peta: OSM Bright (ketuk ganti ke Siteplan)' : 'Peta: Siteplan (ketuk ganti ke OSM Bright)'}
          aria-label="Ganti gaya peta dasar"
          className={`md:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border shadow-md backdrop-blur transition-colors ${
            basemapMode === 'minimal'
              ? 'bg-[#EAF1ED]/95 border-[#3D6B57] text-[#244235]'
              : 'bg-white/95 border-[#E2E6E1] text-[#0F172A] hover:border-[#3D6B57]'
          }`}
        >
          <MapIcon className="w-4 h-4" />
        </button>

        {/* Desktop: segmented basemap toggle */}
        <div className="hidden md:flex items-center gap-1 p-1 bg-white/95 backdrop-blur border border-[#E2E6E1] rounded-lg shadow-xs">
          {(
            [
              { id: 'osm_bright', label: 'OSM Bright' },
              { id: 'minimal', label: 'Siteplan' },
            ] as const
          ).map((mode) => (
            <button
              key={mode.id}
              type="button"
              onClick={() => setBasemapMode(mode.id)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                basemapMode === mode.id
                  ? 'bg-[#EAF1ED] text-[#244235]'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              {mode.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setShowLabels((v) => !v)}
          title={showLabels ? 'Sembunyikan label kavling' : 'Tampilkan label kavling'}
          aria-label={showLabels ? 'Sembunyikan label kavling' : 'Tampilkan label kavling'}
          className={`min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 flex items-center justify-center md:px-2.5 md:py-1.5 bg-white/95 backdrop-blur border rounded-xl md:rounded-lg text-xs font-medium shadow-md md:shadow-xs transition-colors ${
            showLabels
              ? 'border-[#3D6B57] text-[#244235] bg-[#EAF1ED]/95'
              : 'border-[#E2E6E1] text-[#475569] hover:text-[#0F172A]'
          }`}
        >
          <Tag className="w-4 h-4 md:hidden" />
          <span className="hidden md:inline">Label</span>
        </button>

        <button
          type="button"
          disabled={!hasValidDeveloperFocus}
          onClick={() => {
            if (!activeProject || !hasValidCoordinates(activeProject.centerLat, activeProject.centerLng)) {
              return;
            }
            onSelectLot(null);
            setSelectedProjectLocationId(null);
            setSelectedDeveloperId(activeProject.id);
            flyToLocation(activeProject.centerLng, activeProject.centerLat, activeProject.defaultZoom);
          }}
          className="min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 flex items-center justify-center md:px-2.5 md:py-1.5 bg-white/95 backdrop-blur border border-[#E2E6E1] hover:border-[#3D6B57] rounded-xl md:rounded-lg text-xs font-medium text-[#0F172A] shadow-md md:shadow-xs md:inline-flex md:gap-1.5 whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
          title="Pusatkan ke lokasi pengembang aktif"
          aria-label="Pusatkan ke lokasi pengembang"
        >
          <Building2 className="w-4 h-4 md:w-3.5 md:h-3.5 text-[#3D6B57]" />
          <span className="hidden md:inline">Pengembang</span>
        </button>

        <button
          type="button"
          disabled={!targetFocusLocation}
          onClick={() => {
            if (!targetFocusLocation) return;
            onSelectLot(null);
            setSelectedDeveloperId(null);
            setSelectedProjectLocationId(targetFocusLocation.id);
            flyToLocation(
              targetFocusLocation.centerLng,
              targetFocusLocation.centerLat,
              targetFocusLocation.defaultZoom,
            );
          }}
          className="min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 flex items-center justify-center md:px-2.5 md:py-1.5 bg-white/95 backdrop-blur border border-[#E2E6E1] hover:border-[#3D6B57] rounded-xl md:rounded-lg text-xs font-medium text-[#0F172A] shadow-md md:shadow-xs md:inline-flex md:gap-1.5 whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
          title={
            targetFocusLocation
              ? `Pusatkan ke lokasi proyek ${targetFocusLocation.name}`
              : 'Belum ada lokasi proyek berkoordinat valid'
          }
          aria-label="Pusatkan ke lokasi proyek"
        >
          <MapPin className="w-4 h-4 md:w-3.5 md:h-3.5 text-[#3D6B57]" />
          <span className="hidden md:inline">Proyek</span>
        </button>

        <button
          type="button"
          onClick={() => requestVisitorLocation(true)}
          disabled={locating}
          className="min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 flex items-center justify-center md:px-2.5 md:py-1.5 bg-white/95 backdrop-blur border border-[#E2E6E1] hover:border-[#3D6B57] rounded-xl md:rounded-lg text-xs font-medium text-[#0F172A] shadow-md md:shadow-xs md:inline-flex md:gap-1.5 whitespace-nowrap disabled:opacity-60"
          title="Gunakan lokasi saya (fallback: Padang -0.902037, 100.401205)"
          aria-label="Lokasi saya"
        >
          <LocateFixed className={`w-4 h-4 md:w-3.5 md:h-3.5 text-[#3D6B57] ${locating ? 'animate-pulse' : ''}`} />
          <span className="hidden md:inline">{locating ? 'Mencari...' : 'Lokasi Saya'}</span>
        </button>
      </div>

      {/* Floating Right Lot Detail Card (Shown only when a unit is selected) */}
      {selectedLot && (
        <aside className="hidden md:flex flex-col absolute top-16 right-4 bottom-16 z-20 w-[348px] bg-white border border-[#E2E6E1] rounded-xl shadow-xl overflow-hidden">
          <div className="relative h-44 shrink-0">
            <SafeImage
              src={selectedHouseType?.imageUrl || activeProject?.heroImage}
              alt={selectedHouseType?.name || `Kavling ${selectedLot.code}`}
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />
            <button
              type="button"
              onClick={() => onSelectLot(null)}
              className="absolute top-3 right-3 p-1.5 bg-white/92 hover:bg-white text-[#0F172A] rounded-lg"
              aria-label="Tutup detail kavling"
            >
              <X className="w-4 h-4" />
            </button>
            <div className="absolute bottom-3 left-4 right-4 text-white">
              <p className="text-xs text-white/85">
                {selectedCluster?.name} · {LOT_STATUS_META[selectedLot.status].label}
              </p>
              <h2 className="text-xl font-bold tracking-tight mt-0.5">Kavling {selectedLot.code}</h2>
            </div>
          </div>

          <div className="p-4 space-y-4 overflow-y-auto flex-1">
            <div>
              <p className="text-xs text-[#64748B]">Harga Penawaran</p>
              <p className="font-mono text-2xl font-semibold tabular-nums text-[#0F172A] mt-0.5">
                {formatIDR(selectedLot.price)}
              </p>
              <p className="text-xs text-[#475569] mt-0.5">
                {selectedHouseType?.name} · {selectedHouseType?.bedrooms ?? 0} KT ·{' '}
                {selectedHouseType?.bathrooms ?? 0} KM · {selectedHouseType?.floors ?? 1} Lantai
              </p>
            </div>

            <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 py-3 border-y border-[#E2E6E1] text-xs">
              <div>
                <p className="text-[#64748B]">Luas Tanah</p>
                <p className="font-mono font-semibold tabular-nums text-[#0F172A] mt-0.5">
                  {formatArea(selectedLot.landArea)}
                </p>
              </div>
              <div>
                <p className="text-[#64748B]">Luas Bangunan</p>
                <p className="font-mono font-semibold tabular-nums text-[#0F172A] mt-0.5">
                  {formatArea(selectedLot.buildingArea)}
                </p>
              </div>
              <div>
                <p className="text-[#64748B]">Arah Hadap</p>
                <p className="font-medium text-[#0F172A] mt-0.5 flex items-center gap-1">
                  <Compass className="w-3.5 h-3.5 text-[#3D6B57]" />
                  {selectedLot.orientation}
                </p>
              </div>
              <div>
                <p className="text-[#64748B]">Status Unit</p>
                <p className={`font-semibold mt-0.5 ${LOT_STATUS_META[selectedLot.status].text}`}>
                  {LOT_STATUS_META[selectedLot.status].label}
                </p>
              </div>
            </div>

            {selectedLot.notes && (
              <p className="text-xs text-[#475569] leading-relaxed">{selectedLot.notes}</p>
            )}

            <p className="text-xs text-[#64748B]">
              Konsultan Properti:{' '}
              <span className="font-medium text-[#0F172A]">
                {selectedLot.assignedSalesName || 'Tim Sales NusaLahan'}
              </span>
            </p>
          </div>

          <div className="p-4 border-t border-[#E2E6E1] space-y-2 bg-[#F7F8F6]">
            <button
              type="button"
              disabled={selectedLot.status !== 'available'}
              onClick={() => onBookLot(selectedLot)}
              className="w-full py-2.5 px-4 text-sm font-medium text-white bg-[#3D6B57] hover:bg-[#2F5444] disabled:bg-[#94A3B8] disabled:cursor-not-allowed rounded-lg transition-colors"
            >
              {selectedLot.status === 'available'
                ? 'Pesan Unit Sekarang'
                : `Unit ${LOT_STATUS_META[selectedLot.status].label}`}
            </button>
            <button
              type="button"
              onClick={() => onSimulateKpr(selectedLot)}
              className="w-full py-2 px-4 text-xs font-medium text-[#0F172A] bg-white border border-[#E2E6E1] hover:border-[#3D6B57] rounded-lg flex items-center justify-center gap-2 transition-colors"
            >
              <Calculator className="w-4 h-4 text-[#3D6B57]" />
              Simulasi KPR Unit Ini
            </button>
          </div>
        </aside>
      )}

      {/* Mobile Bottom Detail Sheet */}
      {selectedLot && (
        <div className="md:hidden fixed inset-x-0 bottom-0 z-30 bg-white border-t border-[#E2E6E1] p-4 shadow-xl">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs text-[#64748B]">
                {LOT_STATUS_META[selectedLot.status].label} · LT {selectedLot.landArea} m² · LB {selectedLot.buildingArea} m²
              </p>
              <h3 className="text-base font-bold text-[#0F172A]">Kavling {selectedLot.code}</h3>
              <p className="font-mono text-sm font-semibold text-[#3D6B57] tabular-nums">
                {formatIDR(selectedLot.price)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onSelectLot(null)}
              className="p-1.5 text-[#64748B]"
              aria-label="Tutup detail"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2 mt-3">
            <button
              type="button"
              onClick={() => onSimulateKpr(selectedLot)}
              className="py-2 text-xs font-medium text-[#0F172A] border border-[#E2E6E1] rounded-lg"
            >
              Simulasi KPR
            </button>
            <button
              type="button"
              disabled={selectedLot.status !== 'available'}
              onClick={() => onBookLot(selectedLot)}
              className="py-2 text-xs font-medium text-white bg-[#3D6B57] disabled:bg-[#94A3B8] rounded-lg"
            >
              {selectedLot.status === 'available' ? 'Pesan Unit' : LOT_STATUS_META[selectedLot.status].label}
            </button>
          </div>
        </div>
      )}

      {/* Pengembang Contact Popup Card */}
      {selectedDeveloper && !selectedLot && (() => {
        const waUrl = buildWhatsappUrl(selectedDeveloper.whatsapp, selectedDeveloper.name);
        const telUrl = buildSafeTelUrl(selectedDeveloper.phone);
        const mailUrl = buildSafeMailtoUrl(selectedDeveloper.email);
        const webUrl = buildSafeWebsiteUrl(selectedDeveloper.website);
        const devLocations = clusters.filter((c) => c.projectId === selectedDeveloper.id);
        return (
          <div
            role="dialog"
            aria-label={`Kontak pengembang ${selectedDeveloper.name}`}
            className="fixed md:absolute inset-x-3 md:inset-x-auto bottom-14 md:bottom-12 md:right-4 z-30 w-auto md:w-[340px] max-h-[65vh] overflow-y-auto bg-white border border-[#E2E6E1] rounded-xl shadow-lg p-4 space-y-3"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-[#3D6B57] inline-flex items-center gap-1">
                  <Building2 className="w-3.5 h-3.5" />
                  Pengembang
                </p>
                <h3 className="text-sm font-bold text-[#0F172A] mt-0.5 leading-snug">
                  {selectedDeveloper.name}
                </h3>
                {selectedDeveloper.contactPerson && (
                  <p className="text-xs text-[#475569] mt-0.5">
                    Narahubung: {selectedDeveloper.contactPerson}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedDeveloperId(null)}
                className="p-1.5 text-[#64748B] hover:text-[#0F172A] hover:bg-[#F0F3F0] rounded-md shrink-0"
                aria-label="Tutup popup pengembang"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5 text-xs text-[#475569] border-t border-[#E2E6E1] pt-2.5">
              {selectedDeveloper.address && (
                <p className="flex items-start gap-2 leading-relaxed">
                  <MapPin className="w-3.5 h-3.5 text-[#64748B] mt-0.5 shrink-0" />
                  <span>{selectedDeveloper.address}</span>
                </p>
              )}
              {selectedDeveloper.officeHours && (
                <p className="flex items-center gap-2">
                  <Clock className="w-3.5 h-3.5 text-[#64748B] shrink-0" />
                  <span>{selectedDeveloper.officeHours}</span>
                </p>
              )}
              {hasValidCoordinates(selectedDeveloper.centerLat, selectedDeveloper.centerLng) && (
                <p className="font-mono text-[10px] text-[#64748B] tabular-nums pl-5">
                  {selectedDeveloper.centerLat.toFixed(6)}, {selectedDeveloper.centerLng.toFixed(6)}
                </p>
              )}
            </div>

            {devLocations.length > 0 && (
              <div className="border-t border-[#E2E6E1] pt-2.5 text-xs">
                <p className="text-[11px] font-medium text-[#64748B] mb-1">Lokasi proyek:</p>
                <div className="flex flex-wrap gap-1.5">
                  {devLocations.map((loc) => (
                    <button
                      key={loc.id}
                      type="button"
                      onClick={() => {
                        onChangeProject(selectedDeveloper.id);
                        setClusterFilter(loc.id);
                        setSelectedDeveloperId(null);
                        setSelectedProjectLocationId(loc.id);
                        flyToLocation(loc.centerLng, loc.centerLat, loc.defaultZoom);
                      }}
                      className="px-2 py-1 text-[11px] font-medium text-[#0F172A] bg-[#F0F3F0] hover:bg-[#EAF1ED] hover:text-[#244235] rounded-md transition-colors"
                    >
                      {loc.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="border-t border-[#E2E6E1] pt-3 space-y-2">
              {waUrl && (
                <a
                  href={waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full py-2 px-3 text-xs font-medium text-white bg-[#3D6B57] hover:bg-[#2F5444] rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <MessageCircle className="w-4 h-4" />
                  Chat WhatsApp
                </a>
              )}
              <div className="flex flex-wrap items-center gap-2">
                {telUrl && (
                  <a
                    href={telUrl}
                    className="flex-1 min-w-[90px] py-1.5 px-2.5 text-[11px] font-medium text-[#0F172A] border border-[#E2E6E1] hover:border-[#3D6B57] rounded-lg inline-flex items-center justify-center gap-1"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    Telepon
                  </a>
                )}
                {mailUrl && (
                  <a
                    href={mailUrl}
                    className="flex-1 min-w-[90px] py-1.5 px-2.5 text-[11px] font-medium text-[#0F172A] border border-[#E2E6E1] hover:border-[#3D6B57] rounded-lg inline-flex items-center justify-center gap-1"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    Email
                  </a>
                )}
                {webUrl && (
                  <a
                    href={webUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 min-w-[90px] py-1.5 px-2.5 text-[11px] font-medium text-[#0F172A] border border-[#E2E6E1] hover:border-[#3D6B57] rounded-lg inline-flex items-center justify-center gap-1"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Website
                  </a>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Lokasi Proyek Summary Popup Card */}
      {selectedProjectLocation && !selectedLot && !selectedDeveloper && (() => {
        const { loc, dev, total, available, booked, reserved, sold, startingPrice, priceIsFromAvailable } =
          selectedProjectLocation;
        const waUrl = dev ? buildWhatsappUrl(dev.whatsapp, `${loc.name} — ${dev.name}`) : null;
        const telUrl = dev ? buildSafeTelUrl(dev.phone) : null;
        const mailUrl = dev ? buildSafeMailtoUrl(dev.email) : null;
        const webUrl = dev ? buildSafeWebsiteUrl(dev.website) : null;
        return (
          <div
            role="dialog"
            aria-label={`Ringkasan proyek ${loc.name}`}
            className="fixed md:absolute inset-x-3 md:inset-x-auto bottom-14 md:bottom-12 md:right-4 z-30 w-auto md:w-[356px] max-h-[68vh] overflow-y-auto bg-white border border-[#E2E6E1] rounded-xl shadow-lg p-4 space-y-3"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-[#3D6B57] inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Lokasi Proyek{loc.code ? ` · ${loc.code}` : ''}
                  </span>
                </p>
                <h3 className="text-sm font-bold text-[#0F172A] mt-0.5 leading-snug">
                  {loc.name}
                </h3>
                {dev && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedProjectLocationId(null);
                      setSelectedDeveloperId(dev.id);
                      if (hasValidCoordinates(dev.centerLat, dev.centerLng)) {
                        flyToLocation(dev.centerLng, dev.centerLat, Math.max(mapRef.current?.getZoom() ?? 16, 16.5));
                      }
                    }}
                    className="text-xs text-[#475569] hover:text-[#3D6B57] hover:underline mt-0.5 inline-flex items-center gap-1 text-left cursor-pointer"
                  >
                    <Building2 className="w-3 h-3 shrink-0" />
                    <span className="truncate">{dev.name}</span>
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedProjectLocationId(null)}
                className="p-1.5 text-[#64748B] hover:text-[#0F172A] hover:bg-[#F0F3F0] rounded-md shrink-0"
                aria-label="Tutup ringkasan proyek"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Unit Availability Summary Grid */}
            <div className="border-y border-[#E2E6E1] py-3 space-y-2">
              <div className="grid grid-cols-4 divide-x divide-[#E2E6E1] text-center">
                <div className="px-1">
                  <p className="font-mono text-base font-bold tabular-nums text-[#3D6B57]">{available}</p>
                  <p className="text-[10px] text-[#64748B]">Tersedia</p>
                </div>
                <div className="px-1">
                  <p className="font-mono text-base font-bold tabular-nums text-[#B45309]">{booked}</p>
                  <p className="text-[10px] text-[#64748B]">Dipesan</p>
                </div>
                <div className="px-1">
                  <p className="font-mono text-base font-bold tabular-nums text-[#0F172A]">{sold}</p>
                  <p className="text-[10px] text-[#64748B]">Terjual</p>
                </div>
                <div className="px-1">
                  <p className="font-mono text-base font-bold tabular-nums text-[#475569]">{total}</p>
                  <p className="text-[10px] text-[#64748B]">Total</p>
                </div>
              </div>
              {reserved > 0 && (
                <p className="text-[10px] text-[#64748B] text-center">
                  Termasuk <span className="font-mono font-semibold tabular-nums">{reserved}</span> unit status Hold.
                </p>
              )}
              <div className="flex items-baseline justify-between pt-2 border-t border-[#E2E6E1]/70 text-xs">
                <span className="text-[#64748B]">
                  {startingPrice !== null && !priceIsFromAvailable ? 'Harga Terakhir' : 'Harga Mulai'}
                </span>
                <span className="font-mono font-semibold tabular-nums text-[#0F172A]">
                  {startingPrice !== null ? formatIDR(startingPrice) : 'Belum ada unit'}
                </span>
              </div>
            </div>

            <div className="space-y-1.5 text-xs text-[#475569]">
              {loc.description && (
                <p className="leading-relaxed">{loc.description}</p>
              )}
              {dev?.city && (
                <p className="text-[11px] text-[#64748B]">
                  Kota: <span className="text-[#0F172A] font-medium">{dev.city}</span>
                </p>
              )}
              {hasValidCoordinates(loc.centerLat, loc.centerLng) && (
                <p className="font-mono text-[10px] text-[#64748B] tabular-nums">
                  {loc.centerLat.toFixed(6)}, {loc.centerLng.toFixed(6)}
                </p>
              )}
            </div>

            <div className="border-t border-[#E2E6E1] pt-3 space-y-2">
              <button
                type="button"
                onClick={() => {
                  const targetProjectId = dev?.id ?? loc.projectId;
                  if (targetProjectId !== activeProjectId) {
                    onChangeProject(targetProjectId);
                  }
                  setSelectedProjectLocationId(null);
                  onOpenBrochure?.(targetProjectId);
                }}
                className="w-full py-2 px-3 text-xs font-medium text-[#0F172A] bg-[#F0F3F0] hover:bg-[#EAF1ED] hover:text-[#244235] rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-[#3D6B57]" />
                Lihat Brosur
              </button>

              {waUrl && (
                <a
                  href={waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full py-2 px-3 text-xs font-medium text-white bg-[#3D6B57] hover:bg-[#2F5444] rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <MessageCircle className="w-4 h-4" />
                  Chat WhatsApp Pengembang
                </a>
              )}

              {(telUrl || mailUrl || webUrl) && (
                <div className="flex flex-wrap items-center gap-2">
                  {telUrl && (
                    <a
                      href={telUrl}
                      className="flex-1 min-w-[84px] py-1.5 px-2.5 text-[11px] font-medium text-[#0F172A] border border-[#E2E6E1] hover:border-[#3D6B57] rounded-lg inline-flex items-center justify-center gap-1"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      Telepon
                    </a>
                  )}
                  {mailUrl && (
                    <a
                      href={mailUrl}
                      className="flex-1 min-w-[84px] py-1.5 px-2.5 text-[11px] font-medium text-[#0F172A] border border-[#E2E6E1] hover:border-[#3D6B57] rounded-lg inline-flex items-center justify-center gap-1"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      Email
                    </a>
                  )}
                  {webUrl && (
                    <a
                      href={webUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 min-w-[84px] py-1.5 px-2.5 text-[11px] font-medium text-[#0F172A] border border-[#E2E6E1] hover:border-[#3D6B57] rounded-lg inline-flex items-center justify-center gap-1"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Website
                    </a>
                  )}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* Bottom-Left Compact Legend & Empty Context Hint */}
      <div className="absolute bottom-3 left-4 z-10 flex flex-wrap items-center gap-2">
        <div className="bg-white/95 backdrop-blur border border-[#E2E6E1] rounded-lg px-3 py-1.5 shadow-xs flex items-center gap-3 text-[11px]">
          {(['available', 'booked', 'reserved', 'sold'] as LotStatus[]).map((st) => (
            <div key={st} className="flex items-center gap-1.5">
              <span
                className="w-2.5 h-2.5 rounded-xs border border-black/15"
                style={{ backgroundColor: LOT_STATUS_META[st].fill }}
              />
              <span className="font-medium text-[#0F172A]">{LOT_STATUS_META[st].label}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Bottom-Right Active Location Reference & Quick Info Links */}
      <div className="hidden sm:flex items-center gap-2 absolute bottom-3 right-14 z-10 px-2.5 py-1 bg-white/92 backdrop-blur border border-[#E2E6E1] rounded-md text-[10px] text-[#475569] font-mono">
        <span>{visitorLocation.source === 'geolocation' ? 'GPS:' : 'Fallback:'} {visitorLocation.lat.toFixed(6)}, {visitorLocation.lng.toFixed(6)}</span>
        <span className="text-[#CBD5CB]">·</span>
        <span className="font-sans">
          {mvtEnabled
            ? basemapMode === 'osm_bright'
              ? 'PostGIS MVT · OSM Bright'
              : 'PostGIS MVT · Siteplan'
            : basemapMode === 'osm_bright'
              ? 'OSM Bright Lokal'
              : 'Siteplan Grid'}
        </span>
        {onOpenInfoPage && (
          <>
            <span className="text-[#CBD5CB]">·</span>
            <div className="font-sans flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onOpenInfoPage('about')}
                className="hover:text-[#0F172A] hover:underline whitespace-nowrap"
              >
                Tentang
              </button>
              <span className="text-[#CBD5CB]">·</span>
              <button
                type="button"
                onClick={() => onOpenInfoPage('terms')}
                className="hover:text-[#0F172A] hover:underline whitespace-nowrap"
              >
                Syarat
              </button>
              <span className="text-[#CBD5CB]">·</span>
              <button
                type="button"
                onClick={() => onOpenInfoPage('privacy')}
                className="hover:text-[#0F172A] hover:underline whitespace-nowrap"
              >
                Privasi
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
