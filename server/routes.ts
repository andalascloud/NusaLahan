import crypto from 'crypto';
import type { Express, Request, Response } from 'express';
import {
  hashPassword,
  requireAuth,
  requireRole,
  signToken,
  verifyPassword,
  type AuthedRequest,
} from './auth';
import {
  ensureClosedRing,
  ensureDatabaseReady,
  getLastDbError,
  getPool,
  insertFeaturesBatch,
  isDbConfigured,
  isDbHealthy,
  isDbInitialized,
  sanitizeDbError,
  seedDefaultCatalog,
  seedDefaultLayers,
  withTransaction,
} from './db';
import {
  bumpCatalogVersion,
  bumpGlobalMvtVersion,
  bumpMvtVersion,
  getBufferCache,
  getCatalogVersion,
  getGlobalMvtVersion,
  getJsonCache,
  getMvtVersion,
  isRedisHealthy,
  setBufferCache,
  setJsonCache,
} from './redis';
import type {
  Booking,
  Cluster,
  CustomLayer,
  Developer,
  FinancialTransaction,
  HouseType,
  Lot,
  Project,
  SitePage,
  SitePageSlug,
  StoredMapFeature,
  UserProfile,
  UserRole,
} from '../src/types/domain';
import { DEFAULT_SITE_PAGES } from '../src/data/defaultSitePages';
import { OSM_BRIGHT_CATEGORY_META, sanitizeId } from '../src/lib/formatters';

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const ALLOWED_ROLES: UserRole[] = ['buyer', 'sales', 'admin'];
const ALLOWED_LOT_STATUS = new Set(['available', 'booked', 'sold', 'reserved']);
const ALLOWED_BOOKING_STATUS = new Set(['pending', 'confirmed', 'akad_sold', 'cancelled']);
const ALLOWED_TX_STATUS = new Set(['pending', 'verified', 'rejected']);
const ALLOWED_TX_TYPES = new Set(['booking_fee', 'down_payment', 'installment', 'kpr_disbursement', 'refund']);
const ALLOWED_PAYMENT_METHODS = new Set(['kpr', 'cash_keras', 'cash_bertahap']);
const ALLOWED_LAYER_CATEGORIES = new Set(['building', 'road', 'water', 'landuse', 'facility', 'boundary']);

function isValidId(val: unknown): val is string {
  return typeof val === 'string' && SAFE_ID_RE.test(val);
}

