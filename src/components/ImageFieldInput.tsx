import { useRef, useState } from 'react';
import { Image as ImageIcon, Link2, Trash2, Upload } from 'lucide-react';
import { SafeImage } from './SafeImage';

interface ImageFieldInputProps {
  label: string;
  value: string;
  onChange: (nextUrl: string) => void;
  aspectClass?: string;
  placeholder?: string;
}

const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_SOURCE_BYTES = 8 * 1024 * 1024;
const MAX_DIMENSION = 1280;

function readAndCompressImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      const img = new Image();
      img.onerror = () => reject(new Error('Format gambar tidak dapat diproses.'));
      img.onload = () => {
        const scale = Math.min(1, MAX_DIMENSION / Math.max(img.width, img.height, 1));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        const compressed = canvas.toDataURL('image/jpeg', 0.82);
        if (compressed.length > 1_450_000) {
          resolve(canvas.toDataURL('image/jpeg', 0.65));
          return;
        }
        resolve(compressed);
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

function isDisplayableUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('data:image/jpeg;base64,') ||
    trimmed.startsWith('data:image/png;base64,') ||
    trimmed.startsWith('data:image/webp;base64,')
  );
}

export function ImageFieldInput({
  label,
  value,
  onChange,
  aspectClass = 'aspect-[16/9]',
  placeholder = 'https://contoh.id/foto-pengembang.jpg atau /src/assets/...',
}: ImageFieldInputProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState('');

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!ALLOWED_TYPES.has(file.type)) {
      setError('Gunakan file gambar berformat JPG, PNG, atau WebP.');
      return;
    }
    if (file.size > MAX_SOURCE_BYTES) {
      setError('Ukuran file maksimal 8 MB.');
      return;
    }
    setProcessing(true);
    setError('');
    try {
      const compressed = await readAndCompressImage(file);
      onChange(compressed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memproses gambar.');
    } finally {
      setProcessing(false);
    }
  };

  const hasValidPreview = isDisplayableUrl(value);
  const isDataUri = value.startsWith('data:image/');

  return (
    <div className="space-y-2 text-xs">
      <div className="flex items-center justify-between gap-2">
        <label className="font-medium text-[#475569]">{label}</label>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={processing}
            onClick={() => fileInputRef.current?.click()}
            className="px-2.5 py-1 text-[11px] font-medium text-[#0F172A] bg-white border border-[#E2E6E1] hover:border-[#3D6B57] rounded-md inline-flex items-center gap-1 disabled:opacity-60"
          >
            <Upload className="w-3 h-3 text-[#3D6B57]" />
            {processing ? 'Memproses...' : 'Unggah Gambar'}
          </button>
          {value && (
            <button
              type="button"
              onClick={() => {
                onChange('');
                setError('');
              }}
              className="px-2 py-1 text-[11px] font-medium text-red-700 border border-red-200 hover:bg-red-50 rounded-md inline-flex items-center gap-1"
              title="Hapus gambar"
            >
              <Trash2 className="w-3 h-3" />
              Hapus
            </button>
          )}
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={(e) => void handleFileChange(e)}
          className="hidden"
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-[148px_1fr] gap-3 items-start">
        <div
          onClick={() => fileInputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          className={`relative ${aspectClass} w-full sm:w-[148px] rounded-lg overflow-hidden border border-[#E2E6E1] bg-[#F7F8F6] cursor-pointer group`}
          title="Klik untuk mengunggah gambar"
        >
          {hasValidPreview ? (
            <SafeImage
              src={value}
              alt={label}
              className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center gap-1 text-[#94A3B8] group-hover:text-[#3D6B57] transition-colors">
              <ImageIcon className="w-5 h-5" strokeWidth={1.6} />
              <span className="text-[10px] font-medium">Pilih foto</span>
            </div>
          )}
        </div>

        <div className="space-y-1.5 min-w-0">
          <div className="relative">
            <Link2 className="w-3.5 h-3.5 text-[#94A3B8] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={isDataUri ? '' : value}
              onChange={(e) => {
                setError('');
                onChange(e.target.value);
              }}
              placeholder={isDataUri ? 'Gambar unggahan lokal aktif (ketik URL untuk mengganti)' : placeholder}
              className="w-full pl-8 pr-2.5 py-2 border border-[#E2E6E1] rounded-lg bg-white focus:outline-none focus:border-[#3D6B57]"
            />
          </div>
          <p className="text-[11px] text-[#64748B] leading-relaxed">
            Unggah file JPG, PNG, atau WebP (otomatis dikompresi agar ringan) atau tempel tautan gambar langsung.
          </p>
          {isDataUri && (
            <p className="text-[11px] text-[#3D6B57] font-medium">
              Foto hasil unggahan siap disimpan ({Math.round((value.length * 0.75) / 1024)} KB).
            </p>
          )}
          {error && <p className="text-[11px] text-red-700 font-medium">{error}</p>}
        </div>
      </div>
    </div>
  );
}
