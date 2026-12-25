import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Building2,
  Database,
  Download,
  Edit3,
  ExternalLink,
  LocateFixed,
  MapPin,
  Plus,
  Printer,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Booking,
  Cluster,
  CustomLayer,
  Developer,
  FinancialTransaction,
  HouseType,
  Lot,
  LotOrientation,
  LotStatus,
  Project,
  SitePage,
  SitePageSlug,
  TransactionStatus,
  TransactionType,
  UserProfile,
  UserRole,
} from '../types/domain';
import {
  buildSafeMailtoUrl,
  buildSafeTelUrl,
  buildSafeWebsiteUrl,
  buildWhatsappUrl,
  hasValidCoordinates,
} from '../lib/safeLinks';
import { AdminMapEditorTab } from './AdminMapEditorTab';
import { AdminSitePagesTab } from './AdminSitePagesTab';
import { AdminUsersTab } from './AdminUsersTab';
import { HouseTypesTab } from './HouseTypesTab';
import { PolygonVertexEditor } from './PolygonVertexEditor';
import { SafeImage } from './SafeImage';
import { ImageFieldInput } from './ImageFieldInput';
import { BASELINE_MONTHLY_REVENUE } from '../data/catalogSeed';
import {
  downloadCsv,
  formatCompactIDR,
  formatIDR,
  getCentroid,
  LOT_STATUS_META,
  polygonAreaSqm,
  sanitizeId,
  TX_STATUS_LABEL,
  TX_TYPE_LABEL,
} from '../lib/formatters';

type AdminTab = 'analytics' | 'map_editor' | 'house_types' | 'inventory' | 'finance' | 'projects' | 'users' | 'site_pages';

interface AdminDashboardViewProps {
  userProfile: UserProfile | null;
  developers?: Developer[];
  projects: Project[];
  clusters: Cluster[];
  houseTypes: HouseType[];
  lots: Lot[];
  customLayers: CustomLayer[];
  activeProjectId: string;
  onChangeActiveProject: (projectId: string) => void;
  bookings: Booking[];
  transactions: FinancialTransaction[];
  allUsers: UserProfile[];
  isPersisted: boolean;
  onRequireLogin: () => Promise<void>;
  onSeedDatabase: () => Promise<void>;
  onSaveLot: (lot: Omit<Lot, 'createdAt' | 'updatedAt'>) => Promise<void>;
  onDeleteLot: (lotId: string) => Promise<void>;
  onSaveDeveloper?: (developer: Omit<Developer, 'createdAt' | 'updatedAt'>) => Promise<Developer>;
  onDeleteDeveloper?: (developerId: string, confirmName: string) => Promise<void>;
  onFocusDeveloperOnMap?: (developerId: string) => void;
  onSaveProject: (project: Omit<Project, 'createdAt' | 'updatedAt'>) => Promise<void>;
  onDeleteProject?: (projectId: string, confirmName: string) => Promise<void>;
  onSaveCluster?: (cluster: Omit<Cluster, 'createdAt' | 'updatedAt'>) => Promise<Cluster>;
  onDeleteCluster?: (clusterId: string, confirmName: string) => Promise<void>;
  onSaveHouseType?: (houseType: Omit<HouseType, 'createdAt' | 'updatedAt'>) => Promise<HouseType>;
  onDeleteHouseType?: (houseTypeId: string) => Promise<void>;
  onAddGlobalRoadSegment?: (params: {
    projectId: string;
    name: string;
    kind: string;
    coords: { lng: number; lat: number }[];
  }) => Promise<CustomLayer>;
  onUpdateGlobalRoadSegment?: (params: {
    extId: string;
    name: string;
    kind: string;
    coords: { lng: number; lat: number }[];
  }) => Promise<{ extId: string; name: string; kind: string; coords: { lng: number; lat: number }[]; lengthMeters: number }>;
  onDeleteGlobalRoadSegment?: (extId: string) => Promise<void>;
  onRecordPayment: (params: {
    booking: Booking;
    type: TransactionType;
    amount: number;
    paymentChannel: string;
    status: TransactionStatus;
    referenceNote: string;
    transactionDate: string;
  }) => Promise<void>;
  onVerifyTransaction: (txId: string, status: TransactionStatus) => Promise<void>;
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
  onUpdateUserRole: (uid: string, role: UserRole) => Promise<void>;
  onOpenImportModal: () => void;
  onToggleLayerVisibility: (layerId: string, visible: boolean) => void;
  onChangeLayerOpacity: (layerId: string, fillOpacity: number) => void;
  onDeleteLayer: (layerId: string) => void;
  onMoveLayerOrder: (layerId: string, dir: 'up' | 'down') => void;
  onRefreshDefaultLayers: () => Promise<void>;
  mvtEnabled?: boolean;
  tileRevision?: number;
  pendingBounds?: number[] | null;
  onClearPendingBounds?: () => void;
  sitePages?: SitePage[];
  onSaveSitePage?: (params: {
    slug: SitePageSlug;
    title: string;
    subtitle: string;
    content: string;
  }) => Promise<SitePage>;
}

const ORIENTATIONS: LotOrientation[] = [
  'Utara',
  'Selatan',
  'Timur',
  'Barat',
  'Timur Laut',
  'Barat Laut',
  'Tenggara',
  'Barat Daya',
];

