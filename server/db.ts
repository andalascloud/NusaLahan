import crypto from 'crypto';
import pg from 'pg';
import {
  INITIAL_CLUSTERS,
  INITIAL_CUSTOM_LAYERS,
  INITIAL_DEVELOPERS,
  INITIAL_HOUSE_TYPES,
  INITIAL_LOTS,
  INITIAL_PROJECTS,
} from '../src/data/catalogSeed';
import { DEFAULT_SITE_PAGES } from '../src/data/defaultSitePages';
import type { LngLatPoint, StoredMapFeature } from '../src/types/domain';
import { hashPassword } from './auth';

const { Pool } = pg;

let pool: pg.Pool | null = null;
let dbInitialized = false;
let initPromise: Promise<boolean> | null = null;
let lastAttemptAt = 0;
let lastDbError: string | null = null;

function hasDiscretePgConfig(): boolean {
  return Boolean(
    process.env.PGHOST?.trim() &&
      process.env.PGUSER?.trim() &&
      process.env.PGDATABASE?.trim(),
  );
}

export function isDbConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL?.trim()) || hasDiscretePgConfig();
}

export function isDbInitialized(): boolean {
  return dbInitialized;
}

export function getLastDbError(): string | null {
  return lastDbError;
}

export function sanitizeDbError(err: unknown): string {
  const e = err as { code?: string; message?: string } | null;
  const code = e?.code ?? '';
  const msg = String(e?.message ?? '').toLowerCase();

  if (code === '28P01' || msg.includes('password authentication failed')) {
    return 'Autentikasi PostgreSQL gagal (periksa POSTGRES_USER dan POSTGRES_PASSWORD).';
  }
  if (code === '3D000' || (msg.includes('database') && msg.includes('does not exist'))) {
    return 'Database tidak ditemukan (periksa POSTGRES_DB).';
  }
  if (code === 'ECONNREFUSED' || msg.includes('econnrefused')) {
    return 'Koneksi ke server PostgreSQL ditolak (pastikan container postgres aktif dan siap).';
  }
  if (code === 'ENOTFOUND' || msg.includes('enotfound')) {
    return 'Host PostgreSQL tidak ditemukan (periksa konfigurasi PGHOST / DATABASE_URL).';
  }
  if (code === 'ETIMEDOUT' || msg.includes('timeout')) {
    return 'Koneksi ke PostgreSQL mengalami timeout.';
  }
  if (code === '42P01' || (msg.includes('relation') && msg.includes('does not exist'))) {
    return 'Tabel database belum terbentuk. Klik "Coba Hubungkan Ulang" untuk inisialisasi ulang.';
  }
  if (code === '0A000' || msg.includes('postgis')) {
    return 'Ekstensi PostGIS gagal diaktifkan. Pastikan menggunakan image postgis/postgis.';
  }
  if (msg.includes('invalid url') || msg.includes('cannot parse')) {
    return 'Format DATABASE_URL tidak valid (gunakan PGHOST/PGPASSWORD jika kata sandi memiliki karakter khusus).';
  }
  if (code) {
    return `Gagal terhubung ke PostgreSQL (kode: ${code}).`;
  }
  return 'Gagal terhubung ke PostgreSQL. Periksa log container app & postgres.';
}

export function getPool(): pg.Pool {
  if (!pool) {
    if (!isDbConfigured()) {
      throw new Error('DATABASE_URL belum dikonfigurasi.');
    }
    const dbUrl = process.env.DATABASE_URL?.trim();
    pool = dbUrl
      ? new Pool({
          connectionString: dbUrl,
          max: 20,
          idleTimeoutMillis: 30_000,
          connectionTimeoutMillis: 5_000,
        })
      : new Pool({
          host: process.env.PGHOST!.trim(),
          port: Number(process.env.PGPORT || 5432),
          user: process.env.PGUSER!.trim(),
          password: process.env.PGPASSWORD ?? '',
          database: process.env.PGDATABASE!.trim(),
          max: 20,
          idleTimeoutMillis: 30_000,
          connectionTimeoutMillis: 5_000,
        });
  }
  return pool;
}

