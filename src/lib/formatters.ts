import type { BookingStatus, LayerCategory, LngLatPoint, LotStatus, TransactionStatus, TransactionType } from '../types/domain';

export function formatIDR(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Number.isFinite(amount) ? amount : 0);
}

export function formatCompactIDR(amount: number): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '-' : '';
  if (abs >= 1_000_000_000_000) {
    return `${sign}Rp ${(abs / 1_000_000_000_000).toFixed(2)} T`;
  }
  if (abs >= 1_000_000_000) {
    return `${sign}Rp ${(abs / 1_000_000_000).toFixed(2)} M`;
  }
  if (abs >= 1_000_000) {
    return `${sign}Rp ${(abs / 1_000_000).toFixed(1)} Jt`;
  }
  return formatIDR(amount);
}

export function formatArea(sqm: number): string {
  return `${Math.round(sqm)} m²`;
}

export function formatShortDate(dateValue: unknown): string {
  if (!dateValue) return '—';
  let date: Date;
  if (dateValue instanceof Date) {
    date = dateValue;
  } else if (typeof dateValue === 'string' || typeof dateValue === 'number') {
    date = new Date(dateValue);
  } else if (typeof dateValue === 'object' && dateValue !== null && 'seconds' in dateValue) {
    date = new Date((dateValue as { seconds: number }).seconds * 1000);
  } else {
    return '—';
  }
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function sanitizeId(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || `item-${Date.now()}`;
}

export function getCentroid(points: LngLatPoint[]): LngLatPoint {
  if (!points.length) return { lng: 106.827, lat: -6.175 };
  const sum = points.reduce(
    (acc, p) => ({ lng: acc.lng + p.lng, lat: acc.lat + p.lat }),
    { lng: 0, lat: 0 },
  );
  return {
    lng: Number((sum.lng / points.length).toFixed(6)),
    lat: Number((sum.lat / points.length).toFixed(6)),
  };
}

export function polygonAreaSqm(points: LngLatPoint[]): number {
  if (points.length < 3) return 0;
  const latRef = points[0].lat;
  const metersPerDegLat = 111132.92;
  const metersPerDegLng = 111412.84 * Math.cos((latRef * Math.PI) / 180);
  let area = 0;
  for (let i = 0; i < points.length; i += 1) {
    const p1 = points[i];
    const p2 = points[(i + 1) % points.length];
    const x1 = p1.lng * metersPerDegLng;
    const y1 = p1.lat * metersPerDegLat;
    const x2 = p2.lng * metersPerDegLng;
    const y2 = p2.lat * metersPerDegLat;
    area += x1 * y2 - x2 * y1;
  }
  return Math.round(Math.abs(area) / 2);
}

export function ensureClosedRing(points: LngLatPoint[]): [number, number][] {
  if (!points.length) return [];
  const ring: [number, number][] = points.map((p) => [p.lng, p.lat]);
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) {
    ring.push([first[0], first[1]]);
  }
  return ring;
}

export function distanceMeters(a: LngLatPoint, b: LngLatPoint): number {
  const R = 6371008.8;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const s =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(s), Math.sqrt(Math.max(0, 1 - s)));
}

export function formatDistanceM(meters: number): string {
  if (!Number.isFinite(meters) || meters <= 0) return '0 m';
  if (meters >= 1000) return `${(meters / 1000).toFixed(2)} km`;
  if (meters >= 100) return `${Math.round(meters)} m`;
  return `${meters.toFixed(1)} m`;
}

export function pointMidpoint(a: LngLatPoint, b: LngLatPoint): LngLatPoint {
  return {
    lng: Number(((a.lng + b.lng) / 2).toFixed(6)),
    lat: Number(((a.lat + b.lat) / 2).toFixed(6)),
  };
}

export function polylineLengthMeters(points: LngLatPoint[]): number {
  let total = 0;
  for (let i = 0; i < points.length - 1; i += 1) {
    total += distanceMeters(points[i], points[i + 1]);
  }
  return total;
}

export function rotatePolygonPoints(points: LngLatPoint[], angleDeg: number): LngLatPoint[] {
  if (points.length < 3 || !Number.isFinite(angleDeg) || angleDeg === 0) return points;
  const center = getCentroid(points);
  const metersPerDegLat = 111132.92;
  const metersPerDegLng = 111412.84 * Math.cos((center.lat * Math.PI) / 180);
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  return points.map((p) => {
    const x = (p.lng - center.lng) * metersPerDegLng;
    const y = (p.lat - center.lat) * metersPerDegLat;
    const rx = x * cos - y * sin;
    const ry = x * sin + y * cos;
    return {
      lng: Number((center.lng + rx / metersPerDegLng).toFixed(6)),
      lat: Number((center.lat + ry / metersPerDegLat).toFixed(6)),
    };
  });
}

export function translatePolygonPoints(
  points: LngLatPoint[],
  offsetMetersEast: number,
  offsetMetersNorth: number,
): LngLatPoint[] {
  if (!points.length) return points;
  const center = getCentroid(points);
  const metersPerDegLat = 111132.92;
  const metersPerDegLng = 111412.84 * Math.cos((center.lat * Math.PI) / 180);
  const dLng = offsetMetersEast / metersPerDegLng;
  const dLat = offsetMetersNorth / metersPerDegLat;
  return points.map((p) => ({
    lng: Number((p.lng + dLng).toFixed(6)),
    lat: Number((p.lat + dLat).toFixed(6)),
  }));
}

