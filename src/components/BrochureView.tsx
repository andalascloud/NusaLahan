import { useMemo } from 'react';
import {
  Building2,
  Calculator,
  Clock,
  ExternalLink,
  Mail,
  Map,
  MapPin,
  MessageCircle,
  Phone,
  Printer,
} from 'lucide-react';
import type { Cluster, HouseType, Lot, Project } from '../types/domain';
import { formatCompactIDR, formatIDR } from '../lib/formatters';
import {
  buildSafeMailtoUrl,
  buildSafeTelUrl,
  buildSafeWebsiteUrl,
  buildWhatsappUrl,
  hasValidCoordinates,
} from '../lib/safeLinks';
import { IMG_INTERIOR } from '../data/catalogSeed';
import { SafeImage } from './SafeImage';

interface BrochureViewProps {
  projects: Project[];
  clusters: Cluster[];
  houseTypes: HouseType[];
  lots: Lot[];
  activeProjectId: string;
  onChangeProject: (projectId: string) => void;
  onExploreOnMap: (projectId: string, lotId?: string) => void;
  onSimulateKpr: (lot: Lot) => void;
}

export function BrochureView({
  projects,
  clusters,
  houseTypes,
  lots,
  activeProjectId,
  onChangeProject,
  onExploreOnMap,
  onSimulateKpr,
}: BrochureViewProps) {
  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) ?? projects[0],
    [projects, activeProjectId],
  );

  const projectClusters = useMemo(
    () => clusters.filter((c) => c.projectId === activeProject?.id),
    [clusters, activeProject],
  );

  const projectTypes = useMemo(
    () => houseTypes.filter((h) => h.projectId === activeProject?.id),
    [houseTypes, activeProject],
  );

  const projectLots = useMemo(
    () => lots.filter((l) => l.projectId === activeProject?.id),
    [lots, activeProject],
  );

  if (!activeProject) return null;

  const availableCount = projectLots.filter((l) => l.status === 'available').length;
  const startingPrice = projectLots.length
    ? Math.min(...projectLots.map((l) => l.price))
    : projectTypes[0]?.basePrice ?? 0;

  const waUrl = buildWhatsappUrl(activeProject.whatsapp, activeProject.name);
  const telUrl = buildSafeTelUrl(activeProject.phone);
  const mailUrl = buildSafeMailtoUrl(activeProject.email);
  const webUrl = buildSafeWebsiteUrl(activeProject.website);
  const hasContactDetails = Boolean(
    activeProject.contactPerson ||
      activeProject.whatsapp ||
      activeProject.phone ||
      activeProject.email ||
      activeProject.website ||
      activeProject.officeHours ||
      activeProject.address,
  );

  return (
    <div className="max-w-7xl mx-auto px-4 lg:px-8 py-8 space-y-12">
      {/* Project Switcher & Print Controls */}
      <div className="no-print flex flex-wrap items-center justify-between gap-4 border-b border-[#E2E6E1] pb-4">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F0F3F0] rounded-lg">
          {projects.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => onChangeProject(p.id)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                p.id === activeProject.id
                  ? 'bg-white text-[#0F172A] shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              {p.name}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => window.print()}
          className="px-3.5 py-2 text-xs font-medium text-[#0F172A] bg-white border border-[#E2E6E1] hover:border-[#3D6B57] rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <Printer className="w-3.5 h-3.5" />
          Cetak Brosur PDF
        </button>
      </div>

      {/* Editorial Hero Split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        <div className="lg:col-span-5 flex flex-col justify-between py-2 space-y-6">
          <div>
            <p className="text-xs font-medium text-[#3D6B57]">
              Brosur Digital · {activeProject.city}
            </p>
            <h1 className="mt-2 text-3xl sm:text-4xl font-bold tracking-tight text-[#0F172A] leading-tight [text-wrap:balance]">
              {activeProject.name}
            </h1>
            <p className="mt-4 text-sm sm:text-base text-[#475569] leading-relaxed">
              {activeProject.description}
            </p>
            {activeProject.address && (
              <p className="mt-3 text-xs text-[#64748B]">{activeProject.address}</p>
            )}
          </div>

          {activeProject.highlights && activeProject.highlights.length > 0 && (
            <ul className="space-y-2 border-t border-[#E2E6E1] pt-5 text-sm text-[#0F172A]">
              {activeProject.highlights.map((item, idx) => (
                <li key={item} className="flex items-start gap-2.5">
                  <span className="font-mono text-xs text-[#3D6B57] mt-0.5 tabular-nums">
                    0{idx + 1}.
                  </span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          )}

          <div className="no-print flex flex-wrap gap-3 pt-2">
            <button
              type="button"
              onClick={() => onExploreOnMap(activeProject.id)}
              className="px-5 py-2.5 text-sm font-medium text-white bg-[#3D6B57] hover:bg-[#2F5444] rounded-lg inline-flex items-center gap-2 transition-colors"
            >
              <Map className="w-4 h-4" />
              Lihat Siteplan & Kavling
            </button>
          </div>
        </div>

        <div className="lg:col-span-7 overflow-hidden rounded-xl border border-[#E2E6E1] min-h-[320px]">
          <SafeImage
            src={activeProject.heroImage}
            alt={`Masterplan ${activeProject.name}`}
            className="w-full h-full object-cover min-h-[320px]"
          />
        </div>
      </section>

      {/* Full-width 4-column summary strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#E2E6E1] bg-white border border-[#E2E6E1] rounded-xl">
        <div className="p-5">
          <p className="text-xs text-[#64748B]">Harga Mulai Dari</p>
          <p className="font-mono text-lg sm:text-xl font-bold tabular-nums text-[#0F172A] mt-1">
            {formatCompactIDR(startingPrice)}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-[#64748B]">Unit Tersedia</p>
          <p className="font-mono text-lg sm:text-xl font-bold tabular-nums text-[#3D6B57] mt-1">
            {availableCount} / {projectLots.length}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-[#64748B]">Jumlah Lokasi Proyek</p>
          <p className="font-mono text-lg sm:text-xl font-bold tabular-nums text-[#0F172A] mt-1">
            {projectClusters.length} Lokasi
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-[#64748B]">Pilihan Tipe Rumah</p>
          <p className="font-mono text-lg sm:text-xl font-bold tabular-nums text-[#0F172A] mt-1">
            {projectTypes.length} Model
          </p>
        </div>
      </section>

      {/* House Types Showcase */}
      <section className="space-y-6">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-[#0F172A]">Koleksi Tipe Hunian</h2>
          <p className="text-sm text-[#475569] mt-1">
            Bandingkan spesifikasi bangunan, dimensi lahan, serta material finishing pada setiap tipe.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {projectTypes.map((ht) => {
            const matchingLots = projectLots.filter((l) => l.houseTypeId === ht.id);
            const firstAvailable = matchingLots.find((l) => l.status === 'available') ?? matchingLots[0];
            const availMatching = matchingLots.filter((l) => l.status === 'available').length;
            return (
              <article
                key={ht.id}
                className="flex flex-col bg-white border border-[#E2E6E1] rounded-xl overflow-hidden"
              >
                <div className="h-52 overflow-hidden">
                  <SafeImage
                    src={ht.imageUrl}
                    alt={`Tipe ${ht.name}`}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                  <div>
                    <p className="text-xs text-[#64748B]">
                      {ht.code} · {ht.floors ?? 1} Lantai · {availMatching} unit tersedia
                    </p>
                    <h3 className="text-lg font-bold text-[#0F172A] mt-1">{ht.name}</h3>
                    <p className="font-mono text-base font-semibold tabular-nums text-[#3D6B57] mt-1">
                      Mulai {formatIDR(ht.basePrice)}
                    </p>
                    <p className="text-xs text-[#475569] mt-2 leading-relaxed">{ht.description}</p>
                  </div>

                  <div className="space-y-3">
                    <div className="grid grid-cols-4 gap-2 py-3 border-y border-[#E2E6E1] text-center">
                      <div>
                        <p className="font-mono text-sm font-semibold text-[#0F172A]">{ht.bedrooms}</p>
                        <p className="text-[11px] text-[#64748B]">KT</p>
                      </div>
                      <div>
                        <p className="font-mono text-sm font-semibold text-[#0F172A]">{ht.bathrooms}</p>
                        <p className="text-[11px] text-[#64748B]">KM</p>
                      </div>
                      <div>
                        <p className="font-mono text-sm font-semibold text-[#0F172A]">{ht.carport ?? 1}</p>
                        <p className="text-[11px] text-[#64748B]">Carport</p>
                      </div>
                      <div>
                        <p className="font-mono text-sm font-semibold text-[#0F172A]">{ht.electricityVa ?? 2200}</p>
                        <p className="text-[11px] text-[#64748B]">VA</p>
                      </div>
                    </div>

                    <div className="text-[11px] text-[#475569] space-y-1">
                      {ht.roofSpec && <p><span className="font-medium text-[#0F172A]">Atap:</span> {ht.roofSpec}</p>}
                      {ht.wallSpec && <p><span className="font-medium text-[#0F172A]">Dinding:</span> {ht.wallSpec}</p>}
                      {ht.floorSpec && <p><span className="font-medium text-[#0F172A]">Lantai:</span> {ht.floorSpec}</p>}
                    </div>

                    {firstAvailable && (
                      <div className="no-print grid grid-cols-2 gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => onExploreOnMap(activeProject.id, firstAvailable.id)}
                          className="py-2 px-3 text-xs font-medium text-[#0F172A] border border-[#E2E6E1] hover:border-[#3D6B57] rounded-lg transition-colors"
                        >
                          Lihat di Peta
                        </button>
                        <button
                          type="button"
                          onClick={() => onSimulateKpr(firstAvailable)}
                          className="py-2 px-3 text-xs font-medium text-white bg-[#3D6B57] hover:bg-[#2F5444] rounded-lg inline-flex items-center justify-center gap-1 transition-colors"
                        >
                          <Calculator className="w-3.5 h-3.5" />
                          Simulasi KPR
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Interior Editorial Rest Band */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch bg-white border border-[#E2E6E1] rounded-xl overflow-hidden">
        <div className="lg:col-span-7 min-h-[280px]">
          <SafeImage
            src={IMG_INTERIOR}
            alt="Interior ruang tamu dengan bukaan taman"
            className="w-full h-full object-cover min-h-[280px]"
          />
        </div>
        <div className="lg:col-span-5 p-8 flex flex-col justify-center space-y-4">
          <p className="text-xs font-medium text-[#3D6B57]">Arsitektur & Tata Cahaya</p>
          <h3 className="text-2xl font-bold tracking-tight text-[#0F172A] [text-wrap:balance]">
            Ruang keluarga terbuka yang menyatu dengan taman tropis.
          </h3>
          <p className="text-sm text-[#475569] leading-relaxed">
            Setiap denah unit memprioritaskan bukaan jendela setinggi plafon, ventilasi silang alami, serta pemilihan
            material bernada netral agar nyaman dihuni dan efisien dalam perawatan jangka panjang.
          </p>
          <div className="pt-2 text-xs text-[#64748B] space-y-1 border-t border-[#E2E6E1]">
            <p>Legalitas: SHM & PBG lengkap per kavling</p>
            <p>Bank Rekanan KPR: Mandiri · BCA · BNI · BRI · BSI</p>
          </div>
        </div>
      </section>

      {/* Developer Contact Section (interactive & print-friendly) */}
      <section className="bg-white border border-[#E2E6E1] rounded-xl p-6 sm:p-8 space-y-6">
        <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4 border-b border-[#E2E6E1] pb-5">
          <div>
            <p className="text-xs font-medium text-[#3D6B57] inline-flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5" />
              Kontak Pengembang
            </p>
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[#0F172A] mt-1">
              {activeProject.name}
            </h2>
            {activeProject.contactPerson && (
              <p className="text-sm text-[#475569] mt-1">
                Narahubung: <span className="font-medium text-[#0F172A]">{activeProject.contactPerson}</span>
              </p>
            )}
          </div>

          {(waUrl || telUrl || mailUrl || webUrl) && (
            <div className="no-print flex flex-wrap items-center gap-2 shrink-0">
              {waUrl && (
                <a
                  href={waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2 text-xs font-medium text-white bg-[#3D6B57] hover:bg-[#2F5444] rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                >
                  <MessageCircle className="w-4 h-4" />
                  Chat WhatsApp
                </a>
              )}
              {telUrl && (
                <a
                  href={telUrl}
                  className="px-3.5 py-2 text-xs font-medium text-[#0F172A] bg-white border border-[#E2E6E1] hover:border-[#3D6B57] rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                >
                  <Phone className="w-3.5 h-3.5 text-[#3D6B57]" />
                  Telepon
                </a>
              )}
              {mailUrl && (
                <a
                  href={mailUrl}
                  className="px-3.5 py-2 text-xs font-medium text-[#0F172A] bg-white border border-[#E2E6E1] hover:border-[#3D6B57] rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                >
                  <Mail className="w-3.5 h-3.5 text-[#3D6B57]" />
                  Email
                </a>
              )}
              {webUrl && (
                <a
                  href={webUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-2 text-xs font-medium text-[#0F172A] bg-white border border-[#E2E6E1] hover:border-[#3D6B57] rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-[#3D6B57]" />
                  Website
                </a>
              )}
            </div>
          )}
        </div>

        {hasContactDetails ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 text-xs">
            {(activeProject.address || hasValidCoordinates(activeProject.centerLat, activeProject.centerLng)) && (
              <div className="space-y-1">
                <p className="font-medium text-[#64748B] inline-flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-[#3D6B57]" />
                  Alamat Kantor Pemasaran
                </p>
                {activeProject.address && (
                  <p className="text-sm text-[#0F172A] leading-relaxed">{activeProject.address}</p>
                )}
                {activeProject.city && (
                  <p className="text-[#475569]">{activeProject.city}</p>
                )}
                {hasValidCoordinates(activeProject.centerLat, activeProject.centerLng) && (
                  <p className="font-mono text-[11px] text-[#64748B] tabular-nums">
                    {activeProject.centerLat.toFixed(6)}, {activeProject.centerLng.toFixed(6)}
                  </p>
                )}
              </div>
            )}

            {(activeProject.whatsapp || activeProject.phone) && (
              <div className="space-y-1.5">
                <p className="font-medium text-[#64748B] inline-flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5 text-[#3D6B57]" />
                  WhatsApp & Telepon
                </p>
                {activeProject.whatsapp && (
                  <p className="text-sm text-[#0F172A]">
                    <span className="text-[#64748B] text-xs">WhatsApp: </span>
                    <span className="font-mono tabular-nums">{activeProject.whatsapp}</span>
                  </p>
                )}
                {activeProject.phone && (
                  <p className="text-sm text-[#0F172A]">
                    <span className="text-[#64748B] text-xs">Telepon: </span>
                    <span className="font-mono tabular-nums">{activeProject.phone}</span>
                  </p>
                )}
              </div>
            )}

            {(activeProject.email || activeProject.website || activeProject.officeHours) && (
              <div className="space-y-1.5">
                <p className="font-medium text-[#64748B] inline-flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[#3D6B57]" />
                  Kanal Digital & Jam Operasional
                </p>
                {activeProject.email && (
                  <p className="text-sm text-[#0F172A] break-all">{activeProject.email}</p>
                )}
                {activeProject.website && (
                  <p className="text-sm text-[#0F172A] break-all">{activeProject.website}</p>
                )}
                {activeProject.officeHours && (
                  <p className="text-[#475569]">{activeProject.officeHours}</p>
                )}
              </div>
            )}
          </div>
        ) : (
          <p className="text-xs text-[#64748B]">
            Informasi kontak pengembang belum dilengkapi.
          </p>
        )}
      </section>
    </div>
  );
}