export async function isDbHealthy(): Promise<boolean> {
  if (!isDbConfigured()) return false;
  try {
    const res = await getPool().query('SELECT 1 AS ok');
    const ok = res.rows[0]?.ok === 1;
    if (ok) {
      lastDbError = dbInitialized ? null : lastDbError;
    }
    return ok;
  } catch (err) {
    lastDbError = sanitizeDbError(err);
    return false;
  }
}

export async function withTransaction<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export function ensureClosedRing(points: LngLatPoint[]): [number, number][] {
  if (!points.length) return [];
  const ring: [number, number][] = points.map((p) => [Number(p.lng), Number(p.lat)]);
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) {
    ring.push([first[0], first[1]]);
  }
  return ring;
}

export function featureToGeoJsonString(feature: StoredMapFeature): string | null {
  if (!feature.coords?.length) return null;
  if (feature.geometryType === 'Point') {
    const pt = feature.coords[0];
    return JSON.stringify({ type: 'Point', coordinates: [Number(pt.lng), Number(pt.lat)] });
  }
  if (feature.geometryType === 'LineString' && feature.coords.length >= 2) {
    return JSON.stringify({
      type: 'LineString',
      coordinates: feature.coords.map((p) => [Number(p.lng), Number(p.lat)]),
    });
  }
  if (feature.geometryType === 'Polygon' && feature.coords.length >= 3) {
    return JSON.stringify({
      type: 'Polygon',
      coordinates: [ensureClosedRing(feature.coords)],
    });
  }
  return null;
}