export const ROAD_CLASS_OPTIONS: { value: string; label: string; hint: string }[] = [
  { value: 'residential', label: 'Jalan Perumahan', hint: 'Jalan utama dalam cluster (putih, berlabel)' },
  { value: 'service', label: 'Jalan Lingkungan / Akses', hint: 'Jalan kecil antar blok / kavling' },
  { value: 'tertiary', label: 'Jalan Penghubung (Tertiary)', hint: 'Penghubung antar cluster atau kawasan' },
  { value: 'secondary', label: 'Jalan Sekunder (Secondary)', hint: 'Jalan besar berwarna kuning lembut' },
  { value: 'primary', label: 'Jalan Utama (Primary)', hint: 'Arteri utama kawasan berwarna oranye lembut' },
  { value: 'track', label: 'Jalan Inspeksi / Track', hint: 'Jalur putus-putus tanah / proyek' },
  { value: 'footway', label: 'Jalur Pejalan Kaki / Gang', hint: 'Jalur pedestrian / setapak' },
];

export const LOT_STATUS_META: Record<
  LotStatus,
  { label: string; fill: string; stroke: string; text: string; bgSoft: string }
> = {
  available: {
    label: 'Tersedia',
    fill: '#3D6B57',
    stroke: '#244235',
    text: 'text-[#244235]',
    bgSoft: 'bg-[#EAF1ED]',
  },
  booked: {
    label: 'Dipesan',
    fill: '#D97706',
    stroke: '#92400E',
    text: 'text-[#92400E]',
    bgSoft: 'bg-[#FEF3C7]',
  },
  reserved: {
    label: 'Hold',
    fill: '#475569',
    stroke: '#1E293B',
    text: 'text-[#334155]',
    bgSoft: 'bg-[#E2E8F0]',
  },
  sold: {
    label: 'Terjual',
    fill: '#94A3B8',
    stroke: '#475569',
    text: 'text-[#475569]',
    bgSoft: 'bg-[#F1F5F9]',
  },
};

export const BOOKING_STATUS_LABEL: Record<BookingStatus, string> = {
  pending: 'Menunggu Konfirmasi',
  confirmed: 'Terkonfirmasi',
  akad_sold: 'Akad / Terjual',
  cancelled: 'Dibatalkan',
};

export const TX_TYPE_LABEL: Record<TransactionType, string> = {
  booking_fee: 'Booking Fee',
  down_payment: 'Uang Muka (DP)',
  installment: 'Angsuran Bertahap',
  kpr_disbursement: 'Pencairan KPR',
  refund: 'Pengembalian Dana',
};

export const TX_STATUS_LABEL: Record<TransactionStatus, string> = {
  pending: 'Menunggu Verifikasi',
  verified: 'Terverifikasi',
  rejected: 'Ditolak',
};

export const FALLBACK_LOCATION = {
  lat: -0.902037,
  lng: 100.401205,
  zoom: 15.5,
  label: 'Padang (-0.902037, 100.401205)',
} as const;

export const OSM_BRIGHT_CATEGORY_META: Record<
  LayerCategory,
  { suffix: string; zIndex: number; color: string; fillOpacity: number; lineWidth: number }
> = {
  landuse: { suffix: 'Lahan & Taman', zIndex: 1, color: '#CBE4B5', fillOpacity: 0.9, lineWidth: 1 },
  water: { suffix: 'Perairan', zIndex: 2, color: '#A9D3DF', fillOpacity: 0.95, lineWidth: 2 },
  road: { suffix: 'Jalan', zIndex: 3, color: '#FFFFFF', fillOpacity: 0.95, lineWidth: 6 },
  building: { suffix: 'Bangunan', zIndex: 4, color: '#DFD9CE', fillOpacity: 0.95, lineWidth: 1 },
  facility: { suffix: 'Fasilitas', zIndex: 5, color: '#B45309', fillOpacity: 0.45, lineWidth: 2 },
  boundary: { suffix: 'Batas', zIndex: 6, color: '#334155', fillOpacity: 0.15, lineWidth: 1.6 },
};

export const LAYER_CATEGORY_META: Record<LayerCategory, { label: string; defaultColor: string }> = {
  building: { label: 'Bangunan', defaultColor: '#DFD9CE' },
  road: { label: 'Jaringan Jalan', defaultColor: '#FFFFFF' },
  water: { label: 'Perairan / Kolam', defaultColor: '#A9D3DF' },
  landuse: { label: 'Ruang Terbuka & Lahan', defaultColor: '#CBE4B5' },
  facility: { label: 'Fasilitas Kawasan', defaultColor: '#B45309' },
  boundary: { label: 'Batas Kawasan', defaultColor: '#334155' },
};

export function downloadCsv(filename: string, headers: string[], rows: (string | number)[][]): void {
  const escape = (val: string | number) => {
    const str = String(val ?? '');
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
