import { useEffect, useMemo, useState } from 'react';
import { Edit3, Home, Plus, Trash2, X } from 'lucide-react';
import type { Cluster, HouseType, Lot, Project } from '../types/domain';
import { formatIDR, sanitizeId } from '../lib/formatters';
import { SafeImage } from './SafeImage';
import { ImageFieldInput } from './ImageFieldInput';

interface HouseTypesTabProps {
  projects: Project[];
  clusters: Cluster[];
  houseTypes: HouseType[];
  lots: Lot[];
  projectFilter: string;
  onChangeProjectFilter: (projectId: string) => void;
  onSaveHouseType?: (houseType: Omit<HouseType, 'createdAt' | 'updatedAt'>) => Promise<HouseType>;
  onDeleteHouseType?: (houseTypeId: string) => Promise<void>;
}

interface HouseTypeFormState {
  id: string;
  projectId: string;
  name: string;
  code: string;
  buildingArea: number;
  landArea: number;
  bedrooms: number;
  bathrooms: number;
  floors: number;
  carport: number;
  electricityVa: number;
  basePrice: number;
  imageUrl: string;
  tagline: string;
  description: string;
  roofSpec: string;
  wallSpec: string;
  floorSpec: string;
}

function buildEmptyForm(defaultProjectId: string): HouseTypeFormState {
  return {
    id: '',
    projectId: defaultProjectId,
    name: '',
    code: '',
    buildingArea: 45,
    landArea: 90,
    bedrooms: 2,
    bathrooms: 1,
    floors: 1,
    carport: 1,
    electricityVa: 1300,
    basePrice: 850_000_000,
    imageUrl: '',
    tagline: '',
    description: '',
    roofSpec: '',
    wallSpec: '',
    floorSpec: '',
  };
}