const SCHEMA_SQL = `
CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  phone TEXT,
  address TEXT,
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('buyer', 'sales', 'admin')) DEFAULT 'buyer',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS address TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS lat DOUBLE PRECISION;
ALTER TABLE users ADD COLUMN IF NOT EXISTS lng DOUBLE PRECISION;

CREATE TABLE IF NOT EXISTS developers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  contact_person TEXT,
  whatsapp TEXT,
  phone TEXT,
  email TEXT,
  website TEXT,
  office_address TEXT,
  office_hours TEXT,
  office_lat DOUBLE PRECISION,
  office_lng DOUBLE PRECISION,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  developer_id TEXT REFERENCES developers(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  city TEXT NOT NULL,
  address TEXT,
  description TEXT,
  center_lng DOUBLE PRECISION NOT NULL,
  center_lat DOUBLE PRECISION NOT NULL,
  default_zoom DOUBLE PRECISION NOT NULL DEFAULT 15.5,
  hero_image TEXT,
  highlights JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE projects ADD COLUMN IF NOT EXISTS developer_id TEXT REFERENCES developers(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_projects_developer ON projects(developer_id);

CREATE TABLE IF NOT EXISTS clusters (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  description TEXT,
  center_lng DOUBLE PRECISION NOT NULL,
  center_lat DOUBLE PRECISION NOT NULL,
  default_zoom DOUBLE PRECISION NOT NULL DEFAULT 17.5,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  boundary_points JSONB,
  boundary_geom geometry(Polygon, 4326),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE clusters ADD COLUMN IF NOT EXISTS is_default BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS idx_clusters_project ON clusters(project_id);
CREATE INDEX IF NOT EXISTS idx_clusters_geom ON clusters USING GIST (boundary_geom);
CREATE UNIQUE INDEX IF NOT EXISTS idx_clusters_single_default ON clusters(project_id) WHERE is_default = TRUE;

CREATE TABLE IF NOT EXISTS house_types (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  building_area DOUBLE PRECISION NOT NULL DEFAULT 0,
  land_area DOUBLE PRECISION NOT NULL DEFAULT 0,
  bedrooms INTEGER NOT NULL DEFAULT 2,
  bathrooms INTEGER NOT NULL DEFAULT 1,
  floors INTEGER DEFAULT 1,
  carport INTEGER DEFAULT 1,
  electricity_va INTEGER DEFAULT 2200,
  base_price BIGINT NOT NULL,
  image_url TEXT,
  tagline TEXT,
  description TEXT,
  roof_spec TEXT,
  wall_spec TEXT,
  floor_spec TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_house_types_project ON house_types(project_id);

CREATE TABLE IF NOT EXISTS lots (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  cluster_id TEXT NOT NULL REFERENCES clusters(id) ON DELETE CASCADE,
  house_type_id TEXT NOT NULL REFERENCES house_types(id) ON DELETE RESTRICT,
  block TEXT NOT NULL,
  unit_number TEXT NOT NULL,
  code TEXT NOT NULL,
  land_area DOUBLE PRECISION NOT NULL,
  building_area DOUBLE PRECISION NOT NULL DEFAULT 0,
  orientation TEXT NOT NULL,
  price BIGINT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('available', 'booked', 'sold', 'reserved')) DEFAULT 'available',
  notes TEXT,
  polygon_points JSONB NOT NULL,
  geom geometry(Polygon, 4326) NOT NULL,
  centroid_lng DOUBLE PRECISION NOT NULL,
  centroid_lat DOUBLE PRECISION NOT NULL,
  active_booking_id TEXT,
  assigned_sales_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_lots_project ON lots(project_id);
CREATE INDEX IF NOT EXISTS idx_lots_cluster ON lots(cluster_id);
CREATE INDEX IF NOT EXISTS idx_lots_geom ON lots USING GIST (geom);

CREATE TABLE IF NOT EXISTS custom_layers (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK (source_type IN ('osm_pbf', 'geojson', 'manual')),
  category TEXT NOT NULL CHECK (category IN ('building', 'road', 'water', 'landuse', 'facility', 'boundary')),
  color TEXT NOT NULL,
  fill_opacity DOUBLE PRECISION NOT NULL DEFAULT 0.85,
  line_width DOUBLE PRECISION NOT NULL DEFAULT 2,
  visible BOOLEAN NOT NULL DEFAULT TRUE,
  z_index INTEGER NOT NULL DEFAULT 1,
  feature_count INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL,
  is_global BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_custom_layers_project ON custom_layers(project_id);

CREATE TABLE IF NOT EXISTS map_features (
  id BIGSERIAL PRIMARY KEY,
  layer_id TEXT NOT NULL REFERENCES custom_layers(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  is_global BOOLEAN NOT NULL DEFAULT FALSE,
  ext_id TEXT NOT NULL,
  category TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  geom geometry(Geometry, 4326) NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_map_features_layer ON map_features(layer_id);
CREATE INDEX IF NOT EXISTS idx_map_features_project_cat ON map_features(project_id, category);
CREATE INDEX IF NOT EXISTS idx_map_features_geom ON map_features USING GIST (geom);

ALTER TABLE custom_layers ADD COLUMN IF NOT EXISTS is_global BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE map_features ADD COLUMN IF NOT EXISTS is_global BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE custom_layers ALTER COLUMN project_id DROP NOT NULL;
ALTER TABLE map_features ALTER COLUMN project_id DROP NOT NULL;
CREATE INDEX IF NOT EXISTS idx_map_features_global_cat ON map_features(is_global, category) WHERE is_global = TRUE;

CREATE TABLE IF NOT EXISTS bookings (
  id TEXT PRIMARY KEY,
  booking_code TEXT NOT NULL UNIQUE,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  cluster_id TEXT NOT NULL REFERENCES clusters(id) ON DELETE CASCADE,
  lot_id TEXT NOT NULL REFERENCES lots(id) ON DELETE CASCADE,
  lot_code TEXT NOT NULL,
  buyer_uid TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  buyer_name TEXT NOT NULL,
  buyer_email TEXT NOT NULL,
  buyer_phone TEXT NOT NULL,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('kpr', 'cash_keras', 'cash_bertahap')),
  booking_fee BIGINT NOT NULL,
  unit_price BIGINT NOT NULL,
  kpr_scheme JSONB,
  status TEXT NOT NULL CHECK (status IN ('pending', 'confirmed', 'akad_sold', 'cancelled')) DEFAULT 'pending',
  sales_name TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_bookings_buyer ON bookings(buyer_uid);
CREATE INDEX IF NOT EXISTS idx_bookings_lot ON bookings(lot_id);

CREATE TABLE IF NOT EXISTS financial_transactions (
  id TEXT PRIMARY KEY,
  tx_code TEXT NOT NULL UNIQUE,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  lot_id TEXT NOT NULL REFERENCES lots(id) ON DELETE CASCADE,
  lot_code TEXT NOT NULL,
  buyer_uid TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  type TEXT NOT NULL CHECK (type IN ('booking_fee', 'down_payment', 'installment', 'kpr_disbursement', 'refund')),
  amount BIGINT NOT NULL,
  payment_channel TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'verified', 'rejected')) DEFAULT 'pending',
  reference_note TEXT,
  transaction_date TEXT NOT NULL,
  created_by_uid TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_tx_buyer ON financial_transactions(buyer_uid);
CREATE INDEX IF NOT EXISTS idx_tx_booking ON financial_transactions(booking_id);

CREATE TABLE IF NOT EXISTS site_pages (
  slug TEXT PRIMARY KEY CHECK (slug IN ('about', 'terms', 'privacy')),
  title TEXT NOT NULL,
  subtitle TEXT,
  content TEXT NOT NULL,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
`;

