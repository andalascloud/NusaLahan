import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, ArrowRight } from 'lucide-react';
import type { HouseType, KprSchemeSnapshot, Lot, Project } from '../types/domain';
import { calculateKpr, type RateMode } from '../lib/kpr';
import { downloadCsv, formatCompactIDR, formatIDR } from '../lib/formatters';

interface KprSimulatorViewProps {
  lots: Lot[];
  projects: Project[];
  houseTypes: HouseType[];
  selectedLot: Lot | null;
  onSelectLot: (lotId: string) => void;
  onProceedToBooking: (lot: Lot, scheme: KprSchemeSnapshot) => void;
}

export function KprSimulatorView({
  lots,
  projects,
  houseTypes,
  selectedLot,
  onSelectLot,
  onProceedToBooking,
}: KprSimulatorViewProps) {
  const initialPrice = selectedLot?.price ?? 1_450_000_000;
  const [propertyPrice, setPropertyPrice] = useState<number>(initialPrice);
  const [dpPercent, setDpPercent] = useState<number>(20);
  const [tenorYears, setTenorYears] = useState<number>(15);
  const [rateMode, setRateMode] = useState<RateMode>('tiered');
  const [interestRate, setInterestRate] = useState<number>(5.75);
  const [fixedYears, setFixedYears] = useState<number>(3);
  const [floatingRate, setFloatingRate] = useState<number>(10.5);
  const [showFullSchedule, setShowFullSchedule] = useState(false);

  const result = useMemo(
    () =>
      calculateKpr({
        propertyPrice,
        dpPercent,
        tenorYears,
        interestRate,
        rateMode,
        fixedYears,
        floatingRate,
      }),
    [propertyPrice, dpPercent, tenorYears, interestRate, rateMode, fixedYears, floatingRate],
  );

  const availableLots = useMemo(() => lots.filter((l) => l.status === 'available'), [lots]);
  const activeLotForPrice = useMemo(() => {
    if (selectedLot) return selectedLot;
    return availableLots[0] ?? lots[0] ?? null;
  }, [selectedLot, availableLots, lots]);

  const handleLotChange = (lotId: string) => {
    onSelectLot(lotId);
    const target = lots.find((l) => l.id === lotId);
    if (target) {
      setPropertyPrice(target.price);
    }
  };

  const handleExportSchedule = () => {
    downloadCsv(
      `simulasi-kpr-${tenorYears}thn.csv`,
      ['Bulan', 'Tahun', 'Skema', 'Bunga (%)', 'Pokok (Rp)', 'Bunga (Rp)', 'Total Angsuran (Rp)', 'Sisa Pinjaman (Rp)'],
      result.schedule.map((r) => [
        r.month,
        r.year,
        r.phase,
        r.ratePercent.toFixed(2),
        Math.round(r.principal),
        Math.round(r.interest),
        Math.round(r.installment),
        Math.round(r.remainingBalance),
      ]),
    );
  };

  const principalShare =
    result.totalPayment > 0 ? Math.round((result.loanPrincipal / result.totalPayment) * 100) : 0;

  return (
    <div className="max-w-7xl mx-auto px-4 lg:px-8 py-8 space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A]">
            Simulasi KPR Real-Time
          </h1>
          <p className="mt-1.5 text-sm text-[#475569] max-w-2xl">
            Hitung angsuran bulanan, estimasi biaya akad, dan perbandingan bunga tetap maupun berjenjang secara instan.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedLot?.id ?? ''}
            onChange={(e) => handleLotChange(e.target.value)}
            aria-label="Pilih kavling untuk simulasi"
            className="px-3 py-2 text-xs font-medium bg-white border border-[#E2E6E1] rounded-lg text-[#0F172A] focus:outline-none focus:border-[#3D6B57]"
          >
            <option value="">Harga Kustom</option>
            {lots.map((l) => {
              const p = projects.find((pr) => pr.id === l.projectId);
              return (
                <option key={l.id} value={l.id}>
                  {p?.name} · {l.code} ({formatCompactIDR(l.price)})
                </option>
              );
            })}
          </select>
          <button
            type="button"
            onClick={handleExportSchedule}
            className="px-3.5 py-2 text-xs font-medium text-[#0F172A] bg-white border border-[#E2E6E1] hover:border-[#3D6B57] rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Unduh Jadwal CSV
          </button>
        </div>
      </div>

      {/* Main Split Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Controls Column */}
        <div className="lg:col-span-5 bg-white border border-[#E2E6E1] rounded-xl p-6 space-y-6">
          <div>
            <span className="block text-xs font-medium text-[#475569] mb-2">Skema Perhitungan Bunga</span>
            <div className="grid grid-cols-3 gap-1 p-1 bg-[#F0F3F0] rounded-lg">
              {(
                [
                  { id: 'tiered', label: 'Fixed → Float' },
                  { id: 'annuity', label: 'Anuitas' },
                  { id: 'flat', label: 'Flat' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setRateMode(m.id)}
                  className={`py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    rateMode === m.id ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1.5">
              <span className="font-medium text-[#475569]">Harga Properti</span>
              <span className="font-mono font-semibold tabular-nums text-[#0F172A]">
                {formatIDR(propertyPrice)}
              </span>
            </div>
            <input
              type="range"
              min={300_000_000}
              max={6_000_000_000}
              step={25_000_000}
              value={propertyPrice}
              onChange={(e) => setPropertyPrice(Number(e.target.value))}
              className="w-full accent-[#3D6B57]"
            />
            <input
              type="number"
              value={propertyPrice}
              step={10_000_000}
              onChange={(e) => setPropertyPrice(Math.max(0, Number(e.target.value)))}
              className="mt-2 w-full px-3 py-2 font-mono text-sm tabular-nums border border-[#E2E6E1] rounded-lg focus:outline-none focus:border-[#3D6B57]"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1.5">
              <span className="font-medium text-[#475569]">Uang Muka (DP)</span>
              <span className="font-mono font-semibold tabular-nums text-[#0F172A]">
                {dpPercent}% · {formatCompactIDR(result.dpAmount)}
              </span>
            </div>
            <input
              type="range"
              min={5}
              max={60}
              step={1}
              value={dpPercent}
              onChange={(e) => setDpPercent(Number(e.target.value))}
              className="w-full accent-[#3D6B57]"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1.5">
              <span className="font-medium text-[#475569]">Tenor Pinjaman</span>
              <span className="font-mono font-semibold tabular-nums text-[#0F172A]">
                {tenorYears} tahun ({tenorYears * 12} bln)
              </span>
            </div>
            <input
              type="range"
              min={5}
              max={30}
              step={1}
              value={tenorYears}
              onChange={(e) => setTenorYears(Number(e.target.value))}
              className="w-full accent-[#3D6B57]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[#E2E6E1]">
            <div>
              <label className="block text-xs font-medium text-[#475569] mb-1.5">
                {rateMode === 'tiered' ? 'Bunga Fixed Promo (%/thn)' : 'Suku Bunga (%/thn)'}
              </label>
              <input
                type="number"
                step={0.25}
                min={0.5}
                max={20}
                value={interestRate}
                onChange={(e) => setInterestRate(Number(e.target.value))}
                className="w-full px-3 py-2 font-mono text-sm tabular-nums border border-[#E2E6E1] rounded-lg focus:outline-none focus:border-[#3D6B57]"
              />
            </div>

            {rateMode === 'tiered' && (
              <div>
                <label className="block text-xs font-medium text-[#475569] mb-1.5">
                  Masa Fixed (Tahun)
                </label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={fixedYears}
                  onChange={(e) => setFixedYears(Number(e.target.value))}
                  className="w-full px-3 py-2 font-mono text-sm tabular-nums border border-[#E2E6E1] rounded-lg focus:outline-none focus:border-[#3D6B57]"
                />
              </div>
            )}
          </div>

          {rateMode === 'tiered' && (
            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="font-medium text-[#475569]">Estimasi Bunga Floating</span>
                <span className="font-mono font-semibold tabular-nums text-[#B45309]">
                  {floatingRate.toFixed(2)}% / thn
                </span>
              </div>
              <input
                type="range"
                min={6}
                max={15}
                step={0.25}
                value={floatingRate}
                onChange={(e) => setFloatingRate(Number(e.target.value))}
                className="w-full accent-[#B45309]"
              />
            </div>
          )}

          {/* Upfront cash estimates */}
          <div className="pt-4 border-t border-[#E2E6E1] space-y-2 text-xs">
            <p className="font-semibold text-[#0F172A] mb-2">Estimasi Dana Awal Pembelian</p>
            <div className="flex justify-between text-[#475569]">
              <span>Uang Muka ({dpPercent}%)</span>
              <span className="font-mono tabular-nums">{formatIDR(result.dpAmount)}</span>
            </div>
            <div className="flex justify-between text-[#475569]">
              <span>BPHTB (est. 5% setelah NPOPTKP)</span>
              <span className="font-mono tabular-nums">{formatIDR(result.estimatedBphtb)}</span>
            </div>
            <div className="flex justify-between text-[#475569]">
              <span>Notaris, AJB & Balik Nama (est. 1,5%)</span>
              <span className="font-mono tabular-nums">{formatIDR(result.estimatedNotaryAndAjb)}</span>
            </div>
            <div className="flex justify-between text-[#475569]">
              <span>Provisi Bank (1%) & Asuransi (1,5%)</span>
              <span className="font-mono tabular-nums">
                {formatIDR(result.estimatedProvision + result.estimatedAdminInsurance)}
              </span>
            </div>
            <div className="flex justify-between pt-2 border-t border-[#E2E6E1] font-semibold text-[#0F172A]">
              <span>Total Estimasi Dana Awal</span>
              <span className="font-mono tabular-nums">{formatIDR(result.totalUpfrontCash)}</span>
            </div>
          </div>
        </div>

        {/* Result Column */}
        <div className="lg:col-span-7 space-y-6">
          {/* Primary Result Banner */}
          <div className="bg-white border border-[#E2E6E1] rounded-xl p-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pb-6 border-b border-[#E2E6E1]">
              <div>
                <p className="text-xs text-[#64748B]">
                  {rateMode === 'tiered'
                    ? `Cicilan Tahun 1–${fixedYears} (Fixed ${interestRate}%)`
                    : 'Estimasi Angsuran per Bulan'}
                </p>
                <p className="font-mono text-3xl font-bold tabular-nums text-[#0F172A] mt-1">
                  {formatIDR(result.monthlyInstallment)}
                </p>
                {rateMode === 'tiered' && (
                  <p className="text-xs text-[#B45309] mt-1.5 font-mono tabular-nums">
                    Setelah fixed: {formatIDR(result.floatingInstallment)} / bln ({floatingRate}%)
                  </p>
                )}
              </div>

              <div className="flex flex-col justify-between sm:items-end">
                <div className="sm:text-right">
                  <p className="text-xs text-[#64748B]">Minimal Penghasilan Ideal (DSR 35%)</p>
                  <p className="font-mono text-lg font-semibold tabular-nums text-[#3D6B57] mt-1">
                    {formatIDR(result.minMonthlyIncome)}
                  </p>
                </div>
                {activeLotForPrice && (
                  <button
                    type="button"
                    onClick={() => onProceedToBooking(activeLotForPrice, result.snapshot)}
                    disabled={activeLotForPrice.status !== 'available'}
                    className="mt-4 sm:mt-0 px-4 py-2 text-xs font-medium text-white bg-[#3D6B57] hover:bg-[#2F5444] disabled:bg-[#94A3B8] rounded-lg inline-flex items-center gap-1.5 transition-colors"
                  >
                    Ajukan Booking {activeLotForPrice.code}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-5">
              <div>
                <p className="text-xs text-[#64748B]">Plafon Pinjaman</p>
                <p className="font-mono text-sm font-semibold tabular-nums text-[#0F172A] mt-0.5">
                  {formatCompactIDR(result.loanPrincipal)}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#64748B]">Total Bunga</p>
                <p className="font-mono text-sm font-semibold tabular-nums text-[#B45309] mt-0.5">
                  {formatCompactIDR(result.totalInterest)}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#64748B]">Total Pengembalian</p>
                <p className="font-mono text-sm font-semibold tabular-nums text-[#0F172A] mt-0.5">
                  {formatCompactIDR(result.totalPayment)}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#64748B]">Porsi Pokok</p>
                <p className="font-mono text-sm font-semibold tabular-nums text-[#3D6B57] mt-0.5">
                  {principalShare}% / {100 - principalShare}%
                </p>
              </div>
            </div>
          </div>

          {/* Chart: Yearly Balance & Principal vs Interest */}
          <div className="bg-white border border-[#E2E6E1] rounded-xl p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-sm font-semibold text-[#0F172A]">
                  Proyeksi Sisa Pinjaman & Komposisi Tahunan
                </h2>
                <p className="text-xs text-[#64748B]">
                  Visualisasi penurunan pokok hutang selama {tenorYears} tahun
                </p>
              </div>
            </div>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={result.yearlySummary} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E6E1" />
                  <XAxis
                    dataKey="year"
                    tickFormatter={(v) => `Th ${v}`}
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    stroke="#CBD5CB"
                  />
                  <YAxis
                    tickFormatter={(v) => `${(Number(v) / 1_000_000_000).toFixed(1)}M`}
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    stroke="#CBD5CB"
                    width={46}
                  />
                  <Tooltip
                    formatter={(val) => formatIDR(Number(val))}
                    labelFormatter={(label) => `Tahun ke-${label}`}
                    contentStyle={{
                      fontSize: 12,
                      borderRadius: 8,
                      border: '1px solid #E2E6E1',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="endingBalance"
                    name="Sisa Pinjaman"
                    stroke="#3D6B57"
                    fill="#EAF1ED"
                    strokeWidth={2}
                  />
                  <Area
                    type="monotone"
                    dataKey="interestPaid"
                    name="Bunga Tahunan"
                    stroke="#B45309"
                    fill="#FEF3C7"
                    strokeWidth={1.5}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Amortization Schedule Table */}
          <div className="bg-white border border-[#E2E6E1] rounded-xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E6E1]">
              <div>
                <h2 className="text-sm font-semibold text-[#0F172A]">Jadwal Amortisasi</h2>
                <p className="text-xs text-[#64748B]">
                  {showFullSchedule
                    ? `Menampilkan seluruh ${result.schedule.length} bulan angsuran`
                    : 'Ringkasan 12 bulan pertama (klik untuk lihat seluruh tenor)'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowFullSchedule((s) => !s)}
                className="text-xs font-medium text-[#3D6B57] hover:underline"
              >
                {showFullSchedule ? 'Ringkas 12 bulan' : 'Lihat semua bulan'}
              </button>
            </div>
            <div className="overflow-x-auto max-h-96">
              <table className="w-full text-xs">
                <thead className="bg-[#F7F8F6] text-[#475569] sticky top-0">
                  <tr className="border-b border-[#E2E6E1]">
                    <th className="text-left px-4 py-2.5 font-medium">Bln</th>
                    <th className="text-left px-4 py-2.5 font-medium">Fase</th>
                    <th className="text-right px-4 py-2.5 font-medium">Bunga</th>
                    <th className="text-right px-4 py-2.5 font-medium">Pokok</th>
                    <th className="text-right px-4 py-2.5 font-medium">Angsuran</th>
                    <th className="text-right px-4 py-2.5 font-medium">Sisa</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E6E1] font-mono tabular-nums">
                  {(showFullSchedule ? result.schedule : result.schedule.slice(0, 12)).map((row) => (
                    <tr key={row.month} className="hover:bg-[#F7F8F6]">
                      <td className="px-4 py-2 text-[#0F172A]">{row.month}</td>
                      <td className="px-4 py-2 font-sans text-[#475569]">
                        {row.phase} ({row.ratePercent.toFixed(2)}%)
                      </td>
                      <td className="px-4 py-2 text-right text-[#B45309]">{formatCompactIDR(row.interest)}</td>
                      <td className="px-4 py-2 text-right text-[#0F172A]">{formatCompactIDR(row.principal)}</td>
                      <td className="px-4 py-2 text-right font-medium text-[#0F172A]">
                        {formatCompactIDR(row.installment)}
                      </td>
                      <td className="px-4 py-2 text-right text-[#64748B]">
                        {formatCompactIDR(row.remainingBalance)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {selectedLot && (
            <div className="text-xs text-[#64748B]">
              Simulasi ini mengacu pada harga{' '}
              <span className="font-medium text-[#0F172A]">Kavling {selectedLot.code}</span> (
              {houseTypes.find((h) => h.id === selectedLot.houseTypeId)?.name}). Angka bersifat estimasi indikatif dan
              dapat berbeda dengan persetujuan akhir bank penyalur KPR.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
