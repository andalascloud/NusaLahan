import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Database,
  FileJson,
  Globe,
  Layers,
  RefreshCw,
  Terminal,
  Upload,
  X,
} from 'lucide-react';
import type { CustomLayer, LayerCategory, Project, StoredMapFeature } from '../types/domain';
import { LAYER_CATEGORY_META, OSM_BRIGHT_CATEGORY_META } from '../lib/formatters';
import { fetchExternalLayerStatusApi, type ExternalLayerStatus } from '../lib/api';

export interface SaveLayerPayload {
  projectId: string;
  name: string;
  sourceType: 'osm_pbf' | 'geojson';
  category: LayerCategory;
  color: string;
  fillOpacity: number;
  lineWidth: number;
  isGlobal?: boolean;
  zIndexOverride?: number;
  features: StoredMapFeature[];
  bbox?: number[] | null;
}

interface GeoImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  projects: Project[];
  activeProjectId: string;
  onSaveLayers: (layers: SaveLayerPayload[], bbox?: number[] | null) => Promise<CustomLayer[]>;
  onDirectImportOsmPbf?: (params: {
    projectId: string;
    name: string;
    categories: LayerCategory[];
    isGlobal?: boolean;
    buffer: Blob | File | ArrayBuffer;
  }) => Promise<{ layers: CustomLayer[]; totalFeatures: number; bbox: number[] | null }>;
}

const ALL_CATEGORIES: LayerCategory[] = ['landuse', 'water', 'road', 'building', 'facility', 'boundary'];

function parseGeoJsonText(text: string): { features: StoredMapFeature[]; bbox: number[] | null } {
  const json = JSON.parse(text);
  const rawFeatures =
    json?.type === 'FeatureCollection' && Array.isArray(json.features)
      ? json.features
      : json?.type === 'Feature'
        ? [json]
        : json?.type && json?.coordinates
          ? [{ type: 'Feature', geometry: json, properties: {} }]
          : [];

  const out: StoredMapFeature[] = [];
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;

  const track = (lng: number, lat: number) => {
    if (lng < minLng) minLng = lng;
    if (lat < minLat) minLat = lat;
    if (lng > maxLng) maxLng = lng;
    if (lat > maxLat) maxLat = lat;
  };

  for (let i = 0; i < rawFeatures.length && out.length < 800; i += 1) {
    const f = rawFeatures[i];
    const geom = f?.geometry;
    if (!geom || !geom.coordinates) continue;
    const props = (f.properties ?? {}) as Record<string, unknown>;
    const name = String(props.name ?? props.label ?? props.nama ?? props.code ?? `Fitur ${i + 1}`).slice(0, 80);
    const kind = String(props.type ?? props.kind ?? props.category ?? props.highway ?? props.building ?? '').slice(0, 40);

    if (geom.type === 'Point' && Array.isArray(geom.coordinates)) {
      const [lng, lat] = geom.coordinates;
      if (typeof lng === 'number' && typeof lat === 'number') {
        track(lng, lat);
        out.push({
          id: `gj-pt-${i}`,
          geometryType: 'Point',
          name,
          kind,
          coords: [{ lng: Number(lng.toFixed(6)), lat: Number(lat.toFixed(6)) }],
        });
      }
    } else if (geom.type === 'LineString' && Array.isArray(geom.coordinates)) {
      const coords = geom.coordinates
        .filter((c: unknown) => Array.isArray(c) && typeof c[0] === 'number' && typeof c[1] === 'number')
        .slice(0, 40)
        .map(([lng, lat]: [number, number]) => {
          track(lng, lat);
          return { lng: Number(lng.toFixed(6)), lat: Number(lat.toFixed(6)) };
        });
      if (coords.length >= 2) {
        out.push({ id: `gj-ln-${i}`, geometryType: 'LineString', name, kind, coords });
      }
    } else if (geom.type === 'Polygon' && Array.isArray(geom.coordinates?.[0])) {
      const ring = geom.coordinates[0]
        .filter((c: unknown) => Array.isArray(c) && typeof c[0] === 'number' && typeof c[1] === 'number')
        .slice(0, 40)
        .map(([lng, lat]: [number, number]) => {
          track(lng, lat);
          return { lng: Number(lng.toFixed(6)), lat: Number(lat.toFixed(6)) };
        });
      if (ring.length >= 3) {
        out.push({ id: `gj-pg-${i}`, geometryType: 'Polygon', name, kind, coords: ring });
      }
    } else if (geom.type === 'MultiPolygon' && Array.isArray(geom.coordinates?.[0]?.[0])) {
      const ring = geom.coordinates[0][0]
        .filter((c: unknown) => Array.isArray(c) && typeof c[0] === 'number' && typeof c[1] === 'number')
        .slice(0, 40)
        .map(([lng, lat]: [number, number]) => {
          track(lng, lat);
          return { lng: Number(lng.toFixed(6)), lat: Number(lat.toFixed(6)) };
        });
      if (ring.length >= 3) {
        out.push({ id: `gj-mp-${i}`, geometryType: 'Polygon', name, kind, coords: ring });
      }
    }
  }

  return {
    features: out,
    bbox: Number.isFinite(minLng) ? [minLng, minLat, maxLng, maxLat] : null,
  };
}