export async function seedDefaultCatalog(client: pg.PoolClient, adminUid = 'system'): Promise<void> {
  for (const d of INITIAL_DEVELOPERS) {
    await client.query(
      `INSERT INTO developers (
        id, name, contact_person, whatsapp, phone, email, website,
        office_address, office_hours, office_lat, office_lng
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
      ON CONFLICT (id) DO NOTHING`,
      [
        d.id,
        d.name,
        d.contactPerson ?? null,
        d.whatsapp ?? null,
        d.phone ?? null,
        d.email ?? null,
        d.website ?? null,
        d.officeAddress ?? null,
        d.officeHours ?? null,
        d.officeLat ?? null,
        d.officeLng ?? null,
      ],
    );
  }

  for (const p of INITIAL_PROJECTS) {
    await client.query(
      `INSERT INTO projects (id, developer_id, name, city, address, description, center_lng, center_lat, default_zoom, hero_image, highlights)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb)
       ON CONFLICT (id) DO NOTHING`,
      [
        p.id,
        p.developerId ?? null,
        p.name,
        p.city,
        p.address ?? null,
        p.description ?? null,
        p.centerLng,
        p.centerLat,
        p.defaultZoom,
        p.heroImage ?? null,
        JSON.stringify(p.highlights ?? []),
      ],
    );
  }

  for (const c of INITIAL_CLUSTERS) {
    const geomJson =
      c.boundaryPoints && c.boundaryPoints.length >= 3
        ? JSON.stringify({ type: 'Polygon', coordinates: [ensureClosedRing(c.boundaryPoints)] })
        : null;
    await client.query(
      `INSERT INTO clusters (id, project_id, name, code, description, center_lng, center_lat, default_zoom, boundary_points, boundary_geom)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb, CASE WHEN $10::text IS NULL THEN NULL ELSE ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON($10::text), 4326)) END)
       ON CONFLICT (id) DO NOTHING`,
      [
        c.id,
        c.projectId,
        c.name,
        c.code,
        c.description ?? null,
        c.centerLng,
        c.centerLat,
        c.defaultZoom,
        c.boundaryPoints ? JSON.stringify(c.boundaryPoints) : null,
        geomJson,
      ],
    );
  }

  for (const h of INITIAL_HOUSE_TYPES) {
    await client.query(
      `INSERT INTO house_types (
        id, project_id, name, code, building_area, land_area, bedrooms, bathrooms,
        floors, carport, electricity_va, base_price, image_url, tagline, description,
        roof_spec, wall_spec, floor_spec
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
      ON CONFLICT (id) DO NOTHING`,
      [
        h.id,
        h.projectId,
        h.name,
        h.code,
        h.buildingArea,
        h.landArea,
        h.bedrooms,
        h.bathrooms,
        h.floors ?? 1,
        h.carport ?? 1,
        h.electricityVa ?? 2200,
        h.basePrice,
        h.imageUrl ?? null,
        h.tagline ?? null,
        h.description ?? null,
        h.roofSpec ?? null,
        h.wallSpec ?? null,
        h.floorSpec ?? null,
      ],
    );
  }

  for (const l of INITIAL_LOTS) {
    const geomJson = JSON.stringify({
      type: 'Polygon',
      coordinates: [ensureClosedRing(l.polygonPoints)],
    });
    await client.query(
      `INSERT INTO lots (
        id, project_id, cluster_id, house_type_id, block, unit_number, code,
        land_area, building_area, orientation, price, status, notes,
        polygon_points, geom, centroid_lng, centroid_lat, active_booking_id, assigned_sales_name
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb, ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON($15), 4326)), $16,$17,$18,$19)
      ON CONFLICT (id) DO NOTHING`,
      [
        l.id,
        l.projectId,
        l.clusterId,
        l.houseTypeId,
        l.block,
        l.unitNumber,
        l.code,
        l.landArea,
        l.buildingArea,
        l.orientation,
        l.price,
        l.status,
        l.notes ?? null,
        JSON.stringify(l.polygonPoints),
        geomJson,
        l.centroidLng,
        l.centroidLat,
        l.activeBookingId ?? null,
        l.assignedSalesName ?? null,
      ],
    );
  }

  await seedDefaultLayers(client, adminUid, false);
}

