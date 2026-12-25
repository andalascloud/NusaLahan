import {
  INITIAL_CLUSTERS,
  INITIAL_CUSTOM_LAYERS,
  INITIAL_DEVELOPERS,
  INITIAL_HOUSE_TYPES,
  INITIAL_LOTS,
  INITIAL_PROJECTS,
} from '../data/catalogSeed';
import type {
  Booking,
  BookingStatus,
  Cluster,
  CustomLayer,
  Developer,
  FinancialTransaction,
  HouseType,
  KprSchemeSnapshot,
  LayerCategory,
  LayerSourceType,
  Lot,
  PaymentMethod,
  Project,
  SitePage,
  SitePageSlug,
  StoredMapFeature,
  TransactionStatus,
  TransactionType,
  UserProfile,
  UserRole,
} from '../types/domain';
import { DEFAULT_SITE_PAGES } from '../data/defaultSitePages';

// Session token lives strictly in JS memory (never localStorage/sessionStorage).
let authToken: string | null = null;

export function setAuthToken(token: string | null) {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

async function apiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }
  if (
    init.body &&
    !(init.body instanceof ArrayBuffer) &&
    !(init.body instanceof Blob) &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(url, { ...init, headers });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) {
    throw new Error(data.error || `Permintaan gagal (${res.status}).`);
  }
  return data as T;
}

export interface HealthInfo {
  status: string;
  mode: 'postgres' | 'preview';
  database: boolean;
  dbInitialized?: boolean;
  dbError?: string | null;
  redis: boolean;
  needsAdminBootstrap: boolean;
}

export interface BootstrapStatus {
  dbConfigured: boolean;
  dbConnected?: boolean;
  needsAdminBootstrap: boolean;
  envAdminConfigured: boolean;
  error?: string;
}

export interface CatalogBundle {
  developers: Developer[];
  projects: Project[];
  clusters: Cluster[];
  houseTypes: HouseType[];
  lots: Lot[];
  customLayers: CustomLayer[];
  isPersisted: boolean;
  mvtEnabled: boolean;
}

export async function fetchHealth(): Promise<HealthInfo> {
  return apiFetch<HealthInfo>('/api/health');
}

export async function fetchBootstrapStatus(retry = false): Promise<BootstrapStatus> {
  const res = await fetch(retry ? '/api/auth/bootstrap-status?retry=1' : '/api/auth/bootstrap-status');
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (res.status === 503 && data?.dbConfigured === true) {
    return {
      dbConfigured: true,
      dbConnected: false,
      needsAdminBootstrap: false,
      envAdminConfigured: Boolean(data.envAdminConfigured),
      error: data.error || 'Database PostgreSQL belum siap.',
    };
  }
  if (!res.ok) {
    throw new Error(data.error || `Permintaan gagal (${res.status}).`);
  }
  return data as BootstrapStatus;
}

export async function loginWithEmail(email: string, password: string): Promise<{ token: string; user: UserProfile }> {
  const data = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  setAuthToken(data.token);
  return data;
}

export async function registerBuyer(params: {
  email: string;
  password: string;
  displayName: string;
  phone?: string;
}): Promise<{ token: string; user: UserProfile }> {
  const data = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  setAuthToken(data.token);
  return data;
}

export async function bootstrapFirstAdmin(params: {
  email: string;
  password: string;
  displayName: string;
}): Promise<{ token: string; user: UserProfile }> {
  const data = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/bootstrap-admin', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  setAuthToken(data.token);
  return data;
}

export async function signOutSession(): Promise<void> {
  setAuthToken(null);
}

export async function fetchCatalogBundle(): Promise<CatalogBundle> {
  try {
    const health = await fetchHealth();
    if (health.mode !== 'postgres' || !health.database) {
      return {
        developers: INITIAL_DEVELOPERS,
        projects: INITIAL_PROJECTS,
        clusters: INITIAL_CLUSTERS,
        houseTypes: INITIAL_HOUSE_TYPES,
        lots: INITIAL_LOTS,
        customLayers: INITIAL_CUSTOM_LAYERS,
        isPersisted: false,
        mvtEnabled: false,
      };
    }
    const data = await apiFetch<CatalogBundle>('/api/catalog');
    return {
      ...data,
      developers: Array.isArray(data.developers) ? data.developers : [],
      isPersisted: true,
      mvtEnabled: true,
    };
  } catch {
    return {
      developers: INITIAL_DEVELOPERS,
      projects: INITIAL_PROJECTS,
      clusters: INITIAL_CLUSTERS,
      houseTypes: INITIAL_HOUSE_TYPES,
      lots: INITIAL_LOTS,
      customLayers: INITIAL_CUSTOM_LAYERS,
      isPersisted: false,
      mvtEnabled: false,
    };
  }
}

export async function seedCatalogApi(): Promise<void> {
  await apiFetch('/api/catalog/seed', { method: 'POST' });
}

export async function refreshDefaultOsmBrightLayersApi(): Promise<void> {
  await apiFetch('/api/layers/refresh-osm-bright', { method: 'POST' });
}

