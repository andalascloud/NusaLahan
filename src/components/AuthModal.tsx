import { useEffect, useState } from 'react';
import { AlertCircle, Database, ShieldCheck, X } from 'lucide-react';
import type { UserProfile } from '../types/domain';
import {
  bootstrapFirstAdmin,
  fetchBootstrapStatus,
  loginWithEmail,
  registerBuyer,
  type BootstrapStatus,
} from '../lib/api';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAuthenticated: (user: UserProfile, isBootstrap?: boolean) => void;
}

export function AuthModal({ isOpen, onClose, onAuthenticated }: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'register' | 'bootstrap'>('login');
  const [statusInfo, setStatusInfo] = useState<BootstrapStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const checkStatus = (retry = false) => {
    setErrorMsg('');
    setLoadingStatus(true);
    fetchBootstrapStatus(retry)
      .then((info) => {
        setStatusInfo(info);
        if (info.needsAdminBootstrap) {
          setMode('bootstrap');
        } else {
          setMode('login');
        }
      })
      .catch((err) => {
        setStatusInfo({
          dbConfigured: true,
          dbConnected: false,
          needsAdminBootstrap: false,
          envAdminConfigured: false,
          error: err instanceof Error ? err.message : 'Tidak dapat menghubungi server backend.',
        });
      })
      .finally(() => setLoadingStatus(false));
  };

  useEffect(() => {
    if (!isOpen) return;
    checkStatus(false);
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSubmitting(true);
    try {
      if (mode === 'bootstrap') {
        const res = await bootstrapFirstAdmin({ email, password, displayName });
        onAuthenticated(res.user, true);
      } else if (mode === 'register') {
        const res = await registerBuyer({ email, password, displayName, phone });
        onAuthenticated(res.user);
      } else {
        const res = await loginWithEmail(email, password);
        onAuthenticated(res.user);
      }
      setPassword('');
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Autentikasi gagal.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4">
      <div className="w-full max-w-md bg-white border border-[#E2E6E1] rounded-xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E6E1]">
          <div>
            <h2 className="text-lg font-bold text-[#0F172A]">
              {mode === 'bootstrap'
                ? 'Setup Akun Admin Pertama'
                : mode === 'register'
                  ? 'Daftar Akun Pembeli'
                  : 'Masuk ke NusaLahan'}
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              Autentikasi aman berbasis PostgreSQL
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-[#64748B] hover:text-[#0F172A] rounded-lg hover:bg-[#F0F3F0]"
            aria-label="Tutup dialog login"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6">
          {loadingStatus ? (
            <div className="py-8 text-center text-xs text-[#64748B]">Memeriksa koneksi database...</div>
          ) : statusInfo && !statusInfo.dbConfigured ? (
            <div className="space-y-4">
              <div className="flex items-start gap-3 p-4 bg-[#F7F8F6] border border-[#E2E6E1] rounded-lg text-xs text-[#334155]">
                <Database className="w-5 h-5 text-[#3D6B57] shrink-0 mt-0.5" />
                <div className="space-y-1.5 leading-relaxed">
                  <p className="font-semibold text-[#0F172A]">Mode Preview (PostgreSQL Belum Terhubung)</p>
                  <p>
                    Login pengguna, penyimpanan PostGIS, vector tile MVT, dan Redis cache aktif otomatis saat
                    aplikasi dijalankan melalui stack Docker Compose:
                  </p>
                  <code className="block px-2.5 py-1.5 mt-1 bg-white border border-[#E2E6E1] rounded font-mono text-[11px] text-[#0F172A]">
                    docker compose up -d --build
                  </code>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-full py-2.5 text-xs font-medium text-white bg-[#3D6B57] hover:bg-[#2F5444] rounded-lg"
              >
                Lanjutkan Jelajahi Peta
              </button>
            </div>
          ) : statusInfo && statusInfo.dbConnected === false ? (
            <div className="space-y-4">
              <div className="flex items-start gap-3 p-4 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900">
                <AlertCircle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                <div className="space-y-1.5 leading-relaxed">
                  <p className="font-semibold text-amber-950">Koneksi PostgreSQL Belum Siap</p>
                  <p>{statusInfo.error || 'Server belum dapat terhubung ke database PostgreSQL + PostGIS.'}</p>
                  <p className="text-[11px] text-amber-800">
                    Pastikan container <span className="font-mono">postgres</span> berjalan dan cek log dengan{' '}
                    <span className="font-mono">docker compose logs app postgres</span>.
                  </p>
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => checkStatus(true)}
                  className="flex-1 py-2.5 text-xs font-medium text-white bg-[#3D6B57] hover:bg-[#2F5444] rounded-lg"
                >
                  Coba Hubungkan Ulang
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 text-xs font-medium text-[#475569] border border-[#E2E6E1] hover:bg-[#F7F8F6] rounded-lg"
                >
                  Tutup
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              {mode === 'bootstrap' ? (
                <div className="flex items-start gap-2.5 p-3 bg-[#EAF1ED] border border-[#C6D8CE] rounded-lg text-xs text-[#244235]">
                  <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    Belum ada akun Admin terdaftar. Buat kredensial Admin pertama sekarang—formulir ini otomatis
                    terkunci setelah disimpan.
                  </span>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-1 p-1 bg-[#F0F3F0] rounded-lg text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setErrorMsg('');
                    }}
                    className={`py-1.5 rounded-md font-medium transition-colors ${
                      mode === 'login' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#475569]'
                    }`}
                  >
                    Masuk
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('register');
                      setErrorMsg('');
                    }}
                    className={`py-1.5 rounded-md font-medium transition-colors ${
                      mode === 'register' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#475569]'
                    }`}
                  >
                    Daftar Pembeli
                  </button>
                </div>
              )}

              {(mode === 'register' || mode === 'bootstrap') && (
                <div>
                  <label className="block text-xs font-medium text-[#475569] mb-1">Nama Lengkap</label>
                  <input
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder={mode === 'bootstrap' ? 'Administrator NusaLahan' : 'Nama Anda'}
                    className="w-full px-3 py-2 text-sm border border-[#E2E6E1] rounded-lg focus:outline-none focus:border-[#3D6B57]"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-[#475569] mb-1">Email</label>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nama@domain.com"
                  className="w-full px-3 py-2 text-sm border border-[#E2E6E1] rounded-lg focus:outline-none focus:border-[#3D6B57]"
                />
              </div>

              {mode === 'register' && (
                <div>
                  <label className="block text-xs font-medium text-[#475569] mb-1">Nomor WhatsApp / Telepon</label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="0812xxxxxxxx"
                    className="w-full px-3 py-2 text-sm border border-[#E2E6E1] rounded-lg focus:outline-none focus:border-[#3D6B57]"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-[#475569] mb-1">Kata Sandi</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimal 8 karakter"
                  className="w-full px-3 py-2 text-sm border border-[#E2E6E1] rounded-lg focus:outline-none focus:border-[#3D6B57]"
                />
              </div>

              {errorMsg && (
                <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 text-sm font-medium text-white bg-[#3D6B57] hover:bg-[#2F5444] disabled:opacity-60 rounded-lg transition-colors"
              >
                {submitting
                  ? 'Memproses...'
                  : mode === 'bootstrap'
                    ? 'Buat Akun Admin'
                    : mode === 'register'
                      ? 'Daftar & Masuk'
                      : 'Masuk'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