function mapUserRow(r: Record<string, unknown>): UserProfile {
  return {
    uid: String(r.id),
    email: String(r.email),
    displayName: String(r.display_name),
    phone: r.phone ? String(r.phone) : undefined,
    address: r.address ? String(r.address) : undefined,
    lat: r.lat !== null && r.lat !== undefined ? Number(r.lat) : null,
    lng: r.lng !== null && r.lng !== undefined ? Number(r.lng) : null,
    role: r.role as UserRole,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function mapDeveloperRow(r: Record<string, unknown>): Developer {
  return {
    id: String(r.id),
    name: String(r.name),
    contactPerson: r.contact_person ? String(r.contact_person) : undefined,
    whatsapp: r.whatsapp ? String(r.whatsapp) : undefined,
    phone: r.phone ? String(r.phone) : undefined,
    email: r.email ? String(r.email) : undefined,
    website: r.website ? String(r.website) : undefined,
    officeAddress: r.office_address ? String(r.office_address) : undefined,
    officeHours: r.office_hours ? String(r.office_hours) : undefined,
    officeLat: r.office_lat !== null && r.office_lat !== undefined ? Number(r.office_lat) : null,
    officeLng: r.office_lng !== null && r.office_lng !== undefined ? Number(r.office_lng) : null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function mapProjectRow(r: Record<string, unknown>): Project {
  return {
    id: String(r.id),
    developerId: r.developer_id ? String(r.developer_id) : null,
    name: String(r.name),
    city: String(r.city),
    address: r.address ? String(r.address) : undefined,
    description: r.description ? String(r.description) : undefined,
    centerLng: Number(r.center_lng),
    centerLat: Number(r.center_lat),
    defaultZoom: Number(r.default_zoom),
    heroImage: r.hero_image ? String(r.hero_image) : undefined,
    highlights: Array.isArray(r.highlights) ? (r.highlights as string[]) : [],
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function mapClusterRow(r: Record<string, unknown>): Cluster {
  return {
    id: String(r.id),
    projectId: String(r.project_id),
    name: String(r.name),
    code: String(r.code),
    description: r.description ? String(r.description) : undefined,
    centerLng: Number(r.center_lng),
    centerLat: Number(r.center_lat),
    defaultZoom: Number(r.default_zoom),
    isDefault: Boolean(r.is_default),
    boundaryPoints: Array.isArray(r.boundary_points) ? r.boundary_points : undefined,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function mapHouseTypeRow(r: Record<string, unknown>): HouseType {
  return {
    id: String(r.id),
    projectId: String(r.project_id),
    name: String(r.name),
    code: String(r.code),
    buildingArea: Number(r.building_area),
    landArea: Number(r.land_area),
    bedrooms: Number(r.bedrooms),
    bathrooms: Number(r.bathrooms),
    floors: r.floors !== null ? Number(r.floors) : 1,
    carport: r.carport !== null ? Number(r.carport) : 1,
    electricityVa: r.electricity_va !== null ? Number(r.electricity_va) : 2200,
    basePrice: Number(r.base_price),
    imageUrl: r.image_url ? String(r.image_url) : undefined,
    tagline: r.tagline ? String(r.tagline) : undefined,
    description: r.description ? String(r.description) : undefined,
    roofSpec: r.roof_spec ? String(r.roof_spec) : undefined,
    wallSpec: r.wall_spec ? String(r.wall_spec) : undefined,
    floorSpec: r.floor_spec ? String(r.floor_spec) : undefined,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function mapLotRow(r: Record<string, unknown>): Lot {
  return {
    id: String(r.id),
    projectId: String(r.project_id),
    clusterId: String(r.cluster_id),
    houseTypeId: String(r.house_type_id),
    block: String(r.block),
    unitNumber: String(r.unit_number),
    code: String(r.code),
    landArea: Number(r.land_area),
    buildingArea: Number(r.building_area),
    orientation: r.orientation as Lot['orientation'],
    price: Number(r.price),
    status: r.status as Lot['status'],
    notes: r.notes ? String(r.notes) : undefined,
    polygonPoints: Array.isArray(r.polygon_points) ? r.polygon_points : [],
    centroidLng: Number(r.centroid_lng),
    centroidLat: Number(r.centroid_lat),
    activeBookingId: r.active_booking_id ? String(r.active_booking_id) : null,
    assignedSalesName: r.assigned_sales_name ? String(r.assigned_sales_name) : undefined,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function mapLayerRow(r: Record<string, unknown>): CustomLayer {
  return {
    id: String(r.id),
    projectId: r.project_id ? String(r.project_id) : '',
    name: String(r.name),
    sourceType: r.source_type as CustomLayer['sourceType'],
    category: r.category as CustomLayer['category'],
    color: String(r.color),
    fillOpacity: Number(r.fill_opacity),
    lineWidth: Number(r.line_width),
    visible: Boolean(r.visible),
    zIndex: Number(r.z_index),
    featureCount: Number(r.feature_count),
    createdBy: String(r.created_by),
    isGlobal: Boolean(r.is_global),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function mapBookingRow(r: Record<string, unknown>): Booking {
  return {
    id: String(r.id),
    bookingCode: String(r.booking_code),
    projectId: String(r.project_id),
    clusterId: String(r.cluster_id),
    lotId: String(r.lot_id),
    lotCode: String(r.lot_code),
    buyerUid: String(r.buyer_uid),
    buyerName: String(r.buyer_name),
    buyerEmail: String(r.buyer_email),
    buyerPhone: String(r.buyer_phone),
    paymentMethod: r.payment_method as Booking['paymentMethod'],
    bookingFee: Number(r.booking_fee),
    unitPrice: Number(r.unit_price),
    kprScheme: (r.kpr_scheme as Booking['kprScheme']) ?? null,
    status: r.status as Booking['status'],
    salesName: r.sales_name ? String(r.sales_name) : undefined,
    notes: r.notes ? String(r.notes) : undefined,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function mapTransactionRow(r: Record<string, unknown>): FinancialTransaction {
  return {
    id: String(r.id),
    txCode: String(r.tx_code),
    projectId: String(r.project_id),
    bookingId: String(r.booking_id),
    lotId: String(r.lot_id),
    lotCode: String(r.lot_code),
    buyerUid: String(r.buyer_uid),
    type: r.type as FinancialTransaction['type'],
    amount: Number(r.amount),
    paymentChannel: String(r.payment_channel),
    status: r.status as FinancialTransaction['status'],
    referenceNote: r.reference_note ? String(r.reference_note) : undefined,
    transactionDate: String(r.transaction_date),
    createdByUid: String(r.created_by_uid),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function requireDb(_req: Request, res: Response): boolean {
  if (!isDbConfigured()) {
    res.status(503).json({
      error: 'Database PostgreSQL + PostGIS belum terhubung. Jalankan stack lewat Docker Compose.',
    });
    return false;
  }
  return true;
}

interface Osm2pgsqlStatus {
  detected: boolean;
  line: boolean;
  polygon: boolean;
  point: boolean;
}

let cachedOsm2pgsql: { status: Osm2pgsqlStatus; checkedAt: number } | null = null;
const OSM2PGSQL_CACHE_MS = 30_000;

async function detectOsm2pgsqlTables(force = false): Promise<Osm2pgsqlStatus> {
  if (!isDbConfigured() || !isDbInitialized()) {
    return { detected: false, line: false, polygon: false, point: false };
  }
  const now = Date.now();
  if (!force && cachedOsm2pgsql && now - cachedOsm2pgsql.checkedAt < OSM2PGSQL_CACHE_MS) {
    return cachedOsm2pgsql.status;
  }
  try {
    const res = await getPool().query<{ line: boolean; polygon: boolean; point: boolean }>(
      `SELECT
         (to_regclass('public.planet_osm_line') IS NOT NULL
          AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'planet_osm_line' AND column_name = 'way')) AS line,
         (to_regclass('public.planet_osm_polygon') IS NOT NULL
          AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'planet_osm_polygon' AND column_name = 'way')) AS polygon,
         (to_regclass('public.planet_osm_point') IS NOT NULL
          AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'planet_osm_point' AND column_name = 'way')) AS point`,
    );
    const row = res.rows[0];
    const line = Boolean(row?.line);
    const polygon = Boolean(row?.polygon);
    const point = Boolean(row?.point);
    const status: Osm2pgsqlStatus = {
      detected: line || polygon || point,
      line,
      polygon,
      point,
    };
    cachedOsm2pgsql = { status, checkedAt: now };
    return status;
  } catch {
    const empty: Osm2pgsqlStatus = { detected: false, line: false, polygon: false, point: false };
    cachedOsm2pgsql = { status: empty, checkedAt: now };
    return empty;
  }
}

export function registerApiRoutes(
  app: Express,
  deps: {
    parseOsmPbfBuffer: (
      buffer: Buffer,
      filterCategories: Set<string>,
      options?: { maxTotal?: number; maxNodes?: number; maxBytes?: number },
    ) => Promise<{
      features: (StoredMapFeature & { category: string })[];
      stats: Record<string, number>;
      bbox: number[] | null;
      focusBbox: number[] | null;
    }>;
    parseOsmPbfStream: (
      inputStream: NodeJS.ReadableStream,
      filterCategories: Set<string>,
      options?: { maxTotal?: number; maxNodes?: number; maxBytes?: number },
    ) => Promise<{
      features: (StoredMapFeature & { category: string })[];
      stats: Record<string, number>;
      bbox: number[] | null;
      focusBbox: number[] | null;
      pipeline?: {
        passes: 3;
        rawRoadWays: number;
        stitchedRoadWays: number;
        stitchedCoastlines: number;
        resolvedNodes: number;
      };
    }>;
    maxPbfBytes: number;
  },
) {
  // ---------------- Health Check ----------------
  app.get('/api/health', async (_req, res) => {
    const dbConfigured = isDbConfigured();
    if (dbConfigured && !isDbInitialized()) {
      await ensureDatabaseReady();
    }
    const [dbOk, redisOk] = await Promise.all([
      dbConfigured ? isDbHealthy() : Promise.resolve(false),
      isRedisHealthy(),
    ]);
    let needsAdminBootstrap = false;
    if (dbOk && isDbInitialized() && !process.env.ADMIN_PASSWORD?.trim()) {
      try {
        const cnt = await getPool().query<{ cnt: string }>(
          `SELECT COUNT(*)::text AS cnt FROM users WHERE role = 'admin'`,
        );
        needsAdminBootstrap = Number(cnt.rows[0]?.cnt ?? '0') === 0;
      } catch {
        needsAdminBootstrap = false;
      }
    }
    res.json({
      status: 'ok',
      service: 'NusaLahan API',
      mode: dbConfigured ? 'postgres' : 'preview',
      database: dbOk && isDbInitialized(),
      dbInitialized: isDbInitialized(),
      dbError: dbOk && isDbInitialized() ? null : getLastDbError(),
      redis: redisOk,
      needsAdminBootstrap,
    });
  });

  // ---------------- Auth Routes ----------------
  app.get('/api/auth/bootstrap-status', async (req, res) => {
    if (!isDbConfigured()) {
      res.json({
        dbConfigured: false,
        dbConnected: false,
        needsAdminBootstrap: false,
        envAdminConfigured: false,
      });
      return;
    }
    const forceRetry = req.query.retry === '1';
    const ready = await ensureDatabaseReady(forceRetry);
    if (!ready) {
      res.status(503).json({
        dbConfigured: true,
        dbConnected: false,
        needsAdminBootstrap: false,
        envAdminConfigured: Boolean(process.env.ADMIN_PASSWORD?.trim()),
        error: getLastDbError() || 'Database PostgreSQL belum siap.',
      });
      return;
    }
    try {
      const envAdminConfigured = Boolean(process.env.ADMIN_PASSWORD?.trim());
      const cnt = await getPool().query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM users WHERE role = 'admin'`,
      );
      const hasAdmin = Number(cnt.rows[0]?.cnt ?? '0') > 0;
      res.json({
        dbConfigured: true,
        dbConnected: true,
        needsAdminBootstrap: !envAdminConfigured && !hasAdmin,
        envAdminConfigured,
      });
    } catch (err) {
      res.status(503).json({
        dbConfigured: true,
        dbConnected: false,
        needsAdminBootstrap: false,
        envAdminConfigured: Boolean(process.env.ADMIN_PASSWORD?.trim()),
        error: sanitizeDbError(err),
      });
    }
  });

  app.post('/api/auth/bootstrap-admin', async (req, res) => {
    if (!requireDb(req, res)) return;
    if (process.env.ADMIN_PASSWORD?.trim()) {
      res.status(403).json({ error: 'Akun admin sudah dikunci melalui konfigurasi server.' });
      return;
    }
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    const displayName = String(req.body?.displayName ?? 'Administrator').trim().slice(0, 120);
    if (!email.includes('@') || email.length > 160) {
      res.status(400).json({ error: 'Format email tidak valid.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Kata sandi minimal 8 karakter.' });
      return;
    }
    try {
      const user = await withTransaction(async (client) => {
        await client.query('SELECT pg_advisory_xact_lock(99887766)');
        const cnt = await client.query<{ cnt: string }>(
          `SELECT COUNT(*)::text AS cnt FROM users WHERE role = 'admin'`,
        );
        if (Number(cnt.rows[0]?.cnt ?? '0') > 0) {
          throw new Error('ADMIN_EXISTS');
        }
        const pwHash = await hashPassword(password);
        const id = `usr-${crypto.randomUUID().slice(0, 12)}`;
        const inserted = await client.query(
          `INSERT INTO users (id, email, display_name, password_hash, role)
           VALUES ($1, $2, $3, $4, 'admin')
           RETURNING id, email, display_name, phone, address, lat, lng, role, created_at, updated_at`,
          [id, email, displayName || 'Administrator', pwHash],
        );
        return mapUserRow(inserted.rows[0]);
      });
      const token = signToken({
        uid: user.uid,
        email: user.email,
        displayName: user.displayName,
        role: user.role,
      });
      res.status(201).json({ token, user });
    } catch (err) {
      if (err instanceof Error && err.message === 'ADMIN_EXISTS') {
        res.status(409).json({ error: 'Akun admin pertama sudah dibuat.' });
        return;
      }
      res.status(400).json({ error: 'Gagal menyiapkan akun admin pertama.' });
    }
  });

  app.post('/api/auth/register', async (req, res) => {
    if (!requireDb(req, res)) return;
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    const displayName = String(req.body?.displayName ?? '').trim().slice(0, 120);
    const phone = String(req.body?.phone ?? '').trim().slice(0, 32);

    if (!email.includes('@') || email.length > 160) {
      res.status(400).json({ error: 'Format email tidak valid.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Kata sandi minimal 8 karakter.' });
      return;
    }
    try {
      const existing = await getPool().query('SELECT id FROM users WHERE email = $1', [email]);
      if ((existing.rowCount ?? 0) > 0) {
        res.status(409).json({ error: 'Email sudah terdaftar. Silakan login.' });
        return;
      }
      const pwHash = await hashPassword(password);
      const id = `usr-${crypto.randomUUID().slice(0, 12)}`;
      const inserted = await getPool().query(
        `INSERT INTO users (id, email, display_name, phone, password_hash, role)
         VALUES ($1, $2, $3, $4, $5, 'buyer')
         RETURNING id, email, display_name, phone, address, lat, lng, role, created_at, updated_at`,
        [id, email, displayName || email.split('@')[0], phone || null, pwHash],
      );
      const user = mapUserRow(inserted.rows[0]);
      const token = signToken({
        uid: user.uid,
        email: user.email,
        displayName: user.displayName,
        role: user.role,
      });
      res.status(201).json({ token, user });
    } catch {
      res.status(500).json({ error: 'Gagal mendaftarkan akun.' });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    if (!requireDb(req, res)) return;
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    if (!email || !password) {
      res.status(400).json({ error: 'Email dan kata sandi wajib diisi.' });
      return;
    }
    try {
      const result = await getPool().query(
        `SELECT id, email, display_name, phone, address, lat, lng, password_hash, role, created_at, updated_at
         FROM users WHERE email = $1`,
        [email],
      );
      const row = result.rows[0];
      if (!row || !(await verifyPassword(password, String(row.password_hash)))) {
        res.status(401).json({ error: 'Email atau kata sandi salah.' });
        return;
      }
      const user = mapUserRow(row);
      const token = signToken({
        uid: user.uid,
        email: user.email,
        displayName: user.displayName,
        role: user.role,
      });
      res.json({ token, user });
    } catch {
      res.status(500).json({ error: 'Gagal melakukan proses login.' });
    }
  });

  app.get('/api/auth/me', requireAuth, async (req: AuthedRequest, res) => {
    if (!requireDb(req, res)) return;
    try {
      const result = await getPool().query(
        `SELECT id, email, display_name, phone, address, lat, lng, role, created_at, updated_at FROM users WHERE id = $1`,
        [req.user!.uid],
      );
      if (!result.rows[0]) {
        res.status(401).json({ error: 'Akun tidak ditemukan.' });
        return;
      }
      res.json({ user: mapUserRow(result.rows[0]) });
    } catch {
      res.status(500).json({ error: 'Gagal memuat profil.' });
    }
  });

  // ---------------- Users Management (Admin) ----------------
  app.get('/api/users', requireAuth, requireRole(['admin']), async (req, res) => {
    if (!requireDb(req, res)) return;
    try {
      const result = await getPool().query(
        `SELECT id, email, display_name, phone, address, lat, lng, role, created_at, updated_at
         FROM users ORDER BY created_at DESC LIMIT 200`,
      );
      res.json({ users: result.rows.map(mapUserRow) });
    } catch {
      res.status(500).json({ error: 'Gagal memuat daftar pengguna.' });
    }
  });

  app.post('/api/users', requireAuth, requireRole(['admin']), async (req, res) => {
    if (!requireDb(req, res)) return;
    const b = req.body ?? {};
    const displayName = String(b.displayName ?? '').trim().slice(0, 120);
    const email = String(b.email ?? '').trim().toLowerCase();
    const phone = String(b.phone ?? '').trim().slice(0, 32);
    const address = String(b.address ?? '').trim().slice(0, 320);
    const password = String(b.password ?? '');
    const role = (ALLOWED_ROLES.includes(String(b.role) as UserRole) ? String(b.role) : 'buyer') as UserRole;

    const rawLat = b.lat !== undefined && b.lat !== null && b.lat !== '' ? Number(b.lat) : null;
    const rawLng = b.lng !== undefined && b.lng !== null && b.lng !== '' ? Number(b.lng) : null;
    const lat = rawLat !== null && Number.isFinite(rawLat) && rawLat >= -90 && rawLat <= 90 ? Number(rawLat.toFixed(6)) : null;
    const lng = rawLng !== null && Number.isFinite(rawLng) && rawLng >= -180 && rawLng <= 180 ? Number(rawLng.toFixed(6)) : null;

    if (!displayName) {
      res.status(400).json({ error: 'Nama lengkap wajib diisi.' });
      return;
    }
    if (!email.includes('@') || email.length > 160) {
      res.status(400).json({ error: 'Format email tidak valid.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Kata sandi awal minimal 8 karakter.' });
      return;
    }
    if ((rawLat !== null && lat === null) || (rawLng !== null && lng === null)) {
      res.status(400).json({ error: 'Koordinat Latitude (-90 s.d. 90) atau Longitude (-180 s.d. 180) tidak valid.' });
      return;
    }

    try {
      const existing = await getPool().query('SELECT id FROM users WHERE email = $1', [email]);
      if ((existing.rowCount ?? 0) > 0) {
        res.status(409).json({ error: 'Email sudah terdaftar di sistem.' });
        return;
      }
      const pwHash = await hashPassword(password);
      const id = `usr-${crypto.randomUUID().slice(0, 12)}`;
      const inserted = await getPool().query(
        `INSERT INTO users (id, email, display_name, phone, address, lat, lng, password_hash, role)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id, email, display_name, phone, address, lat, lng, role, created_at, updated_at`,
        [id, email, displayName, phone || null, address || null, lat, lng, pwHash, role],
      );
      res.status(201).json({ user: mapUserRow(inserted.rows[0]) });
    } catch (err) {
      console.error('Create user error:', err);
      res.status(500).json({ error: 'Gagal menambahkan pengguna baru.' });
    }
  });

  app.patch('/api/users/:uid/role', requireAuth, requireRole(['admin']), async (req, res) => {
    if (!requireDb(req, res)) return;
    const targetUid = req.params.uid;
    const nextRole = String(req.body?.role ?? '') as UserRole;
    if (!isValidId(targetUid) || !ALLOWED_ROLES.includes(nextRole)) {
      res.status(400).json({ error: 'Parameter peran atau pengguna tidak valid.' });
      return;
    }
    try {
      const result = await getPool().query(
        `UPDATE users SET role = $1, updated_at = NOW() WHERE id = $2
         RETURNING id, email, display_name, phone, address, lat, lng, role, created_at, updated_at`,
        [nextRole, targetUid],
      );
      if (!result.rows[0]) {
        res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
        return;
      }
      res.json({ user: mapUserRow(result.rows[0]) });
    } catch {
      res.status(500).json({ error: 'Gagal memperbarui peran pengguna.' });
    }
  });

  // ---------------- Public Catalog (Redis Cached) ----------------
  app.get('/api/catalog', async (req, res) => {
    if (!requireDb(req, res)) return;
    try {
      const ver = await getCatalogVersion();
      const cacheKey = `catalog:v${ver}`;
      const cached = await getJsonCache<Record<string, unknown>>(cacheKey);
      if (cached) {
        res.setHeader('X-Cache', 'HIT');
        res.json(cached);
        return;
      }

      const pool = getPool();
      const [devRes, projRes, clsRes, htRes, lotRes, layerRes] = await Promise.all([
        pool.query('SELECT * FROM developers ORDER BY name ASC'),
        pool.query('SELECT * FROM projects ORDER BY name ASC'),
        pool.query('SELECT * FROM clusters ORDER BY code ASC'),
        pool.query('SELECT * FROM house_types ORDER BY code ASC'),
        pool.query('SELECT * FROM lots ORDER BY code ASC'),
        pool.query('SELECT * FROM custom_layers ORDER BY z_index ASC, name ASC'),
      ]);

      const payload = {
        developers: devRes.rows.map(mapDeveloperRow),
        projects: projRes.rows.map(mapProjectRow),
        clusters: clsRes.rows.map(mapClusterRow),
        houseTypes: htRes.rows.map(mapHouseTypeRow),
        lots: lotRes.rows.map(mapLotRow),
        customLayers: layerRes.rows.map(mapLayerRow),
        isPersisted: true,
        mvtEnabled: true,
        cacheVersion: ver,
      };
      await setJsonCache(cacheKey, payload, 180);
      res.setHeader('X-Cache', 'MISS');
      res.json(payload);
    } catch (err) {
      console.error('Catalog error:', err);
      res.status(500).json({ error: 'Gagal memuat katalog dari PostgreSQL.' });
    }
  });

  // ---------------- Public Site Pages (CMS: About / Terms / Privacy) ----------------
  const ALLOWED_PAGE_SLUGS = new Set<SitePageSlug>(['about', 'terms', 'privacy']);

  app.get('/api/pages', async (_req, res) => {
    if (!(await isDbHealthy())) {
      res.json({ pages: DEFAULT_SITE_PAGES, isPersisted: false });
      return;
    }
    try {
      const result = await getPool().query<{
        slug: SitePageSlug;
        title: string;
        subtitle: string | null;
        content: string;
        updated_by: string | null;
        updated_at: Date | string;
      }>(
        `SELECT slug, title, subtitle, content, updated_by, updated_at
         FROM site_pages
         ORDER BY CASE slug WHEN 'about' THEN 1 WHEN 'terms' THEN 2 ELSE 3 END ASC`,
      );
      const bySlug = new Map<SitePageSlug, SitePage>();
      for (const fallback of DEFAULT_SITE_PAGES) {
        bySlug.set(fallback.slug, fallback);
      }
      for (const r of result.rows) {
        if (ALLOWED_PAGE_SLUGS.has(r.slug)) {
          bySlug.set(r.slug, {
            slug: r.slug,
            title: String(r.title),
            subtitle: r.subtitle ? String(r.subtitle) : '',
            content: String(r.content),
            updatedBy: r.updated_by ? String(r.updated_by) : null,
            updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : undefined,
          });
        }
      }
      res.json({
        pages: ['about', 'terms', 'privacy'].map((s) => bySlug.get(s as SitePageSlug)!),
        isPersisted: true,
      });
    } catch (err) {
      console.error('List site pages error:', err);
      res.status(500).json({ error: 'Gagal memuat halaman informasi situs.' });
    }
  });

  app.put('/api/pages/:slug', requireAuth, requireRole(['admin']), async (req: AuthedRequest, res) => {
    if (!requireDb(req, res)) return;
    const slug = String(req.params.slug ?? '').trim() as SitePageSlug;
    if (!ALLOWED_PAGE_SLUGS.has(slug)) {
      res.status(400).json({ error: 'Slug halaman tidak valid.' });
      return;
    }
    const b = req.body ?? {};
    const title = String(b.title ?? '').trim().slice(0, 120);
    const subtitle = String(b.subtitle ?? '').trim().slice(0, 280);
    const content = String(b.content ?? '').trim().slice(0, 25000);
    if (!title) {
      res.status(400).json({ error: 'Judul halaman wajib diisi.' });
      return;
    }
    if (!content) {
      res.status(400).json({ error: 'Isi halaman tidak boleh kosong.' });
      return;
    }
    try {
      const updatedBy = (req.user?.displayName || req.user?.email || 'Administrator').slice(0, 120);
      const result = await getPool().query<{
        slug: SitePageSlug;
        title: string;
        subtitle: string | null;
        content: string;
        updated_by: string | null;
        updated_at: Date | string;
      }>(
        `INSERT INTO site_pages (slug, title, subtitle, content, updated_by, updated_at)
         VALUES ($1, $2, $3, $4, $5, NOW())
         ON CONFLICT (slug) DO UPDATE SET
           title = EXCLUDED.title,
           subtitle = EXCLUDED.subtitle,
           content = EXCLUDED.content,
           updated_by = EXCLUDED.updated_by,
           updated_at = NOW()
         RETURNING slug, title, subtitle, content, updated_by, updated_at`,
        [slug, title, subtitle, content, updatedBy],
      );
      const r = result.rows[0];
      res.json({
        page: {
          slug: r.slug,
          title: String(r.title),
          subtitle: r.subtitle ? String(r.subtitle) : '',
          content: String(r.content),
          updatedBy: r.updated_by ? String(r.updated_by) : null,
          updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
        },
      });
    } catch (err) {
      console.error('Update site page error:', err);
      res.status(500).json({ error: 'Gagal menyimpan pembaruan halaman situs.' });
    }
  });

  app.post('/api/catalog/seed', requireAuth, requireRole(['admin']), async (req: AuthedRequest, res) => {
    if (!requireDb(req, res)) return;
    try {
      await withTransaction(async (client) => {
        await seedDefaultCatalog(client, req.user!.uid);
      });
      await bumpCatalogVersion();
      const projs = await getPool().query('SELECT id FROM projects');
      await Promise.all(projs.rows.map((r) => bumpMvtVersion(String(r.id))));
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Gagal mengisi data awal katalog.' });
    }
  });

  app.post('/api/layers/refresh-osm-bright', requireAuth, requireRole(['admin']), async (req: AuthedRequest, res) => {
    if (!requireDb(req, res)) return;
    try {
      await withTransaction(async (client) => {
        await seedDefaultLayers(client, req.user!.uid, true);
      });
      await bumpCatalogVersion();
      const projs = await getPool().query('SELECT id FROM projects');
      await Promise.all(projs.rows.map((r) => bumpMvtVersion(String(r.id))));
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Gagal menyinkronkan layer OSM Bright.' });
    }
  });

  // ---------------- Developers (Admin) ----------------
  app.put('/api/developers/:id', requireAuth, requireRole(['admin']), async (req, res) => {
    if (!requireDb(req, res)) return;
    const id = sanitizeId(req.params.id || req.body?.id || '');
    const b = req.body ?? {};
    const name = String(b.name ?? '').trim().slice(0, 140);
    if (!name) {
      res.status(400).json({ error: 'Nama pengembang wajib diisi.' });
      return;
    }

    const email = typeof b.email === 'string' ? b.email.trim().slice(0, 160) : '';
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Format email pengembang tidak valid.' });
      return;
    }

    const rawWebsite = typeof b.website === 'string' ? b.website.trim().slice(0, 300) : '';
    let website: string | null = null;
    if (rawWebsite) {
      try {
        const parsed = new URL(/^https?:\/\//i.test(rawWebsite) ? rawWebsite : `https://${rawWebsite}`);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          res.status(400).json({ error: 'Website harus menggunakan tautan http atau https.' });
          return;
        }
        website = parsed.toString();
      } catch {
        res.status(400).json({ error: 'Format URL website tidak valid.' });
        return;
      }
    }

    const rawLat = b.officeLat === '' || b.officeLat === null || b.officeLat === undefined ? null : Number(b.officeLat);
    const rawLng = b.officeLng === '' || b.officeLng === null || b.officeLng === undefined ? null : Number(b.officeLng);
    if ((rawLat === null) !== (rawLng === null)) {
      res.status(400).json({ error: 'Isi kedua nilai Latitude dan Longitude kantor pengembang atau kosongkan keduanya.' });
      return;
    }
    if (rawLat !== null && rawLng !== null) {
      if (!Number.isFinite(rawLat) || rawLat < -90 || rawLat > 90) {
        res.status(400).json({ error: 'Latitude kantor pengembang harus di antara -90 hingga 90.' });
        return;
      }
      if (!Number.isFinite(rawLng) || rawLng < -180 || rawLng > 180) {
        res.status(400).json({ error: 'Longitude kantor pengembang harus di antara -180 hingga 180.' });
        return;
      }
    }

    const contactPerson = b.contactPerson ? String(b.contactPerson).trim().slice(0, 120) : null;
    const whatsapp = b.whatsapp ? String(b.whatsapp).replace(/[^0-9+\s()-]/g, '').trim().slice(0, 40) : null;
    const phone = b.phone ? String(b.phone).replace(/[^0-9+\s()-]/g, '').trim().slice(0, 40) : null;
    const officeAddress = b.officeAddress ? String(b.officeAddress).trim().slice(0, 300) : null;
    const officeHours = b.officeHours ? String(b.officeHours).trim().slice(0, 120) : null;

    try {
      const result = await getPool().query(
        `INSERT INTO developers (
          id, name, contact_person, whatsapp, phone, email, website,
          office_address, office_hours, office_lat, office_lng
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
        ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name,
          contact_person = EXCLUDED.contact_person,
          whatsapp = EXCLUDED.whatsapp,
          phone = EXCLUDED.phone,
          email = EXCLUDED.email,
          website = EXCLUDED.website,
          office_address = EXCLUDED.office_address,
          office_hours = EXCLUDED.office_hours,
          office_lat = EXCLUDED.office_lat,
          office_lng = EXCLUDED.office_lng,
          updated_at = NOW()
        RETURNING *`,
        [
          id,
          name,
          contactPerson || null,
          whatsapp || null,
          phone || null,
          email || null,
          website,
          officeAddress || null,
          officeHours || null,
          rawLat,
          rawLng,
        ],
      );
      await bumpCatalogVersion();
      res.json({ developer: mapDeveloperRow(result.rows[0]) });
    } catch {
      res.status(500).json({ error: 'Gagal menyimpan data pengembang.' });
    }
  });

  app.delete('/api/developers/:id', requireAuth, requireRole(['admin']), async (req, res) => {
    if (!requireDb(req, res)) return;
    const id = req.params.id;
    const confirmName = String(req.body?.confirmName ?? '').trim();
    if (!isValidId(id)) {
      res.status(400).json({ error: 'ID pengembang tidak valid.' });
      return;
    }
    try {
      const outcome = await withTransaction(async (client) => {
        const existing = await client.query<{ id: string; name: string }>(
          'SELECT id, name FROM developers WHERE id = $1',
          [id],
        );
        if (existing.rowCount === 0) {
          return { status: 404 as const, error: 'Pengembang tidak ditemukan.' };
        }
        const devName = existing.rows[0].name;
        if (confirmName !== devName.trim()) {
          return {
            status: 400 as const,
            error: `Konfirmasi tidak cocok. Ketik persis "${devName}".`,
          };
        }
        await client.query('UPDATE projects SET developer_id = NULL, updated_at = NOW() WHERE developer_id = $1', [id]);
        await client.query('DELETE FROM developers WHERE id = $1', [id]);
        return { status: 200 as const, name: devName };
      });
      if (outcome.status !== 200) {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      await bumpCatalogVersion();
      res.json({ ok: true, deletedId: id, name: outcome.name });
    } catch {
      res.status(500).json({ error: 'Gagal menghapus pengembang.' });
    }
  });

  // ---------------- Projects (Admin) ----------------
  app.put('/api/projects/:id', requireAuth, requireRole(['admin']), async (req, res) => {
    if (!requireDb(req, res)) return;
    const id = sanitizeId(req.params.id || req.body?.id || '');
    const b = req.body ?? {};
    const name = String(b.name ?? '').trim().slice(0, 120);
    const city = String(b.city ?? '').trim().slice(0, 80);
    if (!name || !city) {
      res.status(400).json({ error: 'Nama proyek dan kota wajib diisi.' });
      return;
    }
    const rawDevId = typeof b.developerId === 'string' ? b.developerId.trim() : '';
    const developerId = rawDevId ? rawDevId : null;
    if (developerId && !isValidId(developerId)) {
      res.status(400).json({ error: 'ID pengembang tidak valid.' });
      return;
    }
    const rawHeroImage = typeof b.heroImage === 'string' ? b.heroImage.trim() : '';
    const isSafeHeroImage =
      !rawHeroImage ||
      rawHeroImage.startsWith('https://') ||
      rawHeroImage.startsWith('http://') ||
      rawHeroImage.startsWith('/') ||
      /^data:image\/(jpeg|jpg|png|webp);base64,/i.test(rawHeroImage);
    if (!isSafeHeroImage) {
      res.status(400).json({ error: 'Format gambar proyek tidak valid. Gunakan URL http/https atau file JPG/PNG/WebP.' });
      return;
    }
    const heroImage = rawHeroImage
      ? rawHeroImage.slice(0, rawHeroImage.startsWith('data:image/') ? 1_500_000 : 500)
      : null;
    try {
      if (developerId) {
        const devCheck = await getPool().query('SELECT id FROM developers WHERE id = $1', [developerId]);
        if (devCheck.rowCount === 0) {
          res.status(400).json({ error: 'Pengembang yang dipilih tidak ditemukan.' });
          return;
        }
      }
      const result = await getPool().query(
        `INSERT INTO projects (id, developer_id, name, city, address, description, center_lng, center_lat, default_zoom, hero_image, highlights)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb)
         ON CONFLICT (id) DO UPDATE SET
           developer_id = EXCLUDED.developer_id,
           name = EXCLUDED.name,
           city = EXCLUDED.city,
           address = EXCLUDED.address,
           description = EXCLUDED.description,
           center_lng = EXCLUDED.center_lng,
           center_lat = EXCLUDED.center_lat,
           default_zoom = EXCLUDED.default_zoom,
           hero_image = EXCLUDED.hero_image,
           highlights = EXCLUDED.highlights,
           updated_at = NOW()
         RETURNING *`,
        [
          id,
          developerId,
          name,
          city,
          b.address ? String(b.address).slice(0, 240) : null,
          b.description ? String(b.description).slice(0, 1200) : null,
          Number(b.centerLng) || 100.401205,
          Number(b.centerLat) || -0.902037,
          Number(b.defaultZoom) || 15.5,
          heroImage,
          JSON.stringify(Array.isArray(b.highlights) ? b.highlights.slice(0, 8) : []),
        ],
      );
      await bumpCatalogVersion();
      res.json({ project: mapProjectRow(result.rows[0]) });
    } catch {
      res.status(500).json({ error: 'Gagal menyimpan proyek.' });
    }
  });

  app.delete('/api/projects/:id', requireAuth, requireRole(['admin']), async (req, res) => {
    if (!requireDb(req, res)) return;
    const id = req.params.id;
    const confirmName = String(req.body?.confirmName ?? '').trim();
    if (!isValidId(id)) {
      res.status(400).json({ error: 'ID proyek tidak valid.' });
      return;
    }
    try {
      const outcome = await withTransaction(async (client) => {
        const projRes = await client.query<{ id: string; name: string }>(
          'SELECT id, name FROM projects WHERE id = $1 FOR UPDATE',
          [id],
        );
        const proj = projRes.rows[0];
        if (!proj) return { status: 404 as const, error: 'Proyek tidak ditemukan.' };
        if (confirmName !== proj.name.trim()) {
          return {
            status: 400 as const,
            error: 'Nama konfirmasi tidak sesuai dengan nama proyek.',
          };
        }

        // Preserve global layers & features so shared roads/OSM layers remain intact
        await client.query(
          'UPDATE custom_layers SET project_id = NULL WHERE project_id = $1 AND is_global = TRUE',
          [id],
        );
        await client.query(
          'UPDATE map_features SET project_id = NULL WHERE project_id = $1 AND is_global = TRUE',
          [id],
        );

        await client.query('DELETE FROM financial_transactions WHERE project_id = $1', [id]);
        await client.query('DELETE FROM bookings WHERE project_id = $1', [id]);
        await client.query('DELETE FROM lots WHERE project_id = $1', [id]);
        await client.query('DELETE FROM house_types WHERE project_id = $1', [id]);
        await client.query('DELETE FROM clusters WHERE project_id = $1', [id]);
        await client.query('DELETE FROM map_features WHERE project_id = $1 AND is_global = FALSE', [id]);
        await client.query('DELETE FROM custom_layers WHERE project_id = $1 AND is_global = FALSE', [id]);
        await client.query('DELETE FROM projects WHERE id = $1', [id]);
        return { status: 200 as const, deletedId: id };
      });

      if (outcome.status !== 200) {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      await bumpCatalogVersion();
      await bumpMvtVersion(id);
      res.json({ ok: true, id: outcome.deletedId });
    } catch (err) {
      console.error('Delete project error:', err);
      res.status(500).json({ error: 'Gagal menghapus proyek beserta data terkait.' });
    }
  });

  // ---------------- Clusters & House Types (Admin & Sales quick-create) ----------------
  app.put('/api/clusters/:id', requireAuth, requireRole(['admin', 'sales']), async (req, res) => {
    if (!requireDb(req, res)) return;
    const id = sanitizeId(req.params.id || req.body?.id || '');
    const b = req.body ?? {};
    const projectId = String(b.projectId ?? '');
    const name = String(b.name ?? '').trim().slice(0, 120);
    const code = String(b.code ?? '').trim().slice(0, 32);
    const isDefault = Boolean(b.isDefault);
    if (!isValidId(projectId) || !name || !code) {
      res.status(400).json({ error: 'Proyek, nama cluster, dan kode cluster wajib diisi.' });
      return;
    }
    const boundaryPoints = Array.isArray(b.boundaryPoints) && b.boundaryPoints.length >= 3 ? b.boundaryPoints : null;
    const geomJson = boundaryPoints
      ? JSON.stringify({ type: 'Polygon', coordinates: [ensureClosedRing(boundaryPoints)] })
      : null;
    try {
      const saved = await withTransaction(async (client) => {
        if (isDefault) {
          await client.query(
            'UPDATE clusters SET is_default = FALSE, updated_at = NOW() WHERE project_id = $1 AND id <> $2 AND is_default = TRUE',
            [projectId, id],
          );
        }
        const result = await client.query(
          `INSERT INTO clusters (
             id, project_id, name, code, description, center_lng, center_lat, default_zoom, is_default, boundary_points, boundary_geom
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb, CASE WHEN $11::text IS NULL THEN NULL ELSE ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON($11::text), 4326)) END)
           ON CONFLICT (id) DO UPDATE SET
             name = EXCLUDED.name,
             code = EXCLUDED.code,
             description = EXCLUDED.description,
             center_lng = EXCLUDED.center_lng,
             center_lat = EXCLUDED.center_lat,
             default_zoom = EXCLUDED.default_zoom,
             is_default = EXCLUDED.is_default,
             boundary_points = EXCLUDED.boundary_points,
             boundary_geom = EXCLUDED.boundary_geom,
             updated_at = NOW()
           RETURNING *`,
          [
            id,
            projectId,
            name,
            code,
            b.description ? String(b.description).slice(0, 600) : null,
            Number(b.centerLng) || 100.401205,
            Number(b.centerLat) || -0.902037,
            Number(b.defaultZoom) || 17.5,
            isDefault,
            boundaryPoints ? JSON.stringify(boundaryPoints) : null,
            geomJson,
          ],
        );
        return mapClusterRow(result.rows[0]);
      });
      await bumpCatalogVersion();
      await bumpMvtVersion(projectId);
      res.json({ cluster: saved });
    } catch (err) {
      console.error('Save cluster error:', err);
      res.status(500).json({ error: 'Gagal menyimpan cluster ke PostgreSQL.' });
    }
  });

  app.delete('/api/clusters/:id', requireAuth, requireRole(['admin']), async (req, res) => {
    if (!requireDb(req, res)) return;
    const id = req.params.id;
    const confirmName = String(req.body?.confirmName ?? '').trim();
    if (!isValidId(id)) {
      res.status(400).json({ error: 'ID cluster tidak valid.' });
      return;
    }
    try {
      const outcome = await withTransaction(async (client) => {
        const clsRes = await client.query<{ id: string; name: string; project_id: string }>(
          'SELECT id, name, project_id FROM clusters WHERE id = $1 FOR UPDATE',
          [id],
        );
        const cls = clsRes.rows[0];
        if (!cls) return { status: 404 as const, error: 'Cluster tidak ditemukan.' };
        if (confirmName !== cls.name.trim()) {
          return {
            status: 400 as const,
            error: 'Nama konfirmasi tidak sesuai dengan nama cluster.',
          };
        }
        await client.query(
          `DELETE FROM financial_transactions
           WHERE booking_id IN (SELECT id FROM bookings WHERE cluster_id = $1)
              OR lot_id IN (SELECT id FROM lots WHERE cluster_id = $1)`,
          [id],
        );
        await client.query('DELETE FROM bookings WHERE cluster_id = $1', [id]);
        await client.query('DELETE FROM lots WHERE cluster_id = $1', [id]);
        await client.query('DELETE FROM clusters WHERE id = $1', [id]);
        return { status: 200 as const, projectId: cls.project_id };
      });
      if (outcome.status !== 200) {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      await bumpCatalogVersion();
      await bumpMvtVersion(outcome.projectId);
      res.json({ ok: true, id });
    } catch (err) {
      console.error('Delete cluster error:', err);
      res.status(500).json({ error: 'Gagal menghapus cluster.' });
    }
  });

  app.put('/api/house-types/:id', requireAuth, requireRole(['admin', 'sales']), async (req, res) => {
    if (!requireDb(req, res)) return;
    const id = sanitizeId(req.params.id || req.body?.id || '');
    const b = req.body ?? {};
    const projectId = String(b.projectId ?? '');
    const name = String(b.name ?? '').trim().slice(0, 120);
    const code = String(b.code ?? '').trim().slice(0, 32);
    if (!isValidId(projectId) || !name || !code) {
      res.status(400).json({ error: 'Proyek, nama tipe rumah, dan kode wajib diisi.' });
      return;
    }
    const rawImageUrl = typeof b.imageUrl === 'string' ? b.imageUrl.trim() : '';
    const isSafeImageUrl =
      !rawImageUrl ||
      rawImageUrl.startsWith('https://') ||
      rawImageUrl.startsWith('http://') ||
      rawImageUrl.startsWith('/') ||
      /^data:image\/(jpeg|jpg|png|webp);base64,/i.test(rawImageUrl);
    if (!isSafeImageUrl) {
      res.status(400).json({ error: 'Format gambar tipe rumah tidak valid. Gunakan URL http/https atau file JPG/PNG/WebP.' });
      return;
    }
    const imageUrl = rawImageUrl
      ? rawImageUrl.slice(0, rawImageUrl.startsWith('data:image/') ? 1_500_000 : 500)
      : null;
    try {
      const result = await getPool().query(
        `INSERT INTO house_types (
           id, project_id, name, code, building_area, land_area, bedrooms, bathrooms,
           floors, carport, electricity_va, base_price, image_url, tagline, description,
           roof_spec, wall_spec, floor_spec
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
         ON CONFLICT (id) DO UPDATE SET
           name = EXCLUDED.name,
           code = EXCLUDED.code,
           building_area = EXCLUDED.building_area,
           land_area = EXCLUDED.land_area,
           bedrooms = EXCLUDED.bedrooms,
           bathrooms = EXCLUDED.bathrooms,
           floors = EXCLUDED.floors,
           carport = EXCLUDED.carport,
           electricity_va = EXCLUDED.electricity_va,
           base_price = EXCLUDED.base_price,
           image_url = EXCLUDED.image_url,
           tagline = EXCLUDED.tagline,
           description = EXCLUDED.description,
           roof_spec = EXCLUDED.roof_spec,
           wall_spec = EXCLUDED.wall_spec,
           floor_spec = EXCLUDED.floor_spec,
           updated_at = NOW()
         RETURNING *`,
        [
          id,
          projectId,
          name,
          code,
          Math.max(0, Number(b.buildingArea) || 36),
          Math.max(0, Number(b.landArea) || 72),
          Math.max(0, Math.round(Number(b.bedrooms) || 2)),
          Math.max(0, Math.round(Number(b.bathrooms) || 1)),
          Math.max(1, Math.round(Number(b.floors) || 1)),
          Math.max(0, Math.round(Number(b.carport) || 1)),
          Math.max(450, Math.round(Number(b.electricityVa) || 1300)),
          Math.max(1, Math.round(Number(b.basePrice) || 450_000_000)),
          imageUrl,
          b.tagline ? String(b.tagline).slice(0, 160) : null,
          b.description ? String(b.description).slice(0, 1000) : null,
          b.roofSpec ? String(b.roofSpec).slice(0, 160) : null,
          b.wallSpec ? String(b.wallSpec).slice(0, 160) : null,
          b.floorSpec ? String(b.floorSpec).slice(0, 160) : null,
        ],
      );
      await bumpCatalogVersion();
      await bumpMvtVersion(projectId);
      res.json({ houseType: mapHouseTypeRow(result.rows[0]) });
    } catch (err) {
      console.error('Save house type error:', err);
      res.status(500).json({ error: 'Gagal menyimpan tipe rumah ke PostgreSQL.' });
    }
  });

  app.delete('/api/house-types/:id', requireAuth, requireRole(['admin', 'sales']), async (req, res) => {
    if (!requireDb(req, res)) return;
    const id = String(req.params.id ?? '');
    if (!isValidId(id)) {
      res.status(400).json({ error: 'ID tipe rumah tidak valid.' });
      return;
    }
    try {
      const usageRes = await getPool().query<{ cnt: number }>(
        'SELECT COUNT(*)::int AS cnt FROM lots WHERE house_type_id = $1',
        [id],
      );
      const count = Number(usageRes.rows[0]?.cnt ?? 0);
      if (count > 0) {
        res.status(409).json({
          error: `Tipe rumah tidak bisa dihapus karena masih digunakan oleh ${count} kavling. Ubah tipe rumah kavling tersebut terlebih dahulu.`,
        });
        return;
      }
      const delRes = await getPool().query(
        'DELETE FROM house_types WHERE id = $1 RETURNING project_id',
        [id],
      );
      if (!delRes.rows[0]) {
        res.status(404).json({ error: 'Tipe rumah tidak ditemukan.' });
        return;
      }
      await bumpCatalogVersion();
      await bumpMvtVersion(String(delRes.rows[0].project_id));
      res.json({ ok: true });
    } catch (err) {
      console.error('Delete house type error:', err);
      res.status(500).json({ error: 'Gagal menghapus tipe rumah dari PostgreSQL.' });
    }
  });

  const ALLOWED_ROAD_KINDS = new Set([
    'residential',
    'service',
    'unclassified',
    'living_street',
    'tertiary',
    'secondary',
    'primary',
    'track',
    'footway',
  ]);

  app.post('/api/layers/road-segment', requireAuth, requireRole(['admin', 'sales']), async (req: AuthedRequest, res) => {
    if (!requireDb(req, res)) return;
    const b = req.body ?? {};
    const projectId = String(b.projectId ?? '');
    const name = String(b.name ?? '').trim().slice(0, 100);
    const kind = String(b.kind ?? 'residential').trim().toLowerCase();
    const rawCoords = Array.isArray(b.coords) ? b.coords : [];
    const coords = rawCoords
      .filter(
        (p: unknown): p is { lng: number; lat: number } =>
          typeof p === 'object' &&
          p !== null &&
          Number.isFinite(Number((p as { lng?: unknown }).lng)) &&
          Number.isFinite(Number((p as { lat?: unknown }).lat)),
      )
      .slice(0, 200)
      .map((p: { lng: number; lat: number }) => ({
        lng: Number(Number(p.lng).toFixed(6)),
        lat: Number(Number(p.lat).toFixed(6)),
      }));

    if (!isValidId(projectId)) {
      res.status(400).json({ error: 'ID proyek referensi tidak valid.' });
      return;
    }
    if (!ALLOWED_ROAD_KINDS.has(kind)) {
      res.status(400).json({ error: 'Jenis jalan tidak valid.' });
      return;
    }
    if (coords.length < 2) {
      res.status(400).json({ error: 'Jalan baru minimal memiliki 2 titik koordinat.' });
      return;
    }

    const globalLayerId = 'custom-roads-global';
    const extId = sanitizeId(`road-${Date.now()}-${Math.floor(Math.random() * 1000)}`);

    try {
      const result = await withTransaction(async (client) => {
        await client.query(
          `INSERT INTO custom_layers (id, project_id, name, source_type, category, color, fill_opacity, line_width, visible, z_index, feature_count, created_by, is_global)
           VALUES ($1,$2,'Jalan Buatan (Global)','manual','road','#FFFFFF',0.95,6,TRUE,4,0,$3,TRUE)
           ON CONFLICT (id) DO NOTHING`,
          [globalLayerId, projectId, req.user!.uid],
        );
        const geoJson = JSON.stringify({
          type: 'LineString',
          coordinates: coords.map((p: { lng: number; lat: number }) => [p.lng, p.lat]),
        });
        await client.query(
          `INSERT INTO map_features (layer_id, project_id, is_global, ext_id, category, kind, name, geom)
           VALUES ($1,$2,TRUE,$3,'road',$4,$5,ST_SetSRID(ST_GeomFromGeoJSON($6), 4326))`,
          [globalLayerId, projectId, extId, kind, name, geoJson],
        );
        const upd = await client.query(
          `UPDATE custom_layers
           SET feature_count = (SELECT COUNT(*)::int FROM map_features WHERE layer_id = $1),
               updated_at = NOW()
           WHERE id = $1
           RETURNING *`,
          [globalLayerId],
        );
        return {
          layer: mapLayerRow(upd.rows[0]),
          extId,
        };
      });

      await bumpCatalogVersion();
      await bumpGlobalMvtVersion();
      res.status(201).json(result);
    } catch (err) {
      console.error('Save road segment error:', err);
      res.status(500).json({ error: 'Gagal menyimpan jalan baru ke PostGIS.' });
    }
  });

  app.get('/api/layers/road-segments', requireAuth, requireRole(['admin', 'sales']), async (_req, res) => {
    if (!requireDb(_req, res)) return;
    try {
      const result = await getPool().query<{
        ext_id: string;
        name: string | null;
        kind: string | null;
        geojson: string;
        length_m: number;
      }>(
        `SELECT ext_id,
                name,
                kind,
                ST_AsGeoJSON(geom) AS geojson,
                COALESCE(ROUND(ST_Length(geom::geography)::numeric, 1), 0)::float8 AS length_m
         FROM map_features
         WHERE layer_id = 'custom-roads-global'
           AND category = 'road'
         ORDER BY id DESC`,
      );
      const segments = result.rows
        .map((row) => {
          try {
            const parsed = JSON.parse(row.geojson) as {
              type?: string;
              coordinates?: number[][] | number[][][];
            };
            const rawCoords =
              parsed.type === 'LineString' && Array.isArray(parsed.coordinates)
                ? (parsed.coordinates as number[][])
                : parsed.type === 'MultiLineString' &&
                    Array.isArray(parsed.coordinates) &&
                    Array.isArray(parsed.coordinates[0])
                  ? (parsed.coordinates[0] as number[][])
                  : [];
            const coords = rawCoords
              .filter(
                (pt) =>
                  Array.isArray(pt) &&
                  pt.length >= 2 &&
                  Number.isFinite(Number(pt[0])) &&
                  Number.isFinite(Number(pt[1])),
              )
              .map((pt) => ({
                lng: Number(Number(pt[0]).toFixed(6)),
                lat: Number(Number(pt[1]).toFixed(6)),
              }));
            if (coords.length < 2) return null;
            return {
              extId: String(row.ext_id),
              name: row.name ? String(row.name) : '',
              kind: row.kind ? String(row.kind) : 'residential',
              coords,
              lengthMeters: Number(row.length_m) || 0,
            };
          } catch {
            return null;
          }
        })
        .filter((item): item is NonNullable<typeof item> => item !== null);
      res.json({ segments });
    } catch (err) {
      console.error('List road segments error:', err);
      res.status(500).json({ error: 'Gagal memuat daftar ruas jalan global.' });
    }
  });

  app.put('/api/layers/road-segment/:extId', requireAuth, requireRole(['admin']), async (req: AuthedRequest, res) => {
    if (!requireDb(req, res)) return;
    const extId = String(req.params.extId ?? '');
    if (!isValidId(extId)) {
      res.status(400).json({ error: 'ID ruas jalan tidak valid.' });
      return;
    }
    const b = req.body ?? {};
    const name = String(b.name ?? '').trim().slice(0, 100);
    const kind = String(b.kind ?? 'residential').trim().toLowerCase();
    const rawCoords = Array.isArray(b.coords) ? b.coords : [];
    const coords = rawCoords
      .filter(
        (p: unknown): p is { lng: number; lat: number } =>
          typeof p === 'object' &&
          p !== null &&
          Number.isFinite(Number((p as { lng?: unknown }).lng)) &&
          Number.isFinite(Number((p as { lat?: unknown }).lat)) &&
          Number((p as { lng?: unknown }).lng) >= -180 &&
          Number((p as { lng?: unknown }).lng) <= 180 &&
          Number((p as { lat?: unknown }).lat) >= -90 &&
          Number((p as { lat?: unknown }).lat) <= 90,
      )
      .slice(0, 200)
      .map((p: { lng: number; lat: number }) => ({
        lng: Number(Number(p.lng).toFixed(6)),
        lat: Number(Number(p.lat).toFixed(6)),
      }));

    if (!ALLOWED_ROAD_KINDS.has(kind)) {
      res.status(400).json({ error: 'Jenis jalan tidak valid.' });
      return;
    }
    if (coords.length < 2) {
      res.status(400).json({ error: 'Jalan minimal memiliki 2 titik koordinat.' });
      return;
    }

    const globalLayerId = 'custom-roads-global';
    try {
      const outcome = await withTransaction(async (client) => {
        const geoJson = JSON.stringify({
          type: 'LineString',
          coordinates: coords.map((p: { lng: number; lat: number }) => [p.lng, p.lat]),
        });
        const updFeat = await client.query<{ ext_id: string; name: string | null; kind: string | null; length_m: number }>(
          `UPDATE map_features
           SET name = $1,
               kind = $2,
               geom = ST_SetSRID(ST_GeomFromGeoJSON($3), 4326)
           WHERE layer_id = $4 AND ext_id = $5 AND category = 'road'
           RETURNING ext_id,
                     name,
                     kind,
                     COALESCE(ROUND(ST_Length(geom::geography)::numeric, 1), 0)::float8 AS length_m`,
          [name, kind, geoJson, globalLayerId, extId],
        );
        if (!updFeat.rows[0]) {
          return { status: 404 as const, error: 'Ruas jalan global tidak ditemukan.' };
        }
        const updLayer = await client.query(
          `UPDATE custom_layers
           SET updated_at = NOW()
           WHERE id = $1
           RETURNING *`,
          [globalLayerId],
        );
        return {
          status: 200 as const,
          layer: updLayer.rows[0] ? mapLayerRow(updLayer.rows[0]) : null,
          segment: {
            extId: String(updFeat.rows[0].ext_id),
            name: updFeat.rows[0].name ? String(updFeat.rows[0].name) : '',
            kind: updFeat.rows[0].kind ? String(updFeat.rows[0].kind) : kind,
            coords,
            lengthMeters: Number(updFeat.rows[0].length_m) || 0,
          },
        };
      });
      if (outcome.status !== 200) {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      await bumpCatalogVersion();
      await bumpGlobalMvtVersion();
      res.json({ layer: outcome.layer, segment: outcome.segment });
    } catch (err) {
      console.error('Update road segment error:', err);
      res.status(500).json({ error: 'Gagal memperbarui ruas jalan di PostGIS.' });
    }
  });

  app.delete('/api/layers/road-segment/:extId', requireAuth, requireRole(['admin']), async (req: AuthedRequest, res) => {
    if (!requireDb(req, res)) return;
    const extId = String(req.params.extId ?? '');
    if (!isValidId(extId)) {
      res.status(400).json({ error: 'ID ruas jalan tidak valid.' });
      return;
    }
    const globalLayerId = 'custom-roads-global';
    try {
      const outcome = await withTransaction(async (client) => {
        const delRes = await client.query(
          `DELETE FROM map_features
           WHERE layer_id = $1 AND ext_id = $2 AND category = 'road'
           RETURNING ext_id`,
          [globalLayerId, extId],
        );
        if (!delRes.rows[0]) {
          return { status: 404 as const, error: 'Ruas jalan global tidak ditemukan.' };
        }
        const updLayer = await client.query(
          `UPDATE custom_layers
           SET feature_count = (SELECT COUNT(*)::int FROM map_features WHERE layer_id = $1),
               updated_at = NOW()
           WHERE id = $1
           RETURNING *`,
          [globalLayerId],
        );
        return {
          status: 200 as const,
          layer: updLayer.rows[0] ? mapLayerRow(updLayer.rows[0]) : null,
          extId,
        };
      });
      if (outcome.status !== 200) {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      await bumpCatalogVersion();
      await bumpGlobalMvtVersion();
      res.json({ ok: true, layer: outcome.layer, extId: outcome.extId });
    } catch (err) {
      console.error('Delete road segment error:', err);
      res.status(500).json({ error: 'Gagal menghapus ruas jalan global.' });
    }
  });

  // ---------------- Lots (Admin & Sales) ----------------
  app.put('/api/lots/:id', requireAuth, requireRole(['admin', 'sales']), async (req, res) => {
    if (!requireDb(req, res)) return;
    const id = sanitizeId(req.params.id || req.body?.id || '');
    const b = req.body ?? {};
    const status = String(b.status ?? 'available');
    const polygonPoints = Array.isArray(b.polygonPoints) ? b.polygonPoints : [];
    if (!isValidId(b.projectId) || !isValidId(b.clusterId) || !isValidId(b.houseTypeId)) {
      res.status(400).json({ error: 'Relasi proyek, cluster, atau tipe rumah tidak valid.' });
      return;
    }
    if (!ALLOWED_LOT_STATUS.has(status) || polygonPoints.length < 3 || polygonPoints.length > 60) {
      res.status(400).json({ error: 'Status atau poligon kavling tidak valid.' });
      return;
    }
    const geomJson = JSON.stringify({
      type: 'Polygon',
      coordinates: [ensureClosedRing(polygonPoints)],
    });
    try {
      const result = await getPool().query(
        `INSERT INTO lots (
          id, project_id, cluster_id, house_type_id, block, unit_number, code,
          land_area, building_area, orientation, price, status, notes,
          polygon_points, geom, centroid_lng, centroid_lat, active_booking_id, assigned_sales_name
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb, ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON($15), 4326)), $16,$17,$18,$19)
        ON CONFLICT (id) DO UPDATE SET
          cluster_id = EXCLUDED.cluster_id,
          house_type_id = EXCLUDED.house_type_id,
          block = EXCLUDED.block,
          unit_number = EXCLUDED.unit_number,
          code = EXCLUDED.code,
          land_area = EXCLUDED.land_area,
          building_area = EXCLUDED.building_area,
          orientation = EXCLUDED.orientation,
          price = EXCLUDED.price,
          status = EXCLUDED.status,
          notes = EXCLUDED.notes,
          polygon_points = EXCLUDED.polygon_points,
          geom = EXCLUDED.geom,
          centroid_lng = EXCLUDED.centroid_lng,
          centroid_lat = EXCLUDED.centroid_lat,
          assigned_sales_name = EXCLUDED.assigned_sales_name,
          updated_at = NOW()
        RETURNING *`,
        [
          id,
          b.projectId,
          b.clusterId,
          b.houseTypeId,
          String(b.block ?? 'A').slice(0, 16),
          String(b.unitNumber ?? '01').slice(0, 16),
          String(b.code ?? 'A-01').slice(0, 40),
          Math.max(1, Number(b.landArea) || 72),
          Math.max(0, Number(b.buildingArea) || 0),
          String(b.orientation ?? 'Utara').slice(0, 24),
          Math.max(1, Math.round(Number(b.price) || 500_000_000)),
          status,
          b.notes ? String(b.notes).slice(0, 400) : null,
          JSON.stringify(polygonPoints),
          geomJson,
          Number(b.centroidLng),
          Number(b.centroidLat),
          b.activeBookingId ?? null,
          b.assignedSalesName ? String(b.assignedSalesName).slice(0, 100) : null,
        ],
      );
      await bumpCatalogVersion();
      await bumpMvtVersion(b.projectId);
      res.json({ lot: mapLotRow(result.rows[0]) });
    } catch (err) {
      console.error('Save lot error:', err);
      res.status(500).json({ error: 'Gagal menyimpan kavling ke PostGIS.' });
    }
  });

  app.delete('/api/lots/:id', requireAuth, requireRole(['admin']), async (req, res) => {
    if (!requireDb(req, res)) return;
    if (!isValidId(req.params.id)) {
      res.status(400).json({ error: 'ID kavling tidak valid.' });
      return;
    }
    try {
      const result = await getPool().query('DELETE FROM lots WHERE id = $1 RETURNING project_id', [
        req.params.id,
      ]);
      if (result.rows[0]) {
        await bumpCatalogVersion();
        await bumpMvtVersion(String(result.rows[0].project_id));
      }
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Gagal menghapus kavling.' });
    }
  });

  // ---------------- Custom Spatial Layers & PostGIS Features ----------------
  app.get('/api/layers/external-status', async (req, res) => {
    const dbConfigured = isDbConfigured();
    if (dbConfigured && !isDbInitialized()) {
      await ensureDatabaseReady();
    }
    const force = req.query.refresh === '1';
    const osm2pgsql = await detectOsm2pgsqlTables(force);
    res.json({
      dbConfigured,
      dbConnected: dbConfigured && isDbInitialized(),
      osm2pgsql,
    });
  });

  app.post('/api/layers', requireAuth, requireRole(['admin']), async (req: AuthedRequest, res) => {
    if (!requireDb(req, res)) return;
    const b = req.body ?? {};
    const projectId = String(b.projectId ?? '');
    const category = String(b.category ?? 'building');
    const sourceType = String(b.sourceType ?? 'geojson');
    const isGlobal = Boolean(b.isGlobal);
    const features: StoredMapFeature[] = Array.isArray(b.features) ? b.features.slice(0, 25000) : [];
    if (!isValidId(projectId) || !ALLOWED_LAYER_CATEGORIES.has(category)) {
      res.status(400).json({ error: 'Proyek atau kategori layer tidak valid.' });
      return;
    }
    const id = sanitizeId(b.id || `layer-${Date.now()}-${Math.floor(Math.random() * 1000)}`);
    try {
      const layer = await withTransaction(async (client) => {
        const resLayer = await client.query(
          `INSERT INTO custom_layers (id, project_id, name, source_type, category, color, fill_opacity, line_width, visible, z_index, feature_count, created_by, is_global)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,0,$11,$12)
           RETURNING *`,
          [
            id,
            projectId,
            String(b.name ?? 'Layer Kustom').slice(0, 120),
            sourceType === 'osm_pbf' || sourceType === 'manual' ? sourceType : 'geojson',
            category,
            String(b.color ?? '#3D6B57').slice(0, 24),
            Math.min(1, Math.max(0, Number(b.fillOpacity ?? 0.9))),
            Math.min(12, Math.max(0, Number(b.lineWidth ?? 2))),
            b.visible !== false,
            Math.min(100, Math.max(0, Number(b.zIndex ?? 1))),
            req.user!.uid,
            isGlobal,
          ],
        );
        const insertedCount = await insertFeaturesBatch(client, id, projectId, category, features, isGlobal);
        const updated = await client.query(
          `UPDATE custom_layers SET feature_count = $1 WHERE id = $2 RETURNING *`,
          [insertedCount, id],
        );
        return mapLayerRow(updated.rows[0] ?? resLayer.rows[0]);
      });

      await bumpCatalogVersion();
      if (isGlobal) {
        await bumpGlobalMvtVersion();
      } else {
        await bumpMvtVersion(projectId);
      }
      res.status(201).json({ layer });
    } catch (err) {
      console.error('Save layer error:', err);
      res.status(500).json({ error: 'Gagal menyimpan layer spasial ke PostGIS.' });
    }
  });

  app.post(
    '/api/import/osm-pbf-to-db',
    requireAuth,
    requireRole(['admin']),
    async (req: AuthedRequest, res) => {
      if (!requireDb(req, res)) return;
      const contentLength = Number(req.headers['content-length'] || '0');
      if (Number.isFinite(contentLength) && contentLength > deps.maxPbfBytes) {
        res.setHeader('Connection', 'close');
        res.status(413).json({ error: 'Ukuran file melebihi batas maksimal 500 MB.' });
        res.on('finish', () => req.destroy());
        return;
      }
      const projectId = String(req.query.projectId ?? '');
      const baseName = String(req.query.name ?? 'OSM Import').trim().slice(0, 80);
      const catsParam = String(req.query.categories || 'landuse,water,road,building,facility');
      const isGlobal = String(req.query.isGlobal ?? 'true').toLowerCase() !== 'false';
      if (!isValidId(projectId)) {
        res.status(400).json({ error: 'projectId tidak valid.' });
        return;
      }
      const filterCats = new Set(
        catsParam
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .filter((c) => ALLOWED_LAYER_CATEGORIES.has(c)),
      );

      try {
        const parsed = await deps.parseOsmPbfStream(req, filterCats, {
          maxTotal: 160_000,
          maxBytes: deps.maxPbfBytes,
        });
        if (!parsed.features.length) {
          res.status(422).json({ error: 'Tidak ada fitur yang cocok di file .osm.pbf tersebut.' });
          return;
        }

        const grouped = new Map<string, (StoredMapFeature & { category: string })[]>();
        for (const f of parsed.features) {
          const cat = ALLOWED_LAYER_CATEGORIES.has(f.category) ? f.category : 'building';
          const list = grouped.get(cat) ?? [];
          list.push(f);
          grouped.set(cat, list);
        }

        const order: (keyof typeof OSM_BRIGHT_CATEGORY_META)[] = [
          'landuse',
          'water',
          'road',
          'building',
          'facility',
          'boundary',
        ];
        const savedLayers: CustomLayer[] = [];

        await withTransaction(async (client) => {
          for (const cat of order) {
            const feats = grouped.get(cat);
            if (!feats?.length) continue;
            const meta = OSM_BRIGHT_CATEGORY_META[cat];
            const id = sanitizeId(`osm-${cat}-${Date.now()}-${Math.floor(Math.random() * 1000)}`);
            await client.query(
              `INSERT INTO custom_layers (id, project_id, name, source_type, category, color, fill_opacity, line_width, visible, z_index, feature_count, created_by, is_global)
               VALUES ($1,$2,$3,'osm_pbf',$4,$5,$6,$7,TRUE,$8,0,$9,$10)`,
              [
                id,
                projectId,
                `${baseName} — ${meta.suffix}`.slice(0, 120),
                cat,
                meta.color,
                meta.fillOpacity,
                meta.lineWidth,
                meta.zIndex,
                req.user!.uid,
                isGlobal,
              ],
            );
            const inserted = await insertFeaturesBatch(client, id, projectId, cat, feats, isGlobal);
            const upd = await client.query(
              `UPDATE custom_layers SET feature_count = $1 WHERE id = $2 RETURNING *`,
              [inserted, id],
            );
            savedLayers.push(mapLayerRow(upd.rows[0]));
          }
        });

        await bumpCatalogVersion();
        if (isGlobal) {
          await bumpGlobalMvtVersion();
        } else {
          await bumpMvtVersion(projectId);
        }
        res.status(201).json({
          layers: savedLayers,
          totalFeatures: parsed.features.length,
          stats: parsed.stats,
          bbox: parsed.focusBbox ?? parsed.bbox,
          pipeline: parsed.pipeline,
        });
      } catch (err) {
        const code = (err as { code?: string } | null)?.code;
        if (code === 'PBF_TOO_LARGE') {
          res.setHeader('Connection', 'close');
          res.status(413).json({ error: 'Ukuran file melebihi batas maksimal 500 MB.' });
          res.on('finish', () => req.destroy());
          return;
        }
        if (code === 'PBF_INVALID') {
          res.status(400).json({ error: 'File OSM.PBF kosong atau tidak valid.' });
          return;
        }
        console.error('OSM.PBF direct import error:', err);
        res.status(400).json({ error: 'Gagal memproses dan menyimpan file .osm.pbf ke PostGIS.' });
      }
    },
  );

  app.patch('/api/layers/:id', requireAuth, requireRole(['admin']), async (req, res) => {
    if (!requireDb(req, res)) return;
    if (!isValidId(req.params.id)) {
      res.status(400).json({ error: 'ID layer tidak valid.' });
      return;
    }
    const b = req.body ?? {};
    try {
      const result = await getPool().query(
        `UPDATE custom_layers SET
           visible = COALESCE($1, visible),
           fill_opacity = COALESCE($2, fill_opacity),
           z_index = COALESCE($3, z_index),
           name = COALESCE($4, name),
           updated_at = NOW()
         WHERE id = $5
         RETURNING *`,
        [
          typeof b.visible === 'boolean' ? b.visible : null,
          typeof b.fillOpacity === 'number' ? Math.min(1, Math.max(0, b.fillOpacity)) : null,
          typeof b.zIndex === 'number' ? Math.min(100, Math.max(0, Math.round(b.zIndex))) : null,
          typeof b.name === 'string' ? b.name.slice(0, 120) : null,
          req.params.id,
        ],
      );
      if (!result.rows[0]) {
        res.status(404).json({ error: 'Layer tidak ditemukan.' });
        return;
      }
      const layer = mapLayerRow(result.rows[0]);
      await bumpCatalogVersion();
      if (layer.isGlobal) {
        await bumpGlobalMvtVersion();
      } else {
        await bumpMvtVersion(layer.projectId);
      }
      res.json({ layer });
    } catch {
      res.status(500).json({ error: 'Gagal memperbarui layer.' });
    }
  });

  app.delete('/api/layers/:id', requireAuth, requireRole(['admin']), async (req, res) => {
    if (!requireDb(req, res)) return;
    if (!isValidId(req.params.id)) {
      res.status(400).json({ error: 'ID layer tidak valid.' });
      return;
    }
    try {
      const result = await getPool().query(
        'DELETE FROM custom_layers WHERE id = $1 RETURNING project_id, is_global',
        [req.params.id],
      );
      if (result.rows[0]) {
        await bumpCatalogVersion();
        if (result.rows[0].is_global) {
          await bumpGlobalMvtVersion();
        } else {
          await bumpMvtVersion(String(result.rows[0].project_id));
        }
      }
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Gagal menghapus layer.' });
    }
  });

  // ---------------- PostGIS ST_AsMVT Vector Tile Server (Redis Cached) ----------------
  app.get('/api/tiles/:projectId/:z/:x/:y.pbf', async (req, res) => {
    const { projectId } = req.params;
    const z = Number(req.params.z);
    const x = Number(req.params.x);
    const y = Number(req.params.y);
    if (
      !isValidId(projectId) ||
      !Number.isInteger(z) ||
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      z < 0 ||
      z > 22
    ) {
      res.status(400).end();
      return;
    }
    if (!isDbConfigured()) {
      res.status(204).end();
      return;
    }

    try {
      const [ver, globalVer, osm2pgsql] = await Promise.all([
        getMvtVersion(projectId),
        getGlobalMvtVersion(),
        detectOsm2pgsqlTables(),
      ]);
      const extFlag = `${osm2pgsql.polygon ? 'p' : ''}${osm2pgsql.line ? 'l' : ''}${osm2pgsql.point ? 't' : ''}` || '0';
      const cacheKey = `mvt:${projectId}:v${ver}:g${globalVer}:e${extFlag}:${z}:${x}:${y}`;
      const cached = await getBufferCache(cacheKey);
      if (cached) {
        res.setHeader('Content-Type', 'application/x-protobuf');
        res.setHeader('Cache-Control', 'public, max-age=120');
        res.setHeader('X-Cache', 'HIT');
        res.send(cached);
        return;
      }

      const unionBranches: string[] = [
        `SELECT
           mf.id::bigint AS id,
           mf.layer_id,
           mf.category,
           mf.kind,
           mf.name,
           cl.z_index,
           ST_AsMVTGeom(
             ST_Transform(mf.geom, 3857),
             bounds.env_3857,
             4096,
             128,
             true
           ) AS geom
         FROM map_features mf
         INNER JOIN custom_layers cl ON cl.id = mf.layer_id
         CROSS JOIN bounds
         WHERE (mf.project_id = $1 OR mf.is_global = TRUE)
           AND cl.visible = TRUE
           AND mf.geom && bounds.env_4326
           AND ST_Intersects(mf.geom, bounds.env_4326)`,
      ];

      if (osm2pgsql.polygon) {
        unionBranches.push(
          `SELECT
             COALESCE(osm_id, 0)::bigint AS id,
             '__osm2pgsql__' AS layer_id,
             CASE
               WHEN building IS NOT NULL THEN 'building'
               WHEN "natural" IN ('water', 'bay', 'wetland') OR waterway IS NOT NULL OR landuse IN ('reservoir', 'basin') THEN 'water'
               WHEN landuse IS NOT NULL OR leisure IS NOT NULL THEN 'landuse'
               WHEN amenity IS NOT NULL THEN 'facility'
               ELSE 'boundary'
             END AS category,
             COALESCE(building, "natural", waterway, landuse, leisure, amenity, boundary, '') AS kind,
             COALESCE(name, '') AS name,
             CASE
               WHEN building IS NOT NULL THEN 4
               WHEN "natural" IN ('water', 'bay', 'wetland') OR waterway IS NOT NULL OR landuse IN ('reservoir', 'basin') THEN 2
               WHEN landuse IS NOT NULL OR leisure IS NOT NULL THEN 1
               WHEN amenity IS NOT NULL THEN 5
               ELSE 6
             END AS z_index,
             ST_AsMVTGeom(way, bounds.env_3857, 4096, 128, true) AS geom
           FROM public.planet_osm_polygon
           CROSS JOIN bounds
           WHERE way && bounds.env_3857_buf
             AND (building IS NOT NULL OR landuse IS NOT NULL OR leisure IS NOT NULL OR waterway IS NOT NULL OR "natural" IN ('water', 'bay', 'wetland', 'wood', 'scrub', 'grassland') OR amenity IS NOT NULL)
             AND ($2 >= 12 OR building IS NULL)
             AND ($2 >= 13 OR amenity IS NULL)
           LIMIT 15000`,
        );
      }

      if (osm2pgsql.line) {
        unionBranches.push(
          `SELECT
             COALESCE(osm_id, 0)::bigint AS id,
             '__osm2pgsql__' AS layer_id,
             CASE
               WHEN highway IS NOT NULL THEN 'road'
               WHEN waterway IS NOT NULL OR "natural" = 'coastline' THEN 'water'
               WHEN boundary IS NOT NULL THEN 'boundary'
               ELSE 'road'
             END AS category,
             COALESCE(highway, waterway, "natural", boundary, '') AS kind,
             COALESCE(name, '') AS name,
             CASE
               WHEN highway IS NOT NULL THEN 3
               WHEN waterway IS NOT NULL OR "natural" = 'coastline' THEN 2
               ELSE 6
             END AS z_index,
             ST_AsMVTGeom(way, bounds.env_3857, 4096, 128, true) AS geom
           FROM public.planet_osm_line
           CROSS JOIN bounds
           WHERE way && bounds.env_3857_buf
             AND (highway IS NOT NULL OR waterway IS NOT NULL OR "natural" = 'coastline' OR boundary = 'administrative')
             AND ($2 >= 11 OR highway IN ('motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link') OR "natural" = 'coastline')
           LIMIT 20000`,
        );
      }

      if (osm2pgsql.point && z >= 13) {
        unionBranches.push(
          `SELECT
             COALESCE(osm_id, 0)::bigint AS id,
             '__osm2pgsql__' AS layer_id,
             'facility' AS category,
             COALESCE(amenity, '') AS kind,
             COALESCE(name, '') AS name,
             5 AS z_index,
             ST_AsMVTGeom(way, bounds.env_3857, 4096, 128, true) AS geom
           FROM public.planet_osm_point
           CROSS JOIN bounds
           WHERE way && bounds.env_3857_buf
             AND amenity IS NOT NULL
           LIMIT 4000`,
        );
      }

      const tileRes = await getPool().query<{ mvt: Buffer | null }>(
        `WITH bounds AS (
           SELECT ST_TileEnvelope($2, $3, $4) AS env_3857,
                  ST_Expand(
                    ST_TileEnvelope($2, $3, $4),
                    GREATEST(ST_XMax(ST_TileEnvelope($2, $3, $4)) - ST_XMin(ST_TileEnvelope($2, $3, $4)), 1) * 0.04
                  ) AS env_3857_buf,
                  ST_Transform(
                    ST_Expand(
                      ST_TileEnvelope($2, $3, $4),
                      GREATEST(ST_XMax(ST_TileEnvelope($2, $3, $4)) - ST_XMin(ST_TileEnvelope($2, $3, $4)), 1) * 0.04
                    ),
                    4326
                  ) AS env_4326
         ),
         mvtgeom AS (
           SELECT * FROM (
             ${unionBranches.join('\nUNION ALL\n')}
           ) merged
           ORDER BY z_index ASC
         )
         SELECT ST_AsMVT(mvtgeom.*, 'osm', 4096, 'geom') AS mvt
         FROM mvtgeom
         WHERE geom IS NOT NULL`,
        [projectId, z, x, y],
      );

      const mvtBuf = tileRes.rows[0]?.mvt;
      if (!mvtBuf || mvtBuf.length === 0) {
        res.status(204).end();
        return;
      }
      await setBufferCache(cacheKey, mvtBuf, 600);
      res.setHeader('Content-Type', 'application/x-protobuf');
      res.setHeader('Cache-Control', 'public, max-age=120');
      res.setHeader('X-Cache', 'MISS');
      res.send(mvtBuf);
    } catch (err) {
      console.error('MVT tile error:', err);
      res.status(500).end();
    }
  });

  // ---------------- Bookings (Atomic Row-Locked) ----------------
  app.get('/api/bookings', requireAuth, async (req: AuthedRequest, res) => {
    if (!requireDb(req, res)) return;
    try {
      const isStaff = req.user!.role === 'admin' || req.user!.role === 'sales';
      const result = isStaff
        ? await getPool().query('SELECT * FROM bookings ORDER BY created_at DESC LIMIT 200')
        : await getPool().query(
            'SELECT * FROM bookings WHERE buyer_uid = $1 ORDER BY created_at DESC LIMIT 100',
            [req.user!.uid],
          );
      res.json({ bookings: result.rows.map(mapBookingRow) });
    } catch {
      res.status(500).json({ error: 'Gagal memuat data pemesanan.' });
    }
  });

  app.post('/api/bookings', requireAuth, async (req: AuthedRequest, res) => {
    if (!requireDb(req, res)) return;
    const b = req.body ?? {};
    const lotId = String(b.lotId ?? '');
    const paymentMethod = String(b.paymentMethod ?? 'kpr');
    const bookingFee = Math.max(1, Math.round(Number(b.bookingFee) || 5_000_000));
    const buyerName = String(b.buyerName ?? req.user!.displayName).trim().slice(0, 120);
    const buyerPhone = String(b.buyerPhone ?? '').trim().slice(0, 32);
    if (!isValidId(lotId) || !ALLOWED_PAYMENT_METHODS.has(paymentMethod) || !buyerName || !buyerPhone) {
      res.status(400).json({ error: 'Data pemesanan tidak lengkap atau tidak valid.' });
      return;
    }

    try {
      const out = await withTransaction(async (client) => {
        const lotRes = await client.query('SELECT * FROM lots WHERE id = $1 FOR UPDATE', [lotId]);
        const lot = lotRes.rows[0];
        if (!lot) throw new Error('LOT_NOT_FOUND');
        if (lot.status !== 'available') throw new Error('LOT_UNAVAILABLE');

        const ts = Date.now();
        const bookingId = `bk-${ts}-${Math.floor(Math.random() * 100)}`;
        const txId = `tx-${ts}-${Math.floor(Math.random() * 100)}`;
        const bookingCode = `NL-BK-${String(ts).slice(-6)}`;
        const txCode = `NL-TX-${String(ts).slice(-6)}`;
        const unitPrice = Number(lot.price);
        const safeFee = Math.min(unitPrice, bookingFee);

        const bkIns = await client.query(
          `INSERT INTO bookings (
            id, booking_code, project_id, cluster_id, lot_id, lot_code,
            buyer_uid, buyer_name, buyer_email, buyer_phone, payment_method,
            booking_fee, unit_price, kpr_scheme, status, sales_name, notes
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,'pending',$15,$16)
          RETURNING *`,
          [
            bookingId,
            bookingCode,
            lot.project_id,
            lot.cluster_id,
            lot.id,
            lot.code,
            req.user!.uid,
            buyerName,
            req.user!.email,
            buyerPhone,
            paymentMethod,
            safeFee,
            unitPrice,
            b.kprScheme ? JSON.stringify(b.kprScheme) : null,
            lot.assigned_sales_name ?? 'Tim Sales NusaLahan',
            b.notes ? String(b.notes).slice(0, 600) : null,
          ],
        );

        const txIns = await client.query(
          `INSERT INTO financial_transactions (
            id, tx_code, project_id, booking_id, lot_id, lot_code, buyer_uid,
            type, amount, payment_channel, status, reference_note, transaction_date, created_by_uid
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,'booking_fee',$8,'Virtual Account / Transfer','pending',$9,$10,$11)
          RETURNING *`,
          [
            txId,
            txCode,
            lot.project_id,
            bookingId,
            lot.id,
            lot.code,
            req.user!.uid,
            safeFee,
            `Booking Fee unit ${lot.code} (${bookingCode})`,
            new Date().toISOString().slice(0, 10),
            req.user!.uid,
          ],
        );

        await client.query(
          `UPDATE lots SET status = 'booked', active_booking_id = $1, updated_at = NOW() WHERE id = $2`,
          [bookingId, lot.id],
        );

        return {
          booking: mapBookingRow(bkIns.rows[0]),
          transaction: mapTransactionRow(txIns.rows[0]),
          projectId: String(lot.project_id),
        };
      });

      await bumpCatalogVersion();
      await bumpMvtVersion(out.projectId);
      res.status(201).json({ booking: out.booking, transaction: out.transaction });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'LOT_NOT_FOUND') {
        res.status(404).json({ error: 'Kavling tidak ditemukan.' });
        return;
      }
      if (msg === 'LOT_UNAVAILABLE') {
        res.status(409).json({ error: 'Kavling sudah dipesan atau terjual.' });
        return;
      }
      res.status(500).json({ error: 'Gagal membuat pemesanan kavling.' });
    }
  });

  app.patch('/api/bookings/:id', requireAuth, async (req: AuthedRequest, res) => {
    if (!requireDb(req, res)) return;
    if (!isValidId(req.params.id)) {
      res.status(400).json({ error: 'ID pemesanan tidak valid.' });
      return;
    }
    const nextStatus = String(req.body?.status ?? '');
    if (!ALLOWED_BOOKING_STATUS.has(nextStatus)) {
      res.status(400).json({ error: 'Status pemesanan tidak valid.' });
      return;
    }
    const isStaff = req.user!.role === 'admin' || req.user!.role === 'sales';

    try {
      const out = await withTransaction(async (client) => {
        const curRes = await client.query('SELECT * FROM bookings WHERE id = $1 FOR UPDATE', [
          req.params.id,
        ]);
        const cur = curRes.rows[0];
        if (!cur) throw new Error('NOT_FOUND');
        if (!isStaff && (cur.buyer_uid !== req.user!.uid || nextStatus !== 'cancelled' || cur.status !== 'pending')) {
          throw new Error('FORBIDDEN');
        }
        const upd = await client.query(
          `UPDATE bookings SET status = $1, notes = COALESCE($2, notes), updated_at = NOW()
           WHERE id = $3 RETURNING *`,
          [
            nextStatus,
            typeof req.body?.notes === 'string' ? req.body.notes.slice(0, 600) : null,
            req.params.id,
          ],
        );
        if (isStaff || nextStatus === 'cancelled') {
          const lotStatus =
            nextStatus === 'akad_sold' ? 'sold' : nextStatus === 'cancelled' ? 'available' : 'booked';
          await client.query(
            `UPDATE lots SET status = $1, active_booking_id = $2, updated_at = NOW() WHERE id = $3`,
            [lotStatus, nextStatus === 'cancelled' ? null : cur.id, cur.lot_id],
          );
        }
        return { booking: mapBookingRow(upd.rows[0]), projectId: String(cur.project_id) };
      });
      await bumpCatalogVersion();
      await bumpMvtVersion(out.projectId);
      res.json({ booking: out.booking });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'NOT_FOUND') res.status(404).json({ error: 'Pemesanan tidak ditemukan.' });
      else if (msg === 'FORBIDDEN') res.status(403).json({ error: 'Tidak diizinkan mengubah pemesanan ini.' });
      else res.status(500).json({ error: 'Gagal memperbarui status pemesanan.' });
    }
  });

  // ---------------- Financial Transactions ----------------
  app.get('/api/transactions', requireAuth, async (req: AuthedRequest, res) => {
    if (!requireDb(req, res)) return;
    try {
      const isStaff = req.user!.role === 'admin' || req.user!.role === 'sales';
      const result = isStaff
        ? await getPool().query('SELECT * FROM financial_transactions ORDER BY created_at DESC LIMIT 300')
        : await getPool().query(
            'SELECT * FROM financial_transactions WHERE buyer_uid = $1 ORDER BY created_at DESC LIMIT 100',
            [req.user!.uid],
          );
      res.json({ transactions: result.rows.map(mapTransactionRow) });
    } catch {
      res.status(500).json({ error: 'Gagal memuat transaksi keuangan.' });
    }
  });

  app.post('/api/transactions', requireAuth, async (req: AuthedRequest, res) => {
    if (!requireDb(req, res)) return;
    const b = req.body ?? {};
    const bookingId = String(b.bookingId ?? '');
    const type = String(b.type ?? 'installment');
    const amount = Math.max(1, Math.round(Number(b.amount) || 0));
    if (!isValidId(bookingId) || !ALLOWED_TX_TYPES.has(type) || amount <= 0) {
      res.status(400).json({ error: 'Data transaksi tidak valid.' });
      return;
    }
    const isStaff = req.user!.role === 'admin' || req.user!.role === 'sales';
    const nextStatus = isStaff && ALLOWED_TX_STATUS.has(String(b.status)) ? String(b.status) : 'pending';

    try {
      const bkRes = await getPool().query('SELECT * FROM bookings WHERE id = $1', [bookingId]);
      const bk = bkRes.rows[0];
      if (!bk) {
        res.status(404).json({ error: 'Pemesanan tidak ditemukan.' });
        return;
      }
      if (!isStaff && bk.buyer_uid !== req.user!.uid) {
        res.status(403).json({ error: 'Tidak diizinkan mencatat transaksi untuk pemesanan ini.' });
        return;
      }
      const ts = Date.now();
      const id = `tx-${ts}`;
      const txCode = `NL-TX-${String(ts).slice(-6)}`;
      const ins = await getPool().query(
        `INSERT INTO financial_transactions (
          id, tx_code, project_id, booking_id, lot_id, lot_code, buyer_uid,
          type, amount, payment_channel, status, reference_note, transaction_date, created_by_uid
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
        RETURNING *`,
        [
          id,
          txCode,
          bk.project_id,
          bk.id,
          bk.lot_id,
          bk.lot_code,
          bk.buyer_uid,
          type,
          amount,
          String(b.paymentChannel ?? 'Transfer Bank').slice(0, 80),
          nextStatus,
          b.referenceNote ? String(b.referenceNote).slice(0, 300) : null,
          String(b.transactionDate ?? new Date().toISOString().slice(0, 10)).slice(0, 32),
          req.user!.uid,
        ],
      );
      res.status(201).json({ transaction: mapTransactionRow(ins.rows[0]) });
    } catch {
      res.status(500).json({ error: 'Gagal mencatat transaksi keuangan.' });
    }
  });

  app.patch(
    '/api/transactions/:id',
    requireAuth,
    requireRole(['admin', 'sales']),
    async (req, res) => {
      if (!requireDb(req, res)) return;
      const nextStatus = String(req.body?.status ?? '');
      if (!isValidId(req.params.id) || !ALLOWED_TX_STATUS.has(nextStatus)) {
        res.status(400).json({ error: 'Parameter status transaksi tidak valid.' });
        return;
      }
      try {
        const upd = await getPool().query(
          `UPDATE financial_transactions SET
             status = $1,
             reference_note = COALESCE($2, reference_note),
             updated_at = NOW()
           WHERE id = $3 RETURNING *`,
          [
            nextStatus,
            typeof req.body?.referenceNote === 'string' ? req.body.referenceNote.slice(0, 300) : null,
            req.params.id,
          ],
        );
        if (!upd.rows[0]) {
          res.status(404).json({ error: 'Transaksi tidak ditemukan.' });
          return;
        }
        res.json({ transaction: mapTransactionRow(upd.rows[0]) });
      } catch {
        res.status(500).json({ error: 'Gagal memverifikasi transaksi.' });
      }
    },
  );
}