export function HouseTypesTab({
  projects,
  clusters,
  houseTypes,
  lots,
  projectFilter,
  onChangeProjectFilter,
  onSaveHouseType,
  onDeleteHouseType,
}: HouseTypesTabProps) {
  const [clusterFilter, setClusterFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [showUnusedInCluster, setShowUnusedInCluster] = useState(true);

  const [formOpen, setFormOpen] = useState(false);
  const [formMode, setFormMode] = useState<'create' | 'edit'>('create');
  const [form, setForm] = useState<HouseTypeFormState>(() => buildEmptyForm(projects[0]?.id ?? ''));
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<HouseType | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  // Reset cluster filter whenever selected project no longer owns it
  useEffect(() => {
    if (clusterFilter === 'all') return;
    const cls = clusters.find((c) => c.id === clusterFilter);
    if (!cls || (projectFilter !== 'all' && cls.projectId !== projectFilter)) {
      setClusterFilter('all');
    }
  }, [projectFilter, clusterFilter, clusters]);

  const availableClusters = useMemo(
    () =>
      projectFilter === 'all'
        ? clusters
        : clusters.filter((c) => c.projectId === projectFilter),
    [clusters, projectFilter],
  );

  // Map houseTypeId -> total lots count & per-cluster lot count
  const usageStats = useMemo(() => {
    const totalByHt = new Map<string, number>();
    const clusterByHt = new Map<string, number>();
    const clusterNamesByHt = new Map<string, Set<string>>();
    const clusterMap = new Map(clusters.map((c) => [c.id, c.name]));

    for (const lot of lots) {
      totalByHt.set(lot.houseTypeId, (totalByHt.get(lot.houseTypeId) ?? 0) + 1);
      if (clusterFilter !== 'all' && lot.clusterId === clusterFilter) {
        clusterByHt.set(lot.houseTypeId, (clusterByHt.get(lot.houseTypeId) ?? 0) + 1);
      }
      const cname = clusterMap.get(lot.clusterId);
      if (cname) {
        const set = clusterNamesByHt.get(lot.houseTypeId) ?? new Set<string>();
        set.add(cname);
        clusterNamesByHt.set(lot.houseTypeId, set);
      }
    }
    return { totalByHt, clusterByHt, clusterNamesByHt };
  }, [lots, clusters, clusterFilter]);

  const selectedClusterObj = useMemo(
    () => (clusterFilter === 'all' ? null : clusters.find((c) => c.id === clusterFilter) ?? null),
    [clusters, clusterFilter],
  );

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return houseTypes.filter((ht) => {
      if (projectFilter !== 'all' && ht.projectId !== projectFilter) return false;
      if (selectedClusterObj) {
        const usedInCluster = (usageStats.clusterByHt.get(ht.id) ?? 0) > 0;
        if (!usedInCluster) {
          if (!showUnusedInCluster) return false;
          if (ht.projectId !== selectedClusterObj.projectId) return false;
        }
      }
      if (q) {
        const haystack = `${ht.name} ${ht.code} ${ht.tagline ?? ''}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [houseTypes, projectFilter, selectedClusterObj, showUnusedInCluster, search, usageStats]);

  const projectMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

  const openCreateModal = () => {
    const defaultProj =
      projectFilter !== 'all'
        ? projectFilter
        : selectedClusterObj?.projectId ?? projects[0]?.id ?? '';
    setForm(buildEmptyForm(defaultProj));
    setFormMode('create');
    setFormError('');
    setFormOpen(true);
  };

  const openEditModal = (ht: HouseType) => {
    setForm({
      id: ht.id,
      projectId: ht.projectId,
      name: ht.name,
      code: ht.code,
      buildingArea: ht.buildingArea,
      landArea: ht.landArea,
      bedrooms: ht.bedrooms,
      bathrooms: ht.bathrooms,
      floors: ht.floors ?? 1,
      carport: ht.carport ?? 1,
      electricityVa: ht.electricityVa ?? 1300,
      basePrice: ht.basePrice,
      imageUrl: ht.imageUrl ?? '',
      tagline: ht.tagline ?? '',
      description: ht.description ?? '',
      roofSpec: ht.roofSpec ?? '',
      wallSpec: ht.wallSpec ?? '',
      floorSpec: ht.floorSpec ?? '',
    });
    setFormMode('edit');
    setFormError('');
    setFormOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveHouseType) return;
    const name = form.name.trim();
    const code = form.code.trim().toUpperCase();
    if (!form.projectId) {
      setFormError('Pilih pengembang terlebih dahulu.');
      return;
    }
    if (!name || !code) {
      setFormError('Nama dan kode tipe rumah wajib diisi.');
      return;
    }
    setSaving(true);
    setFormError('');
    try {
      const id =
        formMode === 'edit'
          ? form.id
          : sanitizeId(`ht-${form.projectId}-${code}-${Date.now().toString().slice(-4)}`);
      await onSaveHouseType({
        id,
        projectId: form.projectId,
        name,
        code,
        buildingArea: Math.max(10, Number(form.buildingArea) || 45),
        landArea: Math.max(10, Number(form.landArea) || 90),
        bedrooms: Math.max(0, Number(form.bedrooms) || 0),
        bathrooms: Math.max(0, Number(form.bathrooms) || 0),
        floors: Math.max(1, Number(form.floors) || 1),
        carport: Math.max(0, Number(form.carport) || 0),
        electricityVa: Math.max(450, Number(form.electricityVa) || 1300),
        basePrice: Math.max(50_000_000, Number(form.basePrice) || 500_000_000),
        imageUrl: form.imageUrl.trim() || undefined,
        tagline: form.tagline.trim() || undefined,
        description: form.description.trim() || undefined,
        roofSpec: form.roofSpec.trim() || undefined,
        wallSpec: form.wallSpec.trim() || undefined,
        floorSpec: form.floorSpec.trim() || undefined,
      });
      setFormOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan tipe rumah.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !onDeleteHouseType) return;
    setDeleting(true);
    setDeleteError('');
    try {
      await onDeleteHouseType(deleteTarget.id);
      setDeleteTarget(null);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Gagal menghapus tipe rumah.');
    } finally {
      setDeleting(false);
    }
  };

  const deleteTargetUsage = deleteTarget ? usageStats.totalByHt.get(deleteTarget.id) ?? 0 : 0;

  return (
    <div className="space-y-4">
      {/* Header & Filter Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={projectFilter}
            onChange={(e) => onChangeProjectFilter(e.target.value)}
            aria-label="Filter pengembang tipe rumah"
            className="px-3 py-2 text-xs font-medium bg-white border border-[#E2E6E1] rounded-lg text-[#0F172A]"
          >
            <option value="all">Semua Pengembang ({projects.length})</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <select
            value={clusterFilter}
            onChange={(e) => setClusterFilter(e.target.value)}
            aria-label="Filter lokasi proyek tipe rumah"
            className="px-3 py-2 text-xs font-medium bg-white border border-[#E2E6E1] rounded-lg text-[#0F172A]"
          >
            <option value="all">Semua Lokasi Proyek ({availableClusters.length})</option>
            {availableClusters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.code})
              </option>
            ))}
          </select>

          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama atau kode tipe..."
            className="px-3 py-2 text-xs bg-white border border-[#E2E6E1] rounded-lg w-52 focus:outline-none focus:border-[#3D6B57]"
          />

          {selectedClusterObj && (
            <label className="inline-flex items-center gap-1.5 text-xs text-[#475569] pl-1 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showUnusedInCluster}
                onChange={(e) => setShowUnusedInCluster(e.target.checked)}
                className="accent-[#3D6B57]"
              />
              Sertakan tipe lain di pengembang ini
            </label>
          )}
        </div>

        {onSaveHouseType && (
          <button
            type="button"
            onClick={openCreateModal}
            className="px-3.5 py-2 text-xs font-medium text-white bg-[#3D6B57] hover:bg-[#2F5444] rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 self-start lg:self-auto"
          >
            <Plus className="w-3.5 h-3.5" />
            Tambah Tipe Rumah
          </button>
        )}
      </div>

      {/* Table */}
      <div className="bg-white border border-[#E2E6E1] rounded-xl overflow-hidden">
        {filteredRows.length === 0 ? (
          <div className="px-6 py-14 text-center space-y-3">
            <Home className="w-7 h-7 text-[#94A3B8] mx-auto" strokeWidth={1.6} />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-[#0F172A]">
                Belum ada tipe rumah pada filter ini
              </p>
              <p className="text-xs text-[#64748B]">
                Tambahkan tipe rumah terlebih dahulu agar langsung tersedia saat menyimpan gambar kavling baru.
              </p>
            </div>
            {onSaveHouseType && (
              <button
                type="button"
                onClick={openCreateModal}
                className="px-4 py-2 text-xs font-medium text-white bg-[#3D6B57] hover:bg-[#2F5444] rounded-lg inline-flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                Tambah Tipe Rumah
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#F7F8F6] text-[#475569] border-b border-[#E2E6E1]">
                <tr>
                  <th className="text-left px-4 py-3 font-medium">Kode & Nama Tipe</th>
                  <th className="text-left px-4 py-3 font-medium">Pengembang</th>
                  <th className="text-right px-4 py-3 font-medium">LB / LT</th>
                  <th className="text-left px-4 py-3 font-medium">Spesifikasi</th>
                  <th className="text-right px-4 py-3 font-medium">Harga Dasar</th>
                  <th className="text-right px-4 py-3 font-medium">
                    {selectedClusterObj ? `Unit (${selectedClusterObj.code})` : 'Unit Kavling'}
                  </th>
                  {(onSaveHouseType || onDeleteHouseType) && (
                    <th className="text-right px-4 py-3 font-medium">Aksi</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E6E1]">
                {filteredRows.map((ht) => {
                  const proj = projectMap.get(ht.projectId);
                  const totalUnits = usageStats.totalByHt.get(ht.id) ?? 0;
                  const clusterUnits = usageStats.clusterByHt.get(ht.id) ?? 0;
                  const clusterNames = Array.from(usageStats.clusterNamesByHt.get(ht.id) ?? []);
                  return (
                    <tr key={ht.id} className="hover:bg-[#F7F8F6]">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <div className="w-16 h-12 rounded-md overflow-hidden border border-[#E2E6E1] bg-[#F7F8F6] shrink-0">
                            <SafeImage
                              src={ht.imageUrl}
                              alt={ht.name}
                              className="w-full h-full object-cover"
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-[11px] font-semibold text-[#3D6B57]">
                                {ht.code}
                              </span>
                              <span className="font-semibold text-[#0F172A] truncate">{ht.name}</span>
                            </div>
                            {ht.tagline && (
                              <div className="text-[11px] text-[#64748B] mt-0.5 truncate max-w-xs">
                                {ht.tagline}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-[#0F172A]">{proj?.name ?? ht.projectId}</div>
                        <div className="text-[11px] text-[#64748B] truncate max-w-[180px]">
                          {clusterNames.length > 0 ? clusterNames.join(' · ') : 'Belum dipakai lokasi proyek'}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-[#0F172A] whitespace-nowrap">
                        {ht.buildingArea} / {ht.landArea} m²
                      </td>
                      <td className="px-4 py-3 text-[#475569] whitespace-nowrap">
                        {ht.bedrooms} KT · {ht.bathrooms} KM · {ht.floors ?? 1} Lt · {ht.electricityVa ?? 1300} VA
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-medium text-[#0F172A] whitespace-nowrap">
                        {formatIDR(ht.basePrice)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {selectedClusterObj ? (
                          <span className="text-[#0F172A]">
                            {clusterUnits}
                            <span className="text-[#64748B]"> / {totalUnits}</span>
                          </span>
                        ) : (
                          <span className="text-[#0F172A]">{totalUnits}</span>
                        )}
                      </td>
                      {(onSaveHouseType || onDeleteHouseType) && (
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1">
                            {onSaveHouseType && (
                              <button
                                type="button"
                                onClick={() => openEditModal(ht)}
                                className="p-1.5 text-[#475569] hover:text-[#0F172A] hover:bg-[#EAF1ED] rounded"
                                title={`Edit ${ht.name}`}
                                aria-label={`Edit tipe rumah ${ht.name}`}
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {onDeleteHouseType && (
                              <button
                                type="button"
                                onClick={() => {
                                  setDeleteError('');
                                  setDeleteTarget(ht);
                                }}
                                className="p-1.5 text-[#64748B] hover:text-red-700 hover:bg-red-50 rounded"
                                title={`Hapus ${ht.name}`}
                                aria-label={`Hapus tipe rumah ${ht.name}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Modal */}
      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4">
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white border border-[#E2E6E1] rounded-xl"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E6E1]">
              <h2 className="text-base font-semibold text-[#0F172A]">
                {formMode === 'edit' ? 'Edit Tipe Rumah' : 'Tambah Tipe Rumah Baru'}
              </h2>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="p-1.5 text-[#64748B] hover:text-[#0F172A]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <div>
                <label className="block font-medium text-[#475569] mb-1">Pengembang</label>
                <select
                  required
                  value={form.projectId}
                  onChange={(e) => setForm((f) => ({ ...f, projectId: e.target.value }))}
                  className="w-full px-3 py-2 border border-[#E2E6E1] rounded-lg bg-white"
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.city})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-medium text-[#475569] mb-1">Nama Tipe Rumah</label>
                  <input
                    required
                    value={form.name}
                    onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder="Contoh: Tipe 45/90 Botanica"
                    className="w-full px-3 py-2 border border-[#E2E6E1] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#475569] mb-1">Kode</label>
                  <input
                    required
                    value={form.code}
                    onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
                    placeholder="T45"
                    className="w-full px-3 py-2 border border-[#E2E6E1] rounded-lg font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block font-medium text-[#475569] mb-1">Luas Bangunan (m²)</label>
                  <input
                    type="number"
                    min={10}
                    required
                    value={form.buildingArea}
                    onChange={(e) => setForm((f) => ({ ...f, buildingArea: Number(e.target.value) }))}
                    className="w-full px-3 py-2 border border-[#E2E6E1] rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#475569] mb-1">Luas Tanah (m²)</label>
                  <input
                    type="number"
                    min={10}
                    required
                    value={form.landArea}
                    onChange={(e) => setForm((f) => ({ ...f, landArea: Number(e.target.value) }))}
                    className="w-full px-3 py-2 border border-[#E2E6E1] rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#475569] mb-1">Kamar Tidur</label>
                  <input
                    type="number"
                    min={0}
                    value={form.bedrooms}
                    onChange={(e) => setForm((f) => ({ ...f, bedrooms: Number(e.target.value) }))}
                    className="w-full px-3 py-2 border border-[#E2E6E1] rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#475569] mb-1">Kamar Mandi</label>
                  <input
                    type="number"
                    min={0}
                    value={form.bathrooms}
                    onChange={(e) => setForm((f) => ({ ...f, bathrooms: Number(e.target.value) }))}
                    className="w-full px-3 py-2 border border-[#E2E6E1] rounded-lg font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block font-medium text-[#475569] mb-1">Jumlah Lantai</label>
                  <input
                    type="number"
                    min={1}
                    max={5}
                    value={form.floors}
                    onChange={(e) => setForm((f) => ({ ...f, floors: Number(e.target.value) }))}
                    className="w-full px-3 py-2 border border-[#E2E6E1] rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#475569] mb-1">Carport</label>
                  <input
                    type="number"
                    min={0}
                    value={form.carport}
                    onChange={(e) => setForm((f) => ({ ...f, carport: Number(e.target.value) }))}
                    className="w-full px-3 py-2 border border-[#E2E6E1] rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#475569] mb-1">Listrik (VA)</label>
                  <input
                    type="number"
                    min={450}
                    step={100}
                    value={form.electricityVa}
                    onChange={(e) => setForm((f) => ({ ...f, electricityVa: Number(e.target.value) }))}
                    className="w-full px-3 py-2 border border-[#E2E6E1] rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#475569] mb-1">Harga Dasar (Rp)</label>
                  <input
                    type="number"
                    min={50_000_000}
                    step={5_000_000}
                    required
                    value={form.basePrice}
                    onChange={(e) => setForm((f) => ({ ...f, basePrice: Number(e.target.value) }))}
                    className="w-full px-3 py-2 border border-[#E2E6E1] rounded-lg font-mono"
                  />
                </div>
              </div>

              <ImageFieldInput
                label="Foto Tipe Rumah"
                value={form.imageUrl}
                onChange={(nextUrl) => setForm((f) => ({ ...f, imageUrl: nextUrl }))}
                aspectClass="aspect-[4/3]"
                placeholder="https://contoh.id/foto-tipe-rumah.jpg"
              />

              <div>
                <label className="block font-medium text-[#475569] mb-1">Tagline Singkat</label>
                <input
                  value={form.tagline}
                  onChange={(e) => setForm((f) => ({ ...f, tagline: e.target.value }))}
                  placeholder="Contoh: Hunian tropis fungsional untuk keluarga muda"
                  className="w-full px-3 py-2 border border-[#E2E6E1] rounded-lg"
                />
              </div>

              <div>
                <label className="block font-medium text-[#475569] mb-1">Deskripsi Brosur</label>
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  placeholder="Keterangan tata ruang dan keunggulan unit..."
                  className="w-full px-3 py-2 border border-[#E2E6E1] rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-[#475569] mb-1">Spesifikasi Atap</label>
                  <input
                    value={form.roofSpec}
                    onChange={(e) => setForm((f) => ({ ...f, roofSpec: e.target.value }))}
                    placeholder="Baja ringan & genteng beton"
                    className="w-full px-3 py-2 border border-[#E2E6E1] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#475569] mb-1">Spesifikasi Dinding</label>
                  <input
                    value={form.wallSpec}
                    onChange={(e) => setForm((f) => ({ ...f, wallSpec: e.target.value }))}
                    placeholder="Bata ringan plester aci"
                    className="w-full px-3 py-2 border border-[#E2E6E1] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#475569] mb-1">Spesifikasi Lantai</label>
                  <input
                    value={form.floorSpec}
                    onChange={(e) => setForm((f) => ({ ...f, floorSpec: e.target.value }))}
                    placeholder="Homogeneous tile 60×60"
                    className="w-full px-3 py-2 border border-[#E2E6E1] rounded-lg"
                  />
                </div>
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
                onClick={() => setFormOpen(false)}
                className="px-4 py-2 text-xs font-medium text-[#475569]"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-medium text-white bg-[#3D6B57] hover:bg-[#2F5444] rounded-lg disabled:opacity-60"
              >
                {saving ? 'Menyimpan...' : formMode === 'edit' ? 'Simpan Perubahan' : 'Simpan Tipe Rumah'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4">
          <div className="w-full max-w-md bg-white border border-[#E2E6E1] rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E2E6E1] flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#0F172A]">Hapus Tipe Rumah</h2>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="p-1 text-[#64748B] hover:text-[#0F172A]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-3 text-xs text-[#475569]">
              <p>
                Apakah Anda yakin ingin menghapus tipe rumah{' '}
                <strong className="text-[#0F172A]">
                  {deleteTarget.name} ({deleteTarget.code})
                </strong>
                ?
              </p>
              {deleteTargetUsage > 0 && (
                <p className="text-amber-900 bg-amber-50 border border-amber-200 rounded-md px-3 py-2 leading-relaxed">
                  Tipe rumah ini masih digunakan oleh{' '}
                  <strong className="font-mono">{deleteTargetUsage}</strong> kavling. Ubah tipe
                  rumah pada kavling terkait terlebih dahulu sebelum menghapus.
                </p>
              )}
              {deleteError && (
                <p className="text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
                  {deleteError}
                </p>
              )}
            </div>
            <div className="px-6 py-3.5 border-t border-[#E2E6E1] bg-[#F7F8F6] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-xs font-medium text-[#475569]"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deleting || deleteTargetUsage > 0}
                onClick={() => void handleConfirmDelete()}
                className="px-4 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 rounded-lg disabled:opacity-45"
              >
                {deleting ? 'Menghapus...' : 'Hapus Tipe'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
