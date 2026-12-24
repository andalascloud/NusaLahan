import { useState } from 'react';
import { X, AlertCircle, CheckCircle2, ShieldCheck } from 'lucide-react';
import type {
  Booking,
  Cluster,
  FinancialTransaction,
  HouseType,
  KprSchemeSnapshot,
  Lot,
  PaymentMethod,
  Project,
  UserProfile,
} from '../types/domain';
import { formatIDR } from '../lib/formatters';

interface BookingModalProps {
  isOpen: boolean;
  onClose: () => void;
  lot: Lot | null;
  project?: Project;
  cluster?: Cluster;
  houseType?: HouseType;
  userProfile: UserProfile | null;
  attachedKpr: KprSchemeSnapshot | null;
  onRequireLogin: () => Promise<void>;
  onSubmitBooking: (payload: {
    lot: Lot;
    buyerName: string;
    buyerEmail: string;
    buyerPhone: string;
    paymentMethod: PaymentMethod;
    bookingFee: number;
    paymentChannel: string;
    kprScheme?: KprSchemeSnapshot | null;
    notes: string;
  }) => Promise<{ booking: Booking; transaction: FinancialTransaction }>;
}

export function BookingModal({
  isOpen,
  onClose,
  lot,
  project,
  cluster,
  houseType,
  userProfile,
  attachedKpr,
  onRequireLogin,
  onSubmitBooking,
}: BookingModalProps) {
  const [buyerName, setBuyerName] = useState(userProfile?.displayName ?? '');
  const [buyerEmail, setBuyerEmail] = useState(userProfile?.email ?? '');
  const [buyerPhone, setBuyerPhone] = useState(userProfile?.phone ?? '');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(attachedKpr ? 'kpr' : 'kpr');
  const [bookingFee, setBookingFee] = useState(10_000_000);
  const [paymentChannel, setPaymentChannel] = useState('Virtual Account BCA');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [receipt, setReceipt] = useState<Booking | null>(null);

  if (!isOpen || !lot) return null;

  const effectiveName = buyerName || userProfile?.displayName || '';
  const effectiveEmail = buyerEmail || userProfile?.email || '';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!userProfile) {
      await onRequireLogin();
      return;
    }
    if (effectiveName.trim().length < 2) {
      setErrorMsg('Nama lengkap pembeli wajib diisi.');
      return;
    }
    if (!effectiveEmail.includes('@')) {
      setErrorMsg('Format alamat email tidak valid.');
      return;
    }
    if (buyerPhone.trim().length < 8) {
      setErrorMsg('Nomor WhatsApp/telepon aktif wajib diisi (minimal 8 digit).');
      return;
    }
    if (bookingFee < 1_000_000) {
      setErrorMsg('Nominal booking fee minimal Rp 1.000.000.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await onSubmitBooking({
        lot,
        buyerName: effectiveName.trim(),
        buyerEmail: effectiveEmail.trim(),
        buyerPhone: buyerPhone.trim(),
        paymentMethod,
        bookingFee,
        paymentChannel,
        kprScheme: paymentMethod === 'kpr' ? attachedKpr : null,
        notes: notes.trim(),
      });
      setReceipt(result.booking);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengirim pemesanan unit.');
    } finally {
      setSubmitting(false);
    }
  };

  const resetAndClose = () => {
    setReceipt(null);
    setErrorMsg('');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4">
      <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto bg-white border border-[#E2E6E1] rounded-xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E6E1]">
          <div>
            <h2 className="text-lg font-semibold text-[#0F172A]">
              {receipt ? 'Pemesanan Berhasil Dicatat' : `Pesan Unit ${lot.code}`}
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              {project?.name} · {cluster?.name} · {houseType?.name}
            </p>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            className="p-2 text-[#64748B] hover:text-[#0F172A] rounded-lg hover:bg-[#F0F3F0]"
            aria-label="Tutup dialog booking"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {receipt ? (
          <div className="p-6 space-y-5">
            <div className="flex items-start gap-3 p-4 bg-[#EAF1ED] border border-[#C6D8CE] rounded-lg">
              <CheckCircle2 className="w-5 h-5 text-[#244235] shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-[#244235]">
                  Unit {receipt.lotCode} telah dikunci sementara atas nama Anda.
                </p>
                <p className="text-xs text-[#3D6B57] mt-1">
                  Tim sales kami ({receipt.salesName}) akan menghubungi Anda untuk verifikasi pembayaran booking fee.
                </p>
              </div>
            </div>

            <div className="divide-y divide-[#E2E6E1] border border-[#E2E6E1] rounded-lg text-sm">
              <div className="flex justify-between px-4 py-2.5">
                <span className="text-[#64748B]">Kode Pemesanan</span>
                <span className="font-mono font-semibold text-[#0F172A]">{receipt.bookingCode}</span>
              </div>
              <div className="flex justify-between px-4 py-2.5">
                <span className="text-[#64748B]">Harga Unit</span>
                <span className="font-mono tabular-nums text-[#0F172A]">{formatIDR(receipt.unitPrice)}</span>
              </div>
              <div className="flex justify-between px-4 py-2.5">
                <span className="text-[#64748B]">Booking Fee</span>
                <span className="font-mono tabular-nums font-medium text-[#3D6B57]">
                  {formatIDR(receipt.bookingFee)}
                </span>
              </div>
              <div className="flex justify-between px-4 py-2.5">
                <span className="text-[#64748B]">Metode Pembayaran</span>
                <span className="text-[#0F172A]">
                  {receipt.paymentMethod === 'kpr'
                    ? 'KPR Bank'
                    : receipt.paymentMethod === 'cash_keras'
                      ? 'Cash Keras'
                      : 'Cash Bertahap'}
                </span>
              </div>
              {receipt.kprScheme && (
                <div className="flex justify-between px-4 py-2.5">
                  <span className="text-[#64748B]">Estimasi Cicilan KPR</span>
                  <span className="font-mono tabular-nums text-[#0F172A]">
                    {formatIDR(receipt.kprScheme.estimatedMonthly)} / bln
                  </span>
                </div>
              )}
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={resetAndClose}
                className="px-5 py-2 text-xs font-medium text-white bg-[#3D6B57] hover:bg-[#2F5444] rounded-lg"
              >
                Selesai
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-6 space-y-4">
            {/* Unit summary */}
            <div className="flex items-center justify-between px-4 py-3 bg-[#F7F8F6] border border-[#E2E6E1] rounded-lg">
              <div>
                <p className="text-xs text-[#64748B]">
                  LT {lot.landArea} m² · LB {lot.buildingArea} m² · Hadap {lot.orientation}
                </p>
                <p className="text-sm font-semibold text-[#0F172A] mt-0.5">Kavling {lot.code}</p>
              </div>
              <div className="text-right">
                <p className="text-xs text-[#64748B]">Harga Jual</p>
                <p className="font-mono text-sm font-semibold tabular-nums text-[#0F172A]">
                  {formatIDR(lot.price)}
                </p>
              </div>
            </div>

            {!userProfile && (
              <div className="flex items-center justify-between gap-3 px-4 py-3 bg-[#FEF3C7] border border-[#F59E0B]/40 rounded-lg text-xs text-[#92400E]">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>Masuk ke akun Anda diperlukan untuk mengunci kavling atas nama Anda.</span>
                </div>
                <button
                  type="button"
                  onClick={onRequireLogin}
                  className="px-3 py-1.5 bg-[#0F172A] text-white font-medium rounded-md whitespace-nowrap shrink-0"
                >
                  Masuk / Daftar
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#475569] mb-1.5">Nama Lengkap</label>
                <input
                  type="text"
                  required
                  value={effectiveName}
                  onChange={(e) => setBuyerName(e.target.value)}
                  placeholder="Sesuai KTP"
                  className="w-full px-3 py-2 text-sm border border-[#E2E6E1] rounded-lg focus:outline-none focus:border-[#3D6B57]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#475569] mb-1.5">No. WhatsApp / Telepon</label>
                <input
                  type="tel"
                  required
                  value={buyerPhone}
                  onChange={(e) => setBuyerPhone(e.target.value)}
                  placeholder="0812xxxxxxxx"
                  className="w-full px-3 py-2 text-sm border border-[#E2E6E1] rounded-lg focus:outline-none focus:border-[#3D6B57]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#475569] mb-1.5">Email Konfirmasi</label>
              <input
                type="email"
                required
                value={effectiveEmail}
                onChange={(e) => setBuyerEmail(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#E2E6E1] rounded-lg focus:outline-none focus:border-[#3D6B57]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#475569] mb-1.5">Metode Pembayaran</label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'kpr', label: 'KPR Bank' },
                    { id: 'cash_bertahap', label: 'Cash Bertahap' },
                    { id: 'cash_keras', label: 'Cash Keras' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPaymentMethod(opt.id)}
                    className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors ${
                      paymentMethod === opt.id
                        ? 'bg-[#EAF1ED] border-[#3D6B57] text-[#244235]'
                        : 'bg-white border-[#E2E6E1] text-[#475569] hover:border-[#CBD5CB]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {paymentMethod === 'kpr' && attachedKpr && (
              <div className="px-4 py-3 bg-[#EAF1ED] border border-[#C6D8CE] rounded-lg text-xs text-[#244235]">
                <span className="font-medium">Skema KPR terlampir:</span> DP {attachedKpr.dpPercent}% (
                {formatIDR(attachedKpr.dpAmount)}) · Tenor {attachedKpr.tenorYears} tahun · Bunga{' '}
                {attachedKpr.interestRate}% · Estimasi{' '}
                <span className="font-mono font-semibold">{formatIDR(attachedKpr.estimatedMonthly)}/bln</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#475569] mb-1.5">Nominal Booking Fee (Rp)</label>
                <input
                  type="number"
                  min={1_000_000}
                  step={500_000}
                  value={bookingFee}
                  onChange={(e) => setBookingFee(Number(e.target.value))}
                  className="w-full px-3 py-2 font-mono text-sm tabular-nums border border-[#E2E6E1] rounded-lg focus:outline-none focus:border-[#3D6B57]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#475569] mb-1.5">Kanal Pembayaran</label>
                <select
                  value={paymentChannel}
                  onChange={(e) => setPaymentChannel(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E2E6E1] rounded-lg bg-white focus:outline-none focus:border-[#3D6B57]"
                >
                  <option value="Virtual Account BCA">Virtual Account BCA</option>
                  <option value="Virtual Account Mandiri">Virtual Account Mandiri</option>
                  <option value="Virtual Account BNI">Virtual Account BNI</option>
                  <option value="Transfer Bank BRI">Transfer Bank BRI</option>
                  <option value="QRIS Developer">QRIS Developer</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#475569] mb-1.5">Catatan Tambahan (Opsional)</label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Mis. Jadwal survei lokasi akhir pekan atau preferensi bank KPR"
                className="w-full px-3 py-2 text-sm border border-[#E2E6E1] rounded-lg focus:outline-none focus:border-[#3D6B57]"
              />
            </div>

            {errorMsg && (
              <div className="flex items-start gap-2 px-3.5 py-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#E2E6E1]">
              <button
                type="button"
                onClick={resetAndClose}
                className="px-4 py-2 text-xs font-medium text-[#475569] hover:text-[#0F172A] rounded-lg"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2 text-xs font-medium text-white bg-[#3D6B57] hover:bg-[#2F5444] disabled:opacity-60 rounded-lg transition-colors"
              >
                {submitting ? 'Mengunci unit...' : userProfile ? 'Konfirmasi Booking Unit' : 'Masuk & Pesan Unit'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
