import { MapPin, Plus, Trash2 } from 'lucide-react';
import type { LngLatPoint } from '../types/domain';
import { formatArea, pointMidpoint, polygonAreaSqm } from '../lib/formatters';

interface PolygonVertexEditorProps {
  points: LngLatPoint[];
  onChange: (nextPoints: LngLatPoint[]) => void;
  autoUpdateArea: boolean;
  onToggleAutoUpdateArea: (checked: boolean) => void;
  onEditOnMap?: () => void;
}

function roundCoord(value: number): number {
  return Number.isFinite(value) ? Number(value.toFixed(6)) : 0;
}

export function PolygonVertexEditor({
  points,
  onChange,
  autoUpdateArea,
  onToggleAutoUpdateArea,
  onEditOnMap,
}: PolygonVertexEditorProps) {
  const estimatedArea = polygonAreaSqm(points);

  const handleUpdateCoord = (idx: number, field: 'lat' | 'lng', raw: string) => {
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return;
    onChange(
      points.map((pt, i) => (i === idx ? { ...pt, [field]: roundCoord(parsed) } : pt)),
    );
  };

  const handleAddVertex = () => {
    if (points.length === 0) {
      onChange([
        { lat: -0.902, lng: 100.401 },
        { lat: -0.902, lng: 100.4011 },
        { lat: -0.9021, lng: 100.4011 },
      ]);
      return;
    }
    const last = points[points.length - 1];
    const first = points[0];
    const next = pointMidpoint(last, first);
    onChange([...points, next]);
  };

  const handleRemoveVertex = (idx: number) => {
    if (points.length <= 3) return;
    onChange(points.filter((_, i) => i !== idx));
  };

  return (
    <div className="border border-[#E2E6E1] rounded-lg overflow-hidden bg-[#F7F8F6]">
      <div className="px-3 py-2.5 bg-white border-b border-[#E2E6E1] flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold text-[#0F172A]">
            Titik Koordinat Poligon ({points.length} titik)
          </p>
          <p className="text-[11px] text-[#64748B] font-mono tabular-nums">
            Estimasi luas: {formatArea(estimatedArea)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onEditOnMap && (
            <button
              type="button"
              onClick={onEditOnMap}
              className="px-2.5 py-1 text-[11px] font-medium text-[#244235] bg-[#EAF1ED] border border-[#3D6B57]/40 hover:bg-[#3D6B57] hover:text-white rounded-md inline-flex items-center gap-1 whitespace-nowrap transition-colors"
            >
              <MapPin className="w-3 h-3" />
              Geser di Peta
            </button>
          )}
          <button
            type="button"
            onClick={handleAddVertex}
            className="px-2.5 py-1 text-[11px] font-medium text-[#0F172A] bg-white border border-[#E2E6E1] hover:border-[#3D6B57] rounded-md inline-flex items-center gap-1 whitespace-nowrap"
          >
            <Plus className="w-3 h-3" />
            Tambah Titik
          </button>
        </div>
      </div>

      <div className="max-h-48 overflow-y-auto bg-white">
        <table className="w-full text-[11px]">
          <thead className="bg-[#F7F8F6] text-[#475569] border-b border-[#E2E6E1] sticky top-0">
            <tr>
              <th className="text-left px-3 py-1.5 font-medium w-10">#</th>
              <th className="text-left px-2 py-1.5 font-medium">Latitude</th>
              <th className="text-left px-2 py-1.5 font-medium">Longitude</th>
              <th className="text-right px-3 py-1.5 font-medium w-12">Hapus</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E2E6E1]">
            {points.map((pt, idx) => (
              <tr key={idx}>
                <td className="px-3 py-1.5 font-mono text-[#64748B] tabular-nums">{idx + 1}</td>
                <td className="px-2 py-1">
                  <input
                    type="number"
                    step="0.000001"
                    value={pt.lat}
                    onChange={(e) => handleUpdateCoord(idx, 'lat', e.target.value)}
                    aria-label={`Latitude titik ${idx + 1}`}
                    className="w-full px-2 py-1 font-mono text-[11px] border border-[#E2E6E1] rounded bg-white focus:outline-none focus:border-[#3D6B57] tabular-nums"
                  />
                </td>
                <td className="px-2 py-1">
                  <input
                    type="number"
                    step="0.000001"
                    value={pt.lng}
                    onChange={(e) => handleUpdateCoord(idx, 'lng', e.target.value)}
                    aria-label={`Longitude titik ${idx + 1}`}
                    className="w-full px-2 py-1 font-mono text-[11px] border border-[#E2E6E1] rounded bg-white focus:outline-none focus:border-[#3D6B57] tabular-nums"
                  />
                </td>
                <td className="px-3 py-1 text-right">
                  <button
                    type="button"
                    disabled={points.length <= 3}
                    onClick={() => handleRemoveVertex(idx)}
                    title={points.length <= 3 ? 'Poligon minimal 3 titik' : `Hapus titik #${idx + 1}`}
                    aria-label={`Hapus titik ${idx + 1}`}
                    className="p-1 text-[#64748B] hover:text-red-700 disabled:opacity-30 rounded"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="px-3 py-2 border-t border-[#E2E6E1] flex items-center justify-between gap-2 text-[11px] text-[#475569]">
        <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={autoUpdateArea}
            onChange={(e) => onToggleAutoUpdateArea(e.target.checked)}
            className="accent-[#3D6B57]"
          />
          Update luas tanah otomatis dari titik poligon
        </label>
        <span className="text-[#64748B]">Min. 3 titik</span>
      </div>
    </div>
  );
}