export async function fetchAllUsersApi(): Promise<UserProfile[]> {
  const res = await apiFetch<{ users: UserProfile[] }>('/api/users');
  return res.users;
}

export async function createUserApi(params: {
  displayName: string;
  email: string;
  phone?: string;
  address?: string;
  lat?: number | null;
  lng?: number | null;
  role: UserRole;
  password: string;
}): Promise<UserProfile> {
  const res = await apiFetch<{ user: UserProfile }>('/api/users', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  return res.user;
}

export async function updateUserRoleApi(uid: string, role: UserRole): Promise<UserProfile> {
  const res = await apiFetch<{ user: UserProfile }>(`/api/users/${encodeURIComponent(uid)}/role`, {
    method: 'PATCH',
    body: JSON.stringify({ role }),
  });
  return res.user;
}

export async function saveDeveloperApi(
  developer: Omit<Developer, 'createdAt' | 'updatedAt'>,
): Promise<Developer> {
  const res = await apiFetch<{ developer: Developer }>(
    `/api/developers/${encodeURIComponent(developer.id)}`,
    {
      method: 'PUT',
      body: JSON.stringify(developer),
    },
  );
  return res.developer;
}

export async function deleteDeveloperApi(developerId: string, confirmName: string): Promise<void> {
  await apiFetch(`/api/developers/${encodeURIComponent(developerId)}`, {
    method: 'DELETE',
    body: JSON.stringify({ confirmName }),
  });
}

export async function saveProjectApi(project: Omit<Project, 'createdAt' | 'updatedAt'>): Promise<Project> {
  const res = await apiFetch<{ project: Project }>(`/api/projects/${encodeURIComponent(project.id)}`, {
    method: 'PUT',
    body: JSON.stringify(project),
  });
  return res.project;
}

export async function deleteProjectApi(projectId: string, confirmName: string): Promise<void> {
  await apiFetch(`/api/projects/${encodeURIComponent(projectId)}`, {
    method: 'DELETE',
    body: JSON.stringify({ confirmName }),
  });
}

export async function saveClusterApi(cluster: Omit<Cluster, 'createdAt' | 'updatedAt'>): Promise<Cluster> {
  const res = await apiFetch<{ cluster: Cluster }>(`/api/clusters/${encodeURIComponent(cluster.id)}`, {
    method: 'PUT',
    body: JSON.stringify(cluster),
  });
  return res.cluster;
}

export async function deleteClusterApi(clusterId: string, confirmName: string): Promise<void> {
  await apiFetch(`/api/clusters/${encodeURIComponent(clusterId)}`, {
    method: 'DELETE',
    body: JSON.stringify({ confirmName }),
  });
}

export async function saveHouseTypeApi(
  houseType: Omit<HouseType, 'createdAt' | 'updatedAt'>,
): Promise<HouseType> {
  const res = await apiFetch<{ houseType: HouseType }>(
    `/api/house-types/${encodeURIComponent(houseType.id)}`,
    {
      method: 'PUT',
      body: JSON.stringify(houseType),
    },
  );
  return res.houseType;
}

export async function deleteHouseTypeApi(houseTypeId: string): Promise<void> {
  await apiFetch(`/api/house-types/${encodeURIComponent(houseTypeId)}`, { method: 'DELETE' });
}

export async function addGlobalRoadSegmentApi(params: {
  projectId: string;
  name: string;
  kind: string;
  coords: { lng: number; lat: number }[];
}): Promise<{ layer: CustomLayer; extId: string }> {
  return apiFetch<{ layer: CustomLayer; extId: string }>('/api/layers/road-segment', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function fetchGlobalRoadSegmentsApi(): Promise<
  { extId: string; name: string; kind: string; coords: { lng: number; lat: number }[]; lengthMeters: number }[]
> {
  const res = await apiFetch<{
    segments: {
      extId: string;
      name: string;
      kind: string;
      coords: { lng: number; lat: number }[];
      lengthMeters: number;
    }[];
  }>('/api/layers/road-segments');
  return res.segments ?? [];
}

export async function updateGlobalRoadSegmentApi(params: {
  extId: string;
  name: string;
  kind: string;
  coords: { lng: number; lat: number }[];
}): Promise<{
  layer: CustomLayer | null;
  segment: { extId: string; name: string; kind: string; coords: { lng: number; lat: number }[]; lengthMeters: number };
}> {
  return apiFetch(`/api/layers/road-segment/${encodeURIComponent(params.extId)}`, {
    method: 'PUT',
    body: JSON.stringify({
      name: params.name,
      kind: params.kind,
      coords: params.coords,
    }),
  });
}

export async function deleteGlobalRoadSegmentApi(extId: string): Promise<{ layer: CustomLayer | null; extId: string }> {
  return apiFetch(`/api/layers/road-segment/${encodeURIComponent(extId)}`, {
    method: 'DELETE',
  });
}

export interface ExternalLayerStatus {
  dbConfigured: boolean;
  dbConnected: boolean;
  osm2pgsql: {
    detected: boolean;
    line: boolean;
    polygon: boolean;
    point: boolean;
  };
}

export async function fetchExternalLayerStatusApi(refresh = false): Promise<ExternalLayerStatus> {
  return apiFetch<ExternalLayerStatus>(
    refresh ? '/api/layers/external-status?refresh=1' : '/api/layers/external-status',
  );
}

export async function saveLotApi(lot: Omit<Lot, 'createdAt' | 'updatedAt'>): Promise<Lot> {
  const res = await apiFetch<{ lot: Lot }>(`/api/lots/${encodeURIComponent(lot.id)}`, {
    method: 'PUT',
    body: JSON.stringify(lot),
  });
  return res.lot;
}

export async function deleteLotApi(lotId: string): Promise<void> {
  await apiFetch(`/api/lots/${encodeURIComponent(lotId)}`, { method: 'DELETE' });
}

export async function saveCustomLayerApi(params: {
  id?: string;
  projectId: string;
  name: string;
  sourceType: LayerSourceType;
  category: LayerCategory;
  color: string;
  fillOpacity: number;
  lineWidth: number;
  visible: boolean;
  zIndex: number;
  isGlobal?: boolean;
  features: StoredMapFeature[];
}): Promise<CustomLayer> {
  const res = await apiFetch<{ layer: CustomLayer }>('/api/layers', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  return res.layer;
}

export async function importOsmPbfDirectApi(params: {
  projectId: string;
  name: string;
  categories: LayerCategory[];
  isGlobal?: boolean;
  buffer: Blob | File | ArrayBuffer;
}): Promise<{ layers: CustomLayer[]; totalFeatures: number; stats: Record<string, number>; bbox: number[] | null }> {
  const qs = new URLSearchParams({
    projectId: params.projectId,
    name: params.name,
    categories: params.categories.join(','),
    isGlobal: params.isGlobal === false ? 'false' : 'true',
  });
  return apiFetch(`/api/import/osm-pbf-to-db?${qs.toString()}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: params.buffer,
  });
}

export async function updateCustomLayerMetaApi(
  layerId: string,
  patch: Partial<Pick<CustomLayer, 'visible' | 'fillOpacity' | 'zIndex' | 'name'>>,
): Promise<CustomLayer> {
  const res = await apiFetch<{ layer: CustomLayer }>(`/api/layers/${encodeURIComponent(layerId)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  return res.layer;
}

export async function deleteCustomLayerApi(layerId: string): Promise<void> {
  await apiFetch(`/api/layers/${encodeURIComponent(layerId)}`, { method: 'DELETE' });
}

export async function fetchBookingsApi(): Promise<Booking[]> {
  const res = await apiFetch<{ bookings: Booking[] }>('/api/bookings');
  return res.bookings;
}

export async function createBookingApi(params: {
  lotId: string;
  buyerName: string;
  buyerPhone: string;
  paymentMethod: PaymentMethod;
  bookingFee: number;
  kprScheme?: KprSchemeSnapshot | null;
  notes?: string;
}): Promise<{ booking: Booking; transaction: FinancialTransaction }> {
  return apiFetch('/api/bookings', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function updateBookingStatusApi(
  bookingId: string,
  status: BookingStatus,
  notes?: string,
): Promise<Booking> {
  const res = await apiFetch<{ booking: Booking }>(`/api/bookings/${encodeURIComponent(bookingId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ status, notes }),
  });
  return res.booking;
}

export async function fetchTransactionsApi(): Promise<FinancialTransaction[]> {
  const res = await apiFetch<{ transactions: FinancialTransaction[] }>('/api/transactions');
  return res.transactions;
}

export async function createTransactionApi(params: {
  bookingId: string;
  type: TransactionType;
  amount: number;
  paymentChannel: string;
  status: TransactionStatus;
  referenceNote?: string;
  transactionDate: string;
}): Promise<FinancialTransaction> {
  const res = await apiFetch<{ transaction: FinancialTransaction }>('/api/transactions', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  return res.transaction;
}

export async function verifyTransactionApi(
  txId: string,
  status: TransactionStatus,
  referenceNote?: string,
): Promise<FinancialTransaction> {
  const res = await apiFetch<{ transaction: FinancialTransaction }>(
    `/api/transactions/${encodeURIComponent(txId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ status, referenceNote }),
    },
  );
  return res.transaction;
}

export async function fetchSitePagesApi(): Promise<SitePage[]> {
  try {
    const res = await fetch('/api/pages');
    if (!res.ok) return DEFAULT_SITE_PAGES;
    const data = (await res.json()) as { pages?: SitePage[] };
    return Array.isArray(data.pages) && data.pages.length > 0 ? data.pages : DEFAULT_SITE_PAGES;
  } catch {
    return DEFAULT_SITE_PAGES;
  }
}

export async function saveSitePageApi(params: {
  slug: SitePageSlug;
  title: string;
  subtitle: string;
  content: string;
}): Promise<SitePage> {
  const res = await apiFetch<{ page: SitePage }>(`/api/pages/${encodeURIComponent(params.slug)}`, {
    method: 'PUT',
    body: JSON.stringify({
      title: params.title,
      subtitle: params.subtitle,
      content: params.content,
    }),
  });
  return res.page;
}