export async function seedDefaultLayers(
  client: pg.PoolClient,
  adminUid = 'system',
  overwrite = false,
): Promise<void> {
  for (const layer of INITIAL_CUSTOM_LAYERS) {
    const features = layer.features ?? [];
    if (overwrite) {
      await client.query(`DELETE FROM map_features WHERE layer_id = $1`, [layer.id]);
      await client.query(
        `INSERT INTO custom_layers (id, project_id, name, source_type, category, color, fill_opacity, line_width, visible, z_index, feature_count, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         ON CONFLICT (id) DO UPDATE SET
           name = EXCLUDED.name,
           source_type = EXCLUDED.source_type,
           category = EXCLUDED.category,
           color = EXCLUDED.color,
           fill_opacity = EXCLUDED.fill_opacity,
           line_width = EXCLUDED.line_width,
           visible = EXCLUDED.visible,
           z_index = EXCLUDED.z_index,
           feature_count = EXCLUDED.feature_count,
           updated_at = NOW()`,
        [
          layer.id,
          layer.projectId,
          layer.name,
          layer.sourceType,
          layer.category,
          layer.color,
          layer.fillOpacity,
          layer.lineWidth,
          layer.visible,
          layer.zIndex,
          features.length,
          adminUid,
        ],
      );
    } else {
      const inserted = await client.query(
        `INSERT INTO custom_layers (id, project_id, name, source_type, category, color, fill_opacity, line_width, visible, z_index, feature_count, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         ON CONFLICT (id) DO NOTHING
         RETURNING id`,
        [
          layer.id,
          layer.projectId,
          layer.name,
          layer.sourceType,
          layer.category,
          layer.color,
          layer.fillOpacity,
          layer.lineWidth,
          layer.visible,
          layer.zIndex,
          features.length,
          adminUid,
        ],
      );
      if (inserted.rowCount === 0) continue;
    }

    await insertFeaturesBatch(client, layer.id, layer.projectId, layer.category, features);
  }
}

export async function insertFeaturesBatch(
  client: pg.PoolClient,
  layerId: string,
  projectId: string,
  defaultCategory: string,
  features: StoredMapFeature[],
  isGlobal = false,
): Promise<number> {
  const BATCH = 500;
  let inserted = 0;
  for (let i = 0; i < features.length; i += BATCH) {
    const slice = features.slice(i, i + BATCH);
    const values: unknown[] = [];
    const tuples: string[] = [];
    let paramIdx = 1;

    for (const f of slice) {
      const geo = featureToGeoJsonString(f);
      if (!geo) continue;
      tuples.push(
        `($${paramIdx}, $${paramIdx + 1}, $${paramIdx + 2}, $${paramIdx + 3}, $${paramIdx + 4}, $${paramIdx + 5}, $${paramIdx + 6}, ST_SetSRID(ST_GeomFromGeoJSON($${paramIdx + 7}), 4326))`,
      );
      values.push(
        layerId,
        projectId,
        Boolean(isGlobal),
        (f.id || `feat-${i}`).slice(0, 64),
        (f.category || defaultCategory).slice(0, 32),
        (f.kind ?? '').slice(0, 48),
        (f.name ?? '').slice(0, 100),
        geo,
      );
      paramIdx += 8;
      inserted += 1;
    }

    if (tuples.length > 0) {
      await client.query(
        `INSERT INTO map_features (layer_id, project_id, is_global, ext_id, category, kind, name, geom)
         VALUES ${tuples.join(', ')}`,
        values,
      );
    }
  }
  return inserted;
}

