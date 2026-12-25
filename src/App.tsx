import { useCallback, useEffect, useMemo, useState } from 'react';
import { LogOut, Menu, X } from 'lucide-react';
import {
  addGlobalRoadSegmentApi,
  createBookingApi,
  createTransactionApi,
  createUserApi,
  deleteClusterApi,
  deleteCustomLayerApi,
  deleteDeveloperApi,
  deleteHouseTypeApi,
  deleteLotApi,
  deleteProjectApi,
  deleteGlobalRoadSegmentApi,
  fetchAllUsersApi,
  fetchBookingsApi,
  fetchCatalogBundle,
  fetchSitePagesApi,
  fetchTransactionsApi,
  importOsmPbfDirectApi,
  refreshDefaultOsmBrightLayersApi,
  saveClusterApi,
  saveCustomLayerApi,
  saveDeveloperApi,
  saveHouseTypeApi,
  saveLotApi,
  saveProjectApi,
  saveSitePageApi,
  seedCatalogApi,
  signOutSession,
  updateBookingStatusApi,
  updateCustomLayerMetaApi,
  updateGlobalRoadSegmentApi,
  updateUserRoleApi,
  verifyTransactionApi,
} from './lib/api';
import { INITIAL_CUSTOM_LAYERS } from './data/catalogSeed';
import { DEFAULT_SITE_PAGES } from './data/defaultSitePages';
import type {
  AppView,
  Booking,
  BookingStatus,
  Cluster,
  CustomLayer,
  Developer,
  FinancialTransaction,
  HouseType,
  KprSchemeSnapshot,
  LayerCategory,
  Lot,
  PaymentMethod,
  Project,
  SitePage,
  SitePageSlug,
  TransactionStatus,
  TransactionType,
  UserProfile,
  UserRole,
} from './types/domain';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LotMapView } from './components/LotMapView';
import { BrochureView } from './components/BrochureView';
import { KprSimulatorView } from './components/KprSimulatorView';
import { MyBookingsView } from './components/MyBookingsView';
import { AdminDashboardView } from './components/AdminDashboardView';
import { InfoPageView } from './components/InfoPageView';
import { BookingModal } from './components/BookingModal';
import { AuthModal } from './components/AuthModal';
import { GeoImportModal, type SaveLayerPayload } from './components/GeoImportModal';

