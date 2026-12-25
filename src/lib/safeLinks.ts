export function normalizeWhatsappNumber(raw?: string | null): string {
  if (!raw) return '';
  const digits = raw.replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('8')) return `62${digits}`;
  return digits;
}

export function buildWhatsappUrl(raw?: string | null, developerName?: string): string | null {
  const num = normalizeWhatsappNumber(raw);
  if (num.length < 8) return null;
  const text = developerName
    ? `Halo ${developerName}, saya ingin bertanya mengenai informasi proyek dan ketersediaan kavling.`
    : 'Halo, saya ingin bertanya mengenai informasi proyek dan ketersediaan kavling.';
  return `https://wa.me/${num}?text=${encodeURIComponent(text)}`;
}

export function buildSafeTelUrl(raw?: string | null): string | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[^0-9+]/g, '');
  if (cleaned.replace(/\D/g, '').length < 6) return null;
  return `tel:${cleaned}`;
}

export function buildSafeMailtoUrl(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return null;
  return `mailto:${trimmed}`;
}

export function buildSafeWebsiteUrl(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function hasValidCoordinates(
  lat?: number | null,
  lng?: number | null,
): lat is number {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}
