import { useState } from 'react';
import { Eye, EyeOff, LocateFixed, Plus, X } from 'lucide-react';
import type { UserProfile, UserRole } from '../types/domain';

interface AdminUsersTabProps {
  allUsers: UserProfile[];
  onUpdateUserRole: (uid: string, role: UserRole) => Promise<void>;
  onCreateUser?: (params: {
    displayName: string;
    email: string;
    phone?: string;
    address?: string;
    lat?: number | null;
    lng?: number | null;
    role: UserRole;
    password: string;
  }) => Promise<UserProfile>;
}

interface NewUserFormState {
  displayName: string;
  email: string;
  phone: string;
  address: string;
  lat: string;
  lng: string;
  role: UserRole;
  password: string;
}

const EMPTY_FORM: NewUserFormState = {
  displayName: '',
  email: '',
  phone: '',
  address: '',
  lat: '',
  lng: '',
  role: 'buyer',
  password: '',
};

const ROLE_LABELS: Record<UserRole, string> = {
  buyer: 'Pembeli',
  sales: 'Tim Sales',
  admin: 'Administrator',
};

export function AdminUsersTab({
  allUsers,
  onUpdateUserRole,
  onCreateUser,
}: AdminUsersTabProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<NewUserFormState>(EMPTY_FORM);
  const [showPassword, setShowPassword] = useState(false);
  const [gpsStatus, setGpsStatus] = useState<'idle' | 'loading' | 'ok' | 'error'>('idle');
  const [gpsMessage, setGpsMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const fetchGpsCoords = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsStatus('error');
      setGpsMessage('Browser tidak mendukung GPS. Isi koordinat secara manual.');
      return;
    }
    setGpsStatus('loading');
    setGpsMessage('Mengambil lokasi perangkat...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setForm((f) => ({
          ...f,
          lat: String(Number(pos.coords.latitude.toFixed(6))),
          lng: String(Number(pos.coords.longitude.toFixed(6))),
        }));
        setGpsStatus('ok');
        setGpsMessage('Koordinat GPS berhasil diisi otomatis.');
      },
      () => {
        setGpsStatus('error');
        setGpsMessage('Izin GPS ditolak atau gagal. Anda tetap dapat mengisi Latitude & Longitude secara manual.');
      },
      { enableHighAccuracy: false, timeout: 6000, maximumAge: 60_000 },
    );
  };

  const openAddModal = () => {
    setForm(EMPTY_FORM);
    setShowPassword(false);
    setFormError('');
    setGpsStatus('idle');
    setGpsMessage('');
    setModalOpen(true);
    // Automatically attempt to populate device GPS coordinates on open
    fetchGpsCoords();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onCreateUser) return;
    const displayName = form.displayName.trim();
    const email = form.email.trim().toLowerCase();
    const password = form.password;
    if (!displayName) {
      setFormError('Nama lengkap wajib diisi.');
      return;
    }
    if (!email.includes('@')) {
      setFormError('Format email tidak valid.');
      return;
    }
    if (password.length < 8) {
      setFormError('Kata sandi awal minimal 8 karakter.');
      return;
    }

    const latRaw = form.lat.trim();
    const lngRaw = form.lng.trim();
    const lat = latRaw !== '' ? Number(latRaw) : null;
    const lng = lngRaw !== '' ? Number(lngRaw) : null;

    if (lat !== null && (!Number.isFinite(lat) || lat < -90 || lat > 90)) {
      setFormError('Latitude harus berupa angka antara -90 sampai 90.');
      return;
    }
    if (lng !== null && (!Number.isFinite(lng) || lng < -180 || lng > 180)) {
      setFormError('Longitude harus berupa angka antara -180 sampai 180.');
      return;
    }

    setSaving(true);
    setFormError('');
    try {
      await onCreateUser({
        displayName,
        email,
        phone: form.phone.trim() || undefined,
        address: form.address.trim() || undefined,
        lat,
        lng,
        role: form.role,
        password,
      });
      setModalOpen(false);
      setForm(EMPTY_FORM);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal menambahkan pengguna baru.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[#0F172A]">Manajemen Pengguna & Peran</h2>
          <p className="text-xs text-[#64748B] mt-0.5">
            Tambah pengguna baru lengkap dengan WhatsApp, alamat, koordinat, dan atur hak akses.
          </p>
        </div>
        {onCreateUser && (
          <button
            type="button"
            onClick={openAddModal}
            className="px-3.5 py-2 text-xs font-medium text-white bg-[#3D6B57] hover:bg-[#2F5444] rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Tambah Pengguna
          </button>
        )}
      </div>

      <div className="bg-white border border-[#E2E6E1] rounded-xl overflow-hidden">
        {allUsers.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-xs text-[#64748B]">
              Belum ada pengguna tambahan yang terdaftar.
            </p>
            {onCreateUser && (
              <button
                type="button"
                onClick={openAddModal}
                className="px-3.5 py-2 text-xs font-medium text-white bg-[#3D6B57] hover:bg-[#2F5444] rounded-lg inline-flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                Tambah Pengguna Baru
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#F7F8F6] text-[#475569] border-b border-[#E2E6E1]">
                <tr>
                  <th className="text-left px-4 py-3 font-medium">Nama & Email</th>
                  <th className="text-left px-4 py-3 font-medium">WhatsApp</th>
                  <th className="text-left px-4 py-3 font-medium">Alamat & Koordinat</th>
                  <th className="text-left px-4 py-3 font-medium">Peran Saat Ini</th>
                  <th className="text-right px-4 py-3 font-medium">Ubah Peran</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E6E1]">
                {allUsers.map((u) => (
                  <tr key={u.uid} className="hover:bg-[#F7F8F6]">
                    <td className="px-4 py-3">
                      <div className="font-medium text-[#0F172A]">{u.displayName}</div>
                      <div className="text-[11px] text-[#64748B]">{u.email}</div>
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums text-[#475569] whitespace-nowrap">
                      {u.phone || '—'}
                    </td>
                    <td className="px-4 py-3 max-w-xs">
                      <div className="text-[#0F172A] truncate">{u.address || '—'}</div>
                      {u.lat !== null && u.lat !== undefined && u.lng !== null && u.lng !== undefined && (
                        <div className="font-mono text-[11px] tabular-nums text-[#64748B]">
                          {Number(u.lat).toFixed(6)}, {Number(u.lng).toFixed(6)}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 font-medium text-[#3D6B57] whitespace-nowrap">
                      {ROLE_LABELS[u.role]}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <select
                        value={u.role}
                        onChange={(e) => void onUpdateUserRole(u.uid, e.target.value as UserRole)}
                        aria-label={`Ubah peran ${u.displayName}`}
                        className="px-2.5 py-1 text-xs border border-[#E2E6E1] rounded bg-white"
                      >
                        <option value="buyer">Pembeli (Buyer)</option>
                        <option value="sales">Tim Sales</option>
                        <option value="admin">Administrator</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add User Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4">
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-white border border-[#E2E6E1] rounded-xl shadow-2xl"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E6E1]">
              <div>
                <h2 className="text-base font-semibold text-[#0F172A]">Tambah Pengguna Baru</h2>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Daftarkan akun pembeli, tim sales, atau administrator.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 text-[#64748B] hover:text-[#0F172A]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <div>
                <label className="block font-medium text-[#475569] mb-1">Nama Lengkap</label>
                <input
                  required
                  value={form.displayName}
                  onChange={(e) => setForm((f) => ({ ...f, displayName: e.target.value }))}
                  placeholder="Contoh: Budi Santoso"
                  className="w-full px-3 py-2 border border-[#E2E6E1] rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-[#475569] mb-1">Email</label>
                  <input
                    type="email"
                    required
                    value={form.email}
                    onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                    placeholder="budi@contoh.com"
                    className="w-full px-3 py-2 border border-[#E2E6E1] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#475569] mb-1">No. WhatsApp</label>
                  <input
                    type="tel"
                    value={form.phone}
                    onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                    placeholder="081234567890"
                    className="w-full px-3 py-2 border border-[#E2E6E1] rounded-lg font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-[#475569] mb-1">Peran</label>
                  <select
                    value={form.role}
                    onChange={(e) => setForm((f) => ({ ...f, role: e.target.value as UserRole }))}
                    className="w-full px-3 py-2 border border-[#E2E6E1] rounded-lg bg-white"
                  >
                    <option value="buyer">Pembeli (Buyer)</option>
                    <option value="sales">Tim Sales</option>
                    <option value="admin">Administrator</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-[#475569] mb-1">Kata Sandi Awal</label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={form.password}
                      onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                      placeholder="Minimal 8 karakter"
                      className="w-full px-3 py-2 pr-9 border border-[#E2E6E1] rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Sembunyikan sandi' : 'Tampilkan sandi'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#0F172A]"
                    >
                      {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
              </div>

              <div>
                <label className="block font-medium text-[#475569] mb-1">Alamat Lengkap</label>
                <textarea
                  rows={2}
                  value={form.address}
                  onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
                  placeholder="Nama jalan, nomor rumah, RT/RW, kota..."
                  className="w-full px-3 py-2 border border-[#E2E6E1] rounded-lg"
                />
              </div>

              <div className="p-3.5 bg-[#F7F8F6] border border-[#E2E6E1] rounded-lg space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[#0F172A]">Koordinat Lokasi</span>
                  <button
                    type="button"
                    disabled={gpsStatus === 'loading'}
                    onClick={fetchGpsCoords}
                    className="px-2.5 py-1 text-[11px] font-medium text-[#244235] bg-white border border-[#3D6B57]/40 hover:bg-[#EAF1ED] rounded-md inline-flex items-center gap-1 disabled:opacity-60"
                  >
                    <LocateFixed className="w-3 h-3" />
                    {gpsStatus === 'loading' ? 'Mengambil GPS...' : 'Ambil Lokasi GPS'}
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-[#475569] mb-1">Latitude</label>
                    <input
                      type="number"
                      step="0.000001"
                      value={form.lat}
                      onChange={(e) => setForm((f) => ({ ...f, lat: e.target.value }))}
                      placeholder="-0.902037"
                      className="w-full px-2.5 py-1.5 bg-white border border-[#E2E6E1] rounded-md font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#475569] mb-1">Longitude</label>
                    <input
                      type="number"
                      step="0.000001"
                      value={form.lng}
                      onChange={(e) => setForm((f) => ({ ...f, lng: e.target.value }))}
                      placeholder="100.401205"
                      className="w-full px-2.5 py-1.5 bg-white border border-[#E2E6E1] rounded-md font-mono tabular-nums"
                    />
                  </div>
                </div>
                {gpsMessage && (
                  <p
                    className={`text-[11px] ${
                      gpsStatus === 'ok'
                        ? 'text-[#244235]'
                        : gpsStatus === 'error'
                          ? 'text-amber-800'
                          : 'text-[#64748B]'
                    }`}
                  >
                    {gpsMessage}
                  </p>
                )}
              </div>

              {formError && (
                <p className="text-[11px] text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
                  {formError}
                </p>
              )}
            </div>

            <div className="flex justify-end gap-2 px-6 py-4 border-t border-[#E2E6E1] bg-[#F7F8F6] rounded-b-xl">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 text-xs font-medium text-[#475569]"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-medium text-white bg-[#3D6B57] hover:bg-[#2F5444] rounded-lg disabled:opacity-60"
              >
                {saving ? 'Menyimpan...' : 'Simpan Pengguna'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
