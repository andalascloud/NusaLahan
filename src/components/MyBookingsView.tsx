import { useState } from 'react';
import { CheckCircle2, XCircle, ShieldCheck } from 'lucide-react';
import type {
  Booking,
  BookingStatus,
  FinancialTransaction,
  Project,
  UserProfile,
} from '../types/domain';
import {
  BOOKING_STATUS_LABEL,
  formatIDR,
  formatShortDate,
  TX_STATUS_LABEL,
  TX_TYPE_LABEL,
} from '../lib/formatters';

interface MyBookingsViewProps {
  userProfile: UserProfile | null;
  bookings: Booking[];
  transactions: FinancialTransaction[];
  projects: Project[];
  loading: boolean;
  onRequireLogin: () => Promise<void>;
  onUpdateBookingStatus: (booking: Booking, nextStatus: BookingStatus, notes?: string) => Promise<void>;
}

export function MyBookingsView({
  userProfile,
  bookings,
  transactions,
  projects,
  loading,
  onRequireLogin,
  onUpdateBookingStatus,
}: MyBookingsViewProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | BookingStatus>('all');
  const [busyId, setBusyId] = useState<string | null>(null);

  if (!userProfile) {
    return (
      <div className="max-w-xl mx-auto px-4 py-20 text-center">
        <div className="bg-white border border-[#E2E6E1] rounded-xl p-10 space-y-4">
          <ShieldCheck className="w-8 h-8 text-[#3D6B57] mx-auto" strokeWidth={1.6} />
          <h1 className="text-xl font-bold text-[#0F172A]">Masuk untuk Melihat Pesanan Unit</h1>
          <p className="text-sm text-[#475569] leading-relaxed">
            Akses riwayat booking kavling, lampiran skema KPR, serta status verifikasi pembayaran Anda secara aman.
          </p>
          <button
            type="button"
            onClick={onRequireLogin}
            className="mt-2 px-5 py-2.5 text-sm font-medium text-white bg-[#3D6B57] hover:bg-[#2F5444] rounded-lg transition-colors"
          >
            Masuk / Daftar
          </button>
        </div>
      </div>
    );
  }

  const isStaff = userProfile.role === 'admin' || userProfile.role === 'sales';
  const filteredBookings = bookings.filter((b) => statusFilter === 'all' || b.status === statusFilter);

  const handleAction = async (booking: Booking, nextStatus: BookingStatus) => {
    setBusyId(booking.id);
    try {
      await onUpdateBookingStatus(booking, nextStatus);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 lg:px-8 py-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A]">
            {isStaff ? 'Antrean Pemesanan Unit' : 'Pemesanan Unit Saya'}
          </h1>
          <p className="mt-1 text-sm text-[#475569]">
            {isStaff
              ? 'Verifikasi booking fee, konfirmasi unit, dan perbarui status akad seluruh pengembang.'
              : 'Pantau status konfirmasi pemesanan kavling dan riwayat transaksi Anda.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F0F3F0] rounded-lg">
          {(
            [
              { id: 'all', label: 'Semua' },
              { id: 'pending', label: 'Menunggu' },
              { id: 'confirmed', label: 'Terkonfirmasi' },
              { id: 'akad_sold', label: 'Akad' },
              { id: 'cancelled', label: 'Batal' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                statusFilter === tab.id
                  ? 'bg-white text-[#0F172A] shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Bookings Table */}
      <div className="bg-white border border-[#E2E6E1] rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 space-y-3">
            <div className="h-10 bg-[#F0F3F0] rounded animate-pulse" />
            <div className="h-10 bg-[#F0F3F0] rounded animate-pulse" />
            <div className="h-10 bg-[#F0F3F0] rounded animate-pulse" />
          </div>
        ) : filteredBookings.length === 0 ? (
          <div className="p-12 text-center text-sm text-[#64748B]">
            Belum ada catatan pemesanan untuk filter ini. Pilih kavling tersedia pada peta untuk membuat booking baru.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#F7F8F6] text-[#475569] border-b border-[#E2E6E1]">
                <tr>
                  <th className="text-left px-4 py-3 font-medium">Kode</th>
                  <th className="text-left px-4 py-3 font-medium">Pengembang & Unit</th>
                  <th className="text-left px-4 py-3 font-medium">Pembeli</th>
                  <th className="text-left px-4 py-3 font-medium">Metode</th>
                  <th className="text-right px-4 py-3 font-medium">Harga Unit</th>
                  <th className="text-right px-4 py-3 font-medium">Booking Fee</th>
                  <th className="text-left px-4 py-3 font-medium">Status</th>
                  <th className="text-right px-4 py-3 font-medium">Tindakan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E6E1]">
                {filteredBookings.map((b) => {
                  const proj = projects.find((p) => p.id === b.projectId);
                  const isBusy = busyId === b.id;
                  return (
                    <tr key={b.id} className="hover:bg-[#F7F8F6]">
                      <td className="px-4 py-3 font-mono font-medium text-[#0F172A]">
                        <div>{b.bookingCode}</div>
                        <div className="text-[11px] font-sans text-[#64748B]">{formatShortDate(b.createdAt)}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[#0F172A]">Kavling {b.lotCode}</div>
                        <div className="text-[11px] text-[#64748B]">{proj?.name}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-[#0F172A]">{b.buyerName}</div>
                        <div className="text-[11px] text-[#64748B]">{b.buyerPhone}</div>
                      </td>
                      <td className="px-4 py-3 text-[#475569]">
                        <div>
                          {b.paymentMethod === 'kpr'
                            ? 'KPR Bank'
                            : b.paymentMethod === 'cash_keras'
                              ? 'Cash Keras'
                              : 'Cash Bertahap'}
                        </div>
                        {b.kprScheme && (
                          <div className="text-[11px] font-mono tabular-nums text-[#3D6B57]">
                            DP {b.kprScheme.dpPercent}% · {b.kprScheme.tenorYears}th
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-[#0F172A]">
                        {formatIDR(b.unitPrice)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-[#3D6B57] font-medium">
                        {formatIDR(b.bookingFee)}
                      </td>
                      <td className="px-4 py-3 font-medium text-[#0F172A]">
                        <span
                          className={
                            b.status === 'akad_sold'
                              ? 'text-[#244235]'
                              : b.status === 'confirmed'
                                ? 'text-[#3D6B57]'
                                : b.status === 'cancelled'
                                  ? 'text-[#64748B]'
                                  : 'text-[#B45309]'
                          }
                        >
                          {BOOKING_STATUS_LABEL[b.status]}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {isStaff && b.status === 'pending' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleAction(b, 'confirmed')}
                              className="px-2.5 py-1 text-[11px] font-medium text-white bg-[#3D6B57] hover:bg-[#2F5444] rounded inline-flex items-center gap-1"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              Konfirmasi
                            </button>
                          )}
                          {isStaff && b.status === 'confirmed' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleAction(b, 'akad_sold')}
                              className="px-2.5 py-1 text-[11px] font-medium text-white bg-[#0F172A] hover:bg-slate-800 rounded"
                            >
                              Tandai Akad
                            </button>
                          )}
                          {(b.status === 'pending' || (isStaff && b.status === 'confirmed')) && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleAction(b, 'cancelled')}
                              className="px-2.5 py-1 text-[11px] font-medium text-red-700 border border-red-200 hover:bg-red-50 rounded inline-flex items-center gap-1"
                            >
                              <XCircle className="w-3 h-3" />
                              Batal
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Related Transactions */}
      {transactions.length > 0 && (
        <div className="bg-white border border-[#E2E6E1] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2E6E1]">
            <h2 className="text-sm font-semibold text-[#0F172A]">Riwayat Transaksi Pembayaran</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#F7F8F6] text-[#475569] border-b border-[#E2E6E1]">
                <tr>
                  <th className="text-left px-4 py-2.5 font-medium">No. Transaksi</th>
                  <th className="text-left px-4 py-2.5 font-medium">Tanggal</th>
                  <th className="text-left px-4 py-2.5 font-medium">Unit</th>
                  <th className="text-left px-4 py-2.5 font-medium">Jenis</th>
                  <th className="text-left px-4 py-2.5 font-medium">Kanal</th>
                  <th className="text-right px-4 py-2.5 font-medium">Nominal</th>
                  <th className="text-left px-4 py-2.5 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E6E1]">
                {transactions.map((tx) => (
                  <tr key={tx.id}>
                    <td className="px-4 py-2.5 font-mono text-[#0F172A]">{tx.txCode}</td>
                    <td className="px-4 py-2.5 font-mono text-[#475569] tabular-nums">{tx.transactionDate}</td>
                    <td className="px-4 py-2.5 font-mono font-medium text-[#0F172A]">{tx.lotCode}</td>
                    <td className="px-4 py-2.5 text-[#475569]">{TX_TYPE_LABEL[tx.type]}</td>
                    <td className="px-4 py-2.5 text-[#475569]">{tx.paymentChannel}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums font-medium text-[#0F172A]">
                      {formatIDR(tx.amount)}
                    </td>
                    <td className="px-4 py-2.5 font-medium">
                      <span
                        className={
                          tx.status === 'verified'
                            ? 'text-[#3D6B57]'
                            : tx.status === 'rejected'
                              ? 'text-red-700'
                              : 'text-[#B45309]'
                        }
                      >
                        {TX_STATUS_LABEL[tx.status]}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