export async function initDatabase(): Promise<void> {
  if (!isDbConfigured()) {
    console.log('DATABASE_URL / PGHOST tidak diset — berjalan dalam mode preview tanpa PostgreSQL.');
    return;
  }

  const p = getPool();
  await p.query(SCHEMA_SQL);

  await withTransaction(async (client) => {
    const projCount = await client.query<{ cnt: string }>('SELECT COUNT(*)::text AS cnt FROM projects');
    if (Number(projCount.rows[0]?.cnt ?? '0') === 0) {
      await seedDefaultCatalog(client, 'system');
    } else {
      const devCount = await client.query<{ cnt: string }>('SELECT COUNT(*)::text AS cnt FROM developers');
      if (Number(devCount.rows[0]?.cnt ?? '0') === 0) {
        for (const d of INITIAL_DEVELOPERS) {
          await client.query(
            `INSERT INTO developers (
              id, name, contact_person, whatsapp, phone, email, website,
              office_address, office_hours, office_lat, office_lng
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
            ON CONFLICT (id) DO NOTHING`,
            [
              d.id,
              d.name,
              d.contactPerson ?? null,
              d.whatsapp ?? null,
              d.phone ?? null,
              d.email ?? null,
              d.website ?? null,
              d.officeAddress ?? null,
              d.officeHours ?? null,
              d.officeLat ?? null,
              d.officeLng ?? null,
            ],
          );
        }
        for (const p of INITIAL_PROJECTS) {
          if (!p.developerId) continue;
          await client.query(
            `UPDATE projects SET developer_id = $2 WHERE id = $1 AND developer_id IS NULL`,
            [p.id, p.developerId],
          );
        }
      }
    }

    for (const pgItem of DEFAULT_SITE_PAGES) {
      await client.query(
        `INSERT INTO site_pages (slug, title, subtitle, content, updated_by)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (slug) DO NOTHING`,
        [pgItem.slug, pgItem.title, pgItem.subtitle ?? '', pgItem.content, pgItem.updatedBy ?? 'Tim NusaLahan'],
      );
    }

    const envAdminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
    const envAdminPassword = process.env.ADMIN_PASSWORD?.trim();
    if (envAdminEmail && envAdminPassword && envAdminPassword.length >= 8) {
      const pwHash = await hashPassword(envAdminPassword);
      const id = `usr-admin-${crypto.createHash('sha1').update(envAdminEmail).digest('hex').slice(0, 12)}`;
      await client.query(
        `INSERT INTO users (id, email, display_name, password_hash, role)
         VALUES ($1, $2, $3, $4, 'admin')
         ON CONFLICT (email) DO UPDATE SET
           role = 'admin',
           password_hash = EXCLUDED.password_hash,
           updated_at = NOW()`,
        [id, envAdminEmail, 'Administrator', pwHash],
      );
    }
  });

  dbInitialized = true;
  lastDbError = null;
  console.log('PostgreSQL + PostGIS siap (skema & indeks spasial aktif).');
}

export async function ensureDatabaseReady(force = false): Promise<boolean> {
  if (!isDbConfigured()) return false;
  if (dbInitialized && !force) return true;
  if (initPromise) return initPromise;

  const now = Date.now();
  if (!force && lastAttemptAt > 0 && now - lastAttemptAt < 4000) {
    return false;
  }

  lastAttemptAt = now;
  initPromise = (async () => {
    try {
      await initDatabase();
      return true;
    } catch (err) {
      dbInitialized = false;
      lastDbError = sanitizeDbError(err);
      console.warn('Inisialisasi PostgreSQL gagal:', lastDbError);
      return false;
    } finally {
      initPromise = null;
    }
  })();

  return initPromise;
}