function AppShell() {
  const [view, setView] = useState<AppView>('map');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileHeaderVisible, setMobileHeaderVisible] = useState(false);

  // Auth state (token kept strictly in JS memory via src/lib/api.ts)
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [showAuthModal, setShowAuthModal] = useState(false);

  // Catalog & PostGIS/Redis state
  const [developers, setDevelopers] = useState<Developer[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [clusters, setClusters] = useState<Cluster[]>([]);
  const [houseTypes, setHouseTypes] = useState<HouseType[]>([]);
  const [lots, setLots] = useState<Lot[]>([]);
  const [customLayers, setCustomLayers] = useState<CustomLayer[]>([]);
  const [sitePages, setSitePages] = useState<SitePage[]>(DEFAULT_SITE_PAGES);
  const [isPersisted, setIsPersisted] = useState(false);
  const [mvtEnabled, setMvtEnabled] = useState(false);
  const [tileRevision, setTileRevision] = useState(1);
  const [catalogLoading, setCatalogLoading] = useState(true);

  // Role-scoped data state
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [transactions, setTransactions] = useState<FinancialTransaction[]>([]);
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [privateLoading, setPrivateLoading] = useState(false);

  // Selection & modals
  const [activeProjectId, setActiveProjectId] = useState<string>('');
  const [selectedLotId, setSelectedLotId] = useState<string | null>(null);
  const [focusDeveloperId, setFocusDeveloperId] = useState<string | null>(null);
  const [bookingLot, setBookingLot] = useState<Lot | null>(null);
  const [attachedKpr, setAttachedKpr] = useState<KprSchemeSnapshot | null>(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [pendingBounds, setPendingBounds] = useState<number[] | null>(null);

  // Toast feedback
  const [toast, setToast] = useState<{ kind: 'success' | 'error'; message: string } | null>(null);

  const showToast = useCallback((kind: 'success' | 'error', message: string) => {
    setToast({ kind, message });
    window.setTimeout(() => {
      setToast((curr) => (curr?.message === message ? null : curr));
    }, 4500);
  }, []);

  const handleFriendlyError = useCallback(
    (err: unknown, fallback: string) => {
      const msg = err instanceof Error ? err.message : fallback;
      showToast('error', msg || fallback);
    },
    [showToast],
  );

  // Initial public catalog fetch (served via Redis-cached PostgreSQL API when connected)
  const loadCatalog = useCallback(async () => {
    setCatalogLoading(true);
    try {
      const bundle = await fetchCatalogBundle();
      setDevelopers(bundle.developers ?? []);
      setProjects(bundle.projects);
      setClusters(bundle.clusters);
      setHouseTypes(bundle.houseTypes);
      setLots(bundle.lots);
      setCustomLayers(bundle.customLayers);
      setIsPersisted(bundle.isPersisted);
      setMvtEnabled(bundle.mvtEnabled);
      setTileRevision((r) => r + 1);
      setActiveProjectId((curr) =>
        curr && bundle.projects.some((p) => p.id === curr) ? curr : bundle.projects[0]?.id ?? '',
      );
    } finally {
      setCatalogLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCatalog();
    fetchSitePagesApi().then((loaded) => setSitePages(loaded));
  }, [loadCatalog]);

  // Load role-scoped bookings / transactions / users after login
  const loadPrivateData = useCallback(async () => {
    if (!userProfile || !isPersisted) return;
    setPrivateLoading(true);
    try {
      const [bkRows, txRows] = await Promise.all([fetchBookingsApi(), fetchTransactionsApi()]);
      setBookings(bkRows);
      setTransactions(txRows);
      if (userProfile.role === 'admin') {
        const users = await fetchAllUsersApi();
        setAllUsers(users);
      }
    } catch (err) {
      handleFriendlyError(err, 'Gagal memuat data pemesanan.');
    } finally {
      setPrivateLoading(false);
    }
  }, [userProfile, isPersisted, handleFriendlyError]);

  useEffect(() => {
    void loadPrivateData();
  }, [loadPrivateData]);

  const selectedLot = useMemo(
    () => lots.find((l) => l.id === selectedLotId) ?? null,
    [lots, selectedLotId],
  );

  const handleRequireLogin = async () => {
    setShowAuthModal(true);
  };

  const handleAuthenticated = (user: UserProfile, isBootstrap?: boolean) => {
    setUserProfile(user);
    showToast(
      'success',
      isBootstrap
        ? `Akun Admin pertama (${user.email}) berhasil dibuat.`
        : `Selamat datang, ${user.displayName}.`,
    );
  };

  const handleLogout = async () => {
    await signOutSession();
    setUserProfile(null);
    setBookings([]);
    setTransactions([]);
    setAllUsers([]);
    setView('map');
    showToast('success', 'Anda telah keluar dari akun.');
  };

  const handleSeedDatabase = async () => {
    if (!userProfile || !isPersisted) return;
    try {
      await seedCatalogApi();
      await loadCatalog();
      showToast('success', 'Data awal berhasil disimpan ke PostgreSQL + PostGIS.');
    } catch (err) {
      handleFriendlyError(err, 'Gagal menyimpan data awal ke database.');
    }
  };

  const handleDirectImportOsmPbf = async (params: {
    projectId: string;
    name: string;
    categories: LayerCategory[];
    isGlobal?: boolean;
    buffer: Blob | File | ArrayBuffer;
  }) => {
    const res = await importOsmPbfDirectApi(params);
    setCustomLayers((prev) => [...prev, ...res.layers]);
    if (params.isGlobal === false) {
      setActiveProjectId(params.projectId);
    }
    setTileRevision((r) => r + 1);
    if (res.bbox) setPendingBounds(res.bbox);
    showToast(
      'success',
      `${res.layers.length} layer OSM Bright (${res.totalFeatures} fitur) berhasil disimpan ke PostGIS${params.isGlobal === false ? '' : ' (Global untuk semua proyek)'} & Redis diperbarui.`,
    );
    return { layers: res.layers, totalFeatures: res.totalFeatures, bbox: res.bbox };
  };

  const handleSaveLayers = async (
    payloads: SaveLayerPayload[],
    bbox?: number[] | null,
  ): Promise<CustomLayer[]> => {
    const saved: CustomLayer[] = [];
    let runningCount = customLayers.filter((l) => l.projectId === payloads[0]?.projectId).length;
    for (const params of payloads) {
      runningCount += 1;
      const zIndex = params.zIndexOverride ?? runningCount;
      const isGlobal = Boolean(params.isGlobal);
      let savedLayer: CustomLayer;
      if (userProfile?.role === 'admin' && isPersisted) {
        savedLayer = await saveCustomLayerApi({
          projectId: params.projectId,
          name: params.name,
          sourceType: params.sourceType,
          category: params.category,
          color: params.color,
          fillOpacity: params.fillOpacity,
          lineWidth: params.lineWidth,
          visible: true,
          zIndex,
          isGlobal,
          features: params.features,
        });
      } else {
        savedLayer = {
          id: `local-layer-${Date.now()}-${runningCount}`,
          projectId: params.projectId,
          name: params.name,
          sourceType: params.sourceType,
          category: params.category,
          color: params.color,
          fillOpacity: params.fillOpacity,
          lineWidth: params.lineWidth,
          visible: true,
          zIndex,
          isGlobal,
          featureCount: params.features.length,
          createdBy: userProfile?.uid ?? 'local',
          features: params.features,
        };
      }
      saved.push(savedLayer);
    }

    if (saved.length > 0) {
      setCustomLayers((prev) => [...prev, ...saved]);
      if (!saved[0].isGlobal) {
        setActiveProjectId(saved[0].projectId);
      }
      setTileRevision((r) => r + 1);
      if (bbox) setPendingBounds(bbox);
      const totalFeat = saved.reduce((acc, l) => acc + l.featureCount, 0);
      showToast('success', `${saved.length} layer (${totalFeat} fitur) berhasil ditambahkan ke peta.`);
    }
    return saved;
  };

  const handleRefreshDefaultLayers = async () => {
    if (!userProfile) return;
    try {
      if (isPersisted) {
        await refreshDefaultOsmBrightLayersApi();
        await loadCatalog();
      } else {
        const defaultIds = new Set(INITIAL_CUSTOM_LAYERS.map((l) => l.id));
        setCustomLayers((prev) => [
          ...INITIAL_CUSTOM_LAYERS,
          ...prev.filter((l) => !defaultIds.has(l.id)),
        ]);
      }
      showToast('success', 'Layer OSM Bright bawaan berhasil diperbarui.');
    } catch (err) {
      handleFriendlyError(err, 'Gagal memperbarui layer OSM Bright.');
    }
  };

  const handleToggleLayerVisibility = async (layerId: string, visible: boolean) => {
    setCustomLayers((prev) => prev.map((l) => (l.id === layerId ? { ...l, visible } : l)));
    if (userProfile?.role === 'admin' && isPersisted && !layerId.startsWith('local-')) {
      try {
        await updateCustomLayerMetaApi(layerId, { visible });
        setTileRevision((r) => r + 1);
      } catch (err) {
        handleFriendlyError(err, 'Gagal memperbarui visibilitas layer.');
      }
    }
  };

  const handleChangeLayerOpacity = (layerId: string, fillOpacity: number) => {
    setCustomLayers((prev) => prev.map((l) => (l.id === layerId ? { ...l, fillOpacity } : l)));
    if (userProfile?.role === 'admin' && isPersisted && !layerId.startsWith('local-')) {
      void updateCustomLayerMetaApi(layerId, { fillOpacity }).catch(() => undefined);
    }
  };

  const handleDeleteLayer = async (layerId: string) => {
    setCustomLayers((prev) => prev.filter((l) => l.id !== layerId));
    if (userProfile?.role === 'admin' && isPersisted && !layerId.startsWith('local-')) {
      try {
        await deleteCustomLayerApi(layerId);
        setTileRevision((r) => r + 1);
        showToast('success', 'Layer berhasil dihapus.');
      } catch (err) {
        handleFriendlyError(err, 'Gagal menghapus layer.');
      }
    }
  };

  const handleMoveLayerOrder = async (layerId: string, dir: 'up' | 'down') => {
    const layer = customLayers.find((l) => l.id === layerId);
    if (!layer) return;
    const sameProj = customLayers
      .filter((l) => l.projectId === layer.projectId)
      .sort((a, b) => a.zIndex - b.zIndex);
    const idx = sameProj.findIndex((l) => l.id === layerId);
    const targetIdx = dir === 'up' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= sameProj.length) return;
    const other = sameProj[targetIdx];
    setCustomLayers((prev) =>
      prev.map((l) => {
        if (l.id === layer.id) return { ...l, zIndex: other.zIndex };
        if (l.id === other.id) return { ...l, zIndex: layer.zIndex };
        return l;
      }),
    );
    if (userProfile?.role === 'admin' && isPersisted && !layer.id.startsWith('local-')) {
      try {
        await Promise.all([
          updateCustomLayerMetaApi(layer.id, { zIndex: other.zIndex }),
          updateCustomLayerMetaApi(other.id, { zIndex: layer.zIndex }),
        ]);
        setTileRevision((r) => r + 1);
      } catch (err) {
        handleFriendlyError(err, 'Gagal memperbarui urutan layer.');
      }
    }
  };

  const handleSubmitBooking = async (payload: {
    lot: Lot;
    buyerName: string;
    buyerEmail: string;
    buyerPhone: string;
    paymentMethod: PaymentMethod;
    bookingFee: number;
    paymentChannel: string;
    kprScheme?: KprSchemeSnapshot | null;
    notes: string;
  }) => {
    if (!userProfile) throw new Error('Silakan masuk terlebih dahulu.');
    const result = await createBookingApi({
      lotId: payload.lot.id,
      buyerName: payload.buyerName,
      buyerPhone: payload.buyerPhone,
      paymentMethod: payload.paymentMethod,
      bookingFee: payload.bookingFee,
      kprScheme: payload.kprScheme,
      notes: payload.notes,
    });
    setLots((prev) =>
      prev.map((l) =>
        l.id === payload.lot.id ? { ...l, status: 'booked', activeBookingId: result.booking.id } : l,
      ),
    );
    setBookings((prev) => [result.booking, ...prev]);
    setTransactions((prev) => [result.transaction, ...prev]);
    showToast('success', `Booking ${result.booking.bookingCode} berhasil dicatat.`);
    return result;
  };

  const handleUpdateBookingStatus = async (
    booking: Booking,
    nextStatus: BookingStatus,
    notes?: string,
  ) => {
    if (!userProfile) return;
    const isStaff = userProfile.role === 'admin' || userProfile.role === 'sales';
    try {
      await updateBookingStatusApi(booking.id, nextStatus, notes);
      setBookings((prev) => prev.map((b) => (b.id === booking.id ? { ...b, status: nextStatus } : b)));
      if (isStaff || nextStatus === 'cancelled') {
        const nextLotStatus =
          nextStatus === 'akad_sold' ? 'sold' : nextStatus === 'cancelled' ? 'available' : 'booked';
        setLots((prev) =>
          prev.map((l) =>
            l.id === booking.lotId
              ? { ...l, status: nextLotStatus, activeBookingId: nextStatus === 'cancelled' ? null : booking.id }
              : l,
          ),
        );
      }
      showToast('success', `Status pemesanan ${booking.bookingCode} diperbarui.`);
    } catch (err) {
      handleFriendlyError(err, 'Gagal memperbarui status pemesanan.');
    }
  };

  const handleSaveLot = async (lot: Omit<Lot, 'createdAt' | 'updatedAt'>) => {
    try {
      if (isPersisted) {
        await saveLotApi(lot);
        setTileRevision((r) => r + 1);
      }
      setLots((prev) => {
        const exists = prev.some((l) => l.id === lot.id);
        return exists ? prev.map((l) => (l.id === lot.id ? { ...l, ...lot } : l)) : [...prev, lot as Lot];
      });
      showToast('success', `Kavling ${lot.code} berhasil disimpan.`);
    } catch (err) {
      handleFriendlyError(err, 'Gagal menyimpan data kavling.');
    }
  };

  const handleDeleteLot = async (lotId: string) => {
    try {
      if (isPersisted) {
        await deleteLotApi(lotId);
        setTileRevision((r) => r + 1);
      }
      setLots((prev) => prev.filter((l) => l.id !== lotId));
      if (selectedLotId === lotId) setSelectedLotId(null);
      showToast('success', 'Kavling berhasil dihapus.');
    } catch (err) {
      handleFriendlyError(err, 'Gagal menghapus kavling.');
    }
  };

  const handleSaveDeveloper = async (
    developer: Omit<Developer, 'createdAt' | 'updatedAt'>,
  ): Promise<Developer> => {
    let saved: Developer = developer as Developer;
    if (isPersisted && userProfile) {
      saved = await saveDeveloperApi(developer);
    }
    setDevelopers((prev) => {
      const exists = prev.some((d) => d.id === saved.id);
      return exists ? prev.map((d) => (d.id === saved.id ? saved : d)) : [...prev, saved];
    });
    showToast('success', `Pengembang "${saved.name}" berhasil disimpan.`);
    return saved;
  };

  const handleDeleteDeveloper = async (developerId: string, confirmName: string) => {
    if (isPersisted && userProfile) {
      await deleteDeveloperApi(developerId, confirmName);
    }
    setDevelopers((prev) => prev.filter((d) => d.id !== developerId));
    setProjects((prev) =>
      prev.map((p) => (p.developerId === developerId ? { ...p, developerId: null } : p)),
    );
    if (focusDeveloperId === developerId) {
      setFocusDeveloperId(null);
    }
    showToast('success', `Pengembang "${confirmName}" berhasil dihapus.`);
  };

  const handleSaveProject = async (project: Omit<Project, 'createdAt' | 'updatedAt'>) => {
    try {
      if (isPersisted) {
        await saveProjectApi(project);
      }
      setProjects((prev) => {
        const exists = prev.some((p) => p.id === project.id);
        return exists
          ? prev.map((p) => (p.id === project.id ? { ...p, ...project } : p))
          : [...prev, project as Project];
      });
      showToast('success', `Proyek "${project.name}" berhasil disimpan.`);
    } catch (err) {
      handleFriendlyError(err, 'Gagal menyimpan data proyek.');
    }
  };

  const handleSaveCluster = async (
    cluster: Omit<Cluster, 'createdAt' | 'updatedAt'>,
  ): Promise<Cluster> => {
    let saved: Cluster = cluster as Cluster;
    if (isPersisted && userProfile) {
      saved = await saveClusterApi(cluster);
      setTileRevision((r) => r + 1);
    }
    setClusters((prev) => {
      const normalized = saved.isDefault
        ? prev.map((c) =>
            c.projectId === saved.projectId && c.id !== saved.id
              ? { ...c, isDefault: false }
              : c,
          )
        : prev;
      const exists = normalized.some((c) => c.id === saved.id);
      return exists
        ? normalized.map((c) => (c.id === saved.id ? saved : c))
        : [...normalized, saved];
    });
    showToast('success', `Cluster "${saved.name}" berhasil disimpan.`);
    return saved;
  };

  const handleDeleteProject = async (projectId: string, confirmName: string) => {
    if (isPersisted && userProfile) {
      await deleteProjectApi(projectId, confirmName);
      setTileRevision((r) => r + 1);
    }
    const remainingProjects = projects.filter((p) => p.id !== projectId);
    setProjects(remainingProjects);
    setClusters((prev) => prev.filter((c) => c.projectId !== projectId));
    setHouseTypes((prev) => prev.filter((h) => h.projectId !== projectId));
    setLots((prev) => prev.filter((l) => l.projectId !== projectId));
    setBookings((prev) => prev.filter((b) => b.projectId !== projectId));
    setTransactions((prev) => prev.filter((t) => t.projectId !== projectId));
    setCustomLayers((prev) =>
      prev
        .filter((ly) => ly.isGlobal || ly.projectId !== projectId)
        .map((ly) => (ly.isGlobal && ly.projectId === projectId ? { ...ly, projectId: '' } : ly)),
    );
    if (selectedLotId && lots.some((l) => l.id === selectedLotId && l.projectId === projectId)) {
      setSelectedLotId(null);
    }
    if (activeProjectId === projectId) {
      setActiveProjectId(remainingProjects[0]?.id ?? '');
    }
    showToast('success', `Proyek "${confirmName}" beserta seluruh data terkait berhasil dihapus.`);
  };

  const handleDeleteCluster = async (clusterId: string, confirmName: string) => {
    if (isPersisted && userProfile) {
      await deleteClusterApi(clusterId, confirmName);
      setTileRevision((r) => r + 1);
    }
    const deletedLotIds = new Set(lots.filter((l) => l.clusterId === clusterId).map((l) => l.id));
    setClusters((prev) => prev.filter((c) => c.id !== clusterId));
    setLots((prev) => prev.filter((l) => l.clusterId !== clusterId));
    setBookings((prev) => prev.filter((b) => b.clusterId !== clusterId));
    setTransactions((prev) => prev.filter((t) => !deletedLotIds.has(t.lotId)));
    if (selectedLotId && deletedLotIds.has(selectedLotId)) {
      setSelectedLotId(null);
    }
    showToast('success', `Cluster "${confirmName}" beserta kavling terkait berhasil dihapus.`);
  };

  const handleSaveHouseType = async (
    houseType: Omit<HouseType, 'createdAt' | 'updatedAt'>,
  ): Promise<HouseType> => {
    let saved: HouseType = houseType as HouseType;
    if (isPersisted && userProfile) {
      saved = await saveHouseTypeApi(houseType);
      setTileRevision((r) => r + 1);
    }
    setHouseTypes((prev) => {
      const exists = prev.some((h) => h.id === saved.id);
      return exists ? prev.map((h) => (h.id === saved.id ? saved : h)) : [...prev, saved];
    });
    showToast('success', `Tipe rumah "${saved.name}" berhasil disimpan.`);
    return saved;
  };

  const handleDeleteHouseType = async (houseTypeId: string) => {
    const usedCount = lots.filter((l) => l.houseTypeId === houseTypeId).length;
    if (usedCount > 0) {
      const msg = `Tipe rumah masih dipakai oleh ${usedCount} kavling. Pindahkan kavling ke tipe lain terlebih dahulu.`;
      showToast('error', msg);
      throw new Error(msg);
    }
    try {
      if (isPersisted && userProfile) {
        await deleteHouseTypeApi(houseTypeId);
        setTileRevision((r) => r + 1);
      }
      setHouseTypes((prev) => prev.filter((h) => h.id !== houseTypeId));
      showToast('success', 'Tipe rumah berhasil dihapus.');
    } catch (err) {
      handleFriendlyError(err, 'Gagal menghapus tipe rumah.');
      throw err;
    }
  };

  const handleAddGlobalRoadSegment = async (params: {
    projectId: string;
    name: string;
    kind: string;
    coords: { lng: number; lat: number }[];
  }): Promise<CustomLayer> => {
    if (isPersisted && userProfile) {
      const res = await addGlobalRoadSegmentApi(params);
      setCustomLayers((prev) => {
        const exists = prev.some((l) => l.id === res.layer.id);
        return exists
          ? prev.map((l) => (l.id === res.layer.id ? res.layer : l))
          : [...prev, res.layer];
      });
      setTileRevision((r) => r + 1);
      showToast(
        'success',
        params.name.trim()
          ? `Jalan "${params.name.trim()}" disimpan ke layer global.`
          : 'Ruas jalan baru disimpan ke layer global.',
      );
      return res.layer;
    }

    const globalId = 'custom-roads-global';
    const newFeature = {
      id: `road-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      geometryType: 'LineString' as const,
      category: 'road' as const,
      kind: params.kind || 'residential',
      name: params.name.trim() || undefined,
      coords: params.coords,
    };

    let resultingLayer: CustomLayer | null = null;
    setCustomLayers((prev) => {
      const existing = prev.find((l) => l.id === globalId);
      if (existing) {
        const nextFeatures = [...(existing.features ?? []), newFeature];
        resultingLayer = {
          ...existing,
          visible: true,
          isGlobal: true,
          featureCount: nextFeatures.length,
          features: nextFeatures,
        };
        return prev.map((l) => (l.id === globalId ? resultingLayer! : l));
      }
      resultingLayer = {
        id: globalId,
        projectId: params.projectId,
        name: 'Jalan Buatan (Global)',
        sourceType: 'manual',
        category: 'road',
        color: '#FFFFFF',
        fillOpacity: 0.95,
        lineWidth: 6,
        visible: true,
        zIndex: 4,
        isGlobal: true,
        featureCount: 1,
        createdBy: userProfile?.uid ?? 'local',
        features: [newFeature],
      };
      return [...prev, resultingLayer];
    });
    setTileRevision((r) => r + 1);
    showToast(
      'success',
      params.name.trim()
        ? `Jalan "${params.name.trim()}" ditambahkan ke layer global (mode pratinjau).`
        : 'Ruas jalan baru ditambahkan ke layer global (mode pratinjau).',
    );
      return (
      resultingLayer ?? {
        id: globalId,
        projectId: params.projectId,
        name: 'Jalan Buatan (Global)',
        sourceType: 'manual',
        category: 'road',
        color: '#FFFFFF',
        fillOpacity: 0.95,
        lineWidth: 6,
        visible: true,
        zIndex: 4,
        isGlobal: true,
        featureCount: 1,
        createdBy: userProfile?.uid ?? 'local',
        features: [newFeature],
      }
    );
  };

  const handleUpdateGlobalRoadSegment = async (params: {
    extId: string;
    name: string;
    kind: string;
    coords: { lng: number; lat: number }[];
  }) => {
    const globalId = 'custom-roads-global';
    if (isPersisted && userProfile) {
      const res = await updateGlobalRoadSegmentApi(params);
      if (res.layer) {
        setCustomLayers((prev) =>
          prev.map((l) => (l.id === globalId ? { ...l, ...res.layer! } : l)),
        );
      }
      setTileRevision((r) => r + 1);
      showToast(
        'success',
        params.name.trim()
          ? `Perubahan jalan "${params.name.trim()}" disimpan.`
          : 'Perubahan ruas jalan global disimpan.',
      );
      return res.segment;
    }

    setCustomLayers((prev) =>
      prev.map((l) => {
        if (l.id !== globalId) return l;
        const nextFeatures = (l.features ?? []).map((f) =>
          f.id === params.extId
            ? {
                ...f,
                name: params.name.trim() || undefined,
                kind: params.kind || 'residential',
                coords: params.coords,
              }
            : f,
        );
        return { ...l, features: nextFeatures, featureCount: nextFeatures.length };
      }),
    );
    setTileRevision((r) => r + 1);
    showToast(
      'success',
      params.name.trim()
        ? `Perubahan jalan "${params.name.trim()}" disimpan (mode pratinjau).`
        : 'Perubahan ruas jalan global disimpan (mode pratinjau).',
    );
    return {
      extId: params.extId,
      name: params.name.trim(),
      kind: params.kind || 'residential',
      coords: params.coords,
      lengthMeters: 0,
    };
  };

  const handleDeleteGlobalRoadSegment = async (extId: string) => {
    const globalId = 'custom-roads-global';
    if (isPersisted && userProfile) {
      const res = await deleteGlobalRoadSegmentApi(extId);
      if (res.layer) {
        setCustomLayers((prev) =>
          prev.map((l) => (l.id === globalId ? { ...l, ...res.layer! } : l)),
        );
      }
      setTileRevision((r) => r + 1);
      showToast('success', 'Ruas jalan global berhasil dihapus.');
      return;
    }

    setCustomLayers((prev) =>
      prev.map((l) => {
        if (l.id !== globalId) return l;
        const nextFeatures = (l.features ?? []).filter((f) => f.id !== extId);
        return { ...l, features: nextFeatures, featureCount: nextFeatures.length };
      }),
    );
    setTileRevision((r) => r + 1);
    showToast('success', 'Ruas jalan global dihapus (mode pratinjau).');
  };

  const handleRecordPayment = async (params: {
    booking: Booking;
    type: TransactionType;
    amount: number;
    paymentChannel: string;
    status: TransactionStatus;
    referenceNote: string;
    transactionDate: string;
  }) => {
    if (!userProfile) return;
    try {
      const tx = await createTransactionApi({
        bookingId: params.booking.id,
        type: params.type,
        amount: params.amount,
        paymentChannel: params.paymentChannel,
        status: params.status,
        referenceNote: params.referenceNote,
        transactionDate: params.transactionDate,
      });
      setTransactions((prev) => [tx, ...prev]);
      showToast('success', `Transaksi ${tx.txCode} berhasil dicatat.`);
    } catch (err) {
      handleFriendlyError(err, 'Gagal mencatat pembayaran.');
    }
  };

  const handleVerifyTransaction = async (txId: string, status: TransactionStatus) => {
    try {
      await verifyTransactionApi(txId, status);
      setTransactions((prev) => prev.map((t) => (t.id === txId ? { ...t, status } : t)));
      showToast('success', `Status transaksi diperbarui menjadi ${status}.`);
    } catch (err) {
      handleFriendlyError(err, 'Gagal memverifikasi transaksi.');
    }
  };

  const handleUpdateUserRole = async (uid: string, role: UserRole) => {
    try {
      await updateUserRoleApi(uid, role);
      setAllUsers((prev) => prev.map((u) => (u.uid === uid ? { ...u, role } : u)));
      showToast('success', 'Peran pengguna berhasil diperbarui.');
    } catch (err) {
      handleFriendlyError(err, 'Gagal memperbarui peran pengguna.');
    }
  };

  const handleCreateUser = async (params: {
    displayName: string;
    email: string;
    phone?: string;
    address?: string;
    lat?: number | null;
    lng?: number | null;
    role: UserRole;
    password: string;
  }): Promise<UserProfile> => {
    let created: UserProfile;
    if (isPersisted && userProfile) {
      created = await createUserApi(params);
    } else {
      created = {
        uid: `local-usr-${Date.now()}`,
        email: params.email.trim().toLowerCase(),
        displayName: params.displayName.trim(),
        phone: params.phone?.trim() || undefined,
        address: params.address?.trim() || undefined,
        lat: params.lat ?? null,
        lng: params.lng ?? null,
        role: params.role,
        createdAt: new Date().toISOString(),
      };
    }
    setAllUsers((prev) => [created, ...prev]);
    showToast('success', `Pengguna "${created.displayName}" berhasil ditambahkan.`);
    return created;
  };

  const handleSaveSitePage = async (params: {
    slug: SitePageSlug;
    title: string;
    subtitle: string;
    content: string;
  }): Promise<SitePage> => {
    let saved: SitePage;
    if (isPersisted && userProfile?.role === 'admin') {
      saved = await saveSitePageApi(params);
    } else {
      saved = {
        slug: params.slug,
        title: params.title,
        subtitle: params.subtitle,
        content: params.content,
        updatedBy: userProfile?.displayName || 'Administrator',
        updatedAt: new Date().toISOString(),
      };
    }
    setSitePages((prev) => prev.map((p) => (p.slug === saved.slug ? saved : p)));
    showToast('success', `Halaman "${saved.title}" berhasil diperbarui.`);
    return saved;
  };

  const canAccessDashboard = userProfile?.role === 'admin' || userProfile?.role === 'sales';

  const navItems: { id: AppView; label: string }[] = [
    { id: 'map', label: 'Peta Kavling' },
    { id: 'brochure', label: 'Brosur' },
    { id: 'kpr', label: 'Simulasi KPR' },
    { id: 'bookings', label: 'Pesanan' },
    ...(canAccessDashboard ? [{ id: 'admin' as const, label: 'Dashboard' }] : []),
  ];

  const infoNavItems: { id: SitePageSlug; label: string }[] = [
    { id: 'about', label: 'Tentang Kami' },
    { id: 'terms', label: 'Syarat & Ketentuan' },
    { id: 'privacy', label: 'Kebijakan Privasi' },
  ];

  const isInfoView = view === 'about' || view === 'terms' || view === 'privacy';

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F8F6] text-[#0F172A]">
      {/* Strict 3-Zone Top Bar (auto-hidden on mobile map view) */}
      <header
        className={`no-print z-40 h-16 bg-white border-b border-[#E2E6E1] px-4 lg:px-8 flex items-center justify-between gap-8 transition-transform duration-200 ease-out motion-reduce:transition-none md:sticky md:top-0 md:translate-y-0 ${
          view === 'map'
            ? mobileHeaderVisible
              ? 'fixed inset-x-0 top-0 translate-y-0 md:sticky'
              : 'fixed inset-x-0 top-0 -translate-y-full pointer-events-none md:pointer-events-auto md:translate-y-0 md:sticky'
            : 'sticky top-0 translate-y-0'
        }`}
      >
        <button
          type="button"
          onClick={() => {
            setView('map');
            setMobileHeaderVisible(false);
            setMobileMenuOpen(false);
          }}
          className="text-lg font-bold tracking-tight text-[#0F172A] whitespace-nowrap shrink-0 cursor-pointer"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          NusaLahan
        </button>

        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#475569]">
          {navItems.map((item) => {
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setView(item.id)}
                className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active ? 'text-[#0F172A] border-[#3D6B57]' : 'border-transparent hover:text-[#0F172A]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          {userProfile ? (
            <button
              type="button"
              onClick={handleLogout}
              title={`Keluar (${userProfile.email})`}
              className="px-3.5 py-2 text-xs font-medium text-[#0F172A] bg-[#F0F3F0] hover:bg-[#E2E6E1] rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <span className="max-w-[120px] truncate">{userProfile.displayName.split(' ')[0]}</span>
              <LogOut className="w-3.5 h-3.5 text-[#475569]" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowAuthModal(true)}
              className="px-4 py-2 text-xs font-medium text-white bg-[#3D6B57] hover:bg-[#2F5444] rounded-lg whitespace-nowrap shrink-0 transition-colors"
            >
              Masuk
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="md:hidden min-h-[44px] min-w-[44px] flex items-center justify-center text-[#475569] hover:text-[#0F172A]"
            aria-label="Menu navigasi"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </header>

      {mobileMenuOpen && (view !== 'map' || mobileHeaderVisible) && (
        <div
          className={`no-print md:hidden bg-white border-b border-[#E2E6E1] px-4 py-3 space-y-3 ${
            view === 'map' ? 'fixed inset-x-0 top-16 z-40 shadow-md' : ''
          }`}
        >
          <div className="flex flex-wrap gap-2">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setView(item.id);
                  setMobileMenuOpen(false);
                  if (item.id === 'map') {
                    setMobileHeaderVisible(false);
                  }
                }}
                className={`px-3 py-2 text-xs font-medium rounded-lg ${
                  view === item.id ? 'bg-[#EAF1ED] text-[#244235]' : 'text-[#475569] hover:bg-[#F7F8F6]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="pt-2.5 border-t border-[#E2E6E1] flex flex-wrap items-center gap-x-4 gap-y-2">
            {infoNavItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setView(item.id);
                  setMobileMenuOpen(false);
                  setMobileHeaderVisible(false);
                }}
                className={`text-xs font-medium ${
                  view === item.id ? 'text-[#244235] underline underline-offset-4' : 'text-[#64748B] hover:text-[#0F172A]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <main className="flex-1">
        {catalogLoading ? (
          <div className="flex items-center justify-center h-[60vh] text-sm text-[#64748B]">
            Memuat data kawasan dan peta kavling...
          </div>
        ) : view === 'map' ? (
          <LotMapView
            developers={developers}
            projects={projects}
            clusters={clusters}
            houseTypes={houseTypes}
            lots={lots}
            customLayers={customLayers}
            mvtEnabled={mvtEnabled}
            tileRevision={tileRevision}
            activeProjectId={activeProjectId}
            onChangeProject={(id) => {
              setActiveProjectId(id);
              setSelectedLotId(null);
            }}
            selectedLotId={selectedLotId}
            onSelectLot={setSelectedLotId}
            onSimulateKpr={(lot) => {
              setSelectedLotId(lot.id);
              setView('kpr');
            }}
            onBookLot={(lot) => {
              setAttachedKpr(null);
              setBookingLot(lot);
            }}
            onToggleLayerVisibility={handleToggleLayerVisibility}
            mobileHeaderVisible={mobileHeaderVisible}
            onToggleMobileHeader={() => {
              setMobileHeaderVisible((prev) => {
                const next = !prev;
                if (!next) setMobileMenuOpen(false);
                return next;
              });
            }}
            onOpenInfoPage={(slug) => {
              setView(slug);
              setMobileMenuOpen(false);
              setMobileHeaderVisible(false);
            }}
            focusDeveloperId={focusDeveloperId}
            onClearFocusDeveloper={() => setFocusDeveloperId(null)}
          />
        ) : view === 'brochure' ? (
          <BrochureView
            projects={projects}
            clusters={clusters}
            houseTypes={houseTypes}
            lots={lots}
            activeProjectId={activeProjectId}
            onChangeProject={setActiveProjectId}
            onExploreOnMap={(projectId, lotId) => {
              setActiveProjectId(projectId);
              if (lotId) setSelectedLotId(lotId);
              setView('map');
            }}
            onSimulateKpr={(lot) => {
              setSelectedLotId(lot.id);
              setView('kpr');
            }}
          />
        ) : view === 'kpr' ? (
          <KprSimulatorView
            lots={lots}
            projects={projects}
            houseTypes={houseTypes}
            selectedLot={selectedLot}
            onSelectLot={(id) => setSelectedLotId(id || null)}
            onProceedToBooking={(lot, scheme) => {
              setAttachedKpr(scheme);
              setBookingLot(lot);
            }}
          />
        ) : view === 'bookings' ? (
          <MyBookingsView
            userProfile={userProfile}
            bookings={bookings}
            transactions={transactions}
            projects={projects}
            loading={privateLoading}
            onRequireLogin={handleRequireLogin}
            onUpdateBookingStatus={handleUpdateBookingStatus}
          />
        ) : isInfoView ? (
          <InfoPageView
            slug={view}
            pages={sitePages}
            onSelectPage={(slug) => setView(slug)}
            onBackToMap={() => setView('map')}
          />
        ) : !canAccessDashboard ? (
          <LotMapView
            developers={developers}
            projects={projects}
            clusters={clusters}
            houseTypes={houseTypes}
            lots={lots}
            customLayers={customLayers}
            mvtEnabled={mvtEnabled}
            tileRevision={tileRevision}
            activeProjectId={activeProjectId}
            onChangeProject={(id) => {
              setActiveProjectId(id);
              setSelectedLotId(null);
            }}
            selectedLotId={selectedLotId}
            onSelectLot={setSelectedLotId}
            onSimulateKpr={(lot) => {
              setSelectedLotId(lot.id);
              setView('kpr');
            }}
            onBookLot={(lot) => {
              setAttachedKpr(null);
              setBookingLot(lot);
            }}
            onToggleLayerVisibility={handleToggleLayerVisibility}
            mobileHeaderVisible={mobileHeaderVisible}
            onToggleMobileHeader={() => {
              setMobileHeaderVisible((prev) => {
                const next = !prev;
                if (!next) setMobileMenuOpen(false);
                return next;
              });
            }}
            onOpenInfoPage={(slug) => {
              setView(slug);
              setMobileMenuOpen(false);
              setMobileHeaderVisible(false);
            }}
            focusDeveloperId={focusDeveloperId}
            onClearFocusDeveloper={() => setFocusDeveloperId(null)}
          />
        ) : (
          <AdminDashboardView
            userProfile={userProfile}
            developers={developers}
            projects={projects}
            clusters={clusters}
            houseTypes={houseTypes}
            lots={lots}
            customLayers={customLayers}
            mvtEnabled={mvtEnabled}
            tileRevision={tileRevision}
            activeProjectId={activeProjectId}
            onChangeActiveProject={setActiveProjectId}
            bookings={bookings}
            transactions={transactions}
            allUsers={allUsers}
            isPersisted={isPersisted}
            onRequireLogin={handleRequireLogin}
            onSeedDatabase={handleSeedDatabase}
            onSaveLot={handleSaveLot}
            onDeleteLot={handleDeleteLot}
            onSaveDeveloper={handleSaveDeveloper}
            onDeleteDeveloper={handleDeleteDeveloper}
            onFocusDeveloperOnMap={(devId) => {
              setSelectedLotId(null);
              setFocusDeveloperId(devId);
              setView('map');
            }}
            onSaveProject={handleSaveProject}
            onDeleteProject={handleDeleteProject}
            onSaveCluster={handleSaveCluster}
            onDeleteCluster={handleDeleteCluster}
            onSaveHouseType={handleSaveHouseType}
            onDeleteHouseType={handleDeleteHouseType}
            onAddGlobalRoadSegment={handleAddGlobalRoadSegment}
            onUpdateGlobalRoadSegment={handleUpdateGlobalRoadSegment}
            onDeleteGlobalRoadSegment={handleDeleteGlobalRoadSegment}
            onRecordPayment={handleRecordPayment}
            onVerifyTransaction={handleVerifyTransaction}
            onCreateUser={handleCreateUser}
            onUpdateUserRole={handleUpdateUserRole}
            onOpenImportModal={() => setShowImportModal(true)}
            onToggleLayerVisibility={handleToggleLayerVisibility}
            onChangeLayerOpacity={handleChangeLayerOpacity}
            onDeleteLayer={handleDeleteLayer}
            onMoveLayerOrder={handleMoveLayerOrder}
            onRefreshDefaultLayers={handleRefreshDefaultLayers}
            pendingBounds={pendingBounds}
            onClearPendingBounds={() => setPendingBounds(null)}
            sitePages={sitePages}
            onSaveSitePage={handleSaveSitePage}
          />
        )}
      </main>

      {view !== 'map' && (
        <footer className="no-print border-t border-[#E2E6E1] bg-white px-4 lg:px-8 py-6 mt-12">
          <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#64748B]">
            <span>© 2026 NusaLahan. Platform properti multi-proyek berbasis PostGIS & peta vektor.</span>
            <nav aria-label="Tautan informasi dan kebijakan" className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
              {infoNavItems.map((item, idx) => (
                <span key={item.id} className="inline-flex items-center gap-3">
                  {idx > 0 && <span aria-hidden="true" className="text-[#CBD5CB]">·</span>}
                  <button
                    type="button"
                    onClick={() => setView(item.id)}
                    className={`hover:text-[#0F172A] transition-colors whitespace-nowrap cursor-pointer ${
                      view === item.id ? 'text-[#0F172A] font-medium underline underline-offset-4' : ''
                    }`}
                  >
                    {item.label}
                  </button>
                </span>
              ))}
            </nav>
          </div>
        </footer>
      )}

      <AuthModal
        isOpen={showAuthModal}
        onClose={() => setShowAuthModal(false)}
        onAuthenticated={handleAuthenticated}
      />

      <BookingModal
        isOpen={Boolean(bookingLot)}
        onClose={() => setBookingLot(null)}
        lot={bookingLot}
        project={bookingLot ? projects.find((p) => p.id === bookingLot.projectId) : undefined}
        cluster={bookingLot ? clusters.find((c) => c.id === bookingLot.clusterId) : undefined}
        houseType={bookingLot ? houseTypes.find((h) => h.id === bookingLot.houseTypeId) : undefined}
        userProfile={userProfile}
        attachedKpr={attachedKpr}
        onRequireLogin={handleRequireLogin}
        onSubmitBooking={handleSubmitBooking}
      />

      <GeoImportModal
        isOpen={showImportModal}
        onClose={() => setShowImportModal(false)}
        projects={projects}
        activeProjectId={activeProjectId}
        onSaveLayers={handleSaveLayers}
        onDirectImportOsmPbf={isPersisted && userProfile?.role === 'admin' ? handleDirectImportOsmPbf : undefined}
      />

      {toast && (
        <div className="no-print fixed bottom-5 right-5 z-50 max-w-sm">
          <div
            className={`px-4 py-3 rounded-lg border text-xs font-medium shadow-lg ${
              toast.kind === 'success'
                ? 'bg-[#0F172A] text-white border-[#1E293B]'
                : 'bg-red-50 text-red-900 border-red-200'
            }`}
          >
            {toast.message}
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppShell />
    </ErrorBoundary>
  );
}
