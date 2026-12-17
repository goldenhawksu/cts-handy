import type {
  AppConfig,
  ChatSession,
  VectorChunk,
  VectorCollection,
} from '../types/rag';
import { buildSeedChunks, DEFAULT_CONFIG, SEED_COLLECTIONS } from './seedData';

const DB_NAME = 'lingshu-rag-db';
const DB_VERSION = 1;
const STORE_KV = 'kv';

const KEY_COLLECTIONS = 'collections';
const KEY_CHUNKS = 'chunks';
const KEY_SESSIONS = 'sessions';
const KEY_CONFIG = 'config';
const KEY_ACTIVE_COLLECTION = 'activeCollectionId';
const LS_FALLBACK_PREFIX = 'lingshu_rag_v1_';

let cachedDbPromise: Promise<IDBDatabase | null> | null = null;

function openDB(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (cachedDbPromise) return cachedDbPromise;
  cachedDbPromise = new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_KV)) {
          db.createObjectStore(STORE_KV);
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          cachedDbPromise = null;
        };
        resolve(db);
      };
      request.onerror = () => {
        cachedDbPromise = null;
        resolve(null);
      };
    } catch {
      cachedDbPromise = null;
      resolve(null);
    }
  });
  return cachedDbPromise;
}

async function idbGet<T>(key: string): Promise<T | undefined> {
  const db = await openDB();
  if (!db) {
    try {
      const raw = localStorage.getItem(LS_FALLBACK_PREFIX + key);
      return raw ? (JSON.parse(raw) as T) : undefined;
    } catch {
      return undefined;
    }
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_KV, 'readonly');
      const req = tx.objectStore(STORE_KV).get(key);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

async function idbSet<T>(key: string, value: T): Promise<void> {
  const db = await openDB();
  if (!db) {
    try {
      localStorage.setItem(LS_FALLBACK_PREFIX + key, JSON.stringify(value));
    } catch {
      // Ignore quota errors on fallback
    }
    return;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_KV, 'readwrite');
      tx.objectStore(STORE_KV).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export interface HydratedWorkspaceState {
  collections: VectorCollection[];
  chunks: VectorChunk[];
  sessions: ChatSession[];
  config: AppConfig;
  activeCollectionId: string;
}

export async function loadWorkspaceState(): Promise<HydratedWorkspaceState> {
  const [collections, chunks, sessions, config, activeCollectionId] =
    await Promise.all([
      idbGet<VectorCollection[]>(KEY_COLLECTIONS),
      idbGet<VectorChunk[]>(KEY_CHUNKS),
      idbGet<ChatSession[]>(KEY_SESSIONS),
      idbGet<Partial<AppConfig>>(KEY_CONFIG),
      idbGet<string>(KEY_ACTIVE_COLLECTION),
    ]);

  const resolvedCollections =
    collections && collections.length > 0 ? collections : SEED_COLLECTIONS;
  const resolvedChunks =
    chunks && chunks.length > 0 ? chunks : buildSeedChunks();
  const resolvedConfig: AppConfig = {
    ...DEFAULT_CONFIG,
    ...(config ?? {}),
  };

  if (!collections || collections.length === 0) {
    await idbSet(KEY_COLLECTIONS, resolvedCollections);
  }
  if (!chunks || chunks.length === 0) {
    await idbSet(KEY_CHUNKS, resolvedChunks);
  }

  return {
    collections: resolvedCollections,
    chunks: resolvedChunks,
    sessions: sessions ?? [],
    config: resolvedConfig,
    activeCollectionId: activeCollectionId ?? 'all',
  };
}

export async function saveCollections(collections: VectorCollection[]): Promise<void> {
  await idbSet(KEY_COLLECTIONS, collections);
}

export async function saveChunks(chunks: VectorChunk[]): Promise<void> {
  await idbSet(KEY_CHUNKS, chunks);
}

export async function saveSessions(sessions: ChatSession[]): Promise<void> {
  await idbSet(KEY_SESSIONS, sessions);
}

export async function saveConfig(config: AppConfig): Promise<void> {
  await idbSet(KEY_CONFIG, config);
}

export async function saveActiveCollectionId(id: string): Promise<void> {
  await idbSet(KEY_ACTIVE_COLLECTION, id);
}

export async function resetWorkspaceToDefaults(): Promise<HydratedWorkspaceState> {
  const freshChunks = buildSeedChunks();
  await Promise.all([
    idbSet(KEY_COLLECTIONS, SEED_COLLECTIONS),
    idbSet(KEY_CHUNKS, freshChunks),
    idbSet(KEY_SESSIONS, []),
    idbSet(KEY_CONFIG, DEFAULT_CONFIG),
    idbSet(KEY_ACTIVE_COLLECTION, 'all'),
  ]);
  return {
    collections: SEED_COLLECTIONS,
    chunks: freshChunks,
    sessions: [],
    config: DEFAULT_CONFIG,
    activeCollectionId: 'all',
  };
}

export async function estimateStorageUsage(): Promise<{
  usedKB: number;
  quotaMB: number | null;
}> {
  if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
    try {
      const est = await navigator.storage.estimate();
      return {
        usedKB: Math.round((est.usage ?? 0) / 1024),
        quotaMB: est.quota ? Math.round(est.quota / (1024 * 1024)) : null,
      };
    } catch {
      return { usedKB: 0, quotaMB: null };
    }
  }
  return { usedKB: 0, quotaMB: null };
}