export function AdminDashboardView({
  userProfile,
  developers = [],
  projects,
  clusters,
  houseTypes,
  lots,
  customLayers,
  activeProjectId,
  onChangeActiveProject,
  bookings,
  transactions,
  allUsers,
  isPersisted,
  onRequireLogin,
  onSeedDatabase,
  onSaveLot,
  onDeleteLot,
  onSaveDeveloper,
  onDeleteDeveloper,
  onFocusDeveloperOnMap,
  onSaveProject,
  onDeleteProject,
  onSaveCluster,
  onDeleteCluster,
  onSaveHouseType,
  onDeleteHouseType,
  onAddGlobalRoadSegment,
  onUpdateGlobalRoadSegment,
  onDeleteGlobalRoadSegment,
  onRecordPayment,
  onVerifyTransaction,
  onCreateUser,
  onUpdateUserRole,
  onOpenImportModal,
  onToggleLayerVisibility,
  onChangeLayerOpacity,
  onDeleteLayer,
  onMoveLayerOrder,
  onRefreshDefaultLayers,
  mvtEnabled = false,
  tileRevision = 0,
  pendingBounds,
  onClearPendingBounds,
  sitePages = [],
  onSaveSitePage,
}: AdminDashboardViewProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('analytics');
  const [editorFocusLotId, setEditorFocusLotId] = useState<string | null>(null);
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [lotSearch, setLotSearch] = useState('');
  const [lotStatusFilter, setLotStatusFilter] = useState<'all' | LotStatus>('all');
  const [seeding, setSeeding] = useState(false);

  // Lot modal state
  const [editingLot, setEditingLot] = useState<Partial<Lot> | null>(null);
  const [editLotPoints, setEditLotPoints] = useState<{ lng: number; lat: number }[]>([]);
  const [editLotAutoArea, setEditLotAutoArea] = useState(true);

  // Developer & Project sub-tab and modal state
  const [devProjSubTab, setDevProjSubTab] = useState<'developers' | 'projects'>('developers');
  const [editingDeveloper, setEditingDeveloper] = useState<Partial<Developer> | null>(null);
  const [devLatInput, setDevLatInput] = useState('');
  const [devLngInput, setDevLngInput] = useState('');
  const [devLocating, setDevLocating] = useState(false);
  const [devFormError, setDevFormError] = useState('');
  const [devSaving, setDevSaving] = useState(false);

  // Project modal state
  const [editingProject, setEditingProject] = useState<Partial<Project> | null>(null);

  // Cluster modal state
  const [editingCluster, setEditingCluster] = useState<Partial<Cluster> | null>(null);
  const [savingCluster, setSavingCluster] = useState(false);

  // Typed-name delete confirmation modal for Developer / Project / Cluster
  const [deleteTarget, setDeleteTarget] = useState<{
    kind: 'developer' | 'project' | 'cluster';
    id: string;
    name: string;
    summary: string;
  } | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletingTarget, setDeletingTarget] = useState(false);
  const [deleteTargetError, setDeleteTargetError] = useState('');

  // Payment modal state
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [payBookingId, setPayBookingId] = useState('');
  const [payType, setPayType] = useState<TransactionType>('down_payment');
  const [payAmount, setPayAmount] = useState(100_000_000);
  const [payChannel, setPayChannel] = useState('Transfer Bank BCA');
  const [payStatus, setPayStatus] = useState<TransactionStatus>('verified');
  const [payDate, setPayDate] = useState(new Date().toISOString().slice(0, 10));
  const [payNote, setPayNote] = useState('');

  // Finance filter
  const [txTypeFilter, setTxTypeFilter] = useState<'all' | TransactionType>('all');
  const [txStatusFilter, setTxStatusFilter] = useState<'all' | TransactionStatus>('all');

  const isStaff = userProfile?.role === 'admin' || userProfile?.role === 'sales';
  const isAdmin = userProfile?.role === 'admin';

  const scopedLots = useMemo(
    () => (projectFilter === 'all' ? lots : lots.filter((l) => l.projectId === projectFilter)),
    [lots, projectFilter],
  );

  const scopedTransactions = useMemo(
    () =>
      transactions.filter((tx) => {
        if (projectFilter !== 'all' && tx.projectId !== projectFilter) return false;
        if (txTypeFilter !== 'all' && tx.type !== txTypeFilter) return false;
        if (txStatusFilter !== 'all' && tx.status !== txStatusFilter) return false;
        return true;
      }),
    [transactions, projectFilter, txTypeFilter, txStatusFilter],
  );

  const metrics = useMemo(() => {
    const total = scopedLots.length;
    const available = scopedLots.filter((l) => l.status === 'available').length;
    const booked = scopedLots.filter((l) => l.status === 'booked').length;
    const sold = scopedLots.filter((l) => l.status === 'sold').length;
    const reserved = scopedLots.filter((l) => l.status === 'reserved').length;
    const totalValue = scopedLots.reduce((acc, l) => acc + l.price, 0);
    const soldValue = scopedLots.filter((l) => l.status === 'sold').reduce((acc, l) => acc + l.price, 0);
    const bookedValue = scopedLots.filter((l) => l.status === 'booked').reduce((acc, l) => acc + l.price, 0);
    const absorption = total > 0 ? Math.round(((sold + booked) / total) * 100) : 0;

    const verifiedCash = scopedTransactions
      .filter((t) => t.status === 'verified' && t.type !== 'refund')
      .reduce((acc, t) => acc + t.amount, 0);
    const pendingCash = scopedTransactions
      .filter((t) => t.status === 'pending' && t.type !== 'refund')
      .reduce((acc, t) => acc + t.amount, 0);
    const refundedCash = scopedTransactions
      .filter((t) => t.type === 'refund' && t.status !== 'rejected')
      .reduce((acc, t) => acc + t.amount, 0);

    return {
      total,
      available,
      booked,
      sold,
      reserved,
      totalValue,
      soldValue,
      bookedValue,
      absorption,
      verifiedCash,
      pendingCash,
      refundedCash,
    };
  }, [scopedLots, scopedTransactions]);

  const statusChartData = useMemo(
    () => [
      { name: 'Tersedia', value: metrics.available, color: LOT_STATUS_META.available.fill },
      { name: 'Dipesan', value: metrics.booked, color: LOT_STATUS_META.booked.fill },
      { name: 'Hold', value: metrics.reserved, color: LOT_STATUS_META.reserved.fill },
      { name: 'Terjual', value: metrics.sold, color: LOT_STATUS_META.sold.fill },
    ].filter((d) => d.value > 0),
    [metrics],
  );

  const projectBreakdown = useMemo(
    () =>
      projects.map((p) => {
        const pLots = lots.filter((l) => l.projectId === p.id);
        const sold = pLots.filter((l) => l.status === 'sold').length;
        const booked = pLots.filter((l) => l.status === 'booked').length;
        const available = pLots.filter((l) => l.status === 'available').length;
        const gmv = pLots
          .filter((l) => l.status === 'sold' || l.status === 'booked')
          .reduce((acc, l) => acc + l.price, 0);
        return {
          name: p.name,
          city: p.city,
          total: pLots.length,
          sold,
          booked,
          available,
          gmv,
        };
      }),
    [projects, lots],
  );

  const salesLeaderboard = useMemo(() => {
    const map = new Map<string, { name: string; soldUnits: number; bookedUnits: number; value: number }>();
    for (const l of scopedLots) {
      const name = l.assignedSalesName || 'Tim Sales NusaLahan';
      const entry = map.get(name) ?? { name, soldUnits: 0, bookedUnits: 0, value: 0 };
      if (l.status === 'sold') {
        entry.soldUnits += 1;
        entry.value += l.price;
      } else if (l.status === 'booked') {
        entry.bookedUnits += 1;
        entry.value += l.price;
      }
      map.set(name, entry);
    }
    return Array.from(map.values()).sort((a, b) => b.value - a.value);
  }, [scopedLots]);

  const inventoryRows = useMemo(() => {
    const q = lotSearch.trim().toLowerCase();
    return scopedLots.filter((l) => {
      if (lotStatusFilter !== 'all' && l.status !== lotStatusFilter) return false;
      if (q && !l.code.toLowerCase().includes(q) && !(l.assignedSalesName ?? '').toLowerCase().includes(q)) return false;
      return true;
    });
  }, [scopedLots, lotSearch, lotStatusFilter]);

  if (!userProfile || !isStaff) {
    return (
      <div className="max-w-xl mx-auto px-4 py-20 text-center">
        <div className="bg-white border border-[#E2E6E1] rounded-xl p-10 space-y-4">
          <ShieldCheck className="w-8 h-8 text-[#3D6B57] mx-auto" strokeWidth={1.6} />
          <h1 className="text-xl font-bold text-[#0F172A]">Portal Admin & Tim Sales</h1>
          <p className="text-sm text-[#475569] leading-relaxed">
            {userProfile
              ? `Akun Anda saat ini terdaftar sebagai Pembeli (${userProfile.email}). Hubungi Admin untuk mendapatkan akses Sales atau Pengelola.`
              : 'Masuk dengan akun Admin atau Tim Sales untuk mengelola inventaris kavling, layer OSM.PBF di PostGIS, analitik penjualan, dan laporan keuangan otomatis.'}
          </p>
          {!userProfile && (
            <button
              type="button"
              onClick={onRequireLogin}
              className="mt-2 px-5 py-2.5 text-sm font-medium text-white bg-[#3D6B57] hover:bg-[#2F5444] rounded-lg"
            >
              Masuk / Daftar
            </button>
          )}
        </div>
      </div>
    );
  }

  const handleOpenNewLot = () => {
    const proj = projects.find((p) => p.id === (projectFilter === 'all' ? projects[0]?.id : projectFilter)) ?? projects[0];
    const cls = clusters.find((c) => c.projectId === proj?.id) ?? clusters[0];
    const ht = houseTypes.find((h) => h.projectId === proj?.id) ?? houseTypes[0];
    const lng = proj?.centerLng ?? 106.8548;
    const lat = proj?.centerLat ?? -6.5642;
    const defaultPoly = [
      { lng: Number((lng - 0.0001).toFixed(6)), lat: Number((lat - 0.0001).toFixed(6)) },
      { lng: Number((lng + 0.0001).toFixed(6)), lat: Number((lat - 0.0001).toFixed(6)) },
      { lng: Number((lng + 0.0001).toFixed(6)), lat: Number((lat + 0.0001).toFixed(6)) },
      { lng: Number((lng - 0.0001).toFixed(6)), lat: Number((lat + 0.0001).toFixed(6)) },
    ];
    setEditLotPoints(defaultPoly);
    setEditLotAutoArea(true);
    setEditingLot({
      id: `lot-${Date.now()}`,
      projectId: proj?.id ?? '',
      clusterId: cls?.id ?? '',
      houseTypeId: ht?.id ?? '',
      block: 'F',
      unitNumber: '01',
      code: 'F-01',
      landArea: ht?.landArea ?? 90,
      buildingArea: ht?.buildingArea ?? 68,
      orientation: 'Utara',
      price: ht?.basePrice ?? 1_200_000_000,
      status: 'available',
      notes: '',
      polygonPoints: defaultPoly,
      assignedSalesName: userProfile.displayName,
    });
  };

  const handleEditLot = (lot: Lot) => {
    setEditLotPoints(lot.polygonPoints.map((p) => ({ lng: Number(p.lng), lat: Number(p.lat) })));
    setEditLotAutoArea(true);
    setEditingLot({ ...lot });
  };

  const handleSubmitLot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLot) return;
    const pts = editLotPoints.length >= 3 ? editLotPoints : editingLot.polygonPoints ?? [];
    const centroid = getCentroid(pts);
    const computedArea = polygonAreaSqm(pts);
    await onSaveLot({
      id: sanitizeId(editingLot.id || `lot-${editingLot.code}`),
      projectId: editingLot.projectId || projects[0].id,
      clusterId: editingLot.clusterId || clusters[0].id,
      houseTypeId: editingLot.houseTypeId || houseTypes[0].id,
      block: (editingLot.block || 'A').trim(),
      unitNumber: (editingLot.unitNumber || '01').trim(),
      code: (editingLot.code || `${editingLot.block}-${editingLot.unitNumber}`).trim(),
      landArea:
        editLotAutoArea && computedArea >= 10
          ? computedArea
          : Number(editingLot.landArea) || computedArea || 90,
      buildingArea: Number(editingLot.buildingArea) || 68,
      orientation: (editingLot.orientation || 'Utara') as LotOrientation,
      price: Number(editingLot.price) || 1_000_000_000,
      status: (editingLot.status || 'available') as LotStatus,
      notes: editingLot.notes || '',
      polygonPoints: pts,
      centroidLng: centroid.lng,
      centroidLat: centroid.lat,
      activeBookingId: editingLot.activeBookingId ?? null,
      assignedSalesName: editingLot.assignedSalesName || userProfile.displayName,
    });
    setEditingLot(null);
  };

  const handleExportFinanceCsv = () => {
    downloadCsv(
      `laporan-keuangan-nusalagan-${new Date().toISOString().slice(0, 10)}.csv`,
      ['No Transaksi', 'Tanggal', 'Unit', 'Jenis', 'Kanal', 'Nominal (Rp)', 'Status', 'Catatan'],
      scopedTransactions.map((t) => [
        t.txCode,
        t.transactionDate,
        t.lotCode,
        TX_TYPE_LABEL[t.type],
        t.paymentChannel,
        t.amount,
        TX_STATUS_LABEL[t.status],
        t.referenceNote ?? '',
      ]),
    );
  };

  const handleSeedClick = async () => {
    setSeeding(true);
    try {
      await onSeedDatabase();
    } finally {
      setSeeding(false);
    }
  };

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const bk = bookings.find((b) => b.id === payBookingId);
    if (!bk) return;
    await onRecordPayment({
      booking: bk,
      type: payType,
      amount: payAmount,
      paymentChannel: payChannel,
      status: payStatus,
      referenceNote: payNote || `${TX_TYPE_LABEL[payType]} unit ${bk.lotCode}`,
      transactionDate: payDate,
    });
    setShowPaymentModal(false);
    setPayNote('');
  };

  return (
    <div className="max-w-7xl mx-auto px-4 lg:px-8 py-8 space-y-8">
      {/* Header & Seed Banner */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A]">
            Dashboard Analitik & Manajemen
          </h1>
          <p className="mt-1 text-sm text-[#475569]">
            {userProfile.displayName} · Peran {userProfile.role === 'admin' ? 'Administrator' : 'Tim Sales'}
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2">
          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            aria-label="Filter proyek dashboard"
            className="px-3 py-2 text-xs font-medium bg-white border border-[#E2E6E1] rounded-lg text-[#0F172A]"
          >
            <option value="all">Semua Proyek ({projects.length})</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {isAdmin && !isPersisted && (
        <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-5 py-4 bg-[#EAF1ED] border border-[#C6D8CE] rounded-xl">
          <div className="flex items-start gap-3">
            <Database className="w-5 h-5 text-[#244235] shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-[#244235]">
                Katalog proyek masih berjalan dalam mode pratinjau.
              </p>
              <p className="text-xs text-[#3D6B57] mt-0.5">
                Simpan data awal (3 proyek, cluster, tipe rumah, 44 kavling, dan layer siteplan) ke basis data agar
                pemesanan unit, perubahan inventaris, dan import layer tersimpan permanen.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={seeding}
            onClick={handleSeedClick}
            className="px-4 py-2 text-xs font-medium text-white bg-[#3D6B57] hover:bg-[#2F5444] disabled:opacity-60 rounded-lg whitespace-nowrap shrink-0"
          >
            {seeding ? 'Menyimpan...' : 'Muat Data Awal ke Database'}
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="no-print flex flex-wrap items-center gap-1 p-1 bg-[#F0F3F0] rounded-lg w-fit">
        {(
          [
            { id: 'analytics', label: 'Ringkasan & Analitik' },
            ...(isAdmin ? [{ id: 'map_editor', label: 'Peta & Editor' }] : []),
            { id: 'house_types', label: 'Tipe Rumah' },
            { id: 'inventory', label: 'Inventaris Kavling' },
            { id: 'finance', label: 'Laporan Keuangan' },
            ...(isAdmin
              ? [
                  { id: 'projects', label: 'Pengembang & Proyek' },
                  { id: 'users', label: 'Pengguna & Peran' },
                  { id: 'site_pages', label: 'Halaman Situs' },
                ]
              : []),
          ] as { id: AdminTab; label: string }[]
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === tab.id ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB: MAP & GEOMETRY EDITOR (Admin Only) */}
      {activeTab === 'map_editor' && isAdmin && (
        <AdminMapEditorTab
          projects={projects}
          clusters={clusters}
          houseTypes={houseTypes}
          lots={lots}
          customLayers={customLayers}
          mvtEnabled={mvtEnabled}
          tileRevision={tileRevision}
          activeProjectId={activeProjectId}
          onChangeProject={onChangeActiveProject}
          initialSelectedLotId={editorFocusLotId}
          onSaveLot={onSaveLot}
          onSaveCluster={onSaveCluster}
          onSaveHouseType={onSaveHouseType}
          onAddGlobalRoadSegment={onAddGlobalRoadSegment}
          onUpdateGlobalRoadSegment={onUpdateGlobalRoadSegment}
          onDeleteGlobalRoadSegment={onDeleteGlobalRoadSegment}
          canEditRoads={isAdmin}
          isPersisted={isPersisted}
          onOpenImportModal={onOpenImportModal}
          onToggleLayerVisibility={onToggleLayerVisibility}
          onChangeLayerOpacity={onChangeLayerOpacity}
          onDeleteLayer={onDeleteLayer}
          onMoveLayerOrder={onMoveLayerOrder}
          onRefreshDefaultLayers={onRefreshDefaultLayers}
          pendingBounds={pendingBounds}
          onClearPendingBounds={onClearPendingBounds}
        />
      )}

      {/* TAB: HOUSE TYPES */}
      {activeTab === 'house_types' && (
        <HouseTypesTab
          projects={projects}
          clusters={clusters}
          houseTypes={houseTypes}
          lots={lots}
          projectFilter={projectFilter}
          onChangeProjectFilter={setProjectFilter}
          onSaveHouseType={isAdmin ? onSaveHouseType : undefined}
          onDeleteHouseType={isAdmin ? onDeleteHouseType : undefined}
        />
      )}

      {/* TAB 1: ANALYTICS */}
      {activeTab === 'analytics' && (
        <div className="space-y-6">
          {/* KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-6 divide-y lg:divide-y-0 lg:divide-x divide-[#E2E6E1] bg-white border border-[#E2E6E1] rounded-xl">
            <div className="p-4">
              <p className="text-xs text-[#64748B]">Total Kavling</p>
              <p className="font-mono text-2xl font-bold tabular-nums text-[#0F172A] mt-1">{metrics.total}</p>
            </div>
            <div className="p-4">
              <p className="text-xs text-[#64748B]">Tersedia</p>
              <p className="font-mono text-2xl font-bold tabular-nums text-[#3D6B57] mt-1">{metrics.available}</p>
            </div>
            <div className="p-4">
              <p className="text-xs text-[#64748B]">Dipesan</p>
              <p className="font-mono text-2xl font-bold tabular-nums text-[#B45309] mt-1">{metrics.booked}</p>
            </div>
            <div className="p-4">
              <p className="text-xs text-[#64748B]">Terjual</p>
              <p className="font-mono text-2xl font-bold tabular-nums text-[#0F172A] mt-1">{metrics.sold}</p>
            </div>
            <div className="p-4">
              <p className="text-xs text-[#64748B]">Tingkat Serapan</p>
              <p className="font-mono text-2xl font-bold tabular-nums text-[#3D6B57] mt-1">{metrics.absorption}%</p>
            </div>
            <div className="p-4">
              <p className="text-xs text-[#64748B]">Nilai Terjual + Dipesan</p>
              <p className="font-mono text-lg font-bold tabular-nums text-[#0F172A] mt-2">
                {formatCompactIDR(metrics.soldValue + metrics.bookedValue)}
              </p>
            </div>
          </div>

          {/* Charts */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8 bg-white border border-[#E2E6E1] rounded-xl p-6">
              <h2 className="text-sm font-semibold text-[#0F172A]">Tren Penjualan vs Target Bulanan</h2>
              <p className="text-xs text-[#64748B] mt-0.5">Nilai transaksi per bulan (dalam Miliar Rupiah)</p>
              <div className="h-64 mt-4">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={BASELINE_MONTHLY_REVENUE} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E6E1" />
                    <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748B' }} stroke="#CBD5CB" />
                    <YAxis
                      tickFormatter={(v) => `${(Number(v) / 1_000_000_000).toFixed(0)}M`}
                      tick={{ fontSize: 11, fill: '#64748B' }}
                      stroke="#CBD5CB"
                      width={42}
                    />
                    <Tooltip
                      formatter={(val) => formatIDR(Number(val))}
                      contentStyle={{ fontSize: 12, borderRadius: 8, border: '1px solid #E2E6E1' }}
                    />
                    <Bar dataKey="target" name="Target" fill="#CBD5CB" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="revenue" name="Realisasi" fill="#3D6B57" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="lg:col-span-4 bg-white border border-[#E2E6E1] rounded-xl p-6 flex flex-col">
              <h2 className="text-sm font-semibold text-[#0F172A]">Distribusi Status Unit</h2>
              <p className="text-xs text-[#64748B] mt-0.5">Komposisi inventaris aktif</p>
              <div className="h-48 mt-2">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={statusChartData}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={50}
                      outerRadius={76}
                      paddingAngle={2}
                    >
                      {statusChartData.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-3 border-t border-[#E2E6E1] text-xs">
                {statusChartData.map((d) => (
                  <div key={d.name} className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-[#475569]">
                      <span className="w-2.5 h-2.5 rounded-xs" style={{ backgroundColor: d.color }} />
                      {d.name}
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-[#0F172A]">{d.value}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Breakdown tables */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-[#E2E6E1] rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E2E6E1]">
                <h2 className="text-sm font-semibold text-[#0F172A]">Performa per Proyek</h2>
              </div>
              <table className="w-full text-xs">
                <thead className="bg-[#F7F8F6] text-[#475569] border-b border-[#E2E6E1]">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-medium">Proyek</th>
                    <th className="text-right px-3 py-2.5 font-medium">Tersedia</th>
                    <th className="text-right px-3 py-2.5 font-medium">Dipesan</th>
                    <th className="text-right px-3 py-2.5 font-medium">Terjual</th>
                    <th className="text-right px-4 py-2.5 font-medium">Nilai Serapan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E6E1]">
                  {projectBreakdown.map((row) => (
                    <tr key={row.name}>
                      <td className="px-4 py-3">
                        <div className="font-medium text-[#0F172A]">{row.name}</div>
                        <div className="text-[11px] text-[#64748B]">{row.city}</div>
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-[#3D6B57]">{row.available}</td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-[#B45309]">{row.booked}</td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-[#0F172A]">{row.sold}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-medium text-[#0F172A]">
                        {formatCompactIDR(row.gmv)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="bg-white border border-[#E2E6E1] rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E2E6E1]">
                <h2 className="text-sm font-semibold text-[#0F172A]">Kinerja Tim Sales</h2>
              </div>
              <table className="w-full text-xs">
                <thead className="bg-[#F7F8F6] text-[#475569] border-b border-[#E2E6E1]">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-medium">Konsultan</th>
                    <th className="text-right px-3 py-2.5 font-medium">Dipesan</th>
                    <th className="text-right px-3 py-2.5 font-medium">Terjual</th>
                    <th className="text-right px-4 py-2.5 font-medium">Total Nilai</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E6E1]">
                  {salesLeaderboard.map((s) => (
                    <tr key={s.name}>
                      <td className="px-4 py-3 font-medium text-[#0F172A]">{s.name}</td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-[#B45309]">{s.bookedUnits}</td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-[#3D6B57]">{s.soldUnits}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-medium text-[#0F172A]">
                        {formatCompactIDR(s.value)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: INVENTORY */}
      {activeTab === 'inventory' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={lotSearch}
                onChange={(e) => setLotSearch(e.target.value)}
                placeholder="Cari kode kavling atau sales..."
                className="px-3 py-2 text-xs bg-white border border-[#E2E6E1] rounded-lg w-56 focus:outline-none focus:border-[#3D6B57]"
              />
              <select
                value={lotStatusFilter}
                onChange={(e) => setLotStatusFilter(e.target.value as 'all' | LotStatus)}
                className="px-3 py-2 text-xs bg-white border border-[#E2E6E1] rounded-lg"
              >
                <option value="all">Semua Status</option>
                <option value="available">Tersedia</option>
                <option value="booked">Dipesan</option>
                <option value="reserved">Hold</option>
                <option value="sold">Terjual</option>
              </select>
            </div>
            {isAdmin && (
              <button
                type="button"
                onClick={handleOpenNewLot}
                className="px-3.5 py-2 text-xs font-medium text-white bg-[#3D6B57] hover:bg-[#2F5444] rounded-lg inline-flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                Tambah Kavling Baru
              </button>
            )}
          </div>

          <div className="bg-white border border-[#E2E6E1] rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#F7F8F6] text-[#475569] border-b border-[#E2E6E1]">
                  <tr>
                    <th className="text-left px-4 py-3 font-medium">Kode</th>
                    <th className="text-left px-4 py-3 font-medium">Proyek / Cluster</th>
                    <th className="text-left px-4 py-3 font-medium">Tipe</th>
                    <th className="text-right px-4 py-3 font-medium">LT / LB</th>
                    <th className="text-left px-4 py-3 font-medium">Hadap</th>
                    <th className="text-right px-4 py-3 font-medium">Harga</th>
                    <th className="text-left px-4 py-3 font-medium">Status</th>
                    <th className="text-left px-4 py-3 font-medium">Sales</th>
                    {isAdmin && <th className="text-right px-4 py-3 font-medium">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E6E1]">
                  {inventoryRows.map((l) => {
                    const p = projects.find((pr) => pr.id === l.projectId);
                    const c = clusters.find((cl) => cl.id === l.clusterId);
                    const ht = houseTypes.find((h) => h.id === l.houseTypeId);
                    return (
                      <tr key={l.id} className="hover:bg-[#F7F8F6]">
                        <td className="px-4 py-2.5 font-mono font-semibold text-[#0F172A]">{l.code}</td>
                        <td className="px-4 py-2.5">
                          <div className="text-[#0F172A] font-medium">{p?.name}</div>
                          <div className="text-[11px] text-[#64748B]">{c?.name}</div>
                        </td>
                        <td className="px-4 py-2.5 text-[#475569]">{ht?.name}</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#0F172A]">
                          {l.landArea} / {l.buildingArea} m²
                        </td>
                        <td className="px-4 py-2.5 text-[#475569]">{l.orientation}</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums font-medium text-[#0F172A]">
                          {formatIDR(l.price)}
                        </td>
                        <td className={`px-4 py-2.5 font-medium ${LOT_STATUS_META[l.status].text}`}>
                          {LOT_STATUS_META[l.status].label}
                        </td>
                        <td className="px-4 py-2.5 text-[#475569]">{l.assignedSalesName || '—'}</td>
                        {isAdmin && (
                          <td className="px-4 py-2.5 text-right">
                            <div className="flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditorFocusLotId(l.id);
                                  onChangeActiveProject(l.projectId);
                                  setActiveTab('map_editor');
                                }}
                                className="p-1.5 text-[#3D6B57] hover:bg-[#EAF1ED] rounded"
                                title="Edit posisi di Peta & Editor"
                                aria-label={`Edit posisi kavling ${l.code} di peta`}
                              >
                                <MapPin className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleEditLot(l)}
                                className="p-1.5 text-[#475569] hover:text-[#0F172A] rounded"
                                aria-label={`Edit kavling ${l.code}`}
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeleteLot(l.id)}
                                className="p-1.5 text-[#64748B] hover:text-red-700 rounded"
                                aria-label={`Hapus kavling ${l.code}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: FINANCE */}
      {activeTab === 'finance' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[#E2E6E1] bg-white border border-[#E2E6E1] rounded-xl">
            <div className="p-5">
              <p className="text-xs text-[#64748B]">Kas Masuk Terverifikasi</p>
              <p className="font-mono text-2xl font-bold tabular-nums text-[#3D6B57] mt-1">
                {formatIDR(metrics.verifiedCash)}
              </p>
            </div>
            <div className="p-5">
              <p className="text-xs text-[#64748B]">Menunggu Verifikasi</p>
              <p className="font-mono text-2xl font-bold tabular-nums text-[#B45309] mt-1">
                {formatIDR(metrics.pendingCash)}
              </p>
            </div>
            <div className="p-5">
              <p className="text-xs text-[#64748B]">Pengembalian Dana (Refund)</p>
              <p className="font-mono text-2xl font-bold tabular-nums text-[#475569] mt-1">
                {formatIDR(metrics.refundedCash)}
              </p>
            </div>
          </div>

          <div className="no-print flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={txTypeFilter}
                onChange={(e) => setTxTypeFilter(e.target.value as 'all' | TransactionType)}
                className="px-3 py-2 text-xs bg-white border border-[#E2E6E1] rounded-lg"
              >
                <option value="all">Semua Jenis Transaksi</option>
                {(Object.keys(TX_TYPE_LABEL) as TransactionType[]).map((t) => (
                  <option key={t} value={t}>
                    {TX_TYPE_LABEL[t]}
                  </option>
                ))}
              </select>
              <select
                value={txStatusFilter}
                onChange={(e) => setTxStatusFilter(e.target.value as 'all' | TransactionStatus)}
                className="px-3 py-2 text-xs bg-white border border-[#E2E6E1] rounded-lg"
              >
                <option value="all">Semua Status</option>
                <option value="pending">Menunggu Verifikasi</option>
                <option value="verified">Terverifikasi</option>
                <option value="rejected">Ditolak</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportFinanceCsv}
                className="px-3 py-2 text-xs font-medium text-[#0F172A] bg-white border border-[#E2E6E1] hover:border-[#3D6B57] rounded-lg inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="px-3 py-2 text-xs font-medium text-[#0F172A] bg-white border border-[#E2E6E1] hover:border-[#3D6B57] rounded-lg inline-flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                Cetak PDF
              </button>
              {bookings.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setPayBookingId(bookings[0].id);
                    setShowPaymentModal(true);
                  }}
                  className="px-3.5 py-2 text-xs font-medium text-white bg-[#3D6B57] hover:bg-[#2F5444] rounded-lg inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Catat Pembayaran
                </button>
              )}
            </div>
          </div>

          <div className="bg-white border border-[#E2E6E1] rounded-xl overflow-hidden">
            {scopedTransactions.length === 0 ? (
              <div className="p-10 text-center text-xs text-[#64748B]">
                Belum ada transaksi keuangan pada filter ini. Transaksi booking fee otomatis tercatat saat pembeli
                memesan unit.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-[#F7F8F6] text-[#475569] border-b border-[#E2E6E1]">
                    <tr>
                      <th className="text-left px-4 py-3 font-medium">No. Transaksi</th>
                      <th className="text-left px-4 py-3 font-medium">Tanggal</th>
                      <th className="text-left px-4 py-3 font-medium">Unit</th>
                      <th className="text-left px-4 py-3 font-medium">Jenis</th>
                      <th className="text-left px-4 py-3 font-medium">Kanal</th>
                      <th className="text-right px-4 py-3 font-medium">Nominal</th>
                      <th className="text-left px-4 py-3 font-medium">Status</th>
                      <th className="no-print text-right px-4 py-3 font-medium">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E6E1]">
                    {scopedTransactions.map((tx) => (
                      <tr key={tx.id} className="hover:bg-[#F7F8F6]">
                        <td className="px-4 py-2.5 font-mono text-[#0F172A]">{tx.txCode}</td>
                        <td className="px-4 py-2.5 font-mono tabular-nums text-[#475569]">{tx.transactionDate}</td>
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
                        <td className="no-print px-4 py-2.5 text-right">
                          {tx.status === 'pending' && (
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => onVerifyTransaction(tx.id, 'verified')}
                                className="px-2 py-1 text-[11px] font-medium text-white bg-[#3D6B57] rounded"
                              >
                                Verifikasi
                              </button>
                              <button
                                type="button"
                                onClick={() => onVerifyTransaction(tx.id, 'rejected')}
                                className="px-2 py-1 text-[11px] font-medium text-red-700 border border-red-200 rounded"
                              >
                                Tolak
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: DEVELOPERS, PROJECTS & CLUSTERS (Admin Only) */}
      {activeTab === 'projects' && isAdmin && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 p-1 bg-[#F0F3F0] rounded-lg">
              <button
                type="button"
                onClick={() => setDevProjSubTab('developers')}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  devProjSubTab === 'developers'
                    ? 'bg-white text-[#0F172A] shadow-xs'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                Pengembang ({developers.length})
              </button>
              <button
                type="button"
                onClick={() => setDevProjSubTab('projects')}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  devProjSubTab === 'projects'
                    ? 'bg-white text-[#0F172A] shadow-xs'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                Proyek & Cluster ({projects.length})
              </button>
            </div>

            {devProjSubTab === 'developers' ? (
              <button
                type="button"
                onClick={() => {
                  setDevFormError('');
                  setDevLatInput('');
                  setDevLngInput('');
                  setEditingDeveloper({
                    id: `dev-${Date.now()}`,
                    name: '',
                    contactPerson: '',
                    whatsapp: '',
                    phone: '',
                    email: '',
                    website: '',
                    officeAddress: '',
                    officeHours: '',
                    officeLat: null,
                    officeLng: null,
                  });
                }}
                className="px-3.5 py-2 text-xs font-medium text-white bg-[#3D6B57] hover:bg-[#2F5444] rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Tambah Pengembang
              </button>
            ) : (
              <button
                type="button"
                onClick={() =>
                  setEditingProject({
                    id: `proj-${Date.now()}`,
                    developerId: developers[0]?.id ?? null,
                    name: '',
                    city: '',
                    address: '',
                    description: '',
                    centerLng: 106.8548,
                    centerLat: -6.5642,
                    defaultZoom: 17.2,
                    highlights: [],
                  })
                }
                className="px-3.5 py-2 text-xs font-medium text-white bg-[#3D6B57] hover:bg-[#2F5444] rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Tambah Proyek Baru
              </button>
            )}
          </div>

          {devProjSubTab === 'developers' ? (
            developers.length === 0 ? (
              <div className="bg-white border border-[#E2E6E1] rounded-xl p-10 text-center space-y-3">
                <div className="w-10 h-10 mx-auto rounded-lg bg-[#EAF1ED] text-[#3D6B57] flex items-center justify-center">
                  <Building2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-[#0F172A]">Belum ada data pengembang</h3>
                  <p className="text-xs text-[#64748B] mt-1 max-w-md mx-auto">
                    Tambahkan profil pengembang beserta kontak dan koordinat kantor pemasaran agar otomatis tampil di peta utama.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setDevFormError('');
                    setDevLatInput('');
                    setDevLngInput('');
                    setEditingDeveloper({
                      id: `dev-${Date.now()}`,
                      name: '',
                      contactPerson: '',
                      whatsapp: '',
                      phone: '',
                      email: '',
                      website: '',
                      officeAddress: '',
                      officeHours: '',
                      officeLat: null,
                      officeLng: null,
                    });
                  }}
                  className="px-4 py-2 text-xs font-medium text-white bg-[#3D6B57] hover:bg-[#2F5444] rounded-lg inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Tambah Pengembang Pertama
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {developers.map((d) => {
                  const linkedProjects = projects.filter((p) => p.developerId === d.id);
                  const waUrl = buildWhatsappUrl(d.whatsapp, d.name);
                  const telUrl = buildSafeTelUrl(d.phone);
                  const mailUrl = buildSafeMailtoUrl(d.email);
                  const webUrl = buildSafeWebsiteUrl(d.website);
                  const hasCoords = hasValidCoordinates(d.officeLat, d.officeLng);
                  return (
                    <div
                      key={d.id}
                      className="bg-white border border-[#E2E6E1] rounded-xl p-5 flex flex-col gap-4"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs text-[#64748B] font-mono tabular-nums">
                            {linkedProjects.length} Proyek
                            {d.contactPerson ? ` · ${d.contactPerson}` : ''}
                          </p>
                          <h3 className="text-base font-bold text-[#0F172A] mt-1">{d.name}</h3>
                          {d.officeHours && (
                            <p className="text-xs text-[#475569] mt-1">{d.officeHours}</p>
                          )}
                        </div>
                      </div>

                      <div className="space-y-1.5 text-xs text-[#475569] border-t border-[#E2E6E1] pt-3">
                        <div className="flex flex-wrap gap-x-3 gap-y-1">
                          {d.whatsapp && (
                            <span>
                              WhatsApp:{' '}
                              {waUrl ? (
                                <a
                                  href={waUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="font-mono tabular-nums text-[#3D6B57] font-medium hover:underline"
                                >
                                  {d.whatsapp}
                                </a>
                              ) : (
                                <span className="font-mono tabular-nums">{d.whatsapp}</span>
                              )}
                            </span>
                          )}
                          {d.phone && (
                            <span>
                              Tel:{' '}
                              {telUrl ? (
                                <a
                                  href={telUrl}
                                  className="font-mono tabular-nums text-[#0F172A] hover:underline"
                                >
                                  {d.phone}
                                </a>
                              ) : (
                                <span className="font-mono tabular-nums">{d.phone}</span>
                              )}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-x-3 gap-y-1">
                          {d.email && (
                            <span>
                              Email:{' '}
                              {mailUrl ? (
                                <a href={mailUrl} className="text-[#0F172A] hover:underline">
                                  {d.email}
                                </a>
                              ) : (
                                d.email
                              )}
                            </span>
                          )}
                          {d.website && webUrl && (
                            <a
                              href={webUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[#3D6B57] hover:underline"
                            >
                              <span>{d.website.replace(/^https?:\/\//i, '')}</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                        {d.officeAddress && (
                          <p className="text-xs text-[#475569] leading-relaxed pt-0.5">
                            {d.officeAddress}
                          </p>
                        )}
                        <p className="font-mono text-[11px] text-[#64748B] tabular-nums pt-0.5">
                          {hasCoords
                            ? `Lokasi Kantor: ${d.officeLat!.toFixed(5)}, ${d.officeLng!.toFixed(5)}`
                            : 'Lokasi kantor belum memiliki koordinat peta.'}
                        </p>
                      </div>

                      {linkedProjects.length > 0 && (
                        <div className="text-xs text-[#64748B] border-t border-[#E2E6E1] pt-3">
                          <span className="font-medium text-[#475569]">Proyek terkait: </span>
                          {linkedProjects.map((p) => p.name).join(' · ')}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-1 mt-auto">
                        <button
                          type="button"
                          onClick={() => {
                            setDevFormError('');
                            setDevLatInput(
                              hasValidCoordinates(d.officeLat, d.officeLng) ? String(d.officeLat) : '',
                            );
                            setDevLngInput(
                              hasValidCoordinates(d.officeLat, d.officeLng) ? String(d.officeLng) : '',
                            );
                            setEditingDeveloper({ ...d });
                          }}
                          className="flex-1 min-w-[110px] py-2 text-xs font-medium text-[#0F172A] border border-[#E2E6E1] hover:border-[#3D6B57] rounded-lg"
                        >
                          Ubah Pengembang
                        </button>
                        {hasCoords && onFocusDeveloperOnMap && (
                          <button
                            type="button"
                            onClick={() => onFocusDeveloperOnMap(d.id)}
                            className="px-3.5 py-2 text-xs font-medium text-[#3D6B57] border border-[#C6D8CE] hover:bg-[#EAF1ED] rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <MapPin className="w-3.5 h-3.5" />
                            Lihat di Peta
                          </button>
                        )}
                        {onDeleteDeveloper && (
                          <button
                            type="button"
                            onClick={() => {
                              setDeleteConfirmText('');
                              setDeleteTargetError('');
                              setDeleteTarget({
                                kind: 'developer',
                                id: d.id,
                                name: d.name,
                                summary:
                                  linkedProjects.length > 0
                                    ? `${linkedProjects.length} proyek terkait tetap aman dan relasi pengembangnya akan dikosongkan.`
                                    : 'Profil pengembang beserta penanda lokasinya di peta akan dihapus permanen.',
                              });
                            }}
                            className="px-3.5 py-2 text-xs font-medium text-red-700 border border-red-200 hover:bg-red-50 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Hapus
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            <>
              <p className="text-xs text-[#64748B]">
                Tandai satu cluster sebagai <strong className="text-[#0F172A]">Default</strong> agar menjadi fokus awal peta proyek tersebut.
              </p>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {projects.map((p) => {
                  const pLots = lots.filter((l) => l.projectId === p.id);
                  const pCls = clusters.filter((c) => c.projectId === p.id);
                  const pHts = houseTypes.filter((h) => h.projectId === p.id);
                  const dev = developers.find((d) => d.id === p.developerId);
                  return (
                    <div key={p.id} className="bg-white border border-[#E2E6E1] rounded-xl overflow-hidden flex flex-col">
                      <div className="relative aspect-[16/9] w-full bg-[#F7F8F6] border-b border-[#E2E6E1]">
                        <SafeImage
                          src={p.heroImage}
                          alt={p.name}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="p-5 flex flex-col gap-4 flex-1">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs text-[#64748B] font-mono tabular-nums">
                            {p.city} · {pCls.length} Cluster · {pHts.length} Tipe · {pLots.length} Kavling
                          </p>
                          <h3 className="text-base font-bold text-[#0F172A] mt-1">{p.name}</h3>
                          <p className="text-xs text-[#3D6B57] font-medium mt-0.5">
                            Pengembang: {dev ? dev.name : 'Belum ditentukan'}
                          </p>
                          {p.description && (
                            <p className="text-xs text-[#475569] mt-1.5 leading-relaxed">{p.description}</p>
                          )}
                          <p className="font-mono text-[11px] text-[#64748B] mt-2 tabular-nums">
                            Pusat Proyek: {p.centerLat.toFixed(4)}, {p.centerLng.toFixed(4)} (z{p.defaultZoom})
                          </p>
                        </div>
                      </div>

                  {/* Cluster list inside project card */}
                  <div className="border-t border-[#E2E6E1] pt-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-[#475569]">
                        Daftar Cluster ({pCls.length})
                      </span>
                      {onSaveCluster && (
                        <button
                          type="button"
                          onClick={() =>
                            setEditingCluster({
                              id: `cls-${p.id}-${Date.now().toString().slice(-4)}`,
                              projectId: p.id,
                              name: '',
                              code: '',
                              description: '',
                              centerLng: p.centerLng,
                              centerLat: p.centerLat,
                              defaultZoom: 17.5,
                              isDefault: pCls.length === 0,
                            })
                          }
                          className="text-[11px] font-medium text-[#3D6B57] hover:underline inline-flex items-center gap-1"
                        >
                          <Plus className="w-3 h-3" />
                          Tambah Cluster
                        </button>
                      )}
                    </div>
                    {pCls.length === 0 ? (
                      <p className="text-[11px] text-[#64748B] py-1">Belum ada cluster pada proyek ini.</p>
                    ) : (
                      <div className="divide-y divide-[#E2E6E1] border border-[#E2E6E1] rounded-lg overflow-hidden">
                        {pCls.map((c) => {
                          const cLotsCount = lots.filter((l) => l.clusterId === c.id).length;
                          return (
                            <div
                              key={c.id}
                              className="px-3 py-2 bg-[#F7F8F6]/50 flex items-center justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-mono text-[11px] font-semibold text-[#0F172A]">
                                    {c.code}
                                  </span>
                                  <span className="font-medium text-[#0F172A] truncate">{c.name}</span>
                                  {c.isDefault && (
                                    <span className="text-[11px] font-semibold text-[#3D6B57]">
                                      · Default
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-[#64748B] font-mono tabular-nums">
                                  {cLotsCount} kavling · {c.centerLat.toFixed(4)}, {c.centerLng.toFixed(4)}
                                </div>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                {onSaveCluster && (
                                  <button
                                    type="button"
                                    onClick={() => setEditingCluster({ ...c })}
                                    className="p-1 text-[#475569] hover:text-[#0F172A] hover:bg-[#EAF1ED] rounded"
                                    title={`Edit cluster ${c.name}`}
                                    aria-label={`Edit cluster ${c.name}`}
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                {onDeleteCluster && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setDeleteConfirmText('');
                                      setDeleteTargetError('');
                                      setDeleteTarget({
                                        kind: 'cluster',
                                        id: c.id,
                                        name: c.name,
                                        summary: `${cLotsCount} kavling beserta riwayat pemesanan di cluster ini akan ikut terhapus permanen.`,
                                      });
                                    }}
                                    className="p-1 text-[#64748B] hover:text-red-700 hover:bg-red-50 rounded"
                                    title={`Hapus cluster ${c.name}`}
                                    aria-label={`Hapus cluster ${c.name}`}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setEditingProject({ ...p })}
                      className="flex-1 py-2 text-xs font-medium text-[#0F172A] border border-[#E2E6E1] hover:border-[#3D6B57] rounded-lg"
                    >
                      Ubah Proyek
                    </button>
                    {onDeleteProject && (
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteConfirmText('');
                          setDeleteTargetError('');
                          setDeleteTarget({
                            kind: 'project',
                            id: p.id,
                            name: p.name,
                            summary: `${pCls.length} cluster, ${pHts.length} tipe rumah, dan ${pLots.length} kavling (serta booking terkait) akan ikut terhapus permanen. Layer jalan global tetap aman.`,
                          });
                        }}
                        className="px-3.5 py-2 text-xs font-medium text-red-700 border border-red-200 hover:bg-red-50 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Hapus Proyek
                      </button>
                    )}
                  </div>
                  </div>
                </div>
              );
            })}
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 5: USERS & ROLES (Admin Only) */}
      {activeTab === 'users' && isAdmin && (
        <AdminUsersTab
          allUsers={allUsers}
          onUpdateUserRole={onUpdateUserRole}
          onCreateUser={onCreateUser}
        />
      )}

      {/* TAB 6: SITE PAGES CMS (Admin Only) */}
      {activeTab === 'site_pages' && isAdmin && onSaveSitePage && (
        <AdminSitePagesTab pages={sitePages} onSavePage={onSaveSitePage} />
      )}

      {/* MODAL: Add / Edit Lot */}
      {editingLot && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4">
          <form
            onSubmit={handleSubmitLot}
            className="w-full max-w-xl max-h-[90vh] overflow-y-auto bg-white border border-[#E2E6E1] rounded-xl"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E6E1]">
              <h2 className="text-base font-semibold text-[#0F172A]">Data & Geometri Kavling</h2>
              <button
                type="button"
                onClick={() => setEditingLot(null)}
                className="p-1.5 text-[#64748B] hover:text-[#0F172A]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#475569] mb-1">Proyek</label>
                  <select
                    value={editingLot.projectId}
                    onChange={(e) => setEditingLot({ ...editingLot, projectId: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-[#E2E6E1] rounded-lg bg-white"
                  >
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#475569] mb-1">Cluster</label>
                  <select
                    value={editingLot.clusterId}
                    onChange={(e) => setEditingLot({ ...editingLot, clusterId: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-[#E2E6E1] rounded-lg bg-white"
                  >
                    {clusters
                      .filter((c) => c.projectId === editingLot.projectId)
                      .map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#475569] mb-1">Tipe Rumah</label>
                <select
                  value={editingLot.houseTypeId ?? ''}
                  onChange={(e) => {
                    const ht = houseTypes.find((h) => h.id === e.target.value);
                    setEditingLot({
                      ...editingLot,
                      houseTypeId: e.target.value,
                      buildingArea: ht ? ht.buildingArea : editingLot.buildingArea,
                    });
                  }}
                  className="w-full px-3 py-2 text-xs border border-[#E2E6E1] rounded-lg bg-white"
                >
                  {houseTypes
                    .filter((h) => h.projectId === editingLot.projectId)
                    .map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.name} ({h.code}) · LB {h.buildingArea} m²
                      </option>
                    ))}
                </select>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#475569] mb-1">Blok</label>
                  <input
                    required
                    value={editingLot.block ?? ''}
                    onChange={(e) =>
                      setEditingLot({
                        ...editingLot,
                        block: e.target.value,
                        code: `${e.target.value}-${editingLot.unitNumber ?? '01'}`,
                      })
                    }
                    className="w-full px-3 py-2 text-xs border border-[#E2E6E1] rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#475569] mb-1">No. Unit</label>
                  <input
                    required
                    value={editingLot.unitNumber ?? ''}
                    onChange={(e) =>
                      setEditingLot({
                        ...editingLot,
                        unitNumber: e.target.value,
                        code: `${editingLot.block ?? 'A'}-${e.target.value}`,
                      })
                    }
                    className="w-full px-3 py-2 text-xs border border-[#E2E6E1] rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#475569] mb-1">Status</label>
                  <select
                    value={editingLot.status}
                    onChange={(e) => setEditingLot({ ...editingLot, status: e.target.value as LotStatus })}
                    className="w-full px-3 py-2 text-xs border border-[#E2E6E1] rounded-lg bg-white"
                  >
                    <option value="available">Tersedia</option>
                    <option value="booked">Dipesan</option>
                    <option value="reserved">Hold</option>
                    <option value="sold">Terjual</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#475569] mb-1">Luas Tanah (m²)</label>
                  <input
                    type="number"
                    required
                    value={editingLot.landArea ?? 90}
                    onChange={(e) => setEditingLot({ ...editingLot, landArea: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-xs border border-[#E2E6E1] rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#475569] mb-1">Luas Bangunan (m²)</label>
                  <input
                    type="number"
                    required
                    value={editingLot.buildingArea ?? 68}
                    onChange={(e) => setEditingLot({ ...editingLot, buildingArea: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-xs border border-[#E2E6E1] rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#475569] mb-1">Hadap</label>
                  <select
                    value={editingLot.orientation}
                    onChange={(e) => setEditingLot({ ...editingLot, orientation: e.target.value as LotOrientation })}
                    className="w-full px-3 py-2 text-xs border border-[#E2E6E1] rounded-lg bg-white"
                  >
                    {ORIENTATIONS.map((o) => (
                      <option key={o} value={o}>{o}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#475569] mb-1">Harga Jual (Rp)</label>
                  <input
                    type="number"
                    step={5_000_000}
                    required
                    value={editingLot.price ?? 1_200_000_000}
                    onChange={(e) => setEditingLot({ ...editingLot, price: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-xs border border-[#E2E6E1] rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#475569] mb-1">Sales Penanggung Jawab</label>
                  <input
                    value={editingLot.assignedSalesName ?? ''}
                    onChange={(e) => setEditingLot({ ...editingLot, assignedSalesName: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-[#E2E6E1] rounded-lg"
                  />
                </div>
              </div>
              <PolygonVertexEditor
                points={editLotPoints}
                onChange={(nextPts) => {
                  setEditLotPoints(nextPts);
                  if (editLotAutoArea && nextPts.length >= 3) {
                    const est = polygonAreaSqm(nextPts);
                    if (est >= 10) setEditingLot({ ...editingLot, landArea: est });
                  }
                }}
                autoUpdateArea={editLotAutoArea}
                onToggleAutoUpdateArea={(checked) => {
                  setEditLotAutoArea(checked);
                  if (checked && editLotPoints.length >= 3) {
                    const est = polygonAreaSqm(editLotPoints);
                    if (est >= 10) setEditingLot({ ...editingLot, landArea: est });
                  }
                }}
                onEditOnMap={
                  isAdmin && editingLot.id && lots.some((l) => l.id === editingLot.id)
                    ? () => {
                        const targetId = editingLot.id!;
                        const targetProj = editingLot.projectId || activeProjectId;
                        setEditingLot(null);
                        setEditorFocusLotId(targetId);
                        onChangeActiveProject(targetProj);
                        setActiveTab('map_editor');
                      }
                    : undefined
                }
              />
            </div>
            <div className="flex justify-end gap-2 px-6 py-4 border-t border-[#E2E6E1] bg-[#F7F8F6] rounded-b-xl">
              <button
                type="button"
                onClick={() => setEditingLot(null)}
                className="px-4 py-2 text-xs font-medium text-[#475569]"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium text-white bg-[#3D6B57] hover:bg-[#2F5444] rounded-lg"
              >
                Simpan Kavling
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: Edit / Create Project */}
      {/* MODAL: Edit Developer */}
      {editingDeveloper && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!onSaveDeveloper) return;
              setDevFormError('');
              const name = (editingDeveloper.name ?? '').trim();
              if (!name) {
                setDevFormError('Nama pengembang wajib diisi.');
                return;
              }
              const latRaw = devLatInput.trim();
              const lngRaw = devLngInput.trim();
              if ((latRaw === '') !== (lngRaw === '')) {
                setDevFormError('Isi kedua nilai Latitude dan Longitude kantor atau kosongkan keduanya.');
                return;
              }
              let officeLat: number | null = null;
              let officeLng: number | null = null;
              if (latRaw !== '' && lngRaw !== '') {
                const parsedLat = Number(latRaw);
                const parsedLng = Number(lngRaw);
                if (!Number.isFinite(parsedLat) || parsedLat < -90 || parsedLat > 90) {
                  setDevFormError('Latitude harus berupa angka di antara -90 hingga 90.');
                  return;
                }
                if (!Number.isFinite(parsedLng) || parsedLng < -180 || parsedLng > 180) {
                  setDevFormError('Longitude harus berupa angka di antara -180 hingga 180.');
                  return;
                }
                officeLat = parsedLat;
                officeLng = parsedLng;
              }
              setDevSaving(true);
              try {
                await onSaveDeveloper({
                  id: sanitizeId(editingDeveloper.id || name || `dev-${Date.now()}`),
                  name,
                  contactPerson: (editingDeveloper.contactPerson ?? '').trim() || undefined,
                  whatsapp: (editingDeveloper.whatsapp ?? '').trim() || undefined,
                  phone: (editingDeveloper.phone ?? '').trim() || undefined,
                  email: (editingDeveloper.email ?? '').trim() || undefined,
                  website: (editingDeveloper.website ?? '').trim() || undefined,
                  officeAddress: (editingDeveloper.officeAddress ?? '').trim() || undefined,
                  officeHours: (editingDeveloper.officeHours ?? '').trim() || undefined,
                  officeLat,
                  officeLng,
                });
                setEditingDeveloper(null);
              } catch (err) {
                setDevFormError(
                  err instanceof Error ? err.message : 'Gagal menyimpan data pengembang.',
                );
              } finally {
                setDevSaving(false);
              }
            }}
            className="w-full max-w-xl max-h-[90vh] overflow-y-auto bg-white border border-[#E2E6E1] rounded-xl"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E6E1]">
              <h2 className="text-base font-semibold text-[#0F172A]">Informasi Pengembang</h2>
              <button type="button" onClick={() => setEditingDeveloper(null)} className="p-1.5 text-[#64748B]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#475569] mb-1">
                    Nama Pengembang <span className="text-red-600">*</span>
                  </label>
                  <input
                    required
                    value={editingDeveloper.name ?? ''}
                    onChange={(e) => setEditingDeveloper({ ...editingDeveloper, name: e.target.value })}
                    placeholder="PT NusaLahan Graha Sentul"
                    className="w-full px-3 py-2 text-xs border border-[#E2E6E1] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#475569] mb-1">Nama Narahubung</label>
                  <input
                    value={editingDeveloper.contactPerson ?? ''}
                    onChange={(e) => setEditingDeveloper({ ...editingDeveloper, contactPerson: e.target.value })}
                    placeholder="Budi Santoso"
                    className="w-full px-3 py-2 text-xs border border-[#E2E6E1] rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#475569] mb-1">Nomor WhatsApp</label>
                  <input
                    value={editingDeveloper.whatsapp ?? ''}
                    onChange={(e) => setEditingDeveloper({ ...editingDeveloper, whatsapp: e.target.value })}
                    placeholder="6281234567890"
                    className="w-full px-3 py-2 text-xs font-mono border border-[#E2E6E1] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#475569] mb-1">Nomor Telepon Kantor</label>
                  <input
                    value={editingDeveloper.phone ?? ''}
                    onChange={(e) => setEditingDeveloper({ ...editingDeveloper, phone: e.target.value })}
                    placeholder="021-87965401"
                    className="w-full px-3 py-2 text-xs font-mono border border-[#E2E6E1] rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#475569] mb-1">Email Resmi</label>
                  <input
                    type="email"
                    value={editingDeveloper.email ?? ''}
                    onChange={(e) => setEditingDeveloper({ ...editingDeveloper, email: e.target.value })}
                    placeholder="marketing@pengembang.id"
                    className="w-full px-3 py-2 text-xs border border-[#E2E6E1] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#475569] mb-1">Website Resmi</label>
                  <input
                    type="text"
                    value={editingDeveloper.website ?? ''}
                    onChange={(e) => setEditingDeveloper({ ...editingDeveloper, website: e.target.value })}
                    placeholder="https://pengembang.id"
                    className="w-full px-3 py-2 text-xs border border-[#E2E6E1] rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#475569] mb-1">Jam Operasional Kantor</label>
                <input
                  value={editingDeveloper.officeHours ?? ''}
                  onChange={(e) => setEditingDeveloper({ ...editingDeveloper, officeHours: e.target.value })}
                  placeholder="Senin - Minggu, 09.00 - 17.00 WIB"
                  className="w-full px-3 py-2 text-xs border border-[#E2E6E1] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#475569] mb-1">Alamat Kantor Pemasaran</label>
                <textarea
                  rows={2}
                  value={editingDeveloper.officeAddress ?? ''}
                  onChange={(e) => setEditingDeveloper({ ...editingDeveloper, officeAddress: e.target.value })}
                  placeholder="Jl. Boulevard Raya No. 1, ..."
                  className="w-full px-3 py-2 text-xs border border-[#E2E6E1] rounded-lg"
                />
              </div>

              <div className="border-t border-[#E2E6E1] pt-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-[#0F172A]">Koordinat Lokasi Kantor</p>
                    <p className="text-[11px] text-[#64748B]">
                      Otomatis ditampilkan sebagai penanda pada peta utama.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {(devLatInput || devLngInput) && (
                      <button
                        type="button"
                        onClick={() => {
                          setDevLatInput('');
                          setDevLngInput('');
                        }}
                        className="px-2.5 py-1.5 text-[11px] text-[#64748B] hover:text-[#0F172A] border border-[#E2E6E1] rounded-md"
                      >
                        Kosongkan
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={devLocating}
                      onClick={() => {
                        setDevFormError('');
                        if (!navigator.geolocation) {
                          setDevFormError('Peramban tidak mendukung fitur GPS. Isi koordinat secara manual.');
                          return;
                        }
                        setDevLocating(true);
                        navigator.geolocation.getCurrentPosition(
                          (pos) => {
                            setDevLatInput(pos.coords.latitude.toFixed(6));
                            setDevLngInput(pos.coords.longitude.toFixed(6));
                            setDevLocating(false);
                          },
                          () => {
                            setDevFormError('Gagal mengambil lokasi GPS. Pastikan izin lokasi diaktifkan atau isi manual.');
                            setDevLocating(false);
                          },
                          { enableHighAccuracy: true, timeout: 10000 },
                        );
                      }}
                      className="px-3 py-1.5 text-[11px] font-medium text-[#3D6B57] border border-[#C6D8CE] hover:bg-[#EAF1ED] rounded-md inline-flex items-center gap-1.5 disabled:opacity-60 whitespace-nowrap"
                    >
                      <LocateFixed className="w-3.5 h-3.5" />
                      {devLocating ? 'Mengambil GPS...' : 'Ambil Lokasi GPS'}
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#475569] mb-1">Latitude Kantor</label>
                    <input
                      type="number"
                      step="0.000001"
                      value={devLatInput}
                      onChange={(e) => setDevLatInput(e.target.value)}
                      placeholder="-6.565300"
                      className="w-full px-3 py-2 text-xs font-mono border border-[#E2E6E1] rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#475569] mb-1">Longitude Kantor</label>
                    <input
                      type="number"
                      step="0.000001"
                      value={devLngInput}
                      onChange={(e) => setDevLngInput(e.target.value)}
                      placeholder="106.853500"
                      className="w-full px-3 py-2 text-xs font-mono border border-[#E2E6E1] rounded-lg"
                    />
                  </div>
                </div>
              </div>

              {devFormError && (
                <p className="text-[11px] text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
                  {devFormError}
                </p>
              )}
            </div>
            <div className="flex justify-end gap-2 px-6 py-4 border-t border-[#E2E6E1] bg-[#F7F8F6] rounded-b-xl">
              <button
                type="button"
                onClick={() => setEditingDeveloper(null)}
                className="px-4 py-2 text-xs text-[#475569]"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={devSaving}
                className="px-4 py-2 text-xs font-medium text-white bg-[#3D6B57] hover:bg-[#2F5444] rounded-lg disabled:opacity-60"
              >
                {devSaving ? 'Menyimpan...' : 'Simpan Pengembang'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: Edit Project */}
      {editingProject && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await onSaveProject({
                id: sanitizeId(editingProject.id || editingProject.name || `proj-${Date.now()}`),
                developerId: editingProject.developerId || null,
                name: (editingProject.name || 'Proyek Baru').trim(),
                city: (editingProject.city || 'Indonesia').trim(),
                address: editingProject.address || '',
                description: editingProject.description || '',
                centerLng: Number(editingProject.centerLng) || 106.8548,
                centerLat: Number(editingProject.centerLat) || -6.5642,
                defaultZoom: Number(editingProject.defaultZoom) || 17.2,
                heroImage: editingProject.heroImage || '',
                highlights: editingProject.highlights || [],
              });
              setEditingProject(null);
            }}
            className="w-full max-w-xl max-h-[90vh] overflow-y-auto bg-white border border-[#E2E6E1] rounded-xl"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E6E1]">
              <h2 className="text-base font-semibold text-[#0F172A]">Informasi Proyek</h2>
              <button type="button" onClick={() => setEditingProject(null)} className="p-1.5 text-[#64748B]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <ImageFieldInput
                label="Foto Utama Proyek"
                value={editingProject.heroImage ?? ''}
                onChange={(nextUrl) => setEditingProject({ ...editingProject, heroImage: nextUrl })}
                aspectClass="aspect-[16/9]"
                placeholder="https://contoh.id/foto-proyek.jpg"
              />
              <div>
                <label className="block text-xs font-medium text-[#475569] mb-1">Pengembang</label>
                <select
                  value={editingProject.developerId ?? ''}
                  onChange={(e) =>
                    setEditingProject({ ...editingProject, developerId: e.target.value || null })
                  }
                  className="w-full px-3 py-2 text-xs border border-[#E2E6E1] rounded-lg bg-white"
                >
                  <option value="">-- Belum ditentukan --</option>
                  {developers.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#475569] mb-1">Nama Proyek</label>
                  <input
                    required
                    value={editingProject.name ?? ''}
                    onChange={(e) => setEditingProject({ ...editingProject, name: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-[#E2E6E1] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#475569] mb-1">Kota</label>
                  <input
                    required
                    value={editingProject.city ?? ''}
                    onChange={(e) => setEditingProject({ ...editingProject, city: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-[#E2E6E1] rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#475569] mb-1">Alamat Kawasan</label>
                <input
                  value={editingProject.address ?? ''}
                  onChange={(e) => setEditingProject({ ...editingProject, address: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-[#E2E6E1] rounded-lg"
                />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#475569] mb-1">Latitude</label>
                  <input
                    type="number"
                    step="0.0001"
                    value={editingProject.centerLat ?? -6.5642}
                    onChange={(e) => setEditingProject({ ...editingProject, centerLat: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-xs font-mono border border-[#E2E6E1] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#475569] mb-1">Longitude</label>
                  <input
                    type="number"
                    step="0.0001"
                    value={editingProject.centerLng ?? 106.8548}
                    onChange={(e) => setEditingProject({ ...editingProject, centerLng: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-xs font-mono border border-[#E2E6E1] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#475569] mb-1">Zoom</label>
                  <input
                    type="number"
                    step="0.1"
                    value={editingProject.defaultZoom ?? 17.2}
                    onChange={(e) => setEditingProject({ ...editingProject, defaultZoom: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-xs font-mono border border-[#E2E6E1] rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#475569] mb-1">Deskripsi Brosur</label>
                <textarea
                  rows={3}
                  value={editingProject.description ?? ''}
                  onChange={(e) => setEditingProject({ ...editingProject, description: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-[#E2E6E1] rounded-lg"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 px-6 py-4 border-t border-[#E2E6E1] bg-[#F7F8F6] rounded-b-xl">
              <button type="button" onClick={() => setEditingProject(null)} className="px-4 py-2 text-xs text-[#475569]">
                Batal
              </button>
              <button type="submit" className="px-4 py-2 text-xs font-medium text-white bg-[#3D6B57] rounded-lg">
                Simpan Proyek
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: Record Payment */}
      {showPaymentModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4">
          <form
            onSubmit={handleSubmitPayment}
            className="w-full max-w-md bg-white border border-[#E2E6E1] rounded-xl"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E6E1]">
              <h2 className="text-base font-semibold text-[#0F172A]">Catat Transaksi Pembayaran</h2>
              <button type="button" onClick={() => setShowPaymentModal(false)} className="p-1.5 text-[#64748B]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#475569] mb-1">Pilih Pemesanan Unit</label>
                <select
                  required
                  value={payBookingId}
                  onChange={(e) => setPayBookingId(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-[#E2E6E1] rounded-lg bg-white"
                >
                  {bookings.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.bookingCode} · Kavling {b.lotCode} ({b.buyerName})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#475569] mb-1">Jenis</label>
                  <select
                    value={payType}
                    onChange={(e) => setPayType(e.target.value as TransactionType)}
                    className="w-full px-3 py-2 text-xs border border-[#E2E6E1] rounded-lg bg-white"
                  >
                    {(Object.keys(TX_TYPE_LABEL) as TransactionType[]).map((t) => (
                      <option key={t} value={t}>{TX_TYPE_LABEL[t]}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#475569] mb-1">Status</label>
                  <select
                    value={payStatus}
                    onChange={(e) => setPayStatus(e.target.value as TransactionStatus)}
                    className="w-full px-3 py-2 text-xs border border-[#E2E6E1] rounded-lg bg-white"
                  >
                    <option value="verified">Terverifikasi</option>
                    <option value="pending">Menunggu</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#475569] mb-1">Nominal (Rp)</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={payAmount}
                    onChange={(e) => setPayAmount(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs font-mono border border-[#E2E6E1] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#475569] mb-1">Tanggal</label>
                  <input
                    type="date"
                    required
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono border border-[#E2E6E1] rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#475569] mb-1">Kanal Pembayaran</label>
                <input
                  required
                  value={payChannel}
                  onChange={(e) => setPayChannel(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-[#E2E6E1] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#475569] mb-1">Catatan Referensi</label>
                <input
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  placeholder="No. bukti transfer / referensi bank"
                  className="w-full px-3 py-2 text-xs border border-[#E2E6E1] rounded-lg"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 px-6 py-4 border-t border-[#E2E6E1] bg-[#F7F8F6] rounded-b-xl">
              <button type="button" onClick={() => setShowPaymentModal(false)} className="px-4 py-2 text-xs text-[#475569]">
                Batal
              </button>
              <button type="submit" className="px-4 py-2 text-xs font-medium text-white bg-[#3D6B57] rounded-lg">
                Simpan Transaksi
              </button>
            </div>
          </form>
        </div>
      )}
      {/* MODAL: Add / Edit Cluster with Default View Toggle */}
      {editingCluster && onSaveCluster && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setSavingCluster(true);
              try {
                await onSaveCluster({
                  id: sanitizeId(editingCluster.id || `cls-${editingCluster.projectId}-${editingCluster.code}`),
                  projectId: editingCluster.projectId || projects[0]?.id || '',
                  name: (editingCluster.name || '').trim(),
                  code: (editingCluster.code || '').trim().toUpperCase(),
                  description: editingCluster.description?.trim() || undefined,
                  centerLng: Number(editingCluster.centerLng) || 100.401205,
                  centerLat: Number(editingCluster.centerLat) || -0.902037,
                  defaultZoom: Number(editingCluster.defaultZoom) || 17.5,
                  isDefault: Boolean(editingCluster.isDefault),
                  boundaryPoints: editingCluster.boundaryPoints,
                });
                setEditingCluster(null);
              } finally {
                setSavingCluster(false);
              }
            }}
            className="w-full max-w-md bg-white border border-[#E2E6E1] rounded-xl shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E6E1]">
              <h2 className="text-base font-semibold text-[#0F172A]">Data Cluster</h2>
              <button type="button" onClick={() => setEditingCluster(null)} className="p-1.5 text-[#64748B]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4 text-xs">
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block font-medium text-[#475569] mb-1">Nama Cluster</label>
                  <input
                    required
                    value={editingCluster.name ?? ''}
                    onChange={(e) => setEditingCluster({ ...editingCluster, name: e.target.value })}
                    placeholder="Contoh: Cluster Akasia"
                    className="w-full px-3 py-2 border border-[#E2E6E1] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#475569] mb-1">Kode</label>
                  <input
                    required
                    value={editingCluster.code ?? ''}
                    onChange={(e) =>
                      setEditingCluster({ ...editingCluster, code: e.target.value.toUpperCase() })
                    }
                    placeholder="AK"
                    className="w-full px-3 py-2 border border-[#E2E6E1] rounded-lg font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-[#475569] mb-1">Latitude</label>
                  <input
                    type="number"
                    step="0.000001"
                    value={editingCluster.centerLat ?? -0.902037}
                    onChange={(e) =>
                      setEditingCluster({ ...editingCluster, centerLat: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 font-mono border border-[#E2E6E1] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#475569] mb-1">Longitude</label>
                  <input
                    type="number"
                    step="0.000001"
                    value={editingCluster.centerLng ?? 100.401205}
                    onChange={(e) =>
                      setEditingCluster({ ...editingCluster, centerLng: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 font-mono border border-[#E2E6E1] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#475569] mb-1">Zoom</label>
                  <input
                    type="number"
                    step="0.1"
                    value={editingCluster.defaultZoom ?? 17.5}
                    onChange={(e) =>
                      setEditingCluster({ ...editingCluster, defaultZoom: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 font-mono border border-[#E2E6E1] rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block font-medium text-[#475569] mb-1">Deskripsi</label>
                <textarea
                  rows={2}
                  value={editingCluster.description ?? ''}
                  onChange={(e) => setEditingCluster({ ...editingCluster, description: e.target.value })}
                  className="w-full px-3 py-2 border border-[#E2E6E1] rounded-lg"
                />
              </div>
              <label className="flex items-start gap-2.5 p-3 bg-[#EAF1ED] border border-[#C6D8CE] rounded-lg cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={Boolean(editingCluster.isDefault)}
                  onChange={(e) => setEditingCluster({ ...editingCluster, isDefault: e.target.checked })}
                  className="mt-0.5 accent-[#3D6B57]"
                />
                <span>
                  <span className="block font-semibold text-[#244235]">
                    Jadikan tampilan default proyek
                  </span>
                  <span className="block text-[11px] text-[#3D6B57] mt-0.5">
                    Saat membuka peta proyek ini, kamera langsung mengarah ke koordinat dan zoom cluster ini.
                  </span>
                </span>
              </label>
            </div>
            <div className="flex justify-end gap-2 px-6 py-4 border-t border-[#E2E6E1] bg-[#F7F8F6]">
              <button
                type="button"
                onClick={() => setEditingCluster(null)}
                className="px-4 py-2 text-xs text-[#475569]"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingCluster}
                className="px-4 py-2 text-xs font-medium text-white bg-[#3D6B57] hover:bg-[#2F5444] rounded-lg disabled:opacity-60"
              >
                {savingCluster ? 'Menyimpan...' : 'Simpan Cluster'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: Typed-Name Delete Confirmation for Project / Cluster */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md bg-white border border-[#E2E6E1] rounded-xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E6E1]">
              <h2 className="text-base font-semibold text-[#0F172A]">
                Hapus{' '}
                {deleteTarget.kind === 'developer'
                  ? 'Pengembang'
                  : deleteTarget.kind === 'project'
                    ? 'Proyek'
                    : 'Cluster'}
              </h2>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="p-1 text-[#64748B] hover:text-[#0F172A]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4 text-xs text-[#475569]">
              <p className="leading-relaxed">
                Tindakan ini <strong className="text-red-700">tidak dapat dibatalkan</strong>.{' '}
                {deleteTarget.summary}
              </p>
              <div>
                <label className="block font-medium text-[#0F172A] mb-1.5">
                  Ketik <span className="font-mono font-bold text-red-700">{deleteTarget.name}</span> untuk konfirmasi:
                </label>
                <input
                  type="text"
                  autoFocus
                  value={deleteConfirmText}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                  placeholder={deleteTarget.name}
                  className="w-full px-3 py-2 border border-[#E2E6E1] rounded-lg focus:outline-none focus:border-red-600"
                />
              </div>
              {deleteTargetError && (
                <p className="text-[11px] text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
                  {deleteTargetError}
                </p>
              )}
            </div>
            <div className="flex justify-end gap-2 px-6 py-3.5 border-t border-[#E2E6E1] bg-[#F7F8F6]">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-xs font-medium text-[#475569]"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deletingTarget || deleteConfirmText.trim() !== deleteTarget.name.trim()}
                onClick={async () => {
                  setDeletingTarget(true);
                  setDeleteTargetError('');
                  try {
                    if (deleteTarget.kind === 'developer' && onDeleteDeveloper) {
                      await onDeleteDeveloper(deleteTarget.id, deleteConfirmText.trim());
                    } else if (deleteTarget.kind === 'project' && onDeleteProject) {
                      await onDeleteProject(deleteTarget.id, deleteConfirmText.trim());
                    } else if (deleteTarget.kind === 'cluster' && onDeleteCluster) {
                      await onDeleteCluster(deleteTarget.id, deleteConfirmText.trim());
                    }
                    setDeleteTarget(null);
                  } catch (err) {
                    setDeleteTargetError(
                      err instanceof Error ? err.message : 'Gagal menghapus data.',
                    );
                  } finally {
                    setDeletingTarget(false);
                  }
                }}
                className="px-4 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 rounded-lg disabled:opacity-40"
              >
                {deletingTarget ? 'Menghapus...' : 'Hapus Permanen'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