export function GeoImportModal({
  isOpen,
  onClose,
  projects,
  activeProjectId,
  onSaveLayers,
  onDirectImportOsmPbf,
}: GeoImportModalProps) {
  const [sourceMode, setSourceMode] = useState<'osm_pbf' | 'geojson' | 'osm2pgsql'>('osm_pbf');
  const [layerScope, setLayerScope] = useState<'global' | 'project'>('global');
  const [projectId, setProjectId] = useState(activeProjectId);
  const [layerName, setLayerName] = useState('');
  const [category, setCategory] = useState<LayerCategory>('building');
  const [color, setColor] = useState('#DFD9CE');
  const [fillOpacity, setFillOpacity] = useState(0.9);
  const [lineWidth, setLineWidth] = useState(2);
  const [selectedCategories, setSelectedCategories] = useState<LayerCategory[]>([
    'landuse',
    'water',
    'road',
    'building',
    'facility',
  ]);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [geojsonText, setGeojsonText] = useState('');
  const [previewFeatures, setPreviewFeatures] = useState<StoredMapFeature[] | null>(null);
  const [previewBbox, setPreviewBbox] = useState<number[] | null>(null);
  const [previewStats, setPreviewStats] = useState<Record<string, number> | null>(null);
  const [status, setStatus] = useState<'idle' | 'parsing' | 'saving' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState('');
  const [extStatus, setExtStatus] = useState<ExternalLayerStatus | null>(null);
  const [checkingExt, setCheckingExt] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);

  const OSM2PGSQL_CMD =
    'docker run --rm --network nusalahan_default \\\n  -e PGPASSWORD="$POSTGRES_PASSWORD" \\\n  -v "$PWD:/data" iboates/osm2pgsql:latest \\\n  osm2pgsql -c -d nusalahan -U nusalahan -H postgres -P 5432 \\\n  --slim --drop /data/wilayah.osm.pbf';

  useEffect(() => {
    if (activeProjectId) setProjectId(activeProjectId);
  }, [activeProjectId]);

  const checkExternalStatus = async (refresh = false) => {
    setCheckingExt(true);
    try {
      const s = await fetchExternalLayerStatusApi(refresh);
      setExtStatus(s);
    } catch {
      setExtStatus(null);
    } finally {
      setCheckingExt(false);
    }
  };

  useEffect(() => {
    if (isOpen && sourceMode === 'osm2pgsql') {
      void checkExternalStatus(false);
    }
  }, [isOpen, sourceMode]);

  if (!isOpen) return null;

  const toggleOsmCategory = (cat: LayerCategory) => {
    setSelectedCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat],
    );
  };

  const handleParse = async () => {
    setErrorMsg('');
    setStatus('parsing');
    try {
      if (sourceMode === 'osm_pbf') {
        if (!selectedFile) {
          throw new Error('Pilih file .osm.pbf terlebih dahulu.');
        }
        if (selectedFile.size > 500 * 1024 * 1024) {
          throw new Error('Ukuran file maksimal 500 MB.');
        }
        const catsQuery = selectedCategories.join(',') || 'landuse,water,road,building,facility';
        if (onDirectImportOsmPbf) {
          const finalName = layerName.trim() || `OSM ${selectedFile.name.replace(/\.osm\.pbf$/i, '')}`;
          const cats = (selectedCategories.length ? selectedCategories : ['landuse', 'water', 'road', 'building', 'facility']) as LayerCategory[];
          await onDirectImportOsmPbf({
            projectId: projectId || projects[0]?.id || 'default',
            name: finalName,
            categories: cats,
            isGlobal: layerScope === 'global',
            buffer: selectedFile,
          });
          setStatus('idle');
          setSelectedFile(null);
          setLayerName('');
          onClose();
          return;
        }
        const res = await fetch(`/api/import/osm-pbf?categories=${encodeURIComponent(catsQuery)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: selectedFile,
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Gagal memproses file .osm.pbf.');
        }
        setPreviewFeatures(data.features);
        setPreviewBbox(data.focusBbox ?? data.bbox ?? null);
        setPreviewStats(data.stats ?? null);
        if (!layerName) {
          setLayerName(`OSM ${selectedFile.name.replace(/\.osm\.pbf$/i, '')}`);
        }
      } else {
        let raw = geojsonText.trim();
        if (selectedFile && !raw) {
          raw = await selectedFile.text();
        }
        if (!raw) {
          throw new Error('Unggah file .geojson atau tempel data GeoJSON.');
        }
        const parsed = parseGeoJsonText(raw);
        if (parsed.features.length === 0) {
          throw new Error('Tidak ditemukan fitur Point, LineString, atau Polygon yang valid.');
        }
        setPreviewFeatures(parsed.features);
        setPreviewBbox(parsed.bbox);
        setPreviewStats({ total: parsed.features.length });
        if (!layerName) {
          setLayerName(selectedFile ? selectedFile.name.replace(/\.(geo)?json$/i, '') : 'Layer GeoJSON Kustom');
        }
      }
      setStatus('idle');
    } catch (err) {
      setStatus('error');
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membaca file spasial.');
    }
  };

  const handleSave = async () => {
    if (!previewFeatures || previewFeatures.length === 0) {
      await handleParse();
      return;
    }
    if (!layerName.trim()) {
      setErrorMsg('Masukkan nama layer sebelum menyimpan.');
      return;
    }
    setStatus('saving');
    setErrorMsg('');
    try {
      const baseName = layerName.trim();
      let payloads: SaveLayerPayload[] = [];

      if (sourceMode === 'osm_pbf') {
        const grouped = new Map<LayerCategory, StoredMapFeature[]>();
        for (const f of previewFeatures) {
          const cat: LayerCategory =
            f.category && ALL_CATEGORIES.includes(f.category) ? f.category : category;
          const bucket = grouped.get(cat) ?? [];
          // Omit category inside chunk feature object to keep Firestore chunks lean
          const { category: _cat, ...cleanFeature } = f;
          bucket.push(cleanFeature);
          grouped.set(cat, bucket);
        }

        payloads = ALL_CATEGORIES.filter((cat) => (grouped.get(cat)?.length ?? 0) > 0).map((cat) => {
          const meta = OSM_BRIGHT_CATEGORY_META[cat];
          return {
            projectId: projectId || projects[0]?.id || 'default',
            name: `${baseName} — ${meta.suffix}`,
            sourceType: 'osm_pbf',
            category: cat,
            color: meta.color,
            fillOpacity: meta.fillOpacity,
            lineWidth: meta.lineWidth,
            isGlobal: layerScope === 'global',
            zIndexOverride: meta.zIndex,
            features: grouped.get(cat)!,
            bbox: previewBbox,
          };
        });
      } else {
        payloads = [
          {
            projectId: projectId || projects[0]?.id || 'default',
            name: baseName,
            sourceType: 'geojson',
            category,
            color,
            fillOpacity,
            lineWidth,
            isGlobal: layerScope === 'global',
            features: previewFeatures,
            bbox: previewBbox,
          },
        ];
      }

      await onSaveLayers(payloads, previewBbox);
      setStatus('idle');
      setPreviewFeatures(null);
      setPreviewStats(null);
      setSelectedFile(null);
      setGeojsonText('');
      setLayerName('');
      onClose();
    } catch (err) {
      setStatus('error');
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan layer ke database.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4">
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white border border-[#E2E6E1] rounded-xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E6E1]">
          <div>
            <h2 className="text-lg font-semibold text-[#0F172A]">Import Data Spasial</h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              Tambahkan layer OpenStreetMap (.osm.pbf) atau GeoJSON kustom langsung ke peta.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-[#64748B] hover:text-[#0F172A] rounded-lg hover:bg-[#F0F3F0]"
            aria-label="Tutup dialog import"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Format switch */}
          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F0F3F0] rounded-lg w-fit">
            <button
              type="button"
              onClick={() => {
                setSourceMode('osm_pbf');
                setPreviewFeatures(null);
                setErrorMsg('');
              }}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                sourceMode === 'osm_pbf' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              <Upload className="w-3.5 h-3.5" />
              Import OSM.PBF
            </button>
            <button
              type="button"
              onClick={() => {
                setSourceMode('geojson');
                setPreviewFeatures(null);
                setErrorMsg('');
              }}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                sourceMode === 'geojson' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              <FileJson className="w-3.5 h-3.5" />
              GeoJSON / JSON
            </button>
            <button
              type="button"
              onClick={() => {
                setSourceMode('osm2pgsql');
                setPreviewFeatures(null);
                setErrorMsg('');
              }}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                sourceMode === 'osm2pgsql' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              <Terminal className="w-3.5 h-3.5" />
              Import Besar (osm2pgsql)
            </button>
          </div>

          {sourceMode !== 'osm2pgsql' && (
            <>
              <div className="space-y-2">
                <label className="block text-xs font-medium text-[#475569]">Cakupan Layer</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setLayerScope('global')}
                    className={`flex items-start gap-2.5 px-3 py-2.5 rounded-lg border text-left transition-colors ${
                      layerScope === 'global'
                        ? 'bg-[#EAF1ED] border-[#3D6B57] text-[#244235]'
                        : 'bg-white border-[#E2E6E1] text-[#475569] hover:border-[#CBD5CB]'
                    }`}
                  >
                    <Globe className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs font-semibold">Semua Pengembang & Lokasi Proyek (Global)</p>
                      <p className="text-[11px] opacity-80">Import sekali untuk seluruh peta & lokasi proyek</p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setLayerScope('project')}
                    className={`flex items-start gap-2.5 px-3 py-2.5 rounded-lg border text-left transition-colors ${
                      layerScope === 'project'
                        ? 'bg-[#EAF1ED] border-[#3D6B57] text-[#244235]'
                        : 'bg-white border-[#E2E6E1] text-[#475569] hover:border-[#CBD5CB]'
                    }`}
                  >
                    <Layers className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs font-semibold">Pengembang Tertentu</p>
                      <p className="text-[11px] opacity-80">Hanya tampil di satu pengembang pilihan</p>
                    </div>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {layerScope === 'project' && (
                  <div>
                    <label className="block text-xs font-medium text-[#475569] mb-1.5">Pengembang Tujuan</label>
                    <select
                      value={projectId}
                      onChange={(e) => setProjectId(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-[#E2E6E1] rounded-lg bg-white text-[#0F172A] focus:outline-none focus:border-[#3D6B57]"
                    >
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} — {p.city}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div className={layerScope === 'global' ? 'sm:col-span-2' : ''}>
                  <label className="block text-xs font-medium text-[#475569] mb-1.5">Nama Layer</label>
                  <input
                    type="text"
                    value={layerName}
                    onChange={(e) => setLayerName(e.target.value)}
                    placeholder={
                      sourceMode === 'osm_pbf'
                        ? 'Mis. Peta Sumatra Barat / Jabodetabek'
                        : 'Mis. Batas Pengembangan Tahap 2'
                    }
                    className="w-full px-3 py-2 text-sm border border-[#E2E6E1] rounded-lg text-[#0F172A] focus:outline-none focus:border-[#3D6B57]"
                  />
                </div>
              </div>
            </>
          )}

          {sourceMode === 'osm2pgsql' ? (
            <div className="space-y-4">
              <div className="p-4 rounded-lg border border-[#E2E6E1] bg-[#F7F8F6] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#0F172A]">
                    <Database className="w-4 h-4 text-[#3D6B57]" />
                    Status Tabel Eksternal osm2pgsql di PostGIS
                  </div>
                  <button
                    type="button"
                    disabled={checkingExt}
                    onClick={() => void checkExternalStatus(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-white border border-[#E2E6E1] rounded-md text-[#475569] hover:text-[#0F172A] disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3 h-3 ${checkingExt ? 'animate-spin' : ''}`} />
                    Periksa Ulang
                  </button>
                </div>
                {extStatus?.osm2pgsql.detected ? (
                  <div className="text-xs text-[#244235] bg-[#EAF1ED] border border-[#C6D8CE] rounded-md px-3 py-2">
                    Tabel <span className="font-mono font-semibold">osm2pgsql</span> terdeteksi otomatis dan langsung disajikan oleh server tile MVT untuk semua pengembang & lokasi proyek:
                    <span className="font-mono block mt-1">
                      {[
                        extStatus.osm2pgsql.line ? 'planet_osm_line ✓' : null,
                        extStatus.osm2pgsql.polygon ? 'planet_osm_polygon ✓' : null,
                        extStatus.osm2pgsql.point ? 'planet_osm_point ✓' : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </div>
                ) : (
                  <p className="text-xs text-[#475569]">
                    {extStatus?.dbConfigured === false
                      ? 'PostgreSQL belum terhubung pada mode preview ini. Setelah dijalankan lewat Docker Compose, tabel osm2pgsql akan terdeteksi otomatis.'
                      : 'Belum ada tabel planet_osm_line / polygon / point di database. Gunakan perintah di bawah untuk mengimport file .osm.pbf berukuran besar (> 500 MB) langsung dari luar container.'}
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#475569]">
                    Perintah Import Manual dari Host (Ganti kata sandi via PGPASSWORD)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(OSM2PGSQL_CMD);
                      setCopiedCmd(true);
                      window.setTimeout(() => setCopiedCmd(false), 2000);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#3D6B57] bg-[#EAF1ED] rounded-md hover:bg-[#DCE7E1]"
                  >
                    <Copy className="w-3 h-3" />
                    {copiedCmd ? 'Disalin!' : 'Salin Perintah'}
                  </button>
                </div>
                <pre className="p-3.5 rounded-lg bg-[#0F172A] text-slate-100 text-[11px] font-mono overflow-x-auto leading-relaxed">
{OSM2PGSQL_CMD}
                </pre>
                <p className="text-[11px] text-[#64748B]">
                  Tambahkan <span className="font-mono">-e PGPASSWORD</span> di <span className="font-mono">docker run</span> agar kata sandi terbaca tanpa tertulis di histori shell. Setelah selesai, klik <strong>Periksa Ulang</strong> — peta akan otomatis menampilkan jalan, nama jalan, bangunan, air, dan lahan untuk seluruh pengembang & lokasi proyek.
                </p>
              </div>
            </div>
          ) : sourceMode === 'osm_pbf' ? (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#475569] mb-1.5">
                  Pilih File .osm.pbf (Maks. 500 MB)
                </label>
                <label className="flex flex-col items-center justify-center border border-dashed border-[#CBD5CB] hover:border-[#3D6B57] bg-[#F7F8F6] rounded-lg px-4 py-6 cursor-pointer transition-colors">
                  <Layers className="w-6 h-6 text-[#3D6B57]" strokeWidth={1.6} />
                  <span className="mt-2 text-sm font-medium text-[#0F172A]">
                    {selectedFile ? selectedFile.name : 'Klik untuk memilih file ekstrak .osm.pbf'}
                  </span>
                  <span className="mt-1 text-xs text-[#64748B]">
                    {selectedFile
                      ? `${(selectedFile.size / 1024 / 1024).toFixed(2)} MB`
                      : 'Mendukung tag building, highway, waterway, landuse, & amenity'}
                  </span>
                  <input
                    type="file"
                    accept=".pbf,.osm.pbf"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0] ?? null;
                      setSelectedFile(f);
                      setPreviewFeatures(null);
                      setErrorMsg('');
                    }}
                  />
                </label>
              </div>

              <div>
                <span className="block text-xs font-medium text-[#475569] mb-2">
                  Filter Kategori Fitur OSM yang Diekstrak
                </span>
                <div className="flex flex-wrap gap-2">
                  {ALL_CATEGORIES.filter((c) => c !== 'boundary').map((cat) => {
                    const active = selectedCategories.includes(cat);
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => toggleOsmCategory(cat)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                          active
                            ? 'bg-[#EAF1ED] border-[#3D6B57] text-[#244235]'
                            : 'bg-white border-[#E2E6E1] text-[#475569] hover:border-[#CBD5CB]'
                        }`}
                      >
                        {LAYER_CATEGORY_META[cat].label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-[#475569]">
                  Unggah file .geojson atau tempel FeatureCollection
                </label>
                <label className="text-xs font-medium text-[#3D6B57] hover:underline cursor-pointer">
                  Pilih file .geojson
                  <input
                    type="file"
                    accept=".geojson,.json"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0] ?? null;
                      setSelectedFile(f);
                      if (f) {
                        const txt = await f.text();
                        setGeojsonText(txt);
                        setPreviewFeatures(null);
                      }
                    }}
                  />
                </label>
              </div>
              <textarea
                rows={5}
                value={geojsonText}
                onChange={(e) => {
                  setGeojsonText(e.target.value);
                  setPreviewFeatures(null);
                }}
                placeholder='{"type":"FeatureCollection","features":[{"type":"Feature","properties":{"name":"Area Hijau"},"geometry":{"type":"Polygon","coordinates":[[[106.854,-6.564],[106.855,-6.564],[106.855,-6.565],[106.854,-6.565],[106.854,-6.564]]]}}]}'
                className="w-full px-3 py-2 font-mono text-xs border border-[#E2E6E1] rounded-lg text-[#0F172A] focus:outline-none focus:border-[#3D6B57]"
              />
            </div>
          )}

          {/* Style Controls */}
          {sourceMode === 'osm2pgsql' ? null : sourceMode === 'osm_pbf' ? (
            <div className="px-4 py-3 bg-[#F7F8F6] border border-[#E2E6E1] rounded-lg text-xs text-[#475569]">
              Setiap kategori fitur dari <span className="font-mono">.osm.pbf</span> otomatis dipecah menjadi layer
              terpisah bergaya <strong>OSM Bright</strong> lengkap dengan label nama jalan (font lokal offline).
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-[#E2E6E1]">
              <div>
                <label className="block text-xs font-medium text-[#475569] mb-1.5">Kategori Layer</label>
                <select
                  value={category}
                  onChange={(e) => {
                    const next = e.target.value as LayerCategory;
                    setCategory(next);
                    setColor(LAYER_CATEGORY_META[next].defaultColor);
                  }}
                  className="w-full px-3 py-2 text-xs border border-[#E2E6E1] rounded-lg bg-white text-[#0F172A]"
                >
                  {ALL_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {LAYER_CATEGORY_META[cat].label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#475569] mb-1.5">Warna Layer</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                    className="w-9 h-8 rounded border border-[#E2E6E1] cursor-pointer"
                  />
                  <span className="font-mono text-xs text-[#475569]">{color.toUpperCase()}</span>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#475569] mb-1.5">
                  Transparansi Isian · <span className="font-mono">{Math.round(fillOpacity * 100)}%</span>
                </label>
                <input
                  type="range"
                  min={0.05}
                  max={1}
                  step={0.05}
                  value={fillOpacity}
                  onChange={(e) => setFillOpacity(Number(e.target.value))}
                  className="w-full accent-[#3D6B57]"
                />
              </div>
            </div>
          )}

          {errorMsg && sourceMode !== 'osm2pgsql' && (
            <div className="flex items-start gap-2.5 px-3.5 py-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {previewFeatures && sourceMode !== 'osm2pgsql' && (
            <div className="flex items-start gap-2.5 px-3.5 py-3 bg-[#EAF1ED] border border-[#C6D8CE] rounded-lg text-xs text-[#244235]">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold tabular-nums">{previewFeatures.length} fitur siap ditambahkan ke peta.</span>
                {previewStats && (
                  <p className="mt-1 text-[#3D6B57] font-mono">
                    {Object.entries(previewStats)
                      .filter(([, count]) => count > 0)
                      .map(([k, v]) => `${k}: ${v}`)
                      .join(' · ')}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-[#E2E6E1] bg-[#F7F8F6] rounded-b-xl">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-[#475569] hover:text-[#0F172A] rounded-lg hover:bg-white border border-transparent hover:border-[#E2E6E1]"
          >
            {sourceMode === 'osm2pgsql' ? 'Tutup' : 'Batal'}
          </button>
          {sourceMode !== 'osm2pgsql' &&
            (!previewFeatures ? (
              <button
                type="button"
                onClick={handleParse}
                disabled={status === 'parsing'}
                className="px-4 py-2 text-xs font-medium text-white bg-[#3D6B57] hover:bg-[#2F5444] disabled:opacity-60 rounded-lg transition-colors"
              >
                {status === 'parsing'
                  ? 'Memproses file...'
                  : sourceMode === 'osm_pbf' && onDirectImportOsmPbf
                    ? 'Import & Simpan ke Peta'
                    : 'Analisis & Pratinjau'}
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSave}
                disabled={status === 'saving'}
                className="px-4 py-2 text-xs font-medium text-white bg-[#3D6B57] hover:bg-[#2F5444] disabled:opacity-60 rounded-lg transition-colors"
              >
                {status === 'saving' ? 'Menyimpan layer...' : 'Simpan & Tampilkan di Peta'}
              </button>
            ))}
        </div>
      </div>
    </div>
  );
}
