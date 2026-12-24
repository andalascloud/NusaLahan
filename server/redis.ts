import Redis from 'ioredis';

let client: Redis | null = null;
let ready = false;

export function isRedisConfigured(): boolean {
  return Boolean(process.env.REDIS_URL && process.env.REDIS_URL.trim().length > 0);
}

export function getRedisClient(): Redis | null {
  if (!isRedisConfigured()) return null;
  if (client) return client;
  try {
    client = new Redis(process.env.REDIS_URL!, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      connectTimeout: 2500,
      retryStrategy(times) {
        if (times > 5) return 5000;
        return Math.min(times * 300, 2000);
      },
    });
    client.on('ready', () => {
      ready = true;
    });
    client.on('close', () => {
      ready = false;
    });
    client.on('error', () => {
      ready = false;
    });
    void client.connect().catch(() => {
      ready = false;
    });
    return client;
  } catch {
    return null;
  }
}

export async function isRedisHealthy(): Promise<boolean> {
  const r = getRedisClient();
  if (!r || !ready) return false;
  try {
    const pong = await r.ping();
    return pong === 'PONG';
  } catch {
    return false;
  }
}

export async function getCacheVersion(key: string): Promise<string> {
  const r = getRedisClient();
  if (!r || !ready) return '0';
  try {
    const val = await r.get(key);
    return val ?? '1';
  } catch {
    return '0';
  }
}

export async function bumpCacheVersion(key: string): Promise<void> {
  const r = getRedisClient();
  if (!r || !ready) return;
  try {
    await r.incr(key);
  } catch {
    // ignore transient redis failure
  }
}

export async function getCatalogVersion(): Promise<string> {
  return getCacheVersion('cache:ver:catalog');
}

export async function bumpCatalogVersion(): Promise<void> {
  await bumpCacheVersion('cache:ver:catalog');
}

export async function getMvtVersion(projectId: string): Promise<string> {
  return getCacheVersion(`cache:ver:mvt:${projectId}`);
}

export async function bumpMvtVersion(projectId: string): Promise<void> {
  await bumpCacheVersion(`cache:ver:mvt:${projectId}`);
}

export async function getGlobalMvtVersion(): Promise<string> {
  return getCacheVersion('cache:ver:mvt:global');
}

export async function bumpGlobalMvtVersion(): Promise<void> {
  await bumpCacheVersion('cache:ver:mvt:global');
}

export async function getJsonCache<T>(key: string): Promise<T | null> {
  const r = getRedisClient();
  if (!r || !ready) return null;
  try {
    const raw = await r.get(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export async function setJsonCache(key: string, value: unknown, ttlSeconds = 300): Promise<void> {
  const r = getRedisClient();
  if (!r || !ready) return;
  try {
    await r.set(key, JSON.stringify(value), 'EX', ttlSeconds);
  } catch {
    // ignore transient redis failure
  }
}

export async function getBufferCache(key: string): Promise<Buffer | null> {
  const r = getRedisClient();
  if (!r || !ready) return null;
  try {
    const buf = await r.getBuffer(key);
    return buf && buf.length > 0 ? buf : null;
  } catch {
    return null;
  }
}

export async function setBufferCache(key: string, buf: Buffer, ttlSeconds = 600): Promise<void> {
  const r = getRedisClient();
  if (!r || !ready) return;
  try {
    await r.set(key, buf, 'EX', ttlSeconds);
  } catch {
    // ignore transient redis failure
  }
}
